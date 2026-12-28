/**
 * Runs the built-in actions in the visitor's browser.
 */

import { GO_TO_PAGE, HIGHLIGHT, SCROLL_TO_SECTION } from './definitions';
import { isActionUrl, normalizePath } from './urls';

const PENDING_KEY = 'ai-site-pilot:pending-section';
/** A section saved for the next page is dropped after this long */
const PENDING_MAX_AGE_MS = 30_000;
const HEADINGS = 'h1, h2, h3, h4, h5, h6';
const LABELLED = 'a, button, summary, label, th, td, dt, dd, li, p, figcaption, legend, [role="button"], [role="tab"], img[alt]';

const clean = (text: string | null | undefined) => (text ?? '').replace(/\s+/g, ' ').trim().toLowerCase();

/** Skip hidden elements and the chat's own messages, which repeat the same words */
function isUsable(el: Element): boolean {
  return !el.closest('.pilot-container') && el.getClientRects().length > 0;
}

/** Best match for some text: the same text first, then the shortest that contains it */
function findByText(selector: string, wanted: string): Element | null {
  let best: Element | null = null;
  let bestLength = Infinity;
  for (const el of document.querySelectorAll(selector)) {
    const text = clean(el instanceof HTMLImageElement ? el.alt : el.textContent);
    if (!text.includes(wanted) || !isUsable(el)) continue;
    if (text === wanted) return el;
    if (text.length < bestLength) {
      best = el;
      bestLength = text.length;
    }
  }
  return best;
}

function findById(target: string): Element | null {
  const id = target.replace(/^#/, '').trim();
  const slug = clean(id).replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '');
  for (const candidate of [id, slug]) {
    const el = candidate && document.getElementById(candidate);
    if (el && !el.closest('.pilot-container')) return el;
  }
  return null;
}

export function findSection(target: string): Element | null {
  const wanted = clean(target.replace(/^#/, ''));
  return wanted ? findById(target) ?? findByText(HEADINGS, wanted) : null;
}

export function findElement(target: string): Element | null {
  const wanted = clean(target);
  return wanted ? findSection(target) ?? findByText(LABELLED, wanted) : null;
}

function prefersReducedMotion(): boolean {
  return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
}

/** Space taken by a header that stays at the top of the window, which would cover the section */
function stickyHeaderHeight(): number {
  for (const y of [1, 30, 70]) {
    let el = document.elementFromPoint(window.innerWidth / 2, y);
    for (; el && el !== document.body; el = el.parentElement) {
      const { position, top } = getComputedStyle(el);
      if (position !== 'fixed' && position !== 'sticky') continue;
      const box = el.getBoundingClientRect();
      // A sticky header may still sit below its final place before the page scrolls
      const bottom = position === 'sticky' ? box.height + (parseFloat(top) || 0) : box.bottom;
      // Taller than this is an overlay, not a header
      if (bottom < window.innerHeight * 0.4) return bottom;
    }
  }
  return 0;
}

function scrollTo(el: Element, block: ScrollLogicalPosition) {
  const { style } = el as HTMLElement;
  // Leave room for the header, unless the site already does
  const margin = style && parseFloat(getComputedStyle(el).scrollMarginTop) === 0 ? stickyHeaderHeight() : 0;
  if (margin) style.scrollMarginTop = `${margin + 8}px`;
  el.scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'smooth', block });
  if (margin) {
    style.scrollMarginTop = '';
    if (!el.getAttribute('style')) el.removeAttribute('style');
  }
}

/** Outline an element for a moment. An animation leaves none of its styles behind. */
function outline(el: Element, color: string) {
  const on = { outline: `3px solid ${color}`, outlineOffset: '4px' };
  el.animate?.([on, { ...on, offset: 0.8 }, { outline: '3px solid transparent', outlineOffset: '4px' }], {
    duration: 3500,
    easing: 'ease-out',
  });
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function waitFor<T>(find: () => T | null | false, timeoutMs: number): Promise<T | null> {
  const deadline = Date.now() + timeoutMs;
  while (true) {
    const found = find();
    if (found) return found;
    if (Date.now() > deadline) return null;
    await wait(100);
  }
}

/** Resolve a path the model gave to a page on this site, or null when it may not be opened */
export function resolvePage(path: string): URL | null {
  let url: URL;
  try {
    // "pricing" means the page at the root of the site, wherever the visitor is
    url = new URL(path, path.startsWith('#') ? window.location.href : `${window.location.origin}/`);
  } catch {
    return null;
  }
  // new URL() already turns "//other.site" and "javascript:" into another origin
  if (url.origin !== window.location.origin || !/^https?:$/.test(url.protocol)) return null;
  return isActionUrl(url) ? null : url;
}

const samePage = (url: URL) =>
  normalizePath(url.pathname + url.search) === normalizePath(window.location.pathname + window.location.search);

export interface BuiltInActionOptions {
  /** Changes the page without a reload. Without it the browser loads the page. */
  onNavigate?: (href: string) => void;
  /** Outline color for highlights */
  color?: string;
}

/**
 * Runs built-in actions for one chat. A full page load would cut off the answer
 * that is still streaming, so it is held until `finish()`.
 */
export function createBuiltInActions(getOptions: () => BuiltInActionOptions) {
  let pending: { url: URL; section: string } | null = null;

  const showSection = async (section: string, timeoutMs = 0) => {
    const el = await waitFor(() => findSection(section), timeoutMs);
    if (el) scrollTo(el, 'start');
    else console.warn(`ai-site-pilot: no section "${section}" on this page`);
  };

  return {
    async run(name: string, args: Record<string, unknown>): Promise<void> {
      const arg = (key: string) => (typeof args[key] === 'string' ? (args[key] as string).trim() : '');

      if (name === GO_TO_PAGE) {
        const url = resolvePage(arg('path'));
        if (!url) {
          console.warn(`ai-site-pilot: refused to open "${arg('path')}"`);
          return;
        }
        let hash = url.hash.slice(1);
        try {
          hash = decodeURIComponent(hash);
        } catch {
          // Keep the undecoded hash
        }
        const section = arg('section') || hash;
        if (samePage(url)) {
          pending = null;
          if (section) await showSection(section);
          else window.scrollTo({ top: 0, behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
          return;
        }
        const { onNavigate } = getOptions();
        if (!onNavigate) {
          pending = { url, section };
          return;
        }
        onNavigate(url.pathname + url.search + url.hash);
        if (section) {
          // Don't hold up the answer while the router loads the page
          void waitFor(() => samePage(url), 5000).then((arrived) => {
            if (arrived) return wait(150).then(() => showSection(section, 3000));
          });
        }
        return;
      }

      if (name === SCROLL_TO_SECTION) {
        // The model may scroll right after changing page: do it on arrival
        if (pending) pending.section = arg('section');
        else await showSection(arg('section'));
        return;
      }

      if (name === HIGHLIGHT) {
        if (pending) {
          pending.section = arg('target');
          return;
        }
        const el = findElement(arg('target'));
        if (!el) {
          console.warn(`ai-site-pilot: nothing to highlight for "${arg('target')}"`);
          return;
        }
        scrollTo(el, 'center');
        outline(el, getOptions().color || '#f59e0b');
      }
    },

    /** The answer is complete: load the page that was asked for, if any */
    finish() {
      if (!pending) return;
      const { url, section } = pending;
      pending = null;
      if (section) {
        try {
          sessionStorage.setItem(PENDING_KEY, JSON.stringify({ path: normalizePath(url.pathname + url.search), section, at: Date.now() }));
        } catch {
          // Storage is blocked: the page still opens, at the top
        }
      }
      // Leave a moment for the finished answer to be saved
      setTimeout(() => window.location.assign(url.href), 50);
    },

    /** On a new page: scroll to the section that was asked for before it loaded */
    async resume() {
      try {
        const saved = JSON.parse(sessionStorage.getItem(PENDING_KEY) || 'null');
        sessionStorage.removeItem(PENDING_KEY);
        if (!saved || Date.now() - saved.at > PENDING_MAX_AGE_MS) return;
        if (saved.path !== normalizePath(window.location.pathname + window.location.search)) return;
        await showSection(String(saved.section), 3000);
      } catch {
        // Nothing to resume
      }
    },
  };
}

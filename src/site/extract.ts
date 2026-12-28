/**
 * Pulls what the assistant needs out of a page's HTML: title, description,
 * headings, main text, links and section ids.
 */

import { Parser } from 'htmlparser2';

export interface PageSection {
  id: string;
  /** Text of the section's first heading, if it has one */
  heading?: string;
}

export interface PageLink {
  href: string;
  text: string;
}

export interface ExtractedPage {
  title: string;
  siteName: string;
  description: string;
  headings: string[];
  text: string;
  /** Text of the page footer, where contact details often are */
  footer: string;
  links: PageLink[];
  sections: PageSection[];
  canonical: string;
  email: string;
  phone: string;
  noindex: boolean;
  nofollow: boolean;
}

const SKIP = new Set(['script', 'style', 'noscript', 'template', 'svg', 'iframe', 'object', 'canvas', 'select', 'textarea', 'dialog']);
const BLOCK = new Set([
  'p', 'div', 'section', 'article', 'main', 'header', 'footer', 'aside', 'ul', 'ol', 'li', 'table', 'tr', 'br', 'hr',
  'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'blockquote', 'pre', 'figure', 'figcaption', 'dl', 'dt', 'dd', 'form', 'fieldset',
  'details', 'summary', 'button', 'address',
]);
/** Inline elements that are often laid out apart, such as a label next to its value */
const SPACED = new Set(['span', 'a', 'label', 'small', 'td', 'th', 'time', 'strong', 'b']);
const LANDMARK = new Set(['section', 'article', 'div', 'main', 'header', 'footer', 'aside']);
const HEADING = /^h[1-6]$/;
const CONSENT = /(^|[\s_-])(cookie|consent|gdpr)/i;

const clean = (text: string) => text.replace(/\s+/g, ' ').replace(/ ([.,;:!?)])/g, '$1').trim();

/** Collects text line by line, without blank or repeated lines */
class Lines {
  private lines: string[] = [];
  private current = '';

  add(text: string) {
    this.current += text;
  }

  /** End the line, with a mark in front of the next one if given */
  break(prefix = '') {
    const line = clean(this.current);
    if (line && !/^(#+|-)$/.test(line) && line !== this.lines[this.lines.length - 1]) this.lines.push(line);
    this.current = prefix;
  }

  toString(): string {
    this.break();
    return this.lines.join('\n');
  }
}

interface Frame {
  name: string;
  skip: boolean;
  nav: boolean;
  main: boolean;
  footer: boolean;
  /** id of a landmark that has not met its first heading yet */
  section: PageSection | null;
}

export function extractPage(html: string): ExtractedPage {
  const main = new Lines();
  const body = new Lines();
  const footer = new Lines();
  const meta: Record<string, string> = {};
  const headings: string[] = [];
  const links: PageLink[] = [];
  const sections: PageSection[] = [];
  const stack: Frame[] = [];
  let title = '';
  let inTitle = false;
  let hasMain = false;
  let canonical = '';
  let email = '';
  let phone = '';
  let heading: { text: string; id: string } | null = null;
  let link: PageLink | null = null;

  const top = (): Frame | undefined => stack[stack.length - 1];
  const target = () => {
    const frame = top();
    if (frame?.footer) return footer;
    return frame?.main ? main : body;
  };

  /** Keep text on both sides of an inline element from running together */
  const space = (frame: Frame | undefined) => {
    if (heading) heading.text += ' ';
    if (!frame?.nav && !frame?.skip) target().add(' ');
  };

  const parser = new Parser(
    {
      onopentag(name, attrs) {
        const parent = top();
        const hidden =
          'hidden' in attrs ||
          attrs['aria-hidden'] === 'true' ||
          /display\s*:\s*none/i.test(attrs.style ?? '') ||
          CONSENT.test(`${attrs.id ?? ''} ${attrs.class ?? ''}`);
        const isMain = name === 'main' || attrs.role === 'main';
        const frame: Frame = {
          name,
          skip: parent?.skip || SKIP.has(name) || (hidden && name !== 'body' && name !== 'html'),
          nav: parent?.nav || name === 'nav' || attrs.role === 'navigation',
          main: parent?.main || isMain,
          footer: parent?.footer || (name === 'footer' && !parent?.main),
          section: null,
        };
        stack.push(frame);

        if (name === 'title' && !title && !frame.skip) inTitle = true;
        if (name === 'meta') {
          const key = (attrs.name || attrs.property || '').toLowerCase();
          if (key && attrs.content && !meta[key]) meta[key] = clean(attrs.content);
        }
        if (name === 'link' && attrs.rel?.toLowerCase() === 'canonical') canonical = attrs.href ?? '';
        if (frame.skip) return;
        if (isMain) hasMain = true;
        if (SPACED.has(name)) space(frame);

        if (name === 'a' && attrs.href) {
          const href = attrs.href.trim();
          if (/^mailto:/i.test(href)) email ||= href.slice(7).split('?')[0];
          else if (/^tel:/i.test(href)) phone ||= href.slice(4);
          else {
            link = { href, text: '' };
            links.push(link);
          }
        }

        const id = attrs.id ?? '';
        // Ids such as ":r1:" are generated and change on every build
        const usableId = /^[\p{L}_][\p{L}\p{N}_.-]*$/u.test(id) ? id : '';
        if (HEADING.test(name)) {
          heading = { text: '', id: usableId };
          target().break(`${'#'.repeat(Math.min(Number(name[1]) + 2, 6))} `);
        } else {
          if (usableId && LANDMARK.has(name)) frame.section = { id: usableId };
          if (name === 'section' && frame.section) sections.push(frame.section);
          if (!frame.nav && BLOCK.has(name)) target().break(name === 'li' ? '- ' : '');
        }
      },
      ontext(text) {
        if (inTitle) {
          title += text;
          return;
        }
        const frame = top();
        if (frame?.skip) return;
        if (link) link.text += text;
        if (heading) heading.text += text;
        if (!frame?.nav) target().add(text);
      },
      onclosetag(name) {
        const frame = stack.pop();
        if (name === 'title') inTitle = false;
        if (name === 'a' && link) {
          link.text = clean(link.text);
          link = null;
        }
        if (!frame || frame.skip) return;
        if (SPACED.has(name)) space(frame);

        if (HEADING.test(name) && heading) {
          const text = clean(heading.text);
          if (text && !frame.nav) {
            headings.push(text);
            // The heading names itself, or the nearest section it is the first heading of
            const owner = [...stack].reverse().find((f) => f.section);
            if (heading.id) sections.push({ id: heading.id, heading: text });
            else if (owner?.section && !owner.section.heading) {
              owner.section.heading = text;
              if (!sections.includes(owner.section)) sections.push(owner.section);
            }
          }
          heading = null;
        }
        if (!frame.nav && BLOCK.has(name)) {
          stack.push(frame);
          target().break();
          stack.pop();
        }
      },
    },
    { decodeEntities: true, lowerCaseTags: true }
  );
  parser.write(html);
  parser.end();

  const robots = `${meta.robots ?? ''},${meta['ai-site-pilot'] ?? ''}`.toLowerCase();
  const none = /\bnone\b/.test(robots);
  return {
    title: clean(title) || meta['og:title'] || headings[0] || '',
    siteName: meta['og:site_name'] || meta['application-name'] || '',
    description: meta.description || meta['og:description'] || '',
    headings,
    text: (hasMain && main.toString()) || body.toString(),
    footer: footer.toString(),
    links,
    sections,
    canonical,
    email,
    phone,
    noindex: none || /\bnoindex\b/.test(robots),
    nofollow: none || /\bnofollow\b/.test(robots),
  };
}

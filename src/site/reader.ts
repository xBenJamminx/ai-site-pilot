/**
 * Reads a site so the assistant knows what is on it: sitemap.xml first, or the
 * links on the start page when there is none. Only fetches public pages of the
 * same site, without cookies or keys, and follows robots.txt.
 */

import type { SiteContent, SitePage } from '../api/generateSystemPrompt';
import { isActionUrl, normalizePath } from '../actions/urls';
import { extractPage, type ExtractedPage } from './extract';
import { ALLOW_ALL, DISALLOW_ALL, parseRobots, ROBOTS_AGENT, type Robots } from './robots';
import { parseSitemap } from './sitemap';

export interface SiteReaderOptions {
  /** Address of the site, such as 'https://www.example.com'. Reading starts here. */
  url: string;
  /** Most pages to read. Default 25. */
  maxPages?: number;
  /** Largest part of one page to download, in bytes. Default 1,000,000. */
  maxPageBytes?: number;
  /** Longest text kept from one page, in characters. Default 3,000. */
  maxPageLength?: number;
  /**
   * Longest text kept from all pages together, in characters. Default 30,000,
   * about 7,500 tokens. It is sent to the model with every message.
   */
  maxTotalLength?: number;
  /** Read the site again after this many minutes. Default 60. */
  refreshMinutes?: number;
  /** Paths to leave out, with everything below them: ['/blog', '/legal'] */
  exclude?: string[];
  /** Stop reading after this many milliseconds and use what is there. Default 20,000. */
  timeoutMs?: number;
}

export interface SiteReader {
  /**
   * The site's content, read on first use and then kept. Once it is older than
   * `refreshMinutes` this still answers at once and reads the site again in the
   * background. Null when the site could not be read.
   */
  get(): Promise<SiteContent | null>;
  /** What has been read so far, without waiting */
  peek(): SiteContent | null;
  /** Read the site again now, for example from a webhook when you publish */
  refresh(): Promise<SiteContent | null>;
}

const USER_AGENT = `${ROBOTS_AGENT} (+https://github.com/xBenJamminx/ai-site-pilot)`;
const FETCH_TIMEOUT_MS = 8000;
const CONCURRENCY = 4;
const MAX_REDIRECTS = 4;
const MAX_SITEMAPS = 5;
const MAX_SITEMAP_BYTES = 2_000_000;
/** After a failed read, wait this long before trying again */
const RETRY_AFTER_MS = 60_000;
const FILE = /\.(?!html?$|php$|aspx?$|jsp$)[a-z][a-z0-9]{1,4}$/i;

interface Fetched {
  url: URL;
  status: number;
  type: string;
  noindex: boolean;
  text: string;
}

/** Read at most `maxBytes`, so one huge file can't fill the memory */
async function readText(response: Response, maxBytes: number): Promise<string> {
  if (!response.body) return '';
  const charset = /charset=["']?([\w-]+)/i.exec(response.headers.get('content-type') ?? '')?.[1];
  let decoder: TextDecoder;
  try {
    decoder = new TextDecoder(charset || 'utf-8');
  } catch {
    decoder = new TextDecoder();
  }
  const reader = response.body.getReader();
  let text = '';
  let size = 0;
  while (size < maxBytes) {
    const { done, value } = await reader.read();
    if (done) return text + decoder.decode();
    const kept = value.subarray(0, maxBytes - size);
    size += kept.length;
    text += decoder.decode(kept, { stream: true });
  }
  await reader.cancel().catch(() => {});
  return text;
}

const bareHost = (url: URL) => url.host.replace(/^www\./, '');

/** One read of the site */
class Crawl {
  readonly pages: Array<{ url: URL; page: ExtractedPage }> = [];
  private origin: string;
  private robots: Robots = ALLOW_ALL;
  private queue: URL[] = [];
  private seen = new Set<string>();
  private readonly deadline: AbortSignal;

  constructor(private readonly options: Required<SiteReaderOptions>, private start: URL) {
    this.origin = start.origin;
    this.deadline = AbortSignal.timeout(options.timeoutMs);
  }

  /** Fetch a URL of this site. Redirects to another site are not followed. */
  private async fetch(url: URL, maxBytes: number, isStart = false): Promise<Fetched | null> {
    let current = url;
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      const response = await fetch(current.href, {
        redirect: 'manual',
        headers: { 'User-Agent': USER_AGENT, Accept: 'text/html,application/xml;q=0.9,text/plain;q=0.8' },
        signal: AbortSignal.any([this.deadline, AbortSignal.timeout(FETCH_TIMEOUT_MS)]),
      });
      const location = response.headers.get('location');
      if (response.status >= 300 && response.status < 400 && location) {
        await response.body?.cancel().catch(() => {});
        const next = new URL(location, current);
        const sameSite = next.origin === this.origin;
        // The start address may lead to the site's real one: http to https, or to and from www
        const moved = isStart && /^https?:$/.test(next.protocol) && bareHost(next) === bareHost(current);
        if ((!sameSite && !moved) || isActionUrl(next)) return null;
        if (!isStart && !this.robots.isAllowed(next.pathname + next.search)) return null;
        current = next;
        continue;
      }
      return {
        url: current,
        status: response.status,
        type: response.headers.get('content-type') ?? '',
        noindex: /\b(noindex|none)\b/i.test(response.headers.get('x-robots-tag') ?? ''),
        text: response.ok ? await readText(response, maxBytes) : (await response.body?.cancel().catch(() => {}), ''),
      };
    }
    return null;
  }

  private async readRobots(isStart: boolean): Promise<Robots> {
    try {
      const file = await this.fetch(new URL('/robots.txt', this.origin), 500_000, isStart);
      if (!file) return ALLOW_ALL;
      if (file.status >= 500) return DISALLOW_ALL;
      return file.status === 200 && !/html/i.test(file.type) ? parseRobots(file.text) : ALLOW_ALL;
    } catch {
      // The standard: a robots.txt that can't be reached means don't read the site
      return DISALLOW_ALL;
    }
  }

  /** Whether a page may be read, apart from having been read already */
  private accepts(url: URL): boolean {
    if (url.origin !== this.origin || isActionUrl(url) || FILE.test(url.pathname)) return false;
    const path = normalizePath(url.pathname);
    const isExcluded = this.options.exclude.some((prefix) => {
      const excluded = normalizePath(prefix);
      return excluded === '/' ? path === '/' : path === excluded || path.startsWith(`${excluded}/`);
    });
    return !isExcluded && this.robots.isAllowed(url.pathname + url.search);
  }

  private enqueue(address: string, base: URL): boolean {
    let url: URL;
    try {
      url = new URL(address, base);
    } catch {
      return false;
    }
    url.hash = '';
    const key = normalizePath(url.pathname + url.search);
    if (this.seen.has(key) || !this.accepts(url)) return false;
    this.seen.add(key);
    this.queue.push(url);
    return true;
  }

  /**
   * A copy of the site, such as a preview or localhost, often serves a sitemap
   * with the addresses of the live one. Then take the paths and read them here.
   */
  private onThisSite(addresses: string[]): string[] {
    const urls = addresses.flatMap((address) => {
      try {
        return [new URL(address, this.origin)];
      } catch {
        return [];
      }
    });
    if (urls.some((url) => url.origin === this.origin)) return urls.map((url) => url.href);
    return urls.map((url) => this.origin + url.pathname + url.search);
  }

  private async readSitemaps(): Promise<boolean> {
    const pending = this.robots.sitemaps.length > 0 ? this.onThisSite(this.robots.sitemaps) : ['/sitemap.xml'];
    const found: string[] = [];
    for (let read = 0; read < MAX_SITEMAPS && pending.length > 0; read++) {
      try {
        const url = new URL(pending.shift()!, this.origin);
        if (url.origin !== this.origin) continue;
        const file = await this.fetch(url, MAX_SITEMAP_BYTES);
        if (file?.status !== 200) continue;
        const sitemap = parseSitemap(file.text);
        found.push(...sitemap.pages);
        // Pages say more about a site than its posts or products, so read them first
        pending.push(...this.onThisSite(sitemap.sitemaps).sort((a, b) => Number(/page/i.test(b)) - Number(/page/i.test(a))));
      } catch {
        // Go on with the other sitemaps
      }
    }
    // Pages near the root matter most when there are more than may be read
    const depth = (address: string) => address.split('?')[0].split('/').filter(Boolean).length;
    found.sort((a, b) => depth(a) - depth(b));
    return this.onThisSite(found).map((address) => this.enqueue(address, this.start)).some(Boolean);
  }

  private async readPage(url: URL, followLinks: boolean, fetched?: Fetched | null) {
    const file = fetched ?? (await this.fetch(url, this.options.maxPageBytes));
    if (file?.status !== 200 || !/html/i.test(file.type)) return;
    // A redirect can lead to a page that was read already, or one that may not be read
    const finalKey = normalizePath(file.url.pathname + file.url.search);
    if (finalKey !== normalizePath(url.pathname + url.search)) {
      if (this.seen.has(finalKey) || !this.accepts(file.url)) return;
      this.seen.add(finalKey);
    }

    const page = extractPage(file.text);
    if (followLinks && !page.nofollow) {
      for (const link of page.links) {
        // Filters and sorting make endless variations of one page; WordPress pages can be "?page_id=2"
        const query = /\?([^#]*)/.exec(link.href)?.[1];
        if (!query || /^(page_id|p)=\d+$/.test(query)) this.enqueue(link.href, file.url);
      }
    }
    if (page.noindex || file.noindex || this.pages.length >= this.options.maxPages) return;
    this.pages.push({ url: file.url, page });
  }

  /** Fetch the start page if it may be read, and settle on the site's real address */
  private async open(): Promise<Fetched | null> {
    this.robots = await this.readRobots(true);
    if (!this.robots.isAllowed(this.start.pathname + this.start.search)) return null;
    const first = await this.fetch(this.start, this.options.maxPageBytes, true);
    if (!first) throw new Error('its address leads to another site');
    if (first.url.origin !== this.origin) {
      this.origin = first.url.origin;
      this.robots = await this.readRobots(false);
    }
    this.start = first.url;
    this.seen.add(normalizePath(first.url.pathname + first.url.search));
    return this.accepts(first.url) ? first : null;
  }

  async run() {
    const first = await this.open();
    const hasSitemap = await this.readSitemaps();
    if (first) await this.readPage(first.url, !hasSitemap, first);
    else if (!hasSitemap) throw new Error('robots.txt or the exclude option leaves nothing to read');
    if (first && first.status !== 200 && !hasSitemap) throw new Error(`it answered with HTTP ${first.status}`);

    let active = 0;
    // Pages that turn out to be missing don't count, but don't try forever
    let attempts = this.options.maxPages * 2;
    await new Promise<void>((resolve) => {
      const next = () => {
        while (
          active < CONCURRENCY && this.queue.length > 0 && attempts > 0 &&
          this.pages.length + active < this.options.maxPages && !this.deadline.aborted
        ) {
          active++;
          attempts--;
          this.readPage(this.queue.shift()!, !hasSitemap)
            .catch(() => {}) // One broken page doesn't stop the rest
            .finally(() => {
              active--;
              next();
            });
        }
        if (active === 0) resolve();
      };
      next();
    });
  }

  /** What was read, trimmed to the size limits */
  toContent(): SiteContent | null {
    if (this.pages.length === 0) return null;
    const startKey = normalizePath(this.start.pathname);
    const pages = [...this.pages].sort(
      (a, b) => Number(normalizePath(b.url.pathname) === startKey) - Number(normalizePath(a.url.pathname) === startKey)
    );

    // Lines that most pages repeat, such as a newsletter box, are kept once
    const counts = new Map<string, number>();
    for (const { page } of pages) {
      for (const line of new Set(page.text.split('\n'))) counts.set(line, (counts.get(line) ?? 0) + 1);
    }
    const isRepeated = (line: string) => pages.length >= 4 && counts.get(line)! > pages.length / 2;

    let remaining = this.options.maxTotalLength;
    const readPages: SitePage[] = pages.map(({ url, page }, index) => {
      const lines = page.text.split('\n').filter((line) => index === 0 || !isRepeated(line));
      const share = Math.floor(remaining / (pages.length - index));
      const text = lines.join('\n').slice(0, Math.min(this.options.maxPageLength, share));
      remaining -= text.length;
      return {
        path: normalizePath(url.pathname + url.search),
        title: page.title.slice(0, 200),
        ...(page.description && { description: page.description.slice(0, 300) }),
        headings: page.headings.slice(0, 30).map((heading) => heading.slice(0, 120)),
        sections: page.sections.slice(0, 30).map(({ id, heading }) => ({ id, ...(heading && { heading: heading.slice(0, 120) }) })),
        text,
      };
    });

    const known = new Set(readPages.map((page) => page.path));
    const otherPages: Array<{ path: string; title: string }> = [];
    for (const { url, page } of pages) {
      for (const link of page.links) {
        if (otherPages.length >= 50) break;
        let target: URL;
        try {
          target = new URL(link.href, url);
        } catch {
          continue;
        }
        const path = normalizePath(target.pathname);
        if (target.search || !link.text || known.has(path) || !this.accepts(target)) continue;
        known.add(path);
        otherPages.push({ path, title: link.text.slice(0, 100) });
      }
    }

    // Pages in the sitemap that were over the limit: only their address is known
    for (const url of this.queue) {
      if (otherPages.length >= 50) break;
      const path = normalizePath(url.pathname + url.search);
      if (known.has(path)) continue;
      known.add(path);
      otherPages.push({ path, title: path });
    }

    const home = pages[0].page;
    const email = pages.find(({ page }) => page.email)?.page.email;
    const phone = pages.find(({ page }) => page.phone)?.page.phone;
    return {
      name: home.siteName || home.title || this.start.hostname,
      ...(home.description && { description: home.description }),
      ...((email || phone) && { contact: { ...(email && { email }), ...(phone && { phone }) } }),
      ...(home.footer && { footer: home.footer.slice(0, 600) }),
      readPages,
      ...(otherPages.length > 0 && { otherPages }),
    };
  }
}

/**
 * Create a reader for your site. `createHandler({ site: 'https://...' })` makes
 * one for you; create it yourself to refresh it when you publish.
 *
 * @example
 * ```ts
 * export const site = createSiteReader({ url: 'https://www.example.com', exclude: ['/blog'] });
 * export const POST = createHandler({ site });
 * // In a publish webhook: await site.refresh();
 * ```
 */
export function createSiteReader(input: string | SiteReaderOptions): SiteReader {
  const given = typeof input === 'string' ? { url: input } : input;
  const options: Required<SiteReaderOptions> = {
    maxPages: 25,
    maxPageBytes: 1_000_000,
    maxPageLength: 3000,
    maxTotalLength: 30_000,
    refreshMinutes: 60,
    exclude: [],
    timeoutMs: 20_000,
    ...Object.fromEntries(Object.entries(given).filter(([, value]) => value !== undefined)),
    url: given.url,
  };
  const start = new URL(options.url);
  if (!/^https?:$/.test(start.protocol)) throw new Error('ai-site-pilot: the site address must start with https:// or http://');

  let content: SiteContent | null = null;
  let readAt = 0;
  let failedAt = 0;
  let crawl: Crawl | null = null;
  let running: Promise<SiteContent | null> | null = null;

  const read = async () => {
    const current = new Crawl(options, start);
    crawl = current;
    try {
      await current.run();
    } catch (error) {
      console.error(`ai-site-pilot: could not read ${start.host}: ${error instanceof Error ? error.message : 'unknown error'}`);
    }
    const result = current.toContent();
    if (result) {
      content = result;
      readAt = Date.now();
      failedAt = 0;
    } else {
      // Keep the previous content: old answers beat none
      failedAt = Date.now();
    }
    crawl = null;
    running = null;
    return content;
  };
  const refresh = () => (running ??= read());

  return {
    refresh,
    peek: () => content ?? crawl?.toContent() ?? null,
    async get() {
      const recentlyFailed = Date.now() - failedAt < RETRY_AFTER_MS;
      if (content) {
        const isOld = Date.now() - readAt > options.refreshMinutes * 60_000;
        if (isOld && !recentlyFailed) void refresh();
        return content;
      }
      return recentlyFailed ? null : refresh();
    },
  };
}

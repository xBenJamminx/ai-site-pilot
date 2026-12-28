import { Parser } from 'htmlparser2';

export interface Sitemap {
  pages: string[];
  /** Further sitemaps, when this file is an index */
  sitemaps: string[];
}

export function parseSitemap(xml: string): Sitemap {
  const result: Sitemap = { pages: [], sitemaps: [] };
  let parent = '';
  let loc: string | null = null;

  const parser = new Parser(
    {
      onopentagname(name) {
        if (name === 'url' || name === 'sitemap') parent = name;
        // image:loc and video:loc are other tags, so only the page's own address counts
        if (name === 'loc') loc = '';
      },
      ontext(text) {
        if (loc !== null) loc += text;
      },
      onclosetag(name, isImplied) {
        if (name === 'loc' && loc !== null) {
          // Implied means the file was cut off in the middle of this address
          const url = loc.trim();
          if (url && !isImplied) (parent === 'sitemap' ? result.sitemaps : result.pages).push(url);
          loc = null;
        }
        if (name === parent) parent = '';
      },
    },
    { xmlMode: true, decodeEntities: true }
  );
  parser.write(xml);
  parser.end();
  return result;
}

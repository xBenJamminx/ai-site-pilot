/**
 * robots.txt (RFC 9309): which paths may be read, and where the sitemaps are.
 */

export const ROBOTS_AGENT = 'ai-site-pilot';

interface Rule {
  allow: boolean;
  /** The path pattern split at each "*" */
  parts: string[];
  anchored: boolean;
  length: number;
}

export interface Robots {
  isAllowed(path: string): boolean;
  sitemaps: string[];
}

/** Match without a regular expression, so a hostile pattern can't make it slow */
function matches(rule: Rule, path: string): boolean {
  const { parts, anchored } = rule;
  if (!path.startsWith(parts[0])) return false;
  if (parts.length === 1) return !anchored || path === parts[0];

  let position = parts[0].length;
  for (const part of parts.slice(1, -1)) {
    const found = path.indexOf(part, position);
    if (found === -1) return false;
    position = found + part.length;
  }
  const last = parts[parts.length - 1];
  return anchored ? path.length - last.length >= position && path.endsWith(last) : path.includes(last, position);
}

export function parseRobots(text: string): Robots {
  const groups: Array<{ agents: string[]; rules: Rule[] }> = [];
  const sitemaps: string[] = [];
  let current: (typeof groups)[number] | null = null;
  let lastWasAgent = false;

  for (const rawLine of text.split(/\r\n|\r|\n/)) {
    const line = rawLine.replace(/#.*/, '');
    const colon = line.indexOf(':');
    if (colon === -1) continue;
    const key = line.slice(0, colon).trim().toLowerCase();
    const value = line.slice(colon + 1).trim();

    if (key === 'sitemap') {
      if (value) sitemaps.push(value);
    } else if (key === 'user-agent') {
      if (!current || !lastWasAgent) {
        current = { agents: [], rules: [] };
        groups.push(current);
      }
      current.agents.push(value.toLowerCase());
      lastWasAgent = true;
    } else if (key === 'allow' || key === 'disallow') {
      lastWasAgent = false;
      if (!current || !value) continue;
      const anchored = value.endsWith('$');
      const pattern = anchored ? value.slice(0, -1) : value;
      current.rules.push({ allow: key === 'allow', parts: pattern.split('*'), anchored, length: value.length });
    }
  }

  const own = groups.filter((g) => g.agents.includes(ROBOTS_AGENT));
  const rules = (own.length > 0 ? own : groups.filter((g) => g.agents.includes('*'))).flatMap((g) => g.rules);

  return {
    sitemaps,
    isAllowed(path) {
      // The longest matching rule wins; on a tie, allow does
      let best: Rule | null = null;
      for (const rule of rules) {
        if (!matches(rule, path)) continue;
        if (!best || rule.length > best.length || (rule.length === best.length && rule.allow)) best = rule;
      }
      return best ? best.allow : true;
    },
  };
}

export const ALLOW_ALL: Robots = { sitemaps: [], isAllowed: () => true };
export const DISALLOW_ALL: Robots = { sitemaps: [], isAllowed: () => false };

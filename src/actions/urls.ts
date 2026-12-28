/**
 * Links that do something when they are opened, such as logging out or adding
 * to a cart. The site reader never fetches them and the built-in "go to page"
 * action never opens them.
 */

const ACTION_SEGMENTS = /^(log-?out|log-?off|sign-?out|unsubscribe|delete|remove|destroy|deactivate|wp-login\.php|wp-admin)$/;
const ACTION_PATHS = /\/cart\/(add|change|clear|update|remove|\d+:\d+)|\/(basket|bag)\/(add|remove|clear)/;
const ACTION_PARAMS = /^(action|do|delete|remove|logout|add-to-cart|add_to_cart|remove_item|undo_item|_wpnonce|nonce|token)$/;

export function isActionUrl(url: URL): boolean {
  let path = url.pathname;
  try {
    path = decodeURIComponent(path);
  } catch {
    // Keep the undecoded path
  }
  path = path.toLowerCase();
  if (path.split('/').some((segment) => ACTION_SEGMENTS.test(segment))) return true;
  if (ACTION_PATHS.test(path)) return true;
  return [...url.searchParams.keys()].some((key) => ACTION_PARAMS.test(key.toLowerCase()));
}

/** "/pricing/" and "/pricing" are the same page */
export function normalizePath(path: string): string {
  const [pathname, search] = path.split('#')[0].split('?');
  const trimmed = pathname.replace(/\/index\.html?$/i, '/').replace(/\/+$/, '') || '/';
  return search ? `${trimmed}?${search}` : trimmed;
}

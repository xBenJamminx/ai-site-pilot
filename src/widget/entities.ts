/**
 * Decodes "&copy;" and the like in Markdown, with the browser's own table. The
 * package this replaces creates its element on import, which breaks imports on
 * a server, or brings a table of 2,000 names.
 */

let element: HTMLElement | undefined;

export function decodeNamedCharacterReference(value: string): string | false {
  // Names are letters and digits only, so this can't be used to insert markup
  if (!/^[a-z0-9]+$/i.test(value)) return false;
  const reference = `&${value};`;
  try {
    element ??= document.createElement('i');
    element.innerHTML = reference;
  } catch {
    // A page with Trusted Types blocks innerHTML: show the text as written
    return false;
  }
  const character = element.textContent ?? '';
  // Browsers also accept a name without its semicolon: "&notit;" becomes "¬it;"
  if (character.endsWith(';') && value !== 'semi') return false;
  return character === reference ? false : character;
}

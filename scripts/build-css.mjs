/**
 * Builds the stylesheets:
 *
 * - dist/styles.css      The package's own rules. For sites that use Tailwind
 *                        and scan this package, as before.
 * - dist/standalone.css  The same rules plus a scoped reset and the Tailwind
 *                        utilities the widget uses. For every other site.
 *
 * Every rule in standalone.css is limited to .pilot-container, so it neither
 * touches the page nor loses to the page's own element styles.
 *
 * `buildWidgetCss` returns the same CSS for the script-tag build's shadow root.
 */

import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import postcss from 'postcss';
import tailwindcss from 'tailwindcss';

const root = fileURLToPath(new URL('..', import.meta.url));
const SCOPE = '.pilot-container';

const tailwindConfig = {
  content: [`${root}src/components/**/*.tsx`],
  corePlugins: { preflight: false, container: false },
};

/** Limit every selector to the widget, and rename animations so they can't replace the page's */
const scopeToWidget = {
  postcssPlugin: 'scope-to-widget',
  OnceExit(sheet) {
    const names = new Set();
    sheet.walkAtRules('keyframes', (rule) => {
      names.add(rule.params);
      rule.params = `pilot-${rule.params}`;
    });
    sheet.walkDecls(/^animation(-name)?$/, (decl) => {
      decl.value = decl.value.replace(/[\w-]+/g, (word) => (names.has(word) ? `pilot-${word}` : word));
    });
    sheet.walkRules((rule) => {
      if (rule.parent.type === 'atrule' && rule.parent.name === 'keyframes') return;
      const selectors = rule.selectors.filter((selector) => selector !== '::backdrop');
      if (selectors.length === 0) {
        rule.remove();
        return;
      }
      rule.selectors = selectors.map((selector) => (selector.startsWith(SCOPE) ? selector : `${SCOPE} ${selector}`));
    });
  },
};

export async function buildStandaloneCss() {
  const [base, own] = await Promise.all([
    readFile(`${root}src/standalone-base.css`, 'utf8'),
    readFile(`${root}src/styles.css`, 'utf8'),
  ]);
  // The package's own rules come last so they win over utilities, as they do on Tailwind sites
  const source = `@tailwind base;\n${base}\n@tailwind utilities;\n@tailwind variants;\n${own}`;
  const result = await postcss([tailwindcss(tailwindConfig), scopeToWidget]).process(source, { from: undefined });
  return result.css;
}

/** rem follows the page's root font size, which many themes set to 10px. The script-tag build uses px. */
export async function buildWidgetCss() {
  const host = await readFile(`${root}src/widget/host.css`, 'utf8');
  return `${host}\n${await buildStandaloneCss()}`
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(\d*\.?\d+)rem\b/g, (_, n) => `${+(Number(n) * 16).toFixed(3)}px`)
    .replace(/\n\s*/g, '\n')
    .trim();
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await mkdir(`${root}dist`, { recursive: true });
  await copyFile(`${root}src/styles.css`, `${root}dist/styles.css`);
  await writeFile(`${root}dist/standalone.css`, await buildStandaloneCss());
}

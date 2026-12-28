// A test site with the real handler and a mock model, opened in Chromium
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { createHandler } from 'ai-site-pilot/api';
import { toNodeHandler } from 'ai-site-pilot/node';
import { build } from 'esbuild';
import { chromium } from 'playwright';
import { listen, mockModel } from '../test/helpers.mjs';

const dist = new URL('../dist/', import.meta.url);

/** Styles of the kind themes ship, which would wreck an unprotected widget */
export const HOSTILE_CSS = `
  html { font-size: 10px }
  * { letter-spacing: 1px }
  button { background: red; border: 5px solid lime; padding: 30px; text-transform: uppercase; border-radius: 0; width: 100% }
  input { border: 4px solid blue; background: yellow; height: 80px }
  svg { width: 100px; height: 100px; display: inline }
  p, li, a { font-size: 40px; color: green; margin: 50px }
  .flex { display: block } .hidden { display: block } .p-4 { padding: 100px }`;

const spacer = '<div style="height:2000px">.</div>';
const body = {
  '/': `<h1>Home</h1><button id="buy" onclick="window.bought = true">Buy now</button>${spacer}<h2 id="team">Our Team</h2><p>Ada</p>${spacer}`,
  '/pricing': `<h1>Pricing</h1>${spacer}<h2>Plans &amp; costs</h2>${spacer}`,
};

/** Pass your own handler settings and pages to use something else than the mock model */
export async function setup({ handlerConfig, pages = body } = {}) {
  const model = await mockModel();
  let chat;
  const assets = {
    '/widget.js': ['text/javascript', await readFile(new URL('widget.js', dist))],
    '/widget.mjs': ['text/javascript', await readFile(new URL('widget/index.mjs', dist))],
    '/standalone.css': ['text/css', await readFile(new URL('standalone.css', dist))],
  };
  let head = '';
  let headers = {};

  const site = await listen((req, res) => {
    const { pathname } = new URL(req.url, 'http://x');
    if (pathname === '/api/chat') return chat(req, res);
    if (assets[pathname]) return res.writeHead(200, { 'Content-Type': assets[pathname][0] }).end(assets[pathname][1]);
    if (!pages[pathname]) return res.writeHead(404).end();
    res.writeHead(200, { 'Content-Type': 'text/html', ...headers });
    res.end(`<!doctype html><html><head><meta name="viewport" content="width=device-width">${head}</head><body>${pages[pathname]}</body></html>`);
  });
  chat = toNodeHandler(createHandler(handlerConfig?.(site.origin)
    ?? { baseURL: model.baseURL, apiKey: 'k', model: 'm', systemPrompt: 'P', builtInActions: true, allowedOrigins: '*' }));
  const executablePath = process.env.CHROMIUM_PATH || (existsSync('/opt/pw-browsers/chromium') ? '/opt/pw-browsers/chromium' : undefined);
  const browser = await chromium.launch({ executablePath });

  return {
    model,
    site,
    /** Open a page of the site with this in its <head> */
    async open(markup, { path = '/', headers: extra = {}, ...options } = {}) {
      head = markup;
      headers = extra;
      const page = await browser.newPage({ viewport: { width: 1000, height: 800 }, reducedMotion: 'reduce', ...options });
      page.setDefaultTimeout(5000);
      page.errors = [];
      page.on('pageerror', (error) => page.errors.push(String(error)));
      page.on('console', (message) => {
        if (message.type() === 'error' && !/favicon|404/.test(message.text())) page.errors.push(message.text());
      });
      await page.goto(site.origin + path);
      return page;
    },
    /** Bundle a React app that uses the package as a site would */
    async bundle(source) {
      const result = await build({
        stdin: { contents: source, loader: 'tsx', resolveDir: new URL('..', import.meta.url).pathname },
        bundle: true, write: false, format: 'iife', jsx: 'automatic', define: { 'process.env.NODE_ENV': '"development"' },
      });
      assets['/app.js'] = ['text/javascript', result.outputFiles[0].contents];
    },
    async close() {
      await browser.close();
      await site.close();
      await model.close();
    },
  };
}

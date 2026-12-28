// The script-tag build on plain pages
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { after, before, beforeEach, test } from 'node:test';
import { text, toolCall } from '../test/helpers.mjs';
import { HOSTILE_CSS, setup } from './setup.mjs';

let t;
before(async () => { t = await setup(); });
after(() => t.close());
beforeEach(() => { t.model.requests = []; t.model.replies = []; });

const TAG = '<script src="/widget.js" data-api-endpoint="/api/chat" defer></script>';
const openChat = (page) => page.getByRole('button', { name: 'Open chat' }).click();
const box = (page) => page.getByRole('textbox');
const say = async (page, message) => {
  await box(page).fill(message);
  await box(page).press('Enter');
};
const inView = (page, selector) => page.waitForFunction((s) => {
  const { top } = document.querySelector(s).getBoundingClientRect();
  return top > -2 && top < innerHeight;
}, selector);

test('one tag is enough to chat', async () => {
  const page = await t.open(`<script src="/widget.js" data-api-endpoint="/api/chat" data-title="Ask Acme" data-accent="pink"
    data-suggestions="Show pricing | Meet the team" data-welcome-message="Welcome!" defer></script>`);
  await openChat(page);
  await page.getByText('Ask Acme').waitFor();
  await page.getByText('Welcome!').waitFor();
  await page.getByText('Meet the team').waitFor();
  t.model.replies = [[text('We have **two** plans.')]];
  await page.getByText('Show pricing').click();
  await page.locator('strong', { hasText: 'two' }).waitFor();
  assert.equal(t.model.requests[0].messages.at(-1).content, 'Show pricing');
  assert.deepEqual(page.errors, []);
  await page.close();
});

test('the page and the chat do not affect each other\'s look', async () => {
  const measure = async (markup) => {
    const page = await t.open(markup + TAG);
    await openChat(page);
    t.model.replies = [[text('Hello [there](/pricing)\n\n- one')]];
    await say(page, 'Hi');
    await page.getByText('one').waitFor();
    const looks = await page.evaluate(() => {
      const root = document.querySelector('#ai-site-pilot').shadowRoot;
      const all = [...root.querySelectorAll('.pilot-panel, .pilot-panel *')].map((el) => {
        const { width, height } = el.getBoundingClientRect();
        const s = getComputedStyle(el);
        return [el.tagName, Math.round(width), Math.round(height), s.color, s.backgroundColor, s.fontSize, s.letterSpacing, s.borderTopWidth].join();
      });
      const buy = getComputedStyle(document.querySelector('#buy'));
      return { all, buy: [buy.padding, buy.backgroundColor, buy.display].join() };
    });
    await page.close();
    return looks;
  };
  const clean = await measure('');
  const hostile = await measure(`<style>${HOSTILE_CSS}</style>`);
  assert.ok(clean.all.length > 30);
  assert.deepEqual(hostile.all, clean.all);
  assert.match(hostile.buy, /30px,rgb\(255, 0, 0\)/);
});

test('settings can come from window.SitePilotConfig, with handlers for the site\'s own tools', async () => {
  const page = await t.open(`<script>window.SitePilotConfig = { apiEndpoint: '/api/chat', defaultOpen: true, title: 'Config title',
    actions: { filter: (args) => { window.filtered = args } } }</script><script src="/widget.js"></script>`);
  await page.getByText('Config title').waitFor();
  await page.evaluate(() => { window.off = window.SitePilot.registerAction('sort', (args) => { window.sorted = args; }); });
  t.model.replies = [[toolCall('filter', { by: 'red' })], [toolCall('sort', { by: 'price' })], [text('Done')]];
  await say(page, 'Go');
  await page.getByText('Done').waitFor();
  assert.deepEqual(await page.evaluate(() => [window.filtered, window.sorted]), [{ by: 'red' }, { by: 'price' }]);
  await page.close();
});

test('open, close, toggle, init again and destroy', async () => {
  const page = await t.open(TAG);
  const call = (name, arg) => page.evaluate(([n, a]) => window.SitePilot[n](a), [name, arg]);
  await call('open');
  await box(page).waitFor();
  await call('close');
  await box(page).waitFor({ state: 'detached' });
  await call('toggle');
  await box(page).waitFor();
  await page.getByRole('button', { name: 'Close chat' }).click();
  await call('toggle');
  await box(page).waitFor();
  await call('init', { apiEndpoint: '/api/chat', title: 'Second' });
  await page.getByText('Second').waitFor();
  assert.equal(await page.locator('#ai-site-pilot').count(), 1);
  await call('destroy');
  assert.equal(await page.locator('#ai-site-pilot').count(), 0);
  assert.deepEqual(page.errors, []);
  await page.close();
});

test('the open panel is remembered at once, even when the page goes away right after', async () => {
  const page = await t.open(TAG);
  await page.evaluate(() => {
    window.SitePilot.open();
    window.SitePilot.close();
    window.SitePilot.open();
    window.SitePilot.init({ apiEndpoint: '/api/chat', title: 'Second' });
  });
  await page.getByText('Second').waitFor();
  await page.evaluate(() => { window.SitePilot.close(); location.reload(); });
  await page.waitForLoadState();
  await page.getByRole('button', { name: 'Open chat' }).waitFor();
  await page.close();
});

test('the menu, full screen and theme work inside the shadow root', async () => {
  const page = await t.open(`<script>window.SitePilotConfig = { apiEndpoint: '/api/chat', defaultOpen: true, features: { clearChat: true },
    theme: { accentColor: '#00ff00', position: 'top-left' } }</script><script src="/widget.js" defer></script>`);
  await say(page, 'Hi');
  await page.getByText('Hello').waitFor();
  await page.getByRole('button', { name: 'Full screen' }).click();
  const panel = page.locator('.pilot-panel');
  assert.ok((await panel.boundingBox()).width > 900);
  await page.getByRole('button', { name: 'More options' }).click();
  await page.getByRole('menuitem', { name: 'Start over' }).click();
  await page.getByText('Hello').waitFor({ state: 'detached' });
  await page.getByRole('button', { name: 'Exit full screen' }).click();
  const { x, y, width } = await panel.boundingBox();
  assert.ok(x < 50 && y < 120 && width === 400, JSON.stringify({ x, y, width }));
  assert.equal(await panel.evaluate((el) => getComputedStyle(el.querySelector('.pilot-input-container')).borderRadius), '16px');
  assert.match(await panel.evaluate((el) => getComputedStyle(el).getPropertyValue('--pilot-accent-h')), /120/);
  await page.close();
});

test('the panel can be dragged, and stays on the screen', async () => {
  const page = await t.open(`<script>window.SitePilotConfig = { apiEndpoint: '/api/chat', defaultOpen: true, features: { draggable: true } }</script><script src="/widget.js" defer></script>`);
  const title = page.getByText('AI Assistant');
  const panel = page.locator('.pilot-panel');
  const start = await panel.boundingBox();
  const drag = async (dx, dy) => {
    const b = await title.boundingBox();
    await page.mouse.move(b.x + 5, b.y + 5);
    await page.mouse.down();
    await page.mouse.move(b.x + 5 + dx, b.y + 5 + dy, { steps: 5 });
    await page.mouse.up();
  };
  await page.waitForTimeout(400);
  await drag(-100, -20);
  await page.waitForTimeout(400);
  const moved = await panel.boundingBox();
  assert.ok(Math.abs(moved.x - start.x + 100) < 3 && Math.abs(moved.y - start.y + 20) < 3, JSON.stringify([start, moved]));
  await drag(-2000, 0);
  await page.waitForTimeout(400);
  assert.ok((await panel.boundingBox()).x >= -1);
  await page.close();
});

test('goes to a page after the answer, keeps the conversation and scrolls on arrival', async () => {
  const page = await t.open(TAG);
  await openChat(page);
  t.model.replies = [[toolCall('pilot_go_to_page', { path: '/pricing', section: 'plans & costs' })], [text('Here are the plans.')]];
  await say(page, 'Show plans');
  await page.waitForURL('**/pricing');
  await page.getByText('Here are the plans.').waitFor(); // Restored, with the panel still open
  await page.getByText('Show plans').waitFor();
  await inView(page, 'h2');
  // The conversation goes on where it was
  await say(page, 'Thanks');
  await page.getByText('Hello').waitFor();
  assert.equal(t.model.requests.at(-1).messages.length, 4);
  assert.deepEqual(page.errors, []);
  await page.close();
});

test('with onNavigate the page is not reloaded', async () => {
  const page = await t.open(`<script>window.SitePilotConfig = { apiEndpoint: '/api/chat', defaultOpen: true,
    onNavigate: (href) => { window.went = href; history.pushState({}, '', href); } }</script><script src="/widget.js" defer></script>`);
  t.model.replies = [[toolCall('pilot_go_to_page', { path: '/pricing' })], [text('There')]];
  await say(page, 'Go');
  await page.getByText('There', { exact: true }).waitFor();
  assert.equal(await page.evaluate(() => window.went), '/pricing');
  await page.close();
});

test('refuses other sites and links that act, even when called directly', async () => {
  const page = await t.open(TAG);
  // An endpoint that does not check, such as a custom one
  await page.route('**/api/chat', (route, request) => {
    const path = JSON.parse(request.postData()).messages.at(-1).content;
    route.fulfill({ contentType: 'text/event-stream', body: `data: ${JSON.stringify({ type: 'tool', name: 'pilot_go_to_page', args: { path } })}\n\ndata: {"type":"text","content":"ok"}\n\ndata: {"type":"done"}\n\n` });
  });
  await openChat(page);
  const url = page.url();
  for (const path of ['https://evil.test/', '//evil.test', 'javascript:window.hacked=1', '/logout', '/cart/add?id=1']) {
    await say(page, path);
    await page.waitForTimeout(200);
    assert.equal(page.url(), url, path);
  }
  assert.equal(await page.evaluate(() => window.hacked), undefined);
  await page.close();
});

test('scrolls by id or heading, highlights without clicking, and leaves no trace', async () => {
  const page = await t.open(TAG);
  await openChat(page);
  const run = async (name, args) => {
    t.model.replies = [[toolCall(name, args)], [text('ok')]];
    await page.evaluate(() => scrollTo(0, 0));
    await say(page, 'Go');
  };
  for (const section of ['team', '#team', 'our team']) {
    await run('pilot_scroll_to_section', { section });
    await inView(page, '#team');
    await page.waitForTimeout(150);
  }
  await page.evaluate(() => scrollTo(0, 3000));
  await run('pilot_highlight', { target: 'buy now' });
  await page.waitForFunction(() => document.querySelector('#buy').getAnimations().length === 1);
  await inView(page, '#buy');
  assert.equal(await page.evaluate(() => window.bought), undefined);
  assert.equal(await page.evaluate(() => document.querySelector('#buy').getAttribute('style')), null);
  await page.close();
});

test('a header that stays at the top does not cover the section', async () => {
  const page = await t.open(`${TAG}<style>h1 { position: sticky; top: 0; height: 90px; margin: 0; background: white }</style>`);
  await openChat(page);
  t.model.replies = [[toolCall('pilot_scroll_to_section', { section: 'team' })], [text('ok then')]];
  await say(page, 'Go');
  await page.getByText('ok then').waitFor();
  const { top, style } = await page.evaluate(() => {
    const el = document.querySelector('#team');
    return { top: el.getBoundingClientRect().top, style: el.getAttribute('style') };
  });
  assert.ok(top >= 90 && top < 120, String(top));
  assert.equal(style, null);
  await page.close();
});

test('a registered action replaces a built-in one', async () => {
  const page = await t.open(TAG);
  await page.evaluate(() => window.SitePilot.registerAction('pilot_scroll_to_section', (args) => { window.mine = args.section; }));
  await openChat(page);
  t.model.replies = [[toolCall('pilot_scroll_to_section', { section: 'team' })], [text('ok then')]];
  await say(page, 'Go');
  await page.getByText('ok then').waitFor();
  assert.equal(await page.evaluate(() => window.mine), 'team');
  assert.equal(await page.evaluate(() => scrollY), 0);
  await page.close();
});

test('works from another domain and under a strict Content-Security-Policy', async () => {
  const api = t.site.origin.replace('127.0.0.1', 'localhost');
  const page = await t.open(`<script src="/widget.js" data-api-endpoint="${api}/api/chat" data-open defer></script>`, {
    headers: { 'Content-Security-Policy': `default-src 'none'; script-src 'self'; connect-src ${api}` },
  });
  await say(page, 'Hi');
  await page.getByText('Hello').waitFor();
  assert.equal((await page.locator('.pilot-panel').boundingBox()).width, 400);
  await page.close();
});

test('imports as a module, for bundled sites without React', async () => {
  const page = await t.open(`<script type="module">import { init } from '/widget.mjs'; init({ apiEndpoint: '/api/chat', defaultOpen: true });</script>`);
  await say(page, 'Hi');
  await page.getByText('Hello').waitFor();
  await page.close();
});

test('fits a phone', async () => {
  const page = await t.open(TAG, { viewport: { width: 375, height: 667 } });
  await openChat(page);
  const { x, y, width, height } = await page.locator('.pilot-panel').boundingBox();
  assert.ok(x >= 0 && y >= 0 && x + width <= 375 && y + height <= 667, JSON.stringify({ x, y, width, height }));
  await page.close();
});

test('the plain HTML example works', async () => {
  const page = await t.open('');
  await page.route('https://cdn.jsdelivr.net/**', async (route) => route.fulfill({ response: await route.fetch({ url: `${t.site.origin}/widget.js` }) }));
  await page.route('http://localhost:8787/**', async (route) => route.continue({ url: `${t.site.origin}/api/chat` }));
  await page.setContent(await readFile(new URL('../examples/html/index.html', import.meta.url), 'utf8'));
  await page.getByRole('button', { name: 'Open chat' }).click();
  t.model.replies = [[toolCall('open_plan', { id: 'pro' })], [text('Pro is open')]];
  await page.getByText('Show me the plans').click();
  await page.getByText('Pro is open').waitFor();
  assert.equal(await page.evaluate(() => document.getElementById('pro').open), true);
  await page.close();
});

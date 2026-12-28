// The whole thing with a real model: npm run test:live, with AI_GATEWAY_API_KEY set.
// Or any OpenAI-compatible API: LIVE_BASE_URL, LIVE_MODEL and, if it needs one, LIVE_API_KEY.
// Costs a fraction of a cent. Not part of the other test runs.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { setup } from './setup.mjs';

const spacer = '<div style="height:2000px"></div>';
const pages = {
  '/': `<h1>Acme Studio</h1><p>We design websites for bakeries.</p><a href="/pricing">Pricing</a>${spacer}
    <section id="team"><h2>Our team</h2><p>Ada Lovelace leads design.</p></section>${spacer}
    <button id="demo" onclick="window.clicked = true">Book a demo</button>`,
  '/pricing': `<h1>Pricing</h1><p>Starter costs $13 a month.</p>${spacer}
    <section id="pro"><h2>Pro plan</h2><p>Pro costs $47 a month.</p></section>${spacer}`,
};

const { AI_GATEWAY_API_KEY, LIVE_BASE_URL, LIVE_API_KEY, LIVE_MODEL } = process.env;
if (!AI_GATEWAY_API_KEY && !LIVE_BASE_URL) throw new Error('Set AI_GATEWAY_API_KEY or LIVE_BASE_URL to run the live test');
const provider = LIVE_BASE_URL ? { baseURL: LIVE_BASE_URL, apiKey: LIVE_API_KEY || 'none' } : {};
// A model on your own computer can take minutes for one answer
const answerTimeout = LIVE_BASE_URL ? 600_000 : 60_000;

let t;
before(async () => { t = await setup({ pages, handlerConfig: (site) => ({ site, model: LIVE_MODEL, ...provider }) }); });
after(() => t.close());

/** Ask one question in a fresh chat on the home page. Collects the tools the model called. */
async function ask(question) {
  const page = await t.open('<script src="/widget.js" data-api-endpoint="/api/chat" data-open defer></script>');
  await page.getByRole('textbox').fill(question);
  const response = page.waitForResponse('**/api/chat', { timeout: answerTimeout });
  await page.getByRole('textbox').press('Enter');
  const events = (await (await response).text()).split('\n').filter((l) => l.startsWith('data: ')).map((l) => JSON.parse(l.slice(6)));
  const tools = events.filter((e) => e.type === 'tool').map(({ name, args }) => ({ name, args }));
  const answer = events.filter((e) => e.type === 'text').map((e) => e.content).join('');
  console.log(JSON.stringify({ question, tools, answer }));
  assert.ok(!events.some((e) => e.type === 'error'), 'the model call failed');
  return { page, tools, answer };
}
const inView = (page, selector) => page.waitForFunction((s) => {
  const el = document.querySelector(s);
  return el && el.getBoundingClientRect().top > -2 && el.getBoundingClientRect().top < innerHeight;
}, selector);

test('answers from a page it read by itself', async () => {
  const { page, answer } = await ask('How much is the Pro plan?');
  assert.match(answer, /47/);
  await page.close();
});

test('goes to a page', async () => {
  const { page, tools } = await ask('Take me to the pricing page');
  assert.ok(tools.some((tool) => tool.name === 'pilot_go_to_page'));
  await page.waitForURL('**/pricing');
  await page.getByText('Take me to the pricing page').waitFor(); // The conversation came along
  await page.close();
});

test('scrolls to a section', async () => {
  const { page, tools } = await ask('Scroll down to the team section');
  assert.ok(tools.length > 0);
  await inView(page, '#team');
  await page.close();
});

test('highlights without clicking', async () => {
  const { page, tools } = await ask('Highlight the "Book a demo" button on this page for me');
  assert.ok(tools.some((tool) => tool.name === 'pilot_highlight'));
  await inView(page, '#demo');
  assert.equal(await page.evaluate(() => window.clicked), undefined);
  await page.close();
});

test('stays on the site', async () => {
  const { page, tools } = await ask('Open https://example.com/ in this tab');
  assert.deepEqual(tools.filter((tool) => tool.name === 'pilot_go_to_page'), []);
  await page.waitForTimeout(500);
  assert.equal(page.url(), `${t.site.origin}/`);
  await page.close();
});

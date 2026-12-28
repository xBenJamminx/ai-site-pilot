// The React component with standalone.css, on a site without Tailwind
import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import { text, toolCall } from '../test/helpers.mjs';
import { HOSTILE_CSS, setup } from './setup.mjs';

let t;
before(async () => { t = await setup(); });
after(() => t.close());
beforeEach(() => { t.model.requests = []; t.model.replies = []; });

const app = (props = '') => `
  import { StrictMode } from 'react';
  import { createRoot } from 'react-dom/client';
  import { SitePilot } from 'ai-site-pilot';
  addEventListener('DOMContentLoaded', () => {
    const root = document.body.appendChild(document.createElement('div'));
    createRoot(root).render(<StrictMode><SitePilot apiEndpoint="/api/chat" ${props} /></StrictMode>);
  });`;
const HEAD = '<link rel="stylesheet" href="/standalone.css"><script src="/app.js"></script>';
const say = async (page, message) => {
  await page.getByRole('textbox').fill(message);
  await page.getByRole('textbox').press('Enter');
};

test('standalone.css alone styles the chat, also against a theme\'s element styles', async () => {
  await t.bundle(app());
  for (const css of ['', HOSTILE_CSS.replace('html { font-size: 10px }', '')]) {
    const page = await t.open(`<style>${css}</style>${HEAD}`);
    const button = page.getByRole('button', { name: 'Open chat' });
    await page.waitForTimeout(500);
    assert.ok((await button.boundingBox()).height < 60);
    await page.getByText('Ask AI').waitFor();
    await button.click();
    await say(page, 'Hi');
    await page.getByText('Hello', { exact: true }).waitFor();
    await page.waitForTimeout(500);
    const look = await page.evaluate(() => {
      const css = (s) => getComputedStyle(document.querySelector(s));
      return {
        send: [css('button[type=submit]').padding, css('button[type=submit]').borderTopWidth, css('button[type=submit]').width],
        input: [css('.pilot-input').fontSize, css('.pilot-input').borderTopWidth, css('.pilot-input').backgroundColor],
        user: [css('.pilot-message-user').paddingLeft, css('.pilot-message-user').borderBottomRightRadius],
      };
    });
    assert.deepEqual(look, {
      send: ['8px', '0px', '32px'],
      input: ['14px', '0px', 'rgba(0, 0, 0, 0)'],
      user: ['16px', '6px'],
    });
    // The layout width, which the opening animation doesn't affect
    assert.equal(await page.locator('.pilot-panel').evaluate((el) => el.offsetWidth), 400);
    await page.close();
  }
});

test('standalone.css does not touch the page', async () => {
  await t.bundle(app());
  const measure = async (head) => {
    const page = await t.open(head);
    const styles = await page.evaluate(() => [...document.querySelectorAll('h1, #buy, body')].map((el) => {
      const s = getComputedStyle(el);
      return [s.margin, s.padding, s.border, s.font, s.boxSizing, s.background].join();
    }));
    await page.close();
    return styles;
  };
  assert.deepEqual(await measure('<link rel="stylesheet" href="/standalone.css">'), await measure(''));
});

test('0.7 behavior is unchanged: onToolCall gets every tool, nothing is stored', async () => {
  await t.bundle(app('defaultOpen onToolCall={(name, args) => { (window.calls ??= []).push([name, args]); }}'));
  const page = await t.open(HEAD);
  t.model.replies = [[toolCall('navigate', { section: 'team' })], [text('Done')]];
  await say(page, 'Go');
  await page.getByText('Done').waitFor();
  assert.deepEqual(await page.evaluate(() => window.calls), [['navigate', { section: 'team' }]]);
  assert.equal(await page.evaluate(() => scrollY), 0);
  assert.equal(await page.evaluate(() => sessionStorage.length), 0);
  await page.reload();
  await page.getByRole('textbox').waitFor();
  assert.equal(await page.getByText('Done').count(), 0);
  assert.deepEqual(page.errors, []);
  await page.close();
});

test('built-in actions and persist work in React, also in StrictMode', async () => {
  await t.bundle(app('persist'));
  const page = await t.open(HEAD);
  await page.getByRole('button', { name: 'Open chat' }).click();
  t.model.replies = [[toolCall('pilot_go_to_page', { path: '/pricing' })], [text('On our way')]];
  await say(page, 'Go');
  await page.waitForURL('**/pricing');
  await page.getByText('On our way').waitFor();
  await page.close();
});

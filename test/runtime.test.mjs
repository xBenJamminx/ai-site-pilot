// The handler outside Next.js: other runtimes, other domains, Express and plain Node
import assert from 'node:assert/strict';
import http2 from 'node:http2';
import { createRequire } from 'node:module';
import { after, before, beforeEach, test } from 'node:test';
import express from 'express';
import { createHandler } from 'ai-site-pilot/api';
import { toNodeHandler } from 'ai-site-pilot/node';
import { ask, chat, listen, mockModel, parseEvents, text } from './helpers.mjs';

let model;
before(async () => { model = await mockModel(); });
after(() => model.close());
beforeEach(() => { model.requests = []; model.replies = []; });

const handler = (config) => createHandler({ baseURL: model.baseURL, apiKey: 'k', model: 'm', systemPrompt: 'P', ...config });
const post = (url, init) => fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: ask(), ...init });
const hello = [{ type: 'text', content: 'Hello' }, { type: 'done' }];

test('works where process does not exist, as on Cloudflare Workers', async () => {
  const real = globalThis.process;
  let response;
  try {
    delete globalThis.process;
    response = await chat(createHandler({ systemPrompt: 'P' }));
  } finally {
    globalThis.process = real;
  }
  assert.equal(response.status, 500);
  assert.match((await response.json()).error, /AI_GATEWAY_API_KEY/);
});

test('both package formats load', () => {
  const require = createRequire(import.meta.url);
  for (const path of ['ai-site-pilot/api', 'ai-site-pilot/node', 'ai-site-pilot/tools']) assert.ok(require(path));
});

test('the widget module can be imported on a server', async () => {
  const widget = await import('ai-site-pilot/widget');
  assert.equal(typeof widget.init, 'function');
});

test('stops the model when the visitor leaves', async () => {
  let closed;
  const gone = new Promise((resolve) => { closed = resolve; });
  const slow = await listen((req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    res.write(`data: ${JSON.stringify({ choices: [text('One')] })}\n\n`);
    res.on('close', closed);
  });
  const response = await chat(handler({ baseURL: slow.origin }));
  const reader = response.body.getReader();
  await reader.read();
  await reader.cancel();
  await gone;
  await slow.close();
});

test('without allowedOrigins, no CORS headers are sent', async () => {
  const response = await chat(handler(), 'Hi', { headers: { Origin: 'https://other.test' } });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('access-control-allow-origin'), null);
});

test('allowedOrigins lets the listed sites in and keeps others out', async () => {
  const h = handler({ allowedOrigins: ['https://shop.test/'] });
  const from = (Origin, headers) => chat(h, 'Hi', { headers: { Origin, ...headers } });

  const ok = await from('https://shop.test');
  assert.equal(ok.headers.get('access-control-allow-origin'), 'https://shop.test');
  assert.deepEqual(parseEvents(await ok.text()), hello);

  model.requests = [];
  assert.equal((await from('https://evil.test')).status, 403);
  assert.equal((await from('null')).status, 403);
  assert.equal(model.requests.length, 0);

  // The endpoint's own site, directly and behind a proxy
  assert.equal((await from('http://site.test')).status, 200);
  assert.equal((await from('https://www.real.test', { 'X-Forwarded-Host': 'www.real.test' })).status, 200);

  const preflight = await h(new Request('http://site.test/api/chat', { method: 'OPTIONS', headers: { Origin: 'https://shop.test' } }));
  assert.equal(preflight.status, 204);
  assert.match(preflight.headers.get('access-control-allow-headers'), /content-type/i);
});

test('errors carry CORS headers too, so the browser shows them', async () => {
  const h = handler({ allowedOrigins: '*' });
  const response = await h(new Request('http://site.test/', { method: 'POST', body: '{', headers: { Origin: 'https://a.test' } }));
  assert.equal(response.status, 400);
  assert.equal(response.headers.get('access-control-allow-origin'), '*');
});

test('Express, with and without express.json()', async () => {
  for (const middleware of [[], [express.json()]]) {
    const app = express();
    app.use(...middleware, (req, res, next) => next());
    app.all('/api/chat', toNodeHandler(handler()));
    const server = await listen(app);
    const response = await post(`${server.origin}/api/chat`);
    assert.match(response.headers.get('content-type'), /text\/event-stream/);
    assert.deepEqual(parseEvents(await response.text()), hello);
    await server.close();
  }
});

test('Node adapter streams as it goes', async () => {
  const server = await listen(toNodeHandler(() => new Response(new ReadableStream({
    async start(c) {
      c.enqueue(new TextEncoder().encode('first'));
      await new Promise((r) => setTimeout(r, 200));
      c.enqueue(new TextEncoder().encode('second'));
      c.close();
    },
  }))));
  const reader = (await post(server.origin)).body.getReader();
  assert.equal(new TextDecoder().decode((await reader.read()).value), 'first');
  await reader.cancel();
  await server.close();
});

test('Node adapter stops the answer when the visitor leaves', async () => {
  let cancelled;
  const done = new Promise((resolve) => { cancelled = resolve; });
  const server = await listen(toNodeHandler(() => new Response(new ReadableStream({
    start: (c) => c.enqueue(new Uint8Array([65])),
    cancel: cancelled,
  }))));
  const reader = (await post(server.origin)).body.getReader();
  await reader.read();
  await reader.cancel();
  await done;
  await server.close();
});

test('Node adapter turns away huge bodies and hides crashes', async () => {
  const server = await listen(toNodeHandler(handler()));
  assert.equal((await post(server.origin, { body: 'x'.repeat(1_100_000) })).status, 413);
  await server.close();

  const crashing = await listen(toNodeHandler(() => { throw new Error('secret detail'); }));
  const response = await post(crashing.origin);
  assert.equal(response.status, 500);
  assert.ok(!(await response.text()).includes('secret'));
  await crashing.close();
});

test('Node adapter works over HTTP/2', async () => {
  const server = http2.createServer(toNodeHandler(handler()));
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const client = http2.connect(`http://127.0.0.1:${server.address().port}`);
  const stream = client.request({ ':method': 'POST', ':path': '/api/chat', 'content-type': 'application/json' });
  stream.end(ask());
  let body = '';
  for await (const chunk of stream) body += chunk;
  assert.deepEqual(parseEvents(body), hello);
  client.close();
  server.close();
});

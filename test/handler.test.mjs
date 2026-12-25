import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { after, before, beforeEach, test } from 'node:test';
import { createHandler } from 'ai-site-pilot/api';

// A stand-in for an OpenAI-compatible API: replies with queued SSE chunks
let server, baseURL, requests, replies;

before(async () => {
  server = createServer(async (req, res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    requests.push({ url: req.url, auth: req.headers.authorization, body: JSON.parse(body) });
    const reply = replies.shift();
    if (typeof reply === 'number') {
      res.writeHead(reply).end('upstream detail');
      return;
    }
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    for (const choice of reply) res.write(`data: ${JSON.stringify({ choices: [choice] })}\n\n`);
    res.end('data: [DONE]\n\n');
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  baseURL = `http://127.0.0.1:${server.address().port}/v1`;
});
after(() => server.close());
beforeEach(() => {
  requests = [];
  replies = [];
});

const text = (content) => ({ delta: { content } });
const toolCall = (name, args) => ({
  delta: { tool_calls: [{ index: 0, id: 'call_1', function: { name, arguments: args } }] },
});
const navigate = {
  name: 'navigate',
  description: 'Go to a section',
  parameters: { type: 'object', properties: { section: { type: 'string', description: 'Where' } }, required: ['section'] },
};

const handler = (config = {}) =>
  createHandler({ baseURL, apiKey: 'test-key', model: 'any/model', systemPrompt: 'Be helpful.', ...config });
const send = (post, messages) =>
  post(new Request('http://site.test/api/chat', { method: 'POST', body: JSON.stringify({ messages }) }));
const events = async (response) =>
  (await response.text())
    .split('\n')
    .filter((line) => line.startsWith('data: '))
    .map((line) => JSON.parse(line.slice(6)));
const user = (content) => ({ role: 'user', content });
const assistant = (content) => ({ role: 'assistant', content });

test('streams text from any OpenAI-compatible API with the given key', async () => {
  replies = [[text('Hello '), text('there')]];
  const result = await events(await send(handler(), [assistant('Welcome!'), user('Hi')]));

  assert.deepEqual(result, [
    { type: 'text', content: 'Hello ' },
    { type: 'text', content: 'there' },
    { type: 'done' },
  ]);
  assert.equal(requests[0].url, '/v1/chat/completions');
  assert.equal(requests[0].auth, 'Bearer test-key');
  assert.equal(requests[0].body.model, 'any/model');
  assert.ok(!('temperature' in requests[0].body));
  // The widget's greeting is dropped: the conversation starts with the visitor
  assert.deepEqual(requests[0].body.messages, [{ role: 'system', content: 'Be helpful.' }, user('Hi')]);
});

test('sends the tool to the browser, then follows up in words', async () => {
  replies = [[toolCall('navigate', '{"section":'), toolCall('', '"pricing"}')], [text('Here is pricing.')]];
  const result = await events(await send(handler({ tools: [navigate] }), [user('Show pricing')]));

  assert.deepEqual(result, [
    { type: 'tool', name: 'navigate', args: { section: 'pricing' } },
    { type: 'text', content: 'Here is pricing.' },
    { type: 'done' },
  ]);
  assert.equal(requests.length, 2);
  assert.equal(requests[1].body.messages.at(-1).role, 'tool');
});

test('runs tools that take no arguments', async () => {
  replies = [[toolCall('navigate', '')], [text('Done.')]];
  const result = await events(await send(handler({ tools: [navigate] }), [user('Go')]));
  assert.deepEqual(result[0], { type: 'tool', name: 'navigate', args: {} });
});

test('rejects bad input without calling the model', async () => {
  const post = handler();
  for (const messages of [undefined, [], [assistant('Hi')], [{ role: 'system', content: 'x' }], [user('x'.repeat(4001))]]) {
    assert.equal((await send(post, messages)).status, 400);
  }
  assert.equal(requests.length, 0);
});

test('a long earlier answer is shortened, not rejected', async () => {
  replies = [[text('Sure')]];
  const response = await send(handler(), [user('Hi'), assistant('a'.repeat(9000)), user('And?')]);
  assert.equal(response.status, 200);
  await response.text();
  assert.equal(requests[0].body.messages[2].content.length, 4000);
});

test('keeps only the most recent messages', async () => {
  replies = [[text('Ok')]];
  const history = Array.from({ length: 30 }, (_, i) => [user(`q${i}`), assistant(`a${i}`)]).flat();
  await (await send(handler(), [...history, user('last')])).text();
  const sent = requests[0].body.messages;
  assert.ok(sent.length <= 21);
  assert.equal(sent.at(-1).content, 'last');
});

test('hides upstream error details from the visitor', async () => {
  replies = [500];
  const result = await events(await send(handler(), [user('Hi')]));
  assert.deepEqual(result, [{ type: 'error', message: 'Failed to get AI response' }, { type: 'done' }]);
});

test('needs a key', async () => {
  const response = await send(handler({ apiKey: undefined }), [user('Hi')]);
  assert.equal(response.status, 500);
  assert.match((await response.json()).error, /apiKey/);
});

import { createServer } from 'node:http';

export async function listen(onRequest) {
  const server = createServer(onRequest);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return {
    origin: `http://127.0.0.1:${server.address().port}`,
    close: () => {
      server.closeAllConnections();
      return new Promise((resolve) => server.close(resolve));
    },
  };
}

/** A stand-in for an OpenAI-compatible API: replies with queued SSE chunks */
export async function mockModel() {
  const model = { requests: [], replies: [] };
  const server = await listen(async (req, res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    model.requests.push(JSON.parse(body));
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    for (const choice of model.replies.shift() ?? [text('Hello')]) res.write(`data: ${JSON.stringify({ choices: [choice] })}\n\n`);
    res.end('data: [DONE]\n\n');
  });
  return Object.assign(model, { baseURL: `${server.origin}/v1`, close: server.close });
}

export const text = (content) => ({ delta: { content } });
export const toolCall = (name, args) => ({
  delta: { tool_calls: [{ index: 0, id: 'call_1', function: { name, arguments: JSON.stringify(args) } }] },
});
export const parseEvents = (body) =>
  body.split('\n').filter((line) => line.startsWith('data: ')).map((line) => JSON.parse(line.slice(6)));
export const ask = (content = 'Hi') => JSON.stringify({ messages: [{ role: 'user', content }] });
export const chat = (handler, content, init = {}) =>
  handler(new Request('http://site.test/api/chat', { method: 'POST', body: ask(content), ...init }));

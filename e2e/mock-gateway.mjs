// Loaded into the example servers first: stands in for AI Gateway, and for the site at acme.test
const realFetch = globalThis.fetch;

globalThis.fetch = async (input, init) => {
  const url = input instanceof Request ? input.url : String(input);
  if (url.startsWith('https://acme.test/')) {
    return new URL(url).pathname === '/'
      ? new Response('<title>Acme Studio</title><h2 id="plans">Plans</h2>Starter is $9', { headers: { 'Content-Type': 'text/html' } })
      : new Response('', { status: 404 });
  }
  if (!url.startsWith('https://ai-gateway.vercel.sh/')) return realFetch(input, init);
  const { messages, tools } = JSON.parse(init.body);
  const answer = messages[0].content.includes('Acme Studio') && tools?.length === 3 ? 'Mock answer' : 'Bad request';
  const chunk = { choices: [{ delta: { content: answer } }] };
  return new Response(`data: ${JSON.stringify(chunk)}\n\ndata: [DONE]\n\n`, { headers: { 'Content-Type': 'text/event-stream' } });
};

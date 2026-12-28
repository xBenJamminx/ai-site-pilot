/**
 * A chat backend for a site that has no server of its own, such as Webflow,
 * Shopify, WordPress or plain HTML. It reads the site by itself. The same Hono
 * app also runs on Node, Deno, Bun and Vercel.
 */
import { createHandler, type ChatHandler } from 'ai-site-pilot/api';
import { Hono } from 'hono';

type Env = { Bindings: { AI_GATEWAY_API_KEY: string; SITE_URL: string } };

const app = new Hono<Env>();

// Workers pass their settings with each request, so the handler is made on the
// first one and kept: it holds what was read from the site.
let chat: ChatHandler | undefined;

app.all('/api/chat', (c) => {
  chat ??= createHandler({
    apiKey: c.env.AI_GATEWAY_API_KEY,
    site: c.env.SITE_URL,
    allowedOrigins: [new URL(c.env.SITE_URL).origin],
  });
  return chat(c.req.raw);
});

export default app;

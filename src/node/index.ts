/**
 * Adapter for Express and plain Node servers, which use Node's own request and
 * response objects instead of the standard Request and Response.
 */

import type { IncomingMessage, ServerResponse } from 'node:http';

type FetchHandler = (req: Request) => Response | Promise<Response>;

/** Largest request body read, in bytes. A chat of 20 long messages stays well below it. */
const MAX_BODY_BYTES = 1_000_000;

class BodyTooLargeError extends Error {}

async function readBody(req: IncomingMessage & { body?: unknown }): Promise<string> {
  // express.json() and similar middleware have already consumed the stream
  if (req.body !== undefined) {
    if (typeof req.body === 'string') return req.body;
    if (req.body instanceof Uint8Array) return new TextDecoder().decode(req.body);
    return JSON.stringify(req.body);
  }

  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Uint8Array).length;
    if (size > MAX_BODY_BYTES) throw new BodyTooLargeError();
    chunks.push(chunk as Uint8Array);
  }
  return Buffer.concat(chunks).toString('utf8');
}

function toRequest(req: IncomingMessage & { originalUrl?: string }, body: string | undefined): Request {
  const headers = new Headers();
  for (const [name, value] of Object.entries(req.headers)) {
    // HTTP/2 adds pseudo-headers such as ":path", which Headers rejects
    if (value === undefined || name.startsWith(':')) continue;
    headers.set(name, Array.isArray(value) ? value.join(', ') : value);
  }
  const protocol = (req.socket as { encrypted?: boolean }).encrypted ? 'https' : 'http';
  const base = `${protocol}://${req.headers.host || 'localhost'}`;
  // Express strips the mount path from req.url and keeps the full one here
  const url = new URL(req.originalUrl || req.url || '/', base);
  return new Request(url, { method: req.method, headers, body });
}

/**
 * Use a handler from `createHandler` with Express, Connect or `http.createServer`.
 *
 * @example
 * ```ts
 * import express from 'express';
 * import { createHandler } from 'ai-site-pilot/api';
 * import { toNodeHandler } from 'ai-site-pilot/node';
 *
 * const app = express();
 * app.all('/api/chat', toNodeHandler(createHandler({ systemPrompt: '...' })));
 * ```
 */
export function toNodeHandler(handler: FetchHandler) {
  return async function nodeHandler(req: IncomingMessage, res: ServerResponse): Promise<void> {
    try {
      const hasBody = req.method !== 'GET' && req.method !== 'HEAD';
      const response = await handler(toRequest(req, hasBody ? await readBody(req) : undefined));

      res.statusCode = response.status;
      response.headers.forEach((value, name) => res.setHeader(name, value));
      if (!response.body) {
        res.end();
        return;
      }

      const reader = response.body.getReader();
      // Stop the model when the visitor closes the page
      res.on('close', () => {
        reader.cancel().catch(() => {});
      });
      while (true) {
        const { done, value } = await reader.read();
        if (done || res.destroyed) break;
        if (!res.write(value)) {
          await new Promise<void>((resolve) => {
            const next = () => {
              res.off('drain', next);
              res.off('close', next);
              resolve();
            };
            res.on('drain', next);
            res.on('close', next);
          });
        }
      }
      res.end();
    } catch (error) {
      const tooLarge = error instanceof BodyTooLargeError;
      if (!tooLarge) console.error('Chat handler error:', error);
      if (!res.headersSent) {
        res.statusCode = tooLarge ? 413 : 500;
        res.setHeader('Content-Type', 'application/json');
        if (tooLarge) res.setHeader('Connection', 'close');
        res.end(JSON.stringify({ error: tooLarge ? 'Request too large' : 'Internal error' }));
      } else {
        res.end();
      }
    }
  };
}

/**
 * Chat handler for any model behind an OpenAI-compatible Chat Completions API.
 * Defaults to Vercel AI Gateway, which serves models from every major provider
 * (Anthropic, OpenAI, Google, DeepSeek, xAI, Mistral and more) under one key.
 * No SDK required - just standard fetch.
 */

import type { ToolDefinition } from '../tools/types';
import { createSSEEncoder, getSSEHeaders } from './streaming';
import { generateSystemPrompt, type SiteContent } from './generateSystemPrompt';

const GATEWAY_BASE_URL = 'https://ai-gateway.vercel.sh/v1';
const DEFAULT_MODEL = 'anthropic/claude-haiku-5.5';

/** Defaults that keep a public endpoint from being used to run up the bill. */
const DEFAULT_LIMITS = {
  /** Most recent messages kept from the conversation */
  maxMessages: 20,
  /** Longest visitor message accepted, in characters. Longer answers in the history are shortened. */
  maxMessageLength: 4000,
};

/** Model round trips per request. Each tool round adds one. */
const MAX_STEPS = 3;

/**
 * What the server tells the model after a tool call. The tools run in the
 * visitor's browser, so the server can only confirm that the call was sent.
 */
const TOOL_RESULT_TEXT =
  "Done. The action ran in the visitor's browser. If you have not yet told the visitor what you did, do so in a sentence or two. Do not repeat anything you already said.";

export type ReasoningEffort = 'none' | 'minimal' | 'low' | 'medium' | 'high';

interface BaseHandlerConfig {
  /**
   * Your API key for the provider at `baseURL`. For the default (Vercel AI
   * Gateway) it falls back to AI_GATEWAY_API_KEY, then the Vercel OIDC token.
   */
  apiKey?: string;
  /**
   * Any OpenAI-compatible Chat Completions base URL. Defaults to Vercel AI
   * Gateway (https://ai-gateway.vercel.sh/v1). Point it at OpenAI, OpenRouter,
   * DeepSeek, a local Ollama server and so on, with your own `apiKey`.
   */
  baseURL?: string;
  /**
   * Model ID as your provider names it. On AI Gateway that is creator/model,
   * e.g. 'anthropic/claude-haiku-5.5', 'deepseek/deepseek-v4.1-flash',
   * 'openai/gpt-5-mini' or 'google/gemini-3.6-flash'.
   */
  model?: string;
  /** Tool definitions for the AI */
  tools?: ToolDefinition[];
  /**
   * How much a reasoning model thinks before answering. 'low' keeps a chat
   * widget fast and cheap. Defaults to 'low' on AI Gateway; with another
   * `baseURL` it is sent only when set. Models without reasoning ignore it.
   */
  effort?: ReasoningEffort;
  /**
   * Sampling temperature. Not sent unless set: several current models
   * (Claude Haiku 5.5, Claude Sonnet 5.5, OpenAI reasoning models) reject it.
   */
  temperature?: number;
  /** Maximum output tokens per model call */
  maxTokens?: number;
  /** Limits on what a visitor can send */
  limits?: Partial<typeof DEFAULT_LIMITS>;
  /** Extra fields merged into every request body, for provider-specific options */
  extraBody?: Record<string, unknown>;
  /**
   * Other sites that may call this endpoint from the browser, for when the
   * widget and the API live on different domains: ['https://www.example.com'],
   * or '*' for any site. Setting it turns on CORS and refuses browsers on every
   * other origin. Route OPTIONS requests to the same handler.
   */
  allowedOrigins?: string[] | '*';
}

interface HandlerConfigWithPrompt extends BaseHandlerConfig {
  /** System prompt for the AI (use this OR siteContent, not both) */
  systemPrompt: string;
  siteContent?: never;
}

interface HandlerConfigWithContent extends BaseHandlerConfig {
  /** Site content to auto-generate system prompt (use this OR systemPrompt, not both) */
  siteContent: SiteContent;
  systemPrompt?: never;
}

export type HandlerConfig = HandlerConfigWithPrompt | HandlerConfigWithContent;

type IncomingMessage = { role: 'user' | 'assistant'; content: string };

interface ToolCall {
  id: string;
  type: 'function';
  function: { name: string; arguments: string };
}

type ChatMessage =
  | { role: 'system' | 'user'; content: string }
  | { role: 'assistant'; content: string | null; tool_calls?: ToolCall[] }
  | { role: 'tool'; tool_call_id: string; content: string };

interface ChatTool {
  type: 'function';
  function: {
    name: string;
    description: string;
    parameters: {
      type: 'object';
      properties: Record<string, unknown>;
      required: string[];
    };
  };
}

type SSEEncoder = ReturnType<typeof createSSEEncoder>;

class UpstreamError extends Error {
  constructor(public status: number) {
    super(`Upstream HTTP ${status}`);
  }
}

/** Read an environment variable, also on runtimes that have no `process` */
function readEnv(read: () => string | undefined): string | undefined {
  try {
    return read();
  } catch {
    return undefined;
  }
}

/** Whether the browser's Origin is the site this endpoint itself runs on */
function isOwnOrigin(req: Request, origin: string): boolean {
  let host: string;
  try {
    host = new URL(origin).host;
  } catch {
    return false;
  }
  // Behind a proxy the request URL can hold an internal host name
  return [new URL(req.url).host, req.headers.get('host'), req.headers.get('x-forwarded-host')].includes(host);
}

/** CORS headers for this request, or null when its origin is not allowed */
function getCorsHeaders(req: Request, allowed: string[] | '*' | undefined): Record<string, string> | null {
  if (!allowed) return {};
  const origin = req.headers.get('origin');
  // Without an Origin header the caller is not a browser on another site
  if (!origin) return { Vary: 'Origin' };
  const isAllowed = allowed === '*' || allowed.some((o) => o.replace(/\/+$/, '') === origin);
  if (!isAllowed) return isOwnOrigin(req, origin) ? { Vary: 'Origin' } : null;
  return {
    'Access-Control-Allow-Origin': allowed === '*' ? '*' : origin,
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
}

function jsonError(message: string, status: number): Response {
  return new Response(JSON.stringify({ error: message }), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

/** Convert ai-site-pilot tool definitions to Chat Completions function tools */
function convertTools(tools: ToolDefinition[]): ChatTool[] {
  return tools.map((tool) => ({
    type: 'function' as const,
    function: {
      name: tool.name,
      description: tool.description,
      parameters: {
        type: 'object' as const,
        properties: Object.fromEntries(
          Object.entries(tool.parameters.properties).map(([key, value]) => [
            key,
            {
              type: value.type,
              description: value.description,
              ...(value.enum && { enum: value.enum }),
              ...(value.items && { items: value.items }),
            },
          ])
        ),
        required: tool.parameters.required,
      },
    },
  }));
}

/**
 * Validate the visitor's conversation: keep the latest messages, drop empty
 * ones and any greeting before the first user message, and merge back-to-back
 * messages from the same role. Returns null when the input is not a valid
 * conversation.
 */
function toChatMessages(raw: unknown, limits: typeof DEFAULT_LIMITS): IncomingMessage[] | null {
  if (!Array.isArray(raw)) return null;

  const cleaned: IncomingMessage[] = [];
  for (const m of raw.slice(-limits.maxMessages)) {
    if (!m || typeof m !== 'object') return null;
    const { role, content } = m as Record<string, unknown>;
    if ((role !== 'user' && role !== 'assistant') || typeof content !== 'string') return null;
    if (role === 'user' && content.length > limits.maxMessageLength) return null;
    // An earlier answer can run past the limit, which the visitor can't help:
    // shorten it instead of rejecting every later message.
    const kept = content.slice(0, limits.maxMessageLength);
    if (kept.trim()) cleaned.push({ role, content: kept });
  }

  while (cleaned.length && cleaned[0].role !== 'user') cleaned.shift();
  if (!cleaned.length || cleaned[cleaned.length - 1].role !== 'user') return null;

  const merged: IncomingMessage[] = [];
  for (const m of cleaned) {
    const last = merged[merged.length - 1];
    if (last && last.role === m.role) {
      last.content = `${last.content}\n\n${m.content}`;
    } else {
      merged.push({ ...m });
    }
  }
  return merged;
}

/* eslint-disable @typescript-eslint/no-explicit-any */
/** Read an OpenAI-style SSE stream, yielding each parsed JSON chunk */
async function* readChunks(body: ReadableStream<Uint8Array>): AsyncGenerator<any> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop() || '';
    for (const line of lines) {
      if (!line.startsWith('data:')) continue;
      const data = line.slice(5).trim();
      if (!data || data === '[DONE]') continue;
      try {
        yield JSON.parse(data);
      } catch {
        // Skip malformed chunks
      }
    }
  }
}
/* eslint-enable @typescript-eslint/no-explicit-any */

interface UpstreamRequest {
  url: string;
  apiKey: string;
  body: Record<string, unknown>;
  /** Aborted when the visitor disconnects, so the model stops too */
  signal: AbortSignal;
}

async function streamConversation(
  controller: ReadableStreamDefaultController,
  sse: SSEEncoder,
  request: UpstreamRequest,
  initialMessages: ChatMessage[],
  hasTools: boolean
) {
  const messages = [...initialMessages];
  let wroteText = false;

  for (let step = 0; step < MAX_STEPS; step++) {
    const response = await fetch(request.url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${request.apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ ...request.body, messages, stream: true }),
      signal: request.signal,
    });
    if (!response.ok || !response.body) throw new UpstreamError(response.status);

    let text = '';
    let finishReason: string | null = null;
    const pending = new Map<number, ToolCall>();

    for await (const chunk of readChunks(response.body)) {
      const choice = chunk.choices?.[0];
      if (!choice) continue;
      const delta = choice.delta ?? {};

      if (typeof delta.content === 'string' && delta.content) {
        if (!text && wroteText) {
          // Separate the text before the tool call from the follow-up
          controller.enqueue(sse.encodeText('\n\n'));
        }
        text += delta.content;
        wroteText = true;
        controller.enqueue(sse.encodeText(delta.content));
      }

      for (const call of delta.tool_calls ?? []) {
        const index = call.index ?? 0;
        let entry = pending.get(index);
        if (!entry) {
          entry = { id: '', type: 'function', function: { name: '', arguments: '' } };
          pending.set(index, entry);
        }
        if (call.id) entry.id = call.id;
        if (call.function?.name) entry.function.name += call.function.name;
        if (call.function?.arguments) entry.function.arguments += call.function.arguments;
      }

      if (choice.finish_reason) finishReason = choice.finish_reason;
    }

    if (finishReason === 'content_filter' && !wroteText) {
      controller.enqueue(sse.encodeText("Sorry, I can't help with that one. Ask me about the site instead."));
      break;
    }

    const toolCalls = [...pending.values()].filter((c) => c.function.name);
    if (!hasTools || toolCalls.length === 0) break;

    toolCalls.forEach((call, i) => {
      if (!call.id) call.id = `call_${step}_${i}`;
      let args: Record<string, unknown> = {};
      try {
        // No-argument tools may stream an empty arguments string
        args = JSON.parse(call.function.arguments || '{}');
      } catch {
        console.error(`Failed to parse arguments for tool ${call.function.name}`);
      }
      controller.enqueue(sse.encodeTool(call.function.name, args));
    });

    // The last round only runs the tools: no follow-up call is left
    if (step === MAX_STEPS - 1) break;

    // The tools run in the browser; confirm them so the model can follow up
    // in words instead of ending its turn on a silent tool call.
    messages.push({ role: 'assistant', content: text || null, tool_calls: toolCalls });
    for (const call of toolCalls) {
      messages.push({ role: 'tool', tool_call_id: call.id, content: TOOL_RESULT_TEXT });
    }
  }

  controller.enqueue(sse.encodeDone());
  controller.close();
}

/**
 * Create a chat handler that works with any model, on any server that speaks the
 * standard Request and Response: Next.js, React Router, Astro, SvelteKit, Hono,
 * Cloudflare Workers, Deno, Bun. For Express and plain Node servers, wrap it with
 * `toNodeHandler` from 'ai-site-pilot/node'.
 *
 * By default requests go through Vercel AI Gateway with your own key:
 * set AI_GATEWAY_API_KEY (on Vercel the project's OIDC token also works).
 * To use another OpenAI-compatible provider, pass `baseURL` and `apiKey`.
 *
 * @example
 * ```ts
 * // Next.js: app/api/chat/route.ts
 * import { createHandler } from 'ai-site-pilot/api';
 *
 * export const POST = createHandler({
 *   model: 'deepseek/deepseek-v4.1-flash',
 *   systemPrompt: 'You are a helpful assistant...',
 *   tools: myTools,
 * });
 * ```
 */
export function createHandler(config: HandlerConfig) {
  const { tools = [], maxTokens = 2048, temperature, extraBody } = config;
  const model = config.model || DEFAULT_MODEL;
  const limits = { ...DEFAULT_LIMITS, ...config.limits };
  const baseURL = (config.baseURL || GATEWAY_BASE_URL).replace(/\/+$/, '');
  const isGateway = baseURL === GATEWAY_BASE_URL;
  const effort = config.effort ?? (isGateway ? 'low' : undefined);
  const chatTools = convertTools(tools);

  const systemPrompt = 'siteContent' in config && config.siteContent
    ? generateSystemPrompt(config.siteContent)
    : (config as HandlerConfigWithPrompt).systemPrompt;

  const body: Record<string, unknown> = {
    model,
    max_tokens: maxTokens,
    ...(temperature !== undefined && { temperature }),
    // AI Gateway maps `reasoning` to each provider's own thinking settings;
    // other OpenAI-compatible APIs take `reasoning_effort`.
    ...(effort && (isGateway ? { reasoning: { effort, exclude: true } } : { reasoning_effort: effort })),
    ...(chatTools.length > 0 && { tools: chatTools }),
    ...extraBody,
  };

  async function handleChat(req: Request): Promise<Response> {
    // Read per request: the OIDC token rotates. On Vercel it arrives as a
    // request header; locally `vercel env pull` provides the env var.
    const apiKey = config.apiKey || (isGateway
      ? readEnv(() => process.env.AI_GATEWAY_API_KEY)
        || req.headers.get('x-vercel-oidc-token')
        || readEnv(() => process.env.VERCEL_OIDC_TOKEN)
      : undefined);
    if (!apiKey) {
      return jsonError(
        isGateway
          ? 'No API key. Set AI_GATEWAY_API_KEY, or pass apiKey to createHandler.'
          : 'No API key. Pass apiKey to createHandler for your provider.',
        500
      );
    }

    let raw: unknown;
    try {
      raw = await req.json();
    } catch {
      return jsonError('Invalid JSON', 400);
    }

    const conversation = toChatMessages((raw as { messages?: unknown })?.messages, limits);
    if (!conversation) {
      return jsonError(
        `Invalid conversation. Send messages of at most ${limits.maxMessageLength} characters, ending with a user message.`,
        400
      );
    }

    const messages: ChatMessage[] = [{ role: 'system', content: systemPrompt }, ...conversation];
    const sse = createSSEEncoder();
    const abort = new AbortController();
    const stream = new ReadableStream({
      async start(controller) {
        try {
          await streamConversation(
            controller,
            sse,
            { url: `${baseURL}/chat/completions`, apiKey, body, signal: abort.signal },
            messages,
            chatTools.length > 0
          );
        } catch (error) {
          // The visitor left: there is nobody to answer
          if (abort.signal.aborted) return;
          // Log the status only: upstream error bodies can echo request details
          if (error instanceof UpstreamError) {
            console.error(`Model API error: HTTP ${error.status}`);
          } else {
            console.error('Streaming error:', error);
          }
          controller.enqueue(sse.encodeError('Failed to get AI response'));
          controller.enqueue(sse.encodeDone());
          controller.close();
        }
      },
      cancel() {
        abort.abort();
      },
    });

    return new Response(stream, { headers: getSSEHeaders() });
  }

  return async function POST(req: Request): Promise<Response> {
    const cors = getCorsHeaders(req, config.allowedOrigins);
    if (!cors) return jsonError('This site is not allowed to use this endpoint.', 403);
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });

    const response = await handleChat(req);
    for (const [name, value] of Object.entries(cors)) response.headers.set(name, value);
    return response;
  };
}

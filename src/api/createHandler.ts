/**
 * Chat handler that talks to Claude through Vercel AI Gateway's
 * Anthropic Messages API, using the official Anthropic SDK.
 */

import Anthropic from '@anthropic-ai/sdk';
import type { ToolDefinition } from '../tools/types';
import { createSSEEncoder, getSSEHeaders } from './streaming';
import { generateSystemPrompt, type SiteContent } from './generateSystemPrompt';

const GATEWAY_BASE_URL = 'https://ai-gateway.vercel.sh';
const DEFAULT_MODEL = 'anthropic/claude-haiku-5.5';

/** Defaults that keep a public endpoint from being used to run up the bill. */
const DEFAULT_LIMITS = {
  /** Most recent messages kept from the conversation */
  maxMessages: 20,
  /** Longest single message accepted, in characters */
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

interface BaseHandlerConfig {
  /** Gateway API key. Defaults to AI_GATEWAY_API_KEY, then the Vercel OIDC token */
  apiKey?: string;
  /** Gateway base URL. Defaults to https://ai-gateway.vercel.sh */
  baseURL?: string;
  /** Gateway model ID, e.g. 'anthropic/claude-haiku-5.5' or 'anthropic/claude-sonnet-5.5' */
  model?: string;
  /** Tool definitions for the AI */
  tools?: ToolDefinition[];
  /**
   * How much the model thinks before answering. 'low' keeps a chat widget
   * fast and cheap; raise it for sites where answers need more reasoning.
   */
  effort?: 'low' | 'medium' | 'high';
  /** Maximum output tokens per model call */
  maxTokens?: number;
  /** Limits on what a visitor can send */
  limits?: Partial<typeof DEFAULT_LIMITS>;
  /**
   * @deprecated Current Claude models reject custom sampling settings.
   * Accepted for compatibility and ignored.
   */
  temperature?: number;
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

type SSEEncoder = ReturnType<typeof createSSEEncoder>;

function jsonError(message: string, status: number): Response {
  return new Response(JSON.stringify({ error: message }), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

/** Convert ai-site-pilot tool definitions to Anthropic tool definitions */
function convertTools(tools: ToolDefinition[]): Anthropic.Tool[] {
  return tools.map((tool) => ({
    name: tool.name,
    description: tool.description,
    input_schema: {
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
  }));
}

/**
 * Validate the visitor's conversation and shape it for the Messages API:
 * keep the latest messages, drop empty ones and any greeting before the
 * first user message, and merge back-to-back messages from the same role.
 * Returns null when the input is not a valid conversation.
 */
function toApiMessages(
  raw: unknown,
  limits: typeof DEFAULT_LIMITS
): Anthropic.MessageParam[] | null {
  if (!Array.isArray(raw)) return null;

  const cleaned: IncomingMessage[] = [];
  for (const m of raw.slice(-limits.maxMessages)) {
    if (!m || typeof m !== 'object') return null;
    const { role, content } = m as Record<string, unknown>;
    if ((role !== 'user' && role !== 'assistant') || typeof content !== 'string') return null;
    if (content.length > limits.maxMessageLength) return null;
    if (content.trim()) cleaned.push({ role, content });
  }

  while (cleaned.length && cleaned[0].role !== 'user') cleaned.shift();
  if (!cleaned.length || cleaned[cleaned.length - 1].role !== 'user') return null;

  const merged: Anthropic.MessageParam[] = [];
  for (const m of cleaned) {
    const last = merged[merged.length - 1];
    if (last && last.role === m.role) {
      last.content = `${last.content}\n\n${m.content}`;
    } else {
      merged.push({ role: m.role, content: m.content });
    }
  }
  return merged;
}

async function streamConversation(
  controller: ReadableStreamDefaultController,
  sse: SSEEncoder,
  opts: {
    client: Anthropic;
    model: string;
    system: Anthropic.TextBlockParam[];
    messages: Anthropic.MessageParam[];
    tools: Anthropic.Tool[];
    effort: 'low' | 'medium' | 'high';
    maxTokens: number;
  }
) {
  const { client, model, system, tools, effort, maxTokens } = opts;
  const messages = [...opts.messages];
  let wroteText = false;

  for (let step = 0; step < MAX_STEPS; step++) {
    const stream = client.messages.stream({
      model,
      max_tokens: maxTokens,
      system,
      messages,
      output_config: { effort },
      ...(tools.length > 0 && { tools }),
    });

    stream.on('text', (delta) => {
      if (delta) {
        wroteText = true;
        controller.enqueue(sse.encodeText(delta));
      }
    });

    const message = await stream.finalMessage();

    if (message.stop_reason === 'refusal') {
      if (!wroteText) {
        controller.enqueue(sse.encodeText("Sorry, I can't help with that one. Ask me about the site instead."));
      }
      break;
    }

    const toolUses = message.content.filter(
      (block): block is Anthropic.ToolUseBlock => block.type === 'tool_use'
    );
    if (message.stop_reason !== 'tool_use' || toolUses.length === 0) break;

    for (const toolUse of toolUses) {
      controller.enqueue(sse.encodeTool(toolUse.name, (toolUse.input ?? {}) as Record<string, unknown>));
    }

    // The tools run in the browser; confirm them so the model can follow up
    // in words instead of ending its turn on a silent tool call.
    messages.push({ role: 'assistant', content: message.content });
    messages.push({
      role: 'user',
      content: toolUses.map((toolUse) => ({
        type: 'tool_result' as const,
        tool_use_id: toolUse.id,
        content: TOOL_RESULT_TEXT,
      })),
    });

    if (wroteText) {
      // Separate the text before the tool call from the follow-up
      controller.enqueue(sse.encodeText('\n\n'));
    }
  }

  controller.enqueue(sse.encodeDone());
  controller.close();
}

/**
 * Create a Next.js API route handler backed by Claude through Vercel AI Gateway
 *
 * Auth comes from AI_GATEWAY_API_KEY, or the Vercel OIDC token when deployed on
 * Vercel (run `vercel env pull` locally to get a fresh token).
 *
 * @example
 * ```ts
 * // app/api/chat/route.ts
 * import { createHandler } from 'ai-site-pilot/api';
 *
 * export const POST = createHandler({
 *   systemPrompt: 'You are a helpful assistant...',
 *   tools: myTools,
 * });
 * ```
 */
export function createHandler(config: HandlerConfig) {
  const { tools = [], effort = 'low', maxTokens = 2048 } = config;
  const model = config.model || DEFAULT_MODEL;
  const limits = { ...DEFAULT_LIMITS, ...config.limits };
  const anthropicTools = convertTools(tools);

  const systemPrompt = 'siteContent' in config && config.siteContent
    ? generateSystemPrompt(config.siteContent)
    : (config as HandlerConfigWithPrompt).systemPrompt;

  // The tools and system prompt are the same on every request, so cache them:
  // repeat visitors' requests read the prefix from cache instead of paying for it.
  const system: Anthropic.TextBlockParam[] = [
    { type: 'text', text: systemPrompt, cache_control: { type: 'ephemeral' } },
  ];

  return async function POST(req: Request): Promise<Response> {
    // Read per request: the OIDC token rotates. On Vercel it arrives as a
    // request header; locally `vercel env pull` provides the env var.
    const token = config.apiKey
      || process.env.AI_GATEWAY_API_KEY
      || req.headers.get('x-vercel-oidc-token')
      || process.env.VERCEL_OIDC_TOKEN;
    if (!token) {
      return jsonError('AI Gateway not configured. Set AI_GATEWAY_API_KEY or VERCEL_OIDC_TOKEN.', 500);
    }

    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return jsonError('Invalid JSON', 400);
    }

    const messages = toApiMessages((body as { messages?: unknown })?.messages, limits);
    if (!messages) {
      return jsonError(
        `Invalid conversation. Send at most ${limits.maxMessages} messages of at most ${limits.maxMessageLength} characters, ending with a user message.`,
        400
      );
    }

    const client = new Anthropic({
      authToken: token,
      apiKey: null,
      baseURL: config.baseURL || GATEWAY_BASE_URL,
    });

    const sse = createSSEEncoder();
    const stream = new ReadableStream({
      async start(controller) {
        try {
          await streamConversation(controller, sse, {
            client, model, system, messages, tools: anthropicTools, effort, maxTokens,
          });
        } catch (error) {
          // Log the status only: upstream error bodies can echo request details
          if (error instanceof Anthropic.APIError) {
            console.error(`AI Gateway error: HTTP ${error.status}`);
          } else {
            console.error('Streaming error:', error);
          }
          controller.enqueue(sse.encodeError('Failed to get AI response'));
          controller.enqueue(sse.encodeDone());
          controller.close();
        }
      },
    });

    return new Response(stream, { headers: getSSEHeaders() });
  };
}

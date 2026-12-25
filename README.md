# ai-site-pilot

[![npm version](https://img.shields.io/npm/v/ai-site-pilot)](https://www.npmjs.com/package/ai-site-pilot)
[![Ko-fi](https://img.shields.io/badge/Ko--fi-Support%20Me-ff5e5b?logo=ko-fi)](https://ko-fi.com/xBenJamminx)

AI chat widget that can **control and navigate your website**. Unlike typical chatbots that just answer questions, Site Pilot can take actions—scroll to sections, open modals, filter content, and more.

Works with any model: Claude, GPT, Gemini, DeepSeek and more through [Vercel AI Gateway](https://vercel.com/ai-gateway), or any OpenAI-compatible API, with your own API key.

## Features

- 🎯 **Tool System** - Define custom actions the AI can take on your site
- 🌊 **Streaming** - Real-time streaming responses
- 🤖 **Any model** - Claude Haiku 5.5 by default; switch to DeepSeek, GPT, Gemini or any other model with one string
- 💬 **Always answers** - after a tool call the AI follows up in words instead of going silent
- 💸 **Cheap to run** - defaults to a low-cost model, and visitor input is size-limited
- 🎤 **Speech** - Voice input and text-to-speech output
- 🎨 **Themeable** - CSS variables for easy customization
- 📱 **Responsive** - Works on all screen sizes

## Installation

```bash
npm install ai-site-pilot
```

## Setup

### Tailwind CSS Configuration (Required)

Add ai-site-pilot to your Tailwind content config so classes are generated:

**Tailwind v4** (CSS-based config):
```css
/* In your main CSS file */
@import "tailwindcss";
@source "../../node_modules/ai-site-pilot/dist/**/*.{js,mjs}";
```

**Tailwind v3** (JS config):
```js
// tailwind.config.js
module.exports = {
  content: [
    './app/**/*.{js,ts,jsx,tsx}',
    './components/**/*.{js,ts,jsx,tsx}',
    './node_modules/ai-site-pilot/dist/**/*.{js,mjs}',
  ],
}
```

**Without this, the button text ("Ask AI") and other responsive styles won't work correctly.**

### Import Styles

Make sure to import the CSS file in your component:

```tsx
import 'ai-site-pilot/styles.css';
```

## Quick Start

### 1. Get an API Key

Bring your own key. The simplest is an [AI Gateway](https://vercel.com/ai-gateway) API key, which reaches every major provider: set it as `AI_GATEWAY_API_KEY`. Deployed on Vercel, the project's `VERCEL_OIDC_TOKEN` also works. Prefer another provider? Pass `baseURL` and `apiKey` for any OpenAI-compatible API (OpenAI, OpenRouter, DeepSeek, Ollama and so on).

### 2. Create the API Route

```typescript
// app/api/chat/route.ts
import { createHandler } from 'ai-site-pilot/api';
import { defineTool } from 'ai-site-pilot/tools';

const navigateTool = defineTool({
  name: 'navigate',
  description: 'Navigate to a section of the page',
  parameters: {
    type: 'object',
    properties: {
      section: {
        type: 'string',
        description: 'Section to navigate to',
        enum: ['home', 'products', 'about', 'contact'],
      },
    },
    required: ['section'],
  },
});

export const POST = createHandler({
  model: 'anthropic/claude-haiku-5.5',  // Any AI Gateway model ID
  systemPrompt: `You are a helpful assistant for our website.
You can navigate users to different sections using the navigate tool.`,
  tools: [navigateTool],
});
```

### 3. Add the Component

```tsx
// components/ChatWidget.tsx
'use client';

import { useRouter } from 'next/navigation';
import { SitePilot } from 'ai-site-pilot';
import 'ai-site-pilot/styles.css';

export function ChatWidget() {
  const router = useRouter();
  return (
    <SitePilot
      apiEndpoint="/api/chat"
      // Links in answers ("/pricing") change the page without a reload
      onNavigate={(href) => router.push(href)}
      suggestions={[
        { text: 'Show me products', icon: '🛍️' },
        { text: 'Take me to contact', icon: '📧' },
      ]}
      onToolCall={(name, args) => {
        if (name === 'navigate') {
          document.getElementById(args.section as string)?.scrollIntoView({
            behavior: 'smooth',
          });
        }
      }}
    />
  );
}
```

Render `<ChatWidget />` once in your **root layout** (`app/layout.tsx`), not inside each page. A layout stays mounted when the visitor changes page, so the chat stays open with its conversation; inside a page, it closes and starts over on every navigation.

### 4. Add Environment Variable

```bash
# .env.local (only needed off Vercel; or run `vercel env pull`)
AI_GATEWAY_API_KEY=...
```

Never commit `.env.local` or expose the key to client code. The handler only reads it on the server.

That's it!

## Available Models

Change the `model` string to switch models. Any model on AI Gateway works; these were tested with the built-in tool loop:

| Model | ID | Price per 1M tokens (in / out) | Notes |
|-------|-----|------|-------|
| Claude Haiku 5.5 | `anthropic/claude-haiku-5.5` | $0.10 / $0.50 | Default. Cheapest, short answers, stays on topic |
| DeepSeek V4.1 Flash | `deepseek/deepseek-v4.1-flash` | $0.30 / $1.20 | Same tool accuracy, longer and chattier answers |
| Claude Sonnet 5.5 | `anthropic/claude-sonnet-5.5` | $2 / $10 | Better answers for content-heavy sites |

Using another provider directly:

```typescript
createHandler({
  baseURL: 'https://api.openai.com/v1',
  apiKey: process.env.OPENAI_API_KEY,
  model: 'gpt-5-mini',
  systemPrompt: '...',
});
```

See all models at [vercel.com/ai-gateway/models](https://vercel.com/ai-gateway/models)

## API Reference

### `createHandler()`

Creates a Next.js API route handler. You can use either `systemPrompt` (manual) or `siteContent` (auto-generated).

**Option 1: Auto-generated prompt with `siteContent`** (Recommended)

```typescript
import { createHandler } from 'ai-site-pilot/api';

export const POST = createHandler({
  model: 'anthropic/claude-haiku-5.5',
  siteContent: {
    name: 'Acme Dance Studio',
    type: 'dance studio',
    description: 'Premier dance education since 1995',
    personality: 'warm and encouraging',
    pages: ['home', 'classes', 'teachers', 'schedule', 'contact'],
    items: [
      { id: 'ballet', name: 'Ballet', category: 'class', description: 'Classical ballet for ages 3-adult', price: '$80/month' },
      { id: 'jazz', name: 'Jazz', category: 'class', description: 'High-energy jazz for ages 6+', price: '$75/month' },
      { id: 'sarah', name: 'Sarah Johnson', category: 'teacher', description: 'Owner & lead instructor, 15 years experience' },
    ],
    faqs: [
      { question: 'What should I wear?', answer: 'Leotard and ballet slippers for ballet, comfortable athletic wear for jazz.' },
    ],
    contact: {
      email: 'info@acmedance.com',
      phone: '555-1234',
      hours: 'Mon-Sat 9am-8pm',
    },
  },
  tools: [navigateTool, showClassTool],
});
```

The AI automatically knows about your content and can answer questions like "What classes do you offer?" with specific details.

**Option 2: Manual `systemPrompt`**

```typescript
export const POST = createHandler({
  systemPrompt: 'You are a helpful assistant for Acme Dance Studio...',
  tools: [navigateTool],
});
```

**Full options:**

```typescript
createHandler({
  // Content (use ONE of these)
  siteContent: { ... },        // Auto-generate prompt from your content
  systemPrompt: '...',         // Or write your own prompt

  // Optional
  apiKey: process.env.AI_GATEWAY_API_KEY,  // Your key. Defaults to AI_GATEWAY_API_KEY, then VERCEL_OIDC_TOKEN
  baseURL: 'https://ai-gateway.vercel.sh/v1',  // Or any OpenAI-compatible API
  model: 'anthropic/claude-haiku-5.5',         // Any model ID your provider serves
  tools: [myTool1, myTool2],
  effort: 'low',               // Reasoning effort for models that think first
  temperature: undefined,      // Only sent when set; some models reject it
  maxTokens: 2048,
  limits: { maxMessages: 20, maxMessageLength: 4000 },  // What a visitor can send
});
```

### `<SitePilot />`

Main chat widget component.

```tsx
<SitePilot
  apiEndpoint="/api/chat"
  suggestions={[{ text: 'Help me', icon: '❓' }]}
  onToolCall={(name, args) => { /* handle tool calls */ }}
  onNavigate={(href) => router.push(href)}  // Links to your own pages, without a reload
  theme={{ accent: 'pink' }}  // or accentColor: '#ec4899'
  title="AI Assistant"
  subtitle="Ready to help"
  avatar={<MyLogo />}          // Defaults to a sparkle icon
  features={{
    speech: true,       // Voice input (on by default)
    tts: true,          // Read answers aloud (on by default)
    fullscreen: true,   // Full screen button (on by default)
    suggestions: true,  // Suggestion chips (on by default)
    draggable: false,   // Let visitors move the panel
    clearChat: false,   // "Start over" in the menu
    summary: false,     // "Summarize chat" in the menu
    exportChat: false,  // "Download chat" in the menu
  }}
  welcomeMessage="Hi! How can I help?"
  placeholder="Type a message..."
  defaultOpen={false}
/>
```

### Theme Presets

Use the `accent` prop for easy theming:

| Preset | Color |
|--------|-------|
| `amber` | Default orange/amber |
| `pink` | Hot pink |
| `blue` | Primary blue |
| `green` | Emerald green |
| `purple` | Violet purple |
| `red` | Coral red |
| `cyan` | Teal cyan |
| `orange` | Bright orange |

Or use `accentColor` with any hex color: `accentColor: '#8b5cf6'`

### `defineTool()`

Helper for defining tools.

```typescript
import { defineTool } from 'ai-site-pilot/tools';

const searchTool = defineTool({
  name: 'search_products',
  description: 'Search for products by query',
  parameters: {
    type: 'object',
    properties: {
      query: { type: 'string', description: 'Search terms' },
      category: { type: 'string', enum: ['electronics', 'clothing'] },
    },
    required: ['query'],
  },
});
```

## Custom API Implementation

If you need to use a different AI provider, implement this SSE format:

```
data: {"type":"text","content":"Hello, "}
data: {"type":"text","content":"how can I help?"}
data: {"type":"tool","name":"navigate","args":{"section":"products"}}
data: {"type":"done"}
```

Use the built-in SSE helpers:

```typescript
import { createSSEEncoder, getSSEHeaders } from 'ai-site-pilot/api';

export async function POST(req: Request) {
  const sse = createSSEEncoder();

  const stream = new ReadableStream({
    async start(controller) {
      controller.enqueue(sse.encodeText('Hello!'));
      controller.enqueue(sse.encodeTool('navigate', { section: 'products' }));
      controller.enqueue(sse.encodeDone());
      controller.close();
    },
  });

  return new Response(stream, { headers: getSSEHeaders() });
}
```

## Handling Tool-Only Responses

When the AI calls tools without text, customize the fallback:

```typescript
import { SitePilot, createFallbackMessageGenerator } from 'ai-site-pilot';

const generateFallback = createFallbackMessageGenerator({
  navigate: (args) => `Scrolled to **${args.section}**.`,
  filter: (args) => `Showing **${args.category}** items.`,
});

<SitePilot
  apiEndpoint="/api/chat"
  generateFallbackMessage={generateFallback}
/>
```

## Requirements

- React 18+ or React 19
- Next.js 13+ (for API routes)
- Tailwind CSS (for responsive styles)
- An API key for [Vercel AI Gateway](https://vercel.com/ai-gateway) or any OpenAI-compatible API

## Upgrading from 0.6

0.7 replaces the `provider` option with `baseURL`, so one handler reaches every provider. Requests go to Vercel AI Gateway unless you set it. If you used OpenRouter or Google directly, keep your key and change the handler:

```typescript
// OpenRouter (was the default in 0.6)
createHandler({
  baseURL: 'https://openrouter.ai/api/v1',
  apiKey: process.env.OPENROUTER_API_KEY,
  model: 'google/gemini-2.5-flash-lite',  // Same IDs as before
  systemPrompt: '...',
});

// Google (was provider: 'google')
createHandler({
  baseURL: 'https://generativelanguage.googleapis.com/v1beta/openai',
  apiKey: process.env.GOOGLE_GENERATIVE_AI_API_KEY,
  model: 'gemini-2.5-flash-lite',
  systemPrompt: '...',
});
```

`temperature` is no longer sent unless you set it. The full list is in [CHANGELOG.md](https://github.com/xBenJamminx/ai-site-pilot/blob/main/CHANGELOG.md).

## Troubleshooting

### Button only shows icon, no "Ask AI" text

Your Tailwind config isn't scanning the package.

**Tailwind v4**: Add to your CSS:
```css
@source "../../node_modules/ai-site-pilot/dist/**/*.{js,mjs}";
```

**Tailwind v3**: Add to `tailwind.config.js`:
```js
content: ['./node_modules/ai-site-pilot/dist/**/*.{js,mjs}']
```

### Theme accent color not working

Make sure you're using the `accent` prop (preset) or `accentColor` prop (custom hex):

```tsx
// Using preset
<SitePilot theme={{ accent: 'pink' }} />

// Using custom color
<SitePilot theme={{ accentColor: '#ec4899' }} />
```

Don't set CSS variables directly—use the component props.

### Tools not executing

1. Make sure you're handling tool calls in `onToolCall`:
```tsx
<SitePilot
  onToolCall={(name, args) => {
    console.log('Tool called:', name, args);
    // Handle the tool...
  }}
/>
```

2. Check browser console for errors

### "I've made some changes" generic message

Use `generateFallbackMessage` to customize messages when the AI uses tools without text:

```tsx
import { createFallbackMessageGenerator } from 'ai-site-pilot';

const generateFallback = createFallbackMessageGenerator({
  navigate: (args) => `Navigated to ${args.section}`,
  filter: (args) => `Filtered by ${args.category}`,
});

<SitePilot generateFallbackMessage={generateFallback} />
```

## License

MIT

# ai-site-pilot

[![npm version](https://img.shields.io/npm/v/ai-site-pilot)](https://www.npmjs.com/package/ai-site-pilot)
[![Ko-fi](https://img.shields.io/badge/Ko--fi-Support%20Me-ff5e5b?logo=ko-fi)](https://ko-fi.com/xBenJamminx)

AI chat widget that can **control and navigate your website**. Unlike typical chatbots that just answer questions, Site Pilot can take actions—scroll to sections, open modals, filter content, and more.

Works with any model: Claude, GPT, Gemini, DeepSeek and more through [Vercel AI Gateway](https://vercel.com/ai-gateway), or any OpenAI-compatible API, with your own API key.

## Features

- 🔌 **Any website** - One script tag, or a React component. The backend runs on any JavaScript server
- 📖 **Reads your site** - Give it your address and it answers from your pages
- 🧭 **Built-in actions** - Go to a page, scroll to a section, highlight something, without code
- 🎯 **Tool System** - Define custom actions the AI can take on your site
- 🌊 **Streaming** - Real-time streaming responses
- 🤖 **Any model** - Claude Haiku 5.5 by default; switch to DeepSeek, GPT, Gemini or any other model with one string
- 💬 **Always answers** - after a tool call the AI follows up in words instead of going silent
- 💸 **Cheap to run** - defaults to a low-cost model, and visitor input is size-limited
- 🎤 **Speech** - Voice input and text-to-speech output
- 🎨 **Themeable** - Color presets, your own colors, and no Tailwind needed
- 📱 **Responsive** - Works on all screen sizes

## Quick start in 2 minutes

Works on any site: plain HTML, WordPress, Webflow, Shopify, or any framework. You need one server endpoint, which keeps your API key private, and one script tag.

**1. Add the endpoint.** It reads your site by itself, so there is no content to write:

```js
import { createHandler } from 'ai-site-pilot/api';

const chat = createHandler({
  apiKey: process.env.AI_GATEWAY_API_KEY,
  site: 'https://www.example.com',
  // Only needed when the endpoint is on another domain than the site
  allowedOrigins: ['https://www.example.com'],
});
```

`chat` takes a standard `Request` and returns a `Response`, so it fits any server. If your site has no server, deploy the [Cloudflare Workers example](examples/hono-cloudflare), then use its address below. For the rest, see [Backends](#backends).

**2. Add the tag** to every page:

```html
<script
  src="https://cdn.jsdelivr.net/npm/ai-site-pilot@0.8/dist/widget.js"
  data-api-endpoint="https://your-endpoint.example.com/api/chat"
  data-title="Ask us anything"
  data-accent="blue"
  data-suggestions="What do you offer? | Show me the prices"
  defer
></script>
```

- **WordPress:** a plugin that adds code to the header, or your theme's `functions.php`
- **Webflow:** Site settings > Custom code > Footer code
- **Shopify:** Online Store > Themes > Edit code > `theme.liquid`, before `</body>`

The assistant can now answer from your pages, open them, scroll to sections and highlight things. See [Script tag](#script-tag) for all settings.

### Or have your AI coding agent do it

Paste this into Claude Code, Cursor or another coding agent, in your site's repository:

```text
Add the ai-site-pilot chat widget to this site.
Read https://github.com/xBenJamminx/ai-site-pilot/blob/main/README.md first and follow it.

1. Find out what this site is built with, where its shared layout is and whether it has a server.
2. Backend: install ai-site-pilot and add a POST endpoint at /api/chat with createHandler from
   'ai-site-pilot/api'. Copy the matching folder in the package repository's /examples. If the site
   has no server, set up the examples/hono-cloudflare worker instead, with allowedOrigins set to this
   site's address. Don't deploy it: tell me how.
3. Content: if the site's content lives in data files, import them into siteContent. Otherwise set
   site to the public address of this site.
4. Widget: in a React app, render <SitePilot> once in the root layout with onNavigate connected to
   the router. Import 'ai-site-pilot/styles.css' if the site uses Tailwind and scans the package,
   'ai-site-pilot/standalone.css' otherwise. In any other site, use the script tag or init() from
   'ai-site-pilot/widget'.
5. Match theme.accentColor to the site's main color and write 3 suggested questions its visitors
   would ask.
6. Never put the API key in client code or commit it. Read it from AI_GATEWAY_API_KEY and tell me
   where to set it.
7. Don't add actions that submit forms, buy or delete anything unless I ask for them.
8. Start the site, send the chat a message, ask it to open a page, and show me what changed.
```

## Installation

For React, or for the backend of any site:

```bash
npm install ai-site-pilot
```

### Styles

Import one of these stylesheets next to `<SitePilot />`. The script tag needs neither.

| Your site | Import |
|---|---|
| Doesn't use Tailwind | `ai-site-pilot/standalone.css`. Nothing to configure. |
| Uses Tailwind | `ai-site-pilot/styles.css`, and let Tailwind scan the package as below. `standalone.css` works too, without the scan. |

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

Everything in `standalone.css` is limited to the widget, so it doesn't change the rest of your page. The theme props and CSS variables work the same with both.

## Quick start with React and Next.js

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
import 'ai-site-pilot/standalone.css';  // Or styles.css with Tailwind, see Styles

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

## Backends

`createHandler` returns a function from a standard `Request` to a standard `Response`. Every example below is a complete project that is built and tested with each change:

| Server | The endpoint | Example |
|---|---|---|
| Next.js | `export const POST = createHandler({ ... })` | [nextjs](examples/nextjs) |
| React Router, Remix | `export const action = ({ request }) => chat(request)` | [react-router](examples/react-router) |
| Astro | `export const POST = ({ request }) => chat(request)` | [astro](examples/astro) |
| SvelteKit | `export const POST = ({ request }) => chat(request)` | [sveltekit](examples/sveltekit) |
| Hono, Cloudflare Workers | `app.all('/api/chat', (c) => chat(c.req.raw))` | [hono-cloudflare](examples/hono-cloudflare) |
| Express, plain Node | `app.post('/api/chat', toNodeHandler(chat))` | [express](examples/express) |

`toNodeHandler` comes from `ai-site-pilot/node` and works with or without `express.json()`.

The key is read from `AI_GATEWAY_API_KEY` where the server has `process.env`. Astro, SvelteKit and Cloudflare Workers keep settings elsewhere: pass `apiKey`, as their examples do.

**Site and endpoint on different domains:** list the site in `allowedOrigins`, and send `OPTIONS` requests to the same handler (`app.all` does). Browsers on other sites are then refused.

`allowedOrigins` keeps other websites out, not scripts, which can send any `Origin` they like. Like every public AI endpoint, yours should also have a rate limit from your host, and a spending limit on the API key.

## Script tag

Settings go in `data-` attributes, or in `window.SitePilotConfig` when there are more of them. The attributes win where both are set.

```html
<script>
  window.SitePilotConfig = {
    apiEndpoint: '/api/chat',
    title: 'Ask Acme',
    subtitle: 'Ready to help',
    avatar: '/logo.png',
    welcomeMessage: 'Hi! How can I help?',
    suggestions: ['Show me the plans', { text: 'Contact', icon: '📧' }],
    theme: { accentColor: '#8b5cf6', position: 'bottom-left' },
    features: { clearChat: true },
    // Your own tools: a handler for each name you gave to defineTool
    actions: {
      open_plan: ({ id }) => document.getElementById(id).showModal(),
    },
    // Only for sites that change page without a reload
    onNavigate: (href) => myRouter.push(href),
  };
</script>
<script src="https://cdn.jsdelivr.net/npm/ai-site-pilot@0.8/dist/widget.js" defer></script>
```

Attributes: `data-api-endpoint`, `data-title`, `data-subtitle`, `data-accent` (a preset or a hex color), `data-position`, `data-suggestions` (separated by `|`), `data-welcome-message`, `data-placeholder`, `data-avatar` and `data-open`.

The script is about 64 KB gzipped, with Preact inside. It runs in a Shadow DOM, so your site's styles and the widget's don't affect each other. The conversation is kept in the browser tab, so it survives a page load. Turn that off with `persist: false`.

**JavaScript API**, on `window.SitePilot`:

| Call | What it does |
|---|---|
| `registerAction(name, handler)` | Handles one of your tools. Returns a function that removes it. |
| `init(config)` | Starts the chat, or replaces it with new settings |
| `open()`, `close()`, `toggle()` | Control the panel, for example from your own button |
| `destroy()` | Removes the chat |

The script fires a `sitepilot:ready` event on `window` once the API is there.

**With a bundler and no React** (Vue, Svelte, Astro and so on), import the same thing:

```js
import { init, registerAction } from 'ai-site-pilot/widget';

init({ apiEndpoint: '/api/chat', onNavigate: (href) => router.push(href) });
```

## Automatic site reading

With `site`, the handler reads your public pages and tells the AI about them. It starts from `sitemap.xml`, or follows the links on the start page when there is none.

```typescript
import { createHandler, createSiteReader } from 'ai-site-pilot/api';

const site = createSiteReader({
  url: 'https://www.example.com',
  exclude: ['/blog', '/legal'],
  refreshMinutes: 60,
  // Limits, with their defaults
  maxPages: 25,
  maxPageLength: 3000,     // Characters kept from one page
  maxTotalLength: 30_000,  // Characters kept from all pages together
  maxPageBytes: 1_000_000,
  timeoutMs: 20_000,
});

export const POST = createHandler({ site });

// Read it again right away, for example from a webhook when you publish
await site.refresh();
```

`site: 'https://www.example.com'` does the same with the defaults, and `POST.refreshSite()` refreshes it.

**What you write yourself wins.** Fields in `siteContent` replace what was read, and the pages stay available next to them. With `systemPrompt`, your prompt is used as is, with the pages below it.

```typescript
createHandler({
  site: 'https://www.example.com',
  siteContent: { name: 'Acme', personality: 'playful', additionalContext: 'We are closed in August.' },
});
```

Good to know:

- It follows `robots.txt` (as `ai-site-pilot`, or `*`), `noindex` and `nofollow`, stays on your site, and never opens links that do something, such as `/logout` or `/cart/add`.
- It reads what any visitor can see, without cookies or keys. What it read stays on the server, but the AI can quote it, so leave a page out if it shouldn't.
- Pages that only show their content after JavaScript runs come out empty. Describe those in `siteContent`.
- The first visitor after a server starts waits for the first read, 10 seconds at most. The result is kept in memory, so each serverless instance reads the site once.
- The text goes to the model with every message. The default limit is about 7,500 tokens. For a large catalog, add a search tool instead of raising it.

## Built-in actions

These work without any code. They are on when you use `site`. Otherwise turn them on with `builtInActions: true`, or turn them off with `false`.

| Action | What it does |
|---|---|
| `pilot_go_to_page` | Opens a page of your site, at a section if asked |
| `pilot_scroll_to_section` | Scrolls to a section by its id or heading text |
| `pilot_highlight` | Scrolls to an element and outlines it for a few seconds. It doesn't click it. |

They only open pages on your own site, and refuse addresses that do something when opened, such as `/logout`, `/delete` or `/cart/add`. When the handler knows your pages, it also refuses paths that don't exist. Nothing built in submits a form, buys or deletes. If you want that, define your own tool for it.

In React, pass `onNavigate` so pages open without a reload. Without a client-side router, set `persist` to keep the conversation across page loads.

To replace one, handle its name in `onToolCall` and return `true`, or use `registerAction` with the script tag.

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

Creates the chat endpoint, for Next.js or [any other server](#backends). Use `site` (reads your site), `siteContent` (your own data) or `systemPrompt` (manual).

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
  // Content (use one of these, or site together with one of the others)
  site: 'https://www.example.com',  // Read your site
  siteContent: { ... },        // Auto-generate prompt from your content
  systemPrompt: '...',         // Or write your own prompt

  // Optional
  apiKey: process.env.AI_GATEWAY_API_KEY,  // Your key. Defaults to AI_GATEWAY_API_KEY, then VERCEL_OIDC_TOKEN
  baseURL: 'https://ai-gateway.vercel.sh/v1',  // Or any OpenAI-compatible API
  model: 'anthropic/claude-haiku-5.5',         // Any model ID your provider serves
  tools: [myTool1, myTool2],
  builtInActions: true,        // Go to page, scroll and highlight. On by default with site
  allowedOrigins: ['https://www.example.com'],  // Other domains that may use this endpoint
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
  persist={false}              // Keep the conversation across page loads
  open={isOpen}                // Optional: control the panel yourself
  onOpenChange={setIsOpen}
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

- For the backend: any JavaScript server with standard `fetch`, such as Node 20.3+, Deno, Bun or Cloudflare Workers
- For `<SitePilot />`: React 18 or 19. The script tag and `ai-site-pilot/widget` don't need React.
- An API key for [Vercel AI Gateway](https://vercel.com/ai-gateway) or any OpenAI-compatible API

## Upgrading from 0.7

Nothing to change: 0.7 code works as it is, and the new features are off until you use them. Two things you may want to do:

- Without Tailwind, or to drop its scan of this package, import `ai-site-pilot/standalone.css` instead of `styles.css`.
- If you built your own "go to page" or "scroll to section" tools, you can replace them with `builtInActions: true`.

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

The widget's layout styles are missing. Import `ai-site-pilot/standalone.css`, or if you use `styles.css`, let Tailwind scan the package.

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

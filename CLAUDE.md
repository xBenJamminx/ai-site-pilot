# AI Instructions for ai-site-pilot

This file helps AI coding assistants (Claude, GPT, Copilot) integrate ai-site-pilot into projects.

## What is ai-site-pilot?

A drop-in AI chat widget that can **control and navigate websites**. The AI can execute tools to filter content, open modals, navigate sections, and more.

**Key features:**
- Works with any model through Vercel AI Gateway or any OpenAI-compatible API, with the site owner's own key
- Fast & affordable with Claude Haiku 5.5 default
- Auto-generates system prompts from site content
- Streaming responses with tool execution

## Which setup to use

| The site | Widget | Styles |
|---|---|---|
| React app with Tailwind | `<SitePilot />` in the root layout | `ai-site-pilot/styles.css` plus the Tailwind scan below |
| React app without Tailwind | `<SitePilot />` in the root layout | `ai-site-pilot/standalone.css`, nothing to configure |
| Vue, Svelte, Astro, Vite | `init()` from `ai-site-pilot/widget` | None needed |
| Plain HTML, WordPress, Webflow, Shopify | `<script src=".../dist/widget.js" data-api-endpoint="...">` | None needed |

- **Backend:** `createHandler` is a standard `Request` to `Response` function. Working projects for Next.js, React Router, Astro, SvelteKit, Hono on Cloudflare Workers and Express are in `/examples` of the repository. Express needs `toNodeHandler` from `ai-site-pilot/node`.
- **Different domains for site and endpoint:** set `allowedOrigins` and route `OPTIONS` to the same handler.
- **Content:** import the site's own data files into `siteContent` when there are any. Otherwise `site: 'https://...'` reads the public pages.
- **Going to pages, scrolling and highlighting** are built in: `builtInActions: true` (the default with `site`). Don't write tools for those. Don't add tools that submit forms, buy or delete unless the site owner asks.
- The API key stays on the server. Never put it in client code or in the script tag.

## IMPORTANT: Keeping Chatbot in Sync with Site Content

**The chatbot must always reflect the current site content.** To achieve this:

1. **Find where site data lives** - Look for constants files, data files, CMS exports, or API endpoints that contain the site's content (products, services, team, etc.)

2. **Import from the same source** - The API route should import from these existing data sources, NOT duplicate the data

3. **Maintain this pattern** - When updating site content, the chatbot automatically stays in sync

### Example Pattern

```typescript
// lib/data.ts - The site's single source of truth
export const CLASSES = [
  { id: 'ballet', name: 'Ballet', description: 'Classical ballet', price: '$80/mo' },
  { id: 'jazz', name: 'Jazz', description: 'High-energy jazz', price: '$75/mo' },
];

export const TEACHERS = [
  { id: 'sarah', name: 'Sarah Johnson', role: 'Owner', bio: '15 years experience' },
];

export const SITE_INFO = {
  name: 'Dance Studio',
  email: 'info@studio.com',
  phone: '555-1234',
};
```

```typescript
// app/api/chat/route.ts - Imports from the SAME source
import { CLASSES, TEACHERS, SITE_INFO } from '@/lib/data';
import { createHandler } from 'ai-site-pilot/api';
import { defineTool } from 'ai-site-pilot/tools';

// Define tools (plain objects work too, defineTool just adds type safety)
const navigateTool = defineTool({
  name: 'navigate_to_section',
  description: 'Navigate to a section of the page',
  parameters: {
    type: 'object',
    properties: {
      section: { type: 'string', enum: ['home', 'classes', 'teachers', 'contact'] },
    },
    required: ['section'],
  },
});

export const POST = createHandler({
  siteContent: {
    name: SITE_INFO.name,
    items: [
      ...CLASSES.map(c => ({ ...c, category: 'class' })),
      ...TEACHERS.map(t => ({ ...t, category: 'teacher' })),
    ],
    contact: {
      email: SITE_INFO.email,
      phone: SITE_INFO.phone,
    },
  },
  tools: [navigateTool],
});
```

```tsx
// components/ClassList.tsx - Also uses the same source
import { CLASSES } from '@/lib/data';

export function ClassList() {
  return CLASSES.map(c => <ClassCard key={c.id} {...c} />);
}
```

**Update `lib/data.ts` → Both site AND chatbot update automatically.**

### Route Discovery Checklist (CRITICAL)

Before setting up ai-site-pilot, you MUST discover all routes and content. Missing pages leads to broken navigation.

**Step 1: Enumerate ALL routes**
```bash
# Find all page files (Next.js App Router)
find src/app -name "page.tsx" -o -name "page.js" | sort

# Or for Pages Router
find src/pages -name "*.tsx" -o -name "*.js" | grep -v "_" | sort
```

**Step 2: Build the pages array from actual routes**
```typescript
// Map file paths to route names
// src/app/page.tsx → 'home'
// src/app/about/page.tsx → 'about'
// src/app/classes/page.tsx → 'classes'
// src/app/contact/page.tsx → 'contact'

pages: ['home', 'about', 'classes', 'contact']  // Must match actual routes!
```

**Step 3: Find data sources for each page**
For each page.tsx, check:
- Inline data arrays (e.g., `const classes = [...]`)
- Imported data (e.g., `import { CLASSES } from '@/lib/data'`)
- Component props passed from parent layouts
- API calls or database queries

**Step 4: Consolidate into shared data file**
If data is scattered, create a shared file:
```typescript
// lib/data.ts - Single source of truth
export const SITE_INFO = { name: '...', email: '...', phone: '...' };
export const CLASSES = [...];
export const TEACHERS = [...];
export const FAQS = [...];
```

**Step 5: Verify navigation tool enum matches routes**
```typescript
const navigateTool = defineTool({
  name: 'navigate_to_section',
  parameters: {
    properties: {
      section: {
        type: 'string',
        // This MUST include all navigable pages/sections
        enum: ['home', 'about', 'classes', 'teachers', 'schedule', 'contact'],
      },
    },
  },
});
```

### Common Mistakes to Avoid

1. **Missing subpages** - Check for nested routes like `/about/team`, `/about/history`
2. **Hardcoded pages array** - Don't copy from templates; verify against actual routes
3. **Stale navigation enums** - If you add a new page, update the tool enum
4. **Duplicated data** - Always import from shared source, never copy values

### Making Tools Execute Reliably

By default, AI models may describe where content is instead of using tools to navigate there. Add explicit instructions to make tools execute:

```typescript
siteContent: {
  // ... your content
  additionalContext: `
IMPORTANT - Tool Usage:
- When users ask about classes, ALWAYS use navigate_to_section to show them, then explain.
- When users ask about teachers, ALWAYS navigate to the team section.
- DO NOT just describe where to find things - USE THE TOOLS to take users there directly.
- Be proactive: if discussing a topic, navigate to show it.
  `.trim(),
}

// Or with manual systemPrompt:
systemPrompt: `...
## CRITICAL: Tool Usage
You MUST use tools proactively. When discussing any topic:
1. First, use the relevant tool to navigate/show/filter
2. Then, provide your explanation
Never just describe where something is - take the user there!
...`
```

## Quick Setup (Recommended)

### 1. Install

```bash
npm install ai-site-pilot
```

### 2. Styles

Without Tailwind, import `ai-site-pilot/standalone.css` in step 4 and skip this step. With Tailwind, let it scan the package:

**Tailwind v4** (CSS-based):
```css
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

### 3. Create API Route with `siteContent`

The easiest way - just pass your site's data and the prompt is auto-generated:

```typescript
// app/api/chat/route.ts
import { createHandler } from 'ai-site-pilot/api';
import { defineTool } from 'ai-site-pilot/tools';

// Define tools the AI can use
const navigateTool = defineTool({
  name: 'navigate_to_section',
  description: 'Scroll to a section of the page',
  parameters: {
    type: 'object',
    properties: {
      section: {
        type: 'string',
        description: 'Section ID to navigate to',
        enum: ['hero', 'services', 'about', 'contact'],
      },
    },
    required: ['section'],
  },
});

const showServiceTool = defineTool({
  name: 'show_service',
  description: 'Show details about a specific service',
  parameters: {
    type: 'object',
    properties: {
      serviceId: {
        type: 'string',
        description: 'The service ID',
      },
    },
    required: ['serviceId'],
  },
});

// Create handler with site content - prompt is auto-generated!
export const POST = createHandler({
  model: 'anthropic/claude-haiku-5.5',
  siteContent: {
    name: 'Acme Dance Studio',
    type: 'dance studio',
    description: 'Premier dance education for all ages',
    personality: 'warm, encouraging, and helpful',
    pages: ['home', 'classes', 'teachers', 'schedule', 'contact'],
    items: [
      // Classes
      { id: 'ballet', name: 'Ballet', category: 'class', description: 'Classical ballet for ages 3-adult', price: '$80/month' },
      { id: 'jazz', name: 'Jazz', category: 'class', description: 'High-energy jazz for ages 6+', price: '$75/month' },
      { id: 'hip-hop', name: 'Hip Hop', category: 'class', description: 'Street dance styles for ages 8+', price: '$70/month' },
      // Teachers
      { id: 'sarah', name: 'Sarah Johnson', category: 'teacher', description: 'Owner, 15 years experience, specializes in ballet' },
      { id: 'mike', name: 'Mike Chen', category: 'teacher', description: 'Hip hop and jazz instructor, 8 years experience' },
    ],
    faqs: [
      { question: 'What should I wear?', answer: 'Leotard and ballet slippers for ballet, athletic wear for jazz and hip hop.' },
      { question: 'Do you offer trial classes?', answer: 'Yes! First class is free for new students.' },
    ],
    contact: {
      email: 'info@acmedance.com',
      phone: '555-123-4567',
      address: '123 Dance Street, NYC',
      hours: 'Mon-Sat 9am-8pm',
    },
  },
  tools: [navigateTool, showServiceTool],
});
```

**The AI now automatically knows:**
- All your classes, teachers, pricing
- FAQs and contact info
- What tools to use and when

### 4. Add the Chat Widget

```tsx
// components/ChatWidget.tsx
'use client';

import { useRouter } from 'next/navigation';
import { SitePilot } from 'ai-site-pilot';
import 'ai-site-pilot/styles.css'; // Without Tailwind: 'ai-site-pilot/standalone.css'

// Render once in the root layout (app/layout.tsx) so the chat survives page changes
export function ChatWidget() {
  const router = useRouter();
  const handleToolCall = (name: string, args: Record<string, unknown>) => {
    switch (name) {
      case 'navigate_to_section':
        document.getElementById(args.section as string)?.scrollIntoView({
          behavior: 'smooth',
        });
        break;
      case 'show_service':
        // Dispatch event for your page to handle
        window.dispatchEvent(new CustomEvent('show-service', {
          detail: { serviceId: args.serviceId },
        }));
        break;
    }
  };

  return (
    <SitePilot
      apiEndpoint="/api/chat"
      onToolCall={handleToolCall}
      onNavigate={(href) => router.push(href)}
      suggestions={[
        { text: 'What classes do you offer?', icon: '💃' },
        { text: 'Meet the teachers', icon: '👩‍🏫' },
        { text: 'Contact us', icon: '📞' },
      ]}
      theme={{ accent: 'pink' }}  // or accentColor: '#ec4899'
      welcomeMessage="Hi! I'm your dance studio assistant. How can I help you today?"
    />
  );
}
```

### 5. Environment Variable

```bash
# .env.local (only needed off Vercel; or run `vercel env pull`)
AI_GATEWAY_API_KEY=...
```

On Vercel, auth works automatically through `VERCEL_OIDC_TOKEN`. Never commit `.env.local` or pass the key to client code.

## Alternative: Manual System Prompt

If you need full control, use `systemPrompt` instead of `siteContent`:

```typescript
export const POST = createHandler({
  model: 'anthropic/claude-haiku-5.5',
  systemPrompt: `You are an assistant for Acme Dance Studio.

## Classes
- Ballet: Ages 3-adult, $80/month
- Jazz: Ages 6+, $75/month
- Hip Hop: Ages 8+, $70/month

## Tools
- navigate_to_section: Scroll to a section (hero, classes, teachers, contact)
- show_service: Show details about a class

When users ask about classes, provide specific details.
Use tools proactively to show relevant content.`,
  tools: [navigateTool, showServiceTool],
});
```

## SiteContent Schema

```typescript
interface SiteContent {
  name: string;                    // Business name
  type?: string;                   // Business type (e.g., 'dance studio')
  description?: string;            // Brief description
  personality?: string;            // AI personality (e.g., 'warm and helpful')
  pages?: string[];                // Available navigation pages
  items?: SiteContentItem[];       // Products, services, team, etc.
  faqs?: Array<{ question: string; answer: string }>;
  contact?: {
    email?: string;
    phone?: string;
    address?: string;
    hours?: string;
  };
  additionalContext?: string;      // Extra info for the prompt
}

interface SiteContentItem {
  id: string;                      // Unique identifier
  name: string;                    // Display name
  category?: string;               // Category (e.g., 'class', 'teacher', 'product')
  description?: string;            // Description
  [key: string]: unknown;          // Any extra fields (price, duration, etc.)
}
```

## Theme Presets

Use preset names for easy theming:

```tsx
<SitePilot theme={{ accent: 'pink' }} />   // Hot pink
<SitePilot theme={{ accent: 'amber' }} />  // Default orange/amber
<SitePilot theme={{ accent: 'blue' }} />   // Primary blue
<SitePilot theme={{ accent: 'green' }} />  // Emerald green
<SitePilot theme={{ accent: 'purple' }} /> // Violet purple
<SitePilot theme={{ accent: 'cyan' }} />   // Teal cyan
```

Or use a custom hex color:

```tsx
<SitePilot theme={{ accentColor: '#8b5cf6' }} />
```

## Tool-Only Response Handling

When the AI uses tools without text, customize the fallback message:

```tsx
import { SitePilot, createFallbackMessageGenerator } from 'ai-site-pilot';

const generateFallback = createFallbackMessageGenerator({
  navigate_to_section: (args) => `Scrolled to **${args.section}**.`,
  show_service: (args) => `Showing details for **${args.serviceId}**.`,
  filter_products: (args) => `Filtered to **${args.category}** products.`,
});

<SitePilot
  apiEndpoint="/api/chat"
  generateFallbackMessage={generateFallback}
/>
```

## Full Props Reference

```typescript
interface SitePilotProps {
  // Required
  apiEndpoint: string;

  // Tool handling
  onToolCall?: (name: string, args: Record<string, unknown>) => void | Promise<void>;
  // Use createFallbackMessageGenerator() to build this
  generateFallbackMessage?: (toolCalls: Array<{ name: string; args: Record<string, unknown> }>) => string;

  // Links in answers to paths on this site ("/pricing"): pass your router's push
  onNavigate?: (href: string) => void;

  // UI customization
  title?: string;
  subtitle?: string;
  avatar?: ReactNode;
  suggestions?: Array<{ text: string; icon?: string }>;
  welcomeMessage?: string;
  placeholder?: string;
  defaultOpen?: boolean;
  className?: string;

  // Theme (colors are CSS values)
  theme?: {
    position?: 'bottom-right' | 'bottom-left' | 'top-right' | 'top-left';
    borderRadius?: number;
    accent?: 'amber' | 'pink' | 'blue' | 'green' | 'purple' | 'red' | 'cyan' | 'orange';
    accentColor?: string;  // Hex color (overrides accent)
    accentColorDark?: string;
    backgroundColor?: string;
    textColor?: string;
    textMutedColor?: string;
    borderColor?: string;
    userMessageBg?: string;
    assistantMessageBg?: string;
  };

  // Features (the first four are on by default)
  features?: {
    speech?: boolean;       // Voice input
    tts?: boolean;          // Read answers aloud
    fullscreen?: boolean;   // Full screen button
    suggestions?: boolean;  // Suggestion chips
    draggable?: boolean;    // Move the panel
    clearChat?: boolean;    // "Start over" in the menu
    summary?: boolean;      // "Summarize chat" in the menu
    exportChat?: boolean;   // "Download chat" in the menu
  };
}
```

## Common Patterns

### E-commerce Site

```typescript
siteContent: {
  name: 'MyStore',
  type: 'online store',
  items: [
    { id: 'laptop-1', name: 'MacBook Pro', category: 'product', price: '$1999', inStock: true },
    { id: 'phone-1', name: 'iPhone 15', category: 'product', price: '$999', inStock: true },
  ],
  pages: ['home', 'products', 'cart', 'checkout'],
}

// Tools: search_products, filter_by_category, add_to_cart, open_product
```

### Portfolio Site

```typescript
siteContent: {
  name: 'Jane Developer',
  type: 'portfolio',
  items: [
    { id: 'project-1', name: 'Acme Dashboard', category: 'project', status: 'Live', tech: 'React, Node' },
    { id: 'project-2', name: 'FitTrack App', category: 'project', status: 'Live', tech: 'React Native' },
  ],
  pages: ['hero', 'projects', 'about', 'contact'],
}

// Tools: filter_projects, open_project_modal, navigate_to_section, open_contact
```

### SaaS Landing Page

```typescript
siteContent: {
  name: 'CloudSync',
  type: 'SaaS platform',
  description: 'Real-time data synchronization for teams',
  items: [
    { id: 'starter', name: 'Starter Plan', category: 'pricing', price: '$9/mo', features: '5 users, 10GB' },
    { id: 'pro', name: 'Pro Plan', category: 'pricing', price: '$29/mo', features: '25 users, 100GB' },
  ],
  faqs: [
    { question: 'Is there a free trial?', answer: 'Yes, 14-day free trial on all plans.' },
  ],
}

// Tools: navigate_to_section, show_pricing, open_signup, open_demo
```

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

### Theme colors not working
Use component props, not CSS variables:
```tsx
// Good
<SitePilot theme={{ accent: 'pink' }} />

// Bad - don't set CSS vars directly
```

### AI gives generic responses
Use `siteContent` to provide actual data about your site. The AI only knows what you tell it.

### Tools not executing
1. Check `onToolCall` is passed to SitePilot
2. Verify tool names match between API and client handler
3. Check browser console for errors

## Available Models

| Model | ID | Notes |
|-------|-----|-------|
| Claude Haiku 5.5 | `anthropic/claude-haiku-5.5` | Default. Cheapest, short answers, stays on topic |
| DeepSeek V4.1 Flash | `deepseek/deepseek-v4.1-flash` | Same tool accuracy, longer answers |
| Claude Sonnet 5.5 | `anthropic/claude-sonnet-5.5` | Better answers for content-heavy sites |

Any AI Gateway model ID works. For another OpenAI-compatible provider, pass `baseURL` and `apiKey`.

See all models at [vercel.com/ai-gateway/models](https://vercel.com/ai-gateway/models)

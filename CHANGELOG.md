# Changelog

## 0.8.0

Works on any website, not only React with Next.js and Tailwind. Nothing changes for 0.7 code: see [Upgrading from 0.7](README.md#upgrading-from-07).

### Added

- A script-tag build, `dist/widget.js`: one tag puts the chat on any page, inside a Shadow DOM. `window.SitePilot` has `registerAction`, `init`, `open`, `close`, `toggle` and `destroy`. The same build can be imported from `ai-site-pilot/widget`.
- `ai-site-pilot/standalone.css`: compiled styles for sites without Tailwind.
- `site` on `createHandler`, and `createSiteReader`: read the site's pages instead of writing `siteContent`. Follows `robots.txt`, has size limits, refreshes itself, and merges with what you write.
- Built-in actions: go to a page, scroll to a section, highlight an element. On with `site`, or with `builtInActions: true`.
- `toNodeHandler` in `ai-site-pilot/node`, for Express and plain Node servers.
- `allowedOrigins`, for a site and endpoint on different domains.
- `persist`, `open` and `onOpenChange` on `<SitePilot />`.
- Examples for Next.js, React Router, Astro, SvelteKit, Hono on Cloudflare Workers, Express and plain HTML.

### Changed

- `react` and `react-dom` are optional peer dependencies, since the backend and the script tag don't need them.
- The model stops when the visitor leaves in the middle of an answer.
- Streaming responses no longer send `Connection: keep-alive`, which HTTP/2 servers reject, and ask proxies not to buffer them.

### Fixed

- `createHandler` no longer crashes on runtimes without `process`, such as Cloudflare Workers.
- The ⋯ menu and full screen work when the widget is inside a Shadow DOM.

## 0.7.0

### Breaking

- `createHandler` no longer takes `provider`, `siteUrl` or `siteName`. Requests go to Vercel AI Gateway by default, and `baseURL` plus `apiKey` reach any other OpenAI-compatible API. See [Upgrading from 0.6](README.md#upgrading-from-06).
- `OPENROUTER_API_KEY` and `GOOGLE_GENERATIVE_AI_API_KEY` are no longer read automatically. Pass the key as `apiKey`.
- The default model is now `anthropic/claude-haiku-5.5`.
- `temperature` is only sent when you set it, because several current models reject it.

### Added

- The assistant follows up in words after using a tool, instead of going silent.
- Limits on what a visitor can send: 20 messages of 4,000 characters by default (`limits`).
- `effort` and `extraBody` on `createHandler`.
- `onNavigate`, so links in answers change the page without closing the chat.
- `avatar`, for your own logo in the header.

### Changed

- Quieter header: read aloud, summarize, download and start over moved into a ⋯ menu.
- The in-between "expanded" panel size is gone. The panel is either docked or full screen.
- The panel is sized by the package's own stylesheet, so it no longer depends on Tailwind for that.
- `features.minimize` has no effect. The close button does the same thing and keeps the conversation.
- Works with Motion (`framer-motion`) 12 through 15.

### Fixed

- Full screen no longer makes the chat disappear.
- The text box keeps focus after sending.
- Tools without arguments now run.
- A streamed event split across two network chunks is no longer lost.

## 0.6.0

- Direct Google Gemini support next to OpenRouter, `maxTokens`, `title` and `subtitle`, chat summary, Markdown export, copy button and a thinking indicator.

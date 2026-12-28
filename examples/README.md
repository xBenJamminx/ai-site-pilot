# Examples

| Folder | What it shows |
|---|---|
| [nextjs](nextjs) | React component, without Tailwind |
| [react-router](react-router) | React component. Remix v2 works the same way. |
| [astro](astro) | `init()` from `ai-site-pilot/widget`, no React |
| [sveltekit](sveltekit) | `init()` connected to SvelteKit's router, no React |
| [express](express) | `toNodeHandler`, with the script tag served from your own server |
| [hono-cloudflare](hono-cloudflare) | A backend for sites without a server. Reads the site by itself. |
| [html](html) | A plain page with the script tag, using the endpoint above |

To run one, set `AI_GATEWAY_API_KEY` in its folder (`.env` for most, `.env.local` for Next.js, `.dev.vars` for Cloudflare), then:

```bash
npm install
npm run dev
```

In a checkout of this repository, `npm run example nextjs` from the root runs an example with your local version of the package. `npm run test:examples` installs, builds and chats with all of them, with the model mocked.

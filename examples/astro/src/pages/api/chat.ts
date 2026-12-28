import type { APIRoute } from 'astro';
import { getSecret } from 'astro:env/server';
import { createHandler } from 'ai-site-pilot/api';
import { siteContent } from '../../site';

export const prerender = false;

const chat = createHandler({ apiKey: getSecret('AI_GATEWAY_API_KEY'), siteContent, builtInActions: true });

export const POST: APIRoute = ({ request }) => chat(request);

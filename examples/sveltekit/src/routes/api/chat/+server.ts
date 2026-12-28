import { AI_GATEWAY_API_KEY } from '$app/env/private';
import { createHandler } from 'ai-site-pilot/api';
import { siteContent } from '../../../site';

const chat = createHandler({ apiKey: AI_GATEWAY_API_KEY, siteContent, builtInActions: true });

export const POST = ({ request }: { request: Request }) => chat(request);

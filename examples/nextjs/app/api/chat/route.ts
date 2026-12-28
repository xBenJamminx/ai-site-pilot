import { createHandler } from 'ai-site-pilot/api';
import { siteContent } from '../../../lib/site';

// The key comes from AI_GATEWAY_API_KEY, or from Vercel when deployed there
export const POST = createHandler({ siteContent, builtInActions: true });

import { createHandler } from 'ai-site-pilot/api';
import { siteContent } from '../site';

const chat = createHandler({ siteContent, builtInActions: true });

// Remix v2 works the same way: an action in app/routes/api.chat.ts
export function action({ request }: { request: Request }) {
  return chat(request);
}

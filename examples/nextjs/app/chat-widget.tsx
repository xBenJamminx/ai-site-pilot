'use client';

import { useRouter } from 'next/navigation';
import { SitePilot } from 'ai-site-pilot';
// This site has no Tailwind. With Tailwind, import 'ai-site-pilot/styles.css'.
import 'ai-site-pilot/standalone.css';

export function ChatWidget() {
  const router = useRouter();
  return (
    <SitePilot
      apiEndpoint="/api/chat"
      onNavigate={(href) => router.push(href)}
      suggestions={[{ text: 'Show me the plans' }, { text: 'How do I reach you?' }]}
    />
  );
}

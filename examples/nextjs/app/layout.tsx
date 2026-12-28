import type { ReactNode } from 'react';
import { ChatWidget } from './chat-widget';

export const metadata = { title: 'Acme Studio' };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body style={{ fontFamily: 'system-ui' }}>
        {children}
        {/* In the layout, so the chat stays open when the visitor changes page */}
        <ChatWidget />
      </body>
    </html>
  );
}

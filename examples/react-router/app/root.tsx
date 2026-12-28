import type { ReactNode } from 'react';
import { Links, Meta, Outlet, Scripts, ScrollRestoration, useNavigate } from 'react-router';
import { SitePilot } from 'ai-site-pilot';
// This site has no Tailwind. With Tailwind, import 'ai-site-pilot/styles.css'.
import 'ai-site-pilot/standalone.css';

export function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <title>Acme Studio</title>
        <Meta />
        <Links />
      </head>
      <body style={{ fontFamily: 'system-ui' }}>
        {children}
        <ScrollRestoration />
        <Scripts />
      </body>
    </html>
  );
}

export default function App() {
  const navigate = useNavigate();
  return (
    <>
      <Outlet />
      <SitePilot
        apiEndpoint="/api/chat"
        onNavigate={(href) => navigate(href)}
        suggestions={[{ text: 'Show me the plans' }, { text: 'How do I reach you?' }]}
      />
    </>
  );
}

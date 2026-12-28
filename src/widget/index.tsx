/**
 * The widget without a framework: mounts the chat on any page, inside a shadow
 * root so the page's styles and the chat's never touch. Preact stands in for
 * React and is bundled in, so the page needs nothing else.
 *
 * Importing this file does nothing until `init` is called, so it is safe to
 * import in code that also runs on a server.
 */

import { render } from 'preact';
import css from 'virtual:widget-styles';
import { SitePilot } from '../components/SitePilot';
import { isBuiltInAction } from '../actions/definitions';
import type { SitePilotFeatures, SitePilotTheme, Suggestion } from '../types';

/** Runs when the AI calls the action. Return false on a built-in action to keep its default behavior too. */
export type ActionHandler = (args: Record<string, unknown>) => unknown;

export interface WidgetConfig {
  /** URL of your chat endpoint. On another domain, that endpoint needs `allowedOrigins`. */
  apiEndpoint: string;
  theme?: SitePilotTheme;
  title?: string;
  subtitle?: string;
  /** Suggested questions, as text or as { text, icon } */
  suggestions?: Array<string | Suggestion>;
  welcomeMessage?: string;
  placeholder?: string;
  /** Image URL of your logo */
  avatar?: string;
  features?: SitePilotFeatures;
  defaultOpen?: boolean;
  /** Keep the conversation when the visitor changes page. On by default. */
  persist?: boolean;
  /** Handlers for your own tools, by tool name */
  actions?: Record<string, ActionHandler>;
  /** Called for every tool the AI calls, next to `actions` */
  onToolCall?: (name: string, args: Record<string, unknown>) => void | Promise<void>;
  /** Change page without a reload, if your site has a client-side router */
  onNavigate?: (href: string) => void;
}

interface Mounted {
  config: WidgetConfig;
  host: HTMLElement;
  container: ShadowRoot;
  open: boolean;
}

const actions = new Map<string, ActionHandler>();
let mounted: Mounted | null = null;
let pendingInit: (() => void) | null = null;

function addStyles(root: ShadowRoot) {
  try {
    // Works under a Content-Security-Policy that blocks inline styles
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(css);
    root.adoptedStyleSheets = [sheet];
  } catch {
    const style = document.createElement('style');
    style.textContent = css;
    root.appendChild(style);
  }
}

async function handleToolCall(name: string, args: Record<string, unknown>): Promise<boolean> {
  const config = mounted?.config;
  await config?.onToolCall?.(name, args);
  const action = actions.get(name) ?? config?.actions?.[name];
  if (action) return (await action(args)) !== false;
  if (!config?.onToolCall && !isBuiltInAction(name)) {
    console.warn(`ai-site-pilot: no action registered for "${name}"`);
  }
  return false;
}

function update() {
  if (!mounted) return;
  const { config, container, open } = mounted;
  render(
    <SitePilot
      apiEndpoint={config.apiEndpoint}
      theme={config.theme}
      title={config.title}
      subtitle={config.subtitle}
      suggestions={config.suggestions?.map((s) => (typeof s === 'string' ? { text: s } : s))}
      welcomeMessage={config.welcomeMessage}
      placeholder={config.placeholder}
      avatar={config.avatar ? <img src={config.avatar} alt="" className="pilot-avatar-image" /> : undefined}
      features={config.features}
      persist={config.persist ?? true}
      onToolCall={handleToolCall}
      onNavigate={config.onNavigate}
      open={open}
      onOpenChange={setOpen}
    />,
    container
  );
}

function setOpen(open: boolean) {
  if (!mounted || mounted.open === open) return;
  mounted.open = open;
  update();
}

function mount(config: WidgetConfig) {
  const host = document.createElement('div');
  host.id = 'ai-site-pilot';
  const container = host.attachShadow({ mode: 'open' });
  addStyles(container);
  document.body.appendChild(host);
  mounted = { config, host, container, open: config.defaultOpen ?? false };
  update();
}

/** Show the chat on this page. Calling it again replaces the chat with the new settings. */
export function init(config: WidgetConfig): void {
  if (!config?.apiEndpoint) throw new Error('ai-site-pilot: apiEndpoint is required');
  destroy();
  if (document.body) {
    mount(config);
    return;
  }
  const start = () => {
    pendingInit = null;
    mount(config);
  };
  pendingInit = start;
  document.addEventListener('DOMContentLoaded', start, { once: true });
}

/** Remove the chat from the page. Registered actions are kept. */
export function destroy(): void {
  if (pendingInit) document.removeEventListener('DOMContentLoaded', pendingInit);
  pendingInit = null;
  if (!mounted) return;
  render(null, mounted.container);
  mounted.host.remove();
  mounted = null;
}

/**
 * Handle a tool you defined in `createHandler`. Works before and after `init`.
 * Registering the name of a built-in action replaces it. Returns a function
 * that removes the handler.
 */
export function registerAction(name: string, handler: ActionHandler): () => void {
  actions.set(name, handler);
  return () => {
    if (actions.get(name) === handler) actions.delete(name);
  };
}

export function open(): void {
  setOpen(true);
}

export function close(): void {
  setOpen(false);
}

export function toggle(): void {
  if (mounted) setOpen(!mounted.open);
}

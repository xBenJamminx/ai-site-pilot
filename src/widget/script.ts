/**
 * Entry of the script-tag build (dist/widget.js). Sets window.SitePilot and
 * starts the chat when the page has given it settings, in either form:
 *
 *   <script src=".../widget.js" data-api-endpoint="/api/chat" defer></script>
 *
 *   <script>window.SitePilotConfig = { apiEndpoint: '/api/chat' };</script>
 *   <script src=".../widget.js" defer></script>
 */

import * as widget from './index';
import type { WidgetConfig } from './index';
import type { AccentPreset, SitePilotTheme } from '../types';

declare global {
  interface Window {
    SitePilot?: typeof widget;
    SitePilotConfig?: Partial<WidgetConfig>;
  }
}

function readAttributes(script: HTMLElement | null): Partial<WidgetConfig> {
  const data = script?.dataset ?? {};
  const theme: SitePilotTheme = {};
  if (data.accent) {
    if (/^#/.test(data.accent)) theme.accentColor = data.accent;
    else theme.accent = data.accent as AccentPreset;
  }
  if (data.position) theme.position = data.position as SitePilotTheme['position'];

  const config: Partial<WidgetConfig> = {
    apiEndpoint: data.apiEndpoint,
    title: data.title,
    subtitle: data.subtitle,
    welcomeMessage: data.welcomeMessage,
    placeholder: data.placeholder,
    avatar: data.avatar,
    suggestions: data.suggestions?.split('|').map((s) => s.trim()).filter(Boolean),
    theme: Object.keys(theme).length > 0 ? theme : undefined,
    defaultOpen: data.open !== undefined ? data.open !== 'false' : undefined,
  };
  return Object.fromEntries(Object.entries(config).filter(([, value]) => value !== undefined));
}

// Some script optimizers run the file without document.currentScript
const script = (document.currentScript as HTMLElement | null) ?? document.querySelector<HTMLElement>('script[data-api-endpoint]');

window.SitePilot = widget;
const config = { ...window.SitePilotConfig, ...readAttributes(script) };
if (config.apiEndpoint) widget.init(config as WidgetConfig);
window.dispatchEvent(new CustomEvent('sitepilot:ready', { detail: widget }));

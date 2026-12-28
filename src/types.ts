/**
 * Core types for ai-site-pilot
 */

import type { ReactNode } from 'react';

// Chat message types
export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: Date;
  toolCalls?: ToolExecution[];
}

// Tool execution result from the AI
export interface ToolExecution {
  name: string;
  args: Record<string, unknown>;
}

// Streaming event types
export type StreamEvent =
  | { type: 'text'; content: string }
  | { type: 'tool'; name: string; args: Record<string, unknown> }
  | { type: 'done' }
  | { type: 'error'; message: string };

// Suggestion for the chat UI
export interface Suggestion {
  text: string;
  icon?: string;
}

/** Preset accent color names */
export type AccentPreset = 'amber' | 'pink' | 'blue' | 'green' | 'purple' | 'red' | 'cyan' | 'orange';

// Theme configuration - all colors accept CSS color values (hex, rgb, hsl, etc.)
export interface SitePilotTheme {
  /** Position of the chat panel */
  position?: 'bottom-right' | 'bottom-left' | 'top-right' | 'top-left';
  /** Border radius in pixels */
  borderRadius?: number;

  // Color customization
  /** Simple preset accent color - e.g., 'pink', 'blue', 'amber' */
  accent?: AccentPreset;
  /** Custom accent color (hex, rgb, hsl) - e.g., '#f59e0b' or 'rgb(245, 158, 11)' */
  accentColor?: string;
  /** Secondary accent color for gradients - defaults to darker version of accentColor */
  accentColorDark?: string;
  /** Panel background color - e.g., '#0F0720' */
  backgroundColor?: string;
  /** Primary text color - e.g., '#ffffff' */
  textColor?: string;
  /** Muted/secondary text color - e.g., '#a1a1aa' */
  textMutedColor?: string;
  /** Border color - e.g., 'rgba(255,255,255,0.1)' */
  borderColor?: string;
  /** User message background (gradient start) */
  userMessageBg?: string;
  /** Assistant message background */
  assistantMessageBg?: string;
}

// Feature toggles
export interface SitePilotFeatures {
  /** Enable speech recognition input */
  speech?: boolean;
  /** Enable text-to-speech for responses */
  tts?: boolean;
  /** Enable fullscreen mode toggle */
  fullscreen?: boolean;
  /** Show suggestion chips */
  suggestions?: boolean;
  /** @deprecated No effect since 0.7.0: the close button already collapses the chat and keeps the conversation */
  minimize?: boolean;
  /** Enable dragging the chat panel around the screen */
  draggable?: boolean;
  /** Enable clear chat button to reset conversation */
  clearChat?: boolean;
  /** Enable a button that asks the AI to summarize the conversation */
  summary?: boolean;
  /** Enable a button that downloads the conversation as Markdown */
  exportChat?: boolean;
}

/** Return true from onToolCall to replace a built-in action */
export type ToolCallResult = void | boolean;

// Main component props
export interface SitePilotProps {
  /** API endpoint for chat (e.g., '/api/chat') */
  apiEndpoint: string;
  /** Theme configuration */
  theme?: SitePilotTheme;
  /** Suggestion prompts to show */
  suggestions?: Suggestion[];
  /** Feature toggles */
  features?: SitePilotFeatures;
  /**
   * Callback when a tool is called by the AI. It also receives the built-in
   * actions ("pilot_go_to_page" and so on); return true to handle one yourself
   * instead of the default behavior.
   */
  onToolCall?: (toolName: string, args: Record<string, unknown>) => ToolCallResult | Promise<ToolCallResult>;
  /**
   * Called when a visitor clicks a link to a path on this site ("/work/retell")
   * in an answer. Pass your router's push so the page changes without a reload
   * and the chat stays open. Without it, links load normally.
   */
  onNavigate?: (href: string) => void;
  /** Generate a fallback message when AI uses tools but provides no text.
   * Use createFallbackMessageGenerator() helper for easy setup. */
  generateFallbackMessage?: (toolCalls: ToolExecution[]) => string;
  /** Initial open state */
  defaultOpen?: boolean;
  /** Controls whether the panel is open. Leave it out to let the widget manage it. */
  open?: boolean;
  /** Called when the visitor opens or closes the panel */
  onOpenChange?: (open: boolean) => void;
  /**
   * Keep the conversation in the browser tab (sessionStorage), so it survives a
   * full page load. Turn it on for sites that reload on every page. Off by default.
   */
  persist?: boolean;
  /** Placeholder text for input */
  placeholder?: string;
  /** Title in the panel header */
  title?: string;
  /** Status line under the title */
  subtitle?: string;
  /** Logo shown at the top left of the panel. Defaults to a sparkle icon. */
  avatar?: ReactNode;
  /** Welcome message shown before first interaction */
  welcomeMessage?: string;
  /** Custom class name for the container */
  className?: string;
}


// Tool definition for the registry
export interface ToolDefinition<TParams extends Record<string, unknown> = Record<string, unknown>> {
  /** Unique name for the tool */
  name: string;
  /** Description shown to the AI */
  description: string;
  /** Parameter schema */
  parameters: ToolParameters;
  /** Handler function (client-side only) */
  handler?: (params: TParams) => void | Promise<void>;
}

// Tool parameter schema
export interface ToolParameters {
  type: 'object';
  properties: Record<string, ToolParameterProperty>;
  required: string[];
}

// Individual parameter property
export interface ToolParameterProperty {
  type: 'string' | 'number' | 'boolean' | 'array';
  description: string;
  enum?: string[];
  items?: { type: string };
}

/**
 * API exports
 */

// Main handler, routed through Vercel AI Gateway
export { createHandler } from './createHandler';
export type { ChatHandler, HandlerConfig, ReasoningEffort } from './createHandler';

// System prompt generator for easy setup
// Automatic site reading
export { createSiteReader } from '../site';
export type { SiteReader, SiteReaderOptions } from '../site';

export { generateSystemPrompt } from './generateSystemPrompt';
export type { SiteContent, SiteContentItem, SitePage } from './generateSystemPrompt';

// SSE utilities for custom implementations
export { createSSEEncoder, getSSEHeaders, parseSSEStream } from './streaming';

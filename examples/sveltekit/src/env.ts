import { defineEnvVars } from '@sveltejs/kit/env';

export const variables = defineEnvVars({
  AI_GATEWAY_API_KEY: { schema: (value) => value, description: 'Vercel AI Gateway key, used by the chat endpoint' },
});

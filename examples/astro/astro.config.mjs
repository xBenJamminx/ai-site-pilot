import node from '@astrojs/node';
import { defineConfig } from 'astro/config';

// The chat endpoint needs a server. Any adapter works; the pages can stay static.
export default defineConfig({ adapter: node({ mode: 'standalone' }) });

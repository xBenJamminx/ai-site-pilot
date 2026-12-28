import { fileURLToPath } from 'node:url';
import { defineConfig, type Options } from 'tsup';
import { buildWidgetCss } from './scripts/build-css.mjs';

type EsbuildPlugin = NonNullable<Options['esbuildPlugins']>[number];

/** Puts the compiled stylesheet in the widget as a string, for its shadow root */
const widgetCss: EsbuildPlugin = {
  name: 'widget-css',
  setup(build) {
    build.onResolve({ filter: /^virtual:widget-styles$/ }, (args) => ({ path: args.path, namespace: 'widget-css' }));
    build.onLoad({ filter: /.*/, namespace: 'widget-css' }, async () => ({ contents: await buildWidgetCss(), loader: 'text' }));
  },
};

/** Builds that carry everything they need, with Preact in place of React */
const selfContained: Options = {
  noExternal: [/.*/],
  platform: 'browser',
  target: 'es2020',
  minify: true,
  treeshake: true,
  splitting: false,
  define: { 'process.env.NODE_ENV': '"production"' },
  esbuildPlugins: [widgetCss],
  esbuildOptions(options) {
    options.alias = {
      'framer-motion': fileURLToPath(new URL('./src/widget/motion.tsx', import.meta.url)),
      'decode-named-character-reference': fileURLToPath(new URL('./src/widget/entities.ts', import.meta.url)),
      react: 'preact/compat',
      'react-dom': 'preact/compat',
      'react/jsx-runtime': 'preact/jsx-runtime',
    };
    options.legalComments = 'none';
  },
};

export default defineConfig([
  {
    entry: {
      index: 'src/index.ts',
      'api/index': 'src/api/index.ts',
      'tools/index': 'src/tools/index.ts',
      'hooks/index': 'src/hooks/index.ts',
      'node/index': 'src/node/index.ts',
    },
    format: ['cjs', 'esm'],
    dts: true,
    splitting: false,
    sourcemap: true,
    external: ['react', 'react-dom'],
    // Bundled so the CommonJS build works too: htmlparser2 is ESM only
    noExternal: ['htmlparser2'],
    treeshake: true,
    minify: false,
  },
  {
    // import { init } from 'ai-site-pilot/widget'
    ...selfContained,
    entry: { 'widget/index': 'src/widget/index.tsx' },
    format: ['esm'],
    dts: true,
  },
  {
    // <script src=".../dist/widget.js">
    ...selfContained,
    entry: { widget: 'src/widget/script.ts' },
    format: ['iife'],
    outExtension: () => ({ js: '.js' }),
  },
]);

/**
 * Runs the examples against this checkout instead of the published package.
 *
 *   npm run example nextjs          Install and start one example in dev mode
 *   npm run test:examples           Install, build, start and chat with every example
 *   npm run test:examples astro     The same for some of them
 *
 * The tests work on a copy, with the model mocked.
 */

import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { cp, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const [command, ...names] = process.argv.slice(2);

const run = (cmd, args, options = {}) =>
  new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'], ...options });
    let output = '';
    child.stdout?.on('data', (data) => { output += data; });
    child.stderr?.on('data', (data) => { output += data; });
    child.on('error', reject);
    child.on('close', (code) => (code === 0 ? resolve(output) : reject(new Error(`${cmd} ${args.join(' ')} failed\n${output}`))));
  });

/** The package as npm would publish it */
async function pack(into) {
  const output = await run('npm', ['pack', '--json', '--ignore-scripts', '--pack-destination', into], { cwd: root });
  const [file] = (await readdir(into)).filter((name) => name.endsWith('.tgz'));
  if (!file) throw new Error(output);
  return join(into, file);
}

const freePort = () =>
  new Promise((resolve) => {
    const server = createServer().listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });

async function waitUntilUp(url, status, getOutput) {
  for (let i = 0; i < 150; i++) {
    try {
      const response = await fetch(url);
      if (response.status === status) return;
    } catch {
      // Not listening yet
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error(`${url} did not start\n${getOutput().slice(0, 2000)}`);
}

/** Start an example's production server. Returns its address and a way to stop it. */
async function start(name, dir) {
  const port = await freePort();
  const siteUrl = name === 'hono-cloudflare' ? 'https://acme.test' : undefined;
  let args = ['start'];
  if (siteUrl) {
    // Run in the Workers runtime, behind an entry file that loads the mock first
    await cp(new URL('../e2e/mock-gateway.mjs', import.meta.url), join(dir, 'mock-gateway.mjs'));
    await writeFile(join(dir, 'mock-entry.mjs'), "import './mock-gateway.mjs';\nexport { default } from './src/index.ts';\n");
    args = ['exec', '--', 'wrangler', 'dev', 'mock-entry.mjs', '--port', String(port), '--ip', '127.0.0.1',
      '--var', `SITE_URL:${siteUrl}`, '--var', 'AI_GATEWAY_API_KEY:k'];
  }
  let output = '';
  const child = spawn('npm', args, {
    cwd: dir,
    detached: true, // So that stopping it also stops what npm started
    env: {
      ...process.env,
      PORT: String(port),
      HOST: '127.0.0.1',
      NODE_ENV: 'production',
      AI_GATEWAY_API_KEY: 'k',
      WRANGLER_SEND_METRICS: 'false',
      NODE_OPTIONS: siteUrl ? '' : `--import ${new URL('../e2e/mock-gateway.mjs', import.meta.url).href}`,
    },
  });
  child.stdout.on('data', (data) => { output += data; });
  child.stderr.on('data', (data) => { output += data; });
  const stop = () => {
    try {
      process.kill(-child.pid);
    } catch {
      // Already gone
    }
  };
  const origin = `http://127.0.0.1:${port}`;
  try {
    await waitUntilUp(origin, siteUrl ? 404 : 200, () => output);
  } catch (error) {
    stop();
    throw error;
  }
  return { origin, siteUrl, stop };
}

async function chatInBrowser(browser, origin) {
  const page = await browser.newPage({ viewport: { width: 1000, height: 800 } });
  const errors = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  await page.goto(origin);
  await page.getByRole('button', { name: 'Open chat' }).click();
  await page.getByText('Show me the plans').click();
  await page.getByText('Mock answer').waitFor({ timeout: 10_000 });
  const width = await page.locator('.pilot-panel').evaluate((el) => el.offsetWidth);
  if (width !== 400) throw new Error(`the panel is ${width}px wide: its styles are missing`);
  if (errors.length > 0) throw new Error(errors.join('\n'));
  await page.close();
}

async function testExample(name, tarball, work, browser) {
  const dir = join(work, name);
  await cp(join(root, 'examples', name), dir, {
    recursive: true,
    filter: (path) => !/[/\\](node_modules|dist|build|\.next|\.astro|\.svelte-kit|\.react-router|\.wrangler)$/.test(path),
  });
  const packagePath = join(dir, 'package.json');
  const pkg = JSON.parse(await readFile(packagePath, 'utf8'));
  pkg.dependencies['ai-site-pilot'] = `file:${tarball}`;
  await writeFile(packagePath, JSON.stringify(pkg));
  await run('npm', ['install', '--no-audit', '--no-fund'], { cwd: dir });
  if (pkg.scripts.build) await run('npm', ['run', 'build'], { cwd: dir, env: { ...process.env, WRANGLER_SEND_METRICS: 'false', NEXT_TELEMETRY_DISABLED: '1', ASTRO_TELEMETRY_DISABLED: '1' } });
  if (name === 'hono-cloudflare') await run('npx', ['tsc'], { cwd: dir });

  const server = await start(name, dir);
  try {
    const response = await fetch(`${server.origin}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: server.siteUrl ?? server.origin },
      body: JSON.stringify({ messages: [{ role: 'user', content: 'Hi' }] }),
    });
    const body = await response.text();
    if (!body.includes('Mock answer') || !body.includes('"done"')) throw new Error(`HTTP ${response.status}: ${body}`);
    if (server.siteUrl) {
      if (response.headers.get('access-control-allow-origin') !== server.siteUrl) throw new Error('CORS headers are missing');
    } else {
      await chatInBrowser(browser, server.origin);
    }
  } finally {
    await server.stop();
  }
}

const available = (await readdir(join(root, 'examples'), { withFileTypes: true }))
  .filter((entry) => entry.isDirectory() && existsSync(join(root, 'examples', entry.name, 'package.json')))
  .map((entry) => entry.name);
const unknown = names.filter((name) => !available.includes(name));

if (unknown.length > 0 || (command === 'dev' && names.length !== 1)) {
  console.error(`Choose from: ${available.join(', ')}`);
  process.exit(1);
}

const work = await mkdtemp(join(tmpdir(), 'site-pilot-'));
try {
  const tarball = await pack(work);
  if (command === 'dev') {
    const cwd = join(root, 'examples', names[0]);
    await run('npm', ['install', '--no-save', '--no-package-lock', tarball], { cwd, stdio: 'inherit' });
    await run('npm', ['run', 'dev'], { cwd, stdio: 'inherit' });
  } else {
    const { chromium } = await import('playwright');
    const executablePath = process.env.CHROMIUM_PATH || (existsSync('/opt/pw-browsers/chromium') ? '/opt/pw-browsers/chromium' : undefined);
    const browser = await chromium.launch({ executablePath });
    const queue = names.length > 0 ? names : [...available];
    let failed = 0;
    const worker = async () => {
      for (let name = queue.shift(); name; name = queue.shift()) {
        const began = Date.now();
        try {
          await testExample(name, tarball, work, browser);
          console.log(`ok ${name} (${Math.round((Date.now() - began) / 1000)}s)`);
        } catch (error) {
          failed++;
          console.log(`not ok ${name}\n${error.message}`);
        }
      }
    };
    await Promise.all([worker(), worker(), worker()]);
    await browser.close();
    if (failed > 0) process.exitCode = 1;
  }
} finally {
  await rm(work, { recursive: true, force: true });
}

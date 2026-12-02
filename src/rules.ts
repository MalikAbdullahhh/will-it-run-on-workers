// What happens to common npm packages on Cloudflare Workers (runtime as of Dec 2026, compatibility date 2026-11-01+).
//
// verdict
//   ok       runs as is
//   setup    runs, but needs a binding, a service or a config change
//   change   runs only after a code change or a swap for another package
//   no       cannot run inside a Worker; the job has to move somewhere else
//
// source
//   docs       Cloudflare's documentation says so (link in `ref`)
//   migration  I hit it moving 45 Workers off Vercel in Nov 2026
//   known      well-known package behaviour (native addon, spawns a binary, etc.)
//   registry   not in this list: judged from the package's npm manifest (see npm.ts)

export type Verdict = 'ok' | 'setup' | 'change' | 'no' | 'unknown'
export type Source = 'docs' | 'migration' | 'known' | 'registry'

export const RANK: Record<Verdict, number> = { ok: 0, unknown: 1, setup: 2, change: 3, no: 4 }

export interface Rule {
  verdict: Verdict
  why: string
  fix?: string
  source: Source
  ref?: string
}

const D = 'https://developers.cloudflare.com'
const NATIVE = (alt: string): Rule => ({ verdict: 'no', why: 'Native addon (compiled C/C++ or Rust). Workers run JavaScript and WebAssembly only, so the binary can\'t load.', fix: alt, source: 'known' })
const SPAWNS = (what: string, alt: string): Rule => ({ verdict: 'no', why: `Runs ${what} as a separate process. node:child_process is only a stub in Workers.`, fix: alt, source: 'docs', ref: `${D}/workers/runtime-apis/nodejs/` })
const BROWSER: Rule = { verdict: 'no', why: 'Starts a real headless browser. That can\'t run inside a Worker.', fix: 'Use Browser Run (formerly Browser Rendering): @cloudflare/puppeteer or @cloudflare/playwright drive a browser Cloudflare runs for you.', source: 'docs', ref: `${D}/browser-run/puppeteer/` }
const CRON: Rule = { verdict: 'change', why: 'Needs a process that stays alive to fire timers. A Worker only runs when something calls it.', fix: 'Move each schedule to a Cron Trigger ("triggers": { "crons": [...] } in wrangler.jsonc) and put the job in a scheduled() handler.', source: 'migration', ref: `${D}/workers/configuration/cron-triggers/` }
const QUEUE: Rule = { verdict: 'change', why: 'Needs Redis plus a worker process that is always running to pull jobs.', fix: 'Use Cloudflare Queues: send from the API, consume in a queue() handler. Or run the job inline if it is short.', source: 'migration', ref: `${D}/queues/` }
const PROMPT: Rule = { verdict: 'no', why: 'Reads from a terminal. A Worker has no stdin.', fix: 'Remove it from the server path (it is usually a CLI/setup helper).', source: 'migration' }

export const RULES: Record<string, Rule> = {
  // ---------- servers and frameworks ----------
  express: { verdict: 'setup', why: 'Runs unchanged on node:http, which Workers implement.', fix: 'Keep app.listen(PORT) and export httpServerHandler({ port: PORT }) from "cloudflare:node".', source: 'docs', ref: `${D}/workers/tutorials/deploy-an-express-app/` },
  koa: { verdict: 'setup', why: 'Builds on node:http, which Workers implement.', fix: 'Create the server with http.createServer(app.callback()) and export httpServerHandler(server).', source: 'docs', ref: `${D}/workers/runtime-apis/nodejs/http/` },
  fastify: { verdict: 'setup', why: 'Builds on node:http, which Workers implement.', fix: 'Call fastify.listen({ port }) and export httpServerHandler({ port }). Test plugins that touch the file system or sockets.', source: 'docs', ref: `${D}/workers/runtime-apis/nodejs/http/` },
  '@nestjs/core': { verdict: 'setup', why: 'Runs on Express or Fastify underneath, both of which work over node:http.', fix: 'Bootstrap as usual, listen on a port, export httpServerHandler({ port }). Avoid @nestjs/schedule (no timers between requests).', source: 'docs', ref: `${D}/workers/runtime-apis/nodejs/http/` },
  hono: { verdict: 'ok', why: 'Built for Workers.', source: 'docs', ref: `${D}/workers/framework-guides/web-apps/more-web-frameworks/hono/` },
  'itty-router': { verdict: 'ok', why: 'Built for Workers.', source: 'known' },
  next: { verdict: 'setup', why: 'Server rendering and API routes need an adapter. A fully static export (output: "export") is just files.', fix: 'Cloudflare now recommends vinext (npx vinext check, then npx vinext init). I moved 11 Next.js sites with the OpenNext adapter, which still works: opennextjs-cloudflare build && opennextjs-cloudflare deploy.', source: 'docs', ref: `${D}/workers/framework-guides/web-apps/nextjs/` },
  nuxt: { verdict: 'setup', why: 'Needs its Cloudflare preset.', fix: 'Build with the cloudflare_module Nitro preset.', source: 'docs', ref: `${D}/workers/framework-guides/web-apps/nuxt/` },
  '@sveltejs/kit': { verdict: 'setup', why: 'Needs the Cloudflare adapter.', fix: 'Use @sveltejs/adapter-cloudflare.', source: 'docs', ref: `${D}/workers/framework-guides/web-apps/sveltekit/` },
  '@tanstack/react-start': { verdict: 'setup', why: 'Runs on Workers. Server functions and routes work unchanged; only the build target changes.', fix: 'Run npx wrangler setup: it detects TanStack Start and switches the build to the Cloudflare Vite plugin. Keeping Nitro works too, with its cloudflare_module preset; that is how I deployed three TanStack Start apps.', source: 'docs', ref: `${D}/workers/static-assets/migration-guides/vercel-to-workers/tanstack-start/` },
  nitro: { verdict: 'setup', why: 'Nitro builds for whichever platform its preset names. The Vercel or Node preset won\'t run on Workers.', fix: 'Set the preset to cloudflare_module (nitro: { preset: "cloudflare_module" }), or replace Nitro with @cloudflare/vite-plugin.', source: 'migration', ref: `${D}/workers/static-assets/migration-guides/vercel-to-workers/` },
  astro: { verdict: 'setup', why: 'Static output works as is; server output needs the Cloudflare adapter.', fix: 'Add @astrojs/cloudflare for server routes.', source: 'docs', ref: `${D}/workers/framework-guides/web-apps/astro/` },

  // ---------- logging ----------
  morgan: { verdict: 'change', why: 'Compiles its log format with new Function(). Workers block code generation from strings once a request is running, so the first request throws.', fix: 'Swap it for a few lines of middleware that console.log method, path, status and time (the stand-in I used is in the starter files).', source: 'migration', ref: `${D}/workers/configuration/compatibility-flags/#enable-eval-during-startup` },
  pino: { verdict: 'change', why: 'The bundler picks up pino\'s browser build, and pino-http breaks on it.', fix: 'Alias pino to a small console-based logger, or log with console.* (Workers Logs collects it).', source: 'migration' },
  'pino-http': { verdict: 'change', why: 'Depends on pino, whose browser build the bundler picks up.', fix: 'Alias it together with pino to a console-based logger.', source: 'migration' },
  winston: { verdict: 'setup', why: 'The console transport works. File transports write to a temporary file system that disappears after the request.', fix: 'Keep only the Console transport.', source: 'docs', ref: `${D}/workers/runtime-apis/nodejs/fs/` },

  // ---------- databases ----------
  mongoose: { verdict: 'setup', why: 'Works over node:net TCP sockets. Plain Workers can\'t reuse a connection across requests, so it reconnects each time unless you hold it in a Durable Object.', fix: 'If you keep the connection in a Durable Object, close it when idle (I close it after 90 seconds): an open connection kept mine "active" and used up the free plan\'s daily Durable Object time, and every API returned error 1101 until midnight UTC.', source: 'migration', ref: `${D}/durable-objects/platform/pricing/` },
  mongodb: { verdict: 'setup', why: 'Works over node:net TCP sockets; same connection-lifetime caveat as mongoose.', fix: 'Create the client per request, or hold it in a Durable Object and close it when idle.', source: 'migration' },
  pg: { verdict: 'setup', why: 'Works over TCP sockets.', fix: 'Put Hyperdrive in front of Postgres so connections are pooled close to the database.', source: 'docs', ref: `${D}/hyperdrive/` },
  postgres: { verdict: 'setup', why: 'Works over TCP sockets.', fix: 'Use Hyperdrive for pooling.', source: 'docs', ref: `${D}/hyperdrive/` },
  mysql2: { verdict: 'change', why: 'Uses eval() to build row parsers, which Workers block ("Code generation from strings disallowed").', fix: 'Turn eval off in the driver config (see Cloudflare\'s mysql2 guide) and connect through Hyperdrive.', source: 'docs', ref: `${D}/hyperdrive/examples/connect-to-mysql/mysql-drivers-and-libraries/mysql2/` },
  sqlite3: NATIVE('Use D1 (SQLite as a Cloudflare binding).'),
  'better-sqlite3': NATIVE('Use D1, or SQLite storage inside a Durable Object.'),
  '@prisma/client': { verdict: 'setup', why: 'The default query engine is a native binary.', fix: 'Use a Prisma driver adapter (D1, pg via Hyperdrive, Neon, PlanetScale).', source: 'known' },
  ioredis: { verdict: 'setup', why: 'Connects over TCP (node:net works), so it needs a Redis server the Worker can reach.', fix: 'Point it at a hosted Redis (Upstash has an HTTP client made for Workers), or use KV for simple caching.', source: 'migration', ref: `${D}/workers/databases/third-party-integrations/upstash/` },
  redis: { verdict: 'setup', why: 'Connects over TCP, so it needs a Redis server the Worker can reach.', fix: 'Use @upstash/redis over HTTP, or KV for simple caching.', source: 'docs', ref: `${D}/workers/databases/third-party-integrations/upstash/` },
  '@upstash/redis': { verdict: 'ok', why: 'HTTP-based, made for Workers.', source: 'docs', ref: `${D}/workers/databases/third-party-integrations/upstash/` },

  // ---------- auth and crypto ----------
  bcrypt: NATIVE('Use bcryptjs (pure JS) or PBKDF2 from Web Crypto.'),
  argon2: { ...NATIVE('Use PBKDF2 from Web Crypto, or bcryptjs.'), source: 'migration', why: 'Native addon. In my migration the import failed on Workers and the app only kept working because its code fell back to another hash.' },
  bcryptjs: { verdict: 'ok', why: 'Pure JavaScript.', fix: 'It is CPU-heavy. The free plan allows 10 ms of CPU per request, so keep the cost factor modest or move to PBKDF2.', source: 'docs', ref: `${D}/workers/platform/limits/#cpu-time` },
  jsonwebtoken: { verdict: 'ok', why: 'Runs on node:crypto, which Workers implement.', source: 'migration' },

  // ---------- files, media, documents ----------
  multer: { verdict: 'setup', why: 'Disk storage writes to a temporary file system that is wiped after each request, so uploads vanish.', fix: 'Use memoryStorage() and write the file to R2.', source: 'migration', ref: `${D}/workers/runtime-apis/nodejs/fs/` },
  sharp: NATIVE('Use Cloudflare Images (resize with the Images binding or cf.image).'),
  canvas: NATIVE('Render on the client, or use a WebAssembly image library.'),
  '@napi-rs/canvas': NATIVE('Render on the client, or use a WebAssembly image library.'),
  'pdf-parse': { verdict: 'change', why: 'Its entry file runs a debug mode that reads a test PDF from disk when it is loaded through a bundler, so the Worker fails to start. In my migration I stubbed it out and PDF upload text extraction was simply off.', fix: 'Import pdf-parse/lib/pdf-parse.js directly, or use unpdf (made for edge runtimes).', source: 'migration' },
  '@aws-sdk/client-s3': { verdict: 'setup', why: 'The v3 SDK works over fetch. You need somewhere to point it.', fix: 'Point it at R2\'s S3-compatible endpoint, or use an R2 binding and skip the SDK.', source: 'docs', ref: `${D}/r2/examples/aws/aws-sdk-js-v3/` },
  'aws-sdk': { verdict: 'change', why: 'The v2 SDK is past end of support and bundles every AWS service at once. Cloudflare\'s R2 examples use v3.', fix: 'Move to the modular v3 packages (@aws-sdk/client-*), or use an R2 binding.', source: 'known', ref: `${D}/r2/examples/aws/aws-sdk-js-v3/` },
  googleapis: { verdict: 'change', why: 'Pulls in every Google API at once (about 30 MB in my case). Startup must finish within 1 second.', fix: 'Install only the API you use, e.g. @googleapis/calendar plus google-auth-library.', source: 'migration', ref: `${D}/workers/platform/limits/#worker-startup-time` },
  cloudinary: { verdict: 'ok', why: 'Talks to Cloudinary over HTTP.', source: 'migration' },

  // ---------- browsers, processes, terminals ----------
  puppeteer: BROWSER,
  'puppeteer-core': BROWSER,
  playwright: BROWSER,
  'playwright-core': BROWSER,
  '@sparticuz/chromium': BROWSER,
  execa: SPAWNS('another program', 'Do the work in JavaScript/WebAssembly, or call a service (a container) over HTTP.'),
  shelljs: SPAWNS('shell commands', 'Do the work in JavaScript, or move it to a build step.'),
  'fluent-ffmpeg': SPAWNS('ffmpeg', 'Use Cloudflare Stream or Media Transformations, or a container.'),
  'ffmpeg-static': SPAWNS('ffmpeg', 'Use Cloudflare Stream or Media Transformations, or a container.'),
  'readline-sync': PROMPT,
  inquirer: PROMPT,
  prompts: PROMPT,
  clamscan: { verdict: 'setup', why: 'Can\'t run the clamscan binary, but can talk to a ClamAV daemon over TCP.', fix: 'Host clamd somewhere the Worker can reach and use its host/port mode.', source: 'migration' },

  // ---------- background work and realtime ----------
  'node-cron': CRON,
  cron: CRON,
  'node-schedule': CRON,
  agenda: { ...CRON, why: 'Needs MongoDB plus a process that stays alive to poll for jobs.' },
  bull: QUEUE,
  bullmq: QUEUE,
  'bee-queue': QUEUE,
  'socket.io': { verdict: 'change', why: 'Needs a long-lived server holding every socket. A Worker instance can\'t hold connections for other instances.', fix: 'Use WebSockets in a Durable Object (one object per room/channel), e.g. with partyserver.', source: 'migration', ref: `${D}/durable-objects/best-practices/websockets/` },
  '@socket.io/redis-adapter': { verdict: 'change', why: 'Only useful with a socket.io server, which doesn\'t fit Workers.', fix: 'Durable Objects replace both socket.io and the Redis adapter.', source: 'migration' },
  ws: { verdict: 'change', why: 'Its WebSocket server needs a long-lived Node server. (Outbound clients can use the built-in WebSocket instead.)', fix: 'Accept WebSockets with WebSocketPair, ideally inside a Durable Object.', source: 'docs', ref: `${D}/workers/runtime-apis/websockets/` },

  // ---------- middleware and utilities that are fine, with notes ----------
  'express-rate-limit': { verdict: 'setup', why: 'Counts requests in memory, and each Worker instance has its own memory, so the limit isn\'t global.', fix: 'Use the Workers rate-limiting binding, or a store in a Durable Object.', source: 'docs', ref: `${D}/workers/runtime-apis/bindings/rate-limit/` },
  'rate-limiter-flexible': { verdict: 'setup', why: 'The memory store is per instance, so limits aren\'t global.', fix: 'Use the rate-limiting binding or a Durable Object store.', source: 'docs', ref: `${D}/workers/runtime-apis/bindings/rate-limit/` },
  nodemailer: { verdict: 'setup', why: 'SMTP over node:net/node:tls sockets. Needs credentials stored as Worker secrets.', fix: 'Store SMTP settings with wrangler secret put, or send through an email API over HTTP.', source: 'migration' },
  dotenv: { verdict: 'ok', why: 'Harmless, but there is no .env file in production.', fix: 'Set variables in wrangler.jsonc "vars" and secrets with wrangler secret put; process.env is populated from them.', source: 'docs', ref: `${D}/workers/runtime-apis/nodejs/process/` },
  '@sentry/node': { verdict: 'change', why: 'The Node SDK expects a long-running process.', fix: 'Use @sentry/cloudflare.', source: 'known' },
}

// Pure JS packages that ran unchanged in my migrated apps.
for (const p of ['cors', 'helmet', 'cookie-parser', 'compression', 'zod', 'express-validator', 'uuid', 'slugify', 'ms', 'passport', 'passport-google-oauth20', 'passport-github2', 'mammoth', 'xlsx', 'word-extractor', 'resend', 'jose', 'axios', 'date-fns', 'lodash', '@googleapis/calendar'])
  RULES[p] ??= { verdict: 'ok', why: 'Pure JavaScript; ran unchanged in my migration.', source: 'migration' }
// Other common pure-JS packages (validation, HTTP clients, API SDKs over fetch). Kept here so they skip the registry lookup.
for (const p of ['node-fetch', 'stripe', 'openai', '@anthropic-ai/sdk', 'dayjs', 'nanoid', 'validator', 'joi', 'yup', 'body-parser', 'express-async-handler', 'http-errors', 'google-auth-library'])
  RULES[p] ??= { verdict: 'ok', why: 'Pure JavaScript; nothing Workers-specific.', source: 'known' }

/** Front-end packages: they run in the visitor's browser. Skipped from the registry check. */
const BROWSER_PKGS = ['react', 'react-dom', 'framer-motion', 'motion', 'three', '@react-three/fiber', '@react-three/drei', 'gsap', '@gsap/react', 'lucide-react', 'react-icons', 'clsx', 'classnames', 'tailwind-merge', 'class-variance-authority', 'swiper', 'styled-components', 'next-themes', '@tanstack/react-query', 'zustand', 'recharts', 'chart.js', 'react-chartjs-2', 'lenis', '@studio-freight/lenis', 'embla-carousel-react', 'react-hot-toast', 'react-toastify', 'sonner', 'react-hook-form', '@hookform/resolvers', 'react-router-dom', 'react-router', 'vue', 'vue-router', 'pinia', 'svelte', 'preact', 'solid-js', 'redux', '@reduxjs/toolkit', 'react-redux', 'aos', 'animejs', 'typed.js', 'react-type-animation', 'react-intersection-observer', 'react-countup', 'react-slick', 'slick-carousel', 'bootstrap', 'react-bootstrap', 'jquery', 'tailwindcss', 'postcss', 'autoprefixer', 'web-vitals', 'react-scroll', 'react-tsparticles', 'tsparticles', '@tsparticles/react', 'react-player', 'react-markdown', 'react-helmet-async', 'react-datepicker', 'react-select', 'react-modal', 'react-spring', '@react-spring/web', 'lottie-react', 'react-lottie', 'ogl', 'cobe', 'react-parallax-tilt', 'react-confetti', 'canvas-confetti', 'react-github-calendar', 'emailjs-com', '@emailjs/browser', 'firebase']
export const BROWSER_PREFIXES = ['@radix-ui/', '@types/', '@tailwindcss/', '@fontsource/', '@fortawesome/', '@heroicons/', '@headlessui/', '@emotion/', '@mui/', '@chakra-ui/', '@vercel/analytics', '@vercel/speed-insights', 'eslint', '@testing-library/', '@vitejs/', '@next/font', '@splinetool/']
for (const p of BROWSER_PKGS) RULES[p] ??= { verdict: 'ok', why: 'Front-end package: it runs in the browser.', source: 'known' }
export function browserPrefixed(name: string): boolean { return BROWSER_PREFIXES.some((p) => name.startsWith(p)) }

/** Packages that only exist to develop or build; harmless in dependencies but never run in the Worker. */
export const DEV_ONLY = new Set(['wrangler', '@cloudflare/workers-types', '@opennextjs/cloudflare', 'vite', 'webpack', 'parcel', 'react-scripts', 'nodemon', 'ts-node', 'tsx', 'typescript', 'concurrently', 'cross-env', 'eslint', 'prettier', 'jest', 'vitest', 'mocha', 'supertest', '@types/node'])

/** Dependencies that mark a native addon when a package lists them. */
export const NATIVE_MARKERS = ['node-gyp-build', 'prebuild-install', 'bindings', 'node-addon-api', 'nan', '@mapbox/node-pre-gyp', 'node-pre-gyp', 'napi-build-utils', '@napi-rs/cli']

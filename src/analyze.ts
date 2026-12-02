// package.json in, a plan out: what kind of project it is, what each dependency does on Workers,
// how to deploy it, and a wrangler.jsonc to start from.

import { lookupMany } from './npm'
import { browserPrefixed, DEV_ONLY, RANK, RULES, type Rule, type Verdict } from './rules'

export type Kind = 'static' | 'next' | 'framework' | 'server' | 'worker' | 'node'

export interface Dep extends Rule {
  name: string
  range: string
  version?: string
}

export interface Report {
  path: string
  name: string
  kind: Kind
  kindLabel: string
  verdict: Verdict
  summary: string
  counts: Record<Verdict, number>
  deps: Dep[]
  steps: string[]
  wrangler: string
  files: { path: string; code: string }[]
  skipped: number
}

export interface PackageJson {
  name?: string
  main?: string
  scripts?: Record<string, string>
  dependencies?: Record<string, string>
  devDependencies?: Record<string, string>
}

const SERVER = ['express', 'koa', 'fastify', '@nestjs/core', '@hapi/hapi', 'restify', 'polka']
const FRAMEWORK = ['nuxt', '@sveltejs/kit', 'astro', '@remix-run/node', '@remix-run/react', '@tanstack/react-start', '@solidjs/start']
const FRONTEND = ['vite', 'react-scripts', 'parcel', '@vue/cli-service', '@angular/core', 'react', 'vue', 'svelte', 'preact', 'solid-js', 'gatsby']
const WORKER_NATIVE = ['hono', 'itty-router']

const has = (all: Record<string, string>, list: string[]) => list.find((p) => p in all)

export function detectKind(pkg: PackageJson): { kind: Kind; label: string; via?: string } {
  const deps = pkg.dependencies ?? {}
  const all = { ...deps, ...(pkg.devDependencies ?? {}) }
  if ('next' in deps) return { kind: 'next', label: 'Next.js app', via: 'next' }
  const fw = has(all, FRAMEWORK)
  if (fw) return { kind: 'framework', label: `${fw} app`, via: fw }
  const srv = has(deps, SERVER)
  if (srv) return { kind: 'server', label: `${srv} server`, via: srv }
  const wk = has(deps, WORKER_NATIVE) ?? has(all, ['wrangler', '@cloudflare/vite-plugin'])
  if (wk) return { kind: 'worker', label: wk === 'wrangler' || wk === '@cloudflare/vite-plugin' ? 'Already set up for Workers (uses Wrangler)' : `${wk} app (built for Workers)`, via: wk }
  const fe = has(all, FRONTEND)
  if (fe) return { kind: 'static', label: 'Front-end app (builds to static files)', via: fe }
  return { kind: 'node', label: 'Node.js package with no web server', via: undefined }
}

// Next.js lists sharp for its own image optimisation; on Workers the adapter handles images instead.
const KIND_OVERRIDES: Partial<Record<Kind, Record<string, Rule>>> = {
  next: {
    sharp: { verdict: 'setup', why: 'Next.js uses sharp to optimise images on a Node server. It can\'t load in a Worker, but Next only needs it for next/image.', fix: 'Set images.unoptimized or a custom loader (Cloudflare Images), then drop sharp.', source: 'known' },
  },
}

export async function analyze(pkg: PackageJson, path = 'package.json', budget = { lookups: 36 }): Promise<Report> {
  const { kind, label, via } = detectKind(pkg)
  const deps = pkg.dependencies ?? {}
  const names = Object.keys(deps).filter((n) => !DEV_ONLY.has(n) && !n.startsWith('@types/'))
  const out: Dep[] = []
  const unknown: string[] = []

  for (const name of names) {
    const range = String(deps[name])
    if (kind === 'static') {
      const r = RULES[name]
      // A front-end bundle never runs these, but a server package in a front-end project is worth a look.
      if (r && (r.verdict === 'no' || r.verdict === 'change') && !browserPrefixed(name)) out.push({ name, range, ...r, why: `In a front-end project, so it probably never runs. If it does: ${r.why}` , verdict: 'setup' })
      else out.push({ name, range, verdict: 'ok', why: 'Bundled into the browser code; the Worker only serves the built files.', source: 'known' })
      continue
    }
    const rule = KIND_OVERRIDES[kind]?.[name] ?? RULES[name]
    if (rule) out.push({ name, range, ...rule })
    else if (browserPrefixed(name)) out.push({ name, range, verdict: 'ok', why: 'Front-end package: it runs in the browser.', source: 'known' })
    else unknown.push(name)
  }

  const lookups = Math.max(0, budget.lookups)
  const found = await lookupMany(unknown, lookups)
  budget.lookups -= Math.min(unknown.length, lookups)
  let skipped = 0
  for (const name of unknown) {
    const range = String(deps[name])
    const r = found.get(name)
    if (r) out.push({ name, range, ...r })
    else {
      if (!found.has(name)) skipped++
      out.push({ name, range, verdict: 'unknown', why: found.has(name) ? 'Not found on the public npm registry (private package, typo, or a git/file dependency).' : 'Not checked: this request hit its limit of registry lookups.', source: 'registry' })
    }
  }

  out.sort((a, b) => RANK[b.verdict] - RANK[a.verdict] || a.name.localeCompare(b.name))
  const counts: Record<Verdict, number> = { ok: 0, unknown: 0, setup: 0, change: 0, no: 0 }
  for (const d of out) counts[d.verdict]++

  const kindVerdict: Verdict = kind === 'static' || kind === 'worker' || kind === 'node' ? 'ok' : 'setup'
  const verdict = out.reduce<Verdict>((v, d) => (d.verdict !== 'unknown' && RANK[d.verdict] > RANK[v] ? d.verdict : v), kindVerdict)
  const recipe = buildRecipe(pkg, kind, via, out)

  return { path, name: pkg.name || '(no name)', kind, kindLabel: label, verdict, summary: summarize(verdict, counts, kind), counts, deps: out, ...recipe, skipped }
}

function summarize(v: Verdict, c: Record<Verdict, number>, kind: Kind): string {
  const blockers = c.no + c.change
  if (kind === 'node' && RANK[v] <= RANK.setup) return 'No web server in this package.json. If it is a library, check the app that uses it; if it is a CLI or a script, it doesn\'t belong in a Worker.'
  if (v === 'no') return `${c.no} ${c.no === 1 ? 'package can\'t' : 'packages can\'t'} run inside a Worker${c.change ? `, and ${c.change} need${c.change === 1 ? 's' : ''} a code change` : ''}. The rest can move.`
  if (v === 'change') return `Runs on Workers after ${blockers === 1 ? 'one code change' : `${blockers} code changes`}.`
  if (v === 'setup') return kind === 'server' ? 'Runs on Workers. Your server code stays; it needs an entry file and some config.' : 'Runs on Workers with some setup.'
  return kind === 'static' ? 'Static files: deploys as is.' : 'Runs on Workers as is.'
}

// ---------------------------------------------------------------- recipe and config

const SHIMS: Record<string, { path: string; code: string }> = {
  morgan: {
    path: 'shims/morgan.js',
    code: `// Stand-in for morgan: the real one builds its format with new Function(), which Workers block.
export default function morgan() {
  return (req, res, next) => {
    const t = Date.now()
    res.on('finish', () => console.log(\`\${req.method} \${req.originalUrl || req.url} \${res.statusCode} \${Date.now() - t}ms\`))
    next()
  }
}`,
  },
  pino: {
    path: 'shims/pino.js',
    code: `// Stand-in for pino + pino-http that logs JSON lines with console.*
const LEVELS = { trace: 10, debug: 20, info: 30, warn: 40, error: 50, fatal: 60 }
function make(opts = {}, base = {}) {
  const min = LEVELS[opts.level || 'info'] ?? 30, log = { level: opts.level || 'info' }
  for (const [name, n] of Object.entries(LEVELS))
    log[name] = (obj, msg) => n >= min && (n >= 50 ? console.error : console.log)(JSON.stringify(typeof obj === 'string' ? { level: name, ...base, msg: obj } : { level: name, ...base, ...obj, msg }))
  log.child = (b) => make(opts, { ...base, ...b })
  return log
}
export default function pino(opts) { return make(opts, opts?.base) }
export function pinoHttp(opts = {}) {
  const logger = opts.logger || make()
  return (req, res, next) => { req.log = logger; const t = Date.now(); res.on('finish', () => logger.info(\`\${req.method} \${req.url} \${res.statusCode} \${Date.now() - t}ms\`)); next() }
}`,
  },
  cron: {
    path: 'shims/cron.js',
    code: `// Lets the app boot; schedules registered here never fire. Run them from scheduled() instead.
const task = () => ({ start() {}, stop() {}, destroy() {} })
export const schedule = () => task()
export default { schedule }`,
  },
}
const ALIAS: Record<string, keyof typeof SHIMS> = { morgan: 'morgan', pino: 'pino', 'pino-http': 'pino', 'node-cron': 'cron' }

function buildRecipe(pkg: PackageJson, kind: Kind, via: string | undefined, deps: Dep[]): { steps: string[]; wrangler: string; files: { path: string; code: string }[] } {
  const name = (pkg.name || 'my-app').replace(/^@[^/]+\//, '').replace(/[^a-z0-9-]/gi, '-').toLowerCase().slice(0, 50) || 'my-app'
  const all = { ...(pkg.dependencies ?? {}), ...(pkg.devDependencies ?? {}) }
  const date = '2026-12-01'
  const has = (n: string) => deps.some((d) => d.name === n)

  if (kind === 'static') {
    const out = 'react-scripts' in all ? 'build' : '@angular/core' in all ? `dist/${name}/browser` : 'dist'
    const spa = ['react-router-dom', 'react-router', 'vue-router', '@angular/router'].some((r) => r in all)
    return {
      steps: [`Build: ${pkg.scripts?.build ? 'npm run build' : 'your build command'} (output goes to ./${out}).`, 'Add the wrangler.jsonc below. No Worker code needed: static files are served for free and don\'t count against request limits.', 'Deploy: npx wrangler deploy'],
      wrangler: `{\n  "name": "${name}",\n  "compatibility_date": "${date}",\n  "assets": {\n    "directory": "./${out}"${spa ? ',\n    "not_found_handling": "single-page-application"' : ''}\n  }\n}`,
      files: [],
    }
  }
  if (kind === 'next') {
    return {
      steps: ['Check it: npx vinext check (vinext is Cloudflare\'s recommended path for Next.js).', 'Set it up: npx vinext init, then npx @vinext/cloudflare deploy.', 'Already on OpenNext, or vinext reports a gap? opennextjs-cloudflare build && opennextjs-cloudflare deploy still works. It\'s what I used for 11 Next.js sites.', 'If next.config has output: "export", it\'s just static files: build and serve ./out as assets.'],
      wrangler: `// vinext writes its own config (cloudflare.config.ts). For OpenNext:\n{\n  "name": "${name}",\n  "main": ".open-next/worker.js",\n  "compatibility_date": "${date}",\n  "compatibility_flags": ["nodejs_compat"],\n  "assets": { "directory": ".open-next/assets", "binding": "ASSETS" }\n}`,
      files: [],
    }
  }
  if (kind === 'framework') {
    return {
      steps: [`Run npx wrangler setup in the project. Wrangler detects ${via} and writes the adapter config and wrangler.jsonc for you (review the diff).`, `See the rule for ${via} below for what changes.`, 'Then: npx wrangler deploy'],
      wrangler: `{\n  "name": "${name}",\n  "compatibility_date": "${date}"\n  // the adapter generates main and assets for you\n}`,
      files: [],
    }
  }
  if (kind === 'worker') {
    return { steps: ['Already built for Workers: npx wrangler deploy.'], wrangler: `{\n  "name": "${name}",\n  "main": "src/index.ts",\n  "compatibility_date": "${date}"\n}`, files: [] }
  }
  if (kind === 'node') {
    return {
      steps: ['No web server framework found. If this is a CLI, a build tool or a background script, it doesn\'t belong in a Worker.', 'If it serves HTTP with node:http directly, export httpServerHandler(server) from "cloudflare:node".'],
      wrangler: `{\n  "name": "${name}",\n  "main": "${pkg.main || 'index.js'}",\n  "compatibility_date": "${date}"\n}`,
      files: [],
    }
  }

  // server: Express, Koa, Fastify, Nest...
  const shims = [...new Set(deps.filter((d) => ALIAS[d.name]).map((d) => ALIAS[d.name]))]
  const aliasLines = deps.filter((d) => ALIAS[d.name]).map((d) => `    "${d.name}": "./${SHIMS[ALIAS[d.name]].path}"`)
  const crons = deps.some((d) => ['node-cron', 'cron', 'node-schedule', 'agenda'].includes(d.name))
  const mongo = has('mongoose') || has('mongodb')
  const entry = `// worker.js: runs your existing ${via} app on Workers
import { httpServerHandler } from 'cloudflare:node'
import app from './${pkg.main?.replace(/^\.\//, '') || 'src/app.js'}'   // the file that creates your app

app.listen(3000)
export default httpServerHandler({ port: 3000 })${crons ? `

// node-cron schedules don't fire in a Worker. Put each job here and list its schedule under "triggers".
export async function scheduled(event, env, ctx) {
  // if (event.cron === '0 3 * * *') ctx.waitUntil(nightlyJob())
}` : ''}`
  const steps = [
    'Your routes and middleware stay as they are. Add the entry file below. Workers implement node:http, so the app listens on a port and the handler routes requests to it.',
    ...(aliasLines.length ? [`Swap ${aliasLines.length === 1 ? 'one package' : `${aliasLines.length} packages`} for small stand-ins with "alias" (no edits to your code). These are the stand-ins from my own migration.`] : []),
    ...(crons ? ['Move each scheduled job into scheduled() and list its schedule under "triggers". Until then, those jobs simply don\'t run.'] : []),
    ...(mongo ? ['MongoDB: a plain Worker opens a new connection for each request. To keep one open, I ran the app inside a Durable Object, and then had to close the connection after 90 s idle or it burned the free plan\'s daily Durable Object time.'] : []),
    'Secrets: npx wrangler secret put NAME for each value from your .env (process.env reads them).',
    'Fix the packages marked "won\'t run" and "needs a change" below, then: npx wrangler deploy',
  ]
  const wrangler = `{
  "name": "${name}",
  "main": "worker.js",
  "compatibility_date": "${date}",
  "compatibility_flags": ["nodejs_compat"]${aliasLines.length ? `,
  "alias": {
${aliasLines.join(',\n')}
  }` : ''}${crons ? `,
  "triggers": { "crons": ["0 3 * * *"] }` : ''},
  "observability": { "enabled": true }
}`
  return { steps, wrangler, files: [{ path: 'worker.js', code: entry }, ...shims.map((s) => SHIMS[s])] }
}

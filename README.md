# Will it run on Workers?

**Live:** https://onworkers.abdullahmalik.work

Paste a `package.json` (or a public GitHub link) and every dependency gets a verdict for Cloudflare Workers:

| verdict | meaning |
|---|---|
| runs as is | nothing to do |
| needs setup | runs after a binding, a secret, an adapter or a config change |
| needs a change | a small code change or a package swap |
| won't run | can't run inside a Worker; that job has to move somewhere else |

Each verdict says **why**, **what to do**, and **where the knowledge comes from**: Cloudflare's docs (linked), something I hit in my own migration, well-known package behaviour, or the package's npm manifest. You also get deploy steps for that kind of project, an entry file for Express/Koa/Fastify apps, the stand-ins I used for morgan, pino and node-cron, and a `wrangler.jsonc` to start from.

## Why I built it

In November 2026 I moved 45 projects from Vercel to Cloudflare Workers: 37 front ends (Next.js, TanStack Start, Vite/React, plain HTML) and 8 Express APIs. The Express apps run unchanged on Workers' `node:http`, but 15 of their packages had to be swapped for stand-ins: a logger that compiles code with `new Function()`, a native password hasher, a 30 MB Google SDK, cron jobs that would never fire, and so on. All of those were visible in `package.json` before I started. This tool reads them for you.

## How well it works

I ran every `package.json` from that migration through the live checker, as each file was before the move (the `wrangler` and `@opennextjs/cloudflare` packages the migration added are stripped). The answer key comes from each API's Wrangler `alias` block, i.e. what I actually had to replace.

| | result |
|---|---|
| packages I had to swap out (8 APIs) | **15 / 15 flagged.** 14 as "needs a change" or "won't run"; ioredis as "needs setup" (it needs a Redis server I didn't have) |
| false alarms: ran with no swap, but marked "needs a change" or "won't run" (36 package.json files, 634 dependencies) | **1**: `shadcn`, a command-line tool listed in `dependencies` that depends on `execa` |
| imported but never started by the deployed code (Sentry with no DSN, socket.io on a code path Vercel's handler never runs, clamscan) | 4, not scored |

Full table: [`results/eval.json`](results/eval.json). Inputs: [`results/inputs.json`](results/inputs.json) (package names and version ranges only). Projects are numbered ("API 3", "Front end 12") instead of named; which number is which stays in a gitignored file on my machine.

**Caveats, plainly:**
- I wrote many of the rules while doing this same migration, so the 8 APIs are not an independent test. The front ends are a better one: 74 of their packages had no rule and were judged from their npm manifests alone. That's where the one false alarm came from, and I left it in the score instead of adding a rule for it.
- The manifest check sees native code, platform binaries, install scripts, OS/CPU locks, blocked dependencies and size. It can't see code that calls `child_process` or `eval()` at runtime without declaring anything. A test deploy is still the final word.
- 9 of the 45 projects are plain HTML with no `package.json`, so they aren't in the table.

## How it works

```
package.json ──► what kind of project?        static front end / Next.js / framework / Express-style server / already on Workers
                       │
                       ├─ static: packages are bundled into browser code, so they never run in the Worker
                       ▼
                 each dependency
                       ├─ written rule (63 packages)  ─► verdict + why + fix + source
                       ├─ known-safe list (119)        ─► runs as is
                       └─ anything else                ─► npm registry manifest:
                                                           binding.gyp, native-addon helpers, per-platform binaries,
                                                           os/cpu fields, build/download install scripts,
                                                           depends on a blocked package, > 25 MB unpacked
                       ▼
                 deploy steps + starter files + wrangler.jsonc
```

- `src/rules.ts`: the rules. Each one cites its source.
- `src/npm.ts`: the registry check, run in parallel (8 at a time) and cached for a day at the edge.
- `src/analyze.ts`: project detection, verdicts and the deploy plan.
- `src/index.ts`: the API. GitHub links are read only from `raw.githubusercontent.com` (root, `backend/`, `server/`, `api/`, `frontend/`, `client/`, `web/`, `apps/web`, `apps/api`). A free-plan Worker gets 50 outbound requests per call, so GitHub reads plus registry lookups are capped at 48.

No database and no logging of what you paste. A per-IP rate limit (10 checks a minute) uses the Workers rate-limiting binding.

## Run it

```bash
npm install
npm run dev          # wrangler dev
npm run typecheck
npm run deploy

node scripts/collect.mjs                        # rebuild results/inputs.json from scripts/projects.local.json (gitignored)
npm run eval                                    # run the eval against the live site
```

## Stack

Cloudflare Workers (TypeScript, static assets, rate-limiting binding), the public npm registry, a plain HTML/CSS/JS front end with GSAP + ScrollTrigger, Lenis and cobe (the globe), all optional: the page works if the CDN doesn't load. The sample projects on the page are made up.

Built by [Abdullah Malik](https://abdullahmalik.work) · [LinkedIn](https://www.linkedin.com/in/abdullahmalik7)

# Decisions

Why it's built the way it is, and what I got wrong along the way.

## No model in the loop

Every verdict has to be traceable: "argon2 won't run" is only useful if it says why and where that's written down. So the checker uses written rules plus facts read from npm manifests, and each result names its source (Cloudflare's docs with a link, my migration, well-known package behaviour, or the manifest). A language model would be quicker to build, but it can't show its source, and a confident wrong answer about a deploy wastes an afternoon.

## Project kind comes first

The same package means different things in different projects. `framer-motion` in a Vite site is bundled into browser JavaScript and never runs in the Worker; `sharp` in a Next.js app is only there for `next/image`. So the checker decides what the project is before it judges a single package:

- **static front end**: everything runs in the browser, so it's static files and deploys as is
- **Next.js**: needs an adapter (vinext is Cloudflare's recommended path; I used OpenNext for 11 sites)
- **framework with a Cloudflare adapter** (TanStack Start, Nuxt, SvelteKit, Astro...): `wrangler setup` detects most of them
- **Express / Koa / Fastify / Nest**: runs unchanged on `node:http` via `httpServerHandler` from `cloudflare:node`
- **already on Workers** (Hono, itty-router, or Wrangler in the project)

## Four verdicts, not two

"Works / doesn't work" would hide the useful part. Express *works*, but needs an entry file. ioredis *works*, but needs a Redis server. morgan needs a few lines swapped in. Puppeteer needs a different product entirely. Those are different amounts of work, so they get different verdicts:

`runs as is` · `needs setup` · `needs a change` · `won't run`

## The npm-manifest check

For packages without a rule, the registry's `latest` manifest says a lot:

| signal | why it matters |
|---|---|
| `gypfile: true` | C/C++ compiled on install, which Workers can't load |
| depends on `node-gyp-build`, `prebuild-install`, `bindings`, `node-addon-api`... | those exist to load native addons |
| 2+ optional deps like `foo-linux-x64-gnu` | the napi-rs pattern: a compiled binary per platform |
| `os` / `cpu` fields | a platform binary |
| install script mentioning node-gyp / prebuild / download | builds or fetches a binary |
| depends on a package the rules say can't run | e.g. a wrapper around puppeteer |
| unpacked size > 25 MB | worth checking against the 64 MB script limit and 1 s startup |

What it can't see: code that shells out or calls `eval()` at runtime without declaring anything. The result says so.

## Staying inside the free plan

A free-plan Worker can make 50 outbound requests per invocation. A GitHub check reads up to 9 `package.json` files, which leaves 39; I cap the total at 48, run lookups 8 at a time, and cache registry answers at the edge for a day. If a big monorepo runs out, the result says how many packages weren't looked up instead of guessing.

GitHub links are read only from `raw.githubusercontent.com` with a strict URL pattern. That avoids the unauthenticated GitHub API limit (60 requests an hour per IP) and means the Worker never fetches from a host the user picks.

## How the eval avoids flattering itself

- The answer key is the Wrangler `alias` block of each API: what I actually replaced, not what I remember.
- Packages swapped only because I had no credentials (S3) aren't scored. Neither are packages the deployed code never started (Sentry without a DSN, socket.io on a code path the Vercel handler doesn't run, clamscan). There's no evidence either way.
- The migration added `wrangler` and `@opennextjs/cloudflare` to many projects; the eval strips them so the checker sees each project as it was before.
- Project names are not published. The eval files use numbers; the folder list and the answer key live in `scripts/projects.local.json`, which is gitignored. The samples on the site are invented projects.
- The one false alarm (`shadcn`, a CLI in `dependencies` that depends on `execa`) stays in the score. Adding a rule for it after seeing the result would be tuning on the test. Instead, any flagged package with a `bin` now gets a note that it may be a dev-time CLI that belongs in `devDependencies`.

## Things I got wrong while building it

- **pdf-parse.** My own migration stub said pdf.js "exceeds Workers' size limit". The limit was already 64 MB by then, so that wasn't it. The rule now points at the well-known cause: its entry file reads a test PDF from disk when bundled.
- **Browser Rendering** has been renamed **Browser Run**; the rule and link were out of date.
- **Next.js.** I first wrote OpenNext as *the* way. Cloudflare's docs now recommend vinext for Next.js, with OpenNext for existing apps. The recipe shows both and says which one I used.
- **Nitro.** I first called it "Node/Vercel only". Two of my own TanStack Start apps were deployed with Nitro's `cloudflare_module` preset, so that was wrong.
- **aws-sdk v2.** I'd written a startup-time reason I hadn't checked. Replaced with what's actually known: it's past end of support, and Cloudflare's R2 examples use v3.
- **Library repos.** `expressjs/express` (the library, not an app) came back "runs with some setup". It now says there's no web server here and to check the app that uses it.

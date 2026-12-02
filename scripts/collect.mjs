// Builds results/inputs.json for the eval from the projects I moved to Cloudflare Workers in Nov 2026.
//
// Which folders to read, and what actually happened to each API (the answer key), live in
// scripts/projects.local.json. That file is gitignored: project names never leave my machine.
// The output keeps only anonymous ids ("API 3", "Front end 12") and dependency names + ranges.
//
//   node scripts/collect.mjs
//
// projects.local.json shape:
//   { "root": "/path/to/projects",
//     "apis": [{ "dir": "x/backend", "needed": ["morgan"], "config": [], "untested": [] }],
//     "fullstack": ["x"], "next": ["y"], "static": ["z"] }
//
//   needed   had to be swapped/stubbed (or failed and the app fell back) -> the checker should flag it
//   config   swapped only because I had no credentials/server for it -> not a runtime problem, not scored
//   untested imported, but the deployed code path never started it -> no evidence either way, not scored

import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'

const cfg = JSON.parse(readFileSync(new URL('./projects.local.json', import.meta.url), 'utf8'))

// The migration itself added wrangler / @opennextjs/cloudflare / @cloudflare/* to many projects.
// Strip them so the checker sees each project as it was before the move.
const ADDED = (n) => n === 'wrangler' || n === '@opennextjs/cloudflare' || n.startsWith('@cloudflare/')
const clean = (o = {}) => Object.fromEntries(Object.entries(o).filter(([n]) => !ADDED(n)))
const read = (p) => {
  const j = JSON.parse(readFileSync(p, 'utf8'))
  return { dependencies: clean(j.dependencies), devDependencies: clean(j.devDependencies) }
}

const items = []
cfg.apis.forEach((a, i) => {
  items.push({ id: `API ${i + 1}`, group: 'api', pkg: read(join(cfg.root, a.dir, 'package.json')), key: { needed: a.needed ?? [], config: a.config ?? [], untested: a.untested ?? [] } })
})

const fronts = []
for (const p of cfg.fullstack) {
  const f = [join(cfg.root, p, 'frontend', 'package.json'), join(cfg.root, p, 'package.json')].find(existsSync)
  if (f) fronts.push(f)
}
for (const p of [...cfg.next, ...cfg.static]) {
  const f = join(cfg.root, p, 'package.json')
  if (existsSync(f) && !fronts.includes(f)) fronts.push(f)
}
const noPkg = cfg.static.filter((p) => !existsSync(join(cfg.root, p, 'package.json'))).length
fronts.forEach((f, i) => items.push({ id: `Front end ${i + 1}`, group: 'frontend', pkg: read(f) }))

writeFileSync(new URL('../results/inputs.json', import.meta.url), JSON.stringify({ staticWithoutPackageJson: noPkg, items }, null, 1))
console.log(`${items.length} package.json files (${cfg.apis.length} APIs, ${fronts.length} front ends), ${noPkg} plain-HTML sites without one`)

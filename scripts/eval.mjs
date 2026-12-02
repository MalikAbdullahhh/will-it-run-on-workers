// Runs every package.json from my Nov 2026 migration through the checker and compares it with what
// actually happened (results/inputs.json, written by collect.mjs).
//
//   node scripts/eval.mjs [base url]        default: https://onworkers.abdullahmalik.work
//
// caught       a package I had to swap out that the checker marked anything other than "runs as is"
// strict       ...marked "needs a change" or "won't run" specifically
// false alarm  a package that ran with no swap, marked "needs a change" or "won't run"
// untested     imported, but the deployed code path never started it: not scored either way
// config       swapped only for lack of credentials (S3): not scored

import { readFileSync, writeFileSync } from 'node:fs'

const BASE = process.argv[2] || 'https://onworkers.abdullahmalik.work'
const { items, staticWithoutPackageJson } = JSON.parse(readFileSync(new URL('../results/inputs.json', import.meta.url), 'utf8'))
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

async function check(pkg) {
  for (let attempt = 0; ; attempt++) {
    const r = await fetch(`${BASE}/api/check`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ packageJson: JSON.stringify(pkg) }) })
    if (r.status === 429 && attempt < 10) { await sleep(7000); continue }
    if (!r.ok) throw new Error(`${r.status} ${await r.text()}`)
    return (await r.json()).reports[0]
  }
}

const rows = []
let needed = 0, caught = 0, strict = 0, falseAlarms = 0, untested = 0
const missed = [], alarms = []

for (const it of items) {
  const rep = await check(it.pkg)
  const key = it.key ?? {}
  const need = new Set(key.needed ?? []), unt = new Set(key.untested ?? []), cfg = new Set(key.config ?? [])
  const byName = Object.fromEntries(rep.deps.map((d) => [d.name, d]))
  for (const n of need) {
    needed++
    const v = byName[n]?.verdict
    if (v && v !== 'ok' && v !== 'unknown') caught++; else missed.push(`${it.id}: ${n} (${v})`)
    if (v === 'change' || v === 'no') strict++
  }
  untested += [...unt].filter((n) => byName[n]).length
  const flagged = rep.deps.filter((d) => d.verdict === 'change' || d.verdict === 'no')
  for (const d of flagged) {
    if (need.has(d.name) || unt.has(d.name) || cfg.has(d.name)) continue
    falseAlarms++
    alarms.push(`${it.id}: ${d.name} (${d.verdict}: ${d.why})`)
  }
  rows.push({
    id: it.id,
    group: it.group,
    kind: rep.kindLabel,
    truth: [need.size ? `swapped ${[...need].join(', ')}` : 'deployed with no package swaps', cfg.size ? `S3 stubbed (no keys)` : '', unt.size ? `never started: ${[...unt].join(', ')}` : ''].filter(Boolean).join(' · '),
    verdict: rep.verdict,
    swapped: [...need],
    caught: [...need].filter((n) => byName[n] && byName[n].verdict !== 'ok' && byName[n].verdict !== 'unknown'),
    flagged: flagged.map((d) => d.name).join(', ') || '—',
    deps: rep.deps.length,
    registry: rep.deps.filter((d) => d.source === 'registry').length,
  })
  process.stdout.write('.')
}

const summary = { projects: items.length + staticWithoutPackageJson, packageJsons: items.length, apis: items.filter((i) => i.group === 'api').length, needed, caught, strict, falseAlarms, untested, dependencies: rows.reduce((a, r) => a + r.deps, 0), viaRegistry: rows.reduce((a, r) => a + r.registry, 0), frontEndViaRegistry: rows.filter((r) => r.group !== 'api').reduce((a, r) => a + r.registry, 0) }
const note = `Honest caveat: I wrote many of the rules while doing this same migration, so the 8 APIs are not an independent test. The front ends are a better one: ${summary.frontEndViaRegistry} of their packages had no written rule and were judged from their npm manifests. The one false alarm is from that check: shadcn, a command-line tool listed in dependencies, which depends on execa (spawns processes). I left it in the score rather than add a rule for it. ${staticWithoutPackageJson} plain HTML sites have no package.json and aren't in the table. Run on ${new Date().toISOString().slice(0, 10)}.`
const out = { summary, missed, alarms, note, rows: rows.sort((a, b) => (a.group === 'api' ? 0 : 1) - (b.group === 'api' ? 0 : 1)) }
writeFileSync(new URL('../results/eval.json', import.meta.url), JSON.stringify(out, null, 1))
writeFileSync(new URL('../public/eval.json', import.meta.url), JSON.stringify({ summary, note, rows: out.rows }))
console.log('\n', JSON.stringify({ summary, missed, alarms }, null, 1))

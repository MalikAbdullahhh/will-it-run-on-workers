import { analyze, type PackageJson, type Report } from './analyze'
import { RULES } from './rules'

export interface Env {
  RL: RateLimit
  ASSETS: Fetcher
}

const json = (data: unknown, status = 200): Response =>
  new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } })

// Free-plan Workers get 50 outbound fetches per request. GitHub reads + registry lookups must fit.
const SUBREQUESTS = 48
const SUBFOLDERS = ['backend', 'server', 'api', 'frontend', 'client', 'web', 'apps/web', 'apps/api']

function parsePkg(text: string): PackageJson | string {
  let p: unknown
  try { p = JSON.parse(text) } catch { return 'That isn\'t valid JSON. Paste the whole package.json file.' }
  if (!p || typeof p !== 'object' || Array.isArray(p)) return 'That isn\'t a package.json (expected a JSON object).'
  const pkg = p as PackageJson
  if (!pkg.dependencies && !pkg.devDependencies) return 'No "dependencies" in that file, so there is nothing to check.'
  return pkg
}

/** Only github.com/<owner>/<repo>[/tree/<ref>[/<dir>]]. Reads go to raw.githubusercontent.com, nowhere else. */
function parseGithub(input: string): { owner: string; repo: string; ref: string; dir: string } | null {
  const m = input.trim().replace(/\.git$/, '').match(/^(?:https?:\/\/)?(?:www\.)?github\.com\/([\w.-]+)\/([\w.-]+)(?:\/tree\/([\w.\-/]+?))?\/?$/i)
  if (!m) return null
  const [, owner, repo, rest] = m
  if (!rest) return { owner, repo, ref: 'HEAD', dir: '' }
  const [ref, ...dir] = rest.split('/')
  return { owner, repo, ref, dir: dir.join('/') }
}

async function fromGithub(url: string): Promise<{ files: { path: string; pkg: PackageJson }[]; fetches: number } | string> {
  const g = parseGithub(url)
  if (!g) return 'Use a GitHub repository link like https://github.com/owner/repo'
  const base = `https://raw.githubusercontent.com/${g.owner}/${g.repo}/${g.ref}/${g.dir ? g.dir + '/' : ''}`
  const paths = ['', ...SUBFOLDERS.map((s) => s + '/')]
  const got = await Promise.all(paths.map(async (p) => {
    try {
      const r = await fetch(`${base}${p}package.json`, { signal: AbortSignal.timeout(6000), cf: { cacheTtl: 300 } })
      if (!r.ok) return null
      const text = await r.text()
      if (text.length > 200_000) return null
      const pkg = parsePkg(text)
      return typeof pkg === 'string' ? null : { path: `${g.dir ? g.dir + '/' : ''}${p}package.json`, pkg }
    } catch { return null }
  }))
  const files = got.filter((x): x is { path: string; pkg: PackageJson } => !!x)
  if (!files.length) return `No package.json with dependencies found in ${g.owner}/${g.repo} (looked in the root and ${SUBFOLDERS.join(', ')}). Private repos can't be read; paste the file instead.`
  // A root package.json that only runs scripts for the subfolders adds nothing.
  const useful = files.length > 1 ? files.filter((f) => f.path !== 'package.json' || Object.keys(f.pkg.dependencies ?? {}).length > 0) : files
  return { files: useful, fetches: paths.length }
}

async function check(req: Request, env: Env): Promise<Response> {
  const ip = req.headers.get('cf-connecting-ip') ?? 'local'
  if (!(await env.RL.limit({ key: ip })).success) return json({ error: 'Slow down a little: max 10 checks a minute.' }, 429)
  const raw = await req.text()
  if (raw.length > 250_000) return json({ error: 'That file is too large.' }, 413)
  let body: { packageJson?: string; github?: string }
  try { body = JSON.parse(raw) } catch { return json({ error: 'Bad request' }, 400) }

  const t0 = Date.now()
  let files: { path: string; pkg: PackageJson }[]
  let fetches = 0
  if (body.github) {
    const r = await fromGithub(String(body.github))
    if (typeof r === 'string') return json({ error: r }, 400)
    ;({ files, fetches } = r)
  } else {
    const pkg = parsePkg(String(body.packageJson ?? ''))
    if (typeof pkg === 'string') return json({ error: pkg }, 400)
    files = [{ path: 'package.json', pkg }]
  }

  const budget = { lookups: SUBREQUESTS - fetches }
  const reports: Report[] = []
  for (const f of files) reports.push(await analyze(f.pkg, f.path, budget))
  return json({ reports, ms: Date.now() - t0, rules: { total: Object.keys(RULES).length, specific: Object.values(RULES).filter((r) => r.verdict !== 'ok' || r.fix).length } })
}

export default {
  async fetch(req, env): Promise<Response> {
    const url = new URL(req.url)
    if (url.pathname === '/api/check' && req.method === 'POST') return check(req, env)
    if (url.pathname === '/api/rules' && req.method === 'GET') return json(RULES)
    if (url.pathname.startsWith('/api/')) return json({ error: 'Not found' }, 404)
    return env.ASSETS.fetch(req)
  },
} satisfies ExportedHandler<Env>

// For packages the rules don't cover: read the package's own manifest on the npm registry and look
// for the things that actually stop code from loading in a Worker.
//
//   native code     binding.gyp (npm sets gypfile), an install script that compiles or downloads a
//                   binary, a dependency on a native-addon helper (node-gyp-build, prebuild-install...),
//                   or per-platform optional packages (foo-linux-x64-gnu, the napi-rs pattern)
//   OS/CPU locked   an "os" or "cpu" field
//   bad dependency  depends on a package the rules already say can't run (puppeteer, sharp...)
//   very large      unpacked size over 25 MB: worth checking bundle size and startup time
//
// What this can't see: code that calls child_process or eval at runtime without saying so in its
// manifest. Those need a test deploy; the result says so.

import { NATIVE_MARKERS, RULES, type Rule } from './rules'

export interface Manifest {
  name?: string
  version?: string
  gypfile?: boolean
  scripts?: Record<string, string>
  dependencies?: Record<string, string>
  optionalDependencies?: Record<string, string>
  os?: string[]
  cpu?: string[]
  binary?: unknown
  bin?: unknown
  dist?: { unpackedSize?: number }
}

const PLATFORM_PKG = /-(linux|darwin|win32|android|freebsd)-(x64|arm64|ia32|arm)/
const BUILD_SCRIPT = /node-gyp|prebuild|node-pre-gyp|cmake-js|napi|install\.js|postinstall\.js|download/i
const BIG_BYTES = 25 * 1024 * 1024

export function judgeManifest(m: Manifest): Rule & { version?: string } {
  const r = judge(m)
  // CLIs (shadcn, prisma...) often sit in dependencies but only ever run on a developer's machine.
  if (m.bin && (r.verdict === 'change' || r.verdict === 'no'))
    r.fix = `${r.fix ?? ''} It is a command-line tool (its manifest has a "bin"): if you only run it while developing, move it to devDependencies and it never reaches the Worker.`.trim()
  return r
}

function judge(m: Manifest): Rule & { version?: string } {
  const v = m.version
  const deps = Object.keys(m.dependencies ?? {})
  const opt = Object.keys(m.optionalDependencies ?? {})
  const install = ['preinstall', 'install', 'postinstall'].map((k) => m.scripts?.[k]).filter(Boolean) as string[]

  if (m.gypfile) return { verdict: 'no', why: 'Contains C/C++ code that is compiled on install (binding.gyp). Workers can\'t load native addons.', fix: 'Look for a pure-JS or WebAssembly alternative, or a Cloudflare service that does the same job.', source: 'registry', version: v }
  const marker = deps.find((d) => NATIVE_MARKERS.includes(d))
  if (marker) return { verdict: 'no', why: `Depends on ${marker}, which exists to load a compiled native addon.`, fix: 'Look for a pure-JS or WebAssembly alternative.', source: 'registry', version: v }
  const plat = opt.filter((d) => PLATFORM_PKG.test(d))
  if (plat.length >= 2) return { verdict: 'no', why: `Ships a separate compiled binary per platform (${plat[0]}, ...). None of them run in a Worker.`, fix: 'Check whether it has a WebAssembly build (often published as @scope/pkg-wasm32-wasi or similar).', source: 'registry', version: v }
  if (m.os?.length || m.cpu?.length) return { verdict: 'no', why: `Restricted to specific ${m.os?.length ? 'operating systems' : 'CPUs'} (${(m.os ?? m.cpu)!.join(', ')}), which means a platform binary.`, source: 'registry', version: v }
  const script = install.find((s) => BUILD_SCRIPT.test(s))
  if (script) return { verdict: 'change', why: `Runs an install script ("${script.slice(0, 60)}") that usually builds or downloads a binary.`, fix: 'Check what the script fetches. If the package needs that binary at runtime, it won\'t work in a Worker.', source: 'registry', version: v }
  const bad = deps.find((d) => RULES[d]?.verdict === 'no')
  if (bad) return { verdict: 'change', why: `Depends on ${bad}: ${RULES[bad].why}`, fix: `Find out whether the code you use touches ${bad}. ${RULES[bad].fix ?? ''}`.trim(), source: 'registry', version: v }
  const size = m.dist?.unpackedSize ?? 0
  if (size > BIG_BYTES) return { verdict: 'setup', why: `Large: ${(size / 1048576).toFixed(0)} MB unpacked. Workers allow 64 MB per script and 1 second to start.`, fix: 'Check the bundled size with wrangler deploy --dry-run, and import only the parts you use.', source: 'registry', version: v }
  return { verdict: 'ok', why: 'No native code, platform binaries or blocked dependencies in its npm manifest.', fix: 'This check reads the manifest, not the code: a test deploy is the final word.', source: 'registry', version: v }
}

const VALID = /^(@[a-z0-9][\w.-]*\/)?[a-z0-9][\w.-]*$/i

/** Fetch `latest` manifests in parallel (at most `limit` packages, 8 at a time). */
export async function lookupMany(names: string[], limit: number): Promise<Map<string, (Rule & { version?: string }) | null>> {
  const out = new Map<string, (Rule & { version?: string }) | null>()
  const todo = names.filter((n) => VALID.test(n)).slice(0, limit)
  let i = 0
  const worker = async () => {
    while (i < todo.length) {
      const name = todo[i++]
      try {
        const r = await fetch(`https://registry.npmjs.org/${name.replace('/', '%2f')}/latest`, {
          headers: { accept: 'application/json', 'user-agent': 'will-it-run-on-workers' },
          cf: { cacheTtl: 86400, cacheEverything: true },
          signal: AbortSignal.timeout(6000),
        })
        out.set(name, r.ok ? judgeManifest((await r.json()) as Manifest) : null)
      } catch {
        out.set(name, null)
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(8, todo.length) }, worker))
  return out
}

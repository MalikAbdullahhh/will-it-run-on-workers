// onworkers front end. Plain ES module; GSAP, ScrollTrigger and Lenis come from the CDN and are optional:
// if they fail to load, everything still shows and works, just without the motion.

const $ = (s, el = document) => el.querySelector(s)
const $$ = (s, el = document) => [...el.querySelectorAll(s)]
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const REDUCED = matchMedia('(prefers-reduced-motion: reduce)').matches
const G = !REDUCED && window.gsap ? window.gsap : null
const ST = G && window.ScrollTrigger ? window.ScrollTrigger : null
if (ST) G.registerPlugin(ST)

const LABEL = { ok: 'runs as is', setup: 'needs setup', change: 'needs a change', no: "won't run", unknown: 'unknown' }
const COLOR = { no: '#FF5D62', change: '#FFB547', setup: '#9B8CFF', unknown: '#5E6470', ok: '#3DDC97' }
const ORDER = ['no', 'change', 'setup', 'unknown', 'ok']
const SOURCE = { docs: "Cloudflare's docs", migration: 'hit it in my own migration', known: 'known behaviour', registry: 'read from its npm manifest' }

// ------------------------------------------------------------------ toast
let toastT
function toast(msg) {
  const t = $('#toast')
  t.textContent = msg
  t.classList.add('on')
  clearTimeout(toastT)
  toastT = setTimeout(() => t.classList.remove('on'), 2400)
}

// ------------------------------------------------------------------ smooth scroll
let lenis = null
if (!REDUCED && window.Lenis) {
  lenis = new window.Lenis({ lerp: 0.1, autoRaf: !G })
  if (G) {
    if (ST) lenis.on('scroll', ST.update)
    G.ticker.add((t) => lenis.raf(t * 1000))
    G.ticker.lagSmoothing(0)
  }
}
function scrollToEl(el, offset = -90) {
  if (!el) return
  if (lenis) lenis.scrollTo(el, { offset, duration: 1.2 })
  else window.scrollTo({ top: el.getBoundingClientRect().top + scrollY + offset, behavior: REDUCED ? 'auto' : 'smooth' })
}
document.addEventListener('click', (e) => {
  const a = e.target.closest('a[href^="#"]')
  if (!a) return
  const el = document.querySelector(a.getAttribute('href'))
  if (!el) return
  e.preventDefault()
  scrollToEl(el)
})

// ------------------------------------------------------------------ hero
function splitWords(el) {
  const parts = []
  for (const node of [...el.childNodes]) {
    if (node.nodeType === 3) {
      for (const w of node.textContent.split(/(\s+)/)) {
        if (!w) continue
        if (/^\s+$/.test(w)) { parts.push(document.createTextNode(' ')); continue }
        const o = document.createElement('span'); o.className = 'w'
        const i = document.createElement('span'); i.textContent = w
        o.append(i); parts.push(o)
      }
    } else {
      const o = document.createElement('span'); o.className = 'w'
      o.append(node); parts.push(o)
    }
  }
  el.replaceChildren(...parts)
  return $$('.w > *', el)
}

if (G) {
  const words = splitWords($('#heroTitle'))
  const tl = G.timeline({ defaults: { ease: 'expo.out' } })
  tl.from('.nav', { opacity: 0, duration: 1 })
    .from('.hero .eyebrow', { y: 20, opacity: 0, duration: 0.8 }, 0.1)
    .from(words, { yPercent: 115, rotate: 4, duration: 1.2, stagger: 0.07 }, 0.15)
    .from('.hero .lede', { y: 24, opacity: 0, duration: 1 }, 0.55)
    .from('.hero .cta-row > *', { y: 20, opacity: 0, duration: 0.9, stagger: 0.08 }, 0.7)
    .from('.hero-stats > div', { y: 20, opacity: 0, duration: 0.9, stagger: 0.08 }, 0.8)
    .from('.float-chip', { scale: 0.6, opacity: 0, duration: 1, stagger: 0.12, ease: 'back.out(1.8)' }, 0.9)
}

// Counters: count up once when they scroll into view.
function countUp(el) {
  const end = Number(el.dataset.count)
  if (!G || !Number.isFinite(end)) { el.textContent = el.dataset.count; return }
  const o = { v: 0 }
  G.to(o, { v: end, duration: 1.6, ease: 'power3.out', onUpdate: () => { el.textContent = Math.round(o.v) } })
}
const countIO = new IntersectionObserver((entries) => {
  for (const e of entries) if (e.isIntersecting) { countUp(e.target); countIO.unobserve(e.target) }
}, { threshold: 0.6 })
$$('[data-count]').forEach((el) => countIO.observe(el))

// Reveal on scroll.
if (ST) {
  $$('.reveal').forEach((el) => G.from(el, { y: 50, opacity: 0, duration: 1.1, ease: 'expo.out', scrollTrigger: { trigger: el, start: 'top 90%', once: true } }))
}

// Magnetic buttons + cursor spotlight on cards.
if (!REDUCED && matchMedia('(pointer: fine)').matches) {
  for (const b of $$('.magnetic')) {
    b.addEventListener('pointermove', (e) => {
      const r = b.getBoundingClientRect()
      const x = (e.clientX - r.left - r.width / 2) * 0.22, y = (e.clientY - r.top - r.height / 2) * 0.3
      if (G) G.to(b, { x, y, duration: 0.4, ease: 'power3.out' }); else b.style.transform = `translate(${x}px,${y}px)`
    })
    b.addEventListener('pointerleave', () => { if (G) G.to(b, { x: 0, y: 0, duration: 0.7, ease: 'elastic.out(1,0.4)' }); else b.style.transform = '' })
  }
}
document.addEventListener('pointermove', (e) => {
  const c = e.target.closest?.('.spot')
  if (!c) return
  const r = c.getBoundingClientRect()
  c.style.setProperty('--mx', `${e.clientX - r.left}px`)
  c.style.setProperty('--my', `${e.clientY - r.top}px`)
})

// ------------------------------------------------------------------ globe
async function globe() {
  const canvas = $('#globe')
  try {
    const { default: createGlobe } = await import('https://cdn.jsdelivr.net/npm/cobe@2.1.0/+esm')
    const home = [31.52, 74.36] // Lahore
    const spots = [[51.51, -0.13], [50.11, 8.68], [1.35, 103.82], [35.68, 139.69], [37.77, -122.42], [40.71, -74.01], [-23.55, -46.63], [-33.87, 151.21], [-26.2, 28.05], [19.08, 72.88], [25.2, 55.27], [52.37, 4.9], [37.57, 126.98], [6.52, 3.38]]
    const arcs = spots.slice(0, 8).map((to, i) => ({ from: home, to, offset: i / 8 }))
    let phi = 4.3, theta = 0.28, drag = null, vel = 0, t = 0
    const size = () => canvas.offsetWidth * 2
    const g = createGlobe(canvas, {
      devicePixelRatio: 2, width: size(), height: size(), phi, theta,
      dark: 1, diffuse: 1.15, mapSamples: 18000, mapBrightness: 5.5, mapBaseBrightness: 0.02,
      baseColor: [0.16, 0.17, 0.22], markerColor: [1, 0.45, 0.22], glowColor: [0.45, 0.22, 0.14],
      markers: [{ location: home, size: 0.09, color: [1, 0.7, 0.3] }, ...spots.map((location) => ({ location, size: 0.045 }))],
      arcs: arcs.map(({ from, to }) => ({ from, to, progress: 1 })),
      arcColor: [1, 0.5, 0.25], arcWidth: 0.6, arcHeight: 0.28, markerElevation: 0.02,
      onRender(state) {
        t += 0.006
        if (!drag) { if (!REDUCED) phi += 0.0025 + vel; vel *= 0.94 }
        state.phi = phi
        state.theta = theta
        state.width = size(); state.height = size()
        if (!REDUCED) state.arcs = arcs.map(({ from, to, offset }) => {
          const p = (t + offset) % 1.4
          return { from, to, progress: [Math.max(0, p - 0.35), Math.min(1, p)] }
        })
      },
    })
    canvas.classList.add('on')
    const wrap = $('#globeWrap')
    wrap.addEventListener('pointerdown', (e) => { drag = { x: e.clientX, y: e.clientY, phi, theta }; wrap.setPointerCapture(e.pointerId) })
    wrap.addEventListener('pointermove', (e) => {
      if (!drag) return
      const dx = (e.clientX - drag.x) / 200
      vel = (drag.phi + dx - phi) * 0.15
      phi = drag.phi + dx
      theta = Math.max(-0.5, Math.min(0.8, drag.theta + (e.clientY - drag.y) / 400))
    })
    const end = () => { drag = null }
    wrap.addEventListener('pointerup', end); wrap.addEventListener('pointercancel', end)
    window.__globe = g
  } catch {
    canvas.remove() // the chips and the glow carry the hero on their own
  }
}
globe()

// ------------------------------------------------------------------ console: mode, gutter, samples
const pkgEl = $('#pkg'), ghEl = $('#gh'), gutter = $('#gutter')
let mode = 'paste'

function moveSeg() {
  const b = $(`#seg button[data-mode="${mode}"]`)
  const ind = $('#seg .seg-ind')
  ind.style.width = `${b.offsetWidth}px`
  ind.style.transform = `translateX(${b.offsetLeft - 4}px)`
}
function showPane(which) {
  $('#pastePane').hidden = which !== 'paste'
  $('#ghPane').hidden = which !== 'github'
  $('#annPane').hidden = which !== 'ann'
}
function setMode(m, focus = true) {
  mode = m
  for (const b of $$('#seg button')) b.setAttribute('aria-selected', String(b.dataset.mode === m))
  moveSeg()
  showPane(m)
  $('#barHint').textContent = m === 'paste' ? 'nothing is stored' : 'public repos only'
  if (focus) (m === 'paste' ? pkgEl : ghEl).focus({ preventScroll: true })
}
$$('#seg button').forEach((b) => b.addEventListener('click', () => setMode(b.dataset.mode)))
addEventListener('resize', moveSeg)
document.fonts?.ready.then(moveSeg)
moveSeg()

function paintGutter() {
  const n = Math.max(pkgEl.value.split('\n').length, pkgEl.value ? 1 : 8)
  gutter.textContent = Array.from({ length: n }, (_, i) => i + 1).join('\n')
  gutter.scrollTop = pkgEl.scrollTop
}
pkgEl.addEventListener('input', paintGutter)
pkgEl.addEventListener('scroll', () => { gutter.scrollTop = pkgEl.scrollTop })
paintGutter()

let examples = []
async function loadExamples() {
  try {
    examples = await (await fetch('/examples.json')).json()
  } catch { examples = [] }
  $('#samples').innerHTML = examples.map((x, i) => `<button type="button" class="sample" data-i="${i}"><span><b>${esc(x.label)}</b><span>${esc(x.blurb)}</span></span><span class="arr">→</span></button>`).join('')
  $$('#samples .sample').forEach((b) => b.addEventListener('click', () => runSample(Number(b.dataset.i))))
}
function runSample(i, scroll = false) {
  const x = examples[i] ?? examples.find((e) => e.featured) ?? examples[0]
  if (!x) return
  setMode('paste', false)
  pkgEl.value = JSON.stringify(x.pkg, null, 2)
  paintGutter()
  if (scroll) scrollToEl($('#scanner'))
  run()
}
$('#heroTry').addEventListener('click', () => runSample(examples.findIndex((e) => e.featured), true))

// ------------------------------------------------------------------ scan
const logEl = $('#log')
function log(text, cls = '') {
  const li = document.createElement('li')
  li.textContent = text
  if (cls) li.className = cls
  logEl.append(li)
  logEl.scrollTop = logEl.scrollHeight
  if (G) G.from(li, { x: -10, opacity: 0, duration: 0.35, ease: 'power2.out' })
  return li
}

let state = { reports: [], i: 0, filter: 'all', file: 0, source: '', ms: 0 }
let busy = false

async function run() {
  if (busy) return
  const body = {}
  if (mode === 'github') {
    const v = ghEl.value.trim()
    if (!v) { toast('Paste a public GitHub link first'); ghEl.focus(); return }
    body.github = v
  } else {
    const v = pkgEl.value.trim()
    if (!v) { toast('Paste a package.json, or pick a sample'); pkgEl.focus(); return }
    body.packageJson = v
  }
  busy = true
  const btn = $('#runBtn'), con = $('#console')
  btn.disabled = true
  btn.querySelector('span').textContent = 'Scanning…'
  con.classList.add('scanning')
  logEl.innerHTML = ''

  const req = fetch('/api/check', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
    .then(async (r) => ({ ok: r.ok, status: r.status, data: await r.json().catch(() => ({})) }))
    .catch(() => ({ ok: false, status: 0, data: { error: 'Network error. Check your connection and try again.' } }))

  const lines = mode === 'github'
    ? ['Resolving the repository', 'Fetching package.json files', 'Detecting the project type', 'Matching dependencies against written rules', 'Reading npm manifests for the rest']
    : ['Parsing package.json', 'Detecting the project type', 'Matching dependencies against written rules', 'Reading npm manifests for the rest']
  let settled = false
  req.then(() => { settled = true })
  for (const l of lines) {
    log(l)
    await sleep(REDUCED ? 0 : 260)
  }
  const res = await req
  if (!settled) await sleep(0)
  con.classList.remove('scanning')
  btn.disabled = false
  btn.querySelector('span').textContent = 'Run scan'
  busy = false

  if (!res.ok) {
    const msg = res.status === 429 ? 'Too many scans from this address. Wait a minute and try again.' : res.data.error || `Something went wrong (${res.status}).`
    log(msg, 'err')
    toast(msg)
    return
  }
  const { reports, ms } = res.data
  const deps = reports.reduce((a, r) => a + r.deps.length, 0)
  const viaNpm = reports.reduce((a, r) => a + r.deps.filter((d) => d.source === 'registry').length, 0)
  $$('li', logEl).forEach((li) => li.classList.add('done'))
  log(`${deps} packages in ${reports.length > 1 ? `${reports.length} folders` : '1 package.json'} · ${viaNpm} via npm · ${ms < 1 ? 'under 1 ms' : `${ms} ms`}`, 'done')

  state = { reports, i: 0, filter: 'all', file: 0, source: mode === 'paste' ? pkgEl.value : '', ms }
  renderReport()
  showPane('ann')
  const rep = $('#report')
  const first = rep.hidden
  rep.hidden = false
  if (first && ST) ST.refresh()
  setTimeout(() => scrollToEl(rep, -100), 150)
}
$('#runBtn').addEventListener('click', run)
for (const el of [pkgEl, ghEl]) el.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); run() }
  if (el === ghEl && e.key === 'Enter') { e.preventDefault(); run() }
})
$('#editBtn').addEventListener('click', () => setMode(mode))

// ------------------------------------------------------------------ report
function rep() { return state.reports[state.i] }

function renderReport() {
  const r = rep()
  // tabs for monorepos
  const tabs = $('#rtabs')
  tabs.hidden = state.reports.length < 2
  tabs.innerHTML = state.reports.map((x, i) => `<button type="button" class="rtab" role="tab" aria-selected="${i === state.i}" data-i="${i}"><i class="dot ${x.verdict}"></i>${esc(x.path)}</button>`).join('')
  $$('.rtab', tabs).forEach((b) => b.addEventListener('click', () => { state.i = Number(b.dataset.i); state.filter = 'all'; state.file = 0; renderReport() }))

  renderAnnotated()
  renderSummary()
  renderFilters()
  renderDeps()
  $('#steps').innerHTML = r.steps.map((s) => `<li>${esc(s)}</li>`).join('')
  if (G) G.from('#steps li', { x: -16, opacity: 0, duration: 0.6, stagger: 0.07, ease: 'power3.out', delay: 0.2 })
  renderFiles()
}

function renderSummary() {
  const r = rep()
  const total = r.deps.length || 1
  const R = 92, C = 2 * Math.PI * R
  let acc = 0
  const segs = ORDER.filter((v) => r.counts[v]).map((v) => {
    const len = (r.counts[v] / total) * C
    const gap = r.counts[v] === total ? 0 : Math.min(4, len / 3)
    const s = `<circle cx="105" cy="105" r="${R}" fill="none" stroke="${COLOR[v]}" stroke-width="14" stroke-linecap="butt" stroke-dasharray="0 ${C}" data-len="${len - gap}" data-off="${-acc}" stroke-dashoffset="${-acc}"/>`
    acc += len
    return s
  }).join('')
  const blockers = r.counts.no + r.counts.change
  const viaNpm = r.deps.filter((d) => d.source === 'registry').length
  $('#summary').innerHTML = `
    <div class="card-k">${esc(r.path)}</div>
    <div class="ring"><svg viewBox="0 0 210 210"><circle cx="105" cy="105" r="${R}" fill="none" stroke="rgba(255,255,255,.06)" stroke-width="14"/>${segs}</svg>
      <div class="c"><div><b data-n="${blockers}">${blockers}</b><span>${blockers === 1 ? 'blocker' : 'blockers'}<br>of ${r.deps.length} packages</span></div></div></div>
    <span class="verdict-big vchip ${r.verdict}"><i class="dot ${r.verdict}"></i>${LABEL[r.verdict]}</span>
    <h3>${esc(r.summary)}</h3>
    <div class="kind">${esc(r.name)} · ${esc(r.kindLabel)}</div>
    <div class="meta">${viaNpm} judged from npm manifests · ${state.ms < 1 ? 'under 1 ms' : `${state.ms} ms`}${r.skipped ? ` · ${r.skipped} not checked (lookup limit)` : ''}</div>`
  const circles = $$('#summary circle[data-len]')
  circles.forEach((c, i) => {
    const len = Number(c.dataset.len), C2 = 2 * Math.PI * R
    if (G) {
      const o = { l: 0 }
      G.to(o, { l: len, duration: 1.1, delay: 0.15 + i * 0.12, ease: 'power3.out', onUpdate: () => c.setAttribute('stroke-dasharray', `${o.l} ${C2}`) })
    } else c.setAttribute('stroke-dasharray', `${len} ${C2}`)
  })
  const b = $('#summary .ring b')
  if (G && blockers) { const o = { v: 0 }; G.to(o, { v: blockers, duration: 1.1, ease: 'power3.out', onUpdate: () => { b.textContent = Math.round(o.v) } }) }
}

function renderFilters() {
  const r = rep()
  const chips = [['all', 'All', r.deps.length], ...ORDER.filter((v) => r.counts[v]).map((v) => [v, LABEL[v], r.counts[v]])]
  $('#filters').innerHTML = chips.map(([k, l, n]) => `<button type="button" class="fchip" data-f="${k}" aria-pressed="${state.filter === k}">${k === 'all' ? '' : `<i class="dot ${k}"></i>`}${esc(l)} <b>${n}</b></button>`).join('')
  $$('#filters .fchip').forEach((b) => b.addEventListener('click', () => { state.filter = b.dataset.f; renderFilters(); renderDeps() }))
}

function depCard(d, open) {
  const src = `${SOURCE[d.source] ?? d.source}${d.ref ? ` · <a href="${esc(d.ref)}" target="_blank" rel="noopener">source ↗</a>` : ''}`
  return `<div class="dep${open ? ' open' : ''}" data-name="${esc(d.name)}">
    <button type="button" class="dep-h" aria-expanded="${open}"><i class="dot ${d.verdict}"></i><span class="nm">${esc(d.name)}<small>${esc(d.range)}</small></span><span class="vchip ${d.verdict}">${LABEL[d.verdict]}</span><svg class="chev" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2"><path d="m6 9 6 6 6-6"/></svg></button>
    <div class="dep-b"><div><div class="in"><p>${esc(d.why)}</p>${d.fix ? `<p class="fix">${esc(d.fix)}</p>` : ''}<div class="src">Source: ${src}</div></div></div></div></div>`
}

function renderDeps() {
  const r = rep()
  const f = state.filter
  let html = ''
  if (f === 'all') {
    const hard = r.deps.filter((d) => d.verdict !== 'ok')
    html = hard.map((d, i) => depCard(d, i === 0 && d.verdict !== 'unknown')).join('')
    const ok = r.deps.filter((d) => d.verdict === 'ok')
    if (ok.length) html += `<div class="okline"><b>● ${ok.length} run as is:</b> ${ok.map((d) => esc(d.name)).join(', ')}</div>`
  } else {
    html = r.deps.filter((d) => d.verdict === f).map((d, i) => depCard(d, i === 0 && f !== 'ok')).join('')
  }
  const box = $('#deps')
  box.innerHTML = html || '<div class="okline">Nothing here.</div>'
  $$('.dep-h', box).forEach((h) => h.addEventListener('click', () => {
    const c = h.parentElement
    c.classList.toggle('open')
    h.setAttribute('aria-expanded', String(c.classList.contains('open')))
  }))
  if (G) G.from(box.children, { y: 18, opacity: 0, duration: 0.55, stagger: 0.045, ease: 'power3.out' })
}

function renderFiles() {
  const r = rep()
  const files = [{ path: 'wrangler.jsonc', code: r.wrangler }, ...r.files].filter((f) => f.code)
  state.files = files
  if (state.file >= files.length) state.file = 0
  $('#ftabs').innerHTML = files.map((f, i) => `<button type="button" class="ftab" role="tab" aria-selected="${i === state.file}" data-i="${i}">${esc(f.path)}</button>`).join('')
  $$('#ftabs .ftab').forEach((b) => b.addEventListener('click', () => { state.file = Number(b.dataset.i); renderFiles() }))
  $('#fcode').textContent = files[state.file]?.code ?? ''
}
$('#copyBtn').addEventListener('click', async () => {
  const f = state.files?.[state.file]
  if (!f) return
  try { await navigator.clipboard.writeText(f.code); toast(`Copied ${f.path}`) } catch { toast('Copy failed: select the text instead') }
})

// The pasted file, annotated line by line with each dependency's verdict.
function renderAnnotated() {
  const r = rep()
  const byName = Object.fromEntries(r.deps.map((d) => [d.name, d]))
  let text = state.source
  if (!text || state.reports.length > 1) {
    text = JSON.stringify({ name: r.name, dependencies: Object.fromEntries(r.deps.map((d) => [d.name, d.range])) }, null, 2)
  }
  $('#annTitle').textContent = r.path
  let section = ''
  const out = text.split('\n').map((line, i) => {
    const sec = line.match(/^\s*"([^"]+)"\s*:\s*\{/)
    if (sec) section = sec[1]
    const kv = line.match(/^(\s*)"([^"]+)"(\s*:\s*)"([^"]*)"(.*)$/)
    let src = esc(line), chip = '', hit = ''
    if (kv) {
      src = `${kv[1]}<span class="k">"${esc(kv[2])}"</span>${esc(kv[3])}<span class="s">"${esc(kv[4])}"</span>${esc(kv[5])}`
      const d = section === 'dependencies' ? byName[kv[2]] : null
      if (d) { chip = `<span class="vchip ${d.verdict}">${LABEL[d.verdict]}</span>`; hit = ` hit" data-dep="${esc(d.name)}` }
      else if (section === 'devDependencies') chip = '<span class="vchip dev">dev only</span>'
    }
    return `<div class="ln${hit}"><span class="lno">${i + 1}</span><span class="src">${src}</span>${chip}</div>`
  }).join('')
  const ann = $('#ann')
  ann.innerHTML = out
  $$('.ln.hit', ann).forEach((l) => l.addEventListener('click', () => {
    state.filter = 'all'; renderFilters(); renderDeps()
    const card = $(`#deps .dep[data-name="${CSS.escape(l.dataset.dep)}"]`)
    if (card) { card.classList.add('open'); scrollToEl(card, -140) }
    else scrollToEl($('#deps'), -140)
  }))
  if (G) G.from($$('.vchip', ann), { scale: 0.4, opacity: 0, duration: 0.45, stagger: 0.03, ease: 'back.out(2)', delay: 0.1 })
}

// ------------------------------------------------------------------ evidence
async function evidence() {
  let ev
  try { ev = await (await fetch('/eval.json')).json() } catch { return }
  const s = ev.summary
  $('#strictNote').textContent = s.strict === s.needed
    ? `All ${s.needed} as "needs a change" or "won't run".`
    : `${s.strict} as "needs a change" or "won't run". ${s.needed - s.strict === 1 ? 'The other one' : `The other ${s.needed - s.strict}`}, ioredis, as "needs setup": it needs a Redis server.`
  $('#caveat').textContent = ev.note.replace(/^Honest caveat:\s*/, '')

  const apis = ev.rows.filter((r) => r.group === 'api')
  $('#apis').innerHTML = apis.map((r) => {
    const swapped = r.swapped ?? [], n = (r.caught ?? []).length
    return `<div class="api"><div class="h"><span>${esc(r.id)}</span><i class="dot ${r.verdict}" title="${LABEL[r.verdict]}"></i></div>
      <div class="sw">${swapped.length ? swapped.map((x) => `<span>${esc(x)}</span>`).join('') : '<span class="none">no swaps needed</span>'}</div>
      <div class="hit">${swapped.length ? `✓ ${n}/${swapped.length} flagged` : `✓ ${r.deps} packages, no false alarm`}</div></div>`
  }).join('')

  const fronts = ev.rows.filter((r) => r.group !== 'api')
  const tip = $('#tip')
  $('#matrix').innerHTML = fronts.map((r, i) => `<div class="cell ${r.verdict}" data-i="${i}"><i></i></div>`).join('')
  $$('#matrix .cell').forEach((c) => {
    const r = fronts[Number(c.dataset.i)]
    c.addEventListener('pointerenter', () => {
      tip.innerHTML = `<b>${esc(r.id)}</b> · ${esc(r.kind)}<br><span style="color:${COLOR[r.verdict]}">${LABEL[r.verdict]}</span> · ${r.deps} packages${r.flagged !== '—' ? `<br>flagged: ${esc(r.flagged)}` : ''}`
      tip.hidden = false
    })
    c.addEventListener('pointermove', (e) => { tip.style.left = `${e.clientX + 14}px`; tip.style.top = `${e.clientY + 14}px` })
    c.addEventListener('pointerleave', () => { tip.hidden = true })
  })
  if (ST) {
    G.from('#apis .api', { y: 30, opacity: 0, duration: 0.8, stagger: 0.06, ease: 'expo.out', scrollTrigger: { trigger: '#apis', start: 'top 88%', once: true } })
    G.from('#matrix .cell i', { scale: 0, duration: 0.6, stagger: 0.03, ease: 'back.out(2.5)', scrollTrigger: { trigger: '#matrix', start: 'top 90%', once: true } })
  }
}

async function ruleCount() {
  try {
    const rules = await (await fetch('/api/rules')).json()
    const all = Object.values(rules)
    const specific = all.filter((r) => r.verdict !== 'ok' || r.fix).length
    $('#ruleCount').textContent = `${specific} packages have a written rule: why, what to do, and where that's written down (Cloudflare's docs, or something I hit myself). ${all.length - specific} more are known to be fine.`
  } catch { /* keep the static text */ }
}

// ------------------------------------------------------------------ method
if (ST && matchMedia('(min-width: 1081px)').matches) {
  $$('.mstep').forEach((el) => ST.create({ trigger: el, start: 'top 62%', end: 'bottom 38%', toggleClass: 'on' }))
  G.to('#mprog', { width: '100%', ease: 'none', scrollTrigger: { trigger: '.method-steps', start: 'top 60%', end: 'bottom 70%', scrub: true } })
} else {
  $$('.mstep').forEach((el) => el.classList.add('on'))
  $('#mprog').style.width = '100%'
}

// ------------------------------------------------------------------ intro modal
const intro = $('#intro')
let lastFocus = null
function openIntro() {
  lastFocus = document.activeElement
  intro.hidden = false
  lenis?.stop()
  if (G) { G.from('.modal', { y: 40, scale: 0.96, opacity: 0, duration: 0.6, ease: 'expo.out' }); G.from('.msteps li', { x: -16, opacity: 0, duration: 0.5, stagger: 0.08, delay: 0.15, ease: 'power3.out' }) }
  $('#introGo').focus()
}
function closeIntro() {
  intro.hidden = true
  lenis?.start()
  try { localStorage.setItem('ow-intro', '1') } catch {}
  lastFocus?.focus?.({ preventScroll: true })
}
$('#helpBtn').addEventListener('click', openIntro)
$('#introX').addEventListener('click', closeIntro)
intro.addEventListener('click', (e) => { if (e.target === intro) closeIntro() })
addEventListener('keydown', (e) => { if (e.key === 'Escape' && !intro.hidden) closeIntro() })
$('#introGo').addEventListener('click', () => { closeIntro(); scrollToEl($('#scanner')); setTimeout(() => pkgEl.focus({ preventScroll: true }), 600) })
$('#introTry').addEventListener('click', () => { closeIntro(); runSample(examples.findIndex((e) => e.featured), true) })

// ------------------------------------------------------------------ boot
await loadExamples()
evidence()
ruleCount()
const deep = location.hash.match(/^#try(\d*)$/)
if (deep) {
  runSample(deep[1] ? Number(deep[1]) - 1 : examples.findIndex((e) => e.featured), true)
} else {
  let seen = false
  try { seen = localStorage.getItem('ow-intro') === '1' } catch {}
  if (!seen) setTimeout(openIntro, REDUCED ? 0 : 1400)
}

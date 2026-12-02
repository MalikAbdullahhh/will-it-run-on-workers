// onworkers front end. Plain ES module. GSAP (from the CDN) drives the hero demo and counters; if it
// doesn't load, the page shows the finished state and everything still works. Scrolling is native.

const $ = (s, el = document) => el.querySelector(s)
const $$ = (s, el = document) => [...el.querySelectorAll(s)]
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const REDUCED = matchMedia('(prefers-reduced-motion: reduce)').matches
const G = !REDUCED && window.gsap ? window.gsap : null
const store = { get: (k) => { try { return localStorage.getItem(k) } catch { return null } }, set: (k, v) => { try { localStorage.setItem(k, v) } catch {} } }

const LABEL = { ok: 'Runs as is', setup: 'Needs setup', change: 'Needs a change', no: "Won't run", unknown: 'Unknown' }
const ORDER = ['no', 'change', 'setup', 'unknown', 'ok']
const SOURCE = { docs: "Cloudflare's docs", migration: 'seen in my own migration', known: 'known package behaviour', registry: 'read from its npm manifest' }
const cssVar = (n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim()

// ------------------------------------------------------------------ toast
let toastT
function toast(msg) {
  const t = $('#toast')
  t.textContent = msg
  t.classList.add('on')
  clearTimeout(toastT)
  toastT = setTimeout(() => t.classList.remove('on'), 2200)
}

// ------------------------------------------------------------------ theme
const themeBtn = $('#themeBtn')
function applyTheme(t) {
  document.documentElement.dataset.theme = t
  store.set('ow-theme', t)
  themeBtn.setAttribute('aria-label', t === 'dark' ? 'Switch to light theme' : 'Switch to dark theme')
  $('meta[name="theme-color"]').content = t === 'dark' ? '#0A0C10' : '#FFFFFF'
  if (state.reports.length) renderSummary() // ring colours come from CSS variables
}
themeBtn.addEventListener('click', (e) => {
  const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'
  if (REDUCED || !document.startViewTransition) return applyTheme(next)
  const r = themeBtn.getBoundingClientRect()
  const x = e.clientX || r.left + r.width / 2, y = e.clientY || r.top + r.height / 2
  const end = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y))
  const vt = document.startViewTransition(() => applyTheme(next))
  vt.ready.then(() => document.documentElement.animate(
    { clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${end}px at ${x}px ${y}px)`] },
    { duration: 600, easing: 'cubic-bezier(.2,.8,.2,1)', pseudoElement: '::view-transition-new(root)' },
  ))
})

// ------------------------------------------------------------------ nav
const nav = $('#nav')
const onScroll = () => nav.classList.toggle('scrolled', scrollY > 8)
addEventListener('scroll', onScroll, { passive: true })
onScroll()
const navLinks = $$('.nav-links a')
const secIO = new IntersectionObserver((entries) => {
  for (const e of entries) if (e.isIntersecting) navLinks.forEach((a) => a.classList.toggle('active', a.getAttribute('href') === `#${e.target.id}`))
}, { rootMargin: '-45% 0px -50% 0px' })
$$('main section[id]').forEach((s) => secIO.observe(s))

// ------------------------------------------------------------------ reveal on scroll
// Pure CSS transitions; the class is removed afterwards so hover transitions on cards keep working.
document.documentElement.classList.add('js')
const style = document.createElement('style')
style.textContent = `.js .reveal{opacity:0;transform:translateY(18px)}.js .reveal.in{opacity:1;transform:none;transition:opacity .7s cubic-bezier(.2,.8,.2,1),transform .7s cubic-bezier(.2,.8,.2,1)}`
if (!REDUCED) document.head.append(style)
const revIO = new IntersectionObserver((entries) => {
  for (const e of entries) {
    if (!e.isIntersecting) continue
    const el = e.target
    const sibs = $$(':scope > .reveal', el.parentElement)
    el.style.transitionDelay = `${Math.max(0, sibs.indexOf(el)) * 70}ms`
    el.classList.add('in')
    revIO.unobserve(el)
    setTimeout(() => { el.classList.remove('reveal', 'in'); el.style.transitionDelay = '' }, 1400)
  }
}, { threshold: 0.12, rootMargin: '0px 0px -40px 0px' })
$$('.reveal').forEach((el) => revIO.observe(el))

// ------------------------------------------------------------------ counters
function countUp(el) {
  const end = Number(el.dataset.count)
  if (!G || !Number.isFinite(end) || end === 0) return
  const o = { v: 0 }
  G.to(o, { v: end, duration: 1.4, ease: 'power3.out', onUpdate: () => { el.textContent = Math.round(o.v) } })
}
const countIO = new IntersectionObserver((entries) => {
  for (const e of entries) if (e.isIntersecting) { countUp(e.target); countIO.unobserve(e.target) }
}, { threshold: 0.6 })
$$('[data-count]').forEach((el) => countIO.observe(el))

// ------------------------------------------------------------------ hero demo: a scan playing on loop
async function heroDemo() {
  if (!G) return
  const rows = $$('#pvList li')
  const pills = rows.map((li) => { const p = $('.pill', li); return { p, cls: p.className, text: p.textContent } })
  const status = $('#pvStatus'), fix = $('#pvFix'), bars = $$('#pvBar i'), plan = $('.pv-plan')
  let visible = true
  new IntersectionObserver(([e]) => { visible = e.isIntersecting }).observe($('#preview'))
  const reset = () => {
    pills.forEach(({ p }) => { p.className = 'pill checking'; p.textContent = 'Checking' })
    rows.forEach((r) => r.classList.remove('pv-hot'))
    status.classList.add('busy'); status.lastChild.textContent = 'Scanning…'
    fix.classList.add('wait'); G.set(fix.children, { opacity: 0, y: 6 }); G.set(bars, { scaleX: 0, transformOrigin: 'left' }); G.set(plan, { opacity: 0 })
  }
  for (;;) {
    while (!visible) await sleep(400)
    reset()
    await sleep(700)
    for (let i = 0; i < rows.length; i++) {
      const { p, cls, text } = pills[i]
      p.className = cls; p.textContent = text
      G.fromTo(p, { scale: 0.7, opacity: 0 }, { scale: 1, opacity: 1, duration: 0.45, ease: 'back.out(2.4)' })
      if (cls.includes(' no')) rows[i].classList.add('pv-hot')
      await sleep(330)
    }
    status.classList.remove('busy'); status.lastChild.textContent = `${rows.length} packages checked`
    G.to(bars, { scaleX: 1, duration: 0.7, stagger: 0.08, ease: 'power3.out' })
    setTimeout(() => { fix.classList.remove('wait'); G.to(fix.children, { opacity: 1, y: 0, duration: 0.5, stagger: 0.08, ease: 'power3.out' }) }, 250)
    G.to(plan, { opacity: 1, duration: 0.5, delay: 0.6 })
    await sleep(5200)
  }
}
heroDemo()

// ------------------------------------------------------------------ scanner input
const pkgEl = $('#pkg'), ghEl = $('#gh'), gutter = $('#gutter')
let mode = 'paste'

function moveInd() {
  const b = $(`#modeTabs button[data-mode="${mode}"]`)
  const ind = $('#modeTabs .tab-ind')
  ind.style.width = `${b.offsetWidth}px`
  ind.style.transform = `translateX(${b.offsetLeft}px)`
}
function setMode(m, focus = true) {
  mode = m
  for (const b of $$('#modeTabs button')) b.setAttribute('aria-selected', String(b.dataset.mode === m))
  $('#pastePane').hidden = m !== 'paste'
  $('#ghPane').hidden = m !== 'github'
  moveInd()
  if (focus) (m === 'paste' ? pkgEl : ghEl).focus({ preventScroll: true })
}
$$('#modeTabs button').forEach((b) => b.addEventListener('click', () => setMode(b.dataset.mode)))
addEventListener('resize', moveInd)
document.fonts?.ready.then(moveInd)
moveInd()

function paintGutter() {
  const n = Math.max(pkgEl.value.split('\n').length, pkgEl.value ? 1 : 9)
  gutter.textContent = Array.from({ length: n }, (_, i) => i + 1).join('\n')
  gutter.scrollTop = pkgEl.scrollTop
}
pkgEl.addEventListener('input', paintGutter)
pkgEl.addEventListener('scroll', () => { gutter.scrollTop = pkgEl.scrollTop })
paintGutter()
$('#clearBtn').addEventListener('click', () => { if (mode === 'paste') { pkgEl.value = ''; paintGutter(); pkgEl.focus() } else { ghEl.value = ''; ghEl.focus() } })

let examples = []
async function loadExamples() {
  try { examples = await (await fetch('/examples.json')).json() } catch { examples = [] }
  $('#samples').innerHTML = examples.map((x, i) => `<button type="button" class="sample" data-i="${i}"><span><b>${esc(x.label)}</b><small>${esc(x.blurb)}</small></span><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M5 12h14M13 6l6 6-6 6"/></svg></button>`).join('')
  $$('#samples .sample').forEach((b) => b.addEventListener('click', () => runSample(Number(b.dataset.i))))
}
const featured = () => Math.max(0, examples.findIndex((e) => e.featured))
function runSample(i, scroll = false) {
  const x = examples[i] ?? examples[featured()]
  if (!x) return
  showInput()
  setMode('paste', false)
  pkgEl.value = JSON.stringify(x.pkg, null, 2)
  paintGutter()
  if (scroll) $('#scan').scrollIntoView({ behavior: REDUCED ? 'auto' : 'smooth' })
  run()
}
$('#heroTry').addEventListener('click', () => runSample(featured(), true))

// ------------------------------------------------------------------ scan
let state = { reports: [], i: 0, filter: 'all', tab: 0, ms: 0, tabs: [] }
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
  hideNudge()
  const btn = $('#runBtn')
  btn.disabled = true
  btn.textContent = 'Scanning…'
  const steps = mode === 'github'
    ? ['Fetching package.json files', 'Working out the project type', 'Checking against written rules', 'Reading npm manifests for the rest']
    : ['Reading package.json', 'Working out the project type', 'Checking against written rules', 'Reading npm manifests for the rest']
  const list = $('#scanSteps')
  list.innerHTML = steps.map((s) => `<li>${s}</li>`).join('')
  $('#scanning').hidden = false

  const req = fetch('/api/check', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
    .then(async (r) => ({ ok: r.ok, status: r.status, data: await r.json().catch(() => ({})) }))
    .catch(() => ({ ok: false, status: 0, data: { error: 'Network error. Check your connection and try again.' } }))
  const lis = $$('li', list)
  for (const li of lis) {
    lis.forEach((x) => x.classList.remove('on'))
    li.classList.add('on')
    await sleep(REDUCED ? 0 : 320)
    li.classList.replace('on', 'done')
  }
  const res = await req
  $('#scanning').hidden = true
  btn.disabled = false
  btn.textContent = 'Scan dependencies'
  busy = false

  if (!res.ok) {
    toast(res.status === 429 ? 'Too many scans from this address. Wait a minute and try again.' : res.data.error || `Something went wrong (${res.status}).`)
    return
  }
  state = { reports: res.data.reports, i: 0, filter: 'all', tab: 0, ms: res.data.ms, tabs: [] }
  showResult()
}
$('#runBtn').addEventListener('click', run)
for (const el of [pkgEl, ghEl]) el.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); run() }
  else if (el === ghEl && e.key === 'Enter') { e.preventDefault(); run() }
})

function swap(from, to) {
  from.hidden = true
  to.hidden = false
  if (G) G.fromTo(to, { opacity: 0, y: 8 }, { opacity: 1, y: 0, duration: 0.45, ease: 'power3.out', clearProps: 'transform' })
}
function showResult() {
  renderReport()
  if (!$('#inputView').hidden) swap($('#inputView'), $('#resultView'))
  const app = $('#app').getBoundingClientRect()
  if (app.top < 0 || app.bottom > innerHeight) $('#scan').scrollIntoView({ behavior: REDUCED ? 'auto' : 'smooth' })
}
function showInput() { if ($('#inputView').hidden) swap($('#resultView'), $('#inputView')); moveInd() }
$('#backBtn').addEventListener('click', () => { showInput(); (mode === 'paste' ? pkgEl : ghEl).focus({ preventScroll: true }) })

// ------------------------------------------------------------------ report
const rep = () => state.reports[state.i]

function renderReport() {
  const tabs = $('#rtabs')
  tabs.innerHTML = state.reports.length < 2 ? '' : state.reports.map((x, i) => `<button type="button" class="rtab" role="tab" aria-selected="${i === state.i}" data-i="${i}"><i class="dot ${x.verdict}"></i>${esc(x.path)}</button>`).join('')
  $$('.rtab', tabs).forEach((b) => b.addEventListener('click', () => { state.i = Number(b.dataset.i); state.filter = 'all'; state.tab = 0; renderReport() }))
  renderSummary(true)
  renderFilters()
  renderDeps()
  renderPlan()
}

function renderSummary(animate = false) {
  const r = rep()
  const total = r.deps.length || 1
  const R = 72, C = 2 * Math.PI * R
  let acc = 0
  const segs = ORDER.filter((v) => r.counts[v]).map((v) => {
    const len = (r.counts[v] / total) * C
    const gap = r.counts[v] === total ? 0 : Math.min(3, len / 3)
    const s = `<circle cx="84" cy="84" r="${R}" fill="none" stroke="${cssVar(`--${v}-dot`)}" stroke-width="12" stroke-dasharray="${animate && G ? 0 : len - gap} ${C}" stroke-dashoffset="${-acc}" data-len="${len - gap}"/>`
    acc += len
    return s
  }).join('')
  const blockers = r.counts.no + r.counts.change
  const viaNpm = r.deps.filter((d) => d.source === 'registry').length
  $('#summary').innerHTML = `
    <div class="ring"><svg viewBox="0 0 168 168"><circle cx="84" cy="84" r="${R}" fill="none" stroke="${cssVar('--surface-3')}" stroke-width="12"/>${segs}</svg>
      <div class="c"><b>${blockers}</b><span>${blockers === 1 ? 'blocker' : 'blockers'}<br>in ${r.deps.length} packages</span></div></div>
    <span class="pill ${r.verdict}">${LABEL[r.verdict]}</span>
    <h3>${esc(r.summary)}</h3>
    <div class="kind">${esc(r.name)} · ${esc(r.kindLabel)}</div>
    <div class="counts">${ORDER.filter((v) => r.counts[v]).map((v) => `<div><i class="dot ${v}"></i>${LABEL[v]}<b>${r.counts[v]}</b></div>`).join('')}</div>
    <div class="meta">${viaNpm} judged from npm manifests · ${state.ms < 1 ? 'under 1 ms' : `${state.ms} ms`}${r.skipped ? ` · ${r.skipped} not checked (lookup limit)` : ''}</div>`
  if (animate && G) {
    $$('#summary circle[data-len]').forEach((c, i) => {
      const o = { l: 0 }, len = Number(c.dataset.len)
      G.to(o, { l: len, duration: 1, delay: 0.1 + i * 0.1, ease: 'power3.out', onUpdate: () => c.setAttribute('stroke-dasharray', `${o.l} ${C}`) })
    })
  }
}

function renderFilters() {
  const r = rep()
  const chips = [['all', 'All', r.deps.length], ...ORDER.filter((v) => r.counts[v]).map((v) => [v, LABEL[v], r.counts[v]])]
  $('#filters').innerHTML = chips.map(([k, l, n]) => `<button type="button" class="fchip" data-f="${k}" aria-pressed="${state.filter === k}">${k === 'all' ? '' : `<i class="dot ${k}"></i>`}${esc(l)} <b>${n}</b></button>`).join('')
  $$('#filters .fchip').forEach((b) => b.addEventListener('click', () => { state.filter = b.dataset.f; renderFilters(); renderDeps() }))
}

function depCard(d, open) {
  const src = `${SOURCE[d.source] ?? d.source}${d.ref ? ` · <a href="${esc(d.ref)}" target="_blank" rel="noopener">read more ↗</a>` : ''}`
  return `<div class="dep${open ? ' open' : ''}">
    <button type="button" class="dep-h" aria-expanded="${open}"><span class="nm">${esc(d.name)}<small>${esc(d.range)}</small></span><span class="pill ${d.verdict}">${LABEL[d.verdict]}</span><svg class="chev" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2"><path d="m6 9 6 6 6-6"/></svg></button>
    <div class="dep-b"><div><div class="in"><p>${esc(d.why)}</p>${d.fix ? `<p class="fix"><span>Fix</span>${esc(d.fix)}</p>` : ''}<div class="src">Source: ${src}</div></div></div></div></div>`
}

function renderDeps() {
  const r = rep(), f = state.filter
  let html
  if (f === 'all') {
    const hard = r.deps.filter((d) => d.verdict !== 'ok')
    html = hard.map((d, i) => depCard(d, i === 0 && d.verdict !== 'unknown')).join('')
    const ok = r.deps.filter((d) => d.verdict === 'ok')
    if (ok.length) html += `<div class="okline"><b>${ok.length} run as is:</b> ${ok.map((d) => esc(d.name)).join(', ')}</div>`
  } else {
    html = r.deps.filter((d) => d.verdict === f).map((d, i) => depCard(d, i === 0 && f !== 'ok')).join('')
  }
  const box = $('#deps')
  box.innerHTML = html || '<div class="okline">Nothing here.</div>'
  box.scrollTop = 0
  $$('.dep-h', box).forEach((h) => h.addEventListener('click', () => {
    const c = h.parentElement
    c.classList.toggle('open')
    h.setAttribute('aria-expanded', String(c.classList.contains('open')))
  }))
  if (G) G.from(box.children, { y: 10, opacity: 0, duration: 0.4, stagger: 0.035, ease: 'power3.out', clearProps: 'all' })
}

function renderPlan() {
  const r = rep()
  state.tabs = [{ path: 'Deploy plan', steps: r.steps }, { path: 'wrangler.jsonc', code: r.wrangler }, ...r.files].filter((t) => t.steps?.length || t.code)
  if (state.tab >= state.tabs.length) state.tab = 0
  $('#ptabs').innerHTML = state.tabs.map((t, i) => `<button type="button" class="ptab" role="tab" aria-selected="${i === state.tab}" data-i="${i}">${esc(t.path)}</button>`).join('')
  $$('#ptabs .ptab').forEach((b) => b.addEventListener('click', () => { state.tab = Number(b.dataset.i); renderPlan() }))
  const t = state.tabs[state.tab]
  $('#copyBtn').hidden = !t.code
  $('#pview').innerHTML = t.steps ? `<ol class="timeline">${t.steps.map((s) => `<li>${esc(s)}</li>`).join('')}</ol>` : `<pre>${esc(t.code)}</pre>`
  $('#pview').scrollTop = 0
}
$('#copyBtn').addEventListener('click', async () => {
  const t = state.tabs[state.tab]
  if (!t?.code) return
  try { await navigator.clipboard.writeText(t.code); toast(`Copied ${t.path}`) } catch { toast('Copy failed: select the text instead') }
})

// ------------------------------------------------------------------ evidence
async function evidence() {
  let ev
  try { ev = await (await fetch('/eval.json')).json() } catch { return }
  const s = ev.summary
  $('#strictNote').textContent = `${s.caught}/${s.needed} swaps flagged`
  $('#caveat').textContent = `I wrote many of the rules during this same migration, so the APIs are not an independent test. The front ends are a better one: ${s.frontEndViaRegistry} of their packages had no written rule and were judged from npm manifests alone. The one false alarm came from that check (shadcn, a command-line tool listed in dependencies), and it stays in the score.`
  $('#apis').innerHTML = ev.rows.filter((r) => r.group === 'api').map((r) => {
    const sw = r.swapped ?? [], n = (r.caught ?? []).length
    return `<div class="api-row"><span class="id">${esc(r.id)}</span><span class="sw">${sw.length ? sw.map((x) => `<code>${esc(x)}</code>`).join('') : '<span class="none">no swaps needed</span>'}</span><span class="hit">${sw.length ? `${n}/${sw.length} flagged` : 'no false alarm'}</span></div>`
  }).join('')
  const fronts = ev.rows.filter((r) => r.group !== 'api')
  const tip = $('#tip')
  $('#matrix').innerHTML = fronts.map((r, i) => `<div class="cell ${r.verdict}" data-i="${i}" tabindex="0" aria-label="${esc(r.id)}: ${LABEL[r.verdict]}"><i></i></div>`).join('')
  $$('#matrix .cell').forEach((c) => {
    const r = fronts[Number(c.dataset.i)]
    const show = (x, y) => {
      tip.innerHTML = `<b>${esc(r.id)}</b> · ${esc(r.kind)}<br>${LABEL[r.verdict]} · ${r.deps} packages${r.flagged !== '—' ? `<br>flagged: ${esc(r.flagged)}` : ''}`
      tip.hidden = false
      tip.style.left = `${Math.min(x + 14, innerWidth - 290)}px`; tip.style.top = `${y + 14}px`
    }
    c.addEventListener('pointerenter', (e) => show(e.clientX, e.clientY))
    c.addEventListener('pointermove', (e) => show(e.clientX, e.clientY))
    c.addEventListener('pointerleave', () => { tip.hidden = true })
    c.addEventListener('focus', () => { const b = c.getBoundingClientRect(); show(b.left, b.bottom) })
    c.addEventListener('blur', () => { tip.hidden = true })
  })
}

async function ruleCount() {
  try {
    const all = Object.values(await (await fetch('/api/rules')).json())
    const specific = all.filter((r) => r.verdict !== 'ok' || r.fix).length
    $('#ruleCount').textContent = `${specific} packages have a written rule with the reason, the fix and a source. ${all.length - specific} more are known to be fine. Anything else is judged from its npm manifest, using these signals:`
  } catch { /* keep the static text */ }
}

$$('#evTabs button').forEach((b) => b.addEventListener('click', () => {
  $$('#evTabs button').forEach((x) => x.setAttribute('aria-selected', String(x === b)))
  $('#evApis').hidden = b.dataset.t !== 'apis'
  $('#evFronts').hidden = b.dataset.t !== 'fronts'
  if (G) G.from($$(b.dataset.t === 'apis' ? '#apis > *' : '#matrix .cell'), { opacity: 0, y: 8, duration: 0.4, stagger: 0.02, ease: 'power3.out', clearProps: 'all' })
}))

// ------------------------------------------------------------------ first-visit nudge
const nudge = $('#nudge')
function hideNudge() { nudge.hidden = true; store.set('ow-nudge', '1') }
$('#nudgeX').addEventListener('click', hideNudge)
$('#nudgeNo').addEventListener('click', hideNudge)
$('#nudgeTry').addEventListener('click', () => { hideNudge(); runSample(featured(), true) })

// ------------------------------------------------------------------ boot
await loadExamples()
evidence()
ruleCount()
const deep = location.hash.match(/^#try(\d*)$/)
if (deep) runSample(deep[1] ? Number(deep[1]) - 1 : featured(), true)
else if (!store.get('ow-nudge')) setTimeout(() => { if (!state.reports.length) nudge.hidden = false }, 5000)

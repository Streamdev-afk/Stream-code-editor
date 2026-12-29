// Looks at the project in a real browser, the way a person would: errors, broken pictures, layout problems,
// plus a look at the screenshots by a model that can see. The editor fixes what is found and asks again.
import * as esbuild from 'esbuild'
import path from 'node:path'
import { browserJson, hasBrowser, checkBuild } from './tools.js'

const SKIP = /(^|\/)(node_modules|\.git|dist|build)\/|\.gitkeep$|package-lock\.json$/
const JSX = /\.(jsx|tsx|ts)$/i

export const pagesOf = (files) => {
  const all = Object.keys(files).filter((p) => /\.html?$/i.test(p) && !SKIP.test(p))
  const rank = (p) => (p === 'index.html' ? 0 : p === 'public/index.html' ? 1 : /(^|\/)index\.html?$/i.test(p) ? 2 : 3)
  return all.sort((a, b) => rank(a) - rank(b) || a.split('/').length - b.split('/').length || a.localeCompare(b))
}

// React and TypeScript entry files cannot run in a plain browser, so bundle them first (as the preview does)
async function bundle(files, entry) {
  const tries = (p) => [p, `${p}.js`, `${p}.jsx`, `${p}.ts`, `${p}.tsx`, `${p}.mjs`, `${p}/index.js`, `${p}/index.jsx`, `${p}/index.ts`, `${p}/index.tsx`]
  const plugin = {
    name: 'project',
    setup(build) {
      build.onResolve({ filter: /.*/ }, (a) => {
        if (a.kind === 'entry-point') return { path: entry, namespace: 'project' }
        if (/^(https?:|data:)/.test(a.path)) return { path: a.path, external: true }
        if (!a.path.startsWith('.') && !a.path.startsWith('/')) return { path: `https://esm.sh/${a.path}`, external: true }
        const to = a.path.startsWith('/') ? a.path.slice(1) : path.posix.normalize(path.posix.join(path.posix.dirname(a.importer || '.'), a.path))
        return { path: tries(to).find((t) => files[t]) || to, namespace: 'project' }
      })
      build.onLoad({ filter: /.*/, namespace: 'project' }, (a) => {
        const f = files[a.path]
        if (!f) return { errors: [{ text: `File not found: ${a.path}` }] }
        const ext = a.path.split('.').pop().toLowerCase()
        return { contents: String(f.content || ''), loader: { js: 'jsx', jsx: 'jsx', ts: 'ts', tsx: 'tsx', css: 'css', json: 'json', mjs: 'jsx' }[ext] || 'text', resolveDir: '/' }
      })
    },
  }
  const out = await esbuild.build({ entryPoints: [entry], bundle: true, write: false, outdir: 'out', format: 'esm', target: ['es2020'], jsx: 'automatic', plugins: [plugin], define: { 'process.env.NODE_ENV': '"production"' }, logLevel: 'silent' })
  const js = out.outputFiles.find((f) => f.path.endsWith('.js'))?.text || ''
  const css = out.outputFiles.find((f) => f.path.endsWith('.css'))?.text
  return css ? `document.head.append(Object.assign(document.createElement('style'),{textContent:${JSON.stringify(css)}}));\n${js}` : js
}

/** The files as the browser service wants them, with script entries bundled. */
export async function siteFiles(files) {
  const site = {}
  const errors = []
  let size = 0
  for (const [p, f] of Object.entries(files)) {
    if (SKIP.test(p)) continue
    const c = String(f?.content ?? '')
    size += c.length
    if (size > 8_000_000) break
    const data = c.match(/^data:[^;,]+;base64,(.*)$/s)
    site[p] = data ? { b: data[1] } : { t: c }
  }
  let n = 0
  for (const page of pagesOf(files)) {
    const dir = page.includes('/') ? page.slice(0, page.lastIndexOf('/') + 1) : ''
    let html = String(files[page].content || '')
    for (const m of [...html.matchAll(/<script\b([^>]*?)\bsrc=["']([^"']+)["']([^>]*)>\s*<\/script>/gi)]) {
      const [tag, before, src, after] = m
      if (/^(https?:|\/\/|data:)/i.test(src)) continue
      const clean = src.split(/[?#]/)[0]
      const at = clean.startsWith('/') ? clean.slice(1) : path.posix.normalize(dir + clean)
      const found = [at, `${dir}${clean.replace(/^\//, '')}`, `src/${clean.replace(/^\//, '')}`].find((x) => files[x])
      if (!found) continue
      const module = /type=["']module["']/i.test(before + after)
      if (!JSX.test(found) && !(module && /^\s*import\s[^'"]*["'][^./h]/m.test(String(files[found].content || '')))) continue
      try {
        const name = `__bundle${n++}.js`
        site[dir + name] = { t: await bundle(files, found) }
        html = html.replace(tag, () => `<script type="module" src="${name}"></script>`)
      } catch (e) {
        errors.push(`Build error in ${found}: ${String(e.errors?.map((x) => x.text).join('; ') || e.message).slice(0, 300)}`)
      }
    }
    // no favicon request, so a missing one is never reported as an error
    html = html.includes('</head>') && !/rel=["'][^"']*icon/i.test(html) ? html.replace('</head>', '<link rel="icon" href="data:,"></head>') : html
    site[page] = { t: html }
  }
  return { site, errors }
}

const SERIOUS = /^(SIDEWAYS SCROLL|OFF SCREEN|OVERLAP|CUT OFF|BROKEN PICTURES|BLANK PAGE|NO VIEWPORT)/
/** Splits the browser's report into what must be fixed and what is only a tip. */
export function readReport(report, where) {
  const serious = [], minor = []
  let section = ''
  for (const line of String(report || '').split('\n')) {
    if (/^(LAYOUT|BROWSER ERRORS|FAILED FILES|BLOCKED)/.test(line)) { section = line.split(' ')[0]; continue }
    if (!line.startsWith('- ')) continue
    const text = `${where}: ${line.slice(2)}`
    if (section === 'LAYOUT') (SERIOUS.test(line.slice(2)) ? serious : minor).push(text)
    else serious.push(text)
  }
  return { serious, minor }
}

const twice = async (fn) => { try { return await fn() } catch { return fn() } } // the free browser service can be asleep the first time

export async function checkProject({ files, signedIn, review, task }) {
  const out = { available: false, reason: '', serious: [], minor: [], seen: [], looked: false, shots: [] }
  const pages = pagesOf(files)
  if (!pages.length) return { ...out, reason: 'there is no HTML page in this project to preview' }
  const build = checkBuild(files)
  if (/^Found/.test(build)) out.serious.push(...build.split('\n').slice(1).map((l) => l.replace(/^- /, '')))
  if (!hasBrowser()) return { ...out, reason: 'the screenshot service is not set up on the server (ION_TOOLS_URL and ION_TOOLS_KEY)' }
  if (!signedIn) return { ...out, reason: 'you need to be signed in for screenshots' }

  const { site, errors } = await siteFiles(files)
  out.serious.push(...errors)
  const name = (p) => (p === pages[0] ? 'Home' : p.split('/').pop().replace(/\.html?$/i, ''))
  const plan = [{ page: pages[0], device: 'desktop', label: 'Home · computer' }, { page: pages[0], device: 'mobile', label: 'Home · phone' }, ...pages.slice(1, 5).map((p) => ({ page: p, device: 'desktop', label: `${name(p)} · computer` }))]
  for (const s of plan) {
    try {
      const r = await twice(() => browserJson('/preview', { files: site, entry: s.page, device: s.device, full: 'yes' }))
      out.available = true
      const found = readReport(r.report, s.label)
      out.serious.push(...found.serious)
      out.minor.push(...found.minor)
      if (r.image) out.shots.push({ label: s.label, src: `data:image/jpeg;base64,${r.image}` })
    } catch (e) {
      if (!out.shots.length) return { ...out, reason: `the screenshot service did not answer (${String(e.message).slice(0, 120)})` }
      out.serious.push(`${s.label}: could not be previewed (${String(e.message).slice(0, 100)})`)
    }
  }
  // the same fault on computer and phone is one fault
  const once = new Set()
  out.serious = out.serious.filter((t) => {
    const key = t.replace(/^[^:]*· (computer|phone): /, '').replace(/\d+/g, '#')
    return !once.has(key) && once.add(key)
  }).slice(0, 20)

  // look at the pictures too: some problems only an eye can see
  if (review && !out.serious.length) {
    try {
      const said = String(await review(out.shots.slice(0, 2), task) || '').trim()
      if (said) {
        out.looked = true
        out.seen = said.split('\n').filter((l) => /^\s*[-•]/.test(l)).map((l) => l.replace(/^\s*[-•]\s*/, '').slice(0, 200)).slice(0, 5)
      }
    } catch (e) { console.error('Screenshot review failed:', e.message) }
  }
  return out
}

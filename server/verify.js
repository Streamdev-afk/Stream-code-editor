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

const COMMENTS = /\/\*[\s\S]*?\*\/|<!--[\s\S]*?-->/g
/** Missing or empty styling: the browser reports no error for it, so look for it in the files. */
export function styleProblems(files) {
  const out = []
  const paths = Object.keys(files).filter((p) => !SKIP.test(p))
  const text = (p) => String(files[p]?.content ?? '')
  const sheets = paths.filter((p) => /\.(css|scss)$/i.test(p))
  const empty = sheets.filter((p) => !text(p).replace(COMMENTS, '').replace(/^\s*\/\/.*$/gm, '').trim())
  for (const p of empty) out.push(`${p} has no styles in it at all (only a comment or blank space). Write the styles the pages need.`)
  const scripts = paths.filter((p) => /\.(js|jsx|ts|tsx|mjs)$/i.test(p))
  for (const page of pagesOf(files)) {
    const html = text(page).replace(/<!--[\s\S]*?-->/g, '')
    const dir = page.includes('/') ? page.slice(0, page.lastIndexOf('/') + 1) : ''
    const links = [...html.matchAll(/<link\b[^>]*>/gi)].map((m) => m[0]).filter((t) => /rel=["']?stylesheet/i.test(t)).map((t) => t.match(/href=["']([^"']+)["']/i)?.[1]).filter(Boolean)
    for (const href of links) {
      if (/^(https?:|\/\/|data:)/i.test(href)) continue
      const clean = href.split(/[?#]/)[0].replace(/^\//, '')
      if (![path.posix.normalize(dir + clean), clean, `public/${clean}`].some((x) => files[x])) out.push(`${page} links the stylesheet ${href}, which is not in the project.`)
    }
    const styled = links.length || /<style\b|\sstyle=|tailwind|<script\b[^>]*type=["']module["']/i.test(html) || /<script\b[^>]*src=["'][^"']*\.(jsx|tsx|ts)["']/i.test(html)
    const imported = (css) => scripts.some((s) => text(s).includes(css.split('/').pop()))
    const unused = sheets.filter((c) => !empty.includes(c) && !imported(c))
    if (!styled && unused.length && (html.match(/<(div|section|nav|header|main|form|table|button)\b/gi) || []).length > 2) out.push(`${page} loads no CSS at all, although the project has ${unused[0]}. Link it in the head.`)
  }
  return out
}

// words people use for a screen that may live inside one page (reached by clicking it)
const VIEWS = /\b(dashboard|settings|profile|pricing|log ?in|sign ?up|cart|checkout|admin|contact|about|services|products|shop|menu|blog|gallery|portfolio|reports|analytics|account|orders|messages|inbox|calendar|faq|features)\b/gi
const stem = (p) => p.split('/').pop().replace(/\.[^.]+$/, '').toLowerCase()

/** Which pages the pictures should show: the ones asked about, else the ones changed. null = no particular one. */
export function focusOf(files, pages, task, changed = []) {
  const ask = String(task || '').toLowerCase()
  if (/\b(all|every|each) (the |of the )?(pages?|screens?)\b|\b(whole|entire) (site|website|app)\b/.test(ask)) return null
  const pageName = (p) => (p === pages[0] ? 'home' : /^index$/.test(stem(p)) ? p.split('/').slice(-2)[0].toLowerCase() : stem(p))
  const said = (w) => new RegExp(`\\b${w.replace(/[^a-z0-9]+/g, '[\\s_-]?')}\\b`, 'i').test(ask)
  const named = pages.filter((p) => p !== pages[0] && said(pageName(p)))
  if (/\b(home ?page|landing ?page|home screen)\b/.test(ask)) named.unshift(pages[0])
  if (named.length) return { pages: named.slice(0, 3) }
  // a screen named in the request that has no file of its own: click to it
  const view = [...ask.matchAll(VIEWS)].map((m) => m[1]).find((v) => Object.entries(files).some(([p, f]) => !SKIP.test(p) && /\.(html|jsx|tsx|js|vue|svelte)$/i.test(p) && new RegExp(`>\\s*${v}\\s*<|['"\`]${v}['"\`]`, 'i').test(String(f?.content || ''))))
  if (view) return { pages: [pages[0]], view }
  const html = changed.filter((p) => pages.includes(p))
  if (html.length) return { pages: html.slice(0, 3) }
  const assets = changed.filter((p) => /\.(css|js|mjs)$/i.test(p))
  const users = pages.filter((p) => assets.some((a) => String(files[p]?.content || '').includes(a.split('/').pop())))
  // one shared by every page says nothing about which page was meant
  if (users.length && (users.length < pages.length || pages.length === 1)) return { pages: users.slice(0, 3) }
  const sameName = pages.filter((p) => changed.some((c) => stem(c) === pageName(p)))
  return sameName.length ? { pages: sameName.slice(0, 3) } : null
}

export async function checkProject({ files, signedIn, review, task, changed = [] }) {
  const out = { available: false, reason: '', serious: [], minor: [], seen: [], looked: false, shots: [] }
  const pages = pagesOf(files)
  if (!pages.length) return { ...out, reason: 'there is no HTML page in this project to preview' }
  const build = checkBuild(files)
  if (/^Found/.test(build)) out.serious.push(...build.split('\n').slice(1).map((l) => l.replace(/^- /, '')))
  out.serious.push(...styleProblems(files))
  if (!hasBrowser()) return { ...out, reason: 'the screenshot service is not set up on the server (ION_TOOLS_URL and ION_TOOLS_KEY)' }
  if (!signedIn) return { ...out, reason: 'you need to be signed in for screenshots' }

  const { site, errors } = await siteFiles(files)
  out.serious.push(...errors)
  const name = (p) => (p === pages[0] ? 'Home' : p.split('/').pop().replace(/\.html?$/i, '').replace(/^./, (c) => c.toUpperCase()))
  const all = [{ page: pages[0], device: 'desktop', label: 'Home · computer' }, { page: pages[0], device: 'mobile', label: 'Home · phone' }, ...pages.slice(1, 5).map((p) => ({ page: p, device: 'desktop', label: `${name(p)} · computer` }))]
  // Only the asked-for or changed screens are photographed for the chat; the others are still checked for errors.
  const focus = focusOf(files, pages, task, changed)
  let plan = all.map((s) => ({ ...s, post: true }))
  if (focus) {
    const view = focus.view && focus.view.replace(/\b\w/, (c) => c.toUpperCase())
    const steps = focus.view ? [{ do: 'click', selector: `text=${focus.view}` }, { do: 'wait', ms: 700 }] : undefined
    const wanted = focus.pages.flatMap((p) => ['desktop', 'mobile'].map((device) => ({ page: p, device, steps, post: true, label: `${view || name(p)} · ${device === 'mobile' ? 'phone' : 'computer'}` })))
    plan = [...wanted, ...all.filter((s) => steps || !wanted.some((w) => w.page === s.page && w.device === s.device)).map((s) => ({ ...s, post: false }))]
  }
  for (const s of plan) {
    try {
      const r = await twice(() => browserJson('/preview', { files: site, entry: s.page, device: s.device, full: 'yes', ...(s.steps ? { steps: s.steps } : {}) }))
      out.available = true
      const found = readReport(r.report, s.label)
      out.serious.push(...found.serious)
      out.minor.push(...found.minor)
      // if the click did not work this is not the screen that was asked for, so say so instead of posting it
      const missed = s.steps && (r.steps || []).some((l) => /^FAILED click/.test(l))
      if (missed) out.minor.push(`${s.label}: could not open that screen by clicking it`)
      if (r.image && s.post && !missed) out.shots.push({ label: s.label, src: `data:image/jpeg;base64,${r.image}` })
    } catch (e) {
      if (!out.available) return { ...out, reason: `the screenshot service did not answer (${String(e.message).slice(0, 120)})` }
      out.serious.push(`${s.label}: could not be previewed (${String(e.message).slice(0, 100)})`)
    }
  }
  if (focus?.view && !out.shots.length) out.reason = `I could not open the ${focus.view} screen in the preview (it may need a sign-in or a different click)`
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

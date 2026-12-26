// Turns what the AI is really doing (the text it streams and the commands it runs) into plain words.

const SECTION = /<(header|nav|main|section|footer|form|aside|dialog|table|canvas)\b([^>]*)>/gi
const attr = (s, n) => s.match(new RegExp(`\\b${n}\\s*=\\s*["']([^"']+)["']`, 'i'))?.[1]
const tidy = (s) => String(s || '').replace(/[-_]+/g, ' ').trim().slice(0, 48)
const TAGS = { header: 'the page header', nav: 'the navigation bar', main: 'the main content', footer: 'the footer', form: 'a form', aside: 'a side panel', dialog: 'a pop-up window', table: 'a table', canvas: 'a drawing area' }

/** Plain-word list of the parts found in a piece of code, in the order they were written. */
export function landmarks(path, code) {
  const found = []
  const add = (at, text) => found.push({ at, text })
  const each = (re, fn) => { for (const m of String(code || '').matchAll(re)) fn(m) }
  const ext = String(path).split('.').pop().toLowerCase()
  if (['html', 'htm', 'jsx', 'tsx', 'vue', 'svelte'].includes(ext)) {
    each(/<title>([^<]+)<\/title>/gi, (m) => add(m.index, `Named the page “${m[1].trim().slice(0, 60)}”`))
    each(SECTION, (m) => {
      const tag = m[1].toLowerCase()
      const label = tidy(attr(m[2], 'id') || attr(m[2], 'class(?:Name)?')?.split(/\s+/)[0])
      add(m.index, tag === 'section' ? `Adding the ${label || 'next'} section` : `Adding ${TAGS[tag]}`)
    })
    each(/<h([1-3])[^>]*>([^<{]{3,70})<\/h\1>/gi, (m) => add(m.index, `Writing the heading “${m[2].trim()}”`))
  }
  if (['css', 'scss', 'html', 'htm'].includes(ext)) {
    each(/:root\s*\{/g, (m) => add(m.index, 'Choosing the colours and fonts'))
    each(/\/\*\s*([^*]{3,60}?)\s*\*\//g, (m) => add(m.index, `Styling: ${tidy(m[1].replace(/[=*]+/g, ''))}`))
    each(/@media[^{]*max-width\s*:\s*(\d+px)/g, (m) => add(m.index, `Fitting the layout to screens under ${m[1]}`))
    each(/@keyframes\s+([\w-]+)/g, (m) => add(m.index, `Creating the “${tidy(m[1])}” animation`))
  }
  if (['js', 'jsx', 'ts', 'tsx', 'mjs', 'html', 'htm'].includes(ext)) {
    each(/(?:function\s+([A-Za-z_]\w+)|const\s+([A-Za-z_]\w+)\s*=\s*(?:async\s*)?\([^)\n]*\)\s*=>)/g, (m) => add(m.index, `Writing the ${m[1] || m[2]} function`))
    each(/addEventListener\(\s*['"](\w+)['"]/g, (m) => add(m.index, `Making it respond to ${m[1]}`))
    each(/\bfetch\(/g, (m) => add(m.index, 'Loading data'))
    each(/localStorage\./g, (m) => add(m.index, 'Saving choices in the browser'))
  }
  if (['py'].includes(ext)) each(/^\s*(?:def|class)\s+(\w+)/gm, (m) => add(m.index, `Writing ${m[1]}`))
  return [...new Set(found.sort((a, b) => a.at - b.at).map((f) => f.text))].slice(0, 30)
}

/** Files written so far in a reply that is still arriving. */
export function streamingFiles(full) {
  const re = /<<<FILE[ \t]+([^\r\n>]+?)[ \t]*>>>\r?\n?([\s\S]*?)(<<<END>>>|(?=<<<FILE)|$)/g
  return [...String(full || '').matchAll(re)].map((m) => ({ path: m[1].trim().replace(/^\.?\//, ''), code: m[2], done: m[3] === '<<<END>>>' }))
}

/** A read-only terminal command in everyday words. */
export function describeCommand(cmd) {
  const c = String(cmd || '').trim()
  const file = c.split(/\s+/).pop()?.replace(/['"]/g, '')
  const range = c.match(/^sed -n\s+['"]?(\d+),(\d+)p/)
  if (range) return `Reading lines ${range[1]} to ${range[2]} of ${file}`
  if (/^(grep|rg)\b/.test(c)) {
    const term = c.match(/["']([^"']+)["']/)?.[1]
    return term ? `Searching the project for “${term.slice(0, 40)}”` : 'Searching the project'
  }
  if (/^(cat|head|tail)\b/.test(c)) return `Reading ${file}`
  if (/^(ls|find|tree)\b/.test(c)) return 'Looking through the file list'
  if (/^wc\b/.test(c)) return `Checking how long ${file} is`
  return 'Looking at your files'
}

export const lineCount = (s) => (s ? String(s).split('\n').length : 0)

/** "142 lines" for a new file, "+12 −3 lines" for a changed one. */
export function changeSize(before, after) {
  if (after == null) return 'removed'
  if (before == null) return `${lineCount(after)} lines`
  const left = new Map()
  for (const l of before.split('\n')) left.set(l, (left.get(l) || 0) + 1)
  let added = 0
  for (const l of after.split('\n')) { const n = left.get(l); if (n) left.set(l, n - 1); else added++ }
  const removed = [...left.values()].reduce((a, b) => a + b, 0)
  return `+${added} −${removed} lines`
}

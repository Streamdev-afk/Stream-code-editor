// What the app itself does after the AI builds something: preview it in a real browser, fix what is
// broken, preview again, then hand back pictures of the finished result. Used by both editor modes.
import { checkProject, streamAgent } from './ai'
import { describeCommand } from './worklog'
import { guardOps } from './ops'

// a bare hello or thanks needs no tools; everything else lets the AI decide
export const HELLO = /^\s*(hi|hello|hey|yo|thanks|thank you|ok|okay|nice|cool|good (morning|afternoon|evening))[\s!.,]*$/i

// files that change how a page looks or runs, so the result should be previewed
export const VISUAL = /\.(html?|css|jsx?|tsx?|mjs|vue|svelte|svg)$/i
export const hasPage = (files) => Object.keys(files || {}).some((p) => /\.html?$/i.test(p))
const SHOT_ASK = /\b(screen ?shots?|preview it|show me (the |my )?(site|website|page|app|design)|how (does )?(it|the (site|website|page|app)) looks?|send (me )?(a |the )?(pictures?|photos?|images?) of (the |my )?(site|website|page|app|dashboard|home ?page))\b/i
// asking only to see it (and not a page on the web): preview, fix what is broken, send the pictures
export const shotOnly = (p) => SHOT_ASK.test(p) && !/\b(create|build|add|change|edit|update|remove|delete|rename|implement|redesign|write|fix|restyle|make (the|it|my|this))\b/i.test(p) && !/https?:|www\.|\w\.(com|org|net|io|ng|app|dev)\b/i.test(p)

/** The line under a reply: only when something is missing or still wrong. */
export function noteText(c) {
  if (!c) return ''
  if (!c.shots) return `No screenshot was taken${c.reason ? `: ${c.reason}` : ''}.`
  return c.left?.length ? `Still not right: ${c.left.slice(0, 3).join(' | ')}${c.left.length > 3 ? ` and ${c.left.length - 3} more` : ''}.` : ''
}

/** The full account of the preview, told to the model so it cannot claim otherwise. */
export function checkText(c) {
  const bits = []
  if (c.shots) bits.push(`Previewed in a real browser and posted ${c.shots} screenshot${c.shots === 1 ? '' : 's'}`)
  else bits.push(`No screenshot was taken${c.reason ? `: ${c.reason}` : ''}`)
  if (c.fixed) bits.push(`fixed ${c.fixed} problem${c.fixed === 1 ? '' : 's'} it found`)
  if (c.left?.length) bits.push(`still there: ${c.left.slice(0, 3).join(' | ')}${c.left.length > 3 ? ` and ${c.left.length - 3} more` : ''}`)
  else if (c.shots) bits.push(c.looked ? 'no serious problem seen' : 'no errors found by the automatic check (the AI did not view the pictures)')
  return `${bits.join(' · ')}.`
}

// told to the model with the history, so it cannot contradict what was done
const record = (m) => {
  const parts = [
    m.changed?.length ? `files changed: ${m.changed.map((c) => c.path).join(', ')}` : 'no files changed',
    `screenshots posted in the chat: ${m.shots?.length ? `${m.shots.length} (${m.shots.map((s) => s.label).join(', ')})` : 'none'}`,
    m.check ? checkText(m.check) : '',
  ].filter(Boolean)
  return `[App record: ${parts.join('; ')}]`
}
export const withRecord = (list) => list.map((m) => (m.role === 'assistant' ? { ...m, text: `${m.text || ''}\n${record(m)}` } : m))
export const noRecord = (t) => String(t || '').replace(/\[App record[^\n]*\]/g, '').trim()

/**
 * The AI tried to empty a file. Ask it once to make the same change properly.
 * Returns the safe replacement operations and whatever is still refused.
 */
export async function redoWiped({ blocked, files, prompt, settings, now, writing }) {
  try {
    now?.('That edit would have emptied a file, redoing it properly')
    const res = await streamAgent({
      prompt: `For the request "${String(prompt).slice(0, 600)}" your edit was refused:\n${blocked.map((b) => `- ${b.path}: ${b.why}`).join('\n')}\nThe file is unchanged. Make the intended change now with edit_file (exact find and replace). Keep all existing code that the request did not ask you to remove, and never write a comment in place of code.`,
      files, activeFile: null, history: [], model: settings.model, thinking: settings.thinking || 'medium', behavior: settings.behavior || 'friendly', images: [], studio: true,
    }, (_c, full) => { const w = writing?.(full); if (w) now?.(w) }, (cmd) => now?.(describeCommand(cmd)))
    const wanted = new Set(blocked.map((b) => b.path))
    return guardOps(files, (res.operations || []).filter((o) => wanted.has(o?.path) && o.type !== 'delete_file'))
  } catch { return { good: [], blocked } }
}

/**
 * files: the project, changed in place by apply(ops) (which returns how many operations it applied).
 * Returns { check, images } or null when nothing could be checked.
 */
export async function previewAndFix({ prompt, files, settings, apply, now, note, writing, changed = [], stopped = () => false }) {
  const touched = new Set(changed) // what was worked on, so the pictures are of that
  let result = null, looks = 0, left = []
  const tried = new Set() // problems a fix was made for
  for (let round = 0; !stopped(); round++) {
    now(round ? 'Previewing again after the fix' : 'Previewing it in a real browser')
    try { result = await checkProject({ files, task: prompt, changed: [...touched] }) } catch (e) { result = { available: false, reason: String(e?.message || e).slice(0, 160), serious: [], seen: [], shots: [] } }
    // what the eye finds gets one round of fixing; errors and broken layout get up to three
    const seen = looks < 1 ? result.seen || [] : []
    left = [...(result.serious || []), ...(result.seen || [])]
    const problems = [...(result.serious || []), ...seen]
    if (result.available) note(problems.length ? 'warn' : 'preview', problems.length ? `The preview showed ${problems.length} problem${problems.length === 1 ? '' : 's'}` : 'Previewed it: nothing serious is broken', problems.join('\n') || undefined)
    if (!problems.length || round >= 3) break
    if (seen.length) looks++
    now('Fixing what the preview showed')
    let applied = 0
    try {
      const res = await streamAgent({
        prompt: `You built this for the request: "${String(prompt).slice(0, 600)}". A real browser preview of it found these problems:\n${problems.map((p) => `- ${p}`).join('\n')}\nFix all of them now with the smallest correct changes. Do not ask anything and do not change anything else.`,
        files, activeFile: null, history: [], model: settings.model, thinking: settings.thinking || 'medium', behavior: settings.behavior || 'friendly', images: [], studio: true,
      }, (_c, full) => { const w = writing?.(full); if (w) now(w) }, (cmd) => now(describeCommand(cmd)))
      const { good, blocked } = guardOps(files, res.operations)
      if (blocked.length) note('warn', `Kept ${blocked.map((b) => b.path).join(', ')} as it was`, blocked.map((b) => `${b.path}: ${b.why}`).join('\n'))
      applied = await apply(good)
      good.forEach((o) => touched.add(o.newPath || o.path))
    } catch (e) { note('warn', 'The fix did not go through', String(e?.message || e).slice(0, 200)); break }
    if (!applied) break
    problems.forEach((p) => tried.add(p))
  }
  if (!result) return null
  now('Sending the screenshots')
  const images = result.shots || []
  return { images, check: { shots: images.length, fixed: [...tried].filter((p) => !left.includes(p)).length, left, looked: !!result.looked, reason: result.reason || '' } }
}

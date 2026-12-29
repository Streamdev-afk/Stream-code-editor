import { useState, useRef, useEffect } from 'react'
import MonacoEditor from '@monaco-editor/react'
import Icon from './Icon'
import RichText from './RichText'
import ModelSwitcher from './ModelSwitcher'
import ThinkingSwitcher from './ThinkingSwitcher'
import Steps, { segments } from './Steps'
import Shots from './Shots'
import { saveShots } from '../lib/shots'
import AskModal, { normalizeAsk } from './AskModal'
import { useAuth } from '../lib/auth'
import { landmarks, streamingFiles, describeCommand, changeSize, lineCount } from '../lib/worklog'
import { planTask, streamAgent, executeStep, summarizeChanges, gatherTools, checkProject } from '../lib/ai'
import { resolveOp, remapOps } from '../lib/ops'
import { getLanguageFromPath } from '../lib/fs'
import { THEMES } from '../lib/settings'
import { fileToDataUrl } from '../lib/image'
import { getWeb, setWeb } from '../lib/web'
import '../cowork.css'

// ---------------------------------------------------------------------------
// Chats mode: tell the AI what to do, it works in steps on the files of the
// project folder. The code editor is the other mode; both use the same files.
// ---------------------------------------------------------------------------

const MODE_KEY = 'ion-app-mode'
export const loadMode = () => { try { return localStorage.getItem(MODE_KEY) === 'chat' ? 'chat' : 'code' } catch { return 'code' } }
export const saveMode = (m) => { try { localStorage.setItem(MODE_KEY, m) } catch { /* ignore */ } }

/** The liquid pill that switches between the two modes. Used in both modes. */
export function ModeSwitch({ mode, onChange }) {
  const items = [['chat', 'Chats'], ['code', 'Code']]
  const idx = Math.max(0, items.findIndex(([k]) => k === mode))
  return (
    <div className="cw-mode" role="tablist" aria-label="Mode">
      <span className="cw-mode-glow" style={{ transform: `translateX(${idx * 100}%)` }} />
      {items.map(([k, label]) => (
        <button key={k} role="tab" aria-selected={mode === k} className={mode === k ? 'on' : ''} onClick={() => mode !== k && onChange(k)}>
          {label}
        </button>
      ))}
    </div>
  )
}

const QUICK = [
  { icon: 'file', title: 'Build a website', text: 'Build a clean, modern landing page for a coffee shop with a menu section and a contact form.' },
  { icon: 'bolt', title: 'Add a feature', text: 'Look at my project and add a dark mode toggle that remembers the choice.' },
  { icon: 'warn', title: 'Fix a problem', text: 'Read my project, find anything that looks broken, and fix it.' },
  { icon: 'chat', title: 'Explain my project', text: 'Explain what my project does and how the files fit together, in simple words.' },
]

// small talk / questions with no file work: answer directly, no plan
const CASUAL = /^(?!.*\b(create|make|build|add|fix|change|edit|update|write|remove|delete|rename|implement|refactor|generate|design|style|convert|move|replace|install|run)\b)[\s\S]{0,160}$/i

// a bare hello or thanks needs no tools; everything else lets the AI decide
const HELLO = /^\s*(hi|hello|hey|yo|thanks|thank you|ok|okay|nice|cool|good (morning|afternoon|evening))[\s!.,]*$/i

// files that change how a page looks or runs, so the result should be previewed
const VISUAL = /\.(html?|css|jsx?|tsx?|mjs|vue|svelte|svg)$/i
const hasPage = (files) => Object.keys(files || {}).some((p) => /\.html?$/i.test(p))
const SHOT_ASK = /\b(screen ?shots?|preview it|show me (the |my )?(site|website|page|app|design)|how (does )?(it|the (site|website|page|app)) looks?)\b/i
// asking only to see it (and not a page on the web): preview, fix what is broken, send the pictures
const shotOnly = (p) => SHOT_ASK.test(p) && !/\b(create|build|add|change|edit|update|remove|delete|rename|implement|redesign|write)\b/i.test(p) && !/https?:|www\.|\w\.(com|org|net|io|ng|app|dev)\b/i.test(p)

/** What really happened in a reply, written by the app (never by the model). */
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
const withRecord = (list) => list.map((m) => (m.role === 'assistant' ? { ...m, text: `${m.text || ''}\n${record(m)}` } : m))
const noRecord = (t) => String(t || '').replace(/\[App record[^\n]*\]/g, '').trim()

const greeting = () => {
  const h = new Date().getHours()
  return h < 5 ? 'Still up' : h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening'
}

// a job keeps running even if this screen is redrawn, so remember it outside the component
const LIVE = new Set()
const ABORT = { stop: false }
const PLANS = {} // message id -> { plan, prompt, current, changed }

// what the AI is writing right now, read from the text as it streams in
const writingNow = (full) => {
  const tail = full.slice(-6000)
  const blocks = [...tail.matchAll(/<<<FILE[ \t]+([^\r\n>]+?)[ \t]*>>>/g)]
  const paths = blocks.length ? blocks : [...tail.matchAll(/"path"\s*:\s*"([^"]+)"/g)]
  return paths.length ? `Writing ${paths[paths.length - 1][1]}` : 'Writing the code'
}

const KIND = { create_file: 'created', write_file: 'rewrote', edit_file: 'edited', delete_file: 'deleted', rename_file: 'edited' }
const actItems = (ops, before, after) => ops.map((o) => {
  const path = o.newPath || o.path
  const content = after[path]?.content
  const parts = o.type === 'delete_file' ? [] : landmarks(path, content)
  return {
    kind: KIND[o.type] || 'edited',
    title: `${opLabel(o.type)} ${path}`,
    note: changeSize(before[o.path], o.type === 'delete_file' ? null : content),
    detail: parts.length ? `What is in it:\n${parts.map((t) => `• ${t.replace(/^(Adding|Writing|Creating|Styling:|Making it|Choosing|Fitting|Loading|Saving|Named)\b/, '$1')}`).join('\n')}` : (content ? content.split('\n').slice(0, 12).join('\n') : ''),
  }
})

const opLabel = (t) => (t === 'delete_file' ? 'Deleted' : t === 'edit_file' ? 'Edited' : t === 'rename_file' ? 'Renamed' : t === 'create_file' ? 'Created' : 'Wrote')

function Menu({ open, onClose, className = '', children }) {
  const ref = useRef(null)
  useEffect(() => {
    if (!open) return undefined
    const down = (e) => { if (!ref.current?.parentElement?.contains(e.target)) onClose() }
    const key = (e) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('mousedown', down)
    window.addEventListener('keydown', key)
    return () => { window.removeEventListener('mousedown', down); window.removeEventListener('keydown', key) }
  }, [open, onClose])
  return open ? <div ref={ref} className={`cw-menu ${className}`} onClick={onClose}>{children}</div> : null
}

/** A read-only look at one file, styled like the editor. */
function Peek({ path, file, light, onClose, onEdit }) {
  return (
    <aside className="cw-peek">
      <header>
        <span className="cw-peek-tab"><Icon name="file" size={13} />{path.split('/').pop()}</span>
        <span className="cw-peek-path">{path}</span>
        <span className="cw-grow" />
        {file && <button className="cw-link" onClick={onEdit}>Open in editor</button>}
        <button className="cw-icon" onClick={onClose} title="Close"><Icon name="close" size={15} /></button>
      </header>
      <div className="cw-peek-body">
        {file ? (
          <MonacoEditor
            height="100%"
            path={`peek/${path}`}
            language={getLanguageFromPath(path)}
            value={file.content || ''}
            theme={light ? 'vs' : 'vs-dark'}
            options={{ readOnly: true, domReadOnly: true, contextmenu: false, minimap: { enabled: false }, fontSize: 13, scrollBeyondLastLine: false, wordWrap: 'on', automaticLayout: true, renderLineHighlight: 'none', occurrencesHighlight: 'off', selectionHighlight: false, links: false, hover: { enabled: false } }}
          />
        ) : <div className="cw-none">This file was deleted.</div>}
      </div>
    </aside>
  )
}

export default function CoworkMode({
  sessions, activeId, onSelect, onNew, onDelete, onRename,
  files, setFiles, messages, setMessages, projectTitle,
  settings, setSettings, onSettings, onUpgrade, onLogin, user, planName,
  diskFolder, onChooseFolder, onSaveFile, onOpenFile, onMode, pushHistory,
}) {
  const { signOut } = useAuth()
  const [input, setInput] = useState('')
  const [images, setImages] = useState([])
  const [, setTick] = useState(0)
  const redraw = () => setTick((n) => n + 1)
  const running = LIVE.size > 0
  const [search, setSearch] = useState('')
  const [searchOpen, setSearchOpen] = useState(false)
  const [webOn, setWebOn] = useState(getWeb())
  const [navOpen, setNavOpen] = useState(false)
  const read = (k) => { try { return localStorage.getItem(k) === '1' } catch { return false } }
  const [light, setLight] = useState(() => read('ion-cw-light'))
  const [folded, setFolded] = useState(() => read('ion-cw-folded'))
  const [pillGone, setPillGone] = useState(() => read('ion-cw-pill'))
  const [menu, setMenu] = useState(null) // 'app' | 'title' | 'account' | 'plus' | 'sort'
  const [recentOrder, setRecentOrder] = useState('new')
  const [showFiles, setShowFiles] = useState(false)
  const [peek, setPeek] = useState(null)
  const [renaming, setRenaming] = useState(null)
  const [ask, setAsk] = useState(null) // { question, options, multi, id, prompt, imgs }
  const [listening, setListening] = useState(false)
  const nav = useRef({ back: [], fwd: [] })
  const taRef = useRef(null)
  const endRef = useRef(null)
  const fileRef = useRef(null)
  const recRef = useRef(null)
  const filesRef = useRef(files)
  filesRef.current = files

  const meta = user?.user_metadata || {}
  const fullName = meta.full_name || meta.name || meta.user_name || user?.email?.split('@')[0] || ''
  const name = String(fullName).split(' ')[0]
  const avatar = meta.avatar_url || meta.picture || ''

  // the editor chat starts every session with its own hello; this screen has its own home instead
  const all = (messages || []).filter((m) => !m._status)
  const firstAsk = all.findIndex((m) => m.role === 'user')
  const thread = firstAsk < 0 ? [] : all.slice(firstAsk)
  const empty = thread.length === 0
  const last = thread[thread.length - 1]

  const keep = (k, v) => { try { localStorage.setItem(k, v ? '1' : '0') } catch { /* ignore */ } }
  useEffect(() => { keep('ion-cw-light', light) }, [light])
  useEffect(() => { keep('ion-cw-folded', folded) }, [folded])
  useEffect(() => { setPeek(null); setAsk(null) }, [activeId])
  useEffect(() => { endRef.current?.scrollIntoView({ block: 'end' }) }, [thread.length, last?.events?.length, last?.now, last?.text, last?.phase])
  useEffect(() => {
    const ta = taRef.current
    if (!ta) return
    ta.style.height = '0px'
    ta.style.height = Math.min(220, ta.scrollHeight) + 'px'
  }, [input, empty])
  useEffect(() => () => { try { recRef.current?.stop() } catch { /* ignore */ } }, [])

  // ---- moving between chats ----
  const go = (id) => {
    if (running || id === activeId) return
    nav.current.back.push(activeId); nav.current.fwd = []
    onSelect(id); setNavOpen(false)
  }
  const step = (from, to) => {
    if (running) return
    const exists = new Set((sessions || []).map((s) => s.id))
    let id = from.pop()
    while (id && !exists.has(id)) id = from.pop()
    if (!id) return
    to.push(activeId); onSelect(id); redraw()
  }
  const newChat = () => { if (running) return; nav.current.back.push(activeId); onNew(); setInput(''); setNavOpen(false) }

  const patchAssistant = (id, patch) => {
    setMessages((m) => m.map((x) => (x.id === id ? { ...x, ...(typeof patch === 'function' ? patch(x) : patch) } : x)))
  }
  const addEvent = (id, ev) => patchAssistant(id, (x) => ({ events: [...(x.events || []), ev] }))
  const patchStep = (id, stepId, patch) => {
    patchAssistant(id, (x) => ({ steps: (x.steps || []).map((s) => (s.id === stepId ? { ...s, ...patch } : s)) }))
  }
  // one line in a step's own log; the same thing is never listed twice
  const logger = (id, stepId) => {
    const seen = new Set()
    return (text, extra = {}) => {
      const key = extra.key || text + (extra.detail || '')
      if (seen.has(key) || seen.size >= 80) return
      seen.add(key)
      patchAssistant(id, (x) => ({ steps: (x.steps || []).map((s) => (s.id === stepId ? { ...s, log: [...(s.log || []), { text, detail: extra.detail, kind: extra.kind, what: extra.what }] } : s)) }))
    }
  }

  // follow the code as it arrives and note each file and each part of it
  const watch = (log, now) => {
    let last = 0
    return (full) => {
      if (Date.now() - last < 350) return
      last = Date.now()
      const files = streamingFiles(full)
      for (const f of files) {
        log(`Started writing ${f.path}`, { kind: 'file', key: `file:${f.path}` })
        for (const part of landmarks(f.path, f.code)) log(part, { key: `${f.path}:${part}` })
        if (f.done) log(`Finished writing ${f.path}`, { detail: `${lineCount(f.code)} lines`, key: `done:${f.path}` })
      }
      const open = files[files.length - 1]
      now(open && !open.done ? `Writing ${open.path} · ${Math.floor(lineCount(open.code) / 5) * 5} lines so far` : writingNow(full))
    }
  }

  // only redraw when the line actually changes, not on every letter that arrives
  const nowLine = (id) => {
    let shown = ''
    return (text) => { if (text !== shown) { shown = text; patchAssistant(id, { now: text }) } }
  }

  // write what a step produced into the project
  const applyOps = (ops, current) => {
    const written = []
    for (const op of ops) {
      if (op.type === 'create_file' || op.type === 'write_file') {
        current[op.path] = { content: op.content ?? '', language: getLanguageFromPath(op.path) }
      } else if (op.type === 'rename_file') {
        if (op.newPath && current[op.path]) { current[op.newPath] = current[op.path]; delete current[op.path] }
      } else if (op.type === 'delete_file') {
        delete current[op.path]
      } else if (op.type === 'edit_file') {
        current[op.path] = { content: resolveOp(current, op).after, language: getLanguageFromPath(op.path) }
      }
      written.push(op.type === 'rename_file' && op.newPath ? op.newPath : op.path)
    }
    return written
  }

  // and into the folder on disk, when one is linked
  const syncToDisk = async (paths, current) => {
    if (!diskFolder || !onSaveFile) return
    for (const p of new Set(paths)) {
      const c = current[p]?.content
      if (typeof c === 'string') { try { await onSaveFile(p, c) } catch { /* the project still has the file */ } }
    }
  }

  const clean = (current, ops) => remapOps(current, (Array.isArray(ops) ? ops : []).filter(
    (op) => op && typeof op.path === 'string' && op.path.trim() && (!['create_file', 'write_file'].includes(op.type) || typeof (op.content ?? '') === 'string'),
  ))

  const commit = async (id, label, ops, current, changed, log) => {
    const before = Object.fromEntries(ops.map((op) => [op.path, current[op.path]?.content]))
    pushHistory?.(label, Object.fromEntries(ops.map((op) => [op.path, current[op.path]?.content ?? null])), 'ai')
    const paths = applyOps(ops, current)
    setFiles({ ...current })
    await syncToDisk(paths, current)
    for (const o of ops) {
      const path = o.newPath || o.path
      log?.(`${o.type === 'delete_file' ? 'Removed' : 'Saved'} ${path}`, { detail: changeSize(before[o.path], o.type === 'delete_file' ? null : current[path]?.content), kind: 'ok', what: o.type === 'delete_file' ? 'removed' : before[o.path] === undefined ? 'created' : 'edited' })
    }
    if (diskFolder && paths.length) log?.(`Copied to your folder “${diskFolder.name}”`, { kind: 'ok' })
    ops.forEach((o) => changed.set(o.newPath || o.path, o.type))
    // inside a step the step's own log has this already
    if (ops.length && !log) addEvent(id, { type: 'act', items: actItems(ops, before, current) })
    return paths
  }

  const addShots = async (id, images) => {
    const saved = await saveShots(images)
    patchAssistant(id, (x) => ({ shots: [...(x.shots || []), ...saved] }))
    return saved.length
  }

  // preview the project, fix what is broken, preview again; only the finished result is photographed for the chat
  const checkAndShow = async (id, job) => {
    const { prompt, current, changed } = job
    const now = nowLine(id)
    const note = (kind, title, detail) => addEvent(id, { type: 'act', items: [{ kind, title, detail }] })
    let result = null, looks = 0, left = []
    const tried = new Set() // problems a fix was made for
    for (let round = 0; !ABORT.stop; round++) {
      now(round ? 'Previewing again after the fix' : 'Previewing it in a real browser')
      try { result = await checkProject({ files: current, task: prompt }) } catch (e) { result = { available: false, reason: String(e?.message || e).slice(0, 160), serious: [], seen: [], shots: [] } }
      // what the eye finds gets one round of fixing; errors and broken layout get up to three
      const seen = looks < 1 ? result.seen || [] : []
      left = [...(result.serious || []), ...(result.seen || [])]
      const problems = [...(result.serious || []), ...seen]
      if (result.available) note(problems.length ? 'warn' : 'preview', problems.length ? `The preview showed ${problems.length} problem${problems.length === 1 ? '' : 's'}` : 'Previewed it: nothing serious is broken', problems.join('\n') || undefined)
      if (!problems.length || round >= 3) break
      if (seen.length) looks++
      now('Fixing what the preview showed')
      let ops = []
      try {
        const res = await streamAgent({
          prompt: `You built this for the request: "${prompt.slice(0, 600)}". A real browser preview of it found these problems:\n${problems.map((p) => `- ${p}`).join('\n')}\nFix all of them now with the smallest correct changes. Do not ask anything and do not change anything else.`,
          files: current, activeFile: null, history: [], model: settings.model, thinking: settings.thinking || 'medium', behavior: settings.behavior || 'friendly', images: [], studio: true,
        }, (_c, full) => { if (/"path"|<<<FILE/.test(full)) now(writingNow(full)) }, (cmd) => now(describeCommand(cmd)))
        ops = clean(current, res.operations)
        if (ops.length) await commit(id, 'Chats: fixed what the preview showed', ops, current, changed)
      } catch (e) { note('warn', 'The fix did not go through', String(e?.message || e).slice(0, 200)); break }
      if (!ops.length) break
      problems.forEach((p) => tried.add(p))
    }
    if (!result) return
    now('Sending the screenshots')
    const shots = result.shots?.length ? await addShots(id, result.shots) : 0
    const check = { shots, fixed: [...tried].filter((p) => !left.includes(p)).length, left, looked: !!result.looked, reason: result.reason || '' }
    patchAssistant(id, { check })
    return check
  }

  const runSteps = async (id, job, steps) => {
    const { plan, prompt, current, changed } = job
    let failed = 0
    for (const s of steps) {
      if (ABORT.stop) break
      const now = nowLine(id)
      patchStep(id, s.id, { status: 'running' })
      addEvent(id, { type: 'step', stepId: s.id })
      now('Thinking about this step')
      const log = logger(id, s.id)
      const began = Date.now()
      if (s.description) log('The goal of this step', { detail: s.description })
      if (s.files?.length) log(`Files to work on: ${s.files.join(', ')}`)
      const have = Object.keys(current).filter((p) => !p.endsWith('.gitkeep'))
      log(have.length ? `Checking what is already in the project (${have.length} file${have.length === 1 ? '' : 's'})` : 'Starting from an empty project', { detail: have.slice(0, 12).join(', ') || undefined })
      now('Picking the tools for this step')
      const toolNotes = await gatherTools(
        { task: `Request: ${prompt}\nThis step: ${s.title}. ${s.description || ''}\nFiles in the project: ${have.join(', ') || 'none yet'}`, files: current, project: activeId },
        (t) => {
          if (t.status === 'running') now(t.label)
          else log(t.label, { detail: t.detail, what: 'tool', kind: t.status === 'failed' ? 'bad' : 'file', key: `tool:${t.id}` })
          if (t.images) addShots(id, t.images)
        },
      )
      now('Thinking about this step')
      log('Asked the AI to do this step and waiting for the first lines')
      const follow = watch(log, now)
      const reads = []
      try {
        const result = await executeStep(
          {
            step: s, plan, allSteps: plan.steps, files: current, activeFile: null, studio: true, toolNotes,
            model: settings.model, team: false, teamSize: 0, lane: 1, contract: plan.contract,
            thinking: settings.thinking || 'medium', originalPrompt: prompt, behavior: settings.behavior || 'friendly',
          },
          (_c, full) => follow(full),
          (cmd) => { reads.push(cmd); now(describeCommand(cmd)); log(describeCommand(cmd), { detail: cmd, what: 'command' }) },
        )
        now('Saving the changes')
        // short replies arrive in one go, so note anything the live watcher did not catch
        for (const o of result.operations || []) {
          if (typeof o?.content !== 'string') continue
          for (const part of landmarks(o.path, o.content)) log(part, { key: `${o.path}:${part}` })
        }
        const notes = String(result.explanation || '').trim()
        if (notes.length > 3) log('Notes from the AI', { detail: notes.slice(0, 900) })
        await commit(id, `Chats: ${s.title}`, clean(current, result.operations), current, changed, log)
        log(`Step finished in ${Math.max(1, Math.round((Date.now() - began) / 1000))} seconds`, { kind: 'ok' })
        s._done = true
        patchStep(id, s.id, { status: 'done' })
        // the AI only speaks up mid-job when it has something to say
        const update = noRecord(result.update)
        if (update) addEvent(id, { type: 'say', text: update.slice(0, 600) })
      } catch (err) {
        failed++
        const why = String(err?.message || err).slice(0, 160)
        patchStep(id, s.id, { status: 'error' })
        log('This step stopped', { detail: why, kind: 'bad' })
        break
      }
    }
    return failed
  }

  const finish = async (id, job, failedCount) => {
    const { prompt, current, changed } = job
    if (!ABORT.stop && !failedCount && hasPage(current) && [...changed.keys()].some((p) => VISUAL.test(p))) await checkAndShow(id, job)
    const list = [...changed.entries()].map(([path, type]) => ({ path, type }))
    let why = ''
    if (list.length) {
      patchAssistant(id, { now: 'Writing the summary' })
      try {
        why = await summarizeChanges({
          originalPrompt: prompt, overview: true,
          changes: list.map((c) => {
            const content = current[c.path]?.content ?? ''
            return { kind: KIND[c.type] || 'edited', path: c.path, note: `${content ? content.split('\n').length : 0} lines`, excerpt: c.type === 'delete_file' ? '' : content.slice(0, 900) }
          }),
          model: settings.model, behavior: settings.behavior || 'friendly',
          failed: failedCount ? ['some steps did not finish'] : [],
        })
      } catch { /* the list of files is still true */ }
    }
    if (!why) why = failedCount ? 'Part of this is done, but a step did not finish. You can try the failed steps again.' : ABORT.stop ? 'Stopped. What was finished is saved.' : list.length ? 'All done. What should I work on next?' : 'No file changes were needed.'
    patchAssistant(id, { phase: failedCount ? 'partial' : 'done', now: '', text: noRecord(why), changed: list.map((c) => ({ path: c.path, label: opLabel(c.type) })) })
  }

  const work = async (id, prompt, imgs, history) => {
    LIVE.add(id); ABORT.stop = false; redraw()
    const current = { ...filesRef.current }
    const changed = new Map()
    const now = nowLine(id)
    try {
      const common = { prompt, files: current, activeFile: null, history, model: settings.model, thinking: settings.thinking || 'medium', behavior: settings.behavior || 'friendly', images: imgs, studio: true }
      let plan = null
      if (shotOnly(prompt)) {
        patchAssistant(id, { phase: 'working' })
        const job = { prompt, current, changed }
        const c = await checkAndShow(id, job)
        const files = [...changed.entries()].map(([path, type]) => ({ path, label: opLabel(type) }))
        const text = !c ? 'Stopped before I could preview it.'
          : c.shots ? (c.fixed ? `Here are the screenshots. I fixed what was broken first${c.left.length ? ', but some things are still there (listed below)' : ''}.` : c.left.length ? 'Here are the screenshots. Some things are still wrong (listed below).' : 'Here are the screenshots.')
          : `I could not send screenshots: ${c.reason || 'the preview did not return any'}.`
        patchAssistant(id, { phase: 'done', now: '', text, changed: files })
        return
      }
      if (!CASUAL.test(prompt)) {
        patchAssistant(id, { phase: 'planning' })
        now('Planning the steps')
        try {
          plan = await planTask({ ...common, team: false, teamSize: 0 }, (_c, full) => now(full.length > 400 ? 'Drafting the plan' : 'Planning the steps'), (cmd) => now(describeCommand(cmd)))
        } catch (e) { if (!e.planFailed) throw e }
      }
      const question = plan && !plan.steps?.length ? normalizeAsk(plan.ask) : null
      if (question) {
        patchAssistant(id, { phase: 'asking', now: '', text: question.question })
        setAsk({ ...question, id, prompt, imgs })
      } else if (plan?.steps?.length) {
        const steps = plan.steps.map((s, i) => ({ ...s, id: s.id ?? i + 1 }))
        plan = { ...plan, steps }
        const job = { plan, prompt, current, changed }
        PLANS[id] = job
        patchAssistant(id, { phase: 'working', title: plan.title || '', steps: steps.map((s) => ({ id: s.id, title: s.title, status: 'pending', log: [] })) })
        if (noRecord(plan.message)) addEvent(id, { type: 'say', text: noRecord(plan.message).slice(0, 600) })
        addEvent(id, { type: 'act', items: [{ kind: 'plan', title: `Planned ${steps.length} step${steps.length === 1 ? '' : 's'}`, detail: steps.map((s, i) => [`${i + 1}. ${s.title}`, s.description && `   ${s.description}`, s.files?.length && `   Files: ${s.files.join(', ')}`].filter(Boolean).join('\n')).join('\n\n') }] })
        await finish(id, job, await runSteps(id, job, steps))
      } else {
        // a question, or the planner had nothing: ask the agent directly
        patchAssistant(id, { phase: 'thinking' })
        now('Thinking')
        const used = []
        const toolNotes = HELLO.test(prompt) ? '' : await gatherTools(
          { task: `Request: ${prompt}\nFiles in the project: ${Object.keys(current).join(', ') || 'none yet'}`, files: current, project: activeId },
          (t) => { if (t.status === 'running') now(t.label); else used.push({ kind: t.status === 'failed' ? 'warn' : 'search', title: t.label, detail: t.detail }); if (t.images) addShots(id, t.images) },
        )
        if (used.length) addEvent(id, { type: 'act', items: used })
        const res = await streamAgent({ ...common, toolNotes }, (_c, full) => { if (/"path"|<<<FILE/.test(full)) now(writingNow(full)) }, (cmd) => { now(describeCommand(cmd)); addEvent(id, { type: 'act', items: [{ kind: 'terminal', title: describeCommand(cmd), detail: cmd }] }) })
        const ops = clean(current, res.operations)
        const q = !ops.length ? normalizeAsk(res.ask) : null
        if (q) {
          patchAssistant(id, { phase: 'asking', now: '', text: res.explanation || q.question })
          setAsk({ ...q, id, prompt, imgs })
        } else {
          if (ops.length) await commit(id, 'Chats: direct edit', ops, current, changed)
          if (!ABORT.stop && hasPage(current) && [...changed.keys()].some((p) => VISUAL.test(p))) await checkAndShow(id, { prompt, current, changed })
          patchAssistant(id, {
            phase: 'done', now: '', text: noRecord(res.explanation) || 'Done.',
            changed: [...changed.entries()].map(([path, type]) => ({ path, label: opLabel(type) })),
          })
        }
      }
    } catch (err) {
      patchAssistant(id, { phase: 'error', now: '', text: String(err?.message || err) })
    } finally {
      LIVE.delete(id); redraw()
    }
  }

  const send = (override, shownAs) => {
    const prompt = String(override ?? input).trim()
    if ((!prompt && !images.length) || running) return
    const imgs = images
    setInput(''); setImages([]); setAsk(null)
    const id = 'a' + Date.now()
    const history = withRecord(thread)
    setMessages((m) => [
      ...m.filter((x) => !x._status),
      { role: 'user', text: shownAs || prompt, time: Date.now(), ...(imgs.length ? { imageCount: imgs.length } : {}) },
      { role: 'assistant', id, text: '', phase: 'thinking', now: 'Thinking', steps: [], events: [], changed: [], time: Date.now() },
    ])
    if (history.length === 0 && /^new session$/i.test(projectTitle || 'New session')) onRename?.(activeId, prompt.slice(0, 40))
    work(id, prompt, imgs, history)
  }

  const answer = (text) => {
    const a = ask
    setAsk(null)
    if (!a || !text || running) return
    const prompt = `${a.prompt}\n\n(My answer to your question "${a.question}": ${text})`
    const id = 'a' + Date.now()
    const history = withRecord(thread)
    setMessages((m) => [...m, { role: 'user', text, time: Date.now() }, { role: 'assistant', id, text: '', phase: 'thinking', now: 'Thinking', steps: [], events: [], changed: [], time: Date.now() }])
    work(id, prompt, a.imgs, history)
  }

  const retry = async (id) => {
    const job = PLANS[id]
    if (!job || running) return
    LIVE.add(id); ABORT.stop = false; redraw()
    patchAssistant(id, { phase: 'working', text: '' })
    try {
      job.current = { ...filesRef.current }
      await finish(id, job, await runSteps(id, job, job.plan.steps.filter((s) => !s._done)))
    } catch (e) {
      patchAssistant(id, { phase: 'error', now: '', text: String(e?.message || e) })
    } finally { LIVE.delete(id); redraw() }
  }

  const stop = () => { ABORT.stop = true; redraw() }

  const onKey = (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send() }
  }

  const addImages = async (list) => {
    const out = []
    for (const f of Array.from(list || []).slice(0, 4 - images.length)) {
      if (!f.type.startsWith('image/')) continue
      try { out.push(await fileToDataUrl(f)) } catch { /* skip */ }
    }
    if (out.length) setImages((p) => [...p, ...out].slice(0, 4))
  }

  const Speech = typeof window !== 'undefined' && !window.desktop?.isDesktop && (window.SpeechRecognition || window.webkitSpeechRecognition)
  const talk = () => {
    if (listening) { recRef.current?.stop(); return }
    const r = new Speech()
    r.interimResults = false
    r.continuous = true
    r.onresult = (e) => { const t = [...e.results].slice(e.resultIndex).map((x) => x[0].transcript).join(' '); setInput((v) => `${v}${v ? ' ' : ''}${t.trim()}`) }
    r.onend = () => setListening(false)
    r.onerror = () => setListening(false)
    recRef.current = r
    try { r.start(); setListening(true) } catch { setListening(false) }
  }

  const q = search.trim().toLowerCase()
  const list = (sessions || []).filter((s) => !q || (s.title || '').toLowerCase().includes(q))
  if (recentOrder === 'name') list.sort((a, b) => (a.title || '').localeCompare(b.title || ''))
  const paths = Object.keys(files || {}).filter((p) => !p.endsWith('.gitkeep')).sort()
  const setModel = (m) => setSettings((s) => ({ ...s, model: m }))
  const setThinking = (t) => setSettings((s) => ({ ...s, thinking: t }))
  const setAccent = (k) => setSettings((s) => ({ ...s, theme: k }))
  const toggleWeb = () => { setWeb(!webOn); setWebOn(!webOn) }
  const openSearch = () => { setFolded(false); setSearchOpen((o) => !o) }
  const title = (sessions || []).find((s) => s.id === activeId)?.title || 'New session'
  const face = avatar
    ? <img className="cw-avatar" src={avatar} alt="" referrerPolicy="no-referrer" />
    : <span className="cw-avatar">{(name[0] || '?').toUpperCase()}</span>

  const composer = (
    <div className="cw-composer cw-glass"
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => { e.preventDefault(); addImages(e.dataTransfer.files) }}>
      {images.length > 0 && (
        <div className="cw-imgs">
          {images.map((src, i) => (
            <div key={i} className="cw-img"><img src={src} alt="" /><button onClick={() => setImages((p) => p.filter((_, j) => j !== i))}><Icon name="close" size={10} /></button></div>
          ))}
        </div>
      )}
      <div className="cw-tools">
        <span className="cw-anchor">
          <button className="cw-icon" title="Add" onClick={() => setMenu(menu === 'plus' ? null : 'plus')}><Icon name="plus" size={18} /></button>
          <Menu open={menu === 'plus'} onClose={() => setMenu(null)} className="up left">
            <button onClick={() => fileRef.current?.click()}><Icon name="image" size={15} /> Attach a picture</button>
            <button onClick={onChooseFolder}><Icon name="folder" size={15} /> {diskFolder ? `Folder: ${diskFolder.name}` : 'Choose project folder'}</button>
            <button onClick={toggleWeb}><Icon name="globe" size={15} /> Web search: {webOn ? 'on' : 'off'}</button>
            <button onClick={onSettings}><Icon name="pkg" size={15} /> Plugins and tools</button>
          </Menu>
        </span>
        <input ref={fileRef} type="file" accept="image/*" multiple hidden onChange={(e) => { addImages(e.target.files); e.target.value = '' }} />
        <textarea
          ref={taRef}
          value={input}
          rows={1}
          placeholder={empty ? 'Tell me what to build or change…' : 'Write a message…'}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={onKey}
          onPaste={(e) => { const f = [...(e.clipboardData?.files || [])].filter((x) => x.type.startsWith('image/')); if (f.length) { e.preventDefault(); addImages(f) } }}
        />
        {Speech && <button className={`cw-icon ${listening ? 'on' : ''}`} title={listening ? 'Stop listening' : 'Speak'} onClick={talk}>
          <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round"><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3" /></svg>
        </button>}
        {running ? (
          <button className="cw-send stop" title="Stop after this step" onClick={stop}><span className="cw-stop-sq" /></button>
        ) : (
          <button className="cw-send" disabled={!input.trim() && !images.length} onClick={() => send()} title="Send"><Icon name="arrowUp" size={17} /></button>
        )}
      </div>
    </div>
  )

  const underBar = (
    <div className="cw-under">
      <button className="cw-folder" onClick={onChooseFolder}><Icon name="folder" size={13} /><span>{diskFolder ? diskFolder.name : 'No folder linked'}</span></button>
      <span className="cw-note">The AI can make mistakes. Check the work.</span>
      <ModelSwitcher value={settings.model} onChange={setModel} compact up />
      <ThinkingSwitcher value={settings.thinking || 'medium'} onChange={setThinking} compact up />
    </div>
  )

  return (
    <div className={`cw ${folded ? 'folded' : ''}`} data-cw={light ? 'light' : 'dark'}>
      <div className="cw-bg" aria-hidden="true" />

      <aside className={`cw-side ${navOpen ? 'open' : ''}`}>
        <div className="cw-bar">
          <span className="cw-anchor">
            <button className="cw-icon" title="Menu" onClick={() => setMenu(menu === 'app' ? null : 'app')}><Icon name="menu" size={17} /></button>
            <Menu open={menu === 'app'} onClose={() => setMenu(null)} className="left">
              <button onClick={newChat}><Icon name="plus" size={15} /> New chat</button>
              <button onClick={onChooseFolder}><Icon name="folder" size={15} /> Open folder</button>
              <button onClick={() => setShowFiles(true)}><Icon name="file" size={15} /> Show project files</button>
              <button disabled={running} onClick={() => onMode('code')}><Icon name="command" size={15} /> Go to code editor</button>
              <button onClick={() => setLight((l) => !l)}><Icon name="gem" size={15} /> {light ? 'Dark theme' : 'Light theme'}</button>
              <button onClick={onSettings}><Icon name="settings" size={15} /> Settings</button>
            </Menu>
          </span>
          <button className="cw-icon" title={folded ? 'Open sidebar' : 'Collapse sidebar'} onClick={() => { setFolded((f) => !f); setNavOpen(false) }}>
            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9"><rect x="3" y="4" width="18" height="16" rx="3" /><path d="M9 4v16" /></svg>
          </button>
          <button className="cw-icon cw-hide" title="Back" disabled={running || !nav.current.back.length} onClick={() => step(nav.current.back, nav.current.fwd)}><Icon name="back" size={16} /></button>
          <button className="cw-icon cw-hide cw-flip" title="Forward" disabled={running || !nav.current.fwd.length} onClick={() => step(nav.current.fwd, nav.current.back)}><Icon name="back" size={16} /></button>
          <span className="cw-grow cw-hide" />
          <div className="cw-seg cw-hide">
            <button className="on" title="Chats"><Icon name="chat" size={15} /></button>
            <button title={running ? 'Wait for the job to finish' : 'Code editor'} disabled={running} onClick={() => onMode('code')}>
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M8 7l-5 5 5 5M16 7l5 5-5 5M14 4l-4 16" /></svg>
            </button>
          </div>
        </div>

        <button className="cw-nav" onClick={newChat} disabled={running} title="New chat"><Icon name="plus" size={16} /><span>New</span></button>
        <button className={`cw-nav ${searchOpen ? 'on' : ''}`} onClick={openSearch} title="Search"><Icon name="search" size={16} /><span>Search</span></button>
        {searchOpen && !folded && <input className="cw-search" autoFocus placeholder="Search your chats" value={search} onChange={(e) => setSearch(e.target.value)} />}
        <button className="cw-nav" onClick={onChooseFolder} title="Project folder"><Icon name="folder" size={16} /><span>Projects</span></button>
        <button className={`cw-nav ${showFiles ? 'on' : ''}`} onClick={() => setShowFiles((v) => !v)} title="Project files"><Icon name="file" size={16} /><span>Your files</span><em>{paths.length}</em></button>
        <button className="cw-nav" onClick={onSettings} title="Plugins"><Icon name="pkg" size={16} /><span>Plugins</span></button>

        <div className="cw-label">
          <span>Chats</span>
          <span className="cw-anchor">
            <button className="cw-icon sm" title="Sort" onClick={() => setMenu(menu === 'sort' ? null : 'sort')}>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M4 7h16M7 12h10M10 17h4" /></svg>
            </button>
            <Menu open={menu === 'sort'} onClose={() => setMenu(null)}>
              <button onClick={() => setRecentOrder('new')}>{recentOrder === 'new' ? '✓ ' : ''}Most recent</button>
              <button onClick={() => setRecentOrder('name')}>{recentOrder === 'name' ? '✓ ' : ''}By name</button>
            </Menu>
          </span>
        </div>
        <div className="cw-recents">
          {list.length === 0 && <div className="cw-none">No chats found</div>}
          {list.map((s) => (
            <div key={s.id} className={`cw-recent ${s.id === activeId ? 'on' : ''}`} onClick={() => go(s.id)}>
              {renaming === s.id ? (
                <input autoFocus defaultValue={s.title} onClick={(e) => e.stopPropagation()}
                  onBlur={(e) => { onRename?.(s.id, e.target.value.trim() || s.title); setRenaming(null) }}
                  onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') setRenaming(null) }} />
              ) : (
                <>
                  <i className="cw-bullet" />
                  <span className="cw-recent-t">{s.title || 'New session'}</span>
                  <span className="cw-recent-a">
                    <button title="Rename" onClick={(e) => { e.stopPropagation(); setRenaming(s.id) }}><Icon name="edit" size={13} /></button>
                    <button title="Delete" disabled={running} onClick={(e) => { e.stopPropagation(); if (window.confirm('Delete this chat and its files?')) onDelete(s.id) }}><Icon name="trash" size={13} /></button>
                  </span>
                </>
              )}
            </div>
          ))}
        </div>

        <div className="cw-user cw-anchor">
          {user ? (
            <button className="cw-account" onClick={() => setMenu(menu === 'account' ? null : 'account')} title={user.email}>
              {face}
              <span className="cw-who"><b>{fullName}</b><small>{user.email}</small></span>
              <span className="cw-plan">{planName || 'Free'}</span>
            </button>
          ) : (
            <button className="cw-nav" onClick={onLogin}><Icon name="user" size={16} /><span>Sign in</span></button>
          )}
          <Menu open={menu === 'account'} onClose={() => setMenu(null)} className="up left wide">
            <div className="cw-menu-head">{face}<span className="cw-who"><b>{fullName}</b><small>{user?.email}</small></span></div>
            <div className="cw-accents" onClick={(e) => e.stopPropagation()}>
              {Object.entries(THEMES).map(([k, t]) => (
                <button key={k} className={settings.theme === k ? 'on' : ''} style={{ '--c': t.accent }} onClick={() => setAccent(k)} aria-label={t.label} title={t.label} />
              ))}
            </div>
            <button onClick={() => setLight((l) => !l)}><Icon name="gem" size={15} /> {light ? 'Dark theme' : 'Light theme'}</button>
            <button onClick={onSettings}><Icon name="settings" size={15} /> Settings</button>
            <button onClick={onUpgrade}><Icon name="star" size={15} /> Upgrade plan</button>
            <button onClick={() => signOut()}><Icon name="logout" size={15} /> Sign out</button>
          </Menu>
        </div>
      </aside>

      <main className="cw-main">
        <header className="cw-top">
          <div className="cw-top-left">
            <button className="cw-icon cw-burger" onClick={() => setNavOpen((o) => !o)} title="Menu"><Icon name="menu" size={18} /></button>
            <span className="cw-title">{title}</span>
            <span className="cw-anchor">
              <button className="cw-icon" onClick={() => setMenu(menu === 'title' ? null : 'title')} title="Chat options"><Icon name="dots" size={16} /></button>
              <Menu open={menu === 'title'} onClose={() => setMenu(null)} className="left">
                <button onClick={() => { setFolded(false); setRenaming(activeId) }}><Icon name="edit" size={15} /> Rename</button>
                <button disabled={running} onClick={() => { if (window.confirm('Delete this chat and its files?')) onDelete(activeId) }}><Icon name="trash" size={15} /> Delete</button>
              </Menu>
            </span>
          </div>
          {!pillGone && /free/i.test(planName || 'Free') ? (
            <div className="cw-pill">Free plan · <button onClick={onUpgrade}>Upgrade</button>
              <button className="x" onClick={() => { setPillGone(true); keep('ion-cw-pill', true) }} title="Hide"><Icon name="close" size={12} /></button>
            </div>
          ) : <span />}
          <div className="cw-top-right">
            <button className={`cw-icon ${showFiles ? 'on' : ''}`} onClick={() => { setShowFiles((v) => !v); setPeek(null) }} title="Project files"><Icon name="panel" size={17} /></button>
          </div>
        </header>

        {empty ? (
          <div className="cw-home">
            <h1>{greeting()}{name ? `, ${name}` : ''}</h1>
            {composer}
            {underBar}
            <div className="cw-quick">
              {QUICK.map((x) => (
                <button key={x.title} className="cw-card cw-glass" onClick={() => { setInput(x.text); taRef.current?.focus() }}>
                  <span className="cw-card-ic"><Icon name={x.icon} size={16} /></span>
                  <span><b>{x.title}</b><small>{x.text}</small></span>
                </button>
              ))}
            </div>
          </div>
        ) : (
          <>
            <div className="cw-thread">
              <div className="cw-thread-in">
                {thread.map((m, i) => {
                  if (m.role === 'user') return <div key={i} className="cw-msg user"><div className="cw-bubble">{m.text}{m.imageCount ? <em> · {m.imageCount} picture{m.imageCount > 1 ? 's' : ''}</em> : null}</div></div>
                  const live = LIVE.has(m.id)
                  const cut = !live && ['thinking', 'planning', 'working'].includes(m.phase)
                  return (
                    <div key={m.id || i} className="cw-msg ai">
                      {(() => {
                        const parts = segments(m.events || [], m.steps || [])
                        if (live && parts[parts.length - 1]?.type !== 'group') parts.push({ type: 'group', rows: [] })
                        const lastGroup = parts.map((p) => p.type).lastIndexOf('group')
                        return parts.map((p, k) => (p.type === 'say'
                          ? <p key={k} className="cw-say">{p.text}</p>
                          : <Steps key={k} rows={p.rows} error={p.error} live={live && k === parts.length - 1} now={m.now} onRetry={k === lastGroup && !running && PLANS[m.id] ? () => retry(m.id) : null} />))
                      })()}
                      {cut && <div className="cw-answer">This job was interrupted. Send “continue” to carry on.</div>}
                      {!live && m.text && <div className={`cw-answer ${m.phase === 'error' ? 'err' : ''}`}><RichText text={m.text} /></div>}
                      {m.shots?.length > 0 && <Shots shots={m.shots} light={light} />}
                      {!live && m.check && <p className="cw-check">{checkText(m.check)}</p>}
                      {m.changed?.length > 0 && (
                        <div className="cw-changed">
                          {m.changed.map((c) => (
                            <button key={c.path} className="cw-chip" onClick={() => { setPeek(c.path); setShowFiles(false) }} title="Look at this file">
                              <Icon name="file" size={13} /><b>{c.path}</b><span>{c.label}</span>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  )
                })}
                <div ref={endRef} />
              </div>
            </div>
            <div className="cw-dock">{composer}{underBar}</div>
          </>
        )}
      </main>

      {showFiles && !peek && (
        <aside className="cw-files">
          <header><b>Project files</b><span className="cw-grow" /><button className="cw-icon" onClick={() => setShowFiles(false)}><Icon name="close" size={15} /></button></header>
          <div>
            {paths.length === 0 && <div className="cw-none">No files yet</div>}
            {paths.map((p) => (
              <button key={p} onClick={() => setPeek(p)} title={p}><Icon name="file" size={14} /><span>{p}</span></button>
            ))}
          </div>
        </aside>
      )}
      {peek && <Peek path={peek} file={files?.[peek]} light={light} onClose={() => setPeek(null)} onEdit={() => { if (!running) onOpenFile?.(peek) }} />}
      {ask && !running && <AskModal ask={ask} onAnswer={answer} onSkip={() => setAsk(null)} />}
      {navOpen && <div className="cw-scrim" onClick={() => setNavOpen(false)} />}
    </div>
  )
}

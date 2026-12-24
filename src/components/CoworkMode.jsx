import { useState, useRef, useEffect, useMemo } from 'react'
import Icon from './Icon'
import RichText from './RichText'
import ModelSwitcher from './ModelSwitcher'
import { planTask, streamAgent, executeStep, summarizeChanges } from '../lib/ai'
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

const greeting = () => {
  const h = new Date().getHours()
  return h < 5 ? 'Still up' : h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening'
}

const opLabel = (t) => (t === 'delete_file' ? 'Deleted' : t === 'edit_file' ? 'Edited' : t === 'rename_file' ? 'Renamed' : t === 'create_file' ? 'Created' : 'Wrote')

function Dots() {
  return <span className="cw-dots" aria-hidden="true"><i /><i /><i /></span>
}

function StepIcon({ status }) {
  if (status === 'done') return <span className="cw-step-ic done"><Icon name="check" size={12} /></span>
  if (status === 'error') return <span className="cw-step-ic err"><Icon name="close" size={12} /></span>
  if (status === 'running') return <span className="cw-step-ic run"><Dots /></span>
  return <span className="cw-step-ic wait" />
}

function Steps({ steps, onRetry }) {
  if (!steps?.length) return null
  const done = steps.filter((s) => s.status === 'done').length
  return (
    <div className="cw-steps cw-glass">
      <div className="cw-steps-head">
        <span>{done === steps.length ? 'All steps done' : `Step ${Math.min(done + 1, steps.length)} of ${steps.length}`}</span>
        <div className="cw-progress"><div style={{ width: `${(done / steps.length) * 100}%` }} /></div>
      </div>
      {steps.map((s) => (
        <div key={s.id} className={`cw-step ${s.status}`}>
          <StepIcon status={s.status} />
          <div className="cw-step-body">
            <div className="cw-step-title">{s.title}</div>
            {s.log && <div className="cw-step-log">{s.log}</div>}
            {s.files?.length > 0 && s.status !== 'pending' && (
              <div className="cw-step-files">{s.files.map((f) => <code key={f}>{f}</code>)}</div>
            )}
          </div>
        </div>
      ))}
      {steps.some((s) => s.status === 'error') && onRetry && (
        <button className="cw-retry" onClick={onRetry}>Try the failed steps again</button>
      )}
    </div>
  )
}

export default function CoworkMode({
  sessions, activeId, onSelect, onNew, onDelete, onRename,
  files, setFiles, messages, setMessages, projectTitle,
  settings, setSettings, onSettings, onUpgrade, onLogin, user, planName, account,
  diskFolder, onChooseFolder, onSaveFile, onOpenFile, onMode, pushHistory,
}) {
  const [input, setInput] = useState('')
  const [images, setImages] = useState([])
  const [running, setRunning] = useState(false)
  const [search, setSearch] = useState('')
  const [searchOpen, setSearchOpen] = useState(false)
  const [webOn, setWebOn] = useState(getWeb())
  const [navOpen, setNavOpen] = useState(false)
  const [light, setLight] = useState(() => { try { return localStorage.getItem('ion-cw-light') === '1' } catch { return false } })
  const [renaming, setRenaming] = useState(null)
  const taRef = useRef(null)
  const endRef = useRef(null)
  const fileRef = useRef(null)
  const abortRef = useRef({ stop: false })
  const planRefs = useRef({}) // message id -> { plan, prompt, current, changed }

  const name = useMemo(() => {
    const m = user?.user_metadata || {}
    const n = m.full_name || m.name || (user?.email ? user.email.split('@')[0] : '')
    return String(n || '').split(' ')[0]
  }, [user])

  const thread = (messages || []).filter((m) => !m._status)
  const empty = thread.length === 0
  const last = thread[thread.length - 1]

  useEffect(() => { try { localStorage.setItem('ion-cw-light', light ? '1' : '0') } catch { /* ignore */ } }, [light])
  useEffect(() => { endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' }) }, [thread.length, last?.steps, last?.text, last?.phase])
  useEffect(() => {
    const ta = taRef.current
    if (!ta) return
    ta.style.height = '0px'
    ta.style.height = Math.min(220, ta.scrollHeight) + 'px'
  }, [input, empty])

  const patchAssistant = (id, patch) => {
    setMessages((m) => m.map((x) => (x.id === id ? { ...x, ...(typeof patch === 'function' ? patch(x) : patch) } : x)))
  }
  const patchStep = (id, stepId, patch) => {
    patchAssistant(id, (x) => ({ steps: (x.steps || []).map((s) => (s.id === stepId ? { ...s, ...patch } : s)) }))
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

  const runSteps = async (id, plan, prompt, steps, current, changed) => {
    let failed = 0
    for (const step of steps) {
      if (abortRef.current.stop) break
      patchStep(id, step.id, { status: 'running', log: 'Working on it…' })
      try {
        const result = await executeStep(
          {
            step, plan, allSteps: plan.steps, files: current, activeFile: null,
            model: settings.model, team: false, teamSize: 0, lane: 1, contract: plan.contract,
            thinking: settings.thinking || 'medium', originalPrompt: prompt, behavior: settings.behavior || 'friendly',
          },
          (_c, full) => patchStep(id, step.id, { log: `Writing… ${Math.round(full.length / 100) / 10}k characters` }),
        )
        const ops = remapOps(current, (Array.isArray(result.operations) ? result.operations : []).filter(
          (op) => op && typeof op.path === 'string' && op.path.trim() && (!['create_file', 'write_file'].includes(op.type) || typeof (op.content ?? '') === 'string'),
        ))
        const before = Object.fromEntries(ops.map((op) => [op.path, current[op.path]?.content ?? null]))
        pushHistory?.(`Chats: ${step.title}`, before, 'ai')
        const paths = applyOps(ops, current)
        setFiles({ ...current })
        await syncToDisk(paths, current)
        paths.forEach((p) => changed.set(p, ops.find((o) => o.path === p || o.newPath === p)?.type || 'write_file'))
        step._done = true
        patchStep(id, step.id, { status: 'done', log: result.explanation || 'Done', files: [...new Set(paths)].slice(0, 6) })
      } catch (err) {
        failed++
        patchStep(id, step.id, { status: 'error', log: String(err?.message || err).slice(0, 160) })
        break
      }
    }
    return failed
  }

  const finish = async (id, prompt, changed, failedCount, current) => {
    const list = [...changed.entries()].map(([path, type]) => ({ path, type }))
    let why = ''
    if (list.length) {
      try {
        why = await summarizeChanges({
          originalPrompt: prompt,
          changes: list.map((c) => {
            const content = current[c.path]?.content ?? ''
            return { kind: c.type === 'delete_file' ? 'deleted' : c.type === 'edit_file' ? 'edited' : c.type === 'create_file' ? 'created' : 'rewrote', path: c.path, note: `${content ? content.split('\n').length : 0} lines`, excerpt: c.type === 'delete_file' ? '' : content.slice(0, 600) }
          }),
          model: settings.model, behavior: settings.behavior || 'friendly',
          failed: failedCount ? ['some steps did not finish'] : [],
        })
      } catch { /* the list of files is still true */ }
    }
    if (!why) why = failedCount ? 'Part of this is done, but a step did not finish. You can try the failed steps again.' : list.length ? 'All done.' : 'No file changes were needed.'
    patchAssistant(id, { phase: failedCount ? 'partial' : 'done', text: why, changed: list.map((c) => ({ path: c.path, label: opLabel(c.type) })) })
  }

  const send = async (override) => {
    const prompt = String(override ?? input).trim()
    if ((!prompt && !images.length) || running) return
    const imgs = images
    setInput(''); setImages([])
    abortRef.current = { stop: false }
    const id = 'a' + Date.now()
    const history = thread
    setMessages((m) => [
      ...m.filter((x) => !x._status),
      { role: 'user', text: prompt, time: Date.now(), ...(imgs.length ? { imageCount: imgs.length } : {}) },
      { role: 'assistant', id, text: '', phase: 'thinking', steps: [], changed: [], time: Date.now() },
    ])
    if (history.length === 0 && /^new session$/i.test(projectTitle || 'New session')) onRename?.(activeId, prompt.slice(0, 40))
    setRunning(true)
    const current = { ...files }
    const changed = new Map()
    try {
      const common = { prompt, files: current, activeFile: null, history, model: settings.model, thinking: settings.thinking || 'medium', behavior: settings.behavior || 'friendly', images: imgs }
      let plan = null
      if (!CASUAL.test(prompt)) {
        patchAssistant(id, { phase: 'planning' })
        try {
          plan = await planTask({ ...common, team: false, teamSize: 0, onStatus: (s) => patchAssistant(id, { status: typeof s === 'string' ? s : 'Reading your project…' }) })
        } catch (e) { plan = null }
      }
      if (plan && Array.isArray(plan.steps) && plan.steps.length) {
        const steps = plan.steps.map((s, i) => ({ ...s, id: s.id ?? i + 1 }))
        plan = { ...plan, steps }
        planRefs.current[id] = { plan, prompt, current, changed }
        patchAssistant(id, {
          phase: 'working', status: '', text: plan.title ? plan.title : '',
          steps: steps.map((s) => ({ id: s.id, title: s.title, status: 'pending', log: s.description || '', files: [] })),
        })
        const failed = await runSteps(id, plan, prompt, steps, current, changed)
        await finish(id, prompt, changed, failed, current)
      } else {
        // a question, or the planner had nothing: ask the agent directly
        patchAssistant(id, { phase: 'thinking', status: '' })
        const res = await streamAgent({ ...common }, () => {}, (s) => patchAssistant(id, { status: typeof s === 'string' ? s : '' }))
        const ops = remapOps(current, Array.isArray(res.operations) ? res.operations : [])
        if (ops.length) {
          pushHistory?.('Chats: direct edit', Object.fromEntries(ops.map((op) => [op.path, current[op.path]?.content ?? null])), 'ai')
          const paths = applyOps(ops, current)
          setFiles({ ...current })
          await syncToDisk(paths, current)
          ops.forEach((o) => changed.set(o.path, o.type))
        }
        patchAssistant(id, {
          phase: 'done', status: '', text: res.explanation || 'Done.',
          changed: [...changed.entries()].map(([path, type]) => ({ path, label: opLabel(type) })),
        })
      }
    } catch (err) {
      patchAssistant(id, { phase: 'error', status: '', text: String(err?.message || err) })
    } finally {
      setRunning(false)
    }
  }

  const retry = async (id) => {
    const ref = planRefs.current[id]
    if (!ref || running) return
    abortRef.current = { stop: false }
    setRunning(true)
    patchAssistant(id, { phase: 'working', text: '' })
    try {
      const todo = ref.plan.steps.filter((s) => !s._done)
      const failed = await runSteps(id, ref.plan, ref.prompt, todo, ref.current, ref.changed)
      await finish(id, ref.prompt, ref.changed, failed, ref.current)
    } catch (e) {
      patchAssistant(id, { phase: 'error', text: String(e?.message || e) })
    } finally { setRunning(false) }
  }

  const stop = () => { abortRef.current.stop = true }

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

  const list = (sessions || []).filter((s) => !search.trim() || (s.title || '').toLowerCase().includes(search.trim().toLowerCase()))
  const setModel = (m) => setSettings((s) => ({ ...s, model: m }))
  const setAccent = (k) => setSettings((s) => ({ ...s, theme: k }))
  const fileCount = Object.keys(files || {}).filter((p) => !p.endsWith('.gitkeep')).length

  const composer = (
    <div className={`cw-composer cw-glass ${running ? 'busy' : ''}`}
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => { e.preventDefault(); addImages(e.dataTransfer.files) }}>
      {images.length > 0 && (
        <div className="cw-imgs">
          {images.map((src, i) => (
            <div key={i} className="cw-img"><img src={src} alt="" /><button onClick={() => setImages((p) => p.filter((_, j) => j !== i))}><Icon name="close" size={10} /></button></div>
          ))}
        </div>
      )}
      <textarea
        ref={taRef}
        value={input}
        rows={1}
        placeholder={empty ? 'Tell me what to build or change…' : 'Reply, or give the next job…'}
        onChange={(e) => setInput(e.target.value)}
        onKeyDown={onKey}
        onPaste={(e) => { const f = [...(e.clipboardData?.files || [])].filter((x) => x.type.startsWith('image/')); if (f.length) { e.preventDefault(); addImages(f) } }}
      />
      <div className="cw-tools">
        <button className="cw-icon" title="Attach a picture" onClick={() => fileRef.current?.click()}><Icon name="image" size={17} /></button>
        <input ref={fileRef} type="file" accept="image/*" multiple hidden onChange={(e) => { addImages(e.target.files); e.target.value = '' }} />
        <button className={`cw-icon ${webOn ? 'on' : ''}`} title={webOn ? 'Web search on' : 'Web search off'} onClick={() => { setWeb(!webOn); setWebOn(!webOn) }}><Icon name="globe" size={17} /></button>
        <button className={`cw-folder ${diskFolder ? 'on' : ''}`} onClick={onChooseFolder} title={diskFolder ? 'Change the project folder' : 'Choose the folder the AI works in'}>
          <Icon name="folder" size={15} />
          <span>{diskFolder ? diskFolder.name : 'Choose folder'}</span>
        </button>
        <span className="cw-grow" />
        <ModelSwitcher value={settings.model} onChange={setModel} compact up />
        {running ? (
          <button className="cw-send stop" title="Stop after this step" onClick={stop}><span className="cw-stop-sq" /></button>
        ) : (
          <button className="cw-send" disabled={!input.trim() && !images.length} onClick={() => send()} title="Send"><Icon name="arrowUp" size={18} /></button>
        )}
      </div>
    </div>
  )

  return (
    <div className="cw" data-cw={light ? 'light' : 'dark'}>
      <div className="cw-bg" aria-hidden="true"><i className="b1" /><i className="b2" /><i className="b3" /></div>

      <aside className={`cw-side ${navOpen ? 'open' : ''}`}>
        <div className="cw-brand"><span className="cw-logo" /> ION Qoders</div>
        <button className="cw-nav" onClick={() => { onNew(); setInput('') }} disabled={running}><Icon name="plus" size={16} /> New chat</button>
        <button className={`cw-nav ${searchOpen ? 'on' : ''}`} onClick={() => setSearchOpen((o) => !o)}><Icon name="search" size={16} /> Search</button>
        {searchOpen && <input className="cw-search" autoFocus placeholder="Search your chats" value={search} onChange={(e) => setSearch(e.target.value)} />}
        <button className="cw-nav" onClick={onSettings}><Icon name="settings" size={16} /> Customize</button>
        <div className="cw-sep" />
        <div className="cw-label">Project folder</div>
        <button className="cw-nav cw-folder-row" onClick={onChooseFolder}>
          <Icon name="folder" size={16} />
          <span>{diskFolder ? diskFolder.name : 'Not linked yet'}</span>
          <em>{fileCount} file{fileCount === 1 ? '' : 's'}</em>
        </button>
        <div className="cw-sep" />
        <div className="cw-label">Recents</div>
        <div className="cw-recents">
          {list.length === 0 && <div className="cw-none">No chats found</div>}
          {list.map((s) => (
            <div key={s.id} className={`cw-recent ${s.id === activeId ? 'on' : ''}`} onClick={() => { if (!running) { onSelect(s.id); setNavOpen(false) } }}>
              {renaming === s.id ? (
                <input autoFocus defaultValue={s.title} onClick={(e) => e.stopPropagation()}
                  onBlur={(e) => { onRename?.(s.id, e.target.value.trim() || s.title); setRenaming(null) }}
                  onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') setRenaming(null) }} />
              ) : (
                <>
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
        <div className="cw-user">
          {user ? account : <button className="cw-nav" onClick={onLogin}><Icon name="user" size={16} /> Sign in</button>}
          <span className="cw-plan">{planName || 'Free'}</span>
        </div>
      </aside>

      <main className="cw-main">
        <header className="cw-top">
          <button className="cw-icon cw-burger" onClick={() => setNavOpen((o) => !o)} title="Menu"><Icon name="menu" size={18} /></button>
          <div className="cw-top-mid"><ModeSwitch mode="chat" onChange={onMode} /></div>
          <div className="cw-top-right">
            <div className="cw-accents" title="Colour">
              {Object.entries(THEMES).map(([k, t]) => (
                <button key={k} className={settings.theme === k ? 'on' : ''} style={{ '--c': t.accent }} onClick={() => setAccent(k)} aria-label={t.label} />
              ))}
            </div>
            <button className="cw-icon" onClick={() => setLight((l) => !l)} title={light ? 'Dark theme' : 'Light theme'}>
              {light ? <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z" /></svg>
                : <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></svg>}
            </button>
          </div>
        </header>

        {empty ? (
          <div className="cw-home">
            <div className="cw-pill cw-glass">{planName || 'Free'} plan · <button onClick={onUpgrade}>Upgrade</button></div>
            <h1>{greeting()}{name ? `, ${name}` : ''}</h1>
            {composer}
            <div className="cw-quick-label">Quick start</div>
            <div className="cw-quick">
              {QUICK.map((q) => (
                <button key={q.title} className="cw-card cw-glass" onClick={() => { setInput(q.text); taRef.current?.focus() }}>
                  <span className="cw-card-ic"><Icon name={q.icon} size={16} /></span>
                  <span><b>{q.title}</b><small>{q.text}</small></span>
                </button>
              ))}
            </div>
          </div>
        ) : (
          <>
            <div className="cw-thread">
              <div className="cw-thread-in">
                {thread.map((m, i) => m.role === 'user' ? (
                  <div key={i} className="cw-msg user"><div className="cw-bubble">{m.text}{m.imageCount ? <em> · {m.imageCount} picture{m.imageCount > 1 ? 's' : ''}</em> : null}</div></div>
                ) : (
                  <div key={m.id || i} className="cw-msg ai">
                    {(m.phase === 'thinking' || m.phase === 'planning') && (
                      <div className="cw-thinking cw-glass"><Dots /><span>{m.status || (m.phase === 'planning' ? 'Planning the steps…' : 'Thinking…')}</span></div>
                    )}
                    {m.phase === 'working' && m.text && <div className="cw-plan-title">{m.text}</div>}
                    <Steps steps={m.steps} onRetry={!running && planRefs.current[m.id] ? () => retry(m.id) : null} />
                    {m.phase !== 'working' && m.text && (
                      <div className={`cw-answer ${m.phase === 'error' ? 'err' : ''}`}><RichText text={m.text} /></div>
                    )}
                    {m.changed?.length > 0 && (
                      <div className="cw-changed">
                        {m.changed.map((c) => (
                          <button key={c.path} className="cw-chip cw-glass" onClick={() => onOpenFile?.(c.path)} title="Open in the code editor">
                            <Icon name="file" size={13} /><span>{c.label}</span><b>{c.path}</b>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
                <div ref={endRef} />
              </div>
            </div>
            <div className="cw-dock">{composer}</div>
          </>
        )}
      </main>
      {navOpen && <div className="cw-scrim" onClick={() => setNavOpen(false)} />}
    </div>
  )
}

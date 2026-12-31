import { useState } from 'react'
import Icon from './Icon'
import { summarize } from './ActivityLog'

// Everything the AI does between two of its messages lives in ONE dropdown.
const Dots = () => <span className="cw-dots" aria-hidden="true"><i /><i /><i /><i /></span>

const WHAT = { created: 'created', edited: 'edited', removed: 'removed', command: 'command', tool: 'tool' }
const count = (n, one, many) => (n ? (n === 1 ? one : many.replace('{n}', n)) : '')

/** "Created 3 files, ran a command" for a mix of step logs and single actions. */
export function didWhat(rows) {
  const items = rows.filter((r) => r.kindOf).map((r) => ({ kind: r.kindOf }))
  const n = (w) => rows.filter((l) => l.what === w).length
  const parts = [
    count(n(WHAT.created), 'created a file', 'created {n} files'),
    count(n(WHAT.edited), 'edited a file', 'edited {n} files'),
    count(n(WHAT.removed), 'removed a file', 'removed {n} files'),
    count(n(WHAT.command), 'ran a command', 'ran {n} commands'),
    count(n(WHAT.tool), 'used a tool', 'used {n} tools'),
    items.length ? summarize(items).toLowerCase() : '',
  ].filter(Boolean)
  const line = parts.join(', ')
  return line ? line[0].toUpperCase() + line.slice(1) : 'What I did'
}

/** Turns a reply's events into its parts: messages, and one group of actions between them. */
export function segments(events, steps) {
  const out = []
  const shown = new Set()
  const group = () => {
    if (out[out.length - 1]?.type !== 'group') out.push({ type: 'group', rows: [], error: false })
    return out[out.length - 1]
  }
  const addStep = (stepId) => {
    const n = steps.findIndex((x) => x.id === stepId)
    if (n < 0 || shown.has(stepId)) return
    shown.add(stepId)
    const s = steps[n]
    const g = group()
    g.rows.push({ head: true, text: `Step ${n + 1} of ${steps.length}: ${s.title}`, kind: s.status === 'error' ? 'bad' : '' }, ...(s.log || []))
    if (s.status === 'error') g.error = true
  }
  for (const ev of events) {
    if (ev.type === 'say') out.push({ type: 'say', text: ev.text })
    else if (ev.type === 'step') addStep(ev.stepId)
    else group().rows.push(...(ev.items || []).map((i) => ({ kindOf: i.kind, text: i.title, detail: [i.note, i.detail].filter(Boolean).join('\n'), kind: i.kind === 'warn' ? 'bad' : '' })))
  }
  // chats saved before steps had their own place
  steps.filter((s) => s.status !== 'pending' && !shown.has(s.id)).forEach((s) => addStep(s.id))
  return out
}

export default function Steps({ rows, error, live, now, onRetry }) {
  const [picked, setPicked] = useState(null)
  const open = picked ?? (error && !live)
  return (
    <div className={`cw-sl ${error && !live ? 'error' : ''}`}>
      <button className="cw-sl-sum" aria-expanded={open} onClick={() => setPicked(!open)} disabled={!rows.length}>
        {live && <Dots />}
        {!live && error && <Icon name="warn" size={13} />}
        <span>{live ? now || 'Working' : didWhat(rows)}</span>
        {rows.length > 0 && <Icon name="chevronRight" size={14} className={`cw-sl-chev ${open ? 'on' : ''}`} />}
      </button>
      {open && rows.length > 0 && (
        <ol className="cw-log">
          {rows.map((l, i) => (
            <li key={i} className={l.head ? `head ${l.kind || ''}` : l.kind || ''}>
              <span>{l.text}</span>
              {l.detail && <small>{l.detail}</small>}
            </li>
          ))}
        </ol>
      )}
      {error && !live && onRetry && <button className="cw-retry" onClick={onRetry}>Try again</button>}
    </div>
  )
}

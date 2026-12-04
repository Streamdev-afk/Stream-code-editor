import { useState } from 'react'
import Resizer from './Resizer'

// The "complete chat screen": shown when the editor and the file tree are both closed.
export default function ChatHome({ sessions, activeId, onSelect, onNew, onDelete, onSettings, user, planName, onLogin, account }) {
  const [q, setQ] = useState('')
  const [plugOpen, setPlugOpen] = useState(true)
  const [accOpen, setAccOpen] = useState(false)
  const list = (sessions || []).filter((s) => !q.trim() || (s.title || '').toLowerCase().includes(q.trim().toLowerCase()))
  return (
    <div className="chat-home" data-panel="chats">
      <div className="ch-top">
        <button className="ch-new" onClick={onNew}>＋ New chat</button>
        <input className="ch-search" placeholder="Search chats" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      <div className="ch-label">Recent chats</div>
      <div className="ch-list">
        {list.length === 0 && <div style={{ opacity: .5, padding: 10 }}>No chats found</div>}
        {list.map((s) => (
          <div key={s.id} className={`ch-row ${s.id === activeId ? 'active' : ''}`} onClick={() => onSelect(s.id)}>
            <span>{s.title || 'New session'}</span>
            <button title="Delete chat" onClick={(e) => { e.stopPropagation(); onDelete(s.id) }}>✕</button>
          </div>
        ))}
      </div>
      <div className="ch-sec ch-plugins">
        <header onClick={() => setPlugOpen((o) => !o)}>Plugins <span>{plugOpen ? '▾' : '▸'}</span></header>
        {plugOpen && (
          <div className="ch-body" style={{ maxHeight: 220 }}>
            <button className="ch-btn" onClick={onSettings}>🧩 Extensions</button>
            <button className="ch-btn" onClick={onSettings}>🔌 MCP servers</button>
          </div>
        )}
        {plugOpen && <Resizer target=".chat-home .ch-plugins" edge="top" min={80} max={420} storeKey="ch-plugins" />}
      </div>
      <div className="ch-sec ch-account">
        <header onClick={() => setAccOpen((o) => !o)}>Account &amp; plan <span>{accOpen ? '▾' : '▸'}</span></header>
        {accOpen && (
          <div className="ch-body">
            {user ? account : <button className="ch-btn" onClick={onLogin}>Sign in</button>}
            <div className="ch-plan">Plan: {planName || 'Free'}</div>
            <button className="ch-btn" onClick={onSettings}>Settings &amp; billing</button>
          </div>
        )}
      </div>
      <Resizer target=".main > .chat-home" edge="auto" min={220} max={560} storeKey="chat-home" />
    </div>
  )
}

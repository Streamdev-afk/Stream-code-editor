import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import Icon from './Icon'
import { loadShot } from '../lib/shots'

/** Screenshots posted by the AI: thumbnails in the chat, tap for full size, download from there. */
export default function Shots({ shots, light }) {
  const [src, setSrc] = useState({})
  const [open, setOpen] = useState(null)
  const ids = shots.map((s) => s.id).join()
  useEffect(() => {
    let off = false
    Promise.all(shots.map(async (s) => [s.id, await loadShot(s.id)])).then((all) => { if (!off) setSrc(Object.fromEntries(all)) })
    return () => { off = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ids])
  useEffect(() => {
    if (open === null) return undefined
    const key = (e) => {
      if (e.key === 'Escape') setOpen(null)
      if (e.key === 'ArrowRight') setOpen((i) => (i + 1) % shots.length)
      if (e.key === 'ArrowLeft') setOpen((i) => (i + shots.length - 1) % shots.length)
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [open, shots.length])
  const cur = open === null ? null : shots[open]

  return (
    <div className="cw-shots">
      {shots.map((s, i) => (
        <button key={s.id} className="cw-shot" onClick={() => src[s.id] && setOpen(i)} title={s.label}>
          {src[s.id] ? <img src={src[s.id]} alt={s.label} loading="lazy" /> : <span className="cw-shot-none">{src[s.id] === '' ? 'Kept on the device that took it' : 'Loading…'}</span>}
          <small>{s.label}</small>
        </button>
      ))}
      {cur && createPortal(
        <div className="cw-light" data-cw={light ? 'light' : 'dark'} onClick={() => setOpen(null)} role="dialog" aria-label={cur.label}>
          <header onClick={(e) => e.stopPropagation()}>
            <b>{cur.label}</b>
            {shots.length > 1 && <span>{open + 1} of {shots.length}</span>}
            {shots.length > 1 && <button onClick={() => setOpen((open + shots.length - 1) % shots.length)} title="Previous"><Icon name="back" size={16} /></button>}
            {shots.length > 1 && <button className="cw-flip" onClick={() => setOpen((open + 1) % shots.length)} title="Next"><Icon name="back" size={16} /></button>}
            <a href={src[cur.id]} download={`${cur.label.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}.jpg`} title="Download"><Icon name="download" size={16} /></a>
            <button onClick={() => setOpen(null)} title="Close"><Icon name="close" size={16} /></button>
          </header>
          <div><img src={src[cur.id]} alt={cur.label} onClick={(e) => e.stopPropagation()} /></div>
        </div>,
        document.body,
      )}
    </div>
  )
}

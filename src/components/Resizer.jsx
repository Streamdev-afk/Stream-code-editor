import { useEffect } from 'react'

// Adds a drag handle to the edge of a panel so it can be resized. Renders nothing itself:
// it finds the panel with `target`, puts a thin handle inside it, and remembers the size.
// Double-click the handle to go back to the default size.
export default function Resizer({ target, edge = 'auto', min = 160, max = 900, storeKey }) {
  useEffect(() => {
    const el = document.querySelector(target)
    if (!el) return
    const horizontal = edge !== 'top'
    const prop = horizontal ? 'width' : 'height'
    const apply = (px) => {
      el.style.setProperty(prop, px + 'px', 'important')
      if (horizontal) el.style.setProperty('flex', '0 0 auto', 'important')
    }
    let saved = null
    try { saved = parseInt(localStorage.getItem('rz-' + storeKey), 10) } catch { /* ignore */ }
    if (saved) apply(Math.max(min, Math.min(max, saved)))
    let h = el.querySelector(':scope > .rz-handle')
    if (!h) {
      h = document.createElement('div')
      h.className = 'rz-handle ' + (horizontal ? 'rz-x' : 'rz-y')
      h.title = 'Drag to resize · double-click to reset'
      if (getComputedStyle(el).position === 'static') el.style.position = 'relative'
      el.appendChild(h)
    }
    const side = () => {
      if (!horizontal) return 'top'
      const m = el.parentElement.getBoundingClientRect()
      const r = el.getBoundingClientRect()
      return (r.left + r.width / 2) < (m.left + m.width / 2) ? 'right' : 'left'
    }
    const place = () => { h.dataset.side = side() }
    place()
    const onDown = (e) => {
      e.preventDefault()
      h.setPointerCapture?.(e.pointerId)
      const s = side()
      document.body.classList.add('rz-dragging')
      const move = (ev) => {
        const r = el.getBoundingClientRect()
        let v = !horizontal ? r.bottom - ev.clientY : s === 'right' ? ev.clientX - r.left : r.right - ev.clientX
        v = Math.max(min, Math.min(max, v))
        apply(Math.round(v))
        window.dispatchEvent(new Event('qoders-relayout'))
      }
      const up = () => {
        window.removeEventListener('pointermove', move)
        window.removeEventListener('pointerup', up)
        document.body.classList.remove('rz-dragging')
        try { localStorage.setItem('rz-' + storeKey, String(parseInt(el.style.getPropertyValue(prop), 10) || '')) } catch { /* ignore */ }
        window.dispatchEvent(new Event('resize'))
      }
      window.addEventListener('pointermove', move)
      window.addEventListener('pointerup', up)
    }
    const onReset = () => {
      el.style.removeProperty(prop)
      if (horizontal) el.style.removeProperty('flex')
      try { localStorage.removeItem('rz-' + storeKey) } catch { /* ignore */ }
      window.dispatchEvent(new Event('qoders-relayout'))
    }
    h.onpointerdown = onDown
    h.ondblclick = onReset
    const t = setTimeout(place, 50)
    return () => { clearTimeout(t); h.onpointerdown = null; h.ondblclick = null }
  })
  return null
}

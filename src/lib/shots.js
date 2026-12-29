// Screenshots are too big for the chat history (browser storage fills up), so they live in IndexedDB
// and the message keeps only their ids.
const memory = new Map()
const open = () => new Promise((ok, no) => {
  const r = indexedDB.open('ion-shots', 1)
  r.onupgradeneeded = () => r.result.createObjectStore('shots')
  r.onsuccess = () => ok(r.result)
  r.onerror = () => no(r.error)
})
const run = async (mode, fn) => {
  const db = await open()
  try {
    return await new Promise((ok, no) => {
      const t = db.transaction('shots', mode)
      const req = fn(t.objectStore('shots'))
      t.oncomplete = () => ok(req?.result)
      t.onerror = () => no(t.error)
    })
  } finally { db.close() }
}

/** Keeps the pictures and returns what the message should remember: [{ id, label }] */
export async function saveShots(list) {
  const saved = []
  for (const s of list || []) {
    const id = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
    memory.set(id, s.src)
    try {
      await run('readwrite', (store) => {
        store.put(s.src, id)
        // keep the newest 60
        const keys = store.getAllKeys()
        keys.onsuccess = () => keys.result.sort().slice(0, -60).forEach((k) => store.delete(k))
      })
    } catch { /* still shown until the page is closed */ }
    saved.push({ id, label: s.label })
  }
  return saved
}

export async function loadShot(id) {
  if (memory.has(id)) return memory.get(id)
  try { const src = await run('readonly', (s) => s.get(id)); if (src) memory.set(id, src); return src || '' } catch { return '' }
}

// Desktop app: bring in files that were added or changed in the project folder outside the editor,
// so the AI reads what is really there and not only what the editor already shows.
import { projectFolderPath, layoutFor } from './diskSave'

const KEY = (pid) => `ion-disk-seen:${pid}`
const load = (pid) => { try { const v = JSON.parse(localStorage.getItem(KEY(pid)) || 'null'); return v && { at: v.at, paths: new Set(v.paths) } } catch { return null } }
const keep = (pid, at, paths) => { try { localStorage.setItem(KEY(pid), JSON.stringify({ at, paths: [...paths].slice(-3000) })) } catch { /* only costs a re-read */ } }

/**
 * current: the editor's files. Returns { path: content } for what should be added or updated.
 * A file removed in the editor stays removed; a file edited on the computer wins only if it changed since we last looked.
 */
export function diskChanges(current, disk, recent, seen, prefix = '') {
  const out = {}
  for (const [rel, content] of Object.entries(disk)) {
    const path = prefix + rel
    const have = current[path]?.content
    if (have === undefined) { if (!seen || !seen.paths.has(path) || rel in recent) out[path] = content }
    else if (rel in recent && String(have).replace(/\r/g, '') !== content.replace(/\r/g, '')) out[path] = content
  }
  return out
}

export async function pullFromDisk(pid, currentFiles) {
  if (!window.desktop?.diskRead) return {}
  const root = await projectFolderPath(pid)
  if (!root) return {}
  const seen = load(pid)
  const started = Date.now()
  const all = (await window.desktop.diskRead(root))?.files || {}
  if (!Object.keys(all).length) return {}
  const recent = seen && window.desktop.termScan ? (await window.desktop.termScan(root, seen.at - 2000))?.files || {} : {}
  const prefix = layoutFor(pid).importPrefix
  const found = diskChanges(currentFiles(), all, recent, seen, prefix)
  keep(pid, started, new Set([...(seen?.paths || []), ...Object.keys(currentFiles()), ...Object.keys(all).map((p) => prefix + p)]))
  return found
}

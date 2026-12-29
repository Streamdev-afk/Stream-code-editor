// What can actually be run on this computer, so the AI stops asking for commands that do not exist.
// Desktop app: looked up with the real shell. Web: nothing can be run at all.
const PROGRAMS = ['node', 'npm', 'npx', 'yarn', 'pnpm', 'bun', 'deno', 'python', 'python3', 'py', 'pip', 'pip3', 'git', 'gh', 'docker', 'java', 'javac', 'gradle', 'flutter', 'dart', 'go', 'cargo', 'rustc', 'gcc', 'g++', 'make', 'cmake', 'php', 'composer', 'ruby', 'gem', 'dotnet', 'adb', 'curl', 'wget', 'tar', 'unzip', 'code']

const state = { os: '', has: null, missing: new Set() }

export const canRunCommands = () => typeof window !== 'undefined' && !!window.desktop?.isDesktop && !!window.desktop?.termRun
const isWindows = () => window.desktop?.platform === 'win32'

// runs a quick look-up in the background (not in the visible terminal) and returns what it printed
let probes = 0
async function quiet(folder, cmd) {
  const id = `probe${Date.now()}-${++probes}`
  let out = ''
  const off = window.desktop.onTermData(({ id: rid, chunk }) => { if (rid === id) out += chunk })
  try {
    await Promise.race([window.desktop.termRun(id, folder, folder, cmd), new Promise((r) => setTimeout(r, 15000))])
    await new Promise((r) => setTimeout(r, 50))
  } finally { off() }
  return out
}

const lookUp = (names) => (isWindows()
  ? `foreach($c in ${names.map((n) => `'${n}'`).join(',')}){ if(Get-Command $c -ErrorAction SilentlyContinue){ Write-Output "ION_HAS $c" } }; Write-Output ION_LOOKED`
  : `for c in ${names.map((n) => `'${n}'`).join(' ')}; do command -v "$c" >/dev/null 2>&1 && echo "ION_HAS $c"; done; echo ION_LOOKED`)

const found = (out) => new Set([...out.matchAll(/^ION_HAS (\S+)\s*$/gm)].map((m) => m[1]))

/** Looks once which programs are installed. Needs a folder to run in. */
export async function probeMachine(folder) {
  if (!canRunCommands() || !folder || state.has) return
  state.os = isWindows() ? 'Windows (PowerShell)' : window.desktop.platform === 'darwin' ? 'macOS' : 'Linux'
  const out = await quiet(folder, lookUp(PROGRAMS)).catch(() => '')
  if (/^ION_LOOKED/m.test(out)) state.has = found(out)
}

/** The program a command line starts, or '' when there is nothing to check (a path, a variable, an operator). */
export function programOf(cmd) {
  const words = String(cmd || '').trim().split(/\s+/)
  while (words.length && /^(\w+=\S*|&|sudo|env|call)$/i.test(words[0])) words.shift()
  const w = words[0] || ''
  return /^[A-Za-z][\w.+-]*$/.test(w) ? w : ''
}

/** false only when the computer really answered that it has no such command */
export async function commandExists(cmd, folder) {
  const name = programOf(cmd)
  if (!name || !canRunCommands() || !folder) return true
  if (state.has?.has(name)) return true
  const out = await quiet(folder, lookUp([name])).catch(() => '')
  if (!/^ION_LOOKED/m.test(out)) return true // could not tell (an unusual shell): let it run
  if (found(out).has(name)) { state.missing.delete(name); return true }
  state.missing.add(name)
  return false
}

export const NOT_FOUND = /command not found|is not recognized as (an internal|the name)|is not recognized as a name|CommandNotFoundException|: not found\s*$/im

export function noteMissing(cmd) {
  const name = programOf(cmd)
  if (name) { state.missing.add(name); state.has?.delete(name) }
}

export function describeMachine() {
  if (!canRunCommands()) return '## COMMANDS\nThis is the web editor: NO commands can be run here (no npm, node, python or git). Never add a run_command action and never say you will run something. If a command is needed, show it in a code block and say it runs in the desktop app or their own terminal.'
  const bits = ['## COMMANDS ON THIS COMPUTER (only ask to run programs that exist here)']
  if (state.os) bits.push(`System: ${state.os}.${state.os.startsWith('Windows') ? ' Use PowerShell commands, never Linux ones such as export, touch, rm -rf or grep.' : ''}`)
  if (state.has) bits.push(`Installed: ${[...state.has].join(', ') || 'none of the usual developer tools'}.`, `NOT installed: ${PROGRAMS.filter((p) => !state.has.has(p)).join(', ')}.`)
  if (state.missing.size) bits.push(`Already tried and not found, never use again: ${[...state.missing].join(', ')}.`)
  bits.push('Programs installed only inside the project are run through npm run or npx. If something needed is missing, say what to install instead of running it.')
  return bits.join('\n')
}

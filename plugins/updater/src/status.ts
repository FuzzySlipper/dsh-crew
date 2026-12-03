/** Reading the DSH checkout's version, its distance from upstream, and the last update run. */

export interface RepoStatus {
  readonly name: string
  readonly dir: string
  readonly branch: string
  readonly commit: string
  readonly subject: string
  readonly committedAt: string
  readonly upstream: string | null
  readonly upstreamCommit: string | null
  readonly behind: number | null
  readonly ahead: number | null
  readonly dirty: boolean
  readonly version: string | null
  readonly upstreamVersion: string | null
  readonly error: string | null
}

export interface RunStatus {
  readonly state: 'none' | 'running' | 'succeeded' | 'failed' | 'interrupted'
  readonly unit: string | null
  readonly startedAt: string | null
  readonly endedAt: string | null
  readonly exitCode: number | null
  readonly log: string
}

/** The run record as run-update.sh writes it, with a running record whose unit has gone read as interrupted. */
export function readRun(recordText: string | null, logText: string | null, unitActive: boolean | null, tailLines = 80): RunStatus {
  const log = tail(logText ?? '', tailLines)
  if (recordText === null) return { state: 'none', unit: null, startedAt: null, endedAt: null, exitCode: null, log }
  let record: Partial<{ state: string, unit: string, startedAt: string, endedAt: string | null, exitCode: number | null }>
  try { record = JSON.parse(recordText) } catch { return { state: 'none', unit: null, startedAt: null, endedAt: null, exitCode: null, log } }
  let state: RunStatus['state'] = record.state === 'running' || record.state === 'succeeded' || record.state === 'failed' ? record.state : 'none'
  if (state === 'running' && unitActive === false) state = 'interrupted'
  return {
    state,
    unit: record.unit || null,
    startedAt: record.startedAt ?? null,
    endedAt: record.endedAt ?? null,
    exitCode: typeof record.exitCode === 'number' ? record.exitCode : null,
    log,
  }
}

/** The last lines of a log, without a trailing blank line. */
export function tail(text: string, lines: number): string {
  const all = text.replace(/\s+$/, '').split('\n')
  return all.slice(Math.max(0, all.length - lines)).join('\n')
}

/** A package.json's version field, or null. */
export function versionOf(packageJson: string | null): string | null {
  if (packageJson === null) return null
  try {
    const value = (JSON.parse(packageJson) as { version?: unknown }).version
    return typeof value === 'string' ? value : null
  } catch { return null }
}

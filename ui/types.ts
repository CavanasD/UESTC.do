export type Task = {
  id: string
  title: string
  state: string
  source: string
  due: string
  kind: string
  reminders: number[]
  place: string
  notes: string
  link: string
  course: string
  examType?: string
  examTerm?: string
  examEnd?: string
  seat?: string
  series?: string
  change?: boolean
  created: number
}
export type Group = { id: string; name: string; course?: string }
export type AppState = {
  platform: 'darwin' | 'linux' | 'win32'
  demo: boolean
  tasks: Task[]
  weq: {
    groups: Group[]
    missing: string[]
    error: string
    connected: boolean
    last: number
    mode?: 'file' | 'notices' | 'desktop'
    progress?: Record<
      string,
      { latest: number; checked: number; backfilling: boolean; failed?: boolean; skipped?: boolean }
    >
  }
  bridge: { ready: boolean; checked: number; expires: number; error: string }
  feeds: Record<string, { url: string; keywords: string }>
  feedErrors: Record<string, string>
  checked: Record<string, number>
  sites: Record<string, number>
  academic: {
    enabled?: boolean
    expired?: boolean
    busy: boolean
    last?: number
    attempt?: number
    found?: string[]
    selectionClosed?: boolean
    event?: string
    problem?: string
  }
  semester: string
  updateUrl: string
}
export type Run = (name: string, x?: any, msg?: string) => Promise<any>
declare global {
  interface Window {
    campus: { invoke: Run; on: (cb: (text?: string, source?: string) => void) => () => void }
  }
}

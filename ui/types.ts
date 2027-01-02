export type View = '今天' | '待办' | '收件箱' | '日历' | '课表'
export type Setting =
  '通用' | '账户' | 'QQ 群聊' | '成电教务' | '学习平台' | '校园公告' | '浏览器' | '智能整理' | '密码库'
export type VaultState = {
  created: boolean
  unlocked: boolean
  idasReady: boolean
  sites: { site: string; auto: boolean; idas?: boolean }[]
  device?: {
    label: 'Touch ID' | 'Windows Hello'
    enabled: boolean
    available: boolean
    ready: boolean
    sessionOnly: boolean
  }
}
export type Slot = { start: string; end: string }
export type Plan = {
  state: string
  priority: number
  reason: string
  conflict: boolean
  courseEnds?: string
  conflictWith?: string
  estimated: number
  reserved: number
  unscheduled: number
  slack: number | null
  blocks: Slot[]
  review?: Slot[]
}
export type Proposal = {
  id: string
  title: string
  reason: string
  bucket: string
  minutes: number
  stamp: string
}
export type Decision = {
  action: 'add' | 'reschedule' | 'cancel'
  score: number
  reasons: string[]
  related?: string
  ambiguous?: boolean
  weekdayConflict?: boolean
  alternateDay?: string
}
export type Task = {
  id: string
  title: string
  state: string
  source: string
  due: string
  ends?: string
  kind: string
  reminders: number[]
  place: string
  notes: string
  link: string
  course: string
  examNotice?: {title: string; link: string}
  noticeFor?: string
  examType?: string
  examTerm?: string
  examEnd?: string
  seat?: string
  series?: string
  sequence?: number
  change?: boolean
  created: number
  completedAt?: number
  sent?: number
  important?: boolean
  importance?: number
  assignment?: boolean
  minutes?: number
  decision?: Decision
  suggestion?: Proposal
  deadlineOnly?: boolean
  learning?: {
    site: string
    list?: string
    reason: string
    state: string
    term: string
    due: string
    limitMinutes?: number
    singleAttempt?: boolean
    changed: number
  }
  courseTerm?: string
  tone?: string
  period?: number
  lastPeriod?: number
  week?: number
  virtual?: boolean
  focusFor?: string
  parentId?: string
}
export type Lesson = Pick<
  Task,
  'title' | 'due' | 'ends' | 'place' | 'course' | 'week' | 'period' | 'lastPeriod' | 'tone'
> & { identity: string }
export type Term = {
  first: string
  key: string
  updated: number
  estimated: boolean
  lead?: number
  lessons: Lesson[]
}
export type Group = { id: string; name: string; course?: string }
export type Profile = { id: string; name: string; qq: string; custom: string; paired: boolean
  avatarAt:number
  frame:'auto'|'none'|'ginkgo'|'orbit'|'aurora'
  framed:boolean
}
export type AIConfig = {
  base: string
  protocol: string
  model: string
  automatic: boolean
  checked?: number
  detected?: string
  elapsed?: number
  problem?: string
  hasKey?: boolean
  busy?: boolean
}
export type CourseSeats = {
  sc: number
  lc: number
  coc: number
  ac: number
  bc: number
  cc: number
}
export type CourseArrange = {
  weekDay: number
  startUnit: number
  endUnit: number
  weekStateText: string
  rooms: string
}
export type CourseCandidate = {
  id: number
  profileId: number
  profileName: string
  no: string
  name: string
  code: string
  credits: number
  courseTypeName: string
  teachers: string
  campus: string
  remark: string
  examArrange: string
  scheduled: boolean
  period?: number | null
  weekHour?: number | null
  startWeek?: number | null
  endWeek?: number | null
  revertCount?: number | null
  withdrawable: boolean
  crossCollege: boolean
  isRestudy: boolean
  elected: boolean
  weight?: number | null
  seats?: CourseSeats | null
  arrange: CourseArrange[]
  remaining: number | null
  full: boolean
  conflict: boolean
  conflictsWith?: string[]
  wished: boolean
  wishPriority?: number | null
  places: string
}
export type CourseWish = {
  id: string
  lessonId?: number | null
  profileId?: number | null
  code: string
  name: string
  teachers: string
  campus: string
  priority: number
  note: string
  addedAt: number
  found: boolean
  available: boolean
  full: boolean
  remaining: number | null
  elected: boolean
  lessonCount: number
  best?: CourseCandidate | null
}
export type CourseState = {
  term: string
  open: boolean
  problem: string
  courses: CourseCandidate[]
  wishlist: CourseWish[]
  stats: Record<string, number>
}

export type AppState = {
  epoch: string
  platform: 'darwin' | 'linux' | 'win32'
  continuousCorners: boolean
  demo: boolean
  version: string
  updates: {
    engine: string
    ui: string
    pending?: string
    checking: boolean
    problem?: string
  } | null
  profile: string
  profiles: Profile[]
  preferences: {
    theme: 'system' | 'dark' | 'light'
    palette: keyof typeof import('../src/palettes.mjs').palettes
    notifications: boolean
    weekends: boolean
    focus: boolean
    calendar: '日' | '周' | '月' | '时间线'
    zoom: number
    history: boolean
    routine: { start: number; end: number; target: number; session: number; transit: number }
  }
  tasks: Task[]
  deadlines: { id: string; key: string; stage: number; left: number }[]
  lessons: Task[]
  plan: Record<string, Plan> | null
  weq: {
    unlocking: boolean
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
  assistant: AIConfig
  browser: { paired: boolean; last?: number; error?: string }
  learning: Record<
    string,
    {
      follow?: {
        count: number
        scanned?: number
        loaded?: number
        missed?: string[]
        issues?: Record<string, number>
        busy: boolean
        connected?: boolean
        enabled?: boolean
        login?: boolean
        checked?: number
        failed?: number
        term?: string
        mismatch?: boolean
      }
      last: number
      via: string
      appLogin?: boolean
      browserLogin?: boolean
      connected?: boolean
      courses: {
        list?: string
        name: string
        term: string
        done: number | null
        total: number | null
        ends: string
        closed: boolean
      }[]
    }
  >
  feeds: Record<string, { url: string; keywords: string; browser?: boolean }>
  feedErrors: Record<string, string>
  checked: Record<string, number>
  sites: Record<string, number>
  academic: {
    gradeTerms: string[]
    enabled?: boolean
    expired?: boolean
    verification?: boolean
    busy: boolean
    last?: number
    attempt?: number
    found?: string[]
    selectionClosed?: boolean
    event?: string
    problem?: string
  }
  timetable: {
    current: string
    selected: string
    terms: string[]
    courses: Record<string, Term>
    starts: Record<string, string>
  }
  semester: string
  courses: { at: number; busy: boolean; revision: number; terms: string[] }
  updateUrl: string
}
export type Run = (name: string, x?: any, message?: string, undo?: boolean) => Promise<any>
export type Notice = { epoch: string } & (
  | { kind: 'reminders'; ids: string[] }
  | { kind: 'login'; site: string; verification?: boolean }
  | { kind: 'inbox' | 'today' }
  | { kind: 'settings'; tab: Setting }
)
export type CalendarTarget = { id: string; at: string }
export type AppTools = {
  s: AppState
  run: Run
  view: View
  day: string
  now: string
  events: Task[]
  byId: Map<string, Task>
  calendarTarget: CalendarTarget | null
  goto: (v: View, day?: string | CalendarTarget) => void
  pick: (day: string) => void
  edit: (task?: Partial<Task>) => void
  settings: (t?: Setting) => void
  search: () => void
  organize: (ids?: string[]) => void
  notify: (text: string, kind?: 'success' | 'error' | 'undo', action?: MessageAction) => void
  promptLogin: (site: string, direct?: boolean, verification?: boolean) => void
}
export type MessageAction = { label: string; run: () => void }
declare global {
  interface Window {
    campus: {
      invoke: Run
      vault:(operation:string,input?: Record<string,unknown>)=>Promise<{status?:VaultState; error?:string}>
      onLock:(callback:()=>void)=>()=>void
      on: (cb: (text?: string, source?: string, target?: Notice) => void) => () => void
    }
  }
}

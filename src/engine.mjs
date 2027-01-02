import { courseNameKey } from './course-name.mjs'
import { courseEndDates } from './learning/course-end.mjs'
import { isAssignment, importanceOf } from './attention.mjs'

import { Lithium } from './lithium.mjs'
export { binaryName } from './updates/lithium.mjs'

export class Engine extends Lithium {
  constructor(file) {
    super('agenda', file)
  }
}
export const defaultEngine = new Engine()

export function facts(tasks, endsById) {
  return tasks.map((t) => {
    const importance = importanceOf(t)
    return {
      id: t.id,
      course: courseNameKey(t.course),
      courseEnds: endsById?.get(t.id),
      title: t.title,
      kind: t.kind,
      state: t.state,
      due: t.due || '',
      end: t.examEnd || t.ends || '',
      scope: t.scope,
      sent: t.sent,
      place: t.place || '',
      signature: t.signature,
      parentId: t.parentId,
      estimatedByModel: !!t.organized,
      minutes: t.learning?.limitMinutes
        ? Math.max(t.minutes || 0, t.learning.limitMinutes)
        : t.minutes,
      uninterrupted: !!(t.learning?.limitMinutes || t.learning?.singleAttempt),
      assignment: isAssignment(t),
      importance,
      important: importance > 0,
      deadlineOnly: t.deadlineOnly,
    }
  })
}

export async function planFor(store, tasks) {
  const routine = store.get('preferences', {}).routine
  const revision =
    JSON.stringify(routine || {}) + ':' + store.revision + ':' + Math.floor(Date.now() / 60000)
  if (store.schedule?.revision !== revision) {
    const job = store.engine
      .run({ tasks: facts(tasks, courseEndDates(store, tasks)), plan: true, routine })
      .then((r) => Object.fromEntries(r.plan.map((p) => [p.id, p])))
    store.schedule = { job, revision }
    job.catch(() => {
      if (store.schedule?.job === job) store.schedule = null
    })
  }
  return store.schedule.job
}

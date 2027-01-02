import { digest } from './keys.mjs'
import { facts } from './engine.mjs'
import { extract as legacyCandidate, defaults } from './dates.mjs'
import { courseNameKey } from './course-name.mjs'
import { normalizeExam } from './exams.mjs'
import { canExpireMessage } from './message-state.mjs'

const tails = new WeakMap()
const PAGE = 300
function identity(key) {
  return digest('qq:message:' + key)
}
function asMessage(e, group, id, account) {
  return {
    id,
    scope: digest(account + ':' + group.id),
    course: courseNameKey(group.course),
    text: e.text.slice(0, 4096),
    broadcast: !!e.mentionAll,
    sent: Math.trunc(e.sendTime),
    speaker: e.speaker || '',
  }
}
function reference(notes) {
  const link = notes.match(/https:\/\/[^\s，。；！？、）]+/)?.[0] || ''
  if (!URL.canParse(link) || link.length > 2048) return ''
  const u = new URL(link)
  return !u.username && !u.password ? link : ''
}
const titleKey = (source, text) => digest(source + '\n' + text.slice(0, 1200).trim())
function editable(t) {
  return ['inbox', 'expired'].includes(t.state) && !t.reviewed && !t.organized
}
function matchPrior(rows, batch, fresh) {
  const byKey = new Map(),
    old = new Map()
  for (const task of rows) {
    if (!task.source.startsWith('QQ · ')) continue
    if (task.messageId) {
      byKey.set(task.messageId + ':' + task.fragment, task)
    } else if (task.notes) {
      const k = titleKey(task.source, task.notes)
      if (!old.has(k)) old.set(k, [])
      old.get(k).push(task)
    }
  }
  for (const m of batch) {
    const item = fresh.get(m.id)
    if (!item.seen || byKey.has(m.id + ':0')) continue
    const list = old.get(titleKey('QQ · ' + item.g.name, m.text)) || []
    const index = list.findIndex((t) => !t.sent || t.sent === m.sent)
    if (index >= 0) byKey.set(m.id + ':0', list.splice(index, 1)[0])
  }
  return byKey
}
// The group scope and source id are independent of mutable names, titles and deadlines.
// Re-read inserts only missing fragments and may refresh untouched inbox rows in place.
function commitPage(store, decisions, batch, fresh, previous) {
  const related = new Map(),
    outputs = new Set(),
    changed = new Set()
  let added = 0,
    updated = 0
  for (const d of decisions) {
    const item = fresh.get(d.id)
    if (!item) continue
    const { message, g, seen } = item
    const ref = d.id + ':' + d.fragment
    const old = previous.get(ref)
    const target = d.related.startsWith('@') ? related.get(d.related) : d.related
    outputs.add(d.id)
    if (old) related.set('@' + ref, old.id)
    if (old && !editable(old)) continue
    if (item.recalled && !d.context.some((id) => !fresh.get(id)?.recalled)) continue
    const record = 'qq:item:' + ref
    if (d.duplicate) {
      if (target) related.set('@' + ref, target)
      if (old && old.id !== target) {
        store.put({
          ...old,
          messageId: d.id,
          scope: message.scope,
          sent: message.sent,
          fragment: d.fragment,
          state: 'dismissed',
          alarms: [],
          decision: {
            action: d.action,
            score: d.score,
            ambiguous: false,
            reasons: ['重复通知'],
            related: target || '',
          },
        })
        updated++
      }
      store.mark(record)
      continue
    }
    if (!old && store.seen(record)) continue
    if (
      !old &&
      seen &&
      !d.fragment &&
      !store.seen('qq:analyzed:' + d.id) &&
      legacyCandidate(message.text, message.sent * 1000)
    ) {
      // The old extractor had already surfaced this row and it has since been removed.
      store.mark(record)
      continue
    }
    const notes = [message.text, ...d.context.map((id) => fresh.get(id)?.message.text)]
      .filter(Boolean)
      .join('\n')
      .slice(0, 1800)
      .trim()
    const draft = {
      title: d.title,
      kind: d.kind,
      due: d.due,
      ends: d.end,
      ...(d.kind === '考试' ? { deadlineOnly: !!d.deadlineOnly } : {}),
      course: g.course || '',
      place: d.place,
      notes,
      link: reference(notes),
      reminders: defaults[d.kind] || [],
    }
    const info = {
      scope: message.scope,
      sent: message.sent,
      messageId: d.id,
      fragment: d.fragment,
      signature: d.signature,
      ...(d.kind === '考试' ? { examType: normalizeExam(d.title) } : {}),
      change: d.action !== 'add',
      decision: {
        action: d.action,
        reasons: d.reasons,
        score: d.score,
        related: target && target !== old?.id ? target : '',
        ambiguous: d.ambiguous,
        ...(d.weekdayConflict ? { weekdayConflict: true } : {}),
        ...(d.alternateDay ? { alternateDay: d.alternateDay } : {}),
      },
    }
    info.state = d.stale && canExpireMessage(info) ? 'expired' : 'inbox'
    const next = { ...draft, ...info }
    if (old && Object.entries(next).every(([k, v]) => JSON.stringify(v) === JSON.stringify(old[k])))
      continue
    const task = store.save(
      { ...draft, id: old?.id },
      { source: 'QQ · ' + g.name, inbox: true, analysis: true },
    )
    const value = { ...task, ...info, alarms: [] }
    if (!d.end) delete value.examEnd
    store.put(value)
    store.mark(record)
    related.set('@' + ref, task.id)
    changed.add(task.id)
    if (old) updated++
    else if (info.state === 'inbox') added++
  }
  for (const m of batch) {
    const { key, recalled } = fresh.get(m.id)
    if (recalled) continue
    // Keep old low-confidence rows recoverable under History. A user's
    // accepted, edited or explicitly restored task always wins.
    const old = previous.get(m.id + ':0')
    if (old && !old.sent && editable(old) && !outputs.has(m.id) && !changed.has(old.id)) {
      store.put({
        ...old,
        state: 'dismissed',
        alarms: [],
        sent: m.sent,
        scope: m.scope,
        messageId: m.id,
        fragment: 0,
        decision: {
          action: old.change ? 'reschedule' : 'add',
          reasons: ['缺少明确行动要求'],
          score: 0,
          ambiguous: true,
          related: '',
        },
      })
      store.mark('qq:item:' + m.id + ':0')
      updated++
    }
    store.mark(key)
    store.mark('qq:analyzed:' + m.id)
  }
  return { added, updated }
}

async function analyzePage(store, batch, fresh, active) {
  const scopes = new Set(batch.map((e) => e.scope))
  const courses = new Set(batch.map((e) => e.course).filter(Boolean))
  for (let retry = 0; retry < 4; retry++) {
    const revision = store.revision
    const rows = store.all()
    const previous = matchPrior(rows, batch, fresh)
    const own = new Set(batch.map((m) => m.id))
    const exclude = new Set(
      [...previous]
        .filter(([ref, t]) => own.has(ref.split(':')[0]) && editable(t))
        .map(([, t]) => t.id),
    )
    const known = rows
      .filter(
        (t) =>
          !exclude.has(t.id) &&
          !t.parentId &&
          (scopes.has(t.scope) || courses.has(courseNameKey(t.course))),
      )
      .slice(0, 2400)
    const { decisions, carry = [] } = await store.engine.run({
      messages: batch,
      tasks: facts(known),
    })
    if (!active()) throw Error('连接已取消')
    if (revision !== store.revision) continue
    const stats = store.transaction(() => commitPage(store, decisions, batch, fresh, previous))
    return { ...stats, carry: carry.map((i) => decisions[i]) }
  }
  throw Error('日程正在更新，请重试')
}
export function forgetContext(store) {
  tails.delete(store)
}
export async function ingestMessages(
  store,
  result,
  account,
  groups,
  active = () => true,
  report = null,
) {
  const missing = new Set(result.gaps || [])
  const selected = new Map(groups.map((g) => [g.id, g]))
  const fresh = new Map()
  for (const e of result.events) {
    const g = selected.get(e.convId)
    if (!g) continue
    if (e.type === 'mass') {
      missing.add(e.convId)
      continue
    }
    if (!Number.isSafeInteger(e.sendTime) || e.sendTime < g.since || !e.msgId || !e.text) continue
    const key = 'qq:' + account + ':' + g.id + ':' + e.msgId
    const seen = store.seen(key)
    if (!report && seen) continue
    const id = identity(key)
    fresh.set(id, { g, key, seen, message: asMessage(e, g, id, account) })
  }
  if (report) report.checked += fresh.size
  const memory = tails.get(store) || new Map()
  tails.set(store, memory)
  const now = Math.floor(Date.now() / 1000)
  for (const [scope, previous] of memory)
    if (previous[0].message.sent < now - 120) memory.delete(scope)
  const carry = new Map(report ? [] : memory)
  const messages = [...fresh.values()]
    .map((v) => v.message)
    .sort((a, b) => a.scope.localeCompare(b.scope) || a.sent - b.sent)
  let n = 0
  for (let i = 0; i < messages.length; i += PAGE) {
    if (!active()) return n
    const page = messages.slice(i, i + PAGE)
    const scopes = Map.groupBy(page, (m) => m.scope)
    const context = []
    // Carry only the live notice and its accepted details for each group.
    // Acknowledgements never become tasks or persist between requests.
    for (const [scope, list] of scopes) {
      const prior = carry.get(scope)
      if (!prior) continue
      const age = list[0].sent - prior[0].message.sent
      if (age < 0 || age > 120 || prior.at(-1).message.sent > list[0].sent) continue
      for (const entry of prior) {
        const { message } = entry
        fresh.set(message.id, { ...entry, seen: true, recalled: true })
        context.push(message)
      }
    }
    const batch = context.concat(page)
    const stats = await analyzePage(store, batch, fresh, active)
    if (!active()) return n
    n += stats.added
    if (report) report.updated += stats.updated
    for (const scope of scopes.keys()) carry.delete(scope)
    for (const d of stats.carry) {
      const entries = [d.id, ...d.context].map((id) => fresh.get(id))
      carry.set(entries[0].message.scope, entries)
    }
    for (const [scope, list] of scopes) {
      const latest = list.at(-1).sent
      if (latest < now - 120 || memory.get(scope)?.at(-1).message.sent > latest) continue
      const next = carry.get(scope)
      if (next && next[0].message.sent >= now - 120) memory.set(scope, next)
      else memory.delete(scope)
    }
  }
  if (missing.size && active())
    store.set('missing', [...new Set([...store.get('missing', []), ...missing])])
  return n
}

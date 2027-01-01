import { digest, facts } from './engine.mjs'

function asMessage(e, group, id, account) {
  return {
    id,
    scope: digest(account + ':' + group.id),
    course: group.course || '',
    text: e.text.slice(0, 4096),
    broadcast: !!e.mentionAll,
    sent: Math.trunc(e.sendTime),
    speaker: e.speaker || '',
  }
}
export async function ingestMessages(store, result, account, groups, active = () => true) {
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
    if (store.seen(key)) continue
    const id = digest(key)
    fresh.set(id, { g, key, message: asMessage(e, g, id, account) })
  }
  let n = 0
  const messages = [...fresh.values()].map((v) => v.message).sort((a, b) => a.sent - b.sent)
  // Compare each page to its predecessors; keep every insert and its cursor id atomic.
  for (let i = 0; i < messages.length; i += 300) {
    if (!active()) return n
    const batch = messages.slice(i, i + 300)
    const scopes = new Set(batch.map((e) => e.scope)),
      courses = new Set(batch.map((e) => e.course).filter(Boolean))
    const known = store
      .all()
      .filter((t) => scopes.has(t.scope) || courses.has(t.course))
      .slice(0, 2400)
    const { decisions } = await store.engine.run({ messages: batch, tasks: facts(known) })
    if (!active()) return n
    const related = new Map()
    store.transaction(() => {
      for (const d of decisions) {
        const item = fresh.get(d.id)
        if (!item || d.duplicate || store.seen(item.key)) continue
        const { message, g } = item
        const notes = [message.text, ...d.context.map((id) => fresh.get(id)?.message.text)]
          .filter(Boolean)
          .join('\n')
        let link = notes.match(/https:\/\/[^\s，。；！？、）]+/)?.[0] || ''
        if (
          !URL.canParse(link) ||
          new URL(link).username ||
          new URL(link).password ||
          link.length > 2048
        )
          link = ''
        const task = store.save(
          {
            title: d.title,
            kind: d.kind,
            due: d.due,
            place: d.place,
            course: g.course,
            notes,
            link,
          },
          { source: 'QQ · ' + g.name, inbox: true, change: d.action !== 'add' },
        )
        const target = d.related.startsWith('@') ? related.get(d.related) : d.related
        related.set('@' + d.id + ':' + d.fragment, task.id)
        store.put({
          ...task,
          sent: message.sent,
          scope: message.scope,
          signature: d.signature,
          ends: d.end,
          decision: {
            action: d.action,
            reasons: d.reasons,
            score: d.score,
            related: target || '',
            ambiguous: d.ambiguous,
          },
          state: d.stale && d.action === 'add' ? 'expired' : 'inbox',
        })
        n++
      }
      for (const m of batch) store.mark(fresh.get(m.id).key)
    })
  }
  if (missing.size && active())
    store.set('missing', [...new Set([...store.get('missing', []), ...missing])])
  return n
}

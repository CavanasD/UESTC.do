export const batchSize = 18
export const canOrganize = (t) =>
  !!t && ['inbox', 'open', 'late'].includes(t.state) && !['课程', '日程'].includes(t.kind)

export const needsSuggestion = (t) =>
  canOrganize(t) && t.state === 'inbox' && !t.suggestion && !t.organized

// Keep IDs, not message content. A batch stays in the queue until it settles so
// a simultaneous group sync cannot enqueue it twice. Recheck eligibility on read.
export class InboxQueue {
  constructor(blocked, run) {
    this.blocked = blocked
    this.run = run
    this.clear()
  }
  clear() {
    clearTimeout(this.timer)
    this.timer = null
    this.ids = new Set()
  }
  add(tasks) {
    for (const t of tasks) if (needsSuggestion(t)) this.ids.add(t.id)
    this.resume()
  }
  resume() {
    if (this.timer || this.running || !this.ids.size || this.blocked()) return
    this.timer = setTimeout(() => void this.next(), 3500)
  }
  async next() {
    this.timer = null
    if (this.blocked() || this.running || !this.ids.size) return
    const queue = this.ids
    const batch = []
    for (const id of queue) {
      batch.push(id)
      if (batch.length === batchSize) break
    }
    this.running = true
    try {
      await this.run(batch)
      for (const id of batch) queue.delete(id)
    } catch {
      // Stop on provider failure. Never replay a failed request in a tight loop.
      // Changing providers creates a separate queue while the old one settles.
      queue.clear()
    } finally {
      this.running = false
      this.resume()
    }
  }
}

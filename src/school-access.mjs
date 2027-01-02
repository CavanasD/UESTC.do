// Serialize IDAS navigation for the two school sites in one local profile.
// The visible window owns authentication until its service accepts the login.
export class SchoolAccess {
  #tail = Promise.resolve()
  #active
  #closed = false

  get busy() {
    return !!this.#active
  }
  get owner() {
    return this.#active?.handle
  }
  owns(handle) {
    return !!handle && handle === this.owner
  }
  focus() {
    if (!this.#active) return false
    this.#active.focus()
    return true
  }
  begin(site, handle, focus) {
    if (this.busy || this.#closed) return
    this.#active = { site, handle, focus }
    this.interrupt?.()
  }
  finish(handle, authorized = false) {
    if (!this.owns(handle)) return
    const { site } = this.#active
    this.#active = null
    this.resume?.(site, authorized)
  }
  navigate(work) {
    const job = this.#tail.then(() => (this.#closed || this.busy ? null : work()))
    this.#tail = job.catch(() => {})
    return job
  }
  dispose() {
    this.interrupt = this.resume = null
    this.#active = null
    this.#closed = true
  }
}

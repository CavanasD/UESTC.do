import { readLimited } from './component.mjs'

const day = 86_400_000
const avatarHosts = ['q1.qlogo.cn', 'q2.qlogo.cn', 'q.qlogo.cn', 'thirdqq.qlogo.cn']
const frameHosts = ['gxh.vip.qq.com', 'i.gtimg.cn', 'qzonestyle.gtimg.cn', 'p.qpic.cn']

function official(input, hosts) {
  const value = typeof input === 'string' ? input : input?.url
  if (typeof value !== 'string' || value.length > 2048) return null
  try {
    const u = new URL(value)
    if (u.protocol === 'https:' && !u.username && !u.password && hosts.includes(u.host)) return u
  } catch {}
  return null
}

async function thumbnail(url, image) {
  if (!url) return null
  const response = await fetch(url, {
    signal: AbortSignal.timeout(8000),
    credentials: 'omit',
    redirect: 'error',
  })
  if (!/^image\/(?:png|jpeg|gif|webp)(?:;|$)/i.test(response.headers.get('content-type') || '')) {
    await response.body?.cancel()
    return null
  }
  const bytes = await readLimited(response, 512 * 1024)
  const source = image.createFromBuffer(bytes)
  const { width, height } = source.getSize()
  if (source.isEmpty() || Math.min(width, height) < 24 || Math.max(width, height) > 2048)
    return null
  const edge = Math.min(144, width, height)
  return source.resize({ width: edge, height: edge, quality: 'best' }).toPNG()
}

// Cache re-encoded thumbnails separately from the account list. Only a
// revision travels with each agenda update. URLs stay in the main process.
export class Avatars {
  constructor(db, image) {
    this.db = db
    this.image = image
    this.pending = new Map()
    this.retry = new Map()
    db.exec(`CREATE TABLE IF NOT EXISTS portraits(
      id TEXT PRIMARY KEY, qq TEXT, picture BLOB, pendant BLOB,
      style TEXT NOT NULL DEFAULT 'auto', updated INTEGER DEFAULT 0
    )`)
  }
  read(id) {
    const row = this.db
      .prepare(
        `SELECT picture, pendant FROM portraits
      JOIN profiles USING(id,qq) WHERE id=?`,
      )
      .get(id)
    const data = (bytes) =>
      bytes?.length ? 'data:image/png;base64,' + Buffer.from(bytes).toString('base64') : ''
    return { picture: data(row?.picture), pendant: data(row?.pendant) }
  }
  style(id, choice) {
    if (!['auto', 'none', 'ginkgo', 'orbit', 'aurora'].includes(choice))
      throw Error('请选择头像装扮')
    this.db
      .prepare(
        `INSERT INTO portraits (id,qq,style) SELECT id,qq,? FROM profiles WHERE id=?
      ON CONFLICT(id) DO UPDATE SET style=excluded.style`,
      )
      .run(choice, id)
  }
  refresh(id, identity, force = false) {
    const profile = this.db
      .prepare(
        `SELECT p.qq, art.updated, art.pendant IS NOT NULL AS framed
      FROM profiles p LEFT JOIN portraits art USING(id,qq) WHERE p.id=? AND p.active=1`,
      )
      .get(id)
    if (!this.image || !/^[1-9]\d{4,11}$/.test(profile?.qq)) return false
    const { qq, updated, framed } = profile
    const frame = official(identity?.pendant, frameHosts)
    const key = id + '/' + qq + (frame ? '/frame' : '')
    if (this.pending.has(key)) return this.pending.get(key)
    if (
      !force &&
      (this.retry.get(key) > Date.now() || (Date.now() - updated < day && (!frame || framed)))
    )
      return false
    const url =
      official(identity?.picture, avatarHosts) ||
      new URL('https://q1.qlogo.cn/g?b=qq&nk=' + qq + '&s=100')
    const job = Promise.all([
      thumbnail(url, this.image).catch(() => null),
      thumbnail(frame, this.image).catch(() => null),
    ])
      .then(([picture, pendant]) => {
        if (this.closed || (!picture && !pendant)) return false
        const write = this.db
          .prepare(
            `INSERT INTO portraits (id,qq,picture,pendant,updated)
        SELECT id,qq,?,?,? FROM profiles WHERE id=? AND qq=? AND active=1
        ON CONFLICT(id) DO UPDATE SET
        picture=COALESCE(excluded.picture,portraits.picture),
        pendant=COALESCE(excluded.pendant,portraits.pendant),
        updated=excluded.updated`,
          )
          .run(picture, pendant, Date.now(), id, qq)
        return !!write.changes
      })
      .finally(() => {
        this.pending.delete(key)
        this.retry.set(key, Date.now() + 600_000)
      })
    this.pending.set(key, job)
    return job
  }
}

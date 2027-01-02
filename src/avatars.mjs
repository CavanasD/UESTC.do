import { readLimited } from './component.mjs'

const day = 86_400_000
const avatarHosts = ['q1.qlogo.cn', 'q2.qlogo.cn', 'q.qlogo.cn', 'thirdqq.qlogo.cn']
const frameHosts = [
  'tianquan.gtimg.cn',
  'gxh.vip.qq.com',
  'i.gtimg.cn',
  'qzonestyle.gtimg.cn',
  'p.qpic.cn',
]

function official(input, hosts) {
  const value = typeof input === 'string' ? input : input?.url
  if (typeof value !== 'string' || value.length > 2048) return null
  try {
    const u = new URL(value)
    if (u.protocol === 'https:' && !u.username && !u.password && hosts.includes(u.host)) return u
  } catch {}
  return null
}

// QQ's newPreview2 may be APNG. Only keep the animation for a bounded
// square preview. Resizing via nativeImage would discard every later frame.
function animatedPreview(bytes) {
  if (bytes.length < 45 || bytes.toString('hex', 0, 8) !== '89504e470d0a1a0a') return false
  const edge = bytes.readUInt32BE(16)
  if (edge < 24 || edge > 768 || bytes.readUInt32BE(20) !== edge) return false
  for (let pos = 8; pos + 12 <= bytes.length;) {
    const length = bytes.readUInt32BE(pos)
    if (pos + length + 12 > bytes.length) return false
    const type = bytes.toString('ascii', pos + 4, pos + 8)
    if (type === 'IDAT') return false
    if (type === 'acTL' && length === 8) {
      const frames = bytes.readUInt32BE(pos + 8)
      return frames > 1 && frames <= 120 && frames * edge * edge <= 12_000_000
    }
    pos += length + 12
  }
  return false
}

function still(source, edge) {
  return source.resize({ width: edge, height: edge, quality: 'best' }).toPNG()
}

async function thumbnail(url, image, frame = false) {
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
  const bytes = await readLimited(response, frame ? 2 * 1024 * 1024 : 512 * 1024)
  const source = image.createFromBuffer(bytes)
  const { width, height } = source.getSize()
  if (source.isEmpty() || Math.min(width, height) < 24 || Math.max(width, height) > 2048)
    return null
  if (frame && new URL(url).hostname === 'tianquan.gtimg.cn' && animatedPreview(bytes)) return bytes
  return still(source, Math.min(frame ? 240 : 144, width, height))
}

async function loadFrame(identity, image) {
  const direct = official(identity?.pendant, frameHosts)
  const urls = new Set()
  if (/^[1-9]\d{0,14}$/.test(identity?.widget)) {
    const base = 'https://tianquan.gtimg.cn/faceAddon/item/' + identity.widget
    urls.add(base + '/newPreview2.png')
    urls.add(base + '/newPreview1.png')
  }
  if (direct) urls.add(direct.href)
  for (const url of urls) {
    const data = await thumbnail(url, image, true).catch(() => null)
    if (data) return data
  }
  return null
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
  read(id, reduceMotion = false) {
    const row = this.db
      .prepare(
        `SELECT picture, pendant FROM portraits
      JOIN profiles USING(id,qq) WHERE id=?`,
      )
      .get(id)
    const data = (bytes) =>
      bytes?.length ? 'data:image/png;base64,' + Buffer.from(bytes).toString('base64') : ''
    let pendant = row?.pendant && Buffer.from(row.pendant)
    if (reduceMotion && pendant && animatedPreview(pendant))
      pendant = still(this.image.createFromBuffer(pendant), Math.min(240, pendant.readUInt32BE(16)))
    return { picture: data(row?.picture), pendant: data(pendant) }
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
        `SELECT p.qq, art.picture IS NOT NULL AS hasPhoto, art.updated, art.pendant IS NOT NULL AS framed
      FROM profiles p LEFT JOIN portraits art USING(id,qq) WHERE p.id=? AND p.active=1`,
      )
      .get(id)
    if (!this.image || !/^[1-9]\d{4,11}$/.test(profile?.qq)) return false
    const { qq, updated, framed } = profile
    if (identity?.qq && identity.qq !== qq) return false
    const frame = identity?.widget || official(identity?.pendant, frameHosts)
    const remove = identity?.widget === null && !!framed
    const key = id + '/' + qq + (frame || remove ? '/frame' : '')
    if (this.pending.has(key)) return this.pending.get(key)
    const refreshPhoto = force || !profile.hasPhoto || Date.now() - updated >= day
    if (
      !force &&
      !remove &&
      identity?.widget === undefined &&
      (this.retry.get(key) > Date.now() || (!refreshPhoto && (!frame || framed)))
    )
      return false
    const url =
      official(identity?.picture, avatarHosts) ||
      new URL('https://q1.qlogo.cn/g?b=qq&nk=' + qq + '&s=100')
    const job = Promise.all([
      refreshPhoto ? thumbnail(url, this.image).catch(() => null) : null,
      remove ? null : loadFrame(identity, this.image),
    ])
      .then(([picture, pendant]) => {
        if (this.closed || (!picture && !pendant && !remove)) return false
        const write = this.db
          .prepare(
            `INSERT INTO portraits (id,qq,picture,pendant,updated)
        SELECT id,qq,?,?,? FROM profiles WHERE id=? AND qq=? AND active=1
        ON CONFLICT(id) DO UPDATE SET
        picture=COALESCE(excluded.picture,portraits.picture),
        pendant=CASE WHEN ? THEN NULL ELSE COALESCE(excluded.pendant,portraits.pendant) END,
        updated=excluded.updated`,
          )
          .run(picture, pendant, Date.now(), id, qq, Number(remove))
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

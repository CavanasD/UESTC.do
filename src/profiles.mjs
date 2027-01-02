import { DatabaseSync } from 'node:sqlite'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { mkdirSync } from 'node:fs'
import { Avatars } from './avatars.mjs'

function name(value) {
  return typeof value === 'string'
    ? value
        .replace(/[\p{Cc}]/gu, '')
        .trim()
        .slice(0, 32)
    : ''
}
function qq(value) {
  const id = String(value || '').trim()
  if (id && !/^[1-9]\d{4,11}$/.test(id)) throw Error('请检查 QQ 号')
  return id
}

export class Profiles {
  constructor(root, demo = false, image) {
    this.root = root
    this.db = new DatabaseSync(demo ? ':memory:' : join(root, 'profiles.sqlite'))
    this.db.exec(
      'CREATE TABLE IF NOT EXISTS profiles(id TEXT PRIMARY KEY,name TEXT,qq TEXT,nickname TEXT,account TEXT,active INTEGER);',
    )
    this.db
      .prepare('INSERT OR IGNORE INTO profiles VALUES(?,?,?,?,?,?)')
      .run('local', '', '', '', '', 1)
    this.avatars = new Avatars(this.db, demo ? null : image)
    this.db.exec(`CREATE TRIGGER IF NOT EXISTS portrait_owner AFTER UPDATE OF qq ON profiles
      WHEN OLD.qq<>NEW.qq BEGIN DELETE FROM portraits WHERE id=OLD.id; END`)
    this.id = this.db.prepare('SELECT id FROM profiles WHERE active=1').get()?.id || 'local'
  }
  all() {
    return this.db
      .prepare(
        `SELECT p.id,name,p.qq,nickname,account,style,updated,pendant IS NOT NULL AS framed FROM profiles p
       LEFT JOIN portraits USING(id,qq) ORDER BY p.rowid`,
      )
      .all()
      .map((p) => ({
        id: p.id,
        name: p.name || p.nickname || (p.qq ? 'QQ ' + p.qq.slice(-4) : '我的日程'),
        qq: p.qq,
        paired: !!p.account,
        avatarAt: p.updated || 0,
        frame: p.style || 'auto',
        framed: !!p.framed,
        custom: p.name,
      }))
  }
  dir(id = this.id) {
    if (id === 'local') return this.root
    if (!/^[a-f0-9-]{36}$/.test(id)) throw Error('用户无效')
    const dir = join(this.root, 'profiles', id)
    mkdirSync(dir, { recursive: true, mode: 0o700 })
    return dir
  }
  check(id, number, account = '') {
    if (!number && !account) return
    const row = this.db
      .prepare(
        "SELECT id FROM profiles WHERE id<>? AND ((qq=? AND qq<>'') OR (account=? AND account<>''))",
      )
      .get(id, number, account)
    if (row) throw Error('此 QQ 已关联其他用户，请直接切换')
  }
  create(input) {
    const number = qq(input.qq),
      label = name(input.name)
    if (!label && !number) throw Error('填写昵称或 QQ 号')
    const id = randomUUID()
    this.check(id, number)
    this.db.prepare('INSERT INTO profiles VALUES(?,?,?,?,?,?)').run(id, label, number, '', '', 0)
    return id
  }
  update(input) {
    const row = this.db.prepare('SELECT * FROM profiles WHERE id=?').get(this.id)
    const number = qq(input.qq)
    if (row.account && row.qq && row.qq !== number) throw Error('请先断开 WeQ 再更换 QQ')
    this.check(this.id, number)
    this.db
      .prepare('UPDATE profiles SET name=?,qq=? WHERE id=?')
      .run(name(input.name), number, this.id)
  }
  bind(id, account, identity) {
    if (id !== this.id) throw Error('用户已切换')
    const row = this.db.prepare('SELECT * FROM profiles WHERE id=?').get(id)
    const number = qq(identity?.qq) || row.qq
    this.check(id, number, account)
    if (row.qq && number && row.qq !== number) throw Error('WeQ 当前 QQ 与此用户不一致')
    if (row.account && row.account !== account) throw Error('请先断开此前的账号')
    if (row.account === account && row.qq === number && row.nickname === name(identity?.nickname))
      return
    this.db
      .prepare('UPDATE profiles SET account=?,nickname=?,qq=? WHERE id=?')
      .run(account, name(identity?.nickname), number, id)
  }
  unbind() {
    this.db.prepare("UPDATE profiles SET account='' WHERE id=?").run(this.id)
  }
  use(id) {
    if (!this.db.prepare('SELECT 1 FROM profiles WHERE id=?').get(id)) throw Error('未找到用户')
    this.db.prepare('UPDATE profiles SET active=(id=?)').run(id)
    this.id = id
  }
  close() {
    this.avatars.closed = true
    this.db.close()
  }
}

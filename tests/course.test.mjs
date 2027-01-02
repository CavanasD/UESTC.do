import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Lithium } from '../src/lithium.mjs'

function course(id, name, sc, lc) {
  return {
    id,
    profileId: 10,
    profileName: 'A平台',
    name,
    code: 'CS' + id,
    credits: 3,
    teachers: '张老师',
    seats: { sc, lc, coc: 0, ac: sc, bc: 0, cc: 0 },
    arrange: [{ weekDay: 1, startUnit: 1, endUnit: 2, weekStateText: '1-16周', rooms: '品学楼A101' }],
  }
}

test('Lithium 选课核心评估心愿清单、冲突与名额', async () => {
  const worker = new Lithium('course')
  try {
    const added = await worker.run({
      op: 'wish',
      wishlist: [],
      action: {
        type: 'add',
        lessonId: 2,
        profileId: 10,
        code: 'CS2',
        name: '算法设计',
        teachers: '张老师',
        now: 100,
      },
    })
    assert.equal(added.wishlist.length, 1)
    assert.equal(added.wishlist[0].id, 'p10:l2')

    const result = await worker.run({
      op: 'evaluate',
      now: 100,
      platforms: [{ id: 10, title: 'A平台 第一轮' }],
      courses: [course(1, '数据结构', 80, 80), course(2, '算法设计', 10, 50)],
      wishlist: added.wishlist,
      busy: [{ weekDay: 1, startUnit: 2, endUnit: 3, name: '高等数学' }],
      query: { text: '', onlyAvailable: false, hideConflict: false, sort: 'remaining' },
    })
    assert.equal(result.stats.wishFound, 1)
    assert.equal(result.stats.wishAvailable, 1)
    assert.equal(result.courses[0].name, '算法设计')
    assert.equal(result.courses[0].remaining, 40)
    assert.equal(result.courses[0].wished, true)
    assert.equal(result.courses[0].conflict, true)
    assert.equal(result.courses[1].full, true)
    assert.equal(result.wishlist[0].best.name, '算法设计')

    const blocked = await worker.run({
      op: 'evaluate',
      now: 100,
      courses: [course(1, '数据结构', 80, 80), course(2, '算法设计', 10, 50)],
      wishlist: added.wishlist,
      busy: [],
      query: { text: '算法', onlyAvailable: true, hideConflict: true, sort: 'name' },
    })
    assert.equal(blocked.courses.length, 1)
    assert.equal(blocked.courses[0].name, '算法设计')

    const diff = await worker.run({
      op: 'diff',
      now: 100,
      previous: [course(2, '算法设计', 50, 50)],
      current: [course(2, '算法设计', 49, 50)],
      wishlist: added.wishlist,
    })
    assert.equal(diff.events[0].kind, 'opened')
    assert.match(diff.events[0].message, /有名额了/)

    const removed = await worker.run({
      op: 'wish',
      wishlist: added.wishlist,
      action: { type: 'remove', id: 'p10:l2' },
    })
    assert.equal(removed.wishlist.length, 0)
  } finally {
    worker.close()
  }
})

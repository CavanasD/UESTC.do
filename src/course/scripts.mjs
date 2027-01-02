// The signed-in EAMS document owns navigation. Only read links the index actually offers.
function readElectIndex(view) {
  const { document } = view
  const clean = (value) =>
    String(value ?? '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 160)
  const closed =
    /未到选课时间|选课尚未开始|当前没有开放的选课|不在选课时间|选课已结束|非规定时间/.test(
      document.body?.innerText ?? '',
    )
  const profiles = new Map()
  for (const section of document.querySelectorAll('[id^="electIndexNotice"]')) {
    if (!/^electIndexNotice\d+$/.test(section.id)) continue
    const title = clean(section.querySelector('h2')?.textContent)
    const term = clean(section.textContent).match(
      /(20\d\d\s*[-–—/]\s*20\d\d)\s*(?:学年)?\s*[-第]?\s*([一二三123])\s*(?:学期)?/,
    )
    for (const a of section.querySelectorAll('a[href]')) {
      let url
      try {
        url = new URL(a.href)
      } catch {
        continue
      }
      const id = url.searchParams.get('electionProfile.id')
      if (
        url.origin !== location.origin ||
        url.username ||
        url.password ||
        !/^\/eams\/stdElectCourse(?:!(?:defaultPage|index|courseTable|electionPage))?\.action$/.test(
          url.pathname,
        ) ||
        !/^[1-9]\d{0,12}$/.test(id) ||
        url.searchParams.getAll('electionProfile.id').length !== 1 ||
        /退课|提交|取消|删除/.test(a.textContent)
      )
        continue
      profiles.set(id, {
        href: url.href,
        id: Number(id),
        title,
        semester: term ? term[1] + '-' + term[2] : null,
        round: title.match(/第([一二三四五六七八九十百\d]+)轮/)?.[1] ?? null,
        platform: title.match(/([A-Za-z])平台/)?.[1]?.toUpperCase() ?? null,
        platformName: title.match(/[A-Za-z]平台\s*[（(]([^）)]+)[）)]/)?.[1] ?? null,
      })
      break
    }
  }
  if (profiles.size) return { profiles: [...profiles.values()] }
  return closed ? { closed: true } : null
}

function readElectionPage(view, profile) {
  const { document } = view
  if (/非规定时间|未到选课时间|选课已结束/.test(document.body?.innerText || ''))
    return { closed: true }
  const table = view.electCourseTable
  if (!table || typeof table.lessons !== 'function') return null
  const source = table.lessons().get()
  if (
    !Array.isArray(source) ||
    (table.config?.profileId && Number(table.config.profileId) !== profile.id)
  )
    return null
  const text = (value) =>
    String(value ?? '')
      .replace(/<[^>]*>|&nbsp;/gi, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 200)
  const number = (value) =>
    value != null && String(value).trim() && Number.isFinite(+value) ? +value : null
  const integer = (value) => (Number.isSafeInteger(number(value)) ? +value : null)
  const lessons = []
  for (const lesson of source) {
    const id = integer(lesson?.id)
    const name = text(lesson?.name)
    if (!id || id < 0 || !name) continue
    const seat = view.lessonId2Counts?.[id]
    const sc = integer(seat?.sc)
    const lc = integer(seat?.lc)
    const arrange = []
    for (const item of Array.isArray(lesson.arrangeInfo) ? lesson.arrangeInfo : []) {
      const weekDay = integer(item.weekDay),
        startUnit = integer(item.startUnit),
        endUnit = integer(item.endUnit)
      if (weekDay >= 1 && weekDay <= 7 && startUnit > 0 && endUnit >= startUnit)
        arrange.push({
          weekDay,
          startUnit,
          endUnit,
          weekStateText: text(item.weekStateText),
          rooms: text(item.rooms),
        })
    }
    lessons.push({
      id,
      name,
      profileId: profile.id,
      profileName: profile.platformName || profile.title,
      code: text(lesson.code),
      no: text(lesson.no),
      credits: number(lesson.credits) ?? 0,
      courseTypeName: text(lesson.courseTypeName),
      teachers: text(lesson.teachers),
      campus: text(lesson.campusName),
      remark: text(lesson.remark || lesson.electCourseRemark),
      examArrange: text(lesson.examArrange),
      scheduled: lesson.scheduled === true,
      period: integer(lesson.period),
      weekHour: integer(lesson.weekHour),
      startWeek: integer(lesson.startWeek),
      endWeek: integer(lesson.endWeek),
      revertCount: integer(lesson.revertCount),
      withdrawable: lesson.withdrawable === true,
      crossCollege: lesson.crossCollege === true,
      isRestudy: lesson.isRestudy === true,
      elected: lesson.elected === true,
      weight: number(document.getElementById('resultSpan' + id)?.textContent),
      seats: sc != null && sc >= 0 && lc > 0 ? { sc, lc } : null,
      arrange,
    })
    if (lessons.length > 5000) return { overflow: true }
  }
  return { lessons }
}

async function catalog(index, read) {
  if (location.origin !== 'https://eams.uestc.edu.cn' || !location.pathname.startsWith('/eams/'))
    return null
  const deadline = Date.now() + 17000
  const visit = async (url, extract) => {
    const frame = document.createElement('iframe')
    frame.hidden = true
    frame.src = url
    document.body.appendChild(frame)
    try {
      const until = Math.min(deadline, Date.now() + 6800)
      while (Date.now() < until) {
        await new Promise((done) => setTimeout(done, 175))
        const child = frame.contentWindow
        if (!child || !frame.contentDocument) return null
        if (child.location.href === 'about:blank' || child.document.readyState === 'loading')
          continue
        if (
          child.location.origin !== location.origin ||
          !child.location.pathname.startsWith('/eams/')
        )
          return null
        const result = extract(child)
        if (result) return result
      }
    } catch {
      return null
    } finally {
      frame.remove()
    }
  }
  const menu = await visit('/eams/stdElectCourse.action', index)
  if (!menu || menu.closed) return menu?.closed ? { status: 'closed' } : null
  const platforms = [],
    lessons = []
  let errors = 0
  for (const { href, ...profile } of menu.profiles) {
    if (Date.now() >= deadline) {
      errors++
      break
    }
    const page = await visit(href, (child) => read(child, profile))
    if (page?.closed) continue
    if (!page?.lessons || !profile.semester) {
      errors++
      continue
    }
    platforms.push(profile)
    lessons.push(...page.lessons)
  }
  if (!platforms.length) return errors ? null : { status: 'closed' }
  return { status: 'ok', platforms, lessons, partial: errors > 0 }
}

export const catalogCode =
  '(' +
  catalog.toString() +
  ')(' +
  readElectIndex.toString() +
  ',' +
  readElectionPage.toString() +
  ')'

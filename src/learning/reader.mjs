// Runs unchanged in isolated Electron frames and in the browser companion.
// Only visible task cards are projected, including a boolean for a personal mark.
export function visibleLearning(doc, site, courseCard, only) {
  const empty = { course: '', rows: [], courses: [] }
  if (!doc.body || /answering|takeexam/i.test(doc.location.pathname)) return empty
  if (
    /(?:passport|sso|login|authserver|sign-in)/i.test(doc.location.pathname) ||
    Array.from(doc.querySelectorAll('input[type=password]')).some(
      (el) => el.getClientRects().length,
    ) ||
    (site === '雨课堂' && /使用微信或雨课堂APP扫码登录/i.test(doc.body.innerText || ''))
  )
    return { ...empty, login: true }
  const visible = (el) =>
    el?.getClientRects().length &&
    el.checkVisibility?.({ visibilityProperty: true, opacityProperty: true }) !== false
  const text = (el) => (visible(el) ? (el.innerText || '').trim().replace(/\s+/g, ' ') : '')
  const find = (el, q) => text(el.querySelector(q))
  const courseTitle = doc.title?.replace(/[_\-]\s*中国大学MOOC.*$/, '').trim()
  const course = (
    find(
      doc,
      '.learn-sub-header-title,.courseName,.course-name,.courseTitle,.course-title,.m-learnhead h2,.course-info dd',
    ) ||
    (courseTitle &&
    !/^(?:课程|学习|空间|作业|任务|个人|考试|雨课堂|中国大学|测验|超星|登录|首页|学银|学习通|班级|教学)/.test(
      courseTitle,
    )
      ? courseTitle
      : '')
  ).slice(0, 80)
  const rows = [],
    courses = []
  const lines = (el) =>
    (el.innerText || '')
      .split(/\n/)
      .map((s) => s.trim())
      .filter(Boolean)
  const deadline =
    /(?:提交|考试|作业|补交|答题)?(?:截止|截至|结束)(?:于|时间|日期)?\s*[：:]?\s*((?:20\d\d[年./-])?\d{1,2}[月./-]\d{1,2}[日号]?(?:[T\s]*(?:周[一二三四五六日]\s*)?\d{1,2}[：:]\d\d(?::\d\d)?)?)/
  const range =
    /((?:(20\d\d)[年./-])?(\d{1,2})[月./-]\d{1,2}[日号]?)[T\s]*\d{1,2}[：:]\d\d(?::\d\d)?\s*(?:--?|~|～|—|–|至|到)\s*((?:20\d\d[年./-])?(\d{1,2})[月./-]\d{1,2}[日号]?)?[T\s]*(\d{1,2}[：:]\d\d)/
  const status =
    /已(?:过期|批阅|提交|完成|批改|计分|作答|结束|关闭|逾期|交卷|上交|截止|评分|取消|撤销|退回|补交|评阅|阅卷|做完|考完|学完|结课|交(?!人数|\d))|未(?:完成|提交|开始|交卷|作答|做|交)|待(?:重交|修改|提交|批阅|互评|完成|评分|批改|学习|重做|考试|参加)|答案已提交|提交成功|重新开放|打回|退回|重做中|需要重交|批阅中|等待批改|等待批阅|(?:可以|不允许|允许|禁止|不能|不可|可|去)补(?:交|做|考)|补交中|进行中|答题中|去完成|前往测验|前往作业|去做题|去考试|去提交/g
  if (!only && (site === '学习通' || site === '中国大学 MOOC')) {
    const card =
      site === '学习通' ? '.course-list .learnCourse,.course-list .course' : 'a.j-course-card-box'
    for (const el of Array.from(doc.querySelectorAll(card)).slice(0, 150)) {
      if (!visible(el)) continue
      const name = find(el, 'h3,.title .text,.title')
      const ls = lines(el)
      const ratio = ls.join(' ').match(/(?:任务点进度\s*[:：]?|已学)\s*(\d+)\s*\/\s*(\d+)/)
      const ends = ls.join(' ').match(/(20\d\d年\d+月\d+日)(?:学期结束|已结束)/)
      const list =
        site === '中国大学 MOOC' && courseCard
          ? [el, ...el.querySelectorAll('a[href]')]
              .filter(visible)
              .map((a) => courseCard(a.href))
              .find(Boolean)
          : ''
      if (name && (ratio || ends || list))
        courses.push({
          name: name.slice(0, 80),
          done: ratio ? Number(ratio[1]) : null,
          total: ratio ? Number(ratio[2]) : null,
          ends: ends?.[1] || '',
          closed: ls.some((l) => l.endsWith('已结束')),
          list: list || '',
        })
    }
  }
  const examLimits = (s) => {
    const limit = s.match(/(?:考试总?时长|答题时长|限定时间|限时)\s*[:：]?\s*(\d{1,3})\s*分钟/)
    return {
      limitMinutes: limit ? Number(limit[1]) : undefined,
      singleAttempt:
        /(?:仅有|只有|限|仅限|最多)\s*[一1]\s*次(?:作答|答题|考试)(?:机会)?/.test(s) || undefined,
    }
  }
  // A pre-start notice can add a time limit to an existing exam. It is
  // neither a submission receipt nor evidence of a deadline.
  if (site === '中国大学 MOOC') {
    const title = find(doc, 'h2')
    if (title && title.length <= 120 && /考试|期末考|期中考/.test(title)) {
      const intro = (doc.body.innerText || '').split('请您认真阅读以下注意事项，再开始考试')
      if (intro.length === 2) {
        const limits = examLimits(intro[0].slice(-380))
        if (limits.limitMinutes || limits.singleAttempt)
          rows.push({ title, kind: '考试', summaryOnly: true, ...limits })
        return { course, rows, courses }
      }
    }
  }
  const selectors =
    site === '中国大学 MOOC'
      ? '.learn-assessment-card,.u-quizHwListItem,.j-quizItem,.j-hwItem,.u-examListItem,.eaxmListItem'
      : site === '学习通'
        ? '.bottomList li,.bottomList [role="option"],.task-list li,.work-list li,.workList li,.examList li,li.work-item,.task-item,tr'
        : '.el-table__row,.homework-item,.exam-item,.activity-item,.task-item,.work-item,.lesson-item,.content-list li,tr,[role="listitem"]'
  for (const el of only ? [only] : Array.from(doc.querySelectorAll(selectors)).slice(0, 600)) {
    if (!visible(el) || el.querySelector(selectors)) continue
    const items = lines(el)
    if (!items.length || items.length > 42) continue
    const raw = items.join(' ')
    const isExam =
      el.matches('.eaxmListItem,.u-examListItem,.exam-item') ||
      /考试|期末考|期中考|课程考题|试卷/.test(items[0]) ||
      /考试列表|我的考试/.test(doc.title)
    let title = find(
      el,
      '.learn-assessment-title,h4.j-name,h4.name,.work-title,.exam-title,.task-title,.title,.name,h3,h4,td:nth-child(2)',
    )
    if (!title)
      title = items.find(
        (s) =>
          s.length >= 2 &&
          !/^(?:作业|考试|测验|更多|全部|详情|查看|状态|开始|时间|截止时间|提交作业|已完成|未完成|已提交|已截止|已过期|待批阅|待完成|待提交|已批阅|已结束|未提交|去完成|进行中|去考试|补交)$/.test(
            s,
          ) &&
          !/^\d{4}[年/-]|^截止/.test(s),
      )
    if (
      !title ||
      title.length > 120 ||
      /验证码|密码登录|查看答案|待办列表|已交人数|暂无作业/.test(title)
    )
      continue
    const group = items.filter((s) => s !== title)
    const info = group.join(' ')
    const period = info.match(range)
    const submission = Array.from(
      el.querySelectorAll('.infoItem,.j-submitTime,.learn-assessment-deadline'),
    )
      .map(text)
      .find((s) => /^(?:试卷)?(?:提交)?(?:截止|截至)/.test(s))
    let due = submission?.match(deadline)?.[1] || info.match(deadline)?.[1] || ''
    if (period && (!due || period[0].startsWith(due))) {
      const [, from, year, month, until, endMonth, clock] = period
      let day = until || from
      if (until && year && !/^20\d\d/.test(until)) {
        const endYear = Number(year) + Number(Number(endMonth) < Number(month))
        day = endYear + '-' + until
      }
      due = day + ' ' + clock
    }
    const personal = group.some((s) =>
      /^(?:测验得分|作业得分|考试成绩|本人得分|我的得分|我的成绩|您的得分|最终得分|作业成绩)\s*[:：]\s*\d+(?:\.\d+)?\s*分?(?:\s*[/／]\s*\d+(?:\.\d+)?分?)?[。.]?$/.test(
        s,
      ),
    )
    const badges = group
      .filter(
        (s) =>
          s.length < 32 &&
          !/如果|计分规则|说明|必须|提醒|要求|时间之前|将于|后可|可查看|人已|人未|人数|已(?:提交|完成|交卷)\s*\d+\s*人|共\d+人|达到/.test(
            s,
          ),
      )
      .flatMap((s) => s.match(status) || [])
    if (/截止时间已过|已过(?:提交)?截止时间/.test(find(el, '.j-status,.tstatus')))
      badges.push('截止时间已过')
    // A new MOOC quiz displays a score of 0 even before the first attempt.
    // Keep the receipt, never the actual score or number of attempts.
    const attempts = info.match(/有效提交次数\s*[:：]?\s*(\d+)(?:\s*[/／]\s*\d+)?/)
    const earned = info.match(/有效分数\s*[:：]?\s*(\d+(?:\.\d+)?)\s*[/／]\s*\d/)
    if (attempts && Number(attempts[1]) === 0) badges.push('未提交')
    else if (personal || (earned && Number(earned[1]) > 0)) badges.push('本人得分')
    else if (attempts) badges.push('已提交')
    if (!due && !badges.length) continue
    if (
      el.matches('tr,[role="listitem"]') &&
      !/(?:作业|测验|测试|试卷|考试|截至|截止|补交|阅卷|交卷|批阅)/.test(raw)
    )
      continue
    rows.push({
      title,
      kind: isExam || /考试|期末考|期中考|试卷/.test(title) ? '考试' : '待办',
      ...examLimits(info),
      due,
      label: [...new Set(badges)].join(' ').slice(0, 100),
    })
  }
  return { course, rows, courses }
}

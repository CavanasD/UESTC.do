// Learning platforms publish submission deadlines. A seat or a start time
// on a scheduled exam belongs to a separate, fixed event.
export function isAssignment(t) {
  return (
    t.kind === '待办' &&
    !t.ends &&
    !!(
      t.learning ||
      t.deadlineOnly ||
      (t.assignment ??
        /作业|测验|习题|实验报告|课程报告|课后练习|课程论文|提交论文|课设|课程设计|题单|线上测试|提交试卷|homework|assignment|\bquiz\b/i.test(
          t.title,
        ))
    )
  )
}

export const importanceNames = ['普通', '重要', '最高']
export const isScheduledExam = (t) => t.kind === '考试' && !t.deadlineOnly
export function importanceOf(t) {
  if (isScheduledExam(t)) return 2
  if ([0, 1, 2].includes(t.importance)) return t.importance
  return t.important ? 1 : 0
}

// Long, timed assignments need a chance to start while there is still
// enough time for the full attempt. Ordinary deadlines have two stages.
export const longestWarning = 480 + 10
export function warningMinutes(t) {
  if (!isAssignment(t)) return []
  const limit = t.learning?.limitMinutes
  return limit >= 30 && limit <= 480 ? [limit + 10, 30, 5] : [30, 5]
}

export function deadlineAlert(t, remainingMs) {
  if (t.state !== 'open' || !t.due || remainingMs <= 0 || !isAssignment(t)) return null
  // If the site publishes only a date, warn once at 18:00 local campus time
  // without inventing an exact submission time.
  if (t.due.length === 10) {
    if (remainingMs > 360 * 60000) return null
    return { key: t.id + '/' + t.due + '/day', id: t.id, stage: 0, left: 0 }
  }
  const left = Math.ceil(remainingMs / 60000)
  // Waking from sleep emits only the most urgent applicable warning.
  const stage = warningMinutes(t).findLast((minutes) => left <= minutes)
  if (!stage) return null
  return { key: t.id + '/' + t.due + '/' + stage, id: t.id, stage, left }
}

export function deadlineLabel(alert) {
  return alert.stage ? alert.left + ' 分钟后截止' : '今天截止'
}

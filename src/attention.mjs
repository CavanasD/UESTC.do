// Learning platforms publish submission deadlines. A seat or a start time
// on a scheduled exam belongs to a separate, fixed event.
export function isAssignment(t) {
  return (
    t.kind === '待办' &&
    !t.ends &&
    !!(
      t.learning ||
      t.deadlineOnly ||
      /作业|测验|习题|实验报告|课程报告|课后练习|课程论文|提交论文|课设|课程设计|题单|线上测试|提交试卷|homework|assignment|\bquiz\b/i.test(
        t.title,
      )
    )
  )
}

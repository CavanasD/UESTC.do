use crate::time;
use chrono::NaiveDateTime;
use regex::Regex;
use serde::{Deserialize, Serialize};
use std::sync::LazyLock;

// Only a platform's own task row is evidence. Group chat cannot submit work.
#[derive(Default, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Observation {
    pub id: String,
    pub label: String,
    pub due: String,
    pub previous: String,
    pub previous_due: String,
}
#[derive(Serialize)]
pub struct Progress {
    pub id: String,
    pub state: String,
    pub reason: &'static str,
}
static DONE: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"已(批阅|批改|完成|考完|结课|通过|交卷并评分|读完|学完|阅卷|评分)|全部完成|教师已评|查看成绩|^100%$|(?i:^completed$|^graded$)").unwrap()
});
static SENT: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"已(交卷|提交|上交|作答|交作业)|提交成功|待批阅|待批改|待评分|已补交|等待批改|(?i:^submitted$)").unwrap()
});
static LATE: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new("允许补交|可以补交|可补交|去补交|可补做|可重交|允许补做|可补考|补交中").unwrap()
});
static CLOSED: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"已(过期|截止|结束|关闭|逾期)|错过|已超时|(?i:^expired$|^closed$)").unwrap()
});
static REOPEN: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new("打回|退回|被退回|重新开放|重做中|需要重交|重新提交中|待修改").unwrap()
});
static OPEN: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"未(完成|提交|交卷|开始|作答|做)|待(完成|提交|做|考|学习)|去完成|进行中|答题中|尚未开始|(?i:^open$|^pending$)").unwrap()
});

pub fn resolve(o: &Observation, now: NaiveDateTime) -> Progress {
    let s = o.label.trim();
    let past = time::read(&o.due).is_some_and(|due| due < now);
    let extended = !o.previous_due.is_empty() && o.due > o.previous_due && !past;
    let previous_terminal = matches!(o.previous.as_str(), "done" | "submitted" | "cancelled");
    let state = if s.contains("已取消") || s.contains("已撤销") {
        ("cancelled", "平台已取消")
    } else if REOPEN.is_match(s) {
        if past && LATE.is_match(s) {
            ("late", "退回补交")
        } else {
            ("open", "重新开放")
        }
    } else if DONE.is_match(s) && !s.contains("未完成") && !s.contains("未通过") {
        ("done", "平台已完成")
    } else if SENT.is_match(s) && !s.contains("未提交") {
        ("submitted", "已提交待批阅")
    } else if previous_terminal {
        (o.previous.as_str(), "沿用已确认状态")
    } else if LATE.is_match(s) && !s.contains("不可补交") && !s.contains("不允许补交") {
        ("late", "可以补交")
    } else if CLOSED.is_match(s) || past {
        ("expired", "已过截止时间")
    } else if matches!(o.previous.as_str(), "late" | "expired") && !extended {
        (o.previous.as_str(), "保留平台状态")
    } else if OPEN.is_match(s) || extended || !o.due.is_empty() {
        ("open", "待完成")
    } else {
        ("unknown", "缺少状态")
    };
    Progress {
        id: o.id.clone(),
        state: state.0.to_owned(),
        reason: state.1,
    }
}

use crate::{Task, time};
use chrono::{Duration, NaiveDateTime, NaiveTime};
use serde::Serialize;
use std::collections::{BTreeMap, HashSet};

#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Slot {
    pub start: String,
    pub end: String,
}
#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Plan {
    pub id: String,
    pub state: &'static str,
    pub priority: i32,
    pub reason: &'static str,
    pub conflict: bool,
    pub slack: Option<i64>,
    pub blocks: Vec<Slot>,
}

type Range = (i64, i64);
const HORIZON: i64 = 7 * 1440;

fn busy(t: &Task) -> bool {
    !t.deadline_only && (matches!(t.kind.as_str(), "课程" | "考试" | "日程") || !t.end.is_empty())
}
fn duration(t: &Task) -> i64 {
    match t.kind.as_str() {
        "课程" => 95,
        "考试" => 120,
        _ => i64::from(t.minutes.clamp(15, 480)),
    }
}
fn interval(t: &Task, zero: NaiveDateTime) -> Option<Range> {
    if !busy(t) || t.due.len() != 16 {
        return None;
    }
    let start = time::read(&t.due)?;
    let end = time::read(&t.end)
        .filter(|d| *d > start)
        .unwrap_or_else(|| start + Duration::minutes(duration(t)));
    Some(((start - zero).num_minutes(), (end - zero).num_minutes()))
}

fn lifecycle(t: &Task, now: NaiveDateTime, passed: bool) -> &'static str {
    match t.state.as_str() {
        "done" => "done",
        "submitted" => "submitted",
        "cancelled" => "cancelled",
        "archived" => "ended",
        "expired" => "expired",
        "late" => "late",
        "inbox" => "inbox",
        "dismissed" => "dismissed",
        _ if passed => "ended",
        _ if t.deadline_only && time::read(&t.due).is_some_and(|x| x < now) => "expired",
        _ if !busy(t) && time::read(&t.due).is_some_and(|x| x < now) => "overdue",
        _ => "open",
    }
}

// Scan sorted half-open intervals. The furthest-reaching active span is enough to
// flag both sides of every overlap without materializing a quadratic pair matrix.
fn conflicts(windows: &[(i64, i64, usize)]) -> HashSet<usize> {
    let mut result = HashSet::new();
    let mut edge = (i64::MIN, 0);
    for &(s, e, id) in windows {
        if s < edge.0 {
            result.insert(edge.1);
            result.insert(id);
        }
        if e > edge.0 {
            edge = (e, id)
        }
    }
    result
}
fn availability(windows: &[(i64, i64, usize)], start: i64) -> BTreeMap<i64, i64> {
    let mut spans = Vec::new();
    let mut cursor = start;
    for d in 0..7 {
        for (s, e) in [(480, 720), (810, 1080), (1140, 1350)] {
            let a = (d * 1440 + s).max(start);
            let b = d * 1440 + e;
            if a < b {
                spans.push((a, b))
            }
        }
    }
    let mut free = BTreeMap::new();
    let mut i = 0;
    for (s, e) in spans {
        cursor = cursor.max(s);
        while i < windows.len() && windows[i].1 + 10 <= cursor {
            i += 1
        }
        for &(a, b, _) in &windows[i..] {
            if a - 10 >= e {
                break;
            }
            if a - 10 - cursor >= 15 {
                free.insert(cursor, a - 10);
            }
            cursor = cursor.max(b + 10);
            if cursor >= e {
                break;
            }
        }
        if e - cursor >= 15 {
            free.insert(cursor, e);
        }
    }
    free
}

// Slack is computed from cumulative demand by deadline. It includes other work
// due earlier, so two assignments cannot both claim the same free hour.
pub fn arrange(tasks: &[Task], now: NaiveDateTime) -> Vec<Plan> {
    let zero = now.date().and_time(NaiveTime::MIN);
    let minute = time::minute_of_day(now);
    let mut spans = Vec::new();
    let mut work = Vec::new();
    let mut result = Vec::with_capacity(tasks.len());
    for (i, t) in tasks.iter().enumerate() {
        let range = interval(t, zero);
        let state = lifecycle(t, now, range.is_some_and(|(_, e)| e <= minute));
        let active = matches!(state, "open" | "late" | "overdue");
        let due = time::read(&t.due).map(|d| (d - zero).num_minutes());
        let delta = due.map(|d| d - minute).unwrap_or(i64::MAX);
        let (mut priority, reason) = if !active {
            (0, "")
        } else if let Some((s, e)) = range {
            spans.push((s, e, i));
            if s <= minute {
                (99, "进行中")
            } else if delta <= 60 {
                (95, "即将开始")
            } else if t.kind == "考试" && delta <= 2880 {
                (84, "临近考试")
            } else {
                (38, "已排定")
            }
        } else if state == "late" {
            (89, "可补交")
        } else if delta < 0 {
            (82, "已逾期")
        } else if delta <= 120 {
            (92, "两小时内截止")
        } else if delta <= 1440 {
            (72, "一天内截止")
        } else if delta <= 4320 {
            (51, "三天内截止")
        } else if due.is_some() {
            (32, "已安排")
        } else {
            (18, "待安排")
        };
        if active && t.important {
            priority += 12
        }
        if active && !busy(t) && t.kind != "通知" && delta >= 0 && due.is_some_and(|d| d <= HORIZON)
        {
            work.push((
                due.unwrap(),
                i64::from(if t.minutes == 0 {
                    45
                } else {
                    t.minutes.clamp(15, 480)
                }),
                i,
            ));
        }
        result.push(Plan {
            id: t.id.clone(),
            state,
            priority: priority.min(100),
            reason,
            conflict: false,
            slack: None,
            blocks: vec![],
        });
    }
    spans.sort_unstable();
    for i in conflicts(&spans) {
        result[i].conflict = true;
        result[i].reason = "时间冲突";
        result[i].priority = (result[i].priority + 10).min(100);
    }
    let mut free = availability(&spans, ((minute + 5) / 5) * 5);
    let mut capacity = 0;
    let mut demand = 0;
    let mut avail = free.iter().peekable();
    work.sort_by_key(|&(due, _, i)| (due, !tasks[i].important, &tasks[i].id));
    for &(due, effort, i) in &work {
        demand += effort;
        while let Some(&(&s, &e)) = avail.peek() {
            if e > due {
                break;
            }
            capacity += e - s;
            avail.next();
        }
        let partial = avail.peek().map_or(0, |&(&s, &e)| (e.min(due) - s).max(0));
        let slack = capacity + partial - demand;
        result[i].slack = Some(slack);
        if slack < 0 {
            result[i].priority = 98;
            result[i].reason = "可用时间不足"
        } else if slack < 60 {
            result[i].priority = result[i].priority.max(88);
            result[i].reason = "空档紧张"
        }
    }
    work.sort_by_key(|&(due, _, i)| {
        (
            due / 60,
            std::cmp::Reverse(result[i].priority),
            due,
            &tasks[i].id,
        )
    });
    for (due, effort, i) in work {
        let mut remaining = effort;
        while remaining > 0 {
            // Prefer one continuous block, otherwise use a bounded split.
            let size = remaining.min(90);
            let slot = free
                .range(..due)
                .find(|(s, e)| (**e).min(due) - **s >= size)
                .or_else(|| free.range(..due).find(|(s, e)| (**e).min(due) - **s >= 15));
            let Some((&start, &until)) = slot else { break };
            let end = (start + size).min(until).min(due);
            free.remove(&start);
            if until - end >= 20 {
                free.insert(end + 5, until);
            }
            result[i].blocks.push(Slot {
                start: time::fmt(zero + Duration::minutes(start)),
                end: time::fmt(zero + Duration::minutes(end)),
            });
            remaining -= end - start;
        }
        if remaining > 0 {
            result[i].priority = result[i].priority.max(93);
            result[i].reason = "空档不足"
        }
    }
    result
}

use crate::{
    Task,
    capacity::{DAY, DAYS, HORIZON, MIN_SESSION, Routine, STEP, Supply, conflicts},
    effort::Effort,
    optimizer::{Job, schedule},
    series, study, time,
};
use chrono::{Duration, NaiveDateTime, NaiveTime};
use serde::Serialize;
use std::collections::HashMap;

#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Slot {
    pub start: String,
    pub end: String,
}
#[derive(Serialize, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct Plan {
    pub id: String,
    pub state: &'static str,
    pub priority: i32,
    pub reason: &'static str,
    pub conflict: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub course_ends: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub conflict_with: Option<String>,
    pub slack: Option<i64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub sequence: Option<u32>,
    pub estimated: i64,
    pub reserved: i64,
    pub unscheduled: i64,
    pub blocks: Vec<Slot>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub review: Vec<Slot>,
}

fn busy(t: &Task) -> bool {
    !t.deadline_only && (matches!(t.kind.as_str(), "课程" | "考试" | "日程") || !t.end.is_empty())
}
fn interval(t: &Task, zero: NaiveDateTime) -> Option<(i64, i64)> {
    if !busy(t) || t.due.len() != 16 {
        return None;
    }
    let start = time::read(&t.due)?;
    let end = time::event_end(&t.kind, start, &t.end, t.minutes);
    Some(((start - zero).num_minutes(), (end - zero).num_minutes()))
}
fn lifecycle(t: &Task, now: NaiveDateTime, passed: bool) -> &'static str {
    match t.state.as_str() {
        "done" => "done",
        "submitted" => "submitted",
        "cancelled" => "cancelled",
        "archived" | "ended" => "ended",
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

// The course catalogue can close before the assessment list. The catalogue
// date is a scheduling preference, never proof of expiry or submission.
fn early_close(t: &Task, state: &str) -> Option<String> {
    if !t.deadline_only || state != "open" || t.course_ends.len() != 10 {
        return None;
    }
    let last = time::read(&t.course_ends)?.date();
    (last < time::read(&t.due)?.date()).then(|| t.course_ends.clone())
}

fn rank(t: &Task, state: &str, delta: i64, fixed: bool) -> (i32, &'static str) {
    if !matches!(state, "open" | "late" | "overdue") {
        return (0, "");
    }
    let (priority, reason) = if fixed {
        if delta <= 0 {
            (99, "进行中")
        } else if delta <= 60 {
            (95, "即将开始")
        } else if t.kind == "考试" && delta <= 2880 {
            (84, "临近考试")
        } else if delta <= 360 {
            (68, "今天的安排")
        } else {
            (38, "已排定")
        }
    } else if state == "late" {
        (89, "可补交")
    } else if delta < 0 {
        (82, "已逾期")
    } else if t.assignment && delta <= 5 {
        (100, "即将截止")
    } else if t.assignment && delta <= 30 {
        (98, "半小时内截止")
    } else if delta <= 120 {
        (92, "两小时内截止")
    } else if delta <= 1440 {
        (72, "一天内截止")
    } else if delta <= 4320 {
        (51, "三天内截止")
    } else if delta != i64::MAX {
        (32, "已安排")
    } else {
        (18, "待安排")
    };
    let high = (fixed && t.kind == "考试") || t.importance >= 2;
    let weight = if high {
        20
    } else if t.important || t.importance == 1 {
        12
    } else {
        0
    };
    let floor = if high { 76 } else { 0 };
    ((priority + weight).clamp(floor, 100), reason)
}

fn jobs(
    tasks: &[Task],
    plans: &mut [Plan],
    zero: NaiveDateTime,
    minute: i64,
    booked: HashMap<&str, i64>,
) -> Vec<Job> {
    let effort = Effort::learn(tasks);
    let mut jobs = Vec::new();
    for (i, (t, plan)) in tasks.iter().zip(plans.iter_mut()).enumerate() {
        if !matches!(plan.state, "open" | "late" | "overdue")
            || busy(t)
            || !matches!(t.kind.as_str(), "待办" | "考试")
        {
            continue;
        }
        let estimate = effort.estimate(t);
        plan.estimated = estimate;
        plan.reserved = booked.get(t.id.as_str()).copied().unwrap_or(0);
        if plan.reserved >= estimate {
            continue;
        }
        let earlier = plan
            .course_ends
            .as_deref()
            .and_then(time::read)
            .map(|d| (d.date().and_time(NaiveTime::MIN) - zero).num_minutes())
            .filter(|&d| d > minute && d <= HORIZON);
        let deadline = match time::read(&t.due).map(|d| (d - zero).num_minutes()) {
            Some(d) if d >= minute && (d <= HORIZON || earlier.is_some()) => d,
            // A makeup is actionable, but the original cut-off is no longer a deadline.
            // Give it a planning window only. Never invent a displayed due date.
            _ if plan.state == "late" => minute + 1440,
            _ => continue,
        };
        let minutes = ((estimate - plan.reserved + STEP - 1) / STEP * STEP).max(MIN_SESSION);
        plan.unscheduled = minutes;
        let atomic = t.deadline_only && (t.kind == "考试" || t.uninterrupted);
        let utility = i64::from(plan.priority);
        // A missed exam or a pinned priority is more costly than a routine task.
        let level = t.importance.clamp(u8::from(t.important), 2);
        let value = utility * utility + 4000 * i64::from(level) + 18000 * i64::from(atomic);
        jobs.push(Job {
            id: i,
            deadline,
            preferred: earlier.unwrap_or(deadline),
            minutes,
            atomic,
            value,
        });
    }
    jobs.sort_by(|a, b| {
        a.deadline
            .cmp(&b.deadline)
            .then(b.value.cmp(&a.value))
            .then_with(|| tasks[a.id].course.cmp(&tasks[b.id].course))
            .then_with(|| {
                plans[a.id]
                    .sequence
                    .unwrap_or(u32::MAX)
                    .cmp(&plans[b.id].sequence.unwrap_or(u32::MAX))
            })
            .then_with(|| tasks[a.id].title.cmp(&tasks[b.id].title))
            .then_with(|| tasks[a.id].id.cmp(&tasks[b.id].id))
    });
    jobs
}

pub fn arrange(tasks: &[Task], now: NaiveDateTime, routine: Routine) -> Vec<Plan> {
    let routine = routine.bounded();
    let zero = now.date().and_time(NaiveTime::MIN);
    let minute = time::minute_of_day(now);
    let mut spans = Vec::new();
    let mut result = Vec::with_capacity(tasks.len());
    let mut booked = HashMap::new();
    let mut load = [0_i64; DAYS];
    for (i, t) in tasks.iter().enumerate() {
        let range = interval(t, zero);
        let state = lifecycle(t, now, range.is_some_and(|(_, e)| e <= minute));
        let delta = time::read(&t.due).map_or(i64::MAX, |d| (d - zero).num_minutes() - minute);
        if let Some((start, end)) = range {
            if state == "open" {
                spans.push((start, end, i))
            }
            // Charge existing work against the day's soft attention budget.
            // Classes already remove time from supply. Exams and confirmed
            // focus sessions also consume the student's planned study hours.
            if end > 0 && start < HORIZON && matches!(t.state.as_str(), "open" | "done") {
                let weight = match t.kind.as_str() {
                    "考试" => 4,
                    _ if !t.parent_id.is_empty() => 4,
                    "课程" => 1,
                    _ => 0,
                };
                let mut at = start.max(0);
                while at < end.min(HORIZON) && weight > 0 {
                    let day = at / DAY;
                    let stop = end.min((day + 1) * DAY);
                    let credit = &mut load[day as usize];
                    *credit = (*credit + (stop - at) * weight / 4).min(routine.target);
                    at = stop;
                }
            }
            if !t.parent_id.is_empty() && matches!(state, "open" | "done") {
                *booked.entry(t.parent_id.as_str()).or_insert(0) += end - start;
            }
        }
        let (priority, mut reason) = rank(t, state, delta, range.is_some());
        let course_ends = early_close(t, state);
        if course_ends.is_some() && delta > DAY {
            reason = "结课早于截止";
        }
        result.push(Plan {
            id: t.id.clone(),
            course_ends,
            sequence: if busy(t) {
                None
            } else {
                series::number(&t.title)
            },
            state,
            priority,
            reason,
            ..Default::default()
        });
    }
    spans.sort_unstable_by(|a, b| (a.0, a.1, &tasks[a.2].id).cmp(&(b.0, b.1, &tasks[b.2].id)));
    for (i, other) in conflicts(&spans, tasks.len()).into_iter().enumerate() {
        if let Some(other) = other {
            result[i].conflict = true;
            result[i].conflict_with = Some(tasks[other].id.clone());
            result[i].reason = "时间冲突";
            result[i].priority = (result[i].priority + 10).min(100);
        }
    }
    let supply = Supply::from_busy(&spans, ((minute + STEP) / STEP) * STEP, routine);
    let work = jobs(tasks, &mut result, zero, minute, booked);
    let mut demand = 0;
    // All tasks with the same deadline share the same slack; UUID order must
    // never determine which one is warned about a shortage.
    for set in work.chunk_by(|a, b| a.deadline == b.deadline) {
        if set[0].deadline > HORIZON {
            break;
        }
        demand += set.iter().map(|j| j.minutes).sum::<i64>();
        let slack = supply.before(set[0].deadline).0 - demand;
        for j in set {
            let p = &mut result[j.id];
            p.slack = Some(slack);
            if slack < 0 {
                p.priority = p.priority.max(94);
                p.reason = "可用时间不足"
            } else if slack < 60 {
                p.priority = p.priority.max(88);
                p.reason = "空档紧张"
            }
        }
    }
    let slots = schedule(tasks, &work, &supply, routine, load);
    study::suggest(tasks, &mut result, zero, &supply, &slots, routine, load);
    for slot in slots {
        let p = &mut result[slot.id];
        p.unscheduled -= slot.end - slot.start;
        p.blocks.push(Slot {
            start: time::fmt(zero + Duration::minutes(slot.start)),
            end: time::fmt(zero + Duration::minutes(slot.end)),
        });
    }
    for j in work {
        let p = &mut result[j.id];
        if p.unscheduled > 0 {
            if j.preferred < j.deadline && j.deadline > HORIZON {
                p.reason = "结课前空档不足";
                continue;
            }
            p.priority = p.priority.max(97);
            p.reason = if j.atomic {
                "缺少连续空档"
            } else {
                "空档不足"
            };
        }
    }
    result
}

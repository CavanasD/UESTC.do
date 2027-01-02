use crate::{
    Task,
    capacity::{DAY, DAYS, HORIZON, MIN_SESSION, Routine, STEP, Supply, Window},
};
use std::{cmp::Reverse, collections::BTreeMap};

pub(crate) struct Job {
    pub id: usize,
    pub deadline: i64,
    pub preferred: i64,
    pub minutes: i64,
    pub atomic: bool,
    pub value: i64,
}

#[derive(Clone, Copy)]
pub(crate) struct Reservation {
    pub id: usize,
    pub start: i64,
    pub end: i64,
}

// Maximize value of fully coverable tasks with nested deadline constraints.
// This is an admission pass over divisible capacity, not a claim that free
// minutes are interchangeable. The layout pass checks actual gaps and breaks.
fn admit(jobs: &[Job], supply: &Supply) -> Vec<bool> {
    let width = (supply.before(HORIZON).0 / STEP) as usize + 1;
    let mut dp = vec![i64::MIN; width];
    let mut trace = vec![0u64; (jobs.len() * width).div_ceil(64)];
    dp[0] = 0;
    let mut reached = 0;
    for (ix, j) in jobs.iter().enumerate() {
        // A later assignment with an early course end may fill unused gaps.
        // It must not displace a task actually due inside the planning window.
        if j.deadline > HORIZON {
            continue;
        }
        let (free, longest) = supply.before(j.deadline);
        if j.atomic && j.minutes > longest {
            continue;
        }
        let cost = (j.minutes / STEP) as usize;
        let limit = (free / STEP) as usize;
        reached = (reached + cost).min(limit);
        for t in (cost..=reached).rev() {
            let from = dp[t - cost];
            if from != i64::MIN && from + j.value > dp[t] {
                dp[t] = from + j.value;
                let bit = ix * width + t;
                trace[bit / 64] |= 1 << (bit % 64);
            }
        }
    }
    let mut t = (0..width).max_by_key(|&i| (dp[i], Reverse(i))).unwrap_or(0);
    let mut result = vec![false; jobs.len()];
    for (ix, j) in jobs.iter().enumerate().rev() {
        let bit = ix * width + t;
        if trace[bit / 64] & (1 << (bit % 64)) != 0 {
            result[ix] = true;
            t -= (j.minutes / STEP) as usize;
        }
    }
    result
}

#[derive(Clone, Copy, PartialEq)]
enum Strategy {
    Earliest,
    Balanced,
    ProtectExams,
    BeforeClose,
}

struct Layout<'a> {
    tasks: &'a [Task],
    free: Vec<Window>,
    policy: Routine,
    load: [i64; DAYS],
    previous: [Option<usize>; DAYS],
    slots: Vec<Reservation>,
    value: i64,
    early: i64,
    cost: i64,
}
impl<'a> Layout<'a> {
    fn new(tasks: &'a [Task], supply: &Supply, policy: Routine, load: [i64; DAYS]) -> Self {
        Self {
            tasks,
            free: supply.windows.clone(),
            policy,
            load,
            previous: [None; DAYS],
            slots: Vec::new(),
            value: 0,
            early: 0,
            cost: 0,
        }
    }

    fn fit(&self, job: &Job, left: i64, w: Window, style: Strategy) -> i64 {
        let available = w.before(job.deadline);
        if job.atomic {
            return if available >= left { left } else { 0 };
        }
        let limit = self.policy.session;
        let mut duration = available.min(left).min(limit);
        if style == Strategy::Balanced && left > limit {
            // Prefer two useful sessions over a long session and a short tail.
            let pieces = (left + limit - 1) / limit;
            let equal = (left + pieces * STEP - 1) / (pieces * STEP) * STEP;
            duration = duration.min(equal);
        }
        // Redistribute a short tail (e.g. 80 -> 65 + 15, not 75 + 5).
        if duration < left && left - duration < MIN_SESSION {
            duration = left - MIN_SESSION;
        }
        if duration >= MIN_SESSION { duration } else { 0 }
    }

    fn penalty(&self, r: Reservation, job: &Job) -> i64 {
        let day = (r.start / DAY) as usize;
        let duration = r.end - r.start;
        let budget = self.policy.target;
        let load = self.load[day];
        let overflow = (load + duration - budget).max(0) - (load - budget).max(0);
        let context_switch = self.previous[day].is_some_and(|i| {
            let course = &self.tasks[i].course;
            !course.is_empty() && *course != self.tasks[r.id].course
        });
        let margin = (job.deadline - r.end).max(0);
        let risk = if job.atomic { 90 } else { 30 };
        // Delay is relative to the available horizon. Work due next week can
        // spread out. An urgent or indivisible job retains a strong early bias.
        let span = ((job.deadline + DAY - 1) / DAY).clamp(1, DAYS as i64);
        let waiting = day as i64 * duration * 4
            / if self.tasks[r.id].important || job.atomic {
                2
            } else {
                span.max(2)
            };
        let fragmentation = if duration < 30 && job.minutes > duration {
            25
        } else {
            0
        };
        waiting
            + (2 * load + duration) * duration / budget
            + 14 * overflow
            + 3 * (risk - margin).max(0)
            + 18 * i64::from(context_switch)
            + fragmentation
            + 12
    }

    fn place(&mut self, job: &Job, style: Strategy) {
        let mut left = job.minutes;
        while left > 0 {
            let mut choice = None;
            let mut best = (true, i64::MAX, i64::MAX);
            for (k, &w) in self.free.iter().enumerate() {
                if w.start >= job.deadline || (job.deadline > HORIZON && w.start >= job.preferred) {
                    break;
                }
                let n = self.fit(job, left, w, style);
                if n == 0 {
                    continue;
                }
                let align_end = style == Strategy::ProtectExams && job.atomic;
                let start = if align_end {
                    w.start + w.before(job.deadline) - n
                } else {
                    w.start
                };
                let r = Reservation {
                    id: job.id,
                    start,
                    end: start + n,
                };
                let (cost, tie) = match style {
                    Strategy::Earliest => (if n == left { 0 } else { 1 }, start),
                    Strategy::ProtectExams if align_end => (-start, 0),
                    _ => {
                        let pieces = if n == left {
                            0
                        } else {
                            (left.min(self.policy.session) - n).min(MIN_SESSION)
                        };
                        (self.penalty(r, job) + pieces * 4, start)
                    }
                };
                let score = (
                    style == Strategy::BeforeClose && r.end > job.preferred,
                    cost,
                    tie,
                );
                if score < best {
                    best = score;
                    choice = Some((k, r));
                }
            }
            let Some((k, r)) = choice else { break };
            let w = self.free.remove(k);
            if w.end - r.end >= MIN_SESSION + STEP {
                self.free.insert(
                    k,
                    Window {
                        start: r.end + STEP,
                        end: w.end,
                    },
                );
            }
            if r.start - w.start >= MIN_SESSION + STEP {
                self.free.insert(
                    k,
                    Window {
                        start: w.start,
                        end: r.start - STEP,
                    },
                );
            }
            self.cost += self.penalty(r, job);
            if job.preferred < job.deadline && r.end <= job.preferred {
                self.early += r.end - r.start;
            }
            self.load[w.day()] += r.end - r.start;
            self.previous[w.day()] = Some(job.id);
            self.slots.push(r);
            left -= r.end - r.start;
        }
        if job.deadline > HORIZON {
            return;
        }
        self.value += if left == 0 {
            job.value * 100
        } else {
            job.value * 30 * (job.minutes - left) / job.minutes
        };
    }
}

// Sessions with identical constraints and equal lengths can trade places
// without changing coverage or daily load. Group equal-cost assignments
// by course, then give the earliest slot to the earliest chapter.
fn order_series(tasks: &[Task], jobs: &[Job], slots: &mut [Reservation]) {
    let mut by_task = vec![None; tasks.len()];
    for (position, job) in jobs.iter().enumerate() {
        by_task[job.id] = Some((position, job));
    }
    let mut groups = BTreeMap::new();
    for (index, slot) in slots.iter().enumerate() {
        let Some((position, job)) = by_task[slot.id] else {
            continue;
        };
        if job.atomic || job.minutes != slot.end - slot.start {
            continue;
        }
        let t = &tasks[slot.id];
        let key = (
            job.deadline,
            job.preferred,
            job.minutes,
            job.value,
            t.important,
        );
        groups
            .entry(key)
            .or_insert_with(Vec::new)
            .push((index, position));
    }
    for group in groups.values().filter(|g| g.len() > 1) {
        let mut order: Vec<_> = group.iter().map(|&(_, p)| p).collect();
        order.sort_unstable();
        for (&(index, _), p) in group.iter().zip(order) {
            slots[index].id = jobs[p].id;
        }
    }
}

// Compare complete feasible layouts, never individual task suggestions in isolation.
// Stable tie-breaking keeps the timeline invariant under database row reordering.
pub(crate) fn schedule(
    tasks: &[Task],
    jobs: &[Job],
    supply: &Supply,
    policy: Routine,
    load: [i64; DAYS],
) -> Vec<Reservation> {
    if jobs.is_empty() || supply.windows.is_empty() {
        return vec![];
    }
    let admitted = admit(jobs, supply);
    let early_close = jobs.iter().any(|j| j.preferred < j.deadline);
    let mut best = Layout::new(tasks, supply, policy, load);
    for style in [
        Strategy::Balanced,
        Strategy::Earliest,
        Strategy::ProtectExams,
        Strategy::BeforeClose,
    ] {
        if style == Strategy::BeforeClose && !early_close {
            continue;
        }
        let mut layout = Layout::new(tasks, supply, policy, load);
        let mut order: Vec<_> = (0..jobs.len()).collect();
        order.sort_by_key(|&i| {
            (
                jobs[i].deadline > HORIZON,
                !admitted[i],
                style == Strategy::ProtectExams && !jobs[i].atomic,
                if style == Strategy::BeforeClose {
                    jobs[i].preferred
                } else {
                    jobs[i].deadline
                },
                i,
            )
        });
        for index in order {
            if layout.free.is_empty() {
                break;
            }
            layout.place(&jobs[index], style)
        }
        if (layout.value, layout.early, Reverse(layout.cost))
            > (best.value, best.early, Reverse(best.cost))
        {
            best = layout
        }
    }
    best.slots.sort_by_key(|r| r.start);
    order_series(tasks, jobs, &mut best.slots);
    best.slots
}

use crate::{
    Task,
    capacity::{DAYS, HORIZON, MIN_SESSION, Routine, STEP, Supply, Window},
};
use std::cmp::Reverse;

pub(crate) struct Job {
    pub id: usize,
    pub deadline: i64,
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
}

struct Layout<'a> {
    tasks: &'a [Task],
    free: Vec<Window>,
    policy: Routine,
    load: [i64; DAYS],
    previous: [Option<usize>; DAYS],
    slots: Vec<Reservation>,
    value: i64,
    cost: i64,
}
impl<'a> Layout<'a> {
    fn new(tasks: &'a [Task], supply: &Supply, policy: Routine) -> Self {
        Self {
            tasks,
            free: supply.windows.clone(),
            policy,
            load: [0; DAYS],
            previous: [None; DAYS],
            slots: Vec::new(),
            value: 0,
            cost: 0,
        }
    }

    fn fit(&self, job: &Job, left: i64, w: Window) -> i64 {
        let available = w.before(job.deadline);
        if job.atomic {
            return if available >= left { left } else { 0 };
        }
        let mut duration = available.min(left).min(self.policy.session);
        // Redistribute a short tail (e.g. 80 -> 65 + 15, not 75 + 5).
        if duration < left && left - duration < MIN_SESSION {
            duration = left - MIN_SESSION;
        }
        if duration >= MIN_SESSION { duration } else { 0 }
    }

    fn penalty(&self, r: Reservation, job: &Job) -> i64 {
        let day = (r.start / 1440) as usize;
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
        let waiting = day as i64 * duration * (if self.tasks[r.id].important { 4 } else { 2 });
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
            let mut best = (i64::MAX, i64::MAX);
            for (k, &w) in self.free.iter().enumerate() {
                if w.start >= job.deadline {
                    break;
                }
                let n = self.fit(job, left, w);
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
                let score = match style {
                    Strategy::Earliest => (if n == left { 0 } else { 1 }, start),
                    Strategy::ProtectExams if align_end => (-start, 0),
                    _ => {
                        let pieces = if n == left {
                            0
                        } else {
                            left.min(self.policy.session) - n
                        };
                        (self.penalty(r, job) + pieces * 4, start)
                    }
                };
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
            self.load[w.day()] += r.end - r.start;
            self.previous[w.day()] = Some(job.id);
            self.slots.push(r);
            left -= r.end - r.start;
        }
        self.value += if left == 0 {
            job.value * 100
        } else {
            job.value * 30 * (job.minutes - left) / job.minutes
        };
    }
}

// Compare complete feasible layouts, never individual task suggestions in isolation.
// Stable tie-breaking keeps the timeline invariant under database row reordering.
pub(crate) fn schedule(
    tasks: &[Task],
    jobs: &[Job],
    supply: &Supply,
    policy: Routine,
) -> Vec<Reservation> {
    if jobs.is_empty() || supply.windows.is_empty() {
        return vec![];
    }
    let admitted = admit(jobs, supply);
    let mut best = Layout::new(tasks, supply, policy);
    for style in [
        Strategy::Balanced,
        Strategy::Earliest,
        Strategy::ProtectExams,
    ] {
        let mut layout = Layout::new(tasks, supply, policy);
        let mut order: Vec<_> = (0..jobs.len()).collect();
        order.sort_by_key(|&i| {
            (
                !admitted[i],
                style == Strategy::ProtectExams && !jobs[i].atomic,
                i,
            )
        });
        for index in order {
            if layout.free.is_empty() {
                break;
            }
            layout.place(&jobs[index], style)
        }
        if (layout.value, Reverse(layout.cost)) > (best.value, Reverse(best.cost)) {
            best = layout
        }
    }
    best.slots.sort_by_key(|r| r.start);
    best.slots
}

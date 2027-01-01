//! Optional exam preparation. Allocate only what is left after deadline work.
//! Suggestions never change a task's admission, priority, or reported slack.
use crate::{
    Plan, Slot, Task,
    capacity::{DAY, DAYS, HORIZON, Routine, STEP, Supply, Window},
    optimizer::Reservation,
    time,
};
use chrono::{Duration, NaiveDateTime};
use std::collections::{HashMap, HashSet};

const MIN_REVIEW: i64 = 25;

// Lunch and dinner separate three independent study periods.
fn period(at: i64) -> usize {
    let day = (at / DAY) as usize;
    let offset = at % DAY;
    day * 3 + usize::from(offset >= 720) + usize::from(offset >= 1080)
}

// Both inputs are in time order. Retain a break on either side of a proposal.
fn remaining(supply: &Supply, work: &[Reservation], gap: i64) -> Vec<Window> {
    let mut free = Vec::new();
    let mut emit = |start, end| {
        if end - start >= MIN_REVIEW {
            free.push(Window { start, end })
        }
    };
    let mut i = 0;
    for w in &supply.windows {
        let mut start = w.start;
        while i < work.len() && work[i].end + gap <= start {
            i += 1;
        }
        for r in &work[i..] {
            if r.start - gap >= w.end {
                break;
            }
            emit(start, r.start - gap);
            start = start.max(r.end + gap);
        }
        emit(start, w.end);
    }
    free
}

struct Exam {
    id: usize,
    latest: i64,
    days: HashSet<i64>,
    rounds: usize,
}

pub(crate) fn suggest(
    tasks: &[Task],
    plans: &mut [Plan],
    zero: NaiveDateTime,
    supply: &Supply,
    work: &[Reservation],
    routine: Routine,
    mut load: [i64; DAYS],
) {
    let mut exams = Vec::new();
    for (id, task) in tasks.iter().enumerate() {
        if task.kind != "考试"
            || task.deadline_only
            || plans[id].state != "open"
            || task.due.len() != 16
        {
            continue;
        }
        let Some(start) = time::read(&task.due) else {
            continue;
        };
        let minute = (start - zero).num_minutes();
        if !(0..=HORIZON).contains(&minute) {
            continue;
        }
        exams.push(Exam {
            id,
            latest: minute - 60,
            days: HashSet::new(),
            rounds: if task.important { 3 } else { 2 },
        });
    }
    if exams.is_empty() {
        return;
    }
    // Count actual bookings, including elapsed ones, without claiming completion.
    let parents = exams
        .iter()
        .enumerate()
        .map(|(i, e)| (tasks[e.id].id.as_str(), i))
        .collect::<HashMap<_, _>>();
    let mut periods = [0_i64; DAYS * 3];
    for task in tasks {
        if task.parent_id.is_empty() || !matches!(task.state.as_str(), "open" | "done") {
            continue;
        }
        let Some(at) = time::read(&task.due) else {
            continue;
        };
        let minute = (at - zero).num_minutes();
        if (0..HORIZON).contains(&minute)
            && let Some(end) = time::read(&task.end)
        {
            periods[period(minute)] += (end - at).num_minutes().clamp(0, DAY);
        }
        if let Some(&i) = parents.get(task.parent_id.as_str()) {
            exams[i].days.insert((at.date() - zero.date()).num_days());
        }
    }
    for r in work {
        load[(r.start / DAY) as usize] += r.end - r.start;
        periods[period(r.start)] += r.end - r.start;
    }
    let gap = (routine.transit.max(STEP) + STEP - 1) / STEP * STEP;
    let mut free = remaining(supply, work, gap);
    exams.sort_by_key(|e| (e.latest, !tasks[e.id].important, &tasks[e.id].id));
    // Give each course a first pass before assigning a second. Prefer distinct
    // days, with the last review near the eve of the exam. Respect the daily cap.
    for round in 0..3 {
        for exam in &mut exams {
            if round >= exam.rounds || exam.days.len() > round {
                continue;
            }
            let target_day = (exam.latest / DAY - 1 - 2 * (exam.rounds - round - 1) as i64).max(0);
            let choice = free
                .iter()
                .enumerate()
                .filter_map(|(i, w)| {
                    if w.end - w.start < MIN_REVIEW {
                        return None;
                    }
                    let day = w.day();
                    if exam.days.contains(&(day as i64)) {
                        return None;
                    }
                    let budget = (routine.target - load[day]) / STEP * STEP;
                    let length = 45
                        .min(routine.session)
                        .min(w.before(exam.latest))
                        .min(budget);
                    if length < MIN_REVIEW {
                        return None;
                    }
                    let excess = (periods[period(w.start)] + length - 105).max(0);
                    let cost = 40 * (day as i64 - target_day).abs()
                        + 100 * load[day] / routine.target
                        + 3 * (45 - length)
                        + excess;
                    Some((cost, i, length))
                })
                .min();
            let Some((_, i, length)) = choice else {
                continue;
            };
            let w = &mut free[i];
            let day = w.day();
            let start = w.start;
            w.start += length + gap;
            load[day] += length;
            periods[period(start)] += length;
            exam.days.insert(day as i64);
            plans[exam.id].review.push(Slot {
                start: time::fmt(zero + Duration::minutes(start)),
                end: time::fmt(zero + Duration::minutes(start + length)),
            });
        }
    }
    for exam in exams {
        plans[exam.id]
            .review
            .sort_unstable_by(|a, b| a.start.cmp(&b.start));
    }
}

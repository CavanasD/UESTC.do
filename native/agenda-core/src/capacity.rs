use serde::Deserialize;

pub(crate) const DAYS: usize = 7;
pub(crate) const DAY: i64 = 1440;
pub(crate) const HORIZON: i64 = DAYS as i64 * DAY;
pub(crate) const STEP: i64 = 5;
pub(crate) const MIN_SESSION: i64 = 15;

#[derive(Clone, Copy, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Routine {
    pub start: i64,
    pub end: i64,
    pub target: i64,
    pub session: i64,
    pub transit: i64,
}
impl Default for Routine {
    fn default() -> Self {
        Self {
            start: 480,
            end: 1350,
            target: 180,
            session: 75,
            transit: 10,
        }
    }
}
impl Routine {
    pub(crate) fn bounded(self) -> Self {
        let start = self.start.clamp(300, 1080);
        Self {
            start,
            end: self.end.clamp(start + 60, 1440),
            target: self.target.clamp(30, 720),
            session: self.session.clamp(25, 120) / STEP * STEP,
            transit: self.transit.clamp(0, 60),
        }
    }
}

#[derive(Clone, Copy, Debug)]
pub(crate) struct Window {
    pub start: i64,
    pub end: i64,
}
impl Window {
    pub fn before(self, deadline: i64) -> i64 {
        let length = (self.end.min(deadline) - self.start) / STEP * STEP;
        if length < MIN_SESSION { 0 } else { length }
    }
    pub fn day(self) -> usize {
        (self.start / DAY) as usize
    }
}

pub(crate) struct Supply {
    pub windows: Vec<Window>,
    prefix: Vec<(i64, i64)>,
}
impl Supply {
    pub fn from_busy(spans: &[(i64, i64, usize)], start: i64, routine: Routine) -> Self {
        let mut windows = Vec::new();
        let mut cursor = 0;
        let mut prefix = vec![(0_i64, 0_i64)];
        let mut emit = |a: i64, b: i64| {
            let start = (a + STEP - 1) / STEP * STEP;
            let end = b / STEP * STEP;
            if end - start >= MIN_SESSION {
                let (total, longest) = *prefix.last().unwrap();
                windows.push(Window { start, end });
                prefix.push((total + end - start, longest.max(end - start)));
            }
        };
        for day in 0..DAYS as i64 {
            let base = day * DAY;
            for (a, b) in [(0, 720), (810, 1080), (1140, DAY)] {
                let mut t = start.max(base + a.max(routine.start));
                let end = base + b.min(routine.end);
                if t >= end {
                    continue;
                }
                while cursor < spans.len() && spans[cursor].1 + routine.transit <= t {
                    cursor += 1;
                }
                for &(s, e, _) in &spans[cursor..] {
                    if s - routine.transit >= end {
                        break;
                    }
                    emit(t, s - routine.transit);
                    t = t.max(e + routine.transit);
                    if t >= end {
                        break;
                    }
                }
                emit(t, end)
            }
        }
        Self { windows, prefix }
    }

    // Capacity and longest uninterrupted stretch up to a deadline in O(log windows).
    pub fn before(&self, deadline: i64) -> (i64, i64) {
        let pos = self.windows.partition_point(|w| w.end <= deadline);
        let (total, longest) = self.prefix[pos];
        let partial = self.windows.get(pos).map_or(0, |w| w.before(deadline));
        (total + partial, longest.max(partial))
    }
}

// Half-open intervals: touching endpoints are valid. Keep one real witness per event.
pub(crate) fn conflicts(spans: &[(i64, i64, usize)], len: usize) -> Vec<Option<usize>> {
    let mut result = vec![None; len];
    let mut edge = (i64::MIN, 0);
    for &(start, end, id) in spans {
        if start < edge.0 {
            result[edge.1].get_or_insert(id);
            result[id] = Some(edge.1);
        }
        if end > edge.0 {
            edge = (end, id)
        }
    }
    result
}

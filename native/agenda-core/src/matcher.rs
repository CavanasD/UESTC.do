use crate::series::number;
use crate::{Decision, Message, Task, intent, time};
use chrono::{Duration, NaiveDateTime};
use std::collections::{BTreeSet, HashMap};

fn grams(s: &str) -> BTreeSet<u64> {
    let c: Vec<_> = s.chars().take(70).collect();
    let mut set: BTreeSet<_> = c
        .windows(2)
        .map(|v| ((v[0] as u64) << 32) | v[1] as u64)
        .collect();
    if c.len() == 1 {
        set.insert(c[0] as u64);
    }
    set
}

struct Doc {
    id: String,
    scope: String,
    course: String,
    topic: String,
    seq: Option<u32>,
    due: String,
    end: String,
    place: String,
    kind: String,
    deadline_only: bool,
    action: String,
    sent: i64,
    grams: BTreeSet<u64>,
    state: String,
}
#[derive(Default)]
pub(crate) struct Index {
    docs: Vec<Doc>,
    postings: HashMap<u64, Vec<usize>>,
    // For terse follow-ups with no common words, consult only recent notices in the same scope.
    recent: HashMap<String, Vec<usize>>,
    exact: HashMap<(String, String, String), usize>,
}
impl Index {
    pub fn from_tasks(tasks: &[Task]) -> Self {
        let mut index = Index::default();
        let mut ordered = tasks.iter().collect::<Vec<_>>();
        ordered.sort_by_key(|t| t.sent);
        for t in ordered {
            let topic = if t.signature.is_empty() {
                intent::normalize(&t.title)
            } else {
                t.signature.clone()
            };
            index.insert(Doc {
                id: t.id.clone(),
                scope: t.scope.clone(),
                course: t.course.clone(),
                kind: t.kind.clone(),
                deadline_only: t.deadline_only,
                seq: number(&topic),
                grams: grams(&topic),
                topic,
                due: t.due.clone(),
                end: t.end.clone(),
                place: t.place.clone(),
                action: "add".into(),
                sent: t.sent,
                state: t.state.clone(),
            });
        }
        index
    }
    fn insert(&mut self, doc: Doc) {
        let id = self.docs.len();
        for key in &doc.grams {
            self.postings.entry(*key).or_default().push(id);
        }
        if !doc.scope.is_empty() {
            self.recent.entry(doc.scope.clone()).or_default().push(id);
            self.exact
                .insert((doc.scope.clone(), doc.topic.clone(), doc.due.clone()), id);
        }
        self.docs.push(doc)
    }
    pub fn add(&mut self, m: &Message, d: &Decision) {
        if d.duplicate {
            return;
        }
        self.insert(Doc {
            id: format!("@{}:{}", d.id, d.fragment),
            scope: m.scope.clone(),
            course: m.course.clone(),
            topic: d.signature.clone(),
            seq: number(&d.signature),
            due: d.due.clone(),
            end: d.end.clone(),
            place: d.place.clone(),
            kind: d.kind.clone(),
            deadline_only: d.deadline_only,
            action: d.action.into(),
            sent: m.sent,
            grams: grams(&d.signature),
            state: "inbox".into(),
        })
    }
    fn similarity(&self, a: &BTreeSet<u64>, b: &BTreeSet<u64>) -> f32 {
        if a.is_empty() || b.is_empty() {
            return 0.0;
        }
        let weight = |v: &u64| {
            1.0 + ((self.docs.len() + 1) as f32
                / (1 + self.postings.get(v).map_or(0, Vec::len)) as f32)
                .ln()
        };
        let common: f32 = a.intersection(b).map(weight).sum();
        let left: f32 = a.iter().map(weight).sum();
        let right: f32 = b.iter().map(weight).sum();
        // Containment is useful for a short assignment name repeated in a long notice.
        1.3 * common / (left + right) + 0.35 * common / left.min(right)
    }
    pub fn link(&self, m: &Message, d: &mut Decision, now: NaiveDateTime) {
        let tokens = grams(&d.signature);
        let seq = number(&d.signature);
        let mut candidates = BTreeSet::new();
        let mut posting: Vec<_> = tokens.iter().filter_map(|g| self.postings.get(g)).collect();
        posting.sort_by_key(|l| l.len());
        for items in posting.into_iter().take(8) {
            candidates.extend(items.iter().rev().take(56).copied())
        }
        if let Some(id) = self
            .exact
            .get(&(m.scope.clone(), d.signature.clone(), d.due.clone()))
        {
            candidates.insert(*id);
        }
        if d.action != "add"
            && let Some(recent) = self.recent.get(&m.scope)
        {
            candidates.extend(recent.iter().rev().take(20).copied());
        }
        let mut best = (0.0, None);
        let mut second = 0.0_f32;
        for idx in candidates {
            let t = &self.docs[idx];
            let same_group = !m.scope.is_empty() && t.scope == m.scope;
            let same_course = !m.course.is_empty() && t.course == m.course;
            if !same_group && !same_course {
                continue;
            }
            if !t.scope.is_empty() && !same_group {
                continue;
            }
            if !t.course.is_empty() && !m.course.is_empty() && !same_course {
                continue;
            }
            if let (Some(a), Some(b)) = (&seq, &t.seq)
                && a != b
            {
                continue;
            }
            if t.kind != d.kind && !(d.action != "add" && d.kind == "待办") {
                continue;
            }
            if d.kind == "考试" && t.deadline_only != d.deadline_only {
                continue;
            }
            let same_date = !d.due.is_empty() && d.due == t.due;
            let same_place = d.place.is_empty() || d.place == t.place;
            let age = m.sent.abs_diff(t.sent);
            let exact = d.signature == t.topic && !t.topic.is_empty();
            let sim = if exact {
                1.0
            } else {
                self.similarity(&tokens, &t.grams)
            };
            let same_subject = seq.is_some() && t.seq == seq;
            let strong = exact || (sim >= 0.85 && (tokens.len() >= 4 || same_subject));
            if (same_group
                || (same_course && same_date && exact && t.scope.is_empty() && d.action == "add"))
                && same_place
                && (d.end.is_empty() || d.end == t.end)
                && strong
                && t.action == d.action
                && (same_date || (exact && d.due.is_empty() && t.due.is_empty() && age < 12 * 3600))
            {
                d.duplicate = true;
                d.related = t.id.clone();
                d.reasons.push("重复通知");
                return;
            }
            if !matches!(t.state.as_str(), "open" | "inbox" | "late")
                || (t.sent > m.sent && t.sent != 0)
            {
                continue;
            }
            if !same_date
                && d.action == "add"
                && !same_subject
                && (tokens.len() < 4 || t.grams.len() < 4)
            {
                continue;
            }
            let mut score = sim * 0.57 + if same_group { 0.15 } else { 0.11 };
            if same_subject {
                score += 0.2
            }
            if same_date {
                score += 0.12
            }
            if t.sent > 0 && age < 7200 {
                score += 0.08
            }
            if d.kind == "考试" && same_course && same_date {
                score += 0.5
            }
            if t.kind != d.kind {
                score -= 0.15
            }
            if same_group && t.sent > 0 && age <= 240 && d.action != "add" && tokens.len() <= 3 {
                score += 0.27
            }
            if score > best.0 {
                second = best.0;
                best = (score, Some(t))
            } else {
                second = second.max(score)
            }
        }
        if let Some(t) = best.1
            && best.0 >= 0.56
        {
            if best.0 - second >= 0.095 {
                d.related = t.id.clone();
                d.reasons.push("关联已有事项");
                if d.action == "reschedule"
                    && let Some(due) = d.revision.and_then(|r| r.apply(&t.due))
                {
                    d.due = due;
                    if t.due.len() == 16
                        && let (Some(a), Some(b), Some(c)) =
                            (time::read(&t.due), time::read(&t.end), time::read(&d.due))
                        && b > a
                        && b - a <= Duration::days(1)
                    {
                        d.end = time::fmt(c + (b - a));
                    }
                    d.stale = time::is_past(
                        &t.kind,
                        &d.due,
                        &d.end,
                        t.deadline_only,
                        &d.alternate_day,
                        now,
                    );
                    d.reasons.retain(|r| *r != "待核对");
                    d.reasons.push("按原时间推算");
                    d.ambiguous = false;
                }
                if d.action == "add" && !t.due.is_empty() && !d.due.is_empty() && t.due != d.due {
                    d.ambiguous = true;
                    d.reasons.push("时间不一致");
                }
            } else {
                d.ambiguous = true;
                d.reasons.push("有多个相似事项")
            }
        }
    }
}

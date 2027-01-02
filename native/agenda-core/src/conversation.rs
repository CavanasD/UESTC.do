use crate::{Decision, Message, Task, intent, matcher, time};
use chrono::NaiveDateTime;
use regex::Regex;
use std::collections::HashMap;
use std::sync::LazyLock;

// Keep one unambiguous notice per group. Short acknowledgements can appear
// between details, but a change of topic closes the window immediately.
static RECEIVED: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?i)^(?:(?:老师|助教|班长)[，,\s]*)?(?:(?:收到|明白|好的?|了解|已阅|知道了|谢谢|感谢|辛苦了|ok|thx|👌|👍|1|\+1)(?:[，,\s]*(?:老师|助教|班长))?[\s。.!！,，~～]*){1,4}$").unwrap()
});
static DETAIL: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"^(?:[\s:，,。！!、;；（）()~～—–-]|时间|日期|截止|截至|考场|教室|地点|地址|最晚|最迟|之前|以前|前交|提交|上交|请|为|是|在|于|至|到|前|交|补充|准时|开始|结束|集合|第|节|课)*$").unwrap()
});

fn supplement(d: &mut Decision, m: &Message, at: NaiveDateTime, now: NaiveDateTime) -> bool {
    if m.text.len() > 240 || d.context.len() >= 3 {
        return false;
    }
    let text = time::canonical(&m.text);
    let room = intent::place(&text);
    let rest = if room.is_empty() {
        text
    } else {
        text.replacen(&room, " ", 1)
    };
    if !DETAIL.is_match(&time::strip_timing(&rest)) {
        return false;
    }
    let t = time::supplement(&rest, at, &d.due);
    if !room.is_empty() && !d.place.is_empty() && d.place != room {
        return false;
    }
    if !t.due.is_empty()
        && !d.due.is_empty()
        && !(t.due.starts_with(&d.due) || d.due.starts_with(&t.due))
    {
        return false;
    }
    let add_time = !t.unclear && t.due.len() > d.due.len();
    let add_place = !room.is_empty() && d.place.is_empty();
    if !add_time && !add_place {
        return false;
    }
    if add_time {
        d.due = t.due;
        d.end = t.end;
        d.deadline_only &= d.end.is_empty();
        d.stale = time::is_past(
            &d.kind,
            &d.due,
            &d.end,
            d.deadline_only,
            &d.alternate_day,
            now,
        );
        d.ambiguous = d.weekday_conflict;
        d.reasons.retain(|reason| *reason != "待核对");
    }
    if add_place {
        d.place = room;
    }
    if d.context.is_empty() {
        d.reasons.push("后续补充")
    }
    d.context.push(m.id.clone());
    true
}

pub(crate) fn extract(
    messages: &mut [Message],
    tasks: &[Task],
    now: NaiveDateTime,
) -> (Vec<Decision>, Vec<usize>) {
    if messages.is_empty() {
        return Default::default();
    }
    messages.sort_by_key(|m| m.sent);
    let mut active: HashMap<&str, usize> = HashMap::new();
    let mut origins: Vec<usize> = Vec::new();
    let mut decisions: Vec<Decision> = Vec::new();
    for (n, m) in messages.iter().enumerate() {
        let Some(at) = time::beijing(m.sent) else {
            continue;
        };
        let matched = intent::extract(m, at, now);
        let scope = m.scope.as_str();
        if let Some(i) = active.remove(scope) {
            let anchor = &messages[origins[i]];
            if matched.is_empty()
                && !m.manual
                && m.sent - anchor.sent <= 120
                && ((m.text.len() <= 96 && RECEIVED.is_match(m.text.trim()))
                    || (anchor.speaker == m.speaker && supplement(&mut decisions[i], m, at, now)))
            {
                active.insert(scope, i);
            }
        }
        if let [d] = matched.as_slice()
            && !m.manual
            && !scope.is_empty()
            && !m.speaker.is_empty()
            && d.action != "cancel"
            && d.fragment == 0
            && d.revision.is_none()
        {
            active.insert(scope, decisions.len());
        }
        origins.extend(std::iter::repeat_n(n, matched.len()));
        decisions.extend(matched);
    }
    // Link only after a multi-message notice has its date, room and duration.
    let mut index = matcher::Index::from_tasks(tasks);
    let mut carry = Vec::new();
    for (i, (d, n)) in decisions.iter_mut().zip(origins).enumerate() {
        let m = &messages[n];
        if !m.manual {
            index.link(m, d, now);
            index.add(m, d);
            if active.get(m.scope.as_str()) == Some(&i)
                && !d.duplicate
                && (d.due.len() < 16 || d.place.is_empty())
            {
                carry.push(i);
            }
        }
    }
    (decisions, carry)
}

use chrono::{DateTime, Datelike, Duration, NaiveDate, NaiveDateTime, NaiveTime, Timelike};
use regex::Regex;
use std::sync::LazyLock;

pub(crate) fn beijing(seconds: i64) -> Option<NaiveDateTime> {
    let t = DateTime::from_timestamp(seconds, 0)?
        .naive_utc()
        .checked_add_signed(Duration::hours(8))?;
    (1990..=2200).contains(&t.year()).then_some(t)
}
pub(crate) fn read(due: &str) -> Option<NaiveDateTime> {
    if due.len() == 10 {
        NaiveDate::parse_from_str(due, "%Y-%m-%d")
            .ok()?
            .and_hms_opt(23, 59, 0)
    } else {
        NaiveDateTime::parse_from_str(due, "%Y-%m-%dT%H:%M").ok()
    }
}
pub(crate) fn event_end(
    kind: &str,
    start: NaiveDateTime,
    end: &str,
    minutes: u32,
) -> NaiveDateTime {
    read(end).filter(|d| *d > start).unwrap_or_else(|| {
        start
            + Duration::minutes(match kind {
                "课程" => 95,
                "考试" => 120,
                _ if minutes == 0 => 60,
                _ => i64::from(minutes.clamp(15, 480)),
            })
    })
}

pub(crate) fn is_past(
    kind: &str,
    due: &str,
    end: &str,
    deadline_only: bool,
    alternate_day: &str,
    now: NaiveDateTime,
) -> bool {
    let Some(start) = read(due) else { return false };
    // A disputed notice stays in the inbox until both possible dates pass.
    let extra = if alternate_day.is_empty() {
        Duration::zero()
    } else {
        read(alternate_day)
            .map(|other| other.date().max(start.date()) - start.date())
            .unwrap_or_default()
    };
    if due.len() == 10 {
        return start.date() + extra < now.date();
    }
    if !deadline_only && (matches!(kind, "课程" | "考试" | "日程") || !end.is_empty()) {
        return event_end(kind, start, end, 0) + extra <= now;
    }
    start + extra < now
}

pub(crate) fn fmt(t: NaiveDateTime) -> String {
    t.format("%Y-%m-%dT%H:%M").to_string()
}

static HAN_DATE: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(
        r"([零一二两三四五六七八九十]{1,3})\s*月\s*([零一二两三四五六七八九十]{1,3})\s*([日号])",
    )
    .unwrap()
});
static MONTH_DAY: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"([0-9]{1,2})\s*月\s*([0-9]{1,2})\s*([日号])").unwrap());
static SPOKEN_HOUR: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(早|晚)([六七八九十]|[6-9])([，。、！\s在至到的开有上见]|$)").unwrap()
});
pub(crate) fn canonical(input: &str) -> String {
    let clean: String = input
        .chars()
        .map(|c| match c {
            '０'..='９' => char::from(b'0' + (c as u32 - '０' as u32) as u8),
            '：' | '﹕' => ':',
            '～' | '—' => '~',
            '／' => '/',
            _ => c,
        })
        .collect();
    let clean = HAN_DATE.replace_all(&clean, |c: &regex::Captures| {
        format!("{}月{}{}", num(&c[1]), num(&c[2]), &c[3])
    });
    let clean = MONTH_DAY.replace_all(&clean, "${1}月${2}${3}");
    SPOKEN_HOUR
        .replace_all(&clean, "${1}${2}点${3}")
        .into_owned()
}
static DAY: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(
    r"(?x)(?:(20[0-9]{2})[年./-])?([01]?[0-9])[月./-]([0-3]?[0-9])[日号]?|(大后天|后天|明天|明日|明晚|明早|今天|今日|今早|今晚|今夜|当天|昨天|昨日|昨晚|前天)|(下下|下|上|本|这)?(?:周|星期|礼拜)([一二三四五六日天1-7])|([0-3]?[0-9])号"
).unwrap()
});
static CLOCK: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(
    r"(?:(凌晨|早上?|上午|中午|下午|傍晚|晚上?|夜里)\s*)?([0-2]?[0-9]|[零一二两三四五六七八九十]{1,3})\s*([点时:])(?:钟)?(?:\s*([0-9]{1,2}|半|一刻|三刻|[零一二三四五六七八九十]{1,3})分?)?"
).unwrap()
});
static CHANGE: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(
    "改至|改为|改到|调整到|调整为|调整至|变更为|调到|调至|换到|挪到|移至|从原定.*?到|顺延至|顺延到|延期到|延期至|延至|推迟到|推迟至|提前至|提前到|延长至|延长到|更正为"
).unwrap()
});
static OLD: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?:原定|原本|原来|原计划|原截止|从).{0,38}(?:延期|推迟|提前|调整|改期|顺延)")
        .unwrap()
});
static OFFSET: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?:顺延|推迟|延后|延期|提前|延长)\s*([1-9]|[12][0-9]|[一两二三四五六七八九十]{1,3})\s*(天|周|小时)").unwrap()
});
static MARK: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(
        "截止|截至|最晚|最迟|务必|不得晚于|(?i:ddl)|提交时间|考试时间|上课时间|开始时间|收取时间",
    )
    .unwrap()
});
static SPAN: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"^\s*[-至~到—–]\s*$").unwrap());
static LESSON: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"第?\s*([1-9]|10|11|十一|[一二三四五六七八九十])(?:\s*[-至~、,，]\s*(?:第)?([1-9]|10|11|十一|[一二三四五六七八九十]))?\s*节").unwrap()
});

#[derive(Default, Debug)]
pub struct Timing {
    pub due: String,
    pub end: String,
    pub unclear: bool,
    pub weekday_conflict: bool,
    pub alternate_day: String,
    pub evidence: bool,
}
pub(crate) fn num(s: &str) -> u32 {
    if let Ok(n) = s.parse::<u32>() {
        return n;
    }
    match s {
        "" => 0,
        "半" => 30,
        "一刻" => 15,
        "三刻" => 45,
        "两" => 2,
        _ => {
            if let Some(rest) = s.strip_prefix('零') {
                return num(rest);
            }
            if let Some((a, b)) = s.split_once('十') {
                return (if a.is_empty() { 1 } else { num(a) }) * 10 + num(b);
            }
            "零一二三四五六七八九"
                .chars()
                .position(|c| s.starts_with(c))
                .unwrap_or(99) as u32
        }
    }
}
fn day_value(c: &regex::Captures, base: NaiveDate) -> Option<NaiveDate> {
    if let Some(m) = c.get(2) {
        let month = num(m.as_str());
        let year = c.get(1).map_or(base.year(), |y| num(y.as_str()) as i32);
        let date = NaiveDate::from_ymd_opt(year, month, num(&c[3]))?;
        return if c.get(1).is_none() && (date - base).num_days() < -180 {
            date.with_year(year + 1)
        } else {
            Some(date)
        };
    }
    if let Some(v) = c.get(4) {
        let offset = match v.as_str() {
            "大后天" => 3,
            "后天" => 2,
            "前天" => -2,
            "昨天" | "昨日" | "昨晚" => -1,
            "明天" | "明日" | "明晚" | "明早" => 1,
            "当天" => return None,
            _ => 0,
        };
        return Some(base + Duration::days(offset));
    }
    if let Some(v) = c.get(6) {
        let n = match v.as_str() {
            "日" | "天" => 7,
            x => num(x),
        };
        let diff = i64::from(n) - i64::from(base.weekday().number_from_monday());
        let extra = match c.get(5).map(|m| m.as_str()) {
            Some("下下") => 14,
            Some("上") => -7,
            Some("下") => 7,
            None if diff < 0 => 7,
            _ => 0,
        };
        return Some(base + Duration::days(diff + extra));
    }
    let d = num(&c[7]);
    let mut date = base.with_day(d)?;
    if (base - date).num_days() > 15 {
        date = date.checked_add_months(chrono::Months::new(1))?
    }
    Some(date)
}
fn clock_value(c: &regex::Captures, period: &str) -> Option<(NaiveTime, i64)> {
    let mut h = num(&c[2]);
    let m = c.get(4).map_or(0, |v| num(v.as_str()));
    if (period.contains('晚')
        || period == "下午"
        || period == "夜里"
        || (period == "中午" && h < 6))
        && h < 12
    {
        h += 12
    }
    if period.contains('晚') && h == 12 {
        h = 24
    }
    if period == "凌晨" && h == 12 {
        h = 0
    }
    if h == 24 && (m == 0 || period.contains('晚')) {
        return NaiveTime::from_hms_opt(0, m, 0).map(|t| (t, 1));
    }
    NaiveTime::from_hms_opt(h, m, 0).map(|t| (t, 0))
}
fn rank(s: &str, start: usize, end: usize) -> i32 {
    let before = s[..start]
        .chars()
        .rev()
        .take_while(|c| !matches!(c, '，' | ',' | '。' | '；' | ';' | '\n'))
        .take(14)
        .collect::<Vec<_>>()
        .into_iter()
        .rev()
        .collect::<String>();
    let after = s[end..].chars().take(9).collect::<String>();
    let mut r = 0;
    if MARK.is_match(&before) {
        r += 4
    }
    let after = after.trim_start();
    if after.starts_with(['前', '止'])
        || ["截止", "截至", "之前", "为止", "结束", "以前"]
            .iter()
            .any(|w| after.starts_with(w))
    {
        r += 6
    }
    if before.contains("发布") || before.contains("原定") {
        r -= 4
    }
    if ["开始发布", "发布", "开放", "放出", "发题", "布置", "开始"]
        .iter()
        .any(|w| after.starts_with(w))
    {
        r -= 5
    }
    r
}
fn boundary(s: &str, start: usize, end: usize) -> bool {
    let match_text = &s[start..end];
    // In “下周三19:00” the weekday ends exactly where the clock begins.
    if match_text.ends_with([
        '月', '号', '日', '天', '早', '晚', '夜', '一', '二', '三', '四', '五', '六',
    ]) {
        return !s[..start].ends_with(|c: char| c.is_ascii_digit());
    }
    !s[..start].ends_with(|c: char| {
        c.is_ascii_digit()
            || c == ':'
                && s[..start]
                    .chars()
                    .rev()
                    .nth(1)
                    .is_some_and(|c| c.is_ascii_digit())
    }) && !s[end..].starts_with(|c: char| {
        c.is_ascii_digit()
            || matches!(
                c,
                '周' | '节' | '分' | '页' | '章' | '学' | '题' | '小' | '次' | '#'
            )
    })
}

pub fn parse(input: &str, at: NaiveDateTime) -> Timing {
    parse_part(input, at, 0)
}
// A relative change is anchored to one known event, never to the message time.
#[derive(Clone, Copy, Debug)]
pub(crate) enum Revision {
    Shift(Duration),
    KeepClock(NaiveDate),
}
impl Revision {
    pub(crate) fn parse(input: &str, due: &str) -> Option<Self> {
        if input.contains(['?', '？']) || input.contains("待定") || input.contains("另行") {
            return None;
        }
        if due.len() == 10 && (input.contains("时间不变") || input.contains("同一时间")) {
            return Some(Self::KeepClock(read(due)?.date()));
        }
        if !due.is_empty() {
            return None;
        }
        let c = OFFSET.captures(input)?;
        let n = i64::from(num(&c[1])) * if c[0].starts_with("提前") { -1 } else { 1 };
        if n == 0 || n.abs() > 30 {
            return None;
        }
        let after = input[c.get(0)?.end()..].trim_start();
        if n < 0
            && [
                "到", "进", "提交", "交", "准备", "抵达", "签到", "完成", "登录",
            ]
            .iter()
            .any(|w| after.starts_with(w))
        {
            return None;
        }
        Some(Self::Shift(match &c[2] {
            "周" => Duration::weeks(n),
            "小时" => Duration::hours(n),
            _ => Duration::days(n),
        }))
    }
    pub(crate) fn apply(self, original: &str) -> Option<String> {
        let t = read(original)?;
        let next = match self {
            Self::Shift(offset) if original.len() == 16 || offset.num_hours() % 24 == 0 => {
                t.checked_add_signed(offset)?
            }
            Self::KeepClock(date) if original.len() == 16 => date.and_time(t.time()),
            _ => return None,
        };
        Some(if original.len() == 16 {
            fmt(next)
        } else {
            next.date().to_string()
        })
    }
}

pub(crate) fn supplement(s: &str, at: NaiveDateTime, known: &str) -> Timing {
    if known.len() == 10
        && (CLOCK.is_match(s) || LESSON.is_match(s))
        && !DAY.find_iter(s).any(|m| boundary(s, m.start(), m.end()))
    {
        return parse(&format!("{known} {s}"), at);
    }
    parse(s, at)
}

pub(crate) fn strip_timing(s: &str) -> String {
    let without_days = DAY.replace_all(s, |c: &regex::Captures| {
        let m = c.get(0).unwrap();
        if boundary(s, m.start(), m.end()) && !s[..m.start()].ends_with('第') {
            String::from(" ")
        } else {
            m.as_str().to_owned()
        }
    });
    let without_hours = CLOCK.replace_all(&without_days, |c: &regex::Captures| {
        let m = c.get(0).unwrap();
        if (&c[3] == ":" && c.get(4).is_none())
            || without_days[m.end()..].starts_with(['间', '候', '长', '内', '名', '击', '赞', '评'])
            || without_days[..m.start()].ends_with(|c: char| c.is_ascii_digit() || c == '小')
        {
            return m.as_str().to_owned();
        }
        String::from(" ")
    });
    LESSON.replace_all(&without_hours, " ").into_owned()
}
fn parse_part(input: &str, at: NaiveDateTime, depth: u8) -> Timing {
    if depth > 2 {
        return Timing {
            unclear: true,
            ..Default::default()
        };
    }
    let part = CHANGE.find_iter(input).last();
    let s = part.map_or(input, |m| &input[m.end()..]);
    let mut out = Timing::default();
    let mut dates: Vec<(usize, usize, NaiveDate, i32)> = Vec::new();
    let mut alternative = None;
    for c in DAY.captures_iter(s) {
        let v = c.get(0).unwrap();
        if !boundary(s, v.start(), v.end()) || s[..v.start()].ends_with('第') {
            continue;
        }
        if c.get(2).is_some()
            && !v.as_str().contains('月')
            && (s[v.end()..].starts_with("次") || s[..v.start()].ends_with("作业"))
        {
            continue;
        }
        if let Some(d) = day_value(&c, at.date()) {
            // “周五26号” and “26号（周五）” each describe one date.
            // Keep the printed date as a draft, and ask for review on disagreement.
            if let Some(last) = dates.last_mut() {
                let (start, end, previous, _) = *last;
                if s[end..v.start()]
                    .trim_matches([' ', '（', '(', ',', '，'])
                    .is_empty()
                {
                    let prev = DAY.captures(&s[start..end]);
                    let was_weekday = prev.as_ref().is_some_and(|x| x.get(6).is_some());
                    if was_weekday != c.get(6).is_some() {
                        let (date, weekday, anchored) = if was_weekday {
                            (d, previous, prev.is_some_and(|x| x.get(5).is_some()))
                        } else {
                            (previous, d, c.get(5).is_some())
                        };
                        if date.weekday() != weekday.weekday() {
                            out.unclear = true;
                            out.weekday_conflict = true;
                            // Explicit “下周” is relative to the message. A bare
                            // weekday refers to the nearest such day to the date.
                            let delta = i64::from(weekday.weekday().number_from_monday())
                                - i64::from(date.weekday().number_from_monday());
                            let other = if anchored {
                                weekday
                            } else {
                                date + Duration::days((delta + 3).rem_euclid(7) - 3)
                            };
                            alternative = Some((date, other));
                        }
                        *last = (start, v.end(), date, rank(s, start, v.end()));
                        continue;
                    }
                }
            }
            dates.push((v.start(), v.end(), d, rank(s, v.start(), v.end())));
        } else {
            out.unclear = true;
        }
    }
    if dates.is_empty() && s.contains("周末") && (s.contains("前") || s.contains("截止")) {
        let extra = if s.contains("下周末") { 7 } else { 0 };
        dates.push((
            0,
            0,
            at.date() + Duration::days(extra + 7 - i64::from(at.weekday().number_from_monday())),
            0,
        ));
        out.unclear = true;
    }
    let mut clocks: Vec<(usize, usize, NaiveTime, i64, i32)> = Vec::new();
    let mut inherited = String::new();
    for c in CLOCK.captures_iter(s) {
        let v = c.get(0).unwrap();
        if s[..v.start()].ends_with(|k: char| k.is_ascii_digit()) {
            continue;
        }
        if (c.get(4).is_none() && &c[3] == ":")
            || (&c[3] == "时" && s[v.end()..].starts_with(['间', '候', '长', '内']))
            || s[..v.start()].ends_with("小")
        {
            continue;
        }
        if &c[3] == "点" && s[v.end()..].starts_with(['名', '击', '赞', '事', '儿', '评']) {
            continue;
        }
        let prefix = s[..v.start()].trim_end();
        let evening =
            prefix.ends_with("今晚") || prefix.ends_with("明晚") || prefix.ends_with("今夜");
        let is_span = clocks
            .last()
            .is_some_and(|p| SPAN.is_match(&s[p.1..v.start()]));
        let period = c.get(1).map_or_else(
            || {
                if evening {
                    "晚"
                } else if is_span {
                    inherited.as_str()
                } else {
                    ""
                }
            },
            |x| x.as_str(),
        );
        if let Some((tm, offset)) = clock_value(&c, period) {
            inherited = period.to_owned();
            clocks.push((v.start(), v.end(), tm, offset, rank(s, v.start(), v.end())));
        } else {
            out.unclear = true
        }
    }
    if dates.is_empty()
        && let Some(mark) = part
    {
        let prev = parse_part(&input[..mark.start()], at, depth + 1);
        // A change of venue preserves the scheduled start. An unconfirmed
        // postponement does not inherit the old time as its new deadline.
        if clocks.is_empty()
            && !prev.due.is_empty()
            && !s.contains("待定")
            && !s.contains("另行")
            && (["地点", "考场", "教室", "场地", "上课地址"]
                .iter()
                .any(|w| input[..mark.start()].contains(w))
                || s.contains('楼')
                || s.contains("线上")
                || s.contains("腾讯会议"))
        {
            return prev;
        }
        if let Some(dt) = read(&prev.due)
            && !clocks.is_empty()
        {
            out.unclear |= prev.unclear;
            out.weekday_conflict |= prev.weekday_conflict;
            out.alternate_day = prev.alternate_day;
            dates.push((0, 0, dt.date(), 0));
        }
    }
    if part.is_none() && OLD.is_match(s) {
        if let Some(c) = OFFSET.captures(s) {
            let old = parse_part(&s[..c.get(0).unwrap().start()], at, depth + 1);
            if let Some(due) = Revision::parse(s, "").and_then(|r| r.apply(&old.due)) {
                return Timing {
                    due,
                    evidence: true,
                    unclear: old.unclear,
                    weekday_conflict: old.weekday_conflict,
                    ..Default::default()
                };
            }
        }
        return Timing {
            unclear: true,
            ..Default::default()
        };
    }
    if s.contains("另行通知") && dates.is_empty() {
        out.unclear = true;
        return out;
    }
    let pair = clocks.len() == 2 && dates.len() <= 1;
    // A fixed start with an explicit hand-in time occupies the whole interval,
    // even when the second clock is followed by “截止”.
    let exam_range = pair
        && (s[clocks[0].1..clocks[1].0].contains("开考")
            || s[clocks[0].1..clocks[1].0].contains("开始考试"))
        && ["交卷", "截止", "结束", "收卷"]
            .iter()
            .any(|word| s[clocks[1].1..].contains(word));
    let deadline = !exam_range
        && (s.contains("截止") || s.contains("截至") || s.to_ascii_lowercase().contains("ddl"));
    let range = exam_range || pair && SPAN.is_match(&s[clocks[0].1..clocks[1].0]);
    let idx = if range {
        usize::from(deadline)
    } else {
        clocks
            .iter()
            .enumerate()
            .max_by_key(|(_, v)| v.4)
            .map_or(0, |(i, _)| i)
    };
    let mut best = clocks.get(idx);
    // Prefer a dated deadline without a clock to a precise publication time.
    if let Some(clock) = best
        && !range
        && dates.len() > 1
        && let Some(deadline_day) = dates.iter().max_by_key(|d| d.3)
        && deadline_day.3 >= 4
        && deadline_day.3 > clock.4
        && !clocks.iter().any(|c| {
            c.0 >= deadline_day.1 && !dates.iter().any(|d| d.0 > deadline_day.0 && d.0 < c.0)
        })
    {
        best = None
    }
    let selected = if let Some(c) = best {
        dates
            .iter()
            .rev()
            .find(|x| x.1 <= c.0)
            .or_else(|| dates.first())
    } else {
        dates.iter().max_by_key(|v| v.3)
    };
    if !range
        && clocks.len() > 1
        && best.is_some_and(|b| clocks.iter().filter(|x| x.4 == b.4).count() > 1)
    {
        out.unclear = true
    }
    if dates.len() > 1
        && clocks.is_empty()
        && selected.is_some_and(|d| dates.iter().any(|x| x.2 != d.2 && x.3 == d.3))
    {
        out.unclear = true
    }
    let mut day = selected.map(|x| x.2);
    if let Some(clock) = best {
        if day.is_none() {
            if out.unclear
                || s.contains("下周")
                || s.contains("待定")
                || s.contains("另行")
                || (clock.2 < at.time() && !s.contains("今天"))
            {
                out.unclear = true;
                return out;
            }
            day = Some(at.date());
            out.unclear = true;
        }
        let dt = day.unwrap().and_time(clock.2) + Duration::days(clock.3);
        out.due = fmt(dt);
        if range && !deadline {
            let end = day.unwrap().and_time(clocks[1].2) + Duration::days(clocks[1].3);
            if end > dt {
                out.end = fmt(end)
            } else {
                out.unclear = true
            }
        }
    } else if let Some(date) = day {
        if let Some(c) = LESSON.captures(s) {
            let starts = [510, 560, 620, 670, 870, 920, 980, 1030, 1170, 1220, 1270];
            let a = num(&c[1]) as usize;
            let b = c.get(2).map_or(a, |v| num(v.as_str()) as usize);
            if a > 0 && a <= b && b <= 11 {
                out.due = fmt(date.and_time(NaiveTime::MIN) + Duration::minutes(starts[a - 1]));
                out.end =
                    fmt(date.and_time(NaiveTime::MIN) + Duration::minutes(starts[b - 1] + 45));
            }
        }
        if out.due.is_empty() {
            out.due = date.to_string()
        }
    }
    if let Some((printed, other)) = alternative
        && day == Some(printed)
        && let Some(at) = read(&out.due)
    {
        out.alternate_day = (other + (at.date() - printed)).to_string();
    }
    out.evidence = !out.due.is_empty();
    out
}

pub fn minute_of_day(t: NaiveDateTime) -> i64 {
    i64::from(t.hour() * 60 + t.minute())
}

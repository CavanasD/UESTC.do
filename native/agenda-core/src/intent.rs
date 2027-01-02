use crate::{Decision, Message, time};
use aho_corasick::AhoCorasick;
use chrono::NaiveDateTime;
use regex::Regex;
use std::sync::LazyLock;

// A single automaton emits a bitset. Repeating a phrase never inflates the score.
const WORK: u16 = 1;
const ASK: u16 = 2;
const EXAM: u16 = 4;
const CLASS: u16 = 8;
const CHANGE: u16 = 16;
const CANCEL: u16 = 32;
const LIMIT: u16 = 64;
const ENROLL: u16 = 128;
const REQUEST: u16 = 256;
const NOTICE: u16 = 512;
const GROUP: u16 = 1024;
const FORM: u16 = 2048;
const EVENT: u16 = 4096;
static FEATURES: LazyLock<(AhoCorasick, Vec<u16>)> = LazyLock::new(|| {
    let families = [
        (
            EVENT,
            "组会 班会 例会 讲座 研讨会 读书会 会议 集合 开会 答疑 现场答辩 面试 宣讲会 培训会 开题会 讨论会 彩排 汇报会 集体活动",
        ),
        (
            WORK,
            "作业 实验 报告册 实验册 课程设计 实训 大作业 课程论文 调研报告 小组报告 预习报告 阶段报告 结课 项目书 练习题 答辩 随堂测 讨论帖 互评 习题 任务点 作业本 测验 课后题 证明题 选题 开题 报告书 复习题 上机 复习提纲 实验文档 课程报告 课设 验收 项目验收 实践报告 大报告 小论文 结课论文 编程题 课堂派 实验总结 实验数据 课后练习 课程作业",
        ),
        (
            ASK,
            "提交 上交 补交 补做 交到 交作业 交实验 交第 交报告 收作业 上传 填写 填报 收齐 收取 打卡 签到 参加 交给 发到 发送至 完成 记得带 带上 打印 领取 缴费 签字 返校 评教 提交至 录入 复核 核对 确认 回填 交一下 交纸质 发给 导出 预习 收一下 交至 交上来 交齐 缴纳 填好 报送 递交 分享到 交纸版 收报告 查收",
        ),
        (
            EXAM,
            "考试 期末考 期中考 补考 缓考 机考 笔试 考试安排 考场 开考 口试 小测 随堂考试 结课考 月考",
        ),
        (
            CLASS,
            "上课 停课 调课 补课 换课 换教室 调教室 开课 课程安排 线下课 实验课 补上 节课 课程时间 课程地点",
        ),
        (
            CHANGE,
            "改到 改为 改至 更改 更正 变更 推迟 延迟 延期 顺延 延至 延后 延长 提前至 提前到 调整到 调整为 调整至 调课 换到 换成 更换 移至 改期 改在 挪到 移到 延期到 调至 调到 变为 新截止时间 时间有变 另行通知 重新开放 重开",
        ),
        (
            CANCEL,
            "取消 停课 不用交 无需提交 无需上交 暂停 不上课 不收了 免交 不用提交 不用上课 作废 不再收取 不必提交 不需要交 不用上了 不上了 停一次课 无需再交",
        ),
        (
            LIMIT,
            "截止 截至 到期 限时 逾期 最后期限 最迟 最晚 过期 关闭 通道关闭 ddl 之前 之前交 前提交 前完成 前交 前上传",
        ),
        (ENROLL, "选课 补选 退选 补退选 退课 选课轮次 抢课"),
        (
            REQUEST,
            "请大家 请同学 请各位 请务必 需要大家 各位同学 同学们 务必 要求大家 所有人 记得 一定要 尽快 每人 每组 还没交 尚未提交 请于 还未完成",
        ),
        (
            NOTICE,
            "通知 提醒 安排如下 公告 重要 各班 班委 负责人 各组 统一收 名单 现将 注意事项",
        ),
        (GROUP, "@全体成员 @所有人 @全体"),
        (
            FORM,
            "收集表 问卷 报名 回执 腾讯文档 登记表 统计表 申请表 综测 志愿 填表 报名表 申请材料 在线表格 信息收集",
        ),
    ];
    let mut words = Vec::new();
    let mut map = Vec::new();
    for (mask, text) in families {
        for w in text.split_whitespace() {
            words.push(w);
            map.push(mask)
        }
    }
    (
        AhoCorasick::builder()
            .ascii_case_insensitive(true)
            .build(words)
            .unwrap(),
        map,
    )
});
fn features(s: &str) -> u16 {
    let (ac, mask) = &*FEATURES;
    ac.find_overlapping_iter(s).fold(0, |flags, hit| {
        let flag = mask[hit.pattern().as_usize()];
        // A section number identifies an assignment's audience. Only
        // suppress that occurrence, since the notice can also open enrollment.
        if flag == ENROLL
            && ["号", "编号", "代码", "序号"]
                .iter()
                .any(|suffix| s[hit.end()..].starts_with(suffix))
        {
            return flags;
        }
        flags | flag
    })
}
static QUESTION: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(
    r"请问|有人知道|有没有|谁有|谁知道|还有谁|谁没|求问|求一份|求个|求一下|问一下|是啥|怎么(交|写|做|弄|提|搞|上传|样)|什么时候|啥时候|几号|哪天|几点|是不是|能不能|要不要|[?？]|(?:吗|嘛|呢|了没|没呀|来着|交没|是吧)[。！\s]*$"
).unwrap()
});
static CHAT: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(
    "我(也|已经|刚|都|还|早|好像|昨天|今天)?(写|做|没|上交|交|提交|完成|上传|考)|已(经)?(提交|上交|交了|完成|考完|上传)|不用管|写完了|终于交|交过了|交了的|交不上|不交作业了|提交失败|提交成功|上次考试|考完了|刚考完|求答案|代写|代考|代刷|有偿|出答案|收到了|好难|寄了|笑死|不会做|我想|应该是|听说|好像|据说|假如|可能要|大概是|不确定|我记得|不知道|考试周(?:[^一二三四五六日天1-7]|$)|查成绩|往年|历年|作业答案|作业解析|考试真题|考试范围|考试复习|复习资料|成绩公布|试卷分析"
).unwrap()
});
static PERSONAL: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?:^|[^给找问向到由和让])我(?:也|还|都|就|先|要|打算|准备|刚|刚刚|已经|想|不想|之前|把|上周|现在|今天|明天|明早|明晚|昨天|昨晚|一会|下周|下午|晚上|上午|这次|昨天|昨|晚|去|在|[0-9])+.{0,12}?(?:交|考|上课|做|写|完成|上传|发给|参加|赶|开会)|(?:作业|实验|报告|考试).{0,8}我(?:在|还|打算|准备|都|先|交了|想)").unwrap()
});
static REPORT: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?:系统|平台|提交入口|学习通).{0,8}(?:崩|好卡|卡了|打不开|故障|报错)|发不出去|提交不了|没法提交|无法提交|交不了|已(?:经)?(?:收齐|收完|批改完|批阅|交齐|截止|结束)|截止了|作业(?:答案|解析)|成绩已公布|辛苦了|结束后再|考完再|考试之后再|没有(?:布置)?作业").unwrap()
});
static DIRECTIVE: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?:请|务必|需要|记得|尽快|一定要|别忘了|尚未|还没|未完成|未提交|没交的|未交的).{0,42}(?:提交|补交|填写|填报|核对|参加|交给|上传|完成|重交|补做|改为|确认|补签)").unwrap()
});
static UNCHANGED: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?:不|并未|未|无需|没有|不会|不能)(?:再|作)?(?:延期|推迟|顺延|调整|延长|变更|取消)|(?:不用|无需|不要)重复(?:提交|上交)|按原计划").unwrap()
});
static EXAM_ADMIN: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?:考试|补考|缓考|考场|期[末中]考).{0,6}(?:申请|报名|登记|核对|信息确认|资格|签到表|复核|征集)|(?:报名|申请|登记|核对|复核).{0,8}(?:考试|补考|缓考|考场)").unwrap()
});
static ONLINE: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new("(?i)慕课|mooc|学习通|雨课堂|超星|线上|在线考试|考试平台|网络考试|网课|在线作答")
        .unwrap()
});
static CLOSE: LazyLock<Regex> =
    LazyLock::new(|| Regex::new("(?i)截止|截至|ddl|关闭|最晚交卷|最迟提交|前完成|前提交").unwrap());
static FIXED_EXAM: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new("开考|准时|进场|入场|签到|到场|考场|开始考试|监考|集合|报到").unwrap()
});
fn exam_deadline(s: &str, kind: &str, timing: &time::Timing) -> bool {
    kind == "考试"
        && timing.end.is_empty()
        && ONLINE.is_match(s)
        && CLOSE.is_match(s)
        && !FIXED_EXAM.is_match(s)
}
fn classify(s: &str, flags: u16, span: bool) -> &'static str {
    let has = |flag| flags & flag != 0;
    if has(ENROLL) {
        "选课"
    } else if has(EVENT)
        && (s.contains("答疑")
            || (!has(LIMIT | FORM | EXAM)
                && (!has(WORK)
                    || s.contains("组会")
                    || s.contains("班会")
                    || s.contains("汇报会"))))
    {
        "日程"
    } else if has(EXAM) && !EXAM_ADMIN.is_match(s) {
        "考试"
    } else if has(CLASS)
        && (!has(WORK)
            || (has(CHANGE | CANCEL) && !s.contains("作业"))
            || (s.contains("实验课") && !s.contains("报告") && !s.contains("作业") && !has(LIMIT)))
    {
        "课程"
    } else if span && !has(LIMIT | ASK | WORK | FORM) {
        "日程"
    } else {
        "待办"
    }
}
static HEAD: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"^(?:(?:@全体成员|@所有人|@全体|各位同学们?|同学们|各位同学|各位|大家好|通知|重要通知|温馨提示|请大家|请同学们|请各位|麻烦大家|记得|请务必|请于|请|提醒|[①-⑳]|[0-9]{1,2}、)[，,:：！!。\s]*)+").unwrap()
});
static LINK: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"https?://[^\s，。；！？、）]+").unwrap());
static ROOM: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(
    r"(?:清水河校区|沙河校区)?\s*(?:品学楼|立人楼|科教楼|基础实验楼|研究院大楼|主楼|二教|一教|三教|四教|综合楼|教学楼|实验楼|学生活动中心|体育馆|图书馆|创新中心)\s*[-A-Za-z0-9一二三四五区栋楼室层 ]{0,10}|(?:腾讯会议|会议号)[ ：:]*[0-9 -]{9,14}|(?:教室|地点|考场)[:： ]+[A-Za-z]?[0-9]{3,4}"
).unwrap()
});
static SIGNAL: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(
    r"([本这下]?周[一二三四五六日天]|[今明][早天晚日]|后天|[0-9]+[./月][0-9]+[日号]?|[0-9]{1,2}:[0-9]{2}|[0-9一二三四五六七八九十]+点)"
).unwrap()
});
static SPLIT: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(
    r"(?m)(?:^|[\s；;：:]|@全体成员|@所有人|@全体)\s*(?:[1-9][0-9]?[、.．)）]\s*|[①-⑳]|[（(][一二三四五六七八九十1-9][)）])"
).unwrap()
});
static KEY: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(
    "每位同学|同学们|请大家|同学|大家|请|务必|之前|以前|最晚|提前|最迟|截止时间|截止日期|截止|截至|提醒|通知|@全体成员|@所有人|[0-9]{1,2}:[0-9]{1,2}|[0-9]{1,2}月[0-9]{1,2}日?|[今明][晚天早日]|后天|[本下这]?周[一二三四五六日]|下午|上午|晚上|中午|[0-9一二三四五六七八九十两]+点半?|上交|提交|上传|完成|交到|按时|学习通|记得|统一|需要"
).unwrap()
});
static ORDINAL: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(
        r"第([0-9零一二三四五六七八九十两]{1,4})(?:次|份|个)?(实验|作业|项目|测验|报告|任务|习题)",
    )
    .unwrap()
});
static CARDINAL: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(
        r"(实验|作业|项目|测验|报告|任务|习题|第|lab|hw)([0-9零一二三四五六七八九十两]{1,4})",
    )
    .unwrap()
});
static CHANGE_WORDS: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?:延期|顺延|推迟|延后|提前|延长)[0-9一二三四五六七八九十两]{1,3}(?:天|周|小时)|(?:临时)?取消|不用交了?|无需提交|安排变更|改到|改至|调整到|时间不变|同一时间").unwrap()
});

pub(crate) fn normalize(s: &str) -> String {
    let clean = LINK.replace_all(s, " ");
    let clean = CHANGE_WORDS.replace_all(&clean, "");
    let compact = KEY
        .replace_all(&clean, "")
        .chars()
        .filter(|c| c.is_alphanumeric())
        .take(70)
        .collect::<String>()
        .to_lowercase();
    let ordered = ORDINAL.replace_all(&compact, "$2$1");
    CARDINAL
        .replace_all(&ordered, |c: &regex::Captures| {
            format!("{}{}", &c[1], time::num(&c[2]))
        })
        .into_owned()
}
pub(crate) fn place(s: &str) -> String {
    let tail = s.rsplit(['改', '换', '调', '挪', '移']).next().unwrap_or(s);
    ROOM.find(tail)
        .or_else(|| ROOM.find(s))
        .map_or_else(String::new, |m| m.as_str().trim().to_owned())
}
static TRIM: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(
    r"^(?:(?:大家|于|在\s+|前往|之前|以前|截止于|截止时间|截止至|截止|截至|到\s+|前\s*在\s+|前(?:[，,:：]|\s+)|原定于?|最晚|最迟|从\s+|的|本周末|下周末|周末|请|提醒|时间:|地点:|务必|[-~:（）()、【】])\s*)+|(?:\s*(?:由?原定于?|请在\s+完成|于?\s+开放|截止时间|截止|截至|之前|以前|(?:更正|改|调整|推迟|顺延|延|延期|延长|提前|调|换)(?:为|到|至)|在|至|于|于前|[-~:（）()、【】]))+$"
).unwrap()
});
static AFTER_TIME: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(
    r"(?:^|\s)(?:前|之前|以前)?\s*(?:在\s+)?(提交|上交|交|完成|上传|开会|填写|核对|打卡|到场|集合)|(?:改到|改为|调整至|顺延到|延至|推迟到)\s+(?:提交|上交|交)"
).unwrap()
});
static SECTION: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"^(?:请)?选课(?:号|编号|代码|序号)(?:为|是|:)?[a-zA-Z0-9、, \-]{1,40}的同学们?\s*")
        .unwrap()
});
static SEPARATOR: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"\s+").unwrap());

fn short_title(s: &str) -> String {
    let content = SECTION.replace(s, "");
    let without_room = ROOM.replace_all(&content, " ");
    let without_time = time::strip_timing(&without_room);
    let subject = AFTER_TIME.replace_all(&without_time, "$1");
    let trimmed = TRIM.replace_all(subject.trim(), "");
    let title = SEPARATOR.replace_all(trimmed.trim(), " ");
    let useful = title.chars().filter(|c| c.is_alphanumeric()).count() >= 2;
    if useful
        && !matches!(
            title.as_ref(),
            "取消" | "完成" | "提交" | "改期" | "截止" | "延期" | "作废"
        )
    {
        title.into_owned()
    } else {
        s.to_owned()
    }
}
fn compact_title(s: &str) -> String {
    let mut best = "";
    let mut weight = -100;
    for part in s.split(['\n', '。', '！', ';', '；', '，']).take(28) {
        let trimmed = HEAD.replace(part.trim(), "");
        let flags = features(&trimmed);
        let score = i32::from(flags & (EXAM | WORK | FORM | ENROLL | CLASS | EVENT) != 0) * 9
            + i32::from(flags & (ASK | CHANGE | CANCEL) != 0) * 6
            + i32::from(trimmed.chars().count() >= 4) * 3
            - i32::from(part.chars().count() > 44) * 3
            - i32::from(trimmed.is_empty()) * 20;
        if score > weight {
            weight = score;
            best = part
        }
    }
    let title = HEAD.replace(best.trim(), "");
    title
        .trim_matches([' ', '，', '。', '：', ':', '!', '！'])
        .chars()
        .take(44)
        .collect()
}

pub fn extract(m: &Message, at: NaiveDateTime, now: NaiveDateTime) -> Vec<Decision> {
    let s = m.text.trim();
    if s.is_empty() || !m.manual && features(s) == 0 {
        return vec![];
    }
    let normalized = time::canonical(&LINK.replace_all(s, " "));
    let s = normalized.trim();
    if m.manual {
        let timing = time::parse(s, at);
        if timing.due.is_empty() {
            return Vec::new();
        }
        let f = features(s);
        let kind = classify(s, f, !timing.end.is_empty());
        let deadline_only = exam_deadline(s, kind, &timing);
        let kind = if deadline_only { "待办" } else { kind };
        return vec![Decision {
            id: m.id.clone(),
            deadline_only,
            title: if timing.unclear || m.text.contains("://") {
                m.text.clone()
            } else {
                short_title(s)
            }
            .chars()
            .take(120)
            .collect(),
            kind: kind.into(),
            action: "add",
            place: place(s),
            due: timing.due,
            end: timing.end,
            ambiguous: timing.unclear,
            weekday_conflict: timing.weekday_conflict,
            alternate_day: timing.alternate_day,
            ..Default::default()
        }];
    }
    let mut points: Vec<_> = SPLIT
        .find_iter(s)
        .filter(|m| {
            !m.as_str().ends_with('.') || !s[m.end()..].starts_with(|c: char| c.is_ascii_digit())
        })
        .map(|v| v.start())
        .take(12)
        .collect();
    let broadcast = m.broadcast || features(s) & GROUP != 0;
    let mut result = vec![];
    if points.len() > 1 {
        points.push(s.len());
        for (j, part) in points.windows(2).enumerate() {
            if let Some(mut d) = one(&s[part[0]..part[1]], m, at, now, broadcast) {
                d.fragment = j;
                result.push(d);
            }
        }
    } else if !s.contains(['改', '延', '换', '调']) && SIGNAL.find_iter(s).take(2).count() == 2
    {
        // A dated release and its deadline are one assignment. Only split
        // independent clauses with their own object, date and action.
        let parts: Vec<_> = s
            .split(['；', ';', '\n', '，', '。'])
            .filter(|v| {
                let flags = features(v);
                flags & (WORK | EXAM | CLASS | FORM | EVENT | ENROLL) != 0
                    && (flags & (ASK | LIMIT | EXAM | EVENT | CLASS) != 0 || v.contains('交'))
                    && SIGNAL.is_match(v)
            })
            .take(12)
            .collect();
        if parts.len() > 1 {
            for (j, part) in parts.into_iter().enumerate() {
                if let Some(mut d) = one(part, m, at, now, broadcast) {
                    d.fragment = j;
                    result.push(d)
                }
            }
        }
    }
    if result.is_empty()
        && let Some(d) = one(s, m, at, now, broadcast)
    {
        result.push(d)
    }
    result
}
fn one(
    s: &str,
    m: &Message,
    at: NaiveDateTime,
    now: NaiveDateTime,
    broadcast: bool,
) -> Option<Decision> {
    let directive = DIRECTIVE.is_match(s);
    let unchanged = UNCHANGED.is_match(s);
    let mut flags = features(s);
    if unchanged {
        if !SIGNAL.is_match(s) {
            return None;
        }
        flags &= !(CHANGE | CANCEL);
    }
    let has = |flag| flags & flag != 0;
    let request = has(REQUEST) || s.starts_with('请') || broadcast || directive;
    let question = QUESTION.is_match(s);
    if question && !(request && has(LIMIT) && s.chars().count() > 30) {
        return None;
    }
    let subject = has(WORK | EXAM | CLASS | FORM | ENROLL | EVENT);
    if !(subject || has(CHANGE | CANCEL | ASK | LIMIT)) {
        return None;
    }
    if (PERSONAL.is_match(s) || REPORT.is_match(s))
        && !(directive && has(LIMIT) && SIGNAL.is_match(s))
    {
        return None;
    }
    if CHAT.is_match(s)
        && !(directive || (request && has(LIMIT | CHANGE | CANCEL) && SIGNAL.is_match(s)))
    {
        return None;
    }
    if s.contains("不要相信") || s.contains("不要点") || s.contains("仅供参考") && !has(LIMIT)
    {
        return None;
    }
    let timing = time::parse(s, at);
    let room = place(s);
    if has(CHANGE | CANCEL) && !subject && !has(LIMIT | ASK) && !timing.evidence && room.is_empty()
    {
        return None;
    }
    let revision = if timing.weekday_conflict {
        None
    } else {
        time::Revision::parse(s, &timing.due)
    };
    let action = if has(CANCEL) && !s.contains("取消后") {
        "cancel"
    } else if has(CHANGE) || revision.is_some() {
        "reschedule"
    } else {
        "add"
    };
    let kind = classify(s, flags, !timing.end.is_empty());
    let deadline_only = exam_deadline(s, kind, &timing);
    let kind = if deadline_only { "待办" } else { kind };
    let mut reasons = vec![];
    let mut score = 0;
    let mut evidence = |value, label| {
        score += value;
        reasons.push(label)
    };
    if subject {
        evidence(24, "课程事项")
    }
    if has(ASK) {
        evidence(24, "明确动作")
    }
    if has(LIMIT) || deadline_only {
        evidence(
            21,
            if deadline_only {
                "线上截止"
            } else {
                "截止要求"
            },
        )
    }
    if timing.evidence {
        evidence(if timing.due.len() == 16 { 26 } else { 19 }, "有时间")
    }
    if !room.is_empty() {
        evidence(9, "有地点")
    }
    if has(CANCEL) {
        evidence(30, "取消通知")
    } else if has(CHANGE) {
        evidence(26, "安排变更")
    }
    if broadcast {
        evidence(13, "全体通知")
    } else if request || has(NOTICE) {
        evidence(9, "行动要求")
    }
    if kind == "考试" || kind == "课程" {
        score += 6
    }
    if s.chars().count() > 660 {
        score -= 8
    }
    if question || timing.unclear {
        score -= 7
    }
    if score < 41 || (!subject && !has(ASK | CHANGE | CANCEL) && !request) {
        return None;
    }
    let clean = SPLIT.replace(s, |c: &regex::Captures| {
        let mark = c.get(0).unwrap();
        if mark.start() == 0
            && (!mark.as_str().ends_with('.')
                || !s[mark.end()..].starts_with(|c: char| c.is_ascii_digit()))
        {
            String::new()
        } else {
            mark.as_str().to_owned()
        }
    });
    let mut title = compact_title(&clean);
    if (!timing.unclear || timing.weekday_conflict) && timing.evidence {
        title = short_title(&title);
    }
    if title.chars().count() < 2 {
        return None;
    }
    let signature = normalize(&title).trim_start_matches('交').to_owned();
    let stale = time::is_past(
        kind,
        &timing.due,
        &timing.end,
        deadline_only,
        &timing.alternate_day,
        now,
    );
    let ambiguous = timing.unclear
        || question
        || (action != "cancel" && timing.due.is_empty())
        || (action == "reschedule" && !SIGNAL.is_match(s) && room.is_empty());
    if timing.weekday_conflict {
        reasons.insert(0, "日期与星期不符")
    } else if ambiguous {
        reasons.push("待核对")
    }
    Some(Decision {
        id: m.id.clone(),
        deadline_only,
        kind: kind.to_owned(),
        title,
        due: timing.due,
        end: timing.end,
        place: room,
        action,
        score: score.clamp(0, 99),
        reasons,
        signature,
        revision,
        weekday_conflict: timing.weekday_conflict,
        alternate_day: timing.alternate_day,
        ambiguous,
        stale,
        ..Default::default()
    })
}

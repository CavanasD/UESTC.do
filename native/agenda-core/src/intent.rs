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
            "组会 班会 例会 讲座 研讨会 读书会 会议 集合 开会 线下答疑 答疑课 现场答辩 面试 宣讲会 培训会 开题会 讨论会 彩排 汇报会 集体活动",
        ),
        (
            WORK,
            "作业 实验报告 实验课 报告册 实验册 课程设计 实训 大作业 课程论文 调研报告 小组报告 预习报告 阶段报告 结课 项目书 练习题 答辩 随堂测 讨论帖 互评 习题 任务点 作业本 测验 课后题 证明题 选题 开题 报告书 复习题 上机 复习提纲 实验文档 课程报告 课设 验收 项目验收 实践报告 大报告 小论文 结课论文 编程题 课堂派 实验总结 实验数据 课后练习 课程作业",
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
    ac.find_overlapping_iter(s)
        .fold(0, |x, v| x | mask[v.pattern().as_usize()])
}
static QUESTION: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(
    r"请问|有人知道|有没有|谁有|谁知道|求问|问一下|是啥|怎么(交|写|做|弄|提|搞|上传)|什么时候|啥时候|几号|哪天|几点|是不是|能不能|要不要|[吗嘛么呢啊吧]?[?？]|(?:吗|嘛|呢|了没|没呀|来着|交没|是吧)[。！\s]*$"
).unwrap()
});
static CHAT: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(
    "我(也|已经|刚|都|还|早|好像|昨天|今天)?(写|做|没|上交|交|提交|完成|上传|考)|已(经)?(提交|上交|交了|完成|考完|上传)|不用管|写完了|终于交|交过了|交了的|交不上|不交作业了|提交失败|提交成功|上次考试|考完了|刚考完|求答案|代写|代考|代刷|有偿|出答案|收到了|好难|寄了|笑死|不会做|我想|应该是|听说|好像|据说|假如|可能要|大概是|不确定|我记得|不知道|考试周|查成绩|往年|历年|作业答案|作业解析|考试真题|考试范围|考试复习|复习资料|成绩公布|试卷分析"
).unwrap()
});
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
    r"(?m)(?:^|[\n；;：:]|@全体成员|@所有人|@全体)\s*(?:[1-9][0-9]?[、.．)）]\s*|[①-⑳]|[（(][一二三四五六七八九十1-9][)）])"
).unwrap()
});
static KEY: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(
    "每位同学|同学们|请大家|同学|大家|请|务必|之前|以前|最晚|提前|最迟|截止时间|截止日期|截止|截至|提醒|通知|@全体成员|@所有人|[0-9]{1,2}:[0-9]{1,2}|[0-9]{1,2}月[0-9]{1,2}日?|[今明][晚天早日]|后天|[本下这]?周[一二三四五六日]|下午|上午|晚上|中午|[0-9一二三四五六七八九十两]+点半?|上交|提交|上传|完成|交到|按时|学习通|记得|统一|需要"
).unwrap()
});

pub(crate) fn normalize(s: &str) -> String {
    let clean = LINK.replace_all(s, " ");
    KEY.replace_all(&clean, "")
        .chars()
        .filter(|c| c.is_alphanumeric())
        .take(70)
        .collect::<String>()
        .to_lowercase()
}
pub(crate) fn place(s: &str) -> String {
    let tail = s.rsplit(['改', '换']).next().unwrap_or(s);
    ROOM.find(tail)
        .or_else(|| ROOM.find(s))
        .map_or_else(String::new, |m| m.as_str().trim().to_owned())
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
    let normalized = LINK
        .replace_all(s, " ")
        .replace(['：', '﹕'], ":")
        .replace(['～', '—'], "~");
    let s = normalized.trim();
    if m.manual {
        let timing = time::parse(s, at);
        if timing.due.is_empty() {
            return Vec::new();
        }
        let f = features(s);
        let kind = if f & EXAM != 0 && !s.contains("考试报名") {
            "考试"
        } else if f & ENROLL != 0 {
            "选课"
        } else if f & CLASS != 0 && f & (LIMIT | ASK) == 0 {
            "课程"
        } else if f & EVENT != 0 || !timing.end.is_empty() {
            "日程"
        } else {
            "待办"
        };
        return vec![Decision {
            id: m.id.clone(),
            title: s.chars().take(100).collect(),
            kind: kind.into(),
            action: "add",
            place: place(s),
            due: timing.due,
            end: timing.end,
            ambiguous: timing.unclear,
            ..Default::default()
        }];
    }
    let mut points: Vec<_> = SPLIT.find_iter(s).map(|v| v.start()).take(12).collect();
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
    let flags = features(s);
    let has = |flag| flags & flag != 0;
    let request = has(REQUEST) || s.starts_with('请') || broadcast;
    let question = QUESTION.is_match(s);
    if question && !(request && has(LIMIT) && s.chars().count() > 30) {
        return None;
    }
    let subject = has(WORK | EXAM | CLASS | FORM | ENROLL | EVENT);
    if !(subject || has(CHANGE | CANCEL | ASK | LIMIT)) {
        return None;
    }
    if CHAT.is_match(s) && !(request && has(LIMIT | CHANGE | CANCEL | ASK)) {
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
    let action = if has(CANCEL) && !s.contains("取消后") {
        "cancel"
    } else if has(CHANGE) {
        "reschedule"
    } else {
        "add"
    };
    let kind = if has(EXAM) && !s.contains("考试报名") {
        "考试"
    } else if has(ENROLL) {
        "选课"
    } else if has(EVENT) && !has(LIMIT | WORK | FORM) {
        "日程"
    } else if has(CLASS) && (!has(WORK) || has(CHANGE | CANCEL) || !has(ASK)) {
        "课程"
    } else {
        "待办"
    };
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
    if has(LIMIT) {
        evidence(21, "截止要求")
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
    let clean = SPLIT.replace(s, "");
    let title = compact_title(&clean);
    if title.chars().count() < 2 {
        return None;
    }
    let signature = normalize(&title).trim_start_matches('交').to_owned();
    let stale = time::read(if timing.end.is_empty() {
        &timing.due
    } else {
        &timing.end
    })
    .is_some_and(|end| end < now);
    let ambiguous = timing.unclear
        || question
        || (action != "cancel" && timing.due.is_empty())
        || (action == "reschedule" && !SIGNAL.is_match(s) && room.is_empty());
    if ambiguous {
        reasons.push("待核对")
    }
    Some(Decision {
        id: m.id.clone(),
        kind: kind.to_owned(),
        title,
        due: timing.due,
        end: timing.end,
        place: room,
        action,
        score: score.clamp(0, 99),
        reasons,
        signature,
        ambiguous,
        stale,
        ..Default::default()
    })
}

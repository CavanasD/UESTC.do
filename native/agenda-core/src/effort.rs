use crate::Task;
use aho_corasick::AhoCorasick;
use regex::Regex;
use std::{collections::HashMap, sync::LazyLock};

#[derive(Clone, Copy, Default, Hash, PartialEq, Eq)]
enum Category {
    Admin,
    Quiz,
    Project,
    Report,
    Presentation,
    Reading,
    Exam,
    #[default]
    Assignment,
}

static TYPES: LazyLock<(AhoCorasick, Vec<Category>)> = LazyLock::new(|| {
    use Category::*;
    let mut kinds = Vec::new();
    let mut words = Vec::new();
    for (kind, terms) in [
        (
            Admin,
            "确认 签到 报名 组队登记 申请表 上传 填写 领取 打印 投票 核对 填报 评教 回执 收集表 归还",
        ),
        (Quiz, "测验 小测 测试 随堂测 预习题 单元测试 自测"),
        (
            Project,
            "课程设计 大作业 项目开发 结课论文 课程论文 小组项目 实训项目 期末论文 毕业设计",
        ),
        (Report, "报告 实验册 实验总结 实践总结 调研 开题 论文 课设"),
        (Presentation, "答辩 展示 演讲 汇报 幻灯片 ppt"),
        (Reading, "阅读 预习 复习 整理笔记 复盘 学习视频 视频学习"),
    ] {
        for word in terms.split_whitespace() {
            kinds.push(kind);
            words.push(word);
        }
    }
    (
        AhoCorasick::builder()
            .ascii_case_insensitive(true)
            .build(words)
            .unwrap(),
        kinds,
    )
});
static WORDS: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"([1-9][0-9]{2,4})\s*字").unwrap());

impl Category {
    fn of(t: &Task) -> Self {
        if t.kind == "考试" {
            return Self::Exam;
        }
        let (terms, kinds) = &*TYPES;
        terms
            .find_overlapping_iter(&t.title)
            .map(|m| kinds[m.pattern().as_usize()])
            .max_by_key(|kind| kind.prior())
            .unwrap_or_default()
    }
    fn prior(self) -> i64 {
        match self {
            Self::Admin => 15,
            Self::Quiz | Self::Reading => 30,
            Self::Assignment => 45,
            Self::Presentation => 60,
            Self::Exam | Self::Report => 90,
            Self::Project => 150,
        }
    }
}

#[derive(Default)]
struct History {
    total: i64,
    samples: i64,
}
impl History {
    fn observe(&mut self, minutes: i64, prior: i64) {
        // Winsorize single outliers. Only explicit estimates on finished tasks are samples.
        self.total += minutes.clamp((prior / 3).max(15), prior * 3);
        self.samples += 1;
    }
    fn shrink(&self, prior: i64, pseudo: i64) -> i64 {
        (self.total + pseudo * prior) / (self.samples + pseudo)
    }
}

// Account-local, hierarchical smoothing: a new course falls back to the
// personal category distribution, then to the category's cold-start prior.
#[derive(Default)]
pub(crate) struct Effort<'a> {
    global: HashMap<Category, History>,
    courses: HashMap<(&'a str, Category), History>,
}
impl<'a> Effort<'a> {
    pub fn learn(tasks: &'a [Task]) -> Self {
        let mut model = Self::default();
        for task in tasks {
            if task.state != "done"
                || task.minutes == 0
                || task.estimated_by_model
                || !matches!(task.kind.as_str(), "考试" | "待办")
            {
                continue;
            }
            let kind = Category::of(task);
            let amount = i64::from(task.minutes);
            model
                .global
                .entry(kind)
                .or_default()
                .observe(amount, kind.prior());
            if !task.course.is_empty() {
                model
                    .courses
                    .entry((&task.course, kind))
                    .or_default()
                    .observe(amount, kind.prior());
            }
        }
        model
    }

    pub fn estimate(&self, t: &Task) -> i64 {
        if t.minutes > 0 {
            return i64::from(t.minutes.clamp(15, 480));
        }
        let kind = Category::of(t);
        let mut duration = kind.prior();
        if let Some(stats) = self.global.get(&kind) {
            duration = stats.shrink(duration, 6)
        }
        if let Some(stats) = self.courses.get(&(t.course.as_str(), kind)) {
            duration = stats.shrink(duration, 3)
        }
        if matches!(kind, Category::Report | Category::Project)
            && let Some(size) = WORDS.captures(&t.title)
            && let Ok(words) = size[1].parse::<i64>()
        {
            duration = duration.max(words / 18)
        }
        ((duration + 2) / 5 * 5).clamp(15, 360)
    }
}

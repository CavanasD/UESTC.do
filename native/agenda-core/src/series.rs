use crate::time;
use regex::Regex;
use std::sync::LazyLock;

// Keep the same ordinal interpretation for chat revisions and study plans.
static INDEX: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(
        r"(?i:实验|作业|项目|测验|测试|第|报告|任务|章节|习题|lab|hw)\s*[-#：:]?\s*([0-9零一二三四五六七八九十两]{1,4})",
    )
    .unwrap()
});

pub(crate) fn number(s: &str) -> Option<u32> {
    INDEX.captures(s).map(|v| time::num(&v[1]))
}

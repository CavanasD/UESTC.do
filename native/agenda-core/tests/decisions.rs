use agenda_core::{Message, Observation, Request, Task, run};
use chrono::NaiveDateTime;
fn fixture() -> Request {
    let now = NaiveDateTime::parse_from_str("2027-01-01 02:30", "%Y-%m-%d %H:%M")
        .unwrap()
        .and_utc()
        .timestamp();
    Request {
        version: 1,
        now,
        plan: true,
        routine: Default::default(),
        messages: vec![],
        tasks: vec![],
        observations: vec![],
    }
}
#[test]
fn dates_discussion_and_revisions() {
    let mut r = fixture();
    for (i, text) in [
        "请问实验三报告怎么交？",
        "考试周好累",
        "今晚十二点前交作业",
        "@全体成员 1、周日交实验一报告\n2、下周三提交实验二报告",
        "实验三报告由原定周五晚上八点改到下周一晚上九点，请及时提交",
        "实验报告原定1月5日截止，延期两天",
        "明晚九点交实验三报告",
        "明晚九点交实验二报告",
        "明晚九点交实验二报告",
    ]
    .into_iter()
    .enumerate()
    {
        r.messages.push(Message {
            id: i.to_string(),
            scope: "course".into(),
            sent: r.now,
            text: text.into(),
            ..Default::default()
        })
    }
    let items = run(r).unwrap().decisions;
    assert_eq!(items.len(), 8);
    assert_eq!(items[0].due, "2027-01-02T00:00");
    assert_eq!(items[1].due, "2027-01-03");
    assert_eq!(items[2].due, "2027-01-06");
    assert_eq!(items[3].due, "2027-01-04T21:00");
    assert_eq!(items[4].due, "2027-01-07");
    assert!(!items[6].duplicate && items[7].duplicate);
}
#[test]
fn fixed_events_block_work_and_terminal_status_survives_deadline() {
    let mut r = fixture();
    for (id, due, kind) in [
        ("A", "11:00", "课程"),
        ("B", "11:15", "考试"),
        ("C", "15:30", "待办"),
        ("D", "16:30", "待办"),
    ] {
        r.tasks.push(Task {
            id: id.into(),
            kind: kind.into(),
            due: format!("2027-01-01T{due}"),
            state: "open".into(),
            minutes: 45,
            ..Default::default()
        });
    }
    for status in [
        "已提交 已截止",
        "已批阅",
        "未提交",
        "已截止 可补交",
        "已退回",
    ] {
        r.observations.push(Observation {
            label: status.into(),
            due: "2026-12-30".into(),
            ..Default::default()
        })
    }
    let res = run(r).unwrap();
    assert!(res.plan[0].conflict && res.plan[1].conflict);
    assert!(res.plan[2].blocks.iter().all(|b| b.end.as_str()<="2027-01-01T10:50" || b.start.as_str()>="2027-01-01T13:30"));
    assert!(res.plan[2].blocks.last().unwrap().end <= res.plan[3].blocks.first().unwrap().start);
    assert_eq!(
        res.progress
            .iter()
            .map(|p| p.state.as_str())
            .collect::<Vec<_>>(),
        ["submitted", "done", "expired", "late", "open"]
    );
}

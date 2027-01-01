//! Offline agenda reasoning. The caller supplies the clock and an account-scoped snapshot.
mod capacity;
mod effort;
mod intent;
mod optimizer;
pub use capacity::Routine;
mod matcher;
mod planner;
mod progress;
mod series;
mod study;
mod time;
pub use planner::{Plan, Slot};
pub use progress::{Observation, Progress};
use serde::{Deserialize, Serialize};

#[derive(Deserialize, Default)]
#[serde(default, rename_all = "camelCase")]
pub struct Message {
    pub id: String,
    pub scope: String,
    pub course: String,
    pub text: String,
    pub sent: i64,
    pub broadcast: bool,
    pub manual: bool,
    pub speaker: String,
}

#[derive(Deserialize, Default, Clone)]
#[serde(default, rename_all = "camelCase")]
pub struct Task {
    pub id: String,
    pub scope: String,
    pub course: String,
    pub title: String,
    pub kind: String,
    pub state: String,
    pub due: String,
    pub end: String,
    pub place: String,
    pub signature: String,
    pub sent: i64,
    pub minutes: u32,
    pub important: bool,
    pub deadline_only: bool,
    pub estimated_by_model: bool,
    pub parent_id: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Request {
    pub version: u8,
    pub now: i64,
    #[serde(default)]
    pub tasks: Vec<Task>,
    #[serde(default)]
    pub messages: Vec<Message>,
    #[serde(default)]
    pub plan: bool,
    #[serde(default)]
    pub routine: Routine,
    #[serde(default)]
    pub observations: Vec<Observation>,
}

#[derive(Serialize, Default, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Decision {
    pub id: String,
    pub fragment: usize,
    pub context: Vec<String>,
    pub title: String,
    pub kind: String,
    pub due: String,
    pub end: String,
    pub place: String,
    pub action: &'static str,
    pub score: i32,
    pub reasons: Vec<&'static str>,
    pub related: String,
    pub signature: String,
    pub duplicate: bool,
    #[serde(skip)]
    pub(crate) revision: Option<time::Revision>,
    pub ambiguous: bool,
    pub stale: bool,
}

#[derive(Serialize, Default)]
pub struct Response {
    pub version: u8,
    pub decisions: Vec<Decision>,
    pub plan: Vec<Plan>,
    pub progress: Vec<Progress>,
}

pub fn run(mut input: Request) -> Result<Response, &'static str> {
    if input.version != 1
        || input.tasks.len() > 12000
        || input.messages.len() > 4000
        || input.observations.len() > 4000
        || input
            .messages
            .iter()
            .any(|m| m.text.len() > 20000 || m.id.len() > 160)
    {
        return Err("invalid input");
    }
    let now = time::beijing(input.now).ok_or("invalid clock")?;
    let mut decisions = Vec::new();
    if !input.messages.is_empty() {
        input.messages.sort_by_key(|m| m.sent);
        let mut index = matcher::Index::from_tasks(&input.tasks);
        let mut origins = Vec::new();
        let messages = &input.messages;
        for (n, m) in messages.iter().enumerate() {
            if let Some(at) = time::beijing(m.sent) {
                let matched = intent::extract(m, at, now);
                origins.extend(std::iter::repeat_n(n, matched.len()));
                if matched.is_empty() && n > 0 {
                    matcher::continue_notice(messages, n, &mut decisions, at, now);
                }
                decisions.extend(matched);
            }
        }
        // Finish same-author continuations before constructing the search index.
        for (d, n) in decisions.iter_mut().zip(origins) {
            let m = &messages[n];
            if !m.manual {
                index.link(m, d, now);
                index.add(m, d);
            }
        }
    }
    let plan = if input.plan {
        planner::arrange(&input.tasks, now, input.routine)
    } else {
        Vec::new()
    };
    Ok(Response {
        version: 1,
        decisions,
        progress: input
            .observations
            .iter()
            .map(|o| progress::resolve(o, now))
            .collect(),
        plan,
    })
}

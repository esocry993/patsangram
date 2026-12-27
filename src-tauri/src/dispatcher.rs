use crate::{
    auth::{self, Action, Step, View},
    messages::{Inbox, Model, Task},
    session::Session,
    telegram::Client,
};
use serde_json::{json, Value};
use std::{
    path::PathBuf,
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc, Mutex,
    },
    thread,
    time::{Duration, Instant},
};
use tokio::sync::{mpsc, watch};

pub struct Service {
    pub inbox: watch::Receiver<Inbox>,
    pub commands: mpsc::Sender<Task>,
    pub view: watch::Receiver<View>,
    pub tx: mpsc::Sender<Action>,
    // Packets of the current call, each of them matters and their order too.
    pub signals: tokio::sync::Mutex<mpsc::UnboundedReceiver<(i64, String)>>,
    stop: Arc<AtomicBool>,
    handle: Mutex<Option<thread::JoinHandle<()>>>,
}

impl Service {
    pub fn start(dir: PathBuf, listener: Option<crate::alerts::Listener>) -> Self {
        let (tx, rx) = mpsc::channel(1);
        let (publish, view) = watch::channel(View::default());
        let (updates, inbox) = watch::channel(Inbox::default());
        let (commands, tasks) = mpsc::channel(64);
        let (signal, signals) = mpsc::unbounded_channel();
        let stop = Arc::new(AtomicBool::new(false));
        let flag = stop.clone();
        let handle = thread::spawn(move || {
            if let Err(reason) = run(dir, rx, &publish, flag, updates, tasks, listener, signal) {
                tracing::error!(reason, "Client startup failed");
                publish.send_modify(|v| {
                    v.revision += 1;
                    v.step = Step::Failed;
                    v.error = Some(reason)
                });
            }
        });
        Self {
            inbox,
            commands,
            view,
            tx,
            signals: tokio::sync::Mutex::new(signals),
            stop,
            handle: Mutex::new(Some(handle)),
        }
    }
    pub fn close(&self) {
        self.stop.store(true, Ordering::Release);
        if let Some(worker) = self.handle.lock().unwrap().take() {
            let _ = worker.join();
        }
    }
}

#[allow(clippy::too_many_arguments)]
fn run(
    dir: PathBuf,
    mut rx: mpsc::Receiver<Action>,
    publish: &watch::Sender<View>,
    stop: Arc<AtomicBool>,
    updates: watch::Sender<Inbox>,
    mut tasks: mpsc::Receiver<Task>,
    mut listener: Option<crate::alerts::Listener>,
    signals: mpsc::UnboundedSender<(i64, String)>,
) -> Result<(), &'static str> {
    let mut model = Model::default();
    let mut owner = None;
    let mut revision = 0;
    let mut last = Instant::now();
    let mut session = Session::load(&dir).map_err(|_| "storage")?;
    let client = Client::open()?;
    let mut view = View::default();
    let mut serial = 0u64;
    let mut pending = None;
    let mut restore = session.api_id > 0;
    let mut deadline = None;
    loop {
        if stop.load(Ordering::Acquire) && deadline.is_none() {
            client.send(json!({"@type":"close"}));
            deadline = Some(Instant::now() + Duration::from_secs(8));
        }
        if deadline.is_some_and(|end| Instant::now() >= end) {
            return Ok(());
        }
        let mut send = None;
        if let Some(event) = client.next() {
            if deadline.is_none() {
                if view.step == Step::Ready && event["@type"] == "updateNotificationGroup" {
                    if let Some(l) = listener.as_mut() {
                        l.event(&event, &model.dialogs, model.active())
                    }
                }
                if event["@type"] == "updateOption" && event["name"] == "my_id" {
                    owner = event["value"]["value"]
                        .as_str()
                        .and_then(|id| id.parse::<i64>().ok())
                        .or_else(|| event["value"]["value"].as_i64())
                        .filter(|id| *id > 0);
                }
                if view.step == Step::Ready
                    && model.archive.is_none()
                    && event["@extra"] == "archive-owner"
                    && event["@type"] == "user"
                {
                    if let Some(id) = event["id"].as_i64().filter(|id| *id > 0) {
                        client.send(model.dialogs.own(id));
                        model.dirty = true;
                        model.archive = Some(crate::archive::Archive::start(dir.clone(), id));
                    }
                }
                if event["@type"] == "updateNewCallSignalingData" {
                    let _ = signals.send((
                        event["call_id"].as_i64().unwrap_or_default(),
                        event["data"].as_str().unwrap_or_default().to_owned(),
                    ));
                }
                model.event(&event, |q| client.send(q));
            }
            if let Some(id) = event["@extra"].as_u64() {
                if pending == Some(id) && event["@type"] == "error" {
                    pending = None;
                    view.busy = false;
                    view.error = Some(auth::error(&event));
                    if view.step == Step::Starting {
                        view.step = Step::Setup;
                    }
                    view.revision += 1;
                    publish.send_replace(view.clone());
                }
            }
            match event["@type"].as_str() {
                Some("updateAuthorizationState") => {
                    let next = auth::state(
                        event["authorization_state"]["@type"]
                            .as_str()
                            .unwrap_or_default(),
                    );
                    if next == Step::Ready && view.step != Step::Ready {
                        client.send(crate::alerts::subscribe());
                        if let Some(id) = owner {
                            client.send(model.dialogs.own(id));
                            model.archive = Some(crate::archive::Archive::start(dir.clone(), id));
                        } else {
                            client.send(json!({"@type":"getMe","@extra":"archive-owner"}));
                        }
                        if let Some(q) = model.dialogs.vault() {
                            client.send(q);
                        }
                        if let Some(q) = model.dialogs.page() {
                            client.send(q)
                        }
                        model.dirty = true;
                    } else if view.step == Step::Ready && next != Step::Ready {
                        owner = None;
                        model = Model::default();
                        revision += 1;
                        updates.send_replace(model.snapshot(revision));
                    }
                    view.step = next;
                    view.error = None;
                    view.busy = false;
                    pending = None;
                    if next == Step::Setup && restore {
                        restore = false;
                        // The saved session opens by itself, the form would only flash.
                        view.step = Step::Starting;
                        send = Some(auth::parameters(&session, &dir));
                    } else {
                        view.revision += 1;
                        publish.send_replace(view.clone());
                    }
                    if next == Step::Closed {
                        return Ok(());
                    }
                }
                Some("updateConnectionState") => {
                    view.network = match event["state"]["@type"].as_str() {
                        Some("connectionStateReady") => "online",
                        Some("connectionStateWaitingForNetwork") => "offline",
                        _ => "connecting",
                    };
                    view.revision += 1;
                    publish.send_replace(view.clone());
                }
                _ => {}
            }
        }
        if deadline.is_some() {
            continue;
        }
        for _ in 0..16 {
            let Ok(task) = tasks.try_recv() else { break };
            if view.step == Step::Ready {
                model.command(task, |q| client.send(q))
            } else {
                let _ = task.1.send(Err("closed"));
            }
        }
        model.restore();
        if view.step == Step::Ready && model.dirty && last.elapsed() >= Duration::from_millis(35) {
            revision += 1;
            updates.send_replace(model.snapshot(revision));
            model.published();
            last = Instant::now();
            model.dirty = false;
        }
        if let Ok(action) = rx.try_recv() {
            if !view.busy && send.is_none() {
                match auth::request(view.step, action, &mut session, &dir) {
                    Ok(request) => send = Some(request),
                    Err(reason) => {
                        view.error = Some(reason);
                        view.revision += 1;
                        publish.send_replace(view.clone());
                    }
                }
            }
        }
        if let Some(mut request) = send {
            serial += 1;
            pending = Some(serial);
            request["@extra"] = Value::from(serial);
            view.busy = true;
            view.error = None;
            view.revision += 1;
            publish.send_replace(view.clone());
            client.send(request);
        }
    }
}

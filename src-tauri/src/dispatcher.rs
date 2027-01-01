// The only thread that talks to TDLib. It takes the events of all accounts from one receiver
// and hands each of them to the account it belongs to.
use crate::{
    accounts::{folder, furnish, wipe, Answer, Book, Order, Roster, Row, Service, MOST},
    alerts::{Listener, Origin},
    auth::{self, Action, Step, View},
    messages::{Inbox, Model, Task},
    session::{program, Session},
    telegram::Telegram,
};
use serde_json::{json, Value};
use std::{
    path::PathBuf,
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc, RwLock,
    },
    time::{Duration, Instant},
};
use tokio::sync::{mpsc, watch};

// How often the page is told what has changed.
const PAUSE: Duration = Duration::from_millis(35);
// How long TDLib is listened to when nothing waits.
const IDLE: Duration = Duration::from_millis(40);

// One account.
struct Core {
    slot: u32,
    dir: PathBuf,
    root: PathBuf,
    publish: watch::Sender<View>,
    updates: watch::Sender<Inbox>,
    tasks: mpsc::Receiver<Task>,
    actions: mpsc::Receiver<Action>,
    signals: mpsc::UnboundedSender<(i64, String)>,
    // The client of TDLib, 0 while there is none.
    client: i32,
    opened: Option<Instant>,
    session: Option<Session>,
    model: Model,
    view: View,
    owner: Option<i64>,
    // Of the snapshot. It only grows, whatever happens to the client.
    revision: u64,
    last: Instant,
    serial: u64,
    pending: Option<u64>,
    // The saved session is opened without asking for anything.
    restore: bool,
    // Its parameters are sent, and there is no answer yet.
    entering: bool,
    // The client is gone.
    closed: bool,
    // The user goes back to the number: the client is thrown away and made again, and the
    // page sees only that it has to wait a little.
    again: bool,
    // The account is being logged out by the user, not by Telegram.
    leaving: bool,
    // The session was ended by Telegram: the user has done it on another device.
    lost: bool,
    // The user has asked for the entrance here, it is not an empty place left from before.
    wanted: bool,
    // It was entered since this client was made.
    entered: bool,
    // The client has shown any step at all.
    alive: bool,
    // The same account is here already.
    twin: Option<i64>,
    // What to say on the next screen.
    note: Option<&'static str>,
    unread: i64,
    badge: u8,
    messages: i64,
}
impl Core {
    fn new(slot: u32, root: &std::path::Path) -> (Self, Arc<Service>) {
        let dir = folder(root, slot);
        let (tx, actions) = mpsc::channel(1);
        let (publish, view) = watch::channel(View::default());
        let (updates, inbox) = watch::channel(Inbox::default());
        let (commands, tasks) = mpsc::channel(64);
        let (signals, packets) = mpsc::unbounded_channel();
        let service = Service {
            slot,
            dir: dir.clone(),
            root: root.to_owned(),
            inbox,
            commands,
            view,
            tx,
            signals: tokio::sync::Mutex::new(packets),
        };
        let core = Self {
            slot,
            dir,
            root: root.to_owned(),
            publish,
            updates,
            tasks,
            actions,
            signals,
            client: 0,
            opened: None,
            session: None,
            model: Model::default(),
            view: View::default(),
            owner: None,
            revision: 0,
            last: Instant::now(),
            serial: 0,
            pending: None,
            restore: false,
            entering: false,
            closed: false,
            again: false,
            leaving: false,
            lost: false,
            wanted: false,
            entered: false,
            alive: false,
            twin: None,
            note: None,
            unread: 0,
            badge: 0,
            messages: 0,
        };
        (core, Arc::new(service))
    }
    fn ready(&self) -> bool {
        self.view.step == Step::Ready
    }
    fn show(&mut self) {
        self.view.revision += 1;
        self.publish.send_replace(self.view.clone());
    }
    fn fail(&mut self, reason: &'static str) {
        tracing::error!(reason, "An account could not be opened");
        self.view.step = Step::Failed;
        self.view.busy = false;
        self.view.error = Some(reason);
        self.show()
    }
    fn open(&mut self, lib: &Telegram) {
        self.opened = Some(Instant::now());
        self.closed = false;
        self.pending = None;
        self.owner = None;
        self.entering = false;
        self.alive = false;
        self.model = Model::default();
        match Session::load(&self.dir) {
            Ok(mut session) => {
                // The first start: the program knows itself, nobody is asked for anything.
                // The key is kept before TDLib locks anything with it.
                if session.api_id == 0
                    && session.adopt(program())
                    && session.save(&self.dir).is_err()
                {
                    return self.fail("storage");
                }
                self.restore = session.api_id > 0;
                self.session = Some(session);
                self.client = lib.client();
            }
            Err(()) => self.fail("storage"),
        }
    }
    // Everything that is shown belongs to the account that has just been left.
    fn forget(&mut self) {
        self.owner = None;
        self.unread = 0;
        self.badge = 0;
        self.messages = 0;
        self.model = Model::default();
        self.revision += 1;
        let empty = self.model.snapshot(self.revision);
        self.updates.send_replace(empty);
    }
    fn event(&mut self, event: &Value, lib: Telegram, others: &[i64]) {
        let client = self.client;
        let send = |q: Value| lib.send(client, q);
        if event["@type"] == "updateOption" && event["name"] == "my_id" {
            self.owner = event["value"]["value"]
                .as_str()
                .and_then(|id| id.parse::<i64>().ok())
                .or_else(|| event["value"]["value"].as_i64())
                .filter(|id| *id > 0);
        }
        if self.ready()
            && self.model.archive.is_none()
            && !self.leaving
            && event["@extra"] == "archive-owner"
            && event["@type"] == "user"
        {
            if let Some(id) = event["id"].as_i64().filter(|id| *id > 0) {
                self.owner = Some(id);
                if !self.settle(id, lib, others) {
                    return;
                }
            }
        }
        if event["@type"] == "updateNewCallSignalingData" {
            let _ = self.signals.send((
                event["call_id"].as_i64().unwrap_or_default(),
                event["data"].as_str().unwrap_or_default().to_owned(),
            ));
        }
        self.model.event(event, send);
        crate::messages::rooms::door(lib, self.slot, client, self.model.room());
        if let Some(id) = event["@extra"].as_u64() {
            if self.pending == Some(id) && event["@type"] == "error" {
                self.pending = None;
                self.view.busy = false;
                self.view.error = Some(auth::error(event));
                self.view.pause = auth::pause(event);
                if self.entering {
                    self.entering = false;
                    self.again = false;
                    // Another ID would not help, and the user does not have one.
                    if program().is_some() {
                        return self.fail("storage");
                    }
                    self.view.step = Step::Setup;
                }
                // A logout that has not reached Telegram is asked for again by the user.
                if self.ready() {
                    self.leaving = false;
                }
                self.show();
            }
        }
        if event["@extra"] == "country" && self.view.step == Step::Phone {
            if let Some(code) = event["text"].as_str() {
                self.view.details.country = code.to_owned();
                self.show();
            }
        }
        match event["@type"].as_str() {
            Some("updateAuthorizationState") => {
                self.turn(&event["authorization_state"], lib, others)
            }
            Some("updateConnectionState") => {
                self.view.network = match event["state"]["@type"].as_str() {
                    Some("connectionStateReady") => "online",
                    Some("connectionStateWaitingForNetwork") => "offline",
                    _ => "connecting",
                };
                self.show();
                // The first try may have failed without the network.
                if self.view.network == "online" && self.ready() && !self.model.counted() {
                    self.count(lib)
                }
            }
            _ => {}
        }
    }
    // The next step of the entrance or of the way out.
    fn turn(&mut self, state: &Value, lib: Telegram, others: &[i64]) {
        let next = auth::state(state["@type"].as_str().unwrap_or_default());
        self.lost |=
            state["@type"] == "authorizationStateLoggingOut" && self.ready() && !self.leaving;
        self.pending = None;
        if next != Step::Setup {
            self.entering = false;
        }
        if next == Step::Closed {
            self.client = 0;
            self.closed = true;
            if self.ready() {
                self.forget()
            }
            if !self.again {
                self.view.step = Step::Closing;
                self.view.busy = false;
                self.show();
            }
            return;
        }
        if next == Step::Setup && self.restore {
            self.restore = false;
            // The saved session opens by itself, the form would only flash.
            if !self.again {
                self.view.step = Step::Starting;
            }
            if let Some(session) = &self.session {
                let request = auth::parameters(session, &self.dir);
                self.entering = true;
                self.ask(request, lib);
            }
            return;
        }
        if !self.alive && next != Step::Setup {
            lib.send(self.client, auth::language());
        }
        self.alive |= next != Step::Setup;
        if next == Step::Closing && self.again {
            return;
        }
        // It was to be left before it was known that nobody is there.
        if self.leaving && next.entering() && next != Step::Setup {
            lib.send(self.client, json!({"@type":"destroy"}));
            return;
        }
        // Nobody is entered yet, but the numbers are those that somebody had to type in an
        // earlier version. They may be wrong, so the entrance starts again with the right ones.
        if next == Step::Phone {
            let dir = &self.dir;
            let old = |s: &mut Session| s.adopt(program()) && s.save(dir).is_ok();
            if self.session.as_mut().is_some_and(old) {
                self.again = true;
                self.view.busy = true;
                self.show();
                lib.send(self.client, json!({"@type":"destroy"}));
                return;
            }
        }
        if next == Step::Ready && !self.ready() {
            self.view.step = next;
            // The program was closed before the logout was over.
            if self.leaving {
                self.ask(json!({"@type":"logOut"}), lib);
                return;
            }
            if !self.enter(lib, others) {
                return;
            }
        } else if self.ready() && next != Step::Ready {
            self.forget()
        }
        self.again = false;
        self.view.step = next;
        self.view.details = auth::details(state);
        self.view.error = self.note.take();
        self.view.pause = 0;
        self.view.busy = false;
        self.show();
        if next == Step::Phone {
            let ask = json!({"@type":"getCountryCode","@extra":"country"});
            lib.send(self.client, ask);
        }
    }
    fn enter(&mut self, lib: Telegram, others: &[i64]) -> bool {
        self.entered = true;
        lib.send(self.client, crate::alerts::subscribe());
        if let Some(id) = self.owner {
            if !self.settle(id, lib, others) {
                return false;
            }
        } else {
            lib.send(
                self.client,
                json!({"@type":"getMe","@extra":"archive-owner"}),
            );
        }
        if let Some(q) = self.model.dialogs.vault() {
            lib.send(self.client, q);
        }
        if let Some(q) = self.model.dialogs.page() {
            lib.send(self.client, q)
        }
        self.model.dirty = true;
        true
    }
    // Now it is known whose account it is. Two sessions of one user would write into one
    // archive, so the second of them ends here.
    fn settle(&mut self, id: i64, lib: Telegram, others: &[i64]) -> bool {
        if others.contains(&id) {
            self.twin = Some(id);
            self.leaving = true;
            self.forget();
            lib.send(self.client, json!({"@type":"logOut"}));
            return false;
        }
        lib.send(self.client, self.model.dialogs.own(id));
        self.count(lib);
        self.model.dirty = true;
        self.model.archive = Some(crate::archive::Archive::start(self.root.clone(), id));
        true
    }
    fn count(&mut self, lib: Telegram) {
        if let Some(q) = self.model.balance() {
            lib.send(self.client, q)
        }
    }
    fn ask(&mut self, mut request: Value, lib: Telegram) {
        self.serial += 1;
        self.pending = Some(self.serial);
        request["@extra"] = Value::from(self.serial);
        self.view.busy = true;
        self.view.error = None;
        self.view.pause = 0;
        self.show();
        lib.send(self.client, request);
    }
    fn act(&mut self, action: Action, lib: Telegram, others: &[i64]) {
        if matches!(action, Action::Restart) {
            // Only what is not entered may be thrown away.
            if self.client != 0 && self.view.step.entering() && self.view.step != Step::Setup {
                self.again = true;
                self.view.step = Step::Phone;
                self.view.details = Default::default();
                self.view.error = None;
                self.view.busy = true;
                self.show();
                lib.send(self.client, json!({"@type":"destroy"}));
            }
            return;
        }
        if self.view.busy {
            return;
        }
        let out = matches!(action, Action::Logout);
        let Some(session) = &mut self.session else {
            return;
        };
        match auth::request(self.view.step, action, session, &self.dir, others) {
            Ok(request) => {
                self.leaving |= out;
                self.entering = request["@type"] == "setTdlibParameters";
                self.ask(request, lib)
            }
            Err(reason) => {
                self.view.error = Some(reason);
                self.show();
            }
        }
    }
    fn tick(&mut self, active: bool, lib: Telegram, others: &[i64]) {
        let client = self.client;
        for _ in 0..16 {
            let Ok(task) = self.tasks.try_recv() else {
                break;
            };
            if self.ready() {
                self.model.command(task, |q| lib.send(client, q));
                crate::messages::rooms::door(lib, self.slot, client, self.model.room());
            } else {
                let _ = task.1.send(Err("closed"));
            }
        }
        self.model.check_discussion();
        self.model.restore();
        // Nobody looks at the other accounts, only their number of unread messages is counted.
        let pause = if active { PAUSE } else { PAUSE * 14 };
        // Another chat is there at once.
        let now = active && self.model.urgent;
        if self.ready() && self.model.dirty && (now || self.last.elapsed() >= pause) {
            self.model.urgent = false;
            if active {
                self.revision += 1;
                self.updates
                    .send_replace(self.model.snapshot(self.revision));
            }
            self.model.published();
            self.unread = self.model.dialogs.waiting();
            self.badge = self.model.dialogs.badge();
            self.messages = self.model.dialogs.badge_messages();
            self.last = Instant::now();
            self.model.dirty = false;
        }
        if let Ok(action) = self.actions.try_recv() {
            self.act(action, lib, others)
        }
    }
    // The page goes to another account. What it was showing is let go.
    fn rest(&mut self, lib: Telegram) {
        let client = self.client;
        self.model.rest(|q| lib.send(client, q));
        let mut empty = Inbox::default();
        // With the same number the page that is leaving does not see the empty one.
        empty.revision = self.revision;
        self.updates.send_replace(empty);
    }
    // The snapshot is there before the page asks for it.
    fn wake(&mut self, lib: Telegram) {
        if !self.ready() {
            return;
        }
        let client = self.client;
        self.model.wake(|q| lib.send(client, q));
        self.revision += 1;
        self.updates
            .send_replace(self.model.snapshot(self.revision));
        self.model.published();
        self.last = Instant::now();
        self.model.dirty = false;
    }
    fn row(&self) -> Row {
        let me = self
            .owner
            .filter(|_| self.ready())
            .and_then(|id| Some((id, self.model.dialogs.users.get(&id)?)));
        Row {
            slot: self.slot,
            id: me.map_or(0, |(id, _)| id),
            name: me.map(|(_, u)| u.name.clone()).unwrap_or_default(),
            photo: me.map_or(0, |(_, u)| u.photo),
            step: self.view.step,
            unread: if self.ready() { self.unread } else { 0 },
            badge: if self.ready() { self.badge } else { 0 },
            messages: if self.ready() { self.messages } else { 0 },
        }
    }
}

pub struct Desk {
    root: PathBuf,
    services: Arc<RwLock<Vec<Arc<Service>>>>,
    tell: watch::Sender<Roster>,
    listener: Option<Listener>,
    cores: Vec<Core>,
    book: Book,
    // Where the user was before.
    back: Option<u32>,
}
impl Desk {
    pub fn new(
        root: PathBuf,
        services: Arc<RwLock<Vec<Arc<Service>>>>,
        tell: watch::Sender<Roster>,
        listener: Option<Listener>,
    ) -> Self {
        let mut book = Book::load(&root);
        let before = book.leaving.clone();
        // A logout that was over before its folder could go.
        book.leaving.retain(|slot| {
            folder(&root, *slot).join(auth::JOURNAL).is_file() || !wipe(&root, *slot)
        });
        if book.leaving != before {
            let _ = book.save(&root);
        }
        let mut desk = Self {
            root,
            services,
            tell,
            listener,
            cores: vec![],
            book,
            back: None,
        };
        let slots = desk.book.slots.clone();
        for slot in slots.into_iter().chain(desk.book.leaving.clone()) {
            desk.place(slot);
        }
        for core in &mut desk.cores {
            core.leaving = desk.book.leaving.contains(&core.slot);
        }
        desk.report();
        desk
    }
    fn place(&mut self, slot: u32) {
        let (core, service) = Core::new(slot, &self.root);
        self.cores.push(core);
        self.services.write().unwrap().push(service);
    }
    fn save(&self) {
        if self.book.save(&self.root).is_err() {
            tracing::error!("The list of accounts was not saved")
        }
    }
    fn core(&mut self, slot: u32) -> Option<&mut Core> {
        self.cores.iter_mut().find(|c| c.slot == slot)
    }
    // The users of the other accounts.
    fn others(&self, slot: u32) -> Vec<i64> {
        self.cores
            .iter()
            .filter(|c| c.slot != slot && c.ready() && !c.leaving)
            .filter_map(|c| c.owner)
            .collect()
    }
    fn report(&self) {
        let old = self.tell.borrow().clone();
        let new = Roster {
            revision: old.revision,
            active: self.book.active,
            list: self
                .book
                .slots
                .iter()
                .filter_map(|slot| self.cores.iter().find(|c| c.slot == *slot))
                .map(Core::row)
                .collect(),
        };
        if new != old || old.revision == 0 {
            self.tell.send_replace(Roster {
                revision: old.revision + 1,
                ..new
            });
        }
    }
    fn activate(&mut self, slot: u32, lib: Telegram) {
        let old = self.book.active;
        if old == slot {
            return;
        }
        if let Some(core) = self.core(old) {
            core.rest(lib)
        }
        if let Some(core) = self.core(slot) {
            if core.opened.is_none() {
                core.open(&lib)
            }
            core.wake(lib)
        }
        self.back = Some(old);
        self.book.active = slot;
        if let Some(listener) = &mut self.listener {
            listener.opened(slot)
        }
        self.save();
    }
    // The account that is shown when the active one goes away.
    fn next(&self, without: u32) -> Option<u32> {
        let rest = || self.book.slots.iter().copied().filter(|n| *n != without);
        let ready = |n: &u32| self.cores.iter().any(|c| c.slot == *n && c.ready());
        self.back
            .filter(|n| rest().any(|m| m == *n) && ready(n))
            .or_else(|| rest().find(ready))
            .or_else(|| rest().next())
    }
    // Out of the list and out of sight. The client is still at work.
    fn leave(&mut self, slot: u32, lib: Telegram) -> bool {
        let Some(next) = self.next(slot) else {
            return false;
        };
        if self.book.active == slot {
            self.activate(next, lib);
            self.back = None;
        }
        self.book.leave(slot);
        self.save();
        true
    }
    fn order(&mut self, order: Order, lib: Telegram) {
        let answer = |tx: Answer, result| {
            let _ = tx.send(result);
        };
        let calling = |desk: &Self| {
            let active = desk.cores.iter().find(|c| c.slot == desk.book.active);
            active.is_some_and(|c| c.model.calling())
        };
        match order {
            Order::Switch(slot, tx) => {
                let result = if !self.book.slots.contains(&slot) {
                    Err("gone")
                } else if slot != self.book.active && calling(self) {
                    Err("call")
                } else {
                    self.activate(slot, lib);
                    Ok(slot)
                };
                self.report();
                answer(tx, result)
            }
            Order::Add(tx) => {
                let result = if calling(self) {
                    Err("call")
                } else {
                    self.add(lib)
                };
                self.report();
                answer(tx, result)
            }
            Order::Drop(slot, tx) => {
                let result = match self.step(slot) {
                    Some(step) if step.entering() || step == Step::Failed => self.drop(slot, lib),
                    _ => Err("busy"),
                };
                self.report();
                answer(tx, result)
            }
            Order::Leave(slot, tx) => {
                let result = match self.step(slot) {
                    None => Err("gone"),
                    Some(_) if slot == self.book.active && calling(self) => Err("call"),
                    Some(step) if step.entering() || step == Step::Failed => self.drop(slot, lib),
                    Some(step) => {
                        let core = self.core(slot).unwrap();
                        if step == Step::Ready {
                            core.act(Action::Logout, lib, &[]);
                        } else {
                            // It is still on its way in: see Core::turn.
                            core.leaving = true;
                            if core.opened.is_none() {
                                core.open(&lib)
                            }
                        }
                        self.settle(lib);
                        Ok(self.book.active)
                    }
                };
                self.report();
                answer(tx, result)
            }
            Order::Arrange(order, tx) => {
                let result = if self.book.arrange(order) {
                    self.save();
                    Ok(self.book.active)
                } else {
                    Err("gone")
                };
                self.report();
                answer(tx, result)
            }
        }
    }
    // Only of an account in the list.
    fn step(&self, slot: u32) -> Option<Step> {
        let core = self.cores.iter().find(|c| c.slot == slot);
        core.filter(|_| self.book.slots.contains(&slot))
            .map(|c| c.view.step)
    }
    // Nobody is entered there: nothing to tell Telegram about.
    fn drop(&mut self, slot: u32, lib: Telegram) -> Result<u32, &'static str> {
        if !self.leave(slot, lib) {
            return Err("last");
        }
        let core = self.core(slot).unwrap();
        core.leaving = true;
        if core.client != 0 {
            lib.send(core.client, json!({"@type":"destroy"}))
        } else {
            core.closed = true
        }
        Ok(self.book.active)
    }
    fn add(&mut self, lib: Telegram) -> Result<u32, &'static str> {
        // An entrance that was begun and left is continued.
        let open = |c: &&Core| self.book.slots.contains(&c.slot) && c.view.step == Step::Phone;
        if let Some(slot) = self.cores.iter().find(open).map(|c| c.slot) {
            self.core(slot).unwrap().wanted = true;
            self.activate(slot, lib);
            return Ok(slot);
        }
        if self.book.slots.len() >= MOST {
            return Err("many");
        }
        // The program is known to Telegram already, only the key of the database is its own.
        let mut session = Session::new().map_err(|_| "storage")?;
        if !session.adopt(program()) {
            let mut known = self.cores.iter().filter_map(|c| c.session.as_ref());
            let known = known.find(|s| s.api_id > 0).ok_or("closed")?;
            session.adopt(Some((known.api_id, &known.api_hash)));
        }
        let slot = self.book.add();
        let dir = folder(&self.root, slot);
        if session.save(&dir).is_err() {
            self.book.slots.retain(|n| *n != slot);
            return Err("storage");
        }
        furnish(&folder(&self.root, self.book.active), &dir);
        self.place(slot);
        self.core(slot).unwrap().wanted = true;
        self.activate(slot, lib);
        Ok(slot)
    }
    // What has become of the accounts since the last time.
    fn settle(&mut self, lib: Telegram) {
        if let Some(listener) = &mut self.listener {
            // One that only connects again is still entered.
            let here = self.cores.iter();
            let here = here.filter(|c| !c.leaving && !c.view.step.entering());
            listener.only(&here.map(|c| c.slot).collect::<Vec<_>>())
        }
        for slot in self.book.slots.clone() {
            let several = self.book.slots.len() > 1;
            let Some(core) = self.core(slot) else {
                continue;
            };
            if let Some(id) = core.twin.take() {
                let first = self
                    .cores
                    .iter()
                    .find(|c| c.slot != slot && c.ready() && !c.leaving && c.owner == Some(id));
                self.back = first.map(|c| c.slot).or(self.back);
                self.leave(slot, lib);
            } else if several && (core.leaving && !core.closed || core.lost) {
                // The copies of deleted messages lie apart by the user and stay, see archive.rs.
                self.leave(slot, lib);
            } else if core.view.step == Step::Phone && !core.wanted && !core.again {
                // Nobody has begun to enter here, and somebody is entered already.
                if self
                    .cores
                    .iter()
                    .any(|c| c.slot != slot && c.ready() && !c.leaving)
                {
                    let _ = self.drop(slot, lib);
                }
            }
        }
        let closed: Vec<u32> = self
            .cores
            .iter()
            .filter(|c| c.closed)
            .map(|c| c.slot)
            .collect();
        for slot in closed {
            if self.book.leaving.contains(&slot) {
                self.services.write().unwrap().retain(|s| s.slot != slot);
                // Its files are let go together with it.
                self.cores.retain(|c| c.slot != slot);
                if wipe(&self.root, slot) {
                    self.book.leaving.retain(|n| *n != slot);
                }
                self.save();
                continue;
            }
            let core = self.core(slot).unwrap();
            if !core.again && !core.leaving {
                // It closes by itself before anything else: another try would end the same.
                if !core.alive {
                    core.closed = false;
                    core.fail("rejected");
                    continue;
                }
                if core.entered {
                    core.note = Some("ended");
                }
            }
            core.leaving = false;
            core.lost = false;
            core.entered = false;
            // The pictures and files of the user who was here.
            if slot > 0 {
                let _ = std::fs::remove_dir_all(core.dir.join("files"));
            }
            core.open(&lib)
        }
    }
    pub fn run(&mut self, mut orders: mpsc::Receiver<Order>, stop: Arc<AtomicBool>) {
        let lib = match Telegram::open() {
            Ok(lib) => lib,
            Err(reason) => {
                self.cores.iter_mut().for_each(|c| c.fail(reason));
                return self.report();
            }
        };
        let start = Instant::now();
        let active = self.book.active;
        if let Some(core) = self.core(active) {
            core.open(&lib)
        }
        let mut waiting = true;
        let mut deadline = None;
        loop {
            if stop.load(Ordering::Acquire) && deadline.is_none() {
                for core in self.cores.iter().filter(|c| c.client != 0) {
                    lib.send(core.client, json!({"@type":"close"}))
                }
                deadline = Some(Instant::now() + Duration::from_secs(8));
            }
            if let Some(end) = deadline {
                if Instant::now() >= end || self.cores.iter().all(|c| c.client == 0) {
                    return;
                }
            }
            if let Some(event) = lib.within(self.patience()) {
                if crate::messages::rooms::heard(&event) {
                    continue;
                }
                let who = event["@client_id"].as_i64().unwrap_or_default();
                let at = self.cores.iter().position(|c| i64::from(c.client) == who);
                match at {
                    // Only a call to look at what the page has asked for.
                    _ if crate::telegram::nudged(&event) => {}
                    Some(at) if deadline.is_some() => {
                        if event["authorization_state"]["@type"] == "authorizationStateClosed" {
                            self.cores[at].client = 0
                        }
                    }
                    Some(at) => self.event(at, &event, lib),
                    // The last words of a client that is gone.
                    None => {}
                }
            }
            if deadline.is_some() {
                continue;
            }
            // The account that is seen comes first, the others do not slow the start down.
            if waiting {
                let active = self.book.active;
                let seen = self
                    .core(active)
                    .is_none_or(|c| c.view.step != Step::Starting);
                let time = start.elapsed();
                if seen && time > Duration::from_millis(1500) || time > Duration::from_secs(6) {
                    waiting = false;
                    for core in self.cores.iter_mut().filter(|c| c.opened.is_none()) {
                        core.open(&lib)
                    }
                }
            }
            while let Ok(order) = orders.try_recv() {
                self.order(order, lib)
            }
            for at in 0..self.cores.len() {
                let slot = self.cores[at].slot;
                let others = self.others(slot);
                let active = slot == self.book.active;
                self.cores[at].tick(active, lib, &others);
            }
            self.settle(lib);
            self.report()
        }
    }
    // What the page has to be told does not wait longer than it must.
    fn patience(&self) -> Duration {
        let active = self.cores.iter().find(|c| c.slot == self.book.active);
        let rest = active
            .filter(|c| c.ready() && c.model.dirty)
            .map(|c| PAUSE.saturating_sub(c.last.elapsed()));
        rest.unwrap_or(IDLE).clamp(Duration::from_millis(1), IDLE)
    }
    fn event(&mut self, at: usize, event: &Value, lib: Telegram) {
        let slot = self.cores[at].slot;
        let others = self.others(slot);
        let core = &mut self.cores[at];
        core.event(event, lib, &others);
        if !core.ready() || core.leaving {
            return;
        }
        let Some(listener) = &mut self.listener else {
            return;
        };
        let active = slot == self.book.active;
        let kind = event["@type"].as_str().unwrap_or_default();
        if !matches!(kind, "updateNotificationGroup" | "updateCall") {
            return;
        }
        let me = core.owner.and_then(|id| core.model.dialogs.users.get(&id));
        let from = Origin {
            slot,
            dir: &core.dir,
            // With one account there is nothing to tell apart.
            name: me
                .filter(|_| self.book.slots.len() > 1)
                .map(|u| u.name.as_str()),
        };
        if kind == "updateNotificationGroup" {
            let open = if active {
                core.model.visible_chat(event)
            } else {
                0
            };
            listener.event(from, event, &core.model.dialogs, open)
        } else if !active {
            // The window for a call belongs to the account that is shown.
            listener.call(from, event, &core.model.dialogs)
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::accounts::Hub;

    fn wait(what: &str, mut ready: impl FnMut() -> bool) {
        let start = Instant::now();
        while !ready() {
            assert!(start.elapsed() < Duration::from_secs(20), "no {what}");
            std::thread::sleep(Duration::from_millis(20));
        }
    }
    fn step(hub: &Hub, slot: u32) -> Step {
        hub.service(slot)
            .map_or(Step::Closed, |s| s.view.borrow().step)
    }
    fn order(hub: &Hub, make: impl FnOnce(Answer) -> Order) -> Result<u32, &'static str> {
        tokio::runtime::Builder::new_current_thread()
            .build()
            .unwrap()
            .block_on(hub.order(make))
    }
    // The entrance as Telegram itself leads it, on its test servers and with an invented
    // number. Nobody is entered: the fixed codes of such numbers are no longer accepted.
    // TEST_API names the program: "id:hash". The build needs TELEGRAM_TEST_SERVER=1.
    #[test]
    #[ignore = "Needs the network and the test servers of Telegram"]
    fn entrance_on_the_test_servers() {
        let _turn = crate::telegram::TURN
            .lock()
            .unwrap_or_else(|e| e.into_inner());
        assert!(auth::TEST_SERVER, "TELEGRAM_TEST_SERVER=1");
        let program = std::env::var("TEST_API").expect("TEST_API");
        let (id, hash) = program.split_once(':').unwrap();
        let dir = tempfile::tempdir().unwrap();
        let mut session = Session::new().unwrap();
        session.api_id = id.parse().unwrap();
        session.api_hash = hash.into();
        session.save(dir.path()).unwrap();
        let hub = Hub::start(dir.path().to_owned(), None);
        let service = hub.service(0).unwrap();
        let act = |action| service.tx.try_send(action).ok().unwrap();
        let view = || service.view.borrow().clone();
        wait("first screen", || view().step == Step::Phone);
        wait("the country", || view().details.country.len() == 2);
        act(Action::Phone {
            value: "+99966".into(),
        });
        wait("a refused number", || view().error == Some("phone"));
        act(Action::Phone {
            value: "+9996624231".into(),
        });
        wait("the code", || view().step == Step::Code && !view().busy);
        let v = view();
        assert_eq!((v.details.way, v.details.length), ("sms", 5));
        act(Action::Code {
            value: "00000".into(),
        });
        wait("a refused code", || view().error == Some("code"));
        assert_eq!(view().step, Step::Code);
        act(Action::Restart);
        wait("the number again", || {
            view().step == Step::Phone && !view().busy
        });
        act(Action::Qr);
        wait("the link", || view().step == Step::Qr);
        assert!(view().details.link.starts_with("tg://login?token="));
        hub.close();
    }
    // Three accounts, none of them real: what Telegram says about them is said by the test.
    #[test]
    fn a_session_ended_elsewhere_leaves_the_list() {
        let _turn = crate::telegram::TURN
            .lock()
            .unwrap_or_else(|e| e.into_inner());
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().to_owned();
        let mut book = Book::default();
        book.add();
        book.add();
        book.save(&root).unwrap();
        for slot in 0..3 {
            let mut session = Session::new().unwrap();
            session.api_id = 1;
            session.api_hash = "0".repeat(32);
            session.save(&folder(&root, slot)).unwrap();
        }
        let (tell, roster) = watch::channel(Roster::default());
        let mut desk = Desk::new(root.clone(), Default::default(), tell, None);
        let lib = Telegram::open().unwrap();
        let list = |desk: &Desk| {
            desk.report();
            let r = roster.borrow();
            (r.active, r.list.iter().map(|a| a.slot).collect::<Vec<_>>())
        };
        let say = |desk: &mut Desk, at: usize, state: &str| {
            let state =
                json!({"@type":"updateAuthorizationState","authorization_state":{"@type":state}});
            desk.event(at, &state, lib);
            desk.settle(lib)
        };
        for core in &mut desk.cores {
            core.opened = Some(Instant::now());
        }
        // An empty place goes only when somebody is entered.
        say(&mut desk, 2, "authorizationStateWaitPhoneNumber");
        assert_eq!(list(&desk), (0, vec![0, 1, 2]));
        for at in [0, 1] {
            desk.cores[at].view.step = Step::Ready;
            desk.cores[at].entered = true;
            desk.cores[at].alive = true;
        }
        desk.settle(lib);
        assert_eq!(list(&desk), (0, vec![0, 1]));
        // The one that is shown was ended on another device: the next one is shown.
        say(&mut desk, 0, "authorizationStateLoggingOut");
        assert_eq!(list(&desk), (1, vec![1]));
        say(&mut desk, 0, "authorizationStateClosed");
        assert!(desk.book.leaving.is_empty() || desk.book.leaving == [2]);
        assert!(root.join("session.dpapi").is_file());
        // The last one stays with the entrance, and it is said why.
        let at = desk.cores.iter().position(|c| c.slot == 1).unwrap();
        say(&mut desk, at, "authorizationStateLoggingOut");
        assert_eq!(list(&desk), (1, vec![1]));
        say(&mut desk, at, "authorizationStateClosed");
        assert_eq!(list(&desk), (1, vec![1]));
        assert_eq!(desk.core(1).unwrap().note, Some("ended"));
        // An entrance that the user has asked for waits for him.
        desk.core(1).unwrap().view.step = Step::Ready;
        let slot = desk.add(lib).unwrap();
        desk.core(slot).unwrap().view.step = Step::Phone;
        desk.settle(lib);
        assert_eq!(list(&desk), (slot, vec![1, slot]));
        for core in desk.cores.iter().filter(|c| c.client != 0) {
            lib.send(core.client, json!({"@type":"close"}))
        }
        let end = Instant::now() + Duration::from_secs(3);
        while Instant::now() < end && lib.next().is_some() {}
    }
    // The real library without a network account: sessions are opened, left and kept apart.
    // The numbers of the program are made up, so nothing gets further than the first screen.
    #[test]
    fn accounts_are_added_switched_and_dropped() {
        let _turn = crate::telegram::TURN
            .lock()
            .unwrap_or_else(|e| e.into_inner());
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().to_owned();
        let mut first = Session::new().unwrap();
        first.api_id = 1;
        first.api_hash = "0".repeat(32);
        first.save(&root).unwrap();
        std::fs::write(root.join("sound.wav"), b"x").unwrap();

        let hub = Hub::start(root.clone(), None);
        wait("first screen", || step(&hub, 0) == Step::Phone);
        // The first account was not entered, so the entrance itself is used.
        assert_eq!(order(&hub, Order::Add), Ok(0));
        assert_eq!(order(&hub, |tx| Order::Drop(0, tx)), Err("last"));
        assert_eq!(order(&hub, |tx| Order::Switch(5, tx)), Err("gone"));

        // From another way of entering back to the number, with a new client.
        let service = hub.service(0).unwrap();
        let before = service.view.borrow().revision;
        service.tx.try_send(Action::Restart).ok().unwrap();
        wait("the number again", || {
            let v = service.view.borrow();
            v.revision > before && v.step == Step::Phone && !v.busy
        });
        hub.close();
        assert!(!root.join("accounts.json").exists());

        // Two accounts: the second has its own folder, key and look.
        let mut book = Book::default();
        assert_eq!(book.add(), 1);
        assert!(book.arrange(vec![1, 0]));
        book.save(&root).unwrap();
        let mut second = Session::new().unwrap();
        second.api_id = 1;
        second.api_hash = "0".repeat(32);
        second.save(&folder(&root, 1)).unwrap();
        let hub = Hub::start(root.clone(), None);
        assert_eq!(hub.roster.borrow().active, 1);
        wait("both", || {
            step(&hub, 0) == Step::Phone && step(&hub, 1) == Step::Phone
        });
        assert!(root.join("accounts/1/td/td.binlog").is_file());
        assert_eq!(order(&hub, |tx| Order::Switch(0, tx)), Ok(0));
        assert_eq!(hub.roster.borrow().active, 0);
        // Their order is kept, and which of them is shown does not depend on it.
        let list = || -> Vec<u32> { hub.roster.borrow().list.iter().map(|r| r.slot).collect() };
        assert_eq!(list(), [1, 0]);
        assert_eq!(order(&hub, |tx| Order::Arrange(vec![0], tx)), Err("gone"));
        assert_eq!(order(&hub, |tx| Order::Arrange(vec![0, 1], tx)), Ok(0));
        assert_eq!((list(), Book::load(&root).slots), (vec![0, 1], vec![0, 1]));
        assert_eq!(order(&hub, |tx| Order::Leave(7, tx)), Err("gone"));
        // The entrance is cancelled: back to the other one, and nothing is left of it.
        assert_eq!(order(&hub, |tx| Order::Leave(1, tx)), Ok(0));
        wait("the end of the second", || {
            hub.service(1).is_none() && !root.join("accounts/1").exists()
        });
        let roster = hub.roster.borrow().clone();
        assert_eq!((roster.active, roster.list.len()), (0, 1));
        hub.close();
        let book = Book::load(&root);
        assert_eq!((book.slots, book.leaving, book.next), (vec![0], vec![], 2));
        assert!(root.join("session.dpapi").is_file() && root.join("sound.wav").is_file());
    }
}

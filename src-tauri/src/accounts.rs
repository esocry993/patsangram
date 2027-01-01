// Several accounts side by side. Each has its own folder, its own client of TDLib and its own
// channels to the page; one thread serves them all, see dispatcher.rs. The page shows one
// account at a time and names it in every request, so that a late one never reaches another.
use crate::{
    auth::{Action, Step, View},
    messages::{Inbox, Task},
};
use serde::{Deserialize, Serialize};
use std::{
    path::{Path, PathBuf},
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc, Mutex, RwLock,
    },
    thread,
};
use tauri::Manager;
use tokio::sync::{mpsc, oneshot, watch};

pub const MOST: usize = 10;

// Which accounts there are. The first one lives in the root of the profile, as it did when
// it was the only one, the others in "accounts/<number>". A number is never used again.
#[derive(Serialize, Deserialize, Clone, PartialEq, Debug)]
pub struct Book {
    pub active: u32,
    pub slots: Vec<u32>,
    pub next: u32,
    // They are being logged out, their folders go away after that.
    #[serde(default)]
    pub leaving: Vec<u32>,
}
impl Default for Book {
    fn default() -> Self {
        Self {
            active: 0,
            slots: vec![0],
            next: 1,
            leaving: vec![],
        }
    }
}
const BOOK: &str = "accounts.json";
pub fn folder(root: &Path, slot: u32) -> PathBuf {
    match slot {
        0 => root.to_owned(),
        n => root.join("accounts").join(n.to_string()),
    }
}
fn used(dir: &Path) -> bool {
    dir.join(crate::auth::JOURNAL).is_file()
}
impl Book {
    pub fn load(root: &Path) -> Self {
        let own = root.join("accounts");
        let found: Vec<u32> = std::fs::read_dir(&own)
            .map(|list| {
                list.flatten()
                    .filter_map(|e| e.file_name().to_str()?.parse().ok())
                    .filter(|n| *n > 0)
                    .collect()
            })
            .unwrap_or_default();
        let saved = std::fs::read(root.join(BOOK))
            .ok()
            .and_then(|b| serde_json::from_slice::<Self>(&b).ok());
        let mut book = saved.unwrap_or_else(|| {
            // Without the list nothing is lost: the folders tell the same.
            let mut slots: Vec<u32> = found
                .iter()
                .copied()
                .filter(|n| used(&folder(root, *n)))
                .collect();
            slots.sort_unstable();
            if slots.is_empty() || used(root) {
                slots.insert(0, 0);
            }
            Self {
                active: slots[0],
                slots,
                ..Self::default()
            }
        });
        let mut seen = std::collections::HashSet::new();
        book.slots.retain(|n| seen.insert(*n));
        book.leaving.retain(|n| seen.insert(*n));
        // Even a number that is only a forgotten folder is not given to anybody else.
        let last = seen.iter().chain(&found).copied().max().unwrap_or_default();
        book.next = book.next.max(last.saturating_add(1));
        if book.slots.is_empty() {
            book.add();
        }
        // Whichever was seen last, the program starts with the one that stands first.
        book.active = book.slots[0];
        book
    }
    pub fn save(&self, root: &Path) -> std::io::Result<()> {
        // One account needs no list, and an older version of the program knows nothing about it.
        if *self == Self::default() && !root.join(BOOK).exists() {
            return Ok(());
        }
        std::fs::create_dir_all(root)?;
        let tmp = root.join("accounts.json.tmp");
        std::fs::write(&tmp, serde_json::to_vec(self)?)?;
        std::fs::rename(tmp, root.join(BOOK))
    }
    pub fn add(&mut self) -> u32 {
        let slot = self.next;
        self.next += 1;
        self.slots.push(slot);
        slot
    }
    // Only the same accounts in another order: the list may have changed under the pointer.
    pub fn arrange(&mut self, order: Vec<u32>) -> bool {
        let sorted = |list: &[u32]| {
            let mut list = list.to_vec();
            list.sort_unstable();
            list
        };
        let same = sorted(&order) == sorted(&self.slots);
        if same {
            self.slots = order;
        }
        same
    }
    // The account is out of the list at once, what is left of it goes later.
    pub fn leave(&mut self, slot: u32) {
        self.slots.retain(|n| *n != slot);
        if !self.leaving.contains(&slot) {
            self.leaving.push(slot);
        }
    }
}
// Only the folder of an additional account. The root holds the archive of all of them.
pub fn wipe(root: &Path, slot: u32) -> bool {
    if slot == 0 {
        return true;
    }
    match std::fs::remove_dir_all(folder(root, slot)) {
        Err(e) => e.kind() == std::io::ErrorKind::NotFound,
        Ok(()) => true,
    }
}
// How the program looks is taken along to a new account, nothing else.
pub fn furnish(from: &Path, to: &Path) {
    for name in ["wallpaper", "sound.wav", "notifications.off"] {
        let file = from.join(name);
        if file.is_file() {
            let _ = std::fs::copy(file, to.join(name));
        }
    }
}

// What the list of the accounts shows.
#[derive(Serialize, Clone, PartialEq, Debug)]
pub struct Row {
    pub slot: u32,
    // The user, 0 until it is known.
    pub id: i64,
    pub name: String,
    pub photo: i64,
    pub step: Step,
    pub unread: i64,
    // For the icons of the program, see icon.rs.
    #[serde(skip)]
    pub badge: u8,
    #[serde(skip)]
    pub messages: i64,
}
#[derive(Serialize, Clone, PartialEq, Debug, Default)]
pub struct Roster {
    pub revision: u64,
    pub active: u32,
    pub list: Vec<Row>,
}

// Who the program shows now. The same slot may be entered by somebody else.
#[derive(Default)]
pub struct Guest {
    slot: u32,
    person: i64,
}
impl Guest {
    // Whether the one who was shown is gone since the last time.
    pub fn left(&mut self, roster: &Roster) -> bool {
        let row = roster.list.iter().find(|r| r.slot == roster.active);
        let id = row.map_or(0, |r| r.id);
        let out = row.is_some_and(|r| r.step.entering()) && self.person != 0;
        // The number is 0 while the program connects again: that is no exit.
        let other = id != 0 && self.person != 0 && id != self.person;
        let gone = roster.active != self.slot || out || other;
        if gone {
            self.person = 0
        }
        if id != 0 {
            self.person = id
        }
        self.slot = roster.active;
        gone
    }
}

// The page's side of one account.
pub struct Service {
    pub slot: u32,
    pub dir: PathBuf,
    // Copies of the deleted messages of all accounts lie here, apart by the user.
    pub root: PathBuf,
    pub inbox: watch::Receiver<Inbox>,
    pub commands: mpsc::Sender<Task>,
    pub view: watch::Receiver<View>,
    pub tx: mpsc::Sender<Action>,
    // Packets of the current call, each of them matters and their order too.
    pub signals: tokio::sync::Mutex<mpsc::UnboundedReceiver<(i64, String)>>,
}
pub type Answer = oneshot::Sender<Result<u32, &'static str>>;
pub enum Order {
    Switch(u32, Answer),
    Add(Answer),
    // An account that is not entered.
    Drop(u32, Answer),
    // Logs out of any of them, whichever is shown.
    Leave(u32, Answer),
    Arrange(Vec<u32>, Answer),
}

pub struct Hub {
    pub services: Arc<RwLock<Vec<Arc<Service>>>>,
    pub roster: watch::Receiver<Roster>,
    orders: mpsc::Sender<Order>,
    stop: Arc<AtomicBool>,
    handle: Mutex<Option<thread::JoinHandle<()>>>,
}
impl Hub {
    pub fn start(root: PathBuf, listener: Option<crate::alerts::Listener>) -> Self {
        let services = Arc::new(RwLock::new(vec![]));
        let (tell, roster) = watch::channel(Roster::default());
        let (orders, queue) = mpsc::channel(8);
        let stop = Arc::new(AtomicBool::new(false));
        let mut desk = crate::dispatcher::Desk::new(root, services.clone(), tell, listener);
        let flag = stop.clone();
        let handle = thread::spawn(move || desk.run(queue, flag));
        Self {
            services,
            roster,
            orders,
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
    pub fn service(&self, slot: u32) -> Option<Arc<Service>> {
        let all = self.services.read().unwrap();
        all.iter().find(|s| s.slot == slot).cloned()
    }
    pub fn all(&self) -> Vec<Arc<Service>> {
        self.services.read().unwrap().clone()
    }
    pub async fn order(&self, make: impl FnOnce(Answer) -> Order) -> Result<u32, &'static str> {
        let (tx, rx) = oneshot::channel();
        self.orders.send(make(tx)).await.map_err(|_| "closed")?;
        crate::telegram::nudge();
        rx.await.map_err(|_| "closed")?
    }
}

// The account that a request of the page is meant for. A command without it is refused: to
// guess would mean to write from another account some day.
pub struct Mine(Arc<Service>);
impl std::ops::Deref for Mine {
    type Target = Service;
    fn deref(&self) -> &Service {
        &self.0
    }
}
pub const HEADER: &str = "account";
impl<'de, R: tauri::Runtime> tauri::ipc::CommandArg<'de, R> for Mine {
    fn from_command(
        command: tauri::ipc::CommandItem<'de, R>,
    ) -> Result<Self, tauri::ipc::InvokeError> {
        let slot = command
            .message
            .headers()
            .get(HEADER)
            .and_then(|h| h.to_str().ok())
            .and_then(|h| h.parse().ok());
        slot.and_then(|slot| {
            command
                .message
                .webview_ref()
                .try_state::<Hub>()?
                .service(slot)
        })
        .map(Self)
        .ok_or_else(|| tauri::ipc::InvokeError::from("account"))
    }
}

#[tauri::command]
pub async fn roster(hub: tauri::State<'_, Hub>, after: Option<u64>) -> Result<Roster, ()> {
    let mut receiver = hub.roster.clone();
    let result = receiver
        .wait_for(|r| r.revision > 0 && Some(r.revision) != after)
        .await
        .map_err(|_| ())?
        .clone();
    Ok(result)
}
// The photo window shows files of the account that is left.
pub fn close_viewer(app: &tauri::AppHandle) {
    if let Some(w) = app.get_webview_window("viewer") {
        let _ = w.destroy();
    }
}
#[tauri::command]
pub async fn account_switch(
    app: tauri::AppHandle,
    hub: tauri::State<'_, Hub>,
    slot: u32,
) -> Result<u32, &'static str> {
    let done = hub.order(|tx| Order::Switch(slot, tx)).await?;
    // A notification of the account that is open already comes here too: a drawing that is not
    // finished and a video in the corner have to live through that.
    if !crate::desktop::shows(done) {
        close_viewer(&app);
    }
    Ok(done)
}
#[tauri::command]
pub async fn account_add(
    app: tauri::AppHandle,
    hub: tauri::State<'_, Hub>,
) -> Result<u32, &'static str> {
    let done = hub.order(Order::Add).await?;
    close_viewer(&app);
    Ok(done)
}
#[tauri::command]
pub async fn account_drop(hub: tauri::State<'_, Hub>, slot: u32) -> Result<u32, &'static str> {
    hub.order(|tx| Order::Drop(slot, tx)).await
}
#[tauri::command]
pub async fn account_leave(
    app: tauri::AppHandle,
    hub: tauri::State<'_, Hub>,
    slot: u32,
) -> Result<u32, &'static str> {
    let shown = hub.roster.borrow().active;
    let done = hub.order(|tx| Order::Leave(slot, tx)).await?;
    if shown == slot {
        close_viewer(&app);
    }
    Ok(done)
}
#[tauri::command]
pub async fn account_arrange(
    hub: tauri::State<'_, Hub>,
    order: Vec<u32>,
) -> Result<u32, &'static str> {
    hub.order(|tx| Order::Arrange(order, tx)).await
}

#[test]
fn the_list_of_accounts_survives() {
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path();
    // The usual profile of one account stays as it was, without a single new file.
    let mut book = Book::load(root);
    assert_eq!(book, Book::default());
    book.save(root).unwrap();
    assert!(!root.join(BOOK).exists());
    assert_eq!(folder(root, 0), root);

    assert_eq!((book.add(), book.add()), (1, 2));
    book.active = 2;
    for n in [1, 2] {
        std::fs::create_dir_all(folder(root, n).join("td")).unwrap();
        std::fs::write(folder(root, n).join("td/td.binlog"), b"x").unwrap();
    }
    book.save(root).unwrap();
    // The one that stands first is shown, not the one that was seen last.
    book.active = 0;
    assert_eq!(Book::load(root), book);
    assert!(!book.arrange(vec![2, 0]) && !book.arrange(vec![2, 2, 0]));
    assert!(!book.arrange(vec![2, 0, 1, 3]) && book.slots == [0, 1, 2]);
    assert!(book.arrange(vec![2, 0, 1]));
    book.save(root).unwrap();
    let there = Book::load(root);
    assert_eq!((there.slots, there.active), (vec![2, 0, 1], 2));
    assert!(book.arrange(vec![0, 1, 2]));

    // One is left: it is not shown, its folder goes, its number is not given again.
    book.leave(1);
    book.save(root).unwrap();
    let mut book = Book::load(root);
    assert_eq!((&book.slots, &book.leaving), (&vec![0, 2], &vec![1]));
    assert!(wipe(root, 1) && !folder(root, 1).exists() && folder(root, 2).exists());
    book.leaving.clear();
    assert_eq!(book.add(), 3);

    // A damaged list is put together from the folders.
    std::fs::write(root.join(BOOK), b"{").unwrap();
    let book = Book::load(root);
    assert_eq!((book.slots, book.active, book.next), (vec![2], 2, 3));
    std::fs::create_dir_all(root.join("td")).unwrap();
    std::fs::write(root.join("td/td.binlog"), b"x").unwrap();
    assert_eq!(Book::load(root).slots, [0, 2]);
    // The root is never wiped.
    assert!(wipe(root, 0) && root.join("td/td.binlog").exists());
    // A list that names nobody still gives one account to enter.
    std::fs::write(root.join(BOOK), br#"{"active":7,"slots":[],"next":1}"#).unwrap();
    let book = Book::load(root);
    assert_eq!((book.slots.len(), book.active), (1, book.slots[0]));
    assert!(book.slots[0] > 2);
}
#[test]
fn a_new_account_takes_only_the_look() {
    let dir = tempfile::tempdir().unwrap();
    let to = dir.path().join("new");
    std::fs::create_dir(&to).unwrap();
    for name in ["wallpaper", "session.dpapi", "archive-7.sqlite"] {
        std::fs::write(dir.path().join(name), b"x").unwrap();
    }
    furnish(dir.path(), &to);
    let names: Vec<_> = std::fs::read_dir(&to)
        .unwrap()
        .map(|e| e.unwrap().file_name())
        .collect();
    assert_eq!(names, ["wallpaper"]);
}
#[test]
fn the_photos_of_one_person_are_not_left_for_the_next() {
    let roster = |active, rows: &[(u32, i64, Step)]| {
        let list = rows.iter().map(|&(slot, id, step)| Row {
            slot,
            id,
            step,
            name: String::new(),
            photo: 0,
            unread: 0,
            badge: 0,
            messages: 0,
        });
        Roster {
            revision: 1,
            active,
            list: list.collect(),
        }
    };
    let mut guest = Guest::default();
    assert!(!guest.left(&roster(0, &[(0, 0, Step::Starting)])));
    assert!(!guest.left(&roster(0, &[(0, 7, Step::Ready)])));
    // The line is lost and comes back.
    assert!(!guest.left(&roster(0, &[(0, 0, Step::Starting)])));
    assert!(!guest.left(&roster(0, &[(0, 7, Step::Ready)])));
    // Out from another device, and somebody else comes in.
    assert!(guest.left(&roster(0, &[(0, 0, Step::Phone)])));
    assert!(!guest.left(&roster(0, &[(0, 0, Step::Code)])));
    assert!(!guest.left(&roster(0, &[(0, 42, Step::Ready)])));
    // The same so fast that nobody has seen the way.
    assert!(guest.left(&roster(0, &[(0, 7, Step::Ready)])));
    assert!(guest.left(&roster(1, &[(0, 7, Step::Ready), (1, 9, Step::Ready)])));
    assert!(!guest.left(&roster(1, &[(0, 0, Step::Phone), (1, 9, Step::Ready)])));
}

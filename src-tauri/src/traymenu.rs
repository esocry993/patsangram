// The menu of the icon near the clock. It is drawn by the program itself, without a page: the
// window, its picture and its thread live only while the menu is on the screen.
use crate::accounts::{Hub, Order, Roster};
use crate::words::say;
use serde::Deserialize;
use std::{
    cell::RefCell,
    path::Path,
    sync::{
        atomic::{AtomicBool, Ordering},
        mpsc, Mutex,
    },
    time::{Duration, Instant},
};
use tauri::{AppHandle, Manager};
use windows::{
    core::{w, Interface, Result, HSTRING, PCWSTR},
    Win32::{
        Foundation::{COLORREF, HWND, LPARAM, LRESULT, POINT, RECT, SIZE, WPARAM},
        Graphics::{
            Direct2D::{Common::*, *},
            DirectWrite::*,
            Dwm::DwmFlush,
            Dxgi::Common::DXGI_FORMAT_B8G8R8A8_UNORM,
            Gdi::*,
            Imaging::*,
        },
        System::Com::{
            CoCreateInstance, CoInitializeEx, CoUninitialize, CLSCTX_INPROC_SERVER,
            COINIT_APARTMENTTHREADED,
        },
        UI::{
            Controls::WM_MOUSELEAVE,
            HiDpi::{
                GetDpiForMonitor, SetThreadDpiAwarenessContext,
                DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2, MDT_EFFECTIVE_DPI,
            },
            Input::KeyboardAndMouse::*,
            WindowsAndMessaging::*,
        },
    },
};
use windows_numerics::{Matrix3x2, Vector2};

// How the page looks now: the menu has the colours of the chosen theme. See tray.ts.
#[derive(Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Look {
    menu: [f32; 4],
    text: [f32; 4],
    dim: [f32; 4],
    line: [f32; 4],
    press: [f32; 4],
    accent: [f32; 4],
    count: [f32; 4],
    // What is behind the menu is seen through it, faces are squares, nothing moves.
    glass: bool,
    square: bool,
    indicator: crate::icon::Indicator,
    still: bool,
    // How much of the ground is its own colour when it is glass.
    solid: f32,
}
const PLAIN: Look = Look {
    menu: [0.118, 0.157, 0.2, 1.0],
    text: [1.0, 1.0, 1.0, 1.0],
    dim: [0.545, 0.608, 0.678, 1.0],
    line: [0.627, 0.725, 0.824, 0.11],
    press: [0.549, 0.627, 0.706, 0.14],
    accent: [0.294, 0.678, 1.0, 1.0],
    count: [0.192, 0.569, 0.902, 1.0],
    glass: true,
    square: false,
    indicator: crate::icon::Indicator::Number,
    still: false,
    solid: 0.8,
};
static LOOK: Mutex<Look> = Mutex::new(PLAIN);

#[tauri::command]
pub fn tray_look(window: tauri::WebviewWindow, look: Look) -> std::result::Result<(), ()> {
    let colours = [
        look.menu,
        look.text,
        look.dim,
        look.line,
        look.press,
        look.accent,
        look.count,
    ];
    if window.label() != "main"
        || !(0.5..=1.0).contains(&look.solid)
        || !colours.iter().flatten().all(|c| (0.0..=1.0).contains(c))
    {
        return Err(());
    }
    crate::icon::indicator(window.app_handle(), look.indicator);
    *LOOK.lock().unwrap() = look;
    Ok(())
}

// All sizes are for a screen without scaling.
const WIDE: f32 = 236.0;
const SUB_WIDE: f32 = 248.0;
const PAD: f32 = 6.0;
const ROW: f32 = 36.0;
const FACE_ROW: f32 = 46.0;
const RULE: f32 = 11.0;
const ROUND: f32 = 12.0;
// The place for the shadow around the menu, and how far the menu is from its neighbours.
const SHADE: f32 = 26.0;
const AWAY: f32 = 8.0;
const GAP: f32 = 5.0;

#[derive(Clone, Copy, PartialEq, Debug)]
enum Act {
    Open,
    Alerts,
    Ghost,
    Accounts,
    Exit,
    Account(usize),
}
const MAIN: [(Act, f32); 5] = [
    (Act::Open, PAD),
    (Act::Alerts, PAD + ROW),
    (Act::Ghost, PAD + ROW * 2.0),
    (Act::Accounts, PAD + ROW * 3.0),
    (Act::Exit, PAD + ROW * 4.0 + RULE),
];
const HIGH: f32 = PAD * 2.0 + ROW * 5.0 + RULE;

struct Person {
    slot: u32,
    // Chooses the colour under the letters, as everywhere else.
    id: i64,
    name: String,
    unread: i64,
    here: bool,
}
// What is found out while the menu is open already.
enum News {
    Face(usize, Vec<u8>),
    Ghost(bool),
}
pub struct Told {
    muted: bool,
    // Whether nobody sees the shown account online, once Telegram has told it, see ghost.rs.
    ghost: Option<bool>,
    people: Vec<Person>,
}
impl Told {
    fn new(roster: &Roster, muted: bool) -> Self {
        let people = roster.list.iter().map(|a| Person {
            slot: a.slot,
            id: a.id,
            name: if a.name.trim().is_empty() {
                say("Вход не закончен").into()
            } else {
                a.name.trim().into()
            },
            unread: a.unread,
            here: a.slot == roster.active,
        });
        let here = roster.list.iter().find(|a| a.slot == roster.active);
        Self {
            muted,
            ghost: here.and_then(|a| crate::ghost::known(a.id)),
            people: people.collect(),
        }
    }
}

#[derive(Clone, Copy, PartialEq, Debug)]
struct Area {
    x: f32,
    y: f32,
    w: f32,
    h: f32,
}
impl Area {
    fn has(&self, x: f32, y: f32) -> bool {
        x >= self.x && x < self.x + self.w && y >= self.y && y < self.y + self.h
    }
    fn wider(&self, by: f32) -> Self {
        Self {
            x: self.x - by,
            y: self.y - by,
            w: self.w + by * 2.0,
            h: self.h + by * 2.0,
        }
    }
    fn join(&self, o: &Self) -> Self {
        let (x, y) = (self.x.min(o.x), self.y.min(o.y));
        Self {
            x,
            y,
            w: (self.x + self.w).max(o.x + o.w) - x,
            h: (self.y + self.h).max(o.y + o.h) - y,
        }
    }
}
fn clamp(at: f32, size: f32, from: f32, to: f32) -> f32 {
    at.min(to - size).max(from)
}
// Other languages are longer. The drawing cuts what does not fit, so the width is taken with a
// reserve: about seven and a half units for a letter.
fn wide() -> f32 {
    let longest = [
        say("Открыть Поцанграмм"),
        say("Включить уведомления"),
        say("Выключить уведомления"),
        say("Сменить аккаунт"),
        say("Выйти из Поцанграмма"),
    ];
    // The ghost stands beside its words.
    let marked = [say("Включить невидимку"), say("Выключить невидимку")];
    let long = |s: &str, more: f32| s.chars().count() as f32 * 7.5 + 38.0 + more;
    let words = longest.iter().map(|s| long(s, 0.0));
    words
        .chain(marked.iter().map(|s| long(s, 26.0)))
        .fold(WIDE, f32::max)
        .min(330.0)
}
// Where the menu and the list of the accounts stand. The icon and the part of the screen that
// is free of the taskbar are measured in the same units as the menu.
fn place(icon: Area, work: Area, people: usize) -> (Area, Area) {
    let wide = wide();
    let right = work.x + work.w - AWAY;
    let low = work.y + work.h - AWAY;
    let (cx, cy) = (icon.x + icon.w / 2.0, icon.y + icon.h / 2.0);
    let beside = cx < work.x || cx > work.x + work.w;
    let (x, y) = if beside {
        // The taskbar stands at the side of the screen.
        let x = if cx < work.x { work.x + AWAY } else { right };
        (x, cy - HIGH / 2.0)
    } else {
        let above = icon.y - AWAY - HIGH;
        let y = if above.min(low - HIGH) >= work.y + AWAY {
            above
        } else {
            icon.y + icon.h + AWAY
        };
        (cx - wide / 2.0, y)
    };
    let mut main = Area {
        x: clamp(x, wide, work.x + AWAY, right),
        y: clamp(y, HIGH, work.y + AWAY, low),
        w: wide,
        h: HIGH,
    };
    // On a small screen with large letters ten accounts are higher than all of it: then the
    // lines stand closer, see row.
    let h = (PAD * 2.0 + FACE_ROW * people.max(1) as f32).min(work.h - AWAY * 2.0);
    // On the side where there is room, with its first line beside the one that opens it. On a
    // narrow screen the menu itself steps aside, so that the list does not lie on it.
    let left = main.x - GAP - SUB_WIDE;
    let x = if main.x + wide + GAP + SUB_WIDE <= right {
        main.x + wide + GAP
    } else if left >= work.x + AWAY {
        left
    } else {
        main.x = (right - SUB_WIDE - GAP - wide).max(work.x + AWAY);
        main.x + wide + GAP
    };
    let sub = Area {
        x: clamp(x, SUB_WIDE, work.x + AWAY, right),
        y: clamp(main.y + MAIN[3].1 - PAD, h, work.y + AWAY, low),
        w: SUB_WIDE,
        h,
    };
    (main, sub)
}

// What moves goes most of the way at once and stops softly. It may be turned back at any
// moment without a jump.
fn glide(now: &mut f32, to: f32, dt: f32, speed: f32) {
    *now += (to - *now) * (1.0 - (-dt * speed).exp());
    if (*now - to).abs() < 0.004 {
        *now = to
    }
}

// The state of the menu, apart from the window and from the drawing.
struct Menu {
    told: Told,
    main: Area,
    sub: Area,
    still: bool,
    hover: Option<Act>,
    mouse: Option<(f32, f32)>,
    // The list of the accounts is wanted, and since when something else is.
    wide: bool,
    turn: Option<(bool, Instant)>,
    closing: bool,
    shown: f32,
    opened: f32,
    glow: Vec<(Act, f32)>,
}
impl Menu {
    fn new(told: Told, main: Area, sub: Area, still: bool) -> Self {
        let accounts = (0..told.people.len()).map(Act::Account);
        let glow = MAIN.iter().map(|(a, _)| *a).chain(accounts);
        Self {
            glow: glow.map(|a| (a, 0.0)).collect(),
            told,
            main,
            sub,
            still,
            hover: None,
            mouse: None,
            wide: false,
            turn: None,
            closing: false,
            shown: 0.0,
            opened: 0.0,
        }
    }
    fn row(&self, act: Act) -> Area {
        match act {
            Act::Account(i) => {
                let h = (self.sub.h - PAD * 2.0) / self.told.people.len().max(1) as f32;
                Area {
                    x: self.sub.x + PAD,
                    y: self.sub.y + PAD + h * i as f32,
                    w: self.sub.w - PAD * 2.0,
                    h,
                }
            }
            _ => Area {
                x: self.main.x + PAD,
                y: self.main.y + MAIN.iter().find(|(a, _)| *a == act).map_or(0.0, |r| r.1),
                w: self.main.w - PAD * 2.0,
                h: ROW,
            },
        }
    }
    fn find(&self, x: f32, y: f32) -> Option<Act> {
        // The list is drawn over the menu, should they ever meet.
        let over = self.wide && self.sub.has(x, y);
        self.glow
            .iter()
            .map(|(a, _)| *a)
            .filter(|a| matches!(a, Act::Account(_)) == over)
            .find(|a| self.row(*a).has(x, y))
    }
    fn inside(&self, x: f32, y: f32) -> bool {
        self.main.has(x, y) || self.wide && self.sub.has(x, y)
    }
    fn point(&mut self, x: f32, y: f32, now: Instant) {
        if self.mouse == Some((x, y)) {
            return;
        }
        self.mouse = Some((x, y));
        let over = self.find(x, y);
        // On the way from the line to its list the cursor passes the gap between them.
        if over.is_none() && self.wide {
            return;
        }
        self.hover = over;
        let want = match over {
            Some(Act::Accounts | Act::Account(_)) => true,
            Some(_) => false,
            None => return,
        };
        if want == self.wide {
            self.turn = None
        } else if self.turn.is_none_or(|t| t.0 != want) {
            self.turn = Some((want, now));
        }
    }
    fn leave(&mut self) {
        self.mouse = None;
        if self.hover != Some(Act::Accounts) || !self.wide {
            self.hover = None
        }
    }
    // What is done with a press on this place. The list of the accounts opens in the menu.
    fn press(&mut self, act: Act) -> Option<Act> {
        if act == Act::Accounts {
            self.wide = !self.wide;
            self.turn = None;
            self.hover = Some(act);
            return None;
        }
        self.closing = true;
        Some(act)
    }
    fn key(&mut self, key: VIRTUAL_KEY) -> Option<Act> {
        let people = self.told.people.len();
        let step = |list: &[Act], now: Option<Act>, by: isize| {
            let n = list.len() as isize;
            let at = now.and_then(|a| list.iter().position(|b| *b == a));
            let next = at.map_or(if by > 0 { 0 } else { n - 1 }, |i| {
                (i as isize + by).rem_euclid(n)
            });
            list.get(next as usize).copied()
        };
        let main: Vec<Act> = MAIN.iter().map(|(a, _)| *a).collect();
        let sub: Vec<Act> = (0..people).map(Act::Account).collect();
        let inner = matches!(self.hover, Some(Act::Account(_)));
        let list = if inner { &sub } else { &main };
        match key {
            VK_ESCAPE => self.closing = true,
            VK_DOWN => self.hover = step(list, self.hover, 1),
            VK_UP => self.hover = step(list, self.hover, -1),
            VK_HOME => self.hover = list.first().copied(),
            VK_END => self.hover = list.last().copied(),
            // Left and right both lead in and out, as the list may stand on either side.
            VK_LEFT | VK_RIGHT if inner => {
                self.wide = false;
                self.hover = Some(Act::Accounts)
            }
            VK_LEFT | VK_RIGHT | VK_RETURN | VK_SPACE if self.hover == Some(Act::Accounts) => {
                self.wide = true;
                self.hover = sub.first().copied()
            }
            VK_RETURN | VK_SPACE => {
                if let Some(act) = self.hover {
                    return self.press(act);
                }
            }
            _ => {}
        }
        None
    }
    // One step of all movements. Tells whether anything still moves.
    fn tick(&mut self, now: Instant, dt: f32) -> bool {
        if let Some((want, since)) = self.turn {
            // It opens almost at once, but a cursor that only passes by does not close it.
            let pause = if want { 110 } else { 260 };
            if now.duration_since(since) >= Duration::from_millis(pause) {
                self.wide = want;
                self.turn = None;
            }
        }
        let dt = if self.still { 1e6 } else { dt };
        let to = |yes: bool| if yes { 1.0 } else { 0.0 };
        let speed = if self.closing { 26.0 } else { 20.0 };
        glide(&mut self.shown, to(!self.closing), dt, speed);
        glide(&mut self.opened, to(self.wide), dt, 17.0);
        let mut moves = self.shown != to(!self.closing) || self.opened != to(self.wide);
        let lit = self.hover;
        let open = self.wide;
        for (act, glow) in &mut self.glow {
            let on = lit == Some(*act) || *act == Act::Accounts && open;
            glide(glow, to(on), dt, 24.0);
            moves |= *glow != to(on);
        }
        moves
    }
    fn gone(&self) -> bool {
        self.closing && self.shown <= 0.0
    }
}

fn rect(a: Area) -> D2D_RECT_F {
    D2D_RECT_F {
        left: a.x,
        top: a.y,
        right: a.x + a.w,
        bottom: a.y + a.h,
    }
}
fn rounded(a: Area, r: f32) -> D2D1_ROUNDED_RECT {
    D2D1_ROUNDED_RECT {
        rect: rect(a),
        radiusX: r,
        radiusY: r,
    }
}
fn colour(c: [f32; 4], k: f32) -> D2D1_COLOR_F {
    D2D1_COLOR_F {
        r: c[0],
        g: c[1],
        b: c[2],
        a: c[3] * k,
    }
}

// The fonts of the program: the usual one of the page, and Segoe for all other letters.
struct Fonts {
    name: IDWriteTextFormat,
    small: IDWriteTextFormat,
    face: IDWriteTextFormat,
    // The last, as Windows reads the letters from them until nothing uses the fonts.
    _loaders: Loaders,
}
#[derive(Default)]
struct Loaders(Vec<(IDWriteFactory5, IDWriteInMemoryFontFileLoader)>);
impl Drop for Loaders {
    fn drop(&mut self) {
        for (make, loader) in &self.0 {
            let _ = unsafe { make.UnregisterFontFileLoader(loader) };
        }
    }
}
const INTER: [&[u8]; 2] = [
    include_bytes!("../../src/assets/inter/latin.woff2"),
    include_bytes!("../../src/assets/inter/cyrillic.woff2"),
];
impl Fonts {
    fn new(pictures: Option<&Path>) -> Result<Self> {
        unsafe {
            let make: IDWriteFactory = DWriteCreateFactory(DWRITE_FACTORY_TYPE_SHARED)?;
            let mut loaders = Loaders::default();
            // Without the own font the menu has the font of Windows, nothing else changes.
            let own = make
                .cast::<IDWriteFactory5>()
                .and_then(|f| {
                    let latin = collection(&f, INTER[0], &mut loaders)?;
                    Ok((latin, fallback(&f, &mut loaders, pictures)?))
                })
                .ok();
            let format = |size: f32, weight: DWRITE_FONT_WEIGHT| -> Result<IDWriteTextFormat> {
                let (family, from) = match &own {
                    Some((c, _)) => (w!("Inter"), Some(c)),
                    None => (w!("Segoe UI"), None),
                };
                let f = make.CreateTextFormat(
                    family,
                    from.map(|c| c.cast::<IDWriteFontCollection>())
                        .transpose()?
                        .as_ref(),
                    weight,
                    DWRITE_FONT_STYLE_NORMAL,
                    DWRITE_FONT_STRETCH_NORMAL,
                    size,
                    w!("ru"),
                )?;
                if let Some((_, others)) = &own {
                    f.cast::<IDWriteTextFormat1>()?.SetFontFallback(others)?;
                }
                f.SetWordWrapping(DWRITE_WORD_WRAPPING_NO_WRAP)?;
                f.SetParagraphAlignment(DWRITE_PARAGRAPH_ALIGNMENT_CENTER)?;
                let dots = make.CreateEllipsisTrimmingSign(&f)?;
                let trim = DWRITE_TRIMMING {
                    granularity: DWRITE_TRIMMING_GRANULARITY_CHARACTER,
                    ..Default::default()
                };
                f.SetTrimming(&trim, &dots)?;
                Ok(f)
            };
            let fonts = Self {
                name: format(13.5, DWRITE_FONT_WEIGHT_MEDIUM)?,
                small: format(11.5, DWRITE_FONT_WEIGHT_SEMI_BOLD)?,
                face: format(11.5, DWRITE_FONT_WEIGHT_SEMI_BOLD)?,
                _loaders: loaders,
            };
            for centred in [&fonts.small, &fonts.face] {
                centred.SetTextAlignment(DWRITE_TEXT_ALIGNMENT_CENTER)?;
            }
            Ok(fonts)
        }
    }
}
// One of the files of the page, unpacked by Windows itself.
unsafe fn collection(
    make: &IDWriteFactory5,
    packed: &[u8],
    loaders: &mut Loaders,
) -> Result<IDWriteFontCollection1> {
    let stream = make.UnpackFontFile(
        DWRITE_CONTAINER_TYPE_WOFF2,
        packed.as_ptr().cast(),
        packed.len() as u32,
    )?;
    let size = stream.GetFileSize()?;
    let (mut data, mut context) = (std::ptr::null_mut(), std::ptr::null_mut());
    stream.ReadFileFragment(&mut data, 0, size, &mut context)?;
    // The loader makes a copy when nobody owns the bytes.
    let loader = make.CreateInMemoryFontFileLoader()?;
    make.RegisterFontFileLoader(&loader)?;
    loaders.0.push((make.clone(), loader.clone()));
    let file = loader.CreateInMemoryFontFileReference(make, data, size as u32, None);
    stream.ReleaseFileFragment(context);
    let set = make.CreateFontSetBuilder()?;
    set.AddFontFile(&file?)?;
    make.CreateFontCollectionFromFontSet(&set.CreateFontSet()?)
}
// The signs the page draws with the font of the emoji, see style.css.
const SIGNS: [(u32, u32); 17] = [
    (0x200d, 0x200d),
    (0x203c, 0x203c),
    (0x2049, 0x2049),
    (0x20e3, 0x20e3),
    (0x2139, 0x2139),
    (0x2194, 0x2199),
    (0x21a9, 0x21aa),
    (0x2300, 0x27bf),
    (0x2934, 0x2935),
    (0x2b00, 0x2bff),
    (0x3030, 0x3030),
    (0x303d, 0x303d),
    (0x3297, 0x3297),
    (0x3299, 0x3299),
    (0xfe0f, 0xfe0f),
    (0x1f000, 0x1faff),
    (0xe0020, 0xe007f),
];
// The font is long, so Windows reads from the file what it needs and nothing is copied.
unsafe fn emoji(
    make: &IDWriteFactory5,
    file: &Path,
) -> Result<(IDWriteFontCollection, Vec<u16>)> {
    let file = make.CreateFontFileReference(&HSTRING::from(file), None)?;
    let set = make.CreateFontSetBuilder()?;
    set.AddFontFile(&file)?;
    let font: IDWriteFontCollection = make
        .CreateFontCollectionFromFontSet(&set.CreateFontSet()?)?
        .cast()?;
    // The name inside of the file is an old one.
    let mut name = vec![0; 64];
    let names = font.GetFontFamily(0)?.GetFamilyNames()?;
    names.GetString(0, &mut name)?;
    Ok((font, name))
}
// The Cyrillic letters lie in a file of their own, and so do the emoji.
unsafe fn fallback(
    make: &IDWriteFactory5,
    loaders: &mut Loaders,
    pictures: Option<&Path>,
) -> Result<IDWriteFontFallback> {
    let letters = collection(make, INTER[1], loaders)?;
    let builder = make.CreateFontFallbackBuilder()?;
    // Without them Windows draws its own.
    if let Some((font, name)) = pictures.and_then(|file| emoji(make, file).ok()) {
        builder.AddMapping(
            &SIGNS.map(|(first, last)| DWRITE_UNICODE_RANGE { first, last }),
            &[name.as_ptr()],
            &font,
            PCWSTR::null(),
            PCWSTR::null(),
            1.0,
        )?;
    }
    let range = DWRITE_UNICODE_RANGE {
        first: 0x400,
        last: 0x45f,
    };
    builder.AddMapping(
        &[range],
        &[w!("Inter").as_ptr()],
        &letters.cast::<IDWriteFontCollection>()?,
        PCWSTR::null(),
        PCWSTR::null(),
        1.0,
    )?;
    builder.AddMappings(&make.GetSystemFontFallback()?)?;
    builder.CreateFontFallback()
}

// A picture in memory that both kinds of drawing of Windows can use.
struct Sheet {
    dc: HDC,
    bitmap: HBITMAP,
    old: HGDIOBJ,
    bits: *mut u8,
    size: (i32, i32),
}
impl Sheet {
    fn new(w: i32, h: i32) -> Result<Self> {
        unsafe {
            let dc = CreateCompatibleDC(None);
            let head = BITMAPINFO {
                bmiHeader: BITMAPINFOHEADER {
                    biSize: size_of::<BITMAPINFOHEADER>() as u32,
                    biWidth: w,
                    // From the top down.
                    biHeight: -h,
                    biPlanes: 1,
                    biBitCount: 32,
                    ..Default::default()
                },
                ..Default::default()
            };
            let mut bits = std::ptr::null_mut();
            match CreateDIBSection(None, &head, DIB_RGB_COLORS, &mut bits, None, 0) {
                Ok(bitmap) => Ok(Self {
                    dc,
                    old: SelectObject(dc, bitmap.into()),
                    bitmap,
                    bits: bits.cast(),
                    size: (w, h),
                }),
                Err(e) => {
                    let _ = DeleteDC(dc);
                    Err(e)
                }
            }
        }
    }
    fn data(&mut self) -> &mut [u8] {
        // The section is as large as it was asked for and lives as long as this.
        unsafe {
            std::slice::from_raw_parts_mut(self.bits, (self.size.0 * self.size.1 * 4) as usize)
        }
    }
}
impl Drop for Sheet {
    fn drop(&mut self) {
        unsafe {
            SelectObject(self.dc, self.old);
            let _ = DeleteObject(self.bitmap.into());
            let _ = DeleteDC(self.dc);
        }
    }
}

// What lies under the menu, small and washed out. It is taken once, so it costs nothing later.
const COARSE: i32 = 6;
fn behind(at: (i32, i32), size: (i32, i32)) -> Result<Sheet> {
    let (w, h) = ((size.0 / COARSE).max(1), (size.1 / COARSE).max(1));
    let mut sheet = Sheet::new(w, h)?;
    unsafe {
        let screen = GetDC(None);
        SetStretchBltMode(sheet.dc, HALFTONE);
        let taken = StretchBlt(
            sheet.dc,
            0,
            0,
            w,
            h,
            Some(screen),
            at.0,
            at.1,
            size.0,
            size.1,
            SRCCOPY,
        );
        ReleaseDC(None, screen);
        taken.ok()?;
        let _ = GdiFlush();
    }
    for _ in 0..3 {
        soften(sheet.data(), w as usize, h as usize, 3);
    }
    sheet.data().chunks_exact_mut(4).for_each(|p| p[3] = 255);
    Ok(sheet)
}
// Every point becomes the middle of its neighbours, first along the lines, then across.
fn soften(data: &mut [u8], w: usize, h: usize, r: usize) {
    let mut run = |start: usize, step: usize, n: usize| {
        let line: Vec<[u8; 3]> = (0..n)
            .map(|i| {
                let p = (start + i * step) * 4;
                [data[p], data[p + 1], data[p + 2]]
            })
            .collect();
        for i in 0..n {
            let near = &line[i.saturating_sub(r)..(i + r + 1).min(n)];
            for c in 0..3 {
                let sum: u32 = near.iter().map(|p| p[c] as u32).sum();
                data[(start + i * step) * 4 + c] = (sum / near.len() as u32) as u8;
            }
        }
    };
    (0..h).for_each(|y| run(y * w, 1, w));
    (0..w).for_each(|x| run(x, w, h));
}

// Everything that is needed to draw one picture of the menu.
struct Painter {
    target: ID2D1DCRenderTarget,
    sheet: Sheet,
    line: ID2D1StrokeStyle,
    fonts: Fonts,
    back: Option<ID2D1BitmapBrush>,
    faces: Vec<Option<ID2D1Bitmap>>,
    look: Look,
    scale: f32,
}
impl Painter {
    fn new(size: (i32, i32), scale: f32, look: Look, back: Option<Sheet>) -> Result<Self> {
        unsafe {
            let make: ID2D1Factory = D2D1CreateFactory(D2D1_FACTORY_TYPE_SINGLE_THREADED, None)?;
            let format = D2D1_PIXEL_FORMAT {
                format: DXGI_FORMAT_B8G8R8A8_UNORM,
                alphaMode: D2D1_ALPHA_MODE_PREMULTIPLIED,
            };
            // Without the video card: its driver would take more memory than the whole menu.
            let target = make.CreateDCRenderTarget(&D2D1_RENDER_TARGET_PROPERTIES {
                r#type: D2D1_RENDER_TARGET_TYPE_SOFTWARE,
                pixelFormat: format,
                dpiX: 96.0,
                dpiY: 96.0,
                ..Default::default()
            })?;
            let sheet = Sheet::new(size.0, size.1)?;
            let whole = RECT {
                right: size.0,
                bottom: size.1,
                ..Default::default()
            };
            target.BindDC(sheet.dc, &whole)?;
            target.SetTextAntialiasMode(D2D1_TEXT_ANTIALIAS_MODE_GRAYSCALE);
            let round = D2D1_STROKE_STYLE_PROPERTIES {
                startCap: D2D1_CAP_STYLE_ROUND,
                endCap: D2D1_CAP_STYLE_ROUND,
                lineJoin: D2D1_LINE_JOIN_ROUND,
                ..Default::default()
            };
            let back = back.and_then(|mut b| {
                let (w, h) = b.size;
                let bitmap = target
                    .CreateBitmap(
                        D2D_SIZE_U {
                            width: w as u32,
                            height: h as u32,
                        },
                        Some(b.data().as_ptr().cast()),
                        w as u32 * 4,
                        &D2D1_BITMAP_PROPERTIES {
                            pixelFormat: format,
                            dpiX: 96.0,
                            dpiY: 96.0,
                        },
                    )
                    .ok()?;
                let brush = target.CreateBitmapBrush(&bitmap, None, None).ok()?;
                brush.SetExtendModeX(D2D1_EXTEND_MODE_CLAMP);
                brush.SetExtendModeY(D2D1_EXTEND_MODE_CLAMP);
                brush.SetInterpolationMode(D2D1_BITMAP_INTERPOLATION_MODE_LINEAR);
                // From the small picture to the units of the menu.
                let k = |all: i32, small: i32| all as f32 / small as f32 / scale;
                brush.SetTransform(&Matrix3x2::scale(k(size.0, w), k(size.1, h)));
                Some(brush)
            });
            Ok(Self {
                line: make.CreateStrokeStyle(&round, None)?,
                fonts: Fonts::new(crate::emoji::file().as_deref())?,
                sheet,
                target,
                back,
                faces: vec![],
                look,
                scale,
            })
        }
    }
    fn ink(&self, c: [f32; 4], k: f32) -> Result<ID2D1SolidColorBrush> {
        unsafe { self.target.CreateSolidColorBrush(&colour(c, k), None) }
    }
    fn words(&self, s: &str, f: &IDWriteTextFormat, at: Area, c: [f32; 4], k: f32) -> Result<()> {
        let text: Vec<u16> = s.encode_utf16().collect();
        unsafe {
            self.target.DrawText(
                &text,
                f,
                &rect(at),
                &self.ink(c, k)?,
                D2D1_DRAW_TEXT_OPTIONS_CLIP | D2D1_DRAW_TEXT_OPTIONS_ENABLE_COLOR_FONT,
                DWRITE_MEASURING_MODE_NATURAL,
            )
        };
        Ok(())
    }
    fn path(&self, points: &[(f32, f32)], c: [f32; 4], k: f32, thick: f32) -> Result<()> {
        let ink = self.ink(c, k)?;
        for p in points.windows(2) {
            let [a, b] = [p[0], p[1]].map(|(x, y)| Vector2 { X: x, Y: y });
            unsafe { self.target.DrawLine(a, b, &ink, thick, &self.line) };
        }
        Ok(())
    }
    // A round head, straight sides and three waves below.
    fn ghost(&self, x: f32, y: f32, c: [f32; 4], k: f32) -> Result<()> {
        let (r, top, low) = (5.6, y - 1.2, y + 5.2);
        let round = |cx: f32, cy: f32, r: f32, from: f32, to: f32, n: usize| {
            (0..=n).map(move |i| {
                let a = std::f32::consts::PI * (from + (to - from) * i as f32 / n as f32);
                (cx + r * a.cos(), cy - r * a.sin())
            })
        };
        let wave = r / 3.0;
        let mut line: Vec<(f32, f32)> = round(x, top, r, 1.0, 0.0, 20).collect();
        for i in 0..3 {
            let cx = x + r - wave * (1.0 + 2.0 * i as f32);
            line.extend(round(cx, low, wave, 0.0, -1.0, 8));
        }
        line.push((x - r, top));
        self.path(&line, c, k, 1.5)?;
        for cx in [x - 2.0, x + 2.0] {
            self.path(&[(cx, top - 0.5), (cx, top + 0.6)], c, k, 1.6)?;
        }
        Ok(())
    }
    // Deep near the menu and thin far from it.
    fn shade(&self, a: Area, k: f32) -> Result<()> {
        let steps = 18;
        let ink = self.ink([0.0, 0.0, 0.0, 0.021], k)?;
        for i in 0..steps {
            let far = (1.0 - i as f32 / steps as f32).powi(2) * (SHADE - 5.0);
            let mut shade = a.wider(far);
            shade.y += 5.0;
            unsafe {
                self.target
                    .FillRoundedRectangle(&rounded(shade, ROUND + far), &ink)
            };
        }
        Ok(())
    }
    // The ground of the menu with a hair line around.
    fn plate(&self, a: Area, k: f32) -> Result<()> {
        let t = &self.target;
        unsafe {
            let mut over = self.look.menu;
            if let Some(back) = &self.back {
                back.SetOpacity(k);
                t.FillRoundedRectangle(&rounded(a, ROUND), back);
                over[3] *= self.look.solid;
            }
            t.FillRoundedRectangle(&rounded(a, ROUND), &self.ink(over, k)?);
            let hair = 1.0 / self.scale;
            let mut edge = self.look.text;
            edge[3] = 0.11;
            t.DrawRoundedRectangle(
                &rounded(a.wider(-hair / 2.0), ROUND - hair / 2.0),
                &self.ink(edge, k)?,
                hair,
                None,
            );
        }
        Ok(())
    }
    fn lit(&self, a: Area, k: f32) -> Result<()> {
        if k > 0.0 {
            let ink = self.ink(self.look.press, k)?;
            unsafe { self.target.FillRoundedRectangle(&rounded(a, 8.0), &ink) };
        }
        Ok(())
    }
    fn draw(&self, m: &Menu) -> Result<()> {
        let t = &self.target;
        let look = &self.look;
        let k = m.shown;
        // It grows out of the corner that is next to the icon.
        let from = Vector2 {
            X: m.main.x + m.main.w * 0.7,
            Y: m.main.y + m.main.h,
        };
        let size = if m.closing { 0.98 } else { 0.94 };
        let size = size + (1.0 - size) * m.shown;
        let zoom = Matrix3x2::scale(self.scale, self.scale);
        let base = Matrix3x2::scale_around(size, size, from) * zoom;
        unsafe {
            t.BeginDraw();
            t.SetTransform(&Matrix3x2::identity());
            t.Clear(Some(&D2D1_COLOR_F::default()));
            // Both shadows are under both plates.
            if m.opened > 0.0 {
                t.SetTransform(&slid(m, &base));
                self.shade(m.sub, k * m.opened)?;
            }
            t.SetTransform(&base);
        }
        self.shade(m.main, k)?;
        self.plate(m.main, k)?;
        for (act, glow) in &m.glow {
            if matches!(act, Act::Account(_)) {
                continue;
            }
            let row = m.row(*act);
            self.lit(row, *glow * k)?;
            let text = match act {
                Act::Open => say("Открыть Поцанграмм"),
                Act::Alerts if m.told.muted => say("Включить уведомления"),
                Act::Alerts => say("Выключить уведомления"),
                Act::Ghost if m.told.ghost == Some(true) => say("Выключить невидимку"),
                Act::Ghost if m.told.ghost == Some(false) => say("Включить невидимку"),
                // Nobody has entered here, or Telegram has not answered yet.
                Act::Ghost => say("Невидимка"),
                Act::Accounts => say("Сменить аккаунт"),
                _ => say("Выйти из Поцанграмма"),
            };
            let at = Area {
                x: row.x + 11.0,
                w: row.w - 22.0,
                ..row
            };
            let ink = if *act == Act::Ghost && m.told.ghost.is_none() {
                look.dim
            } else {
                look.text
            };
            self.words(text, &self.fonts.name, at, ink, k)?;
            if *act == Act::Ghost {
                let ink = if m.told.ghost == Some(true) {
                    look.accent
                } else {
                    look.dim
                };
                self.ghost(row.x + row.w - 17.0, row.y + row.h / 2.0, ink, k)?;
            }
            if *act == Act::Accounts {
                // The arrow looks to the side where the list opens.
                let (x, y) = (row.x + row.w - 15.0, row.y + row.h / 2.0);
                let d = if m.sub.x > m.main.x { 2.2 } else { -2.2 };
                let hook = [(x - d, y - 4.4), (x + d, y), (x - d, y + 4.4)];
                self.path(&hook, look.dim, k, 1.7)?;
            }
        }
        let y = m.main.y + MAIN[4].1 - RULE / 2.0;
        let rule = [(m.main.x + 17.0, y), (m.main.x + m.main.w - 17.0, y)];
        self.path(&rule, look.line, k, 1.0)?;
        if m.opened > 0.0 {
            self.people(m, &base)?;
        }
        unsafe { t.EndDraw(None, None) }
    }
    fn people(&self, m: &Menu, base: &Matrix3x2) -> Result<()> {
        let t = &self.target;
        let look = &self.look;
        let k = m.shown * m.opened;
        unsafe { t.SetTransform(&slid(m, base)) };
        self.plate(m.sub, k)?;
        for (i, p) in m.told.people.iter().enumerate() {
            let act = Act::Account(i);
            let row = m.row(act);
            let glow = m.glow.iter().find(|g| g.0 == act).map_or(0.0, |g| g.1);
            self.lit(row, glow * k)?;
            let face = Area {
                x: row.x + 8.0,
                y: row.y + (row.h - 32.0) / 2.0,
                w: 32.0,
                h: 32.0,
            };
            self.face(p, self.faces.get(i).and_then(|f| f.as_ref()), face, k)?;
            let end = row.x + row.w - 10.0;
            let mut free = end;
            if p.here {
                let (x, y) = (end - 13.0, row.y + row.h / 2.0);
                let mark = [(x, y), (x + 4.4, y + 4.6), (x + 12.4, y - 4.8)];
                self.path(&mark, look.accent, k, 2.0)?;
                free = x - 8.0;
            } else if p.unread > 0 {
                let n = short(p.unread);
                let w = (9.0 + 7.2 * n.len() as f32).max(20.0);
                let pill = Area {
                    x: end - w,
                    y: row.y + (row.h - 20.0) / 2.0,
                    w,
                    h: 20.0,
                };
                let ink = self.ink(look.count, k)?;
                unsafe { t.FillRoundedRectangle(&rounded(pill, 10.0), &ink) };
                self.words(&n, &self.fonts.small, pill, [1.0; 4], k)?;
                free = pill.x - 8.0;
            }
            let at = Area {
                x: face.x + face.w + 10.0,
                w: free - face.x - face.w - 10.0,
                ..row
            };
            self.words(&p.name, &self.fonts.name, at, look.text, k)?;
        }
        Ok(())
    }
    fn face(&self, p: &Person, photo: Option<&ID2D1Bitmap>, a: Area, k: f32) -> Result<()> {
        let t = &self.target;
        let shape = rounded(
            a,
            if self.look.square {
                a.w * 0.26
            } else {
                a.w / 2.0
            },
        );
        unsafe {
            if let Some(photo) = photo {
                let brush = t.CreateBitmapBrush(photo, None, None)?;
                let size = photo.GetSize();
                brush.SetInterpolationMode(D2D1_BITMAP_INTERPOLATION_MODE_LINEAR);
                brush.SetOpacity(k);
                brush.SetTransform(
                    &(Matrix3x2::scale(a.w / size.width, a.h / size.height)
                        * Matrix3x2::translation(a.x, a.y)),
                );
                t.FillRoundedRectangle(&shape, &brush);
                return Ok(());
            }
            let (top, low) = TONES[(p.id.unsigned_abs() % 7) as usize];
            let stop = |position: f32, c: u32| D2D1_GRADIENT_STOP {
                position,
                color: colour(from_hex(c), k),
            };
            let stops = t.CreateGradientStopCollection(
                &[stop(0.0, top), stop(1.0, low)],
                D2D1_GAMMA_2_2,
                D2D1_EXTEND_MODE_CLAMP,
            )?;
            let way = D2D1_LINEAR_GRADIENT_BRUSH_PROPERTIES {
                startPoint: Vector2 { X: a.x, Y: a.y },
                endPoint: Vector2 {
                    X: a.x,
                    Y: a.y + a.h,
                },
            };
            t.FillRoundedRectangle(&shape, &t.CreateLinearGradientBrush(&way, None, &stops)?);
        }
        self.words(&letters(&p.name), &self.fonts.face, a, [1.0; 4], k)
    }
    // A photo of an account has come from the disk.
    fn receive(&mut self, i: usize, data: &[u8]) -> Result<()> {
        unsafe {
            let make: IWICImagingFactory =
                CoCreateInstance(&CLSID_WICImagingFactory, None, CLSCTX_INPROC_SERVER)?;
            let stream = make.CreateStream()?;
            stream.InitializeFromMemory(data)?;
            let decoder = make.CreateDecoderFromStream(
                &stream,
                std::ptr::null(),
                WICDecodeMetadataCacheOnDemand,
            )?;
            // A smooth small picture: a large one would be made small without any care.
            let side = (32.0 * self.scale).round() as u32;
            let small = make.CreateBitmapScaler()?;
            small.Initialize(
                &decoder.GetFrame(0)?,
                side,
                side,
                WICBitmapInterpolationModeFant,
            )?;
            let plain = make.CreateFormatConverter()?;
            plain.Initialize(
                &small,
                &GUID_WICPixelFormat32bppPBGRA,
                WICBitmapDitherTypeNone,
                None,
                0.0,
                WICBitmapPaletteTypeCustom,
            )?;
            let photo = self.target.CreateBitmapFromWicBitmap(&plain, None)?;
            if self.faces.len() <= i {
                self.faces.resize_with(i + 1, || None);
            }
            self.faces[i] = Some(photo);
        }
        Ok(())
    }
}
// The list of the accounts slides out from the side of the menu.
fn slid(m: &Menu, base: &Matrix3x2) -> Matrix3x2 {
    let side = if m.sub.x > m.main.x { -1.0 } else { 1.0 };
    Matrix3x2::translation(side * 14.0 * (1.0 - m.opened), 0.0) * *base
}
// The colours under the letters, the same as in chat.css.
const TONES: [(u32, u32); 7] = [
    (0x6cc7f5, 0x3b96e8),
    (0xff9a74, 0xf2664f),
    (0xa99bff, 0x7a69ee),
    (0x92dc83, 0x4cbb63),
    (0xffc46b, 0xf59a45),
    (0xf5a0cd, 0xdd64a6),
    (0x5fdccf, 0x2fb3b4),
];
fn from_hex(c: u32) -> [f32; 4] {
    let part = |shift: u32| (c >> shift & 255) as f32 / 255.0;
    [part(16), part(8), part(0), 1.0]
}
fn short(n: i64) -> String {
    if n > 999 {
        format!("{}K", n / 1000)
    } else {
        n.to_string()
    }
}
fn letters(name: &str) -> String {
    name.split_whitespace()
        .take(2)
        .filter_map(|s| s.chars().next())
        .flat_map(char::to_uppercase)
        .collect()
}

enum Event {
    Move(i32, i32),
    Leave,
    Press(i32, i32),
    Key(VIRTUAL_KEY),
    Lost,
}
thread_local!(static EVENTS: RefCell<Vec<Event>> = const { RefCell::new(vec![]) });
unsafe extern "system" fn listen(window: HWND, msg: u32, w: WPARAM, l: LPARAM) -> LRESULT {
    let spot = || (l.0 as i16 as i32, (l.0 >> 16) as i16 as i32);
    let event = match msg {
        WM_MOUSEMOVE => {
            let mut ask = TRACKMOUSEEVENT {
                cbSize: size_of::<TRACKMOUSEEVENT>() as u32,
                dwFlags: TME_LEAVE,
                hwndTrack: window,
                dwHoverTime: 0,
            };
            let _ = TrackMouseEvent(&mut ask);
            Event::Move(spot().0, spot().1)
        }
        WM_MOUSELEAVE => Event::Leave,
        WM_LBUTTONUP | WM_RBUTTONUP => Event::Press(spot().0, spot().1),
        WM_KEYDOWN => Event::Key(VIRTUAL_KEY(w.0 as u16)),
        WM_ACTIVATE if w.0 as u32 & 0xffff == WA_INACTIVE => Event::Lost,
        _ => return DefWindowProcW(window, msg, w, l),
    };
    EVENTS.with_borrow_mut(|e| e.push(event));
    LRESULT(0)
}

const CLASS: PCWSTR = w!("PotsangramTray");
// Shows the menu and stays here until it is gone. The answer comes at the moment of the press,
// the menu fades away after that.
fn run(
    icon: RECT,
    told: Told,
    look: Look,
    news: mpsc::Receiver<News>,
    mut done: impl FnMut(Act, &Told),
) -> Result<()> {
    unsafe {
        SetThreadDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);
        let centre = POINT {
            x: (icon.left + icon.right) / 2,
            y: (icon.top + icon.bottom) / 2,
        };
        let monitor = MonitorFromPoint(centre, MONITOR_DEFAULTTONEAREST);
        let mut info = MONITORINFO {
            cbSize: size_of::<MONITORINFO>() as u32,
            ..Default::default()
        };
        GetMonitorInfoW(monitor, &mut info).ok()?;
        let (mut dpi, mut same) = (96, 96);
        GetDpiForMonitor(monitor, MDT_EFFECTIVE_DPI, &mut dpi, &mut same)?;
        let scale = dpi as f32 / 96.0;
        let area = |r: RECT| Area {
            x: r.left as f32 / scale,
            y: r.top as f32 / scale,
            w: (r.right - r.left) as f32 / scale,
            h: (r.bottom - r.top) as f32 / scale,
        };
        let (main, sub) = place(area(icon), area(info.rcWork), told.people.len());
        let all = main.join(&sub).wider(SHADE);
        let at = POINT {
            x: (all.x * scale).round() as i32,
            y: (all.y * scale).round() as i32,
        };
        let size = SIZE {
            cx: (all.w * scale).ceil() as i32,
            cy: (all.h * scale).ceil() as i32,
        };
        let inner = |a: Area| Area {
            x: a.x - all.x,
            y: a.y - all.y,
            ..a
        };
        let back = look
            .glass
            .then(|| behind((at.x, at.y), (size.cx, size.cy)).ok())
            .flatten();
        let still = look.still;
        let mut painter = Painter::new((size.cx, size.cy), scale, look, back)?;
        let mut menu = Menu::new(told, inner(main), inner(sub), still);

        let class = WNDCLASSEXW {
            cbSize: size_of::<WNDCLASSEXW>() as u32,
            lpfnWndProc: Some(listen),
            hCursor: LoadCursorW(None, IDC_ARROW)?,
            lpszClassName: CLASS,
            ..Default::default()
        };
        // The second time it is known already.
        RegisterClassExW(&class);
        let title: Vec<u16> = crate::desktop::NAME.encode_utf16().chain([0]).collect();
        let window = CreateWindowExW(
            WS_EX_LAYERED | WS_EX_TOPMOST | WS_EX_TOOLWINDOW,
            CLASS,
            PCWSTR(title.as_ptr()),
            WS_POPUP,
            at.x,
            at.y,
            size.cx,
            size.cy,
            None,
            None,
            None,
            None,
        )?;
        let show = |painter: &Painter, menu: &Menu| -> Result<()> {
            painter.draw(menu)?;
            let blend = BLENDFUNCTION {
                BlendOp: AC_SRC_OVER as u8,
                SourceConstantAlpha: 255,
                AlphaFormat: AC_SRC_ALPHA as u8,
                ..Default::default()
            };
            UpdateLayeredWindow(
                window,
                None,
                Some(&at),
                Some(&size),
                Some(painter.sheet.dc),
                Some(&POINT::default()),
                COLORREF(0),
                Some(&blend),
                ULW_ALPHA,
            )
        };
        let mut result = show(&painter, &menu);
        let _ = ShowWindow(window, SW_SHOWNA);
        let _ = SetForegroundWindow(window);
        let _ = SetFocus(Some(window));
        let mut active = false;
        let mut last = Instant::now();
        while result.is_ok() && !menu.gone() {
            let mut msg = MSG::default();
            while PeekMessageW(&mut msg, None, 0, 0, PM_REMOVE).as_bool() {
                let _ = TranslateMessage(&msg);
                DispatchMessageW(&msg);
            }
            let now = Instant::now();
            let mut fresh = false;
            for event in EVENTS.take() {
                // What has begun to go away listens to nobody.
                if menu.closing {
                    break;
                }
                let real = |x: i32, y: i32| (x as f32 / scale, y as f32 / scale);
                let act = match event {
                    Event::Move(x, y) => {
                        let (x, y) = real(x, y);
                        menu.point(x, y, now);
                        None
                    }
                    Event::Leave => {
                        menu.leave();
                        None
                    }
                    Event::Press(x, y) => {
                        let (x, y) = real(x, y);
                        // The shadow is not the menu: a press there is a press beside it.
                        menu.closing = !menu.inside(x, y);
                        menu.find(x, y).and_then(|a| menu.press(a))
                    }
                    Event::Key(key) => menu.key(key),
                    Event::Lost => {
                        menu.closing = true;
                        None
                    }
                };
                if let Some(act) = act {
                    done(act, &menu.told)
                }
                fresh = true;
            }
            while let Ok(news) = news.try_recv() {
                fresh |= match news {
                    News::Face(i, data) => painter.receive(i, &data).is_ok(),
                    News::Ghost(on) => menu.told.ghost.replace(on) != Some(on),
                };
            }
            // Windows may refuse to make it the active window. Then a press elsewhere is
            // noticed by the state of the buttons.
            if GetForegroundWindow() == window {
                active = true
            } else if active
                || [VK_LBUTTON, VK_RBUTTON]
                    .iter()
                    .any(|b| GetAsyncKeyState(b.0 as i32) < 0)
            {
                let mut p = POINT::default();
                let _ = GetCursorPos(&mut p);
                let (x, y) = ((p.x - at.x) as f32 / scale, (p.y - at.y) as f32 / scale);
                menu.closing |= active || !menu.inside(x, y);
            }
            let dt = now.duration_since(last).as_secs_f32().min(0.05);
            last = now;
            let moves = menu.tick(now, dt);
            if moves || fresh || menu.closing {
                result = show(&painter, &menu);
            }
            if moves {
                // Together with the screen, whatever its frequency is.
                if DwmFlush().is_err() {
                    std::thread::sleep(Duration::from_millis(8));
                }
            } else if !menu.closing {
                let wait = if menu.turn.is_some() { 15 } else { 100 };
                MsgWaitForMultipleObjectsEx(None, wait, QS_ALLINPUT, MWMO_INPUTAVAILABLE);
                last = Instant::now();
            }
        }
        let _ = DestroyWindow(window);
        result
    }
}

static OPEN: AtomicBool = AtomicBool::new(false);
// The icon was pressed with the right button. The rectangle is in the pixels of the screen.
pub fn open(app: &AppHandle, icon: RECT) {
    if OPEN.swap(true, Ordering::AcqRel) {
        return;
    }
    let hub = app.state::<Hub>();
    let roster = hub.roster.borrow().clone();
    let (send, news) = mpsc::channel();
    if let Some((service, user)) = shown(&hub) {
        let send = send.clone();
        tauri::async_runtime::spawn(async move {
            if let Ok(on) = crate::ghost::state(&service, user).await {
                let _ = send.send(News::Ghost(on));
            }
        });
    }
    for (i, row) in roster.list.iter().enumerate() {
        let (Some(service), send) = (hub.service(row.slot), send.clone()) else {
            continue;
        };
        let photo = row.photo;
        tauri::async_runtime::spawn(async move {
            if let Some(data) = crate::media::face(&service, photo).await {
                let _ = send.send(News::Face(i, data));
            }
        });
    }
    let told = Told::new(&roster, crate::alerts::silent(&folders(&hub)));
    let look = LOOK.lock().unwrap().clone();
    let app = app.clone();
    std::thread::spawn(move || {
        let com = unsafe { CoInitializeEx(None, COINIT_APARTMENTTHREADED) };
        if run(icon, told, look, news, |act, told| choose(&app, act, told)).is_err() {
            // The way to the program must not be lost together with its menu.
            tracing::warn!("Could not draw the menu of the icon");
            crate::desktop::show(&app);
        }
        if com.is_ok() {
            unsafe { CoUninitialize() }
        }
        OPEN.store(false, Ordering::Release);
    });
}
// The account in the window, if somebody has entered in it.
fn shown(hub: &Hub) -> Option<(std::sync::Arc<crate::accounts::Service>, i64)> {
    let roster = hub.roster.borrow();
    let row = roster.list.iter().find(|r| r.slot == roster.active)?;
    (row.id != 0).then_some((hub.service(row.slot)?, row.id))
}
// The mouse is over the icon: what the menu says is asked before it is opened.
pub fn near(app: &AppHandle) {
    if let Some((service, user)) = shown(&app.state::<Hub>()) {
        tauri::async_runtime::spawn(async move {
            let _ = crate::ghost::state(&service, user).await;
        });
    }
}
fn folders(hub: &Hub) -> Vec<std::path::PathBuf> {
    hub.all().iter().map(|s| s.dir.clone()).collect()
}
fn choose(app: &AppHandle, act: Act, told: &Told) {
    match act {
        Act::Open => crate::desktop::show(app),
        Act::Alerts => {
            crate::alerts::silence(&folders(&app.state::<Hub>()), !told.muted);
            // The switch in the open settings turns as well.
            crate::desktop::tell(app, "alerts", "")
        }
        Act::Ghost => {
            let Some((service, user)) = shown(&app.state::<Hub>()) else {
                return crate::desktop::show(app);
            };
            let (app, said) = (app.clone(), told.ghost);
            tauri::async_runtime::spawn(async move {
                let result = match said {
                    Some(on) => crate::ghost::set(&service, user, !on).await,
                    // The line has promised nothing, so it is only asked again.
                    None => crate::ghost::state(&service, user).await,
                };
                match result {
                    Ok(_) => crate::desktop::tell(&app, "ghost", ""),
                    Err(_) => {
                        crate::desktop::show(&app);
                        crate::desktop::tell(&app, "trouble", "ghost")
                    }
                }
            });
        }
        Act::Account(i) => {
            let Some(p) = told.people.get(i) else { return };
            if p.here {
                return crate::desktop::show(app);
            }
            let (app, slot) = (app.clone(), p.slot);
            tauri::async_runtime::spawn(async move {
                let hub = app.state::<Hub>();
                match hub.order(|tx| Order::Switch(slot, tx)).await {
                    Ok(_) => crate::accounts::close_viewer(&app),
                    // For example a call is going on: the window tells why.
                    Err(why) => {
                        crate::desktop::show(&app);
                        crate::desktop::tell(&app, "trouble", why)
                    }
                }
            });
        }
        Act::Exit => app.exit(0),
        Act::Accounts => {}
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const WORK: Area = Area {
        x: 0.0,
        y: 0.0,
        w: 1920.0,
        h: 1032.0,
    };
    fn icon(x: f32, y: f32) -> Area {
        Area {
            x,
            y,
            w: 24.0,
            h: 24.0,
        }
    }
    fn within(a: Area, work: Area) -> bool {
        a.x >= work.x
            && a.y >= work.y
            && a.x + a.w <= work.x + work.w
            && a.y + a.h <= work.y + work.h
    }
    fn told(n: usize) -> Told {
        let people = (0..n).map(|i| Person {
            slot: i as u32,
            id: i as i64 + 1,
            name: [
                "Иван Петров",
                "Рабочий",
                "Очень длинное имя, которое не влезает 🐱",
            ][i % 3]
                .into(),
            unread: [0, 7, 1200][i % 3],
            here: i == 0,
        });
        Told {
            muted: false,
            ghost: Some(true),
            people: people.collect(),
        }
    }
    fn menu(n: usize) -> Menu {
        let (main, sub) = place(icon(1700.0, 1044.0), WORK, n);
        Menu::new(told(n), main, sub, false)
    }

    #[test]
    fn it_stands_beside_the_icon_and_never_leaves_the_screen() {
        // The usual taskbar below: over it, near the icon, the list on the free side.
        let (main, sub) = place(icon(1700.0, 1044.0), WORK, 2);
        assert_eq!(main.y + main.h, 1032.0 - AWAY);
        assert!(main.x < 1712.0 && main.x + main.w > 1712.0);
        assert!(sub.x + sub.w < main.x);
        // An icon in the small window of the hidden ones, higher on the screen.
        let (main, _) = place(icon(1600.0, 900.0), WORK, 2);
        assert_eq!(main.y + main.h, 900.0 - AWAY);
        // The taskbar above, on the left and on the right, a second screen on the left, and
        // a small one with ten accounts.
        let shift = |x: f32, y: f32, w: f32, h: f32| Area { x, y, w, h };
        for (at, work, n) in [
            (icon(1700.0, 8.0), shift(0.0, 40.0, 1920.0, 1040.0), 2),
            (icon(10.0, 900.0), shift(60.0, 0.0, 1860.0, 1080.0), 3),
            (icon(1890.0, 900.0), shift(0.0, 0.0, 1860.0, 1080.0), 3),
            (icon(-200.0, 1044.0), shift(-1920.0, 0.0, 1920.0, 1032.0), 1),
            (icon(1340.0, 580.0), shift(0.0, 0.0, 1366.0, 576.0), 10),
            (icon(1900.0, 1044.0), WORK, 10),
            (icon(4.0, 1044.0), WORK, 10),
            (icon(288.0, 1000.0), shift(0.0, 0.0, 600.0, 980.0), 2),
            // 1366 by 768 with everything twice as large.
            (icon(600.0, 350.0), shift(0.0, 0.0, 683.0, 344.0), 10),
        ] {
            let (main, sub) = place(at, work, n);
            // The last account can be pressed as well.
            let m = Menu::new(told(n), main, sub, false);
            let last = m.row(Act::Account(n - 1));
            assert!(within(last, sub), "{last:?} {sub:?}");
            assert!(
                within(main, work) && within(sub, work),
                "{at:?} {main:?} {sub:?}"
            );
            let apart = sub.x + sub.w <= main.x || main.x + main.w <= sub.x;
            assert!(apart, "{main:?} {sub:?}");
        }
    }
    #[test]
    fn the_list_of_accounts_waits_for_the_cursor() {
        let mut m = menu(3);
        let start = Instant::now();
        let at = |ms: u64| start + Duration::from_millis(ms);
        let mid = |a: Area| (a.x + a.w / 2.0, a.y + a.h / 2.0);
        let go = |m: &mut Menu, act: Act, ms: u64| {
            let (x, y) = mid(m.row(act));
            m.point(x, y, at(ms));
        };
        go(&mut m, Act::Accounts, 0);
        m.tick(at(50), 0.016);
        assert!(!m.wide);
        m.tick(at(120), 0.016);
        assert!(m.wide);
        // The gap on the way to the list does not close it, and neither does a short look
        // at another line.
        m.point(m.main.x - 2.0, m.main.y + 90.0, at(150));
        assert_eq!(m.hover, Some(Act::Accounts));
        go(&mut m, Act::Exit, 200);
        go(&mut m, Act::Account(1), 300);
        m.tick(at(900), 0.016);
        assert!(m.wide && m.hover == Some(Act::Account(1)));
        go(&mut m, Act::Open, 1000);
        m.tick(at(1100), 0.016);
        assert!(m.wide);
        m.tick(at(1300), 0.016);
        assert!(!m.wide);
        // What is folded cannot be pressed.
        let (x, y) = mid(m.row(Act::Account(1)));
        assert_eq!(m.find(x, y), None);
        assert!(!m.inside(x, y));
    }
    #[test]
    fn it_is_led_by_the_keyboard_and_goes_away() {
        let mut m = menu(2);
        for _ in 0..4 {
            assert_eq!(m.key(VK_DOWN), None);
        }
        assert_eq!(m.hover, Some(Act::Accounts));
        assert_eq!(m.key(VK_RIGHT), None);
        assert!(m.wide && m.hover == Some(Act::Account(0)));
        m.key(VK_DOWN);
        assert_eq!(m.key(VK_RETURN), Some(Act::Account(1)));
        assert!(m.closing);
        let mut m = menu(2);
        m.key(VK_UP);
        assert_eq!(m.key(VK_RETURN), Some(Act::Exit));
        let mut m = menu(2);
        assert_eq!(m.press(Act::Accounts), None);
        assert!(m.wide && !m.closing);
        let now = Instant::now();
        for _ in 0..90 {
            m.tick(now, 0.016);
        }
        assert_eq!((m.shown, m.opened), (1.0, 1.0));
        assert!(!m.tick(now, 0.016), "nothing moves when it is open");
        m.key(VK_ESCAPE);
        let mut frames = 0;
        while !m.gone() {
            m.tick(now, 0.016);
            frames += 1;
        }
        assert!((5..30).contains(&frames), "{frames}");
        // Without movements it is there and gone at once.
        let mut m = menu(2);
        m.still = true;
        m.tick(now, 0.016);
        assert_eq!(m.shown, 1.0);
        m.closing = true;
        m.tick(now, 0.016);
        assert!(m.gone());
    }
    // Draws the menu into memory. With TRAY_SHOT=<folder> the pictures are kept there.
    #[test]
    fn it_is_drawn_with_the_own_font() {
        let folder = std::env::var("TRAY_SHOT").ok();
        // A folder with the file "language": the same pictures in another language.
        if let Ok(profile) = std::env::var("TRAY_PROFILE") {
            crate::words::start(std::path::Path::new(&profile));
        }
        let light = Look {
            menu: [1.0; 4],
            text: [0.051, 0.067, 0.086, 1.0],
            dim: [0.482, 0.525, 0.569, 1.0],
            line: [0.078, 0.137, 0.196, 0.09],
            press: [0.235, 0.314, 0.392, 0.09],
            glass: false,
            square: true,
            ..PLAIN
        };
        for (name, look, scale) in [("dark", PLAIN, 1.0), ("light", light, 1.5)] {
            let (main, sub) = place(icon(1700.0, 1044.0), WORK, 3);
            let all = main.join(&sub).wider(SHADE);
            let inner = |a: Area| Area {
                x: a.x - all.x,
                y: a.y - all.y,
                ..a
            };
            let mut m = Menu::new(told(3), inner(main), inner(sub), true);
            let size = ((all.w * scale) as i32, (all.h * scale) as i32);
            let mut painter = Painter::new(size, scale, look, None).unwrap();
            m.press(Act::Accounts);
            m.hover = Some(Act::Account(1));
            m.tick(Instant::now(), 1.0);
            painter.draw(&m).unwrap();
            let spot = |p: &mut Painter, a: Area| {
                let x = ((a.x + a.w / 2.0) * scale) as usize;
                let y = ((a.y + 3.0) * scale) as usize;
                let i = (y * size.0 as usize + x) * 4;
                p.sheet.data()[i..i + 4].to_vec()
            };
            // Both plates are there, and beside them nothing covers the screen.
            for a in [m.main, m.sub] {
                assert_eq!(spot(&mut painter, a)[3], 255);
            }
            assert_eq!(painter.sheet.data()[3], 0);
            if let Some(folder) = &folder {
                save(&mut painter.sheet, &format!("{folder}/tray-{name}.bmp"));
            }
        }
        unsafe {
            let make: IDWriteFactory5 = DWriteCreateFactory(DWRITE_FACTORY_TYPE_SHARED).unwrap();
            let mut loaders = Loaders::default();
            for file in INTER {
                let fonts = collection(&make, file, &mut loaders).unwrap();
                let (mut at, mut known) = (0, Default::default());
                fonts
                    .FindFamilyName(w!("Inter"), &mut at, &mut known)
                    .unwrap();
                assert!(known.as_bool());
            }
            fallback(&make, &mut loaders, None).unwrap();
        }
    }
    // The signs of Windows are plain or of another colour, this one is the tile of scripts/signs.
    #[test]
    fn a_name_has_the_emoji_of_the_page() {
        let font = Path::new("../src/assets/emoji.ttf");
        let mut painter = Painter::new((240, 40), 1.0, PLAIN, None).unwrap();
        let mut red = |name: &str, fonts: Option<&Path>| unsafe {
            painter.fonts = Fonts::new(fonts).unwrap();
            painter.target.BeginDraw();
            painter.target.Clear(Some(&colour([0.0; 4], 1.0)));
            let at = Area {
                x: 0.0,
                y: 0.0,
                w: 240.0,
                h: 40.0,
            };
            painter
                .words(name, &painter.fonts.name, at, [1.0; 4], 1.0)
                .unwrap();
            painter.target.EndDraw(None, None).unwrap();
            if let (Ok(folder), Some(_)) = (std::env::var("TRAY_SHOT"), fonts) {
                save(&mut painter.sheet, &format!("{folder}/tray-emoji.bmp"));
            }
            let dots = painter.sheet.data().chunks_exact(4);
            dots.filter(|p| p[2] > 200 && p[1] < 140 && p[0] < 170 && p[3] == 255)
                .count()
        };
        // A file that is no font, or is not there, leaves the menu as it was.
        for none in [None, Some(Path::new("Cargo.toml")), Some(Path::new("none"))] {
            assert!(red("Имя ♀ ★", none) < 20);
        }
        assert!(red("Имя ♀ ★", Some(font)) > 80);
        // For the eyes, with TRAY_SHOT.
        red("Имя ♀ 🐱👍🏽🇷🇺👨‍👩‍👧❤️ ★ 1️⃣", Some(font));
    }
    // Over a grey ground, as an old plain picture that every program opens.
    fn save(sheet: &mut Sheet, file: &str) {
        let (w, h) = sheet.size;
        let data: Vec<u8> = sheet
            .data()
            .chunks_exact(4)
            .flat_map(|p| {
                let on = |c: u8| (c as u32 + 120 * (255 - p[3] as u32) / 255).min(255) as u8;
                [on(p[0]), on(p[1]), on(p[2]), 255]
            })
            .collect();
        let mut out = b"BM".to_vec();
        for n in [54 + data.len() as u32, 0, 54, 40, w as u32, -h as u32] {
            out.extend(n.to_le_bytes());
        }
        out.extend([1, 0, 32, 0]);
        out.extend([0; 24]);
        out.extend(data);
        std::fs::write(file, out).unwrap();
    }
    // Opens the real menu over the taskbar for a moment, with invented people.
    #[test]
    #[ignore]
    fn it_opens_on_the_screen() {
        let place = RECT {
            left: 1500,
            top: 1050,
            right: 1524,
            bottom: 1074,
        };
        let (_send, news) = mpsc::channel();
        let guide = std::thread::spawn(|| unsafe {
            std::thread::sleep(Duration::from_millis(500));
            let window = FindWindowW(CLASS, None).unwrap();
            let press = |key: VIRTUAL_KEY| {
                let _ = PostMessageW(Some(window), WM_KEYDOWN, WPARAM(key.0 as usize), LPARAM(0));
                std::thread::sleep(Duration::from_millis(350));
            };
            [VK_DOWN, VK_DOWN, VK_DOWN, VK_RIGHT, VK_ESCAPE]
                .into_iter()
                .for_each(press);
        });
        let start = Instant::now();
        run(place, told(3), PLAIN, news, |_, _| {
            panic!("nothing was pressed")
        })
        .unwrap();
        println!("{:?}", start.elapsed());
        guide.join().unwrap();
    }
}

// The ready files of a release on a computer that has never seen the program.
//   node scripts/fresh.mjs <folder with the files> [folder of an earlier release]
// First the new version is installed and has to greet, ask for the phone number and get a QR
// code from Telegram: so the numbers of the program are inside and are accepted. With an
// earlier release that one is installed and has to become the new version by itself, from
// GitHub, and to keep the folder of its user. Then the new installer comes over it.
// GitHub Actions runs the installer. Anywhere else the archive is unpacked into a temporary
// folder, and it has to be a build with a name of its own (APP_COPY, see desktop.rs): the one
// that is released would close the way to the program of the person who sits there.
import assert from "node:assert/strict"
import { execFileSync, spawn } from "node:child_process"
import { createHash } from "node:crypto"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { chromium } from "playwright-core"

const [made, earlier] = process.argv.slice(2)
const clean = !!process.env.GITHUB_ACTIONS
const PORT = 9345
const wait = (ms) => new Promise((done) => setTimeout(done, ms))
const sum = (file) =>
  createHash("sha256").update(fs.readFileSync(file)).digest("hex")
const copy = process.env.APP_COPY
assert.ok(clean || copy, "Не на GitHub нужна сборка с APP_COPY")
let exe
// Windows does not let anybody write into a program that is running.
function running() {
  if (!exe || !fs.existsSync(exe)) return false
  try {
    fs.closeSync(fs.openSync(exe, "r+"))
    return false
  } catch {
    return true
  }
}
async function until(what, check, seconds = 60) {
  for (const end = Date.now() + seconds * 1000; Date.now() < end;) {
    const found = await Promise.resolve(check()).catch(() => null)
    if (found) return found
    await wait(300)
  }
  throw Error("Не дождались: " + what)
}
const one = (dir, sign) => {
  const found = fs.readdirSync(dir).filter((f) => sign.test(f))
  assert.equal(found.length, 1, `${sign} в ${dir}`)
  return path.join(dir, found[0])
}
// Before 0.8.0 the program, its archive and the folder of its user had another name. The
// archive with that name is there only for the copies that look for it.
const archive = (dir) =>
  one(
    dir,
    fs.readdirSync(dir).some((f) => /^Potsangram-.*x64\.zip$/.test(f))
      ? /^Potsangram-.*x64\.zip$/
      : /^Patsangram-.*x64\.zip$/,
  )
const PROGRAMS = ["Potsangram.exe", "Rustgram.exe"]
const unpack = (zip, to) => {
  fs.mkdirSync(to, { recursive: true })
  execFileSync("C:\\Windows\\System32\\tar.exe", ["-xf", zip, "-C", to])
}

const root = fs.mkdtempSync(path.join(os.tmpdir(), "fresh-"))
// Windows finds the folders of a user by this name, so this one is empty.
const user = clean ? process.env.USERPROFILE : path.join(root, "user")
const local = path.join(user, "AppData", "Local")
fs.mkdirSync(path.join(user, "Desktop"), { recursive: true })
fs.mkdirSync(local, { recursive: true })
const env = {
  ...process.env,
  USERPROFILE: user,
  LOCALAPPDATA: local,
  APPDATA: path.join(user, "AppData", "Roaming"),
  WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${PORT}`,
}
// The machines of GitHub run everything as an administrator, and then the browser inside of
// the program does not listen to the variable above, only to the rules of the computer.
if (clean)
  for (const name of PROGRAMS)
    execFileSync("reg", [
      "add",
      "HKLM\\SOFTWARE\\Policies\\Microsoft\\Edge\\WebView2\\AdditionalBrowserArguments",
      ...["/v", name, "/t", "REG_SZ", "/f"],
      ...["/d", `--remote-debugging-port=${PORT}`],
    ])
// Among the programs of GitHub there are copies of our libraries, and Windows would take one of
// them instead of a broken own one. People have nothing of the kind.
for (const name of Object.keys(env)) if (/^path$/i.test(name)) delete env[name]
env.Path = "C:\\Windows\\System32;C:\\Windows"
for (const name of Object.keys(env))
  if (/^(TELEGRAM|UPDATE_REPO|GITHUB|GH_)/.test(name)) delete env[name]
const profile = path.join(local, copy ?? "dev.potsangram.desktop")
const former = path.join(local, copy ?? "dev.rustgram.desktop")

// For which processor a program or a library is made: 0x8664 is x64.
function kind(file) {
  const data = fs.readFileSync(file)
  return data.readUInt16LE(data.readUInt32LE(0x3c) + 4)
}
function install(dir) {
  let homes = [path.join(root, "program")]
  if (clean) {
    execFileSync(one(dir, /-x64\.exe$/), ["/S"], { env, timeout: 180_000 })
    const home = path.join(local, "Programs")
    homes = fs.readdirSync(home).map((name) => path.join(home, name))
  } else {
    fs.rmSync(homes[0], { recursive: true, force: true })
    unpack(archive(dir), homes[0])
  }
  const found = homes
    .flatMap((home) => PROGRAMS.map((name) => path.join(home, name)))
    .filter((file) => fs.existsSync(file))
  assert.equal(found.length, 1, "Программа установлена один раз")
  for (const file of fs.readdirSync(path.dirname(found[0])))
    if (/\.(exe|dll)$/i.test(file) && file !== "uninstall.exe")
      assert.equal(kind(path.join(path.dirname(found[0]), file)), 0x8664, file)
  return found[0]
}
// The program goes, what belongs to its user stays. Then that goes too: the next copy begins
// on a clean computer again.
async function uninstall(exe) {
  const home = path.dirname(exe)
  if (clean) {
    execFileSync(path.join(home, "uninstall.exe"), ["/S"], { env })
    await until("удаление программы", () => !fs.existsSync(home))
  }
  assert.ok(fs.existsSync(profile), "Данные остались")
  fs.rmSync(profile, { recursive: true, force: true, maxRetries: 20 })
}
let browser
async function page() {
  return until("окно программы", async () => {
    if (!browser?.isConnected())
      browser = await chromium.connectOverCDP("http://127.0.0.1:" + PORT)
    const all = browser.contexts().flatMap((c) => c.pages())
    for (const p of all)
      if (
        await p
          .locator("main")
          .count()
          .catch(() => 0)
      )
        return p
  })
}
const launch = (exe) =>
  spawn(exe, [], { env, detached: true, stdio: "ignore" }).unref()
async function quit(exe) {
  execFileSync(exe, ["--exit"], { env })
  await until("закрытие", () => !running(), 30)
  await browser?.close().catch(() => {})
  browser = undefined
}
// A new profile speaks the language of Windows, on GitHub that is English. Versions before
// 0.9.3 know only Russian.
const words = JSON.parse(
  fs.readFileSync(new URL("../words/en.json", import.meta.url), "utf8"),
)
const told = async (p, text) =>
  (await p.evaluate(() => window.words)) === "en" ? words[text] : text
const title = async (p, text) => {
  await p.locator("h1").first().waitFor({ timeout: 60_000 })
  const hasText = await told(p, text)
  await p.locator("h1", { hasText }).waitFor({ timeout: 60_000 })
}
const button = async (p, text) =>
  p.getByRole("button", { name: await told(p, text) })
const say = (text) => console.log("ok  " + text)

// A picture of the screen where nothing secret can be: before any code or number.
async function shot(p, name) {
  if (!process.env.SHOTS) return
  fs.mkdirSync(process.env.SHOTS, { recursive: true })
  await p.screenshot({ path: path.join(process.env.SHOTS, name + ".png") })
}
async function greeted(p) {
  await title(p, "Ну, здарова")
  await shot(p, "1-welcome")
  await (await button(p, "Начать общение")).click()
}
async function number(p) {
  await title(p, "Ваш номер телефона")
  const said = await p.locator("main").innerText()
  assert.doesNotMatch(said, /API|my\.telegram\.org/)
}

// How many windows of the program Windows itself shows. A page does not notice that its window was
// hidden, and one that stays there unseen would take every press on the screen.
function windows() {
  const code = `
    $ErrorActionPreference = "Stop"
    Add-Type 'using System; using System.Runtime.InteropServices; public class Seen {
      delegate bool Each(IntPtr w, IntPtr l);
      [DllImport("user32.dll")] static extern bool EnumWindows(Each e, IntPtr l);
      [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr w);
      [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr w, out uint id);
      [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr w, int[] r);
      public static int Of(uint own) {
        int n = 0;
        EnumWindows((w, l) => {
          uint id; int[] r = new int[4];
          GetWindowThreadProcessId(w, out id);
          if (id == own && IsWindowVisible(w) && GetWindowRect(w, r) && r[2] - r[0] > 100 && r[3] - r[1] > 100) n++;
          return true;
        }, IntPtr.Zero);
        return n;
      }
    }'
    $sum = 0
    Get-Process | Where-Object { $_.Path -eq $env:SEEN } | ForEach-Object { $sum += [Seen]::Of($_.Id) }
    $sum`
  const shell = "C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe"
  const said = execFileSync(shell, ["-NoProfile", "-Command", code], {
    // The newer PowerShell of GitHub would send this one to the modules of its own.
    env: { ...process.env, SEEN: exe, PSModulePath: undefined },
    encoding: "utf8",
  })
  return Number(said.trim())
}

// The photo window is a page of its own and gets from the program what it has to show. The photo
// is made up, so it cannot be loaded, and the window has to say that.
// Between two photos the window is not gone: it hides with nothing in it and waits for the next
// one, so the second goes into a page that is already there. It has to be as large as it was asked
// for every time: in 0.9.3 only the first one filled the screen, and the button said all of them did.
async function photo(p, sign, full, was) {
  const key = sign.repeat(16)
  const file = {
    ...{ key, kind: "photo", name: "", size: 1, width: 400, height: 300 },
    ...{ ready: false, progress: null, failed: false, locked: false },
  }
  const title = "Проверка " + sign
  const album = { chat: 0, shots: [{ file, title, date: 1 }] }
  await p.evaluate(
    (all) =>
      window.__TAURI_INTERNALS__.invoke("viewer", all, {
        headers: { account: "0" },
      }),
    { key, album, full, secret: false },
  )
  const view = await until("окно фото", () => {
    const all = browser.contexts().flatMap((c) => c.pages())
    return all.find((v) => /#view=[0-9a-f]{32}&/.test(v.url()))
  })
  if (was) assert.equal(view, was, "Окно фото то же самое")
  await view.locator(".viewer", { hasText: title }).waitFor()
  const hasText = await told(view, "Фото")
  await view.locator(".viewer-who b", { hasText }).waitFor()
  await (await button(view, "Повторить")).waitFor()
  // Playwright considers a fully transparent element visible. WebView2 can
  // still discard input then. Press once on the first visible frame.
  await view.waitForFunction(() => {
    const frame = document.querySelector(".viewer")
    return frame && Number(getComputedStyle(frame).opacity) > 0
  })
  assert.equal(windows(), 2, "Окно фото видно рядом с главным")
  await until(full ? "фото во весь экран" : "фото в малом окне", () =>
    view.evaluate((full) => {
      const whole = outerWidth === screen.width && outerHeight === screen.height
      const said = !!document.querySelector(".viewer[data-full]")
      return whole === full && said === full
    }, full),
  )
  await (await button(view, "Закрыть")).click()
  await until("закрытие окна фото", () =>
    view.evaluate(() => !document.querySelector(".viewer") && !window.album),
  )
  await until("окно фото спрятано", () => windows() === 1, 20)
  return view
}

try {
  assert.ok(!fs.existsSync(profile), "Профиля ещё нет")
  exe = install(made)
  assert.equal(path.basename(exe), "Potsangram.exe")
  launch(exe)
  let p = await page()
  if (clean) assert.equal(await p.evaluate(() => window.words), "en")
  await greeted(p)
  await number(p)
  await shot(p, "2-phone")
  say("приветствие, потом номер телефона, ключей никто не просит")
  const first = await photo(p, "ab", true)
  await photo(p, "cd", true, first)
  await photo(p, "ef", false, first)
  say("окно фото показывает одно за другим и всякий раз нужного размера")
  if (process.env.NO_TELEGRAM) say("ответ Telegram не проверялся")
  else {
    await (await button(p, "Войти по QR-коду")).click()
    const answer = p.locator(".login-qr, .login-error:not(.none)")
    await answer.first().waitFor({ timeout: 60_000 })
    const error = p.locator(".login-error:not(.none)")
    assert.equal(
      (await error.count()) ? await error.innerText() : "",
      "",
      "Telegram принял ключи программы",
    )
    await title(p, "Вход по QR-коду")
    say("Telegram принял ключи и прислал QR-код")
  }
  // The pictures of the emoji are not in the release, the program takes them by itself.
  const fonts = () => {
    const place = path.join(profile, "emoji")
    return fs.existsSync(place) ? fs.readdirSync(place) : []
  }
  await until("шрифт эмодзи", () => fonts().length)
  if (!clean && fonts()[0].startsWith("own-"))
    say("эта сборка в сеть за картинками эмодзи не ходит")
  else {
    // First those with few colours, then the whole ones instead of them.
    await until(
      "картинки эмодзи",
      () => fonts().length === 1 && fonts()[0].startsWith("22f08351-"),
      240,
    )
    await until("новые эмодзи на странице", () =>
      p.evaluate(
        () =>
          [...document.fonts].filter((f) =>
            /Potsangram (Emoji|Keycaps)/.test(f.family),
          ).length === 4,
      ),
    )
    // The next start has them from the first moment: the page gets the long font at once.
    await quit(exe)
    launch(exe)
    p = await page()
    await until("те же эмодзи после запуска", () =>
      p.evaluate(async () => {
        await document.fonts.load("20px 'Potsangram Emoji'", "🙂")
        return performance
          .getEntriesByType("resource")
          .some((e) => /emoji-.*ttf$/.test(e.name) && e.decodedBodySize > 15e6)
      }),
    )
    say("картинки эмодзи скачаны, стоят на странице и остались после запуска")
  }
  assert.ok(copy || !fs.existsSync(former), "Папка с прежним именем не нужна")
  await quit(exe)

  if (earlier) {
    await uninstall(exe)
    const wanted = path.join(root, "wanted")
    unpack(archive(made), wanted)
    exe = install(earlier)
    const old = sum(exe)
    const next = sum(path.join(wanted, "Potsangram.exe"))
    assert.notEqual(old, next)
    launch(exe)
    p = await page()
    await greeted(p)
    // Something of the user: it has to live through the update.
    await p.evaluate(() => localStorage.setItem("fresh", "kept"))
    const home = fs.existsSync(former) ? former : profile
    fs.writeFileSync(path.join(home, "kept.txt"), "kept")
    await p.evaluate(() => (window.former = true))
    const renew = p.locator("button.update")
    const seen = await renew.waitFor({ timeout: 40_000 }).then(
      () => true,
      () => false,
    )
    if (seen) {
      await renew.click()
      await p.locator("dialog.news .news-go").click()
      say("кнопка «Обновить» появилась и нажата")
    } else {
      // Until 0.7.2 the button was only beside the chats, behind it are the same commands.
      const found = await p.evaluate(() =>
        window.__TAURI_INTERNALS__.invoke("release"),
      )
      assert.ok(found?.version, "GitHub предлагает новую версию")
      await p.evaluate(async () => {
        const { invoke, transformCallback } = window.__TAURI_INTERNALS__
        const progress = "__CHANNEL__:" + transformCallback(() => {})
        await invoke("fetch_release", { progress })
        void invoke("update")
      })
      say(`найдена и скачана ${found.version}, кнопки на входе ещё не было`)
    }
    await until("замена программы", () => sum(exe) === next, 180)
    await browser?.close().catch(() => {})
    browser = undefined
    // The files are new already while the former program is still closing. Its page answers till
    // the end, and is not the one that is meant.
    p = await until("окно новой версии", async () => {
      const now = await page()
      if (!(await now.evaluate(() => window.former))) return now
      await browser.close()
    })
    const kept = async () => {
      await number(p)
      const seen = await p.evaluate(() => localStorage.getItem("fresh"))
      const there = fs.readFileSync(path.join(home, "kept.txt"), "utf8")
      assert.deepEqual([seen, there], ["kept", "kept"])
      assert.ok(home === profile || !fs.existsSync(profile), "Папка одна")
    }
    await kept()
    // Longer than the program waits before it asks GitHub.
    await wait(14_000)
    assert.equal(await p.locator("button.update").count(), 0)
    assert.ok(!fs.existsSync(path.join(path.dirname(exe), "update")))
    await shot(p, "3-updated")
    say("прежняя версия обновилась сама, данные на месте, кнопка исчезла")
    await quit(exe)
    exe = install(made)
    assert.equal(path.basename(exe), "Potsangram.exe")
    launch(exe)
    p = await page()
    await kept()
    say("новая установка поверх прежней: имя новое, данные на месте")
    await quit(exe)
  }
} finally {
  if (running()) execFileSync(exe, ["--exit"], { env })
  await browser?.close().catch(() => {})
  await wait(1500)
  // The browser inside of the program lets its files go a moment later.
  if (!clean) fs.rmSync(root, { recursive: true, force: true, maxRetries: 20 })
}

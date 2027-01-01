import { invoke as call } from "@tauri-apps/api/core"
import { useSyncExternalStore } from "react"
import { flushSync } from "react-dom"
import type { View } from "./auth"
import { account, enter } from "./ipc"
import { own, prune, settings } from "./settings"

export type Row = {
  slot: number
  // The user, 0 until it is known.
  id: number
  name: string
  photo: number
  step: View["step"]
  unread: number
}
type Roster = { revision: number; active: number; list: Row[] }
// `shown` is null for the moment between two accounts.
type State = { list: Row[]; shown: number | null }

let state: State = { list: [], shown: null }
const listeners = new Set<() => void>()
function set(patch: Partial<State>) {
  state = { ...state, ...patch }
  listeners.forEach((f) => f())
}
const watch = (f: () => void) => {
  listeners.add(f)
  return () => void listeners.delete(f)
}
// Whether the list in the menu is folded. The same for all accounts, as the menu is one.
const FOLD = "potsangram.accounts"
export function folded() {
  try {
    return localStorage.getItem(FOLD) === "folded"
  } catch {
    return false
  }
}
export function keepFolded(yes: boolean) {
  try {
    if (yes) localStorage.setItem(FOLD, "folded")
    else localStorage.removeItem(FOLD)
  } catch {}
}

export const useAccounts = () => useSyncExternalStore(watch, () => state)

// One person in one slot, from the entrance to the exit. The slot may be taken by somebody else
// later, and nothing of the former one may be left for them.
type Session = { ended: boolean; person: number; entered: boolean }
const sessions = new Map<number, Session>()
export const session = () => sessions.get(account())!
// The number is 0 while the program connects again: that is no exit.
function sit(rows: Roster["list"]) {
  let replaced = false
  for (const [slot, old] of sessions) {
    const row = rows.find((a) => a.slot === slot)
    const out =
      old.entered &&
      (row?.step === "phone" || row?.step === "qr" || row?.step === "setup")
    const other = !!old.person && !!row?.id && row.id !== old.person
    if (row && !out && !other) continue
    old.ended = true
    sessions.delete(slot)
    if (slot === state.shown) replaced = true
  }
  for (const { slot, id, step } of rows) {
    const now = sessions.get(slot) ?? {
      ended: false,
      person: 0,
      entered: false,
    }
    if (id) now.person = id
    if (step === "ready") now.entered = true
    sessions.set(slot, now)
  }
  return replaced
}

// The new account is drawn behind the picture of the old one, and then they change places.
let drawn = () => {}
export const arrived = () => drawn()
async function swap(next: number) {
  const root = document.documentElement
  const change = () => {
    // The old page goes first: what it saves on its way out belongs to the old account.
    flushSync(() => set({ shown: null }))
    delete root.dataset.moving
    enter(next)
    const ready = new Promise<void>((done) => {
      drawn = done
      setTimeout(done, 500)
    })
    flushSync(() => set({ shown: next }))
    return ready
  }
  if (
    state.shown === null ||
    state.shown === next ||
    document.hidden ||
    !settings().animations ||
    !document.startViewTransition
  )
    return void change()
  // The words of the old one go to the end first, then the new ones come: at no moment do two
  // lists of chats lie one over the other. The wallpaper and the glass stay as they are.
  root.dataset.moving = ""
  await new Promise((done) => setTimeout(done, 130))
  // The first picture of the program is only for its start, between two accounts it would flash.
  root.dataset.swap = ""
  const turn = document.startViewTransition(change)
  void turn.finished.catch(() => {}).finally(() => delete root.dataset.swap)
  await turn.updateCallbackDone.catch(() => {})
}
// The program decides which account is shown: it can also change by itself, when one of
// them is logged out from another device.
export function observe() {
  let live = true
  void (async () => {
    let after: number | null = null
    while (live) {
      const next: Roster = await call("roster", { after })
      if (!live) return
      after = next.revision
      const replaced = sit(next.list)
      set({ list: next.list })
      if (state.shown !== next.active || replaced) await swap(next.active)
      prune(next.list.map((a) => a.slot))
      own(next.list.find((a) => a.slot === account())?.id ?? 0)
    }
  })().catch(() => {})
  return () => {
    live = false
  }
}

const reasons: Record<string, string> = {
  // From the menu near the clock, see traymenu.rs.
  ghost: "Не удалось переключить невидимку. Попробуйте ещё раз.",
  call: "Сначала закончите звонок.",
  many: "Больше десяти аккаунтов добавить нельзя.",
  storage: "Не удалось сохранить данные нового аккаунта на диск.",
  last: "Это единственный аккаунт, убрать его нельзя.",
  busy: "Аккаунт ещё подключается. Попробуйте через несколько секунд.",
  gone: "Список аккаунтов изменился. Попробуйте ещё раз.",
}
export const whyNot = (e: unknown) =>
  reasons[String(e)] ?? "Не удалось сменить аккаунт. Попробуйте ещё раз."
const ask = (cmd: string, args?: { slot: number } | { order: number[] }) =>
  call<number>(cmd, args).catch((e) => {
    throw whyNot(e)
  })
export const switchTo = (slot: number) => ask("account_switch", { slot })
export const addAccount = () => ask("account_add")
// Only an account that is not entered yet.
export const dropAccount = (slot: number) => ask("account_drop", { slot })
// Any other, not only the one that is shown.
export const leaveAccount = (slot: number) => ask("account_leave", { slot })
export const arrange = (order: number[]) => ask("account_arrange", { order })

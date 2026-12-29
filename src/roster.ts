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

// The new account is drawn behind the picture of the old one, and then they change places.
let drawn = () => {}
export const arrived = () => drawn()
async function swap(next: number) {
  const change = () => {
    // The old page goes first: what it saves on its way out belongs to the old account.
    flushSync(() => set({ shown: null }))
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
    document.hidden ||
    !settings().animations ||
    !document.startViewTransition
  )
    return void change()
  await document.startViewTransition(change).updateCallbackDone.catch(() => {})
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
      set({ list: next.list })
      if (state.shown !== next.active) await swap(next.active)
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

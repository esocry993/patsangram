import { invoke as call, type InvokeArgs } from "@tauri-apps/api/core"

// Several accounts may be entered, the page shows one of them. Every request names the
// account it is meant for: a late one must not write from another one. See accounts.rs.
const KEY = "potsangram.account"
function first() {
  // The photo window belongs to the account it was opened from.
  const own = /[#&]account=(\d+)/.exec(globalThis.location?.hash ?? "")
  if (own) return Number(own[1])
  try {
    return Number(localStorage.getItem(KEY)) || 0
  } catch {
    return 0
  }
}
let slot = first()
// Grows with every change, so that an answer knows whether anybody still waits for it.
let epoch = 0
export const account = () => slot

export const invokeFor = <T>(
  account: number,
  cmd: string,
  args?: InvokeArgs,
  headers?: Record<string, string>,
) => call<T>(cmd, args, { headers: { ...headers, account: String(account) } })

// An answer for the account that was left never comes: what asked for it is gone.
const never = new Promise<never>(() => {})
export async function invoke<T>(cmd: string, args?: InvokeArgs): Promise<T> {
  const mine = epoch
  try {
    const answer = await invokeFor<T>(slot, cmd, args)
    return mine === epoch ? answer : await never
  } catch (error) {
    if (mine !== epoch) await never
    throw error
  }
}

// What the modules remember about the account that is left.
const forgetting: (() => void)[] = []
export const onLeave = (forget: () => void) => void forgetting.push(forget)
// Only roster.ts calls this, when nothing of the old account is on the page.
export function enter(next: number) {
  slot = next
  epoch++
  try {
    localStorage.setItem(KEY, String(next))
  } catch {}
  forgetting.forEach((forget) => forget())
}

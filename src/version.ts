import { version as inner } from "../package.json"

// How a version is called. Programs, packages and the updater of every copy that is already out
// compare three numbers, so a small update keeps its fourth one inside the third:
// 0.9.2.1 is 0.9.201, 0.9.3 is 0.9.300. What is below a hundred is from before that.
export function called(version: string) {
  const [, whole, patch] = /^(\d+\.\d+)\.(\d{3,})$/.exec(version) ?? []
  if (!patch) return version
  const small = Number(patch) % 100
  return whole + "." + Math.floor(Number(patch) / 100) + (small ? "." + small : "")
}
export const version = called(inner)

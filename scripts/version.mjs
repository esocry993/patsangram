// node scripts/version.mjs 0.9.201 prints 0.9.2.1
// How a version is called. Programs, packages and the updater of every copy that is already out
// compare three numbers, so a small update keeps its fourth one inside the third:
// 0.9.2.1 is 0.9.201, 0.9.3 is 0.9.300. What is below a hundred is from before that.
// The same is written in src/version.ts and src-tauri/src/releases.rs.
export function called(version) {
  const [, whole, patch] = /^(\d+\.\d+)\.(\d{3,})$/.exec(version) ?? []
  if (!patch) return version
  const small = Number(patch) % 100
  return whole + "." + Math.floor(Number(patch) / 100) + (small ? "." + small : "")
}

if (process.argv[1]?.endsWith("version.mjs")) console.log(called((process.argv[2] ?? "").replace(/^v/, "")))

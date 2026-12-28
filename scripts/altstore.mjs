// The source for AltStore and SideStore: node scripts/altstore.mjs <ipa> <result>
// It lies in every release, so its address never changes:
//   https://github.com/<owner>/<name>/releases/latest/download/altstore.json
import { readFileSync, statSync, writeFileSync } from "node:fs"

const [, , ipa, result] = process.argv
const read = (path) => readFileSync(new URL("../" + path, import.meta.url), "utf8")
const repo = process.env.UPDATE_REPO || "owner/patsangram"
const { version } = JSON.parse(read("package.json"))
const plist = read("ios/Info.plist")
const value = (key) => new RegExp(`<key>${key}</key>\\s*<string>([^<]*)</string>`).exec(plist)[1]
const notes = read("CHANGELOG.md")
  .split(/^## /m)
  .find((part) => part.split(/\r?\n/)[0].trim() === version)
const files = `https://github.com/${repo}/releases/download/v${version}`
const raw = `https://raw.githubusercontent.com/${repo}/v${version}/docs/images`
const about =
  "Неофициальный клиент Telegram. Удалённые собеседником сообщения остаются в чате, вместе с фото и голосовыми. Всё хранится только на телефоне: своего сервера и телеметрии нет.\n\nНужны свои API ID и API hash с my.telegram.org. Пока программа закрыта, сообщения и уведомления не приходят: iOS разрешает это только программам из App Store."
writeFileSync(
  result,
  JSON.stringify(
    {
      name: value("CFBundleDisplayName"),
      subtitle: "Неофициальный клиент Telegram",
      description: about,
      iconURL: raw + "/icon.png",
      website: `https://github.com/${repo}`,
      tintColor: "#2F6EA5",
      apps: [
        {
          name: value("CFBundleDisplayName"),
          bundleIdentifier: value("CFBundleIdentifier"),
          developerName: "Patsangram",
          subtitle: "Удалённые сообщения остаются",
          localizedDescription: about,
          iconURL: raw + "/icon.png",
          tintColor: "#2F6EA5",
          category: "social",
          screenshots: ["chat", "list", "menu", "photo"].map((name) => `${raw}/iphone-${name}.png`),
          versions: [
            {
              version,
              buildVersion: version,
              date: new Date().toISOString(),
              localizedDescription: (notes ?? "").split(/\r?\n/).slice(1).join("\n").trim(),
              downloadURL: `${files}/${ipa.split("/").pop()}`,
              size: statSync(ipa).size,
              minOSVersion: value("MinimumOSVersion"),
            },
          ],
          appPermissions: {
            entitlements: [],
            // AltStore compares them with the program and refuses when they differ.
            privacy: Object.fromEntries(
              [...plist.matchAll(/<key>(NS\w+UsageDescription)<\/key>\s*<string>([^<]*)</g)].map((m) => [m[1], m[2]]),
            ),
          },
        },
      ],
      news: [],
    },
    null,
    2,
  ) + "\n",
)

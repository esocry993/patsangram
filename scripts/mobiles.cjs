// Makes src/mobiles.json: what a whole mobile number looks like after each code.
//   npm pack libphonenumber-js    and unpack metadata.max.json, it is Google's libphonenumber
//   node scripts/mobiles.cjs <metadata.max.json>
// Only the patterns are taken, no code of that library is in the program.
const fs = require("node:fs")
const path = require("node:path")
const { countries } = JSON.parse(fs.readFileSync(process.argv[2], "utf8"))
const MOBILE = 1
const found = {}
for (const c of Object.values(countries)) {
  const pattern = c[11]?.[MOBILE]?.[0]
  if (pattern) (found[c[0]] ??= new Set()).add(pattern)
}
// In North America nothing tells a mobile number from another one, and all have ten digits.
found[1] = new Set(["[2-9]\\d\\d[2-9]\\d{6}"])
const rows = Object.entries(found).map(([code, all]) => {
  const pattern = [...all].join("|")
  // Only what such patterns are made of: nothing else gets into the program.
  if (!/^[\d\\d()[\]{}?:|,-]+$/.test(pattern)) throw Error(code + ": " + pattern)
  return `${JSON.stringify(code)}: ${JSON.stringify(pattern)}`
})
fs.writeFileSync(path.join(__dirname, "../src/mobiles.json"), `{\n${rows.join(",\n")}\n}\n`)
console.log(rows.length, "кодов")

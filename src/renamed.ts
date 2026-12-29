// Until 0.8.0 the program had another name, and so had the places where the page keeps how it
// looks. They are taken along once. It is the first thing that is imported, see main.tsx.
export function takeAlong(store: Storage) {
  for (const key of Object.keys(store)) {
    if (!key.startsWith("rustgram.")) continue
    const value = store.getItem(key)!
    const next = "potsangram." + key.slice("rustgram.".length)
    // First out, then in: two copies might not find room.
    store.removeItem(key)
    if (store.getItem(next) === null) store.setItem(next, value)
  }
}
try {
  takeAlong(localStorage)
} catch {}
// The scene for the simulator: node tests/ios/scene.mjs <result>
// Everybody and everything in it is invented. The files are the ones of the interface tests.
import { readFileSync, writeFileSync } from "node:fs"

const mini = JSON.parse(readFileSync(new URL("../ui/media/mini.json", import.meta.url), "utf8"))
const now = Math.floor(Date.now() / 1000)
const lines = []
const line = (name, json) => lines.push(name + "\t" + JSON.stringify(json))
const reply = (name, json) => line(name, { ...json, "@extra": "$X" })
const type = (name, more) => ({ "@type": name, ...more })

let files = 0
const file = (path, size = 100000) => {
  const id = ++files
  const f = type("file", {
    id,
    size,
    expected_size: size,
    local: type("localFile", {
      path: "$FILES/" + path,
      can_be_downloaded: true,
      can_be_deleted: true,
      is_downloading_active: false,
      is_downloading_completed: true,
      download_offset: 0,
      downloaded_prefix_size: size,
      downloaded_size: size,
    }),
    remote: type("remoteFile", { id: "f" + id, unique_id: "u" + id, is_uploading_active: false, is_uploading_completed: true, uploaded_size: size }),
  })
  known.push(f)
  return f
}
const known = []
const text = (t, entities = []) => type("formattedText", { text: t, entities })
const words = (t, entities) => type("messageText", { text: text(t, entities) })
const user = (id, first, last, more = {}) =>
  type("updateUser", {
    user: type("user", {
      id,
      first_name: first,
      last_name: last,
      usernames: type("usernames", { active_usernames: [], disabled_usernames: [], editable_username: "" }),
      phone_number: "",
      status: type("userStatusRecently"),
      accent_color_id: id % 7,
      profile_accent_color_id: -1,
      is_contact: true,
      is_mutual_contact: true,
      is_premium: false,
      have_access: true,
      type: type("userTypeRegular"),
      ...more,
    }),
  })
const photo = (path) => ({ small: file(path), big: file(path), minithumbnail: null })
const message = (chat, id, content, more = {}) =>
  type("message", {
    id,
    chat_id: chat,
    sender_id: chat > 0 ? type("messageSenderUser", { user_id: more.is_outgoing ? 7 : chat }) : type("messageSenderChat", { chat_id: chat }),
    is_outgoing: false,
    can_be_saved: true,
    date: now - 60 * 60,
    edit_date: 0,
    content,
    ...more,
  })
let order = 1000
const chat = (id, kind, title, last, more = {}) => {
  line(
    "start",
    type("updateNewChat", {
      chat: type("chat", {
        id,
        type: kind,
        title,
        photo: null,
        permissions: type("chatPermissions", { can_send_basic_messages: true, can_send_photos: true }),
        last_message: null,
        positions: [],
        has_protected_content: false,
        unread_count: 0,
        last_read_inbox_message_id: 0,
        last_read_outbox_message_id: 0,
        notification_settings: type("chatNotificationSettings", { use_default_mute_for: true, mute_for: 0 }),
        message_auto_delete_time: 0,
        can_be_deleted_only_for_self: true,
        can_be_deleted_for_all_users: true,
        ...more,
      }),
    }),
  )
  line("start", type("updateChatLastMessage", { chat_id: id, last_message: last, positions: [type("chatPosition", { list: type("chatListMain"), order: String(order--), is_pinned: more.pinned === true })] }))
}
const person = (id) => type("chatTypePrivate", { user_id: id })
const group = (id, channel) => type("chatTypeSupergroup", { supergroup_id: id, is_channel: channel })

line("start", type("updateOption", { name: "version", value: type("optionValueString", { value: "1.8.72" }) }))
line("start", type("updateOption", { name: "my_id", value: type("optionValueInteger", { value: "7" }) }))
line("start", type("updateConnectionState", { state: type("connectionStateReady") }))
const anna = photo("profile_photos/ava1.png")
const ivan = photo("profile_photos/ava2.png")
line("start", user(7, "Лёша", ""))
line("start", user(5, "Анна", "", { profile_photo: { id: "1", ...anna }, status: type("userStatusOnline", { expires: now + 3000 }) }))
line("start", user(2, "Иван", "Петров", { profile_photo: { id: "2", ...ivan }, is_premium: true }))
line("start", user(3, "Мария", ""))
line("start", user(4, "Кирилл", ""))
for (const [id, channel, members] of [[50, false, 24], [51, true, 1830], [52, false, 9]])
  line("start", type("updateSupergroup", { supergroup: type("supergroup", { id, is_channel: channel, member_count: members, status: type("chatMemberStatusMember", { member_until_date: 0 }), date: now }) }))

const out = { is_outgoing: true }
const picture = type("messagePhoto", {
  photo: type("photo", {
    has_stickers: false,
    minithumbnail: type("minithumbnail", { width: 40, height: 27, data: mini.photo1 }),
    sizes: [type("photoSize", { type: "x", width: 1280, height: 860, photo: file("photos/photo1.jpg", 90000), progressive_sizes: [] })],
  }),
  caption: text(""),
  has_spoiler: false,
  is_secret: false,
})
const liked = type("messageInteractionInfo", {
  view_count: 0,
  forward_count: 0,
  reactions: type("messageReactions", {
    reactions: [type("messageReaction", { type: type("reactionTypeEmoji", { emoji: "❤" }), total_count: 1, is_chosen: false, recent_sender_ids: [] })],
    are_tags: false,
    can_get_added_reactions: false,
  }),
})
const story = [
  [words("Привет! Как съездили?"), {}],
  [words("Отлично 😂 погода просто огонь 🔥"), out],
  [picture, { ...out, interaction_info: liked }],
  [words("Красота! Куда дальше?"), {}],
  [words("Я взял билеты на субботу, только никому не говори"), {}],
  [words("Поздно, уже видел 😎"), { ...out, reply_to: type("messageReplyToMessage", { chat_id: 5, message_id: 105 }) }],
  [words("Тогда встречаемся в восемь у входа"), {}],
].map(([content, more], i) => message(5, 101 + i, content, { date: now - 9000 + i * 1100, ...more }))
const says = (id, t, ago, more) => message(id, 900 + Math.abs(id), words(t), { date: now - ago, ...more })
chat(5, person(5), "Анна", story.at(-1), { photo: anna, last_read_outbox_message_id: 200, last_read_inbox_message_id: 200, pinned: true })
chat(-10050, group(50, false), "Поход в горы 🥾", says(-10050, "Кто берёт палатку?", 4000), { unread_count: 14 })
chat(2, person(2), "Иван Петров", says(2, "Скинул адрес, глянь", 9000), { photo: ivan })
chat(-10051, group(51, true), "Новости города", says(-10051, "Завтра до +4, без осадков", 15000))
chat(3, person(3), "Мария", says(3, "ок 👌", 30000))
chat(-10052, group(52, false), "Настолки по пятницам 🎲", says(-10052, "Сегодня в семь", 40000), { unread_count: 3 })
chat(4, person(4), "Кирилл", says(4, "Скинь потом фотки", 90000, out), { last_read_outbox_message_id: 2000 })
line("start", type("updateAuthorizationState", { authorization_state: type("authorizationStateReady") }))

reply("getOption", type("optionValueString", { value: "1.8.72" }))
reply("getMe", JSON.parse(JSON.stringify(user(7, "Лёша", "").user)))
reply("loadChats", type("error", { code: 404, message: "Not Found" }))
reply("createPrivateChat", type("error", { code: 404, message: "Not in the scene" }))
reply("getChatHistory:5", type("messages", { total_count: story.length, messages: [...story].reverse() }))
reply("getChatHistory", type("messages", { total_count: 0, messages: [] }))
// Right after the chat is read one of its messages is deleted, and it stays.
line("getChatHistory!5", type("updateDeleteMessages", { chat_id: 5, message_ids: [105], is_permanent: true, from_cache: false }))
reply("searchChatMessages", type("foundChatMessages", { total_count: 0, messages: [], next_from_message_id: 0 }))
reply("searchMessages", type("foundMessages", { total_count: 0, messages: [], next_offset: "" }))
reply("getMessageProperties", type("messageProperties", { can_be_copied: true, can_be_forwarded: true, can_be_replied: true, can_be_deleted_only_for_self: true }))
reply(
  "getMessageAvailableReactions",
  type("availableReactions", {
    recent_reactions: [],
    top_reactions: "❤ 👍 🔥 🥰 👏 😁 🤔 🤯 😱 😢 🎉 🤩 🙏 👌 🐳 💯 🤣 ⚡".split(" ").map((emoji) => type("availableReaction", { type: type("reactionTypeEmoji", { emoji }), needs_premium: false })),
    popular_reactions: [],
    allow_custom_emoji: false,
  }),
)
// Everything lies there from the beginning.
for (const f of known) lines.push(`downloadFile#${f.id}\t` + JSON.stringify({ ...f, "@extra": "$X" }))
writeFileSync(process.argv[2], lines.join("\n") + "\n")

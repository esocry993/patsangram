import test from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
const schema = readFileSync(
  new URL(import.meta.resolve("@prebuilt-tdlib/types/tdlib-types.d.ts")),
  "utf8",
)
for (const [method, field] of Object.entries({
  setBusinessConnectedBot: "bot",
  deleteBusinessConnectedBot: "bot_user_id",
  toggleHasSponsoredMessagesEnabled: "has_sponsored_messages_enabled",
  editBusinessChatLink: "link_info",
  getBusinessChatLinkInfo: "link_name",
  loadQuickReplyShortcutMessages: "shortcut_id",
  editQuickReplyMessage: "input_message_content",
  deleteQuickReplyShortcutMessages: "message_ids",
  setQuickReplyShortcutName: "name",
  sendQuickReplyShortcutMessages: "shortcut_id",
  setTdlibParameters: "database_encryption_key",
  setAuthenticationPhoneNumber: "phone_number",
  checkAuthenticationCode: "code",
  checkAuthenticationPassword: "password",
  loadChats: "chat_list",
  getChatHistory: "from_message_id",
  sendMessage: "input_message_content",
  editMessageText: "input_message_content",
  editMessageCaption: "caption",
  deleteMessages: "revoke",
  forwardMessages: "from_chat_id",
  getMessageProperties: "message_id",
  getMessageAvailableReactions: "row_size",
  addMessageReaction: "reaction_type",
  removeMessageReaction: "reaction_type",
  getRecentStickers: "is_attached",
  searchStickers: "emojis",
  getCustomEmojiStickers: "custom_emoji_ids",
  getUserFullInfo: "user_id",
  getSupergroupFullInfo: "supergroup_id",
  getBasicGroupFullInfo: "basic_group_id",
  getSupergroupMembers: "limit",
  createPrivateChat: "force",
  terminateSession: "session_id",
  formattedText$Input: "entities",
  textEntity$Input: "offset",
  textEntityTypeCustomEmoji$Input: "custom_emoji_id",
  textEntityTypeTextUrl$Input: "url",
  textEntityTypePreCode$Input: "language",
  inputMessageSticker$Input: "sticker",
  inputSticker$Input: "sticker",
  inputVoiceNote$Input: "voice_note",
  inputMessageVoiceNote$Input: "voice_note",
  openMessageContent: "message_id",
  viewMessages: "message_ids",
  openChat: "chat_id",
  closeChat: "chat_id",
  getChatSponsoredMessages: "chat_id",
  downloadFile: "file_id",
  searchMessages: "offset",
  searchChatMessages: "from_message_id",
  setOption: "value",
  inputPhoto$Input: "photo",
  inputVideo$Input: "video",
  inputDocument$Input: "document",
  inputMessagePhoto$Input: "photo",
  inputMessageVideo$Input: "video",
  inputMessageDocument$Input: "document",
  inputMessageReplyToMessage$Input: "message_id",
}))
  test(method, () => {
    const definition = schema
      .split("export type " + method + " = {")[1]
      ?.split("\n  }")[0]
    assert.ok(definition?.includes("readonly " + field + "?:"))
  })

// Received objects have no optional input fields.
for (const [type, field] of Object.entries({
  updateQuickReplyShortcutMessages: "messages: Array<quickReplyMessage>",
  businessRecipients: "exclude_selected: boolean",
  userTypeBot: "can_connect_to_business: boolean",
  businessInfo: "local_opening_hours?: businessOpeningHours",
  messageAnimatedEmoji: "animated_emoji: animatedEmoji",
  animatedEmoji: "is_regular_emoji: boolean",
  sticker: "full_type: StickerFullType",
  stickerFullTypeCustomEmoji: "custom_emoji_id: string",
  textEntityTypeCustomEmoji: "custom_emoji_id: string",
  updateUserStatus: "status: UserStatus",
  userStatusOffline: "was_online: number",
  updateChatAction: "action: ChatAction",
  updateChatOnlineMemberCount: "online_member_count: number",
  updateDeleteMessages: "is_permanent: boolean",
  userFullInfo: "bio?: formattedText",
  voiceNote: "waveform: string",
  messageVideoNote: "video_note: videoNote",
  sessions: "sessions: Array<session>",
  session: "is_current: boolean",
}))
  test("received " + type, () => {
    const definition = schema
      .split("export type " + type + " = {")[1]
      ?.split("\n  }")[0]
    assert.ok(definition?.includes("\n    " + field))
  })

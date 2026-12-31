import { CustomEmoji } from "./StickerArt"
import { Icon } from "./icons"

// What Telegram shows after a name: an emoji status, a star of Premium, a check mark.
export function Badge({
  who,
  still,
  played,
  size = 18,
}: {
  who: {
    tag?: string | null
    emoji?: string
    premium?: boolean
    verified?: boolean
  }
  still?: boolean
  // The still status moves one time.
  played?: () => void
  size?: number
}) {
  if (!who.verified && !who.emoji && !who.premium) return null
  return (
    <span className="name-badge" style={{ fontSize: size }}>
      {who.verified && <Icon name="verified" size={size} />}
      {who.emoji ? (
        <CustomEmoji
          id={who.emoji}
          gift={!!who.tag}
          alt=""
          still={still}
          played={played}
        />
      ) : (
        who.premium && <Icon name="star" size={size - 1} />
      )}
    </span>
  )
}

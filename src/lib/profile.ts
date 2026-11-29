// Pure helpers shared by the profile UI, server actions and the avatar route.
// Keep this module free of Next.js, database and Node-only imports.

export const AVATAR_SIZE = 256
export const AVATAR_MAX_BYTES = 10 * 1024 * 1024
export const AVATAR_CONTENT_TYPE = "image/webp"
export const AVATAR_ACCEPT: Record<string, string[]> = {
  "image/jpeg": [".jpg", ".jpeg"],
  "image/png": [".png"],
  "image/webp": [".webp"],
  "image/gif": [".gif"],
  "image/avif": [".avif"],
}

export const DISPLAY_NAME_MAX_LENGTH = 50

const AVATAR_PATH = /^\/avatars\/([^/?#]+)\?v=(\d+)$/

/** Path of a user's uploaded avatar; `v` changes on every update. */
export function buildAvatarUrl(userId: string, updatedAt: Date | number) {
  const version =
    typeof updatedAt === "number" ? updatedAt : updatedAt.getTime()
  return `/avatars/${encodeURIComponent(userId)}?v=${Math.trunc(version)}`
}

/** Parses an avatar URL produced by `buildAvatarUrl`, or returns null. */
export function parseAvatarUrl(url: string | null | undefined) {
  const match = url ? AVATAR_PATH.exec(url) : null
  if (!match) return null
  try {
    return { userId: decodeURIComponent(match[1]!), version: Number(match[2]) }
  } catch {
    return null
  }
}

/** Whether `image` points at an avatar uploaded to Walls (vs. Discord etc.). */
export function isUploadedAvatar(image: string | null | undefined) {
  return parseAvatarUrl(image) !== null
}

export type DisplayNameResult =
  { ok: true; name: string } | { ok: false; message: string }

/** Trims, collapses whitespace and checks length/characters of a name. */
export function validateDisplayName(input: unknown): DisplayNameResult {
  if (typeof input !== "string") {
    return { ok: false, message: "Enter a name." }
  }
  if (/[\u0000-\u001f\u007f]/.test(input)) {
    return { ok: false, message: "Your name contains invalid characters." }
  }
  const name = input.trim().replace(/\s+/g, " ")
  if (!name) return { ok: false, message: "Enter a name." }
  if (Array.from(name).length > DISPLAY_NAME_MAX_LENGTH) {
    return {
      ok: false,
      message: `Use at most ${DISPLAY_NAME_MAX_LENGTH} characters.`,
    }
  }
  return { ok: true, name }
}

/** First visible character of a name, uppercased, for avatar fallbacks. */
export function getInitial(name: string | null | undefined, fallback = "?") {
  const first = Array.from(name?.trim() ?? "")[0]
  return first ? first.toUpperCase() : fallback
}

import assert from "node:assert/strict"
import test from "node:test"
import sharp from "sharp"

import {
  AVATAR_MAX_BYTES,
  AVATAR_SIZE,
  buildAvatarUrl,
  DISPLAY_NAME_MAX_LENGTH,
  getInitial,
  isUploadedAvatar,
  parseAvatarUrl,
  validateDisplayName,
} from "../src/lib/profile.ts"
import {
  AvatarImageError,
  processAvatarImage,
} from "../src/server/avatar-image.ts"

const limits = { size: AVATAR_SIZE, maxBytes: AVATAR_MAX_BYTES }

test("avatar URLs carry a cache-busting version and round-trip", () => {
  const updatedAt = new Date("2026-11-29T12:00:00.123Z")
  const url = buildAvatarUrl("user_123", updatedAt)
  assert.equal(url, `/avatars/user_123?v=${updatedAt.getTime()}`)
  assert.deepEqual(parseAvatarUrl(url), {
    userId: "user_123",
    version: updatedAt.getTime(),
  })
  assert.notEqual(buildAvatarUrl("user_123", updatedAt.getTime() + 1), url)

  const odd = buildAvatarUrl("a/b c", 5)
  assert.equal(odd, "/avatars/a%2Fb%20c?v=5")
  assert.equal(parseAvatarUrl(odd)?.userId, "a/b c")
})

test("only Walls-hosted avatar URLs count as uploaded avatars", () => {
  assert.equal(isUploadedAvatar("/avatars/abc?v=1"), true)
  for (const other of [
    null,
    undefined,
    "",
    "https://cdn.discordapp.com/avatars/1/abc.png",
    "/avatars/abc",
    "/avatars/abc?v=x",
    "/avatars/a/b?v=1",
    "https://evil.example/avatars/abc?v=1",
  ]) {
    assert.equal(isUploadedAvatar(other), false, String(other))
  }
})

test("display names are trimmed, collapsed and length limited", () => {
  assert.deepEqual(validateDisplayName("  Ada   Lovelace "), {
    ok: true,
    name: "Ada Lovelace",
  })
  assert.equal(validateDisplayName("   ").ok, false)
  assert.equal(validateDisplayName("").ok, false)
  assert.equal(validateDisplayName(42).ok, false)
  assert.equal(validateDisplayName("bad\u0000name").ok, false)
  assert.equal(validateDisplayName("line\nbreak").ok, false)
  assert.equal(
    validateDisplayName("x".repeat(DISPLAY_NAME_MAX_LENGTH)).ok,
    true,
  )
  assert.equal(
    validateDisplayName("x".repeat(DISPLAY_NAME_MAX_LENGTH + 1)).ok,
    false,
  )
  // Length counts characters, not UTF-16 code units.
  assert.equal(
    validateDisplayName("😀".repeat(DISPLAY_NAME_MAX_LENGTH)).ok,
    true,
  )
})

test("avatar fallbacks use the first character of the name", () => {
  assert.equal(getInitial("ada"), "A")
  assert.equal(getInitial("  émile"), "É")
  assert.equal(getInitial("😀 smile"), "😀")
  assert.equal(getInitial(null), "?")
  assert.equal(getInitial("   ", "U"), "U")
})

test("avatars are cropped to a square WebP without metadata", async () => {
  const input = await sharp({
    create: {
      width: 600,
      height: 300,
      channels: 3,
      background: { r: 200, g: 40, b: 90 },
    },
  })
    .jpeg()
    .withExif({ IFD0: { Copyright: "secret-location" } })
    .toBuffer()
  assert.ok((await sharp(input).metadata()).exif)

  const output = await processAvatarImage(new Uint8Array(input), limits)
  const meta = await sharp(output).metadata()
  assert.equal(meta.format, "webp")
  assert.equal(meta.width, AVATAR_SIZE)
  assert.equal(meta.height, AVATAR_SIZE)
  assert.equal(meta.exif, undefined)
  assert.equal(meta.icc, undefined)
  assert.equal(meta.xmp, undefined)
})

test("non-images, unsupported formats and oversized files are rejected", async () => {
  await assert.rejects(
    processAvatarImage(new TextEncoder().encode("not an image"), limits),
    AvatarImageError,
  )
  await assert.rejects(
    processAvatarImage(new Uint8Array(), limits),
    AvatarImageError,
  )
  const svg = new TextEncoder().encode(
    '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="10" height="10"/></svg>',
  )
  await assert.rejects(processAvatarImage(svg, limits), AvatarImageError)

  const png = await sharp({
    create: { width: 4, height: 4, channels: 3, background: "#fff" },
  })
    .png()
    .toBuffer()
  await assert.rejects(
    processAvatarImage(new Uint8Array(png), { ...limits, maxBytes: 10 }),
    /too large/,
  )
})

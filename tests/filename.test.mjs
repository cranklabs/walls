import assert from "node:assert/strict"
import test from "node:test"

import {
  DEFAULT_WALLPAPER_BASENAME,
  extractSanitizedBasename,
  formatRemixFilename,
  formatWallpaperFilename,
  isValidBasename,
  MAX_BASENAME_LENGTH,
  sanitizeBasename,
  sanitizeDownloadFilename,
  stripJpegExtension,
  validateBasename,
} from "../src/lib/filename.ts"

test("sanitizeBasename preserves valid names and neutralizes unsafe characters", () => {
  assert.equal(sanitizeBasename("sunset_2026-v1.2"), "sunset_2026-v1.2")
  assert.equal(sanitizeBasename("../../etc/passwd"), "etc-passwd")
  assert.equal(sanitizeBasename("foo/bar\\baz"), "foo-bar-baz")
  assert.equal(sanitizeBasename("my..wall...name"), "my-wall-name")
  assert.equal(sanitizeBasename(".hidden"), "hidden")
  assert.equal(sanitizeBasename("..leading."), "leading")
  assert.equal(
    sanitizeBasename("wall?w=100&q=1#top%20x"),
    "wall-w-100-q-1-top-20x",
  )
  assert.equal(sanitizeBasename("hello\u0000world\n\r\tfoo"), "hello-world-foo")
  assert.equal(
    sanitizeBasename("  my   cool wallpaper (1) "),
    "my-cool-wallpaper-1",
  )
  assert.equal(sanitizeBasename("café crème"), "cafe-creme")
})

test("sanitizeBasename falls back safely for empty or non-ASCII-only inputs", () => {
  for (const raw of [
    "",
    "   ",
    "...",
    "..",
    "---",
    "???",
    "日本語壁紙",
    "🔥🎨",
  ]) {
    const result = sanitizeBasename(raw)
    assert.equal(result, DEFAULT_WALLPAPER_BASENAME, JSON.stringify(raw))
    assert.equal(isValidBasename(result), true)
  }
  assert.equal(sanitizeBasename("???", "custom-wall"), "custom-wall")
})

test("sanitizeBasename caps length at 200 characters without trailing dots", () => {
  const overlong = "a".repeat(250)
  const sanitized = sanitizeBasename(overlong)
  assert.equal(sanitized.length, MAX_BASENAME_LENGTH)
  assert.equal(isValidBasename(sanitized), true)

  const boundaryDot = `${"a".repeat(MAX_BASENAME_LENGTH - 1)}.b`
  const sanitizedBoundary = sanitizeBasename(boundaryDot)
  assert.equal(sanitizedBoundary.length, MAX_BASENAME_LENGTH - 1)
  assert.equal(sanitizedBoundary.endsWith("."), false)
  assert.equal(isValidBasename(sanitizedBoundary), true)
})

test("extractSanitizedBasename handles extensions, extensionless files, and query suffixes", () => {
  assert.equal(extractSanitizedBasename("sunset.png"), "sunset")
  assert.equal(extractSanitizedBasename("my.cool.photo.jpeg"), "my.cool.photo")
  assert.equal(extractSanitizedBasename("wallpaper"), "wallpaper")
  assert.equal(extractSanitizedBasename(".hidden"), "hidden")
  assert.equal(extractSanitizedBasename(".hidden.png"), "hidden")
  assert.equal(extractSanitizedBasename("dir/sub/photo.jpg"), "dir-sub-photo")
  assert.equal(extractSanitizedBasename("sunset.png?size=large#top"), "sunset")
  assert.equal(extractSanitizedBasename("../../etc/passwd"), "etc-passwd")
})

test("validateBasename accepts safe user names and rejects invalid names with clear messages", () => {
  assert.deepEqual(validateBasename("sunset_2026-v1.2"), {
    ok: true,
    basename: "sunset_2026-v1.2",
  })
  assert.deepEqual(validateBasename("  sunset.jpeg  "), {
    ok: true,
    basename: "sunset",
  })
  assert.equal(validateBasename("x".repeat(MAX_BASENAME_LENGTH)).ok, true)

  const invalidCases = [
    "",
    "   ",
    ".jpeg",
    null,
    42,
    "foo/bar",
    "foo\\bar",
    "../secret",
    "foo..bar",
    ".hidden",
    "trailing.",
    "wall?w=10",
    "wall#frag",
    "wall%20name",
    "bad\u0000name",
    "line\nbreak",
    "space name",
    "café",
    "x".repeat(MAX_BASENAME_LENGTH + 1),
  ]

  for (const input of invalidCases) {
    const result = validateBasename(input)
    assert.equal(result.ok, false, String(input))
    if (!result.ok) {
      assert.ok(result.message.length > 0, String(input))
    }
  }
})

test("formatWallpaperFilename and formatRemixFilename stay within 200-char basenames", () => {
  assert.equal(formatWallpaperFilename("sunset", 1), "sunset.jpeg")
  assert.equal(formatWallpaperFilename("sunset", 2), "sunset-2.jpeg")

  const maxBase = "a".repeat(MAX_BASENAME_LENGTH)
  const deduped = formatWallpaperFilename(maxBase, 42)
  assert.ok(deduped.endsWith("-42.jpeg"))
  const dedupedBase = deduped.slice(0, -".jpeg".length)
  assert.ok(dedupedBase.length <= MAX_BASENAME_LENGTH)
  assert.equal(isValidBasename(dedupedBase), true)

  const remix = formatRemixFilename(`${maxBase}.jpeg`, 7)
  assert.ok(remix.endsWith("-remix-7.jpeg"))
  const remixBase = remix.slice(0, -".jpeg".length)
  assert.ok(remixBase.length <= MAX_BASENAME_LENGTH)
  assert.equal(isValidBasename(remixBase), true)

  assert.equal(
    formatRemixFilename("../bad?name#1.jpeg", 1),
    "bad-name-1-remix-1.jpeg",
  )

  // Legacy names with spaces/punctuation and 193-200 char names always produce
  // remix defaults accepted by validateBasename.
  const legacyRemix = formatRemixFilename("My Photo (1).jpeg", 1)
  assert.equal(legacyRemix, "My-Photo-1-remix-1.jpeg")
  assert.equal(validateBasename(legacyRemix).ok, true)

  for (const len of [193, 195, 199, 200]) {
    const longRemix = formatRemixFilename(`${"a".repeat(len)}.jpeg`, 1)
    assert.ok(longRemix.endsWith("-remix-1.jpeg"))
    assert.ok(
      stripJpegExtension(longRemix).length <= MAX_BASENAME_LENGTH,
      `len=${len}`,
    )
    assert.equal(validateBasename(longRemix).ok, true, `len=${len}`)
  }
})

test("stripJpegExtension strips only trailing .jpeg while preserving interior dots", () => {
  assert.equal(stripJpegExtension("my.wall.jpeg"), "my.wall")
  assert.equal(stripJpegExtension("my.wall.JPEG"), "my.wall")
  assert.equal(stripJpegExtension("my.wall"), "my.wall")
})

test("sanitizeDownloadFilename preserves safe names and cleans legacy unsafe names", () => {
  assert.equal(sanitizeDownloadFilename("sunset.jpeg"), "sunset.jpeg")
  assert.equal(
    sanitizeDownloadFilename("../bad/wall?w=100.jpeg"),
    "bad-wall-w-100.jpeg",
  )
  assert.equal(sanitizeDownloadFilename("???"), "wallpaper.jpeg")
})

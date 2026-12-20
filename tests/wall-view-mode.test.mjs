import assert from "node:assert/strict"
import test from "node:test"

import {
  DEFAULT_WALL_VIEW_MODE,
  formatWallCompactCount,
  formatWallFileSize,
  formatWallResolution,
  formatWallUploadDate,
  formatWallUploadDateTitle,
  getWallNsfwLabel,
  getWallViewModeServerSnapshot,
  parseWallViewMode,
  readWallViewMode,
  subscribeWallViewMode,
  WALL_VIEW_MODE_STORAGE_KEY,
  writeWallViewMode,
} from "../src/lib/wall-view-mode.ts"

function createMemoryStorage(initial = {}) {
  const store = new Map(Object.entries(initial))
  return {
    getItem(key) {
      return store.has(key) ? store.get(key) : null
    },
    setItem(key, value) {
      store.set(key, String(value))
    },
    snapshot() {
      return Object.fromEntries(store.entries())
    },
  }
}

test("parseWallViewMode accepts valid modes and defaults safely to grid", () => {
  assert.equal(DEFAULT_WALL_VIEW_MODE, "grid")
  assert.equal(parseWallViewMode("grid"), "grid")
  assert.equal(parseWallViewMode("list"), "list")

  for (const invalid of [
    null,
    undefined,
    "",
    "LIST",
    "Grid",
    "table",
    0,
    1,
    true,
    {},
    [],
  ]) {
    assert.equal(parseWallViewMode(invalid), "grid", String(invalid))
  }
})

test("readWallViewMode and writeWallViewMode persist and restore view mode cleanly", () => {
  const storage = createMemoryStorage()

  assert.equal(readWallViewMode(storage), "grid")

  assert.equal(writeWallViewMode(storage, "list"), true)
  assert.equal(storage.snapshot()[WALL_VIEW_MODE_STORAGE_KEY], "list")
  assert.equal(readWallViewMode(storage), "list")

  assert.equal(writeWallViewMode(storage, "grid"), true)
  assert.equal(storage.snapshot()[WALL_VIEW_MODE_STORAGE_KEY], "grid")
  assert.equal(readWallViewMode(storage), "grid")

  // Corrupted stored value falls back safely to grid
  const corrupted = createMemoryStorage({
    [WALL_VIEW_MODE_STORAGE_KEY]: "unexpected-value",
  })
  assert.equal(readWallViewMode(corrupted), "grid")
})

test("readWallViewMode and writeWallViewMode handle SSR, missing, and throwing storage without crashing", () => {
  // Missing / SSR storage (no window in Node)
  assert.equal(getWallViewModeServerSnapshot(), "grid")
  assert.equal(readWallViewMode(), "grid")
  assert.equal(readWallViewMode(null), "grid")
  assert.equal(writeWallViewMode(undefined, "list"), false)
  assert.equal(writeWallViewMode(null, "list"), false)
  const unsubscribeSsr = subscribeWallViewMode(() => {})
  assert.equal(typeof unsubscribeSsr, "function")
  unsubscribeSsr()

  // Throwing storage (e.g. private browsing QuotaExceededError / SecurityError)
  const throwingStorage = {
    getItem() {
      throw new Error("SecurityError: storage unavailable")
    },
    setItem() {
      throw new Error("QuotaExceededError: storage quota exceeded")
    },
  }
  assert.equal(readWallViewMode(throwingStorage), "grid")
  assert.equal(writeWallViewMode(throwingStorage, "list"), false)

  // Locked-down window where accessing window.localStorage itself throws
  const originalWindow = globalThis.window
  try {
    Object.defineProperty(globalThis, "window", {
      configurable: true,
      value: {
        get localStorage() {
          throw new Error("SecurityError: access denied")
        },
      },
    })
    assert.equal(readWallViewMode(), "grid")
    assert.equal(writeWallViewMode(undefined, "list"), false)
  } finally {
    if (originalWindow === undefined) {
      delete globalThis.window
    } else {
      Object.defineProperty(globalThis, "window", {
        configurable: true,
        value: originalWindow,
      })
    }
  }
})

test("metadata and UTC date formatting helpers are deterministic", () => {
  assert.equal(formatWallResolution(3840, 2160), "3840 × 2160")
  assert.equal(formatWallResolution(1920.9, 1080.1), "1920 × 1080")
  assert.equal(formatWallResolution(-10, Number.NaN), "0 × 0")

  assert.equal(formatWallFileSize(0), "0 B")
  assert.equal(formatWallFileSize(1_500_000), "1.5 MB")
  assert.equal(formatWallFileSize(-100), "0 B")
  assert.equal(formatWallFileSize(Number.NaN), "0 B")

  assert.equal(formatWallCompactCount(0), "0")
  assert.equal(formatWallCompactCount(42), "42")
  assert.equal(formatWallCompactCount(1250), "1.3K")
  assert.equal(formatWallCompactCount(-5), "0")
  assert.equal(formatWallCompactCount(Number.POSITIVE_INFINITY), "0")

  // UTC pinning guarantees identical rendering across server/client timezones
  assert.equal(
    formatWallUploadDate("2026-06-05T23:59:59.000000Z"),
    "Jun 5, 2026",
  )
  assert.equal(
    formatWallUploadDate("2026-01-01T00:00:00.000000Z"),
    "Jan 1, 2026",
  )
  assert.equal(formatWallUploadDate(""), "")
  assert.equal(formatWallUploadDate("not-a-date"), "")

  assert.match(
    formatWallUploadDateTitle("2026-06-05T14:30:00.000000Z"),
    /^Jun 5, 2026.*14:30 UTC$/,
  )
  assert.equal(formatWallUploadDateTitle("invalid"), "")

  assert.equal(getWallNsfwLabel(0), null)
  assert.equal(getWallNsfwLabel(-1), null)
  assert.equal(getWallNsfwLabel(1), "Mild")
  assert.equal(getWallNsfwLabel(2), "NSFW")
  assert.equal(getWallNsfwLabel(3), "NSFW")
})

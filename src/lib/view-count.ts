const compactFormat = new Intl.NumberFormat("en-US", {
  notation: "compact",
  maximumFractionDigits: 1,
})
const fullFormat = new Intl.NumberFormat("en-US")

/**
 * Compact badge text ("1.2K" + "views") plus the exact count for a tooltip
 * ("1,234 views").
 */
export function describeViewCount(count: number) {
  const unit = count === 1 ? "view" : "views"
  const short = compactFormat.format(count)
  return {
    short,
    unit,
    label: `${short} ${unit}`,
    title: `${fullFormat.format(count)} ${unit}`,
  }
}

const MAX_IMAGE_ID = 2_147_483_647

/** Returns the id when it is a valid `serial` image id, otherwise null. */
export function parseImageId(value: unknown): number | null {
  return typeof value === "number" &&
    Number.isInteger(value) &&
    value > 0 &&
    value <= MAX_IMAGE_ID
    ? value
    : null
}

export function viewedStorageKey(id: number) {
  return `walls:viewed:${id}`
}

export type ViewStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">

/** In-memory stand-in used when `sessionStorage` is unavailable. */
export function createMemoryStorage(): ViewStorage {
  const items = new Map<string, string>()
  return {
    getItem: (key) => items.get(key) ?? null,
    setItem: (key, value) => void items.set(key, value),
    removeItem: (key) => void items.delete(key),
  }
}

/**
 * Marks an image as viewed for this browser tab session and returns true only
 * the first time, so reloads and strict-mode double mounts count once.
 */
export function claimView(storage: ViewStorage, id: number) {
  const key = viewedStorageKey(id)
  try {
    if (storage.getItem(key) !== null) return false
    storage.setItem(key, "1")
  } catch {
    // Storage can throw when disabled or full; fall back to counting.
  }
  return true
}

/** Releases a claim so a failed recording can be retried on a later visit. */
export function releaseView(storage: ViewStorage, id: number) {
  try {
    storage.removeItem(viewedStorageKey(id))
  } catch {
    // Ignore unavailable storage.
  }
}

import prettyBytes from "pretty-bytes"

export type WallViewMode = "grid" | "list"

export const DEFAULT_WALL_VIEW_MODE: WallViewMode = "grid"
export const WALL_VIEW_MODE_STORAGE_KEY = "walls:gallery-view-mode"

const WALL_VIEW_MODE_CHANGE_EVENT = "walls:gallery-view-mode-change"

export interface StorageReader {
  getItem(key: string): string | null
}

export interface StorageWriter {
  setItem(key: string, value: string): void
}

const compactNumberFormatter = new Intl.NumberFormat("en", {
  notation: "compact",
  maximumFractionDigits: 1,
})

const uploadDateFormatter = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
  timeZone: "UTC",
})

const uploadDateTimeFormatter = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
  timeZone: "UTC",
})

function getBrowserStorage(): Storage | null {
  if (typeof window === "undefined") return null
  try {
    return window.localStorage
  } catch {
    return null
  }
}

export function parseWallViewMode(value: unknown): WallViewMode {
  return value === "list" ? "list" : DEFAULT_WALL_VIEW_MODE
}

export function readWallViewMode(storage?: StorageReader | null): WallViewMode {
  const resolved = storage === undefined ? getBrowserStorage() : storage
  if (!resolved) return DEFAULT_WALL_VIEW_MODE
  try {
    return parseWallViewMode(resolved.getItem(WALL_VIEW_MODE_STORAGE_KEY))
  } catch {
    return DEFAULT_WALL_VIEW_MODE
  }
}

export function writeWallViewMode(
  storage: StorageWriter | null | undefined,
  mode: WallViewMode,
): boolean {
  const resolved = storage === undefined ? getBrowserStorage() : storage
  if (!resolved) return false
  try {
    resolved.setItem(WALL_VIEW_MODE_STORAGE_KEY, parseWallViewMode(mode))
    if (
      storage === undefined &&
      typeof window !== "undefined" &&
      typeof window.dispatchEvent === "function"
    ) {
      window.dispatchEvent(new Event(WALL_VIEW_MODE_CHANGE_EVENT))
    }
    return true
  } catch {
    return false
  }
}

export function getWallViewModeServerSnapshot(): WallViewMode {
  return DEFAULT_WALL_VIEW_MODE
}

export function subscribeWallViewMode(onChange: () => void): () => void {
  if (
    typeof window === "undefined" ||
    typeof window.addEventListener !== "function"
  ) {
    return () => undefined
  }

  const handleStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === WALL_VIEW_MODE_STORAGE_KEY) {
      onChange()
    }
  }

  window.addEventListener("storage", handleStorage)
  window.addEventListener(WALL_VIEW_MODE_CHANGE_EVENT, onChange)
  return () => {
    window.removeEventListener("storage", handleStorage)
    window.removeEventListener(WALL_VIEW_MODE_CHANGE_EVENT, onChange)
  }
}

export function formatWallResolution(width: number, height: number): string {
  const safeWidth = Number.isFinite(width) && width > 0 ? Math.trunc(width) : 0
  const safeHeight =
    Number.isFinite(height) && height > 0 ? Math.trunc(height) : 0
  return `${safeWidth} × ${safeHeight}`
}

export function formatWallFileSize(size: number): string {
  const safeSize = Number.isFinite(size) && size > 0 ? Math.trunc(size) : 0
  return prettyBytes(safeSize)
}

export function formatWallCompactCount(value: number): string {
  const safeValue = Number.isFinite(value) && value > 0 ? Math.trunc(value) : 0
  return compactNumberFormatter.format(safeValue)
}

export function formatWallUploadDate(isoTimestamp: string): string {
  if (!isoTimestamp) return ""
  const date = new Date(isoTimestamp)
  if (Number.isNaN(date.getTime())) return ""
  return uploadDateFormatter.format(date)
}

export function formatWallUploadDateTitle(isoTimestamp: string): string {
  if (!isoTimestamp) return ""
  const date = new Date(isoTimestamp)
  if (Number.isNaN(date.getTime())) return ""
  return `${uploadDateTimeFormatter.format(date)} UTC`
}

export function getWallNsfwLabel(nsfw: number): "Mild" | "NSFW" | null {
  if (nsfw === 1) return "Mild"
  if (nsfw >= 2) return "NSFW"
  return null
}

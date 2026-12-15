// Pure filename sanitization and validation helpers shared by server actions
// and UI components. Keep free of Next.js, database, and Node-only imports.

export const MAX_BASENAME_LENGTH = 200
export const DEFAULT_WALLPAPER_BASENAME = "wallpaper"
export const WALLPAPER_EXTENSION = ".jpeg"

const SAFE_BASENAME_RE = /^[A-Za-z0-9._-]+$/
const CONTROL_CHAR_RE = /[\u0000-\u001f\u007f]/

export type BasenameValidationResult =
  { ok: true; basename: string } | { ok: false; message: string }

/** Strips a single trailing `.jpeg` extension (case-insensitive). */
export function stripJpegExtension(input: string): string {
  return input.replace(/\.jpeg$/i, "")
}

/** Strips a trailing file extension when present after the first character. */
export function stripFileExtension(filename: string): string {
  const lastDot = filename.lastIndexOf(".")
  if (lastDot <= 0) return filename
  const ext = filename.slice(lastDot + 1)
  if (ext.includes("/") || ext.includes("\\")) return filename
  return filename.slice(0, lastDot)
}

/** Whether `basename` strictly conforms to the safe wallpaper basename rules. */
export function isValidBasename(basename: string): boolean {
  if (basename.length === 0 || basename.length > MAX_BASENAME_LENGTH) {
    return false
  }
  if (!SAFE_BASENAME_RE.test(basename)) return false
  if (basename.startsWith(".") || basename.endsWith(".")) return false
  if (basename.includes("..")) return false
  return true
}

/**
 * Validates an explicit user-supplied wallpaper basename (e.g. rename or custom
 * remix name) and returns a clear user-friendly error message when invalid.
 */
export function validateBasename(input: unknown): BasenameValidationResult {
  if (typeof input !== "string") {
    return { ok: false, message: "Enter a wallpaper name." }
  }
  if (CONTROL_CHAR_RE.test(input)) {
    return { ok: false, message: "Name contains invalid characters." }
  }
  const trimmed = stripJpegExtension(input.trim())
  if (trimmed.length === 0) {
    return { ok: false, message: "Enter a wallpaper name." }
  }
  if (trimmed.length > MAX_BASENAME_LENGTH) {
    return {
      ok: false,
      message: `Name must be at most ${MAX_BASENAME_LENGTH} characters.`,
    }
  }
  if (trimmed.includes("/") || trimmed.includes("\\")) {
    return {
      ok: false,
      message: "Name cannot contain path separators ('/' or '\\').",
    }
  }
  if (trimmed.includes("..")) {
    return {
      ok: false,
      message: "Name cannot contain consecutive dots ('..').",
    }
  }
  if (trimmed.startsWith(".") || trimmed.endsWith(".")) {
    return {
      ok: false,
      message: "Name cannot start or end with a dot.",
    }
  }
  if (!SAFE_BASENAME_RE.test(trimmed)) {
    return {
      ok: false,
      message:
        "Use only letters, numbers, dots, underscores, and hyphens (A-Z, a-z, 0-9, ., _, -).",
    }
  }
  return { ok: true, basename: trimmed }
}

/**
 * Sanitizes an arbitrary raw basename into a guaranteed-safe wallpaper basename
 * using `[A-Za-z0-9._-]`, max length 200, no `..`, and no leading/trailing dots.
 */
export function sanitizeBasename(
  input: string,
  fallback = DEFAULT_WALLPAPER_BASENAME,
): string {
  const normalized = input
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^A-Za-z0-9._-]+/g, "-")
    .replace(/\.{2,}/g, "-")
    .replace(/-{2,}/g, "-")
    .replace(/^[.-]+|[.-]+$/g, "")

  const truncated = normalized
    .slice(0, MAX_BASENAME_LENGTH)
    .replace(/[.-]+$/g, "")

  if (truncated.length > 0 && isValidBasename(truncated)) {
    return truncated
  }
  return isValidBasename(fallback) ? fallback : DEFAULT_WALLPAPER_BASENAME
}

/** Extracts and sanitizes a basename from an uploaded filename. */
export function extractSanitizedBasename(
  filename: string,
  fallback = DEFAULT_WALLPAPER_BASENAME,
): string {
  return sanitizeBasename(stripFileExtension(filename), fallback)
}

/**
 * Formats a safe stored wallpaper filename (`<basename>[-<count>].jpeg`),
 * ensuring the basename portion never exceeds `MAX_BASENAME_LENGTH`.
 */
export function formatWallpaperFilename(basename: string, count = 1): string {
  const safeBase = isValidBasename(basename)
    ? basename
    : sanitizeBasename(basename)
  if (count <= 1) {
    return `${safeBase}${WALLPAPER_EXTENSION}`
  }
  const suffix = `-${Math.trunc(count)}`
  const maxPrefixLen = Math.max(1, MAX_BASENAME_LENGTH - suffix.length)
  const prefix = safeBase.slice(0, maxPrefixLen).replace(/[.-]+$/g, "")
  const finalPrefix =
    prefix.length > 0
      ? prefix
      : DEFAULT_WALLPAPER_BASENAME.slice(0, maxPrefixLen)
  return `${finalPrefix}${suffix}${WALLPAPER_EXTENSION}`
}

/**
 * Formats a safe auto-generated remix filename (`<basename>-remix-<n>.jpeg`),
 * ensuring the basename portion never exceeds `MAX_BASENAME_LENGTH`.
 */
export function formatRemixFilename(sourceName: string, count: number): string {
  const safeBase = extractSanitizedBasename(sourceName)
  const suffix = `-remix-${Math.trunc(count)}`
  const maxPrefixLen = Math.max(1, MAX_BASENAME_LENGTH - suffix.length)
  const prefix = safeBase.slice(0, maxPrefixLen).replace(/[.-]+$/g, "")
  const finalPrefix =
    prefix.length > 0
      ? prefix
      : DEFAULT_WALLPAPER_BASENAME.slice(0, maxPrefixLen)
  return `${finalPrefix}${suffix}${WALLPAPER_EXTENSION}`
}

/** Returns a safe `download` attribute filename even for legacy stored names. */
export function sanitizeDownloadFilename(name: string): string {
  const stripped = stripJpegExtension(name)
  const safeBase = isValidBasename(stripped)
    ? stripped
    : sanitizeBasename(stripFileExtension(name))
  return `${safeBase}${WALLPAPER_EXTENSION}`
}

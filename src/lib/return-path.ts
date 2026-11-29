const MAX_RETURN_PATH_LENGTH = 2048
const PROBE_ORIGIN = "http://walls.invalid"

/**
 * Returns `value` when it is a same-origin relative path (for example
 * `/s/abc` or `/walls/1?share=abc`), otherwise `fallback`. Protocol-relative
 * paths (`//host`), backslashes, schemes and control characters are rejected
 * so a crafted `?next=` cannot redirect users to another site.
 */
export function safeReturnPath(value: unknown, fallback = "/"): string {
  if (typeof value !== "string") return fallback
  if (value.length === 0 || value.length > MAX_RETURN_PATH_LENGTH) {
    return fallback
  }
  if (!value.startsWith("/") || value.startsWith("//")) return fallback
  if (/[\\\u0000-\u001f\u007f]/.test(value)) return fallback

  try {
    if (new URL(value, PROBE_ORIGIN).origin !== PROBE_ORIGIN) return fallback
  } catch {
    return fallback
  }
  return value
}

/** Appends `next` to an auth page link unless it is the default `/`. */
export function withReturnPath(href: string, next: string): string {
  const path = safeReturnPath(next)
  if (path === "/") return href
  const separator = href.includes("?") ? "&" : "?"
  return `${href}${separator}next=${encodeURIComponent(path)}`
}

/** Sign-in page URL that returns to `path` afterwards. */
export function signInPath(path: string): string {
  return withReturnPath("/signin", path)
}

import { isIP } from "node:net"

export type RateLimiterOptions = {
  /** Maximum number of allowed requests per key within a window. */
  maxRequests: number
  /** Window duration in milliseconds. */
  windowMs: number
  /** Maximum number of distinct keys retained in memory. */
  maxEntries?: number
  /** Clock function returning epoch milliseconds (injectable for tests). */
  now?: () => number
}

export type RateLimitResult = {
  allowed: boolean
  remaining: number
  resetAt: number
}

export type RateLimiter = {
  check: (key: string) => RateLimitResult
  size: () => number
  reset: () => void
}

const DEFAULT_MAX_ENTRIES = 10_000
const MAX_FORWARDED_HEADER_LENGTH = 1024
const MAX_FORWARDED_ENTRIES = 16
const MAX_IP_HEADER_ENTRY_LENGTH = 100
const BRACKETED_IPV6_RE = /^\[([^\]]+)\](?::\d{1,5})?$/
const IPV4_WITH_PORT_RE = /^(\d{1,3}(?:\.\d{1,3}){3}):\d{1,5}$/

function normalizeIpCandidate(raw: string): string | null {
  const trimmed = raw.trim()
  if (!trimmed || trimmed.length > MAX_IP_HEADER_ENTRY_LENGTH) {
    return null
  }

  if (isIP(trimmed) !== 0) {
    return trimmed.toLowerCase()
  }

  const bracketedIpv6 = BRACKETED_IPV6_RE.exec(trimmed)
  if (bracketedIpv6?.[1] && isIP(bracketedIpv6[1]) === 6) {
    return bracketedIpv6[1].toLowerCase()
  }

  const ipv4WithPort = IPV4_WITH_PORT_RE.exec(trimmed)
  if (ipv4WithPort?.[1] && isIP(ipv4WithPort[1]) === 4) {
    return ipv4WithPort[1]
  }

  return null
}

/**
 * Extracts the client IP address from reverse-proxy headers.
 * Uses the first valid entry in `x-forwarded-for`, falling back to
 * `x-real-ip` and finally `"unknown"`.
 */
export function extractClientIp(headerStore: Pick<Headers, "get">): string {
  const forwardedFor = headerStore.get("x-forwarded-for")
  if (forwardedFor) {
    const entries = forwardedFor
      .slice(0, MAX_FORWARDED_HEADER_LENGTH)
      .split(",", MAX_FORWARDED_ENTRIES)
    for (const part of entries) {
      const candidate = normalizeIpCandidate(part)
      if (candidate) {
        return candidate
      }
    }
  }

  const realIp = headerStore.get("x-real-ip")
  if (realIp) {
    const candidate = normalizeIpCandidate(realIp)
    if (candidate) {
      return candidate
    }
  }

  return "unknown"
}

/**
 * Creates a bounded in-memory fixed-window rate limiter keyed by client IP.
 * Expired entries are pruned opportunistically, and the underlying Map is
 * capped at `maxEntries` so rotating-IP floods cannot exhaust server memory.
 */
export function createRateLimiter({
  maxRequests,
  windowMs,
  maxEntries = DEFAULT_MAX_ENTRIES,
  now = () => Date.now(),
}: RateLimiterOptions): RateLimiter {
  if (!Number.isInteger(maxRequests) || maxRequests < 1) {
    throw new RangeError("maxRequests must be a positive integer")
  }
  if (!Number.isFinite(windowMs) || windowMs <= 0) {
    throw new RangeError("windowMs must be a positive number")
  }
  if (!Number.isInteger(maxEntries) || maxEntries < 1) {
    throw new RangeError("maxEntries must be a positive integer")
  }

  const store = new Map<string, { count: number; resetAt: number }>()

  function pruneExpiredFromFront(currentTime: number) {
    for (const [entryKey, entry] of store) {
      if (entry.resetAt <= currentTime) {
        store.delete(entryKey)
      } else {
        break
      }
    }
  }

  function evictForCapacity(currentTime: number) {
    // Sweep all expired entries first (handles non-monotonic clocks safely).
    for (const [entryKey, entry] of store) {
      if (entry.resetAt <= currentTime) {
        store.delete(entryKey)
      }
    }

    // If still at capacity, evict the oldest entries first.
    while (store.size >= maxEntries) {
      const oldestKey = store.keys().next().value
      if (oldestKey === undefined) break
      store.delete(oldestKey)
    }
  }

  return {
    check(key: string): RateLimitResult {
      const currentTime = now()
      pruneExpiredFromFront(currentTime)

      const existing = store.get(key)
      if (existing && existing.resetAt > currentTime) {
        if (existing.count >= maxRequests) {
          return {
            allowed: false,
            remaining: 0,
            resetAt: existing.resetAt,
          }
        }

        existing.count += 1
        return {
          allowed: true,
          remaining: maxRequests - existing.count,
          resetAt: existing.resetAt,
        }
      }

      // Remove expired entry before re-inserting so Map stays ordered by resetAt.
      if (existing) {
        store.delete(key)
      }

      if (store.size >= maxEntries) {
        evictForCapacity(currentTime)
      }

      const resetAt = currentTime + windowMs
      store.set(key, { count: 1, resetAt })

      return {
        allowed: true,
        remaining: maxRequests - 1,
        resetAt,
      }
    },

    size() {
      return store.size
    },

    reset() {
      store.clear()
    },
  }
}

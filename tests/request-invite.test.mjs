import assert from "node:assert/strict"
import { register } from "node:module"
import test from "node:test"

import { createRateLimiter, extractClientIp } from "../src/server/rate-limit.ts"

const rateLimitUrl = new URL("../src/server/rate-limit.ts", import.meta.url)
  .href

const loaderSource = `
const rateLimitUrl = ${JSON.stringify(rateLimitUrl)};
const mocks = {
  "next/cache": "mock:next-cache",
  "next/headers": "mock:next-headers",
  "@/server/db/queries": "mock:db-queries",
};

export async function resolve(specifier, context, nextResolve) {
  if (specifier === "@/server/rate-limit") {
    return { url: rateLimitUrl, shortCircuit: true };
  }
  if (specifier in mocks) {
    return { url: mocks[specifier], shortCircuit: true };
  }
  return nextResolve(specifier, context);
}

export async function load(url, context, nextLoad) {
  if (url === "mock:next-cache") {
    return {
      format: "module",
      shortCircuit: true,
      source: \`
        export function revalidatePath(path) {
          globalThis.__requestInviteTestMocks.revalidatePath(path);
        }
      \`,
    };
  }
  if (url === "mock:next-headers") {
    return {
      format: "module",
      shortCircuit: true,
      source: \`
        export async function headers() {
          return globalThis.__requestInviteTestMocks.headers();
        }
      \`,
    };
  }
  if (url === "mock:db-queries") {
    return {
      format: "module",
      shortCircuit: true,
      source: \`
        export async function isExistingUser(email) {
          return globalThis.__requestInviteTestMocks.isExistingUser(email);
        }
        export async function isEmailInvited(email) {
          return globalThis.__requestInviteTestMocks.isEmailInvited(email);
        }
        export async function hasExistingRequest(email) {
          return globalThis.__requestInviteTestMocks.hasExistingRequest(email);
        }
        export async function createInviteRequest(email) {
          return globalThis.__requestInviteTestMocks.createInviteRequest(email);
        }
      \`,
    };
  }
  return nextLoad(url, context);
}
`

register(`data:text/javascript,${encodeURIComponent(loaderSource)}`)

const { requestInvite } =
  await import("../src/server/actions/request-invite.ts")

let nextTestIpOctet = 1
function uniqueIp() {
  const octet = nextTestIpOctet++
  return `198.51.100.${octet}`
}

function setupActionFixture({
  headersInit = { "x-forwarded-for": uniqueIp() },
  existingUsers = [],
  invitedEmails = [],
  existingRequests = [],
  onCreate,
} = {}) {
  const calls = {
    isExistingUser: [],
    isEmailInvited: [],
    hasExistingRequest: [],
    createInviteRequest: [],
    revalidatePath: [],
  }
  const existingUserSet = new Set(existingUsers.map((e) => e.toLowerCase()))
  const invitedSet = new Set(invitedEmails.map((e) => e.toLowerCase()))
  const requestSet = new Set(existingRequests.map((e) => e.toLowerCase()))

  globalThis.__requestInviteTestMocks = {
    headers: () => new Headers(headersInit),
    revalidatePath: (path) => {
      calls.revalidatePath.push(path)
    },
    isExistingUser: async (email) => {
      calls.isExistingUser.push(email)
      return existingUserSet.has(email)
    },
    isEmailInvited: async (email) => {
      calls.isEmailInvited.push(email)
      return invitedSet.has(email)
    },
    hasExistingRequest: async (email) => {
      calls.hasExistingRequest.push(email)
      return requestSet.has(email)
    },
    createInviteRequest: async (email) => {
      calls.createInviteRequest.push(email)
      if (onCreate) {
        return await onCreate(email)
      }
      requestSet.add(email)
    },
  }

  return calls
}

// ── IP Header Extraction ────────────────────────────────────────────

test("extractClientIp uses the rightmost valid entry in x-forwarded-for", () => {
  assert.equal(
    extractClientIp(new Headers({ "x-forwarded-for": "203.0.113.10" })),
    "203.0.113.10",
  )
  // Spoofed leftmost entries must not override the proxy-appended rightmost IP
  assert.equal(
    extractClientIp(
      new Headers({ "x-forwarded-for": "1.1.1.1, 2.2.2.2, 203.0.113.10" }),
    ),
    "203.0.113.10",
  )
  assert.equal(
    extractClientIp(
      new Headers({
        "x-forwarded-for": "10.0.0.1, 2001:DB8::1 , garbage, ",
      }),
    ),
    "2001:db8::1",
  )
  assert.equal(
    extractClientIp(
      new Headers({ "x-forwarded-for": "10.0.0.1, 203.0.113.25:44321" }),
    ),
    "203.0.113.25",
  )
  assert.equal(
    extractClientIp(
      new Headers({ "x-forwarded-for": "10.0.0.1, [2001:db8::2]:8080" }),
    ),
    "2001:db8::2",
  )
})

test("extractClientIp resists long spoofed x-forwarded-for prefixes", () => {
  const longSpoofedPrefix = "192.0.2.1, ".repeat(300)
  assert.ok(longSpoofedPrefix.length > 2000)
  assert.equal(
    extractClientIp(
      new Headers({
        "x-forwarded-for": `${longSpoofedPrefix}203.0.113.77`,
      }),
    ),
    "203.0.113.77",
  )

  const longGarbagePrefix = "x".repeat(2500)
  assert.equal(
    extractClientIp(
      new Headers({
        "x-forwarded-for": `${longGarbagePrefix}, 203.0.113.88`,
      }),
    ),
    "203.0.113.88",
  )

  // A truncated IP fragment at the tail boundary must not be mistaken for a valid IP
  const invalidSuffix = `,${"invalid,".repeat(126)}invalid`
  const cutBoundaryHeader = `199.1.2.3${invalidSuffix}`
  assert.equal(cutBoundaryHeader.length, 1025)
  assert.equal(
    extractClientIp(new Headers({ "x-forwarded-for": cutBoundaryHeader })),
    "unknown",
  )
})

test("extractClientIp falls back to x-real-ip and then unknown", () => {
  assert.equal(
    extractClientIp(new Headers({ "x-real-ip": "198.51.100.77" })),
    "198.51.100.77",
  )
  assert.equal(
    extractClientIp(
      new Headers({
        "x-forwarded-for": "not-an-ip, also-invalid",
        "x-real-ip": "198.51.100.88",
      }),
    ),
    "198.51.100.88",
  )
  assert.equal(
    extractClientIp(
      new Headers({
        "x-forwarded-for": "a".repeat(200),
        "x-real-ip": "invalid-ip",
      }),
    ),
    "unknown",
  )
  assert.equal(extractClientIp(new Headers()), "unknown")
})

// ── In-Memory Per-IP Rate Limiter ───────────────────────────────────

test("createRateLimiter enforces per-key limits and resets after window expires", () => {
  let now = 1_000_000
  const limiter = createRateLimiter({
    maxRequests: 3,
    windowMs: 60_000,
    now: () => now,
  })

  assert.deepEqual(limiter.check("203.0.113.1"), {
    allowed: true,
    remaining: 2,
    resetAt: 1_060_000,
  })
  assert.deepEqual(limiter.check("203.0.113.1"), {
    allowed: true,
    remaining: 1,
    resetAt: 1_060_000,
  })
  assert.deepEqual(limiter.check("203.0.113.1"), {
    allowed: true,
    remaining: 0,
    resetAt: 1_060_000,
  })
  assert.deepEqual(limiter.check("203.0.113.1"), {
    allowed: false,
    remaining: 0,
    resetAt: 1_060_000,
  })

  // Distinct IP is unaffected
  assert.equal(limiter.check("203.0.113.2").allowed, true)

  // Advancing past the window resets the key
  now = 1_060_000
  assert.deepEqual(limiter.check("203.0.113.1"), {
    allowed: true,
    remaining: 2,
    resetAt: 1_120_000,
  })
})

test("createRateLimiter fails closed at capacity without evicting active keys and recovers after expiry", () => {
  let now = 10_000
  const limiter = createRateLimiter({
    maxRequests: 2,
    windowMs: 1_000,
    maxEntries: 3,
    now: () => now,
  })

  // Exhaust 192.0.2.1 (earliest resetAt = 11_000)
  assert.equal(limiter.check("192.0.2.1").allowed, true)
  assert.equal(limiter.check("192.0.2.1").allowed, true)
  assert.equal(limiter.check("192.0.2.1").allowed, false)

  // Fill remaining two slots (192.0.2.2 resetAt = 11_100, 192.0.2.3 resetAt = 11_200)
  now += 100
  assert.equal(limiter.check("192.0.2.2").allowed, true)
  now += 100
  assert.equal(limiter.check("192.0.2.3").allowed, true)
  assert.equal(limiter.size(), 3)

  // Rotating-IP overflow must fail closed without mutating the Map or evicting active keys
  for (let i = 4; i <= 25; i++) {
    now += 10
    const overflow = limiter.check(`192.0.2.${i}`)
    assert.deepEqual(overflow, {
      allowed: false,
      remaining: 0,
      resetAt: 11_000,
    })
    assert.equal(limiter.size(), 3)
  }

  // Active exhausted key 192.0.2.1 was NOT evicted and remains rate-limited
  assert.deepEqual(limiter.check("192.0.2.1"), {
    allowed: false,
    remaining: 0,
    resetAt: 11_000,
  })
  // Existing non-exhausted key 192.0.2.2 can still use its remaining quota
  assert.deepEqual(limiter.check("192.0.2.2"), {
    allowed: true,
    remaining: 0,
    resetAt: 11_100,
  })
  assert.equal(limiter.size(), 3)

  // Once the earliest window expires, capacity recovers for new keys
  now = 11_000
  assert.deepEqual(limiter.check("192.0.2.99"), {
    allowed: true,
    remaining: 1,
    resetAt: 12_000,
  })
  assert.equal(limiter.size(), 3)

  // Once all prior windows expire, expired entries are pruned from the front
  now = 12_500
  assert.equal(limiter.check("192.0.2.100").allowed, true)
  assert.equal(limiter.size(), 1)
})

test("createRateLimiter handles backwards clock steps cleanly", () => {
  let now = 20_000
  const limiter = createRateLimiter({
    maxRequests: 1,
    windowMs: 1_000,
    maxEntries: 2,
    now: () => now,
  })

  assert.equal(limiter.check("192.0.2.1").allowed, true)
  now = 21_500
  assert.equal(limiter.check("192.0.2.2").allowed, true)
  assert.equal(limiter.size(), 1)

  // Step clock backwards; active entry remains active until its resetAt
  now = 21_000
  assert.equal(limiter.check("192.0.2.2").allowed, false)
  assert.equal(limiter.size(), 1)
})

test("createRateLimiter rejects invalid options", () => {
  assert.throws(
    () => createRateLimiter({ maxRequests: 0, windowMs: 1000 }),
    RangeError,
  )
  assert.throws(
    () => createRateLimiter({ maxRequests: 5, windowMs: 0 }),
    RangeError,
  )
  assert.throws(
    () => createRateLimiter({ maxRequests: 5, windowMs: 1000, maxEntries: 0 }),
    RangeError,
  )
})

// ── requestInvite Server Action ─────────────────────────────────────

test("requestInvite rejects invalid and oversized emails via Zod without querying the DB", async () => {
  const oversizedLocal = "a".repeat(60)
  const oversizedDomain = `${"b".repeat(60)}.${"c".repeat(60)}.${"d".repeat(60)}.example.com`
  const oversizedEmail = `${oversizedLocal}@${oversizedDomain}`
  assert.ok(oversizedEmail.length > 254)

  const invalidInputs = [
    "",
    "   ",
    "not-an-email",
    "missing-domain@",
    "@missing-local.com",
    "two@@example.com",
    "bad space@example.com",
    oversizedEmail,
    null,
    12345,
  ]

  for (const input of invalidInputs) {
    const calls = setupActionFixture()
    const result = await requestInvite(input)
    assert.equal(result.success, false, `expected failure for ${String(input)}`)
    assert.match(result.message, /valid email/i)
    assert.equal(calls.isExistingUser.length, 0)
    assert.equal(calls.isEmailInvited.length, 0)
    assert.equal(calls.hasExistingRequest.length, 0)
    assert.equal(calls.createInviteRequest.length, 0)
    assert.equal(calls.revalidatePath.length, 0)
  }
})

test("requestInvite normalizes valid emails and accepts up to 254 characters", async () => {
  const calls = setupActionFixture()
  const result = await requestInvite("  Alice.Example@EXAMPLE.COM  ")
  assert.equal(result.success, true)
  assert.deepEqual(calls.isExistingUser, ["alice.example@example.com"])
  assert.deepEqual(calls.createInviteRequest, ["alice.example@example.com"])
  assert.deepEqual(calls.revalidatePath, ["/settings"])

  // Exactly 254 characters is accepted (64-char local + @ + 189-char domain)
  const local64 = "a".repeat(64)
  const domain189 = `${"b".repeat(61)}.${"c".repeat(61)}.${"d".repeat(61)}.com`
  const exactMaxEmail = `${local64}@${domain189}`
  assert.equal(exactMaxEmail.length, 254)

  const maxCalls = setupActionFixture()
  const maxResult = await requestInvite(exactMaxEmail)
  assert.equal(maxResult.success, true)
  assert.deepEqual(maxCalls.createInviteRequest, [exactMaxEmail])
})

test("requestInvite returns the exact same uniform response across all four email states", async () => {
  const brandNewCalls = setupActionFixture()
  const brandNew = await requestInvite("new@example.com")

  const existingUserCalls = setupActionFixture({
    existingUsers: ["member@example.com"],
  })
  const existingUser = await requestInvite("member@example.com")

  const invitedCalls = setupActionFixture({
    invitedEmails: ["invited@example.com"],
  })
  const invited = await requestInvite("invited@example.com")

  const pendingCalls = setupActionFixture({
    existingRequests: ["pending@example.com"],
  })
  const pending = await requestInvite("pending@example.com")

  assert.equal(brandNew.success, true)
  assert.deepEqual(existingUser, brandNew)
  assert.deepEqual(invited, brandNew)
  assert.deepEqual(pending, brandNew)

  // Only the brand-new request inserts a row and revalidates /settings
  assert.deepEqual(brandNewCalls.createInviteRequest, ["new@example.com"])
  assert.deepEqual(brandNewCalls.revalidatePath, ["/settings"])

  assert.deepEqual(existingUserCalls.createInviteRequest, [])
  assert.deepEqual(existingUserCalls.revalidatePath, [])

  assert.deepEqual(invitedCalls.createInviteRequest, [])
  assert.deepEqual(invitedCalls.revalidatePath, [])

  assert.deepEqual(pendingCalls.createInviteRequest, [])
  assert.deepEqual(pendingCalls.revalidatePath, [])
})

test("requestInvite handles concurrent duplicate-insert races uniformly and rethrows other DB errors", async () => {
  const baselineCalls = setupActionFixture()
  const baseline = await requestInvite("baseline@example.com")
  assert.deepEqual(baselineCalls.createInviteRequest, ["baseline@example.com"])

  // Direct Postgres unique-violation error
  const directRaceCalls = setupActionFixture({
    onCreate: async () => {
      throw Object.assign(new Error("duplicate key value"), { code: "23505" })
    },
  })
  const directRace = await requestInvite("race1@example.com")
  assert.deepEqual(directRace, baseline)
  assert.deepEqual(directRaceCalls.revalidatePath, [])

  // Drizzle-wrapped error with Postgres unique violation in cause
  const wrappedRaceCalls = setupActionFixture({
    onCreate: async () => {
      const pgError = Object.assign(new Error("duplicate key value"), {
        code: "23505",
      })
      throw new Error("Failed query", { cause: pgError })
    },
  })
  const wrappedRace = await requestInvite("race2@example.com")
  assert.deepEqual(wrappedRace, baseline)
  assert.deepEqual(wrappedRaceCalls.revalidatePath, [])

  // Unrelated DB error must propagate
  setupActionFixture({
    onCreate: async () => {
      throw Object.assign(new Error("connection failure"), { code: "08006" })
    },
  })
  await assert.rejects(
    requestInvite("broken@example.com"),
    /connection failure/,
  )
})

test("requestInvite enforces per-IP rate limiting without leaking account state", async () => {
  const floodIp = uniqueIp()

  for (let i = 0; i < 5; i++) {
    setupActionFixture({
      // Rotating spoofed leftmost IP must not bypass the rightmost proxy IP limit
      headersInit: { "x-forwarded-for": `10.0.0.${i + 1}, ${floodIp}` },
      existingUsers: ["member@example.com"],
    })
    const res = await requestInvite(
      i === 0 ? "member@example.com" : `user${i}@example.com`,
    )
    assert.equal(res.success, true)
  }

  // 6th request from the same proxy IP is blocked even with a new spoofed leftmost IP
  const blockedCalls = setupActionFixture({
    headersInit: { "x-forwarded-for": `10.0.0.99, ${floodIp}` },
    existingUsers: ["member@example.com"],
  })
  const blocked = await requestInvite("member@example.com")
  assert.equal(blocked.success, false)
  assert.match(blocked.message, /too many requests/i)
  assert.doesNotMatch(blocked.message, /account|invited|already/i)
  assert.equal(blockedCalls.isExistingUser.length, 0)
  assert.equal(blockedCalls.createInviteRequest.length, 0)

  // A different IP via x-real-ip fallback still succeeds
  const otherCalls = setupActionFixture({
    headersInit: { "x-real-ip": uniqueIp() },
  })
  const other = await requestInvite("other@example.com")
  assert.equal(other.success, true)
  assert.deepEqual(otherCalls.createInviteRequest, ["other@example.com"])
})

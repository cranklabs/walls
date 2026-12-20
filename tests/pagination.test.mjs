import assert from "node:assert/strict"
import { register } from "node:module"
import test from "node:test"

import {
  buildCursorPage,
  clampAdminPageSize,
  clampWallPageSize,
  DEFAULT_ADMIN_PAGE_SIZE,
  DEFAULT_WALL_PAGE_SIZE,
  MAX_ADMIN_PAGE_SIZE,
  MAX_WALL_PAGE_SIZE,
  MIN_ADMIN_PAGE_SIZE,
  MIN_WALL_PAGE_SIZE,
  nsfwFilterToMaxLevel,
  parseAdminInviteCursor,
  parseAdminInviteRequestCursor,
  parseAdminUserCursor,
  parseMaxNsfw,
  parseWallCursor,
  validateOptionalCursor,
  validatePageSize,
} from "../src/lib/pagination.ts"
import {
  appSettings,
  file,
  heart,
  invite,
  inviteRequest,
  users,
} from "../src/server/db/schema.ts"

const srcRootUrl = new URL("../src/", import.meta.url).href
const dbUrl = new URL("../src/server/db/index.ts", import.meta.url).href
const authUrl = new URL("../src/server/auth/index.ts", import.meta.url).href

const loaderSource = `
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

const srcRootUrl = ${JSON.stringify(srcRootUrl)};
const dbUrl = ${JSON.stringify(dbUrl)};
const authUrl = ${JSON.stringify(authUrl)};

function resolveTsTarget(candidateUrl) {
  const filePath = fileURLToPath(candidateUrl);
  if (existsSync(filePath + ".ts")) return candidateUrl + ".ts";
  if (existsSync(filePath + "/index.ts")) return candidateUrl + "/index.ts";
  return null;
}

export async function resolve(specifier, context, nextResolve) {
  if (specifier === "next/cache") {
    return { url: "mock:next-cache", shortCircuit: true };
  }

  let candidateUrl = null;
  if (specifier.startsWith("@/")) {
    candidateUrl = new URL(specifier.slice(2), srcRootUrl).href;
  } else if (specifier.startsWith("./") || specifier.startsWith("../") || specifier === ".") {
    if (context.parentURL && context.parentURL.startsWith("file:")) {
      candidateUrl = new URL(specifier === "." ? "./" : specifier, context.parentURL).href;
    }
  }

  if (candidateUrl) {
    const resolvedUrl = candidateUrl.endsWith(".ts")
      ? candidateUrl
      : resolveTsTarget(candidateUrl.replace(/\\/$/, ""));
    if (resolvedUrl === dbUrl) {
      return { url: "mock:db", shortCircuit: true };
    }
    if (resolvedUrl === authUrl) {
      return { url: "mock:auth", shortCircuit: true };
    }
    if (resolvedUrl) {
      return { url: resolvedUrl, shortCircuit: true };
    }
  }

  return nextResolve(specifier, context);
}

export async function load(url, context, nextLoad) {
  if (url === "mock:next-cache") {
    return {
      format: "module",
      shortCircuit: true,
      source: "export function cacheLife() {} export function revalidatePath() {}",
    };
  }
  if (url === "mock:auth") {
    return {
      format: "module",
      shortCircuit: true,
      source: \`
        export async function getSession() {
          return globalThis.__paginationTestMocks.getSession();
        }
      \`,
    };
  }
  if (url === "mock:db") {
    return {
      format: "module",
      shortCircuit: true,
      source: \`
        export const db = new Proxy({}, {
          get(_target, prop) {
            return globalThis.__paginationTestMocks.db[prop];
          },
        });
      \`,
    };
  }
  return nextLoad(url, context);
}
`

register(`data:text/javascript,${encodeURIComponent(loaderSource)}`)

const { loadHomepageWallsAction, loadMyWallsAction, loadProfileWallsAction } =
  await import("../src/server/actions/load-walls.ts")
const {
  loadAdminInviteRequestsPageAction,
  loadAdminInvitesPageAction,
  loadAdminUsersPageAction,
} = await import("../src/server/actions/load-admin-pages.ts")

function setupMocks({ session = null, selectHandler = () => [] } = {}) {
  const operations = []

  const db = {
    select(fields) {
      const op = {
        type: "select",
        fields,
        table: null,
        joins: [],
        where: null,
        orderBy: null,
        groupBy: null,
        limit: null,
      }
      const chain = {
        from(table) {
          op.table = table
          return chain
        },
        innerJoin(table, on) {
          op.joins.push({ kind: "inner", table, on })
          return chain
        },
        leftJoin(table, on) {
          op.joins.push({ kind: "left", table, on })
          return chain
        },
        where(condition) {
          op.where = condition
          return chain
        },
        orderBy(...cols) {
          op.orderBy = cols
          return chain
        },
        groupBy(...cols) {
          op.groupBy = cols
          return chain
        },
        limit(n) {
          op.limit = n
          return chain
        },
        then(resolve, reject) {
          operations.push(op)
          return Promise.resolve(selectHandler(op)).then(resolve, reject)
        },
      }
      return chain
    },
  }

  globalThis.__paginationTestMocks = {
    getSession: () => session,
    db,
  }

  return { operations }
}

function collectSqlColumnNames(sqlNode, out = new Set()) {
  if (!sqlNode || typeof sqlNode !== "object") return out
  if ("name" in sqlNode && typeof sqlNode.name === "string") {
    out.add(sqlNode.name)
  }
  if (Array.isArray(sqlNode.queryChunks)) {
    for (const chunk of sqlNode.queryChunks) {
      collectSqlColumnNames(chunk, out)
    }
  }
  return out
}

// ── Pagination primitives ───────────────────────────────────────────

test("limit clamping enforces wall [1, 48] and admin [1, 100] bounds", () => {
  assert.equal(DEFAULT_WALL_PAGE_SIZE, 30)
  assert.equal(MIN_WALL_PAGE_SIZE, 1)
  assert.equal(MAX_WALL_PAGE_SIZE, 48)
  assert.equal(DEFAULT_ADMIN_PAGE_SIZE, 25)
  assert.equal(MIN_ADMIN_PAGE_SIZE, 1)
  assert.equal(MAX_ADMIN_PAGE_SIZE, 100)

  assert.equal(clampWallPageSize(undefined), 30)
  assert.equal(clampWallPageSize(0), 1)
  assert.equal(clampWallPageSize(-10), 1)
  assert.equal(clampWallPageSize(1), 1)
  assert.equal(clampWallPageSize(12.9), 12)
  assert.equal(clampWallPageSize(48), 48)
  assert.equal(clampWallPageSize(500), 48)
  assert.equal(clampWallPageSize(Number.NaN), 30)
  assert.equal(clampWallPageSize(Number.POSITIVE_INFINITY), 30)

  assert.equal(clampAdminPageSize(undefined), 25)
  assert.equal(clampAdminPageSize(0), 1)
  assert.equal(clampAdminPageSize(-3), 1)
  assert.equal(clampAdminPageSize(25), 25)
  assert.equal(clampAdminPageSize(100), 100)
  assert.equal(clampAdminPageSize(250), 100)
  assert.equal(clampAdminPageSize(Number.NaN), 25)

  const bounds = { defaultSize: 30, min: 1, max: 48 }
  assert.deepEqual(validatePageSize(undefined, bounds), { ok: true, limit: 30 })
  assert.deepEqual(validatePageSize(null, bounds), { ok: true, limit: 30 })
  assert.deepEqual(validatePageSize(999, bounds), { ok: true, limit: 48 })
  assert.deepEqual(validatePageSize(0, bounds), { ok: true, limit: 1 })
  assert.deepEqual(validatePageSize("30", bounds), { ok: false })
  assert.deepEqual(validatePageSize(Number.NaN, bounds), { ok: false })
  assert.deepEqual(validatePageSize(Number.POSITIVE_INFINITY, bounds), {
    ok: false,
  })
})

test("nsfwFilterToMaxLevel and parseMaxNsfw map and validate levels strictly", () => {
  assert.equal(nsfwFilterToMaxLevel("none"), 0)
  assert.equal(nsfwFilterToMaxLevel("mild"), 1)
  assert.equal(nsfwFilterToMaxLevel("all"), 2)

  assert.deepEqual(parseMaxNsfw(undefined), { ok: true, maxNsfw: undefined })
  assert.deepEqual(parseMaxNsfw(null), { ok: true, maxNsfw: undefined })
  assert.deepEqual(parseMaxNsfw(0), { ok: true, maxNsfw: 0 })
  assert.deepEqual(parseMaxNsfw(1), { ok: true, maxNsfw: 1 })
  assert.deepEqual(parseMaxNsfw(2), { ok: true, maxNsfw: 2 })
  for (const invalid of [-1, 3, 1.5, "0", "all", true, {}]) {
    assert.deepEqual(parseMaxNsfw(invalid), { ok: false }, String(invalid))
  }
})

test("cursor parsers accept valid cursors and reject malformed inputs", () => {
  assert.deepEqual(
    parseWallCursor({ uploadedAt: "2026-06-01T12:00:00.123456Z", id: 42 }),
    { uploadedAt: "2026-06-01T12:00:00.123456Z", id: 42 },
  )
  assert.deepEqual(
    parseWallCursor({
      uploadedAt: "2026-06-01T12:00:00Z",
      id: 1,
      extra: "ignored",
    }),
    { uploadedAt: "2026-06-01T12:00:00Z", id: 1 },
  )
  for (const bad of [
    null,
    undefined,
    "2026-06-01T12:00:00Z",
    [],
    { uploadedAt: "not-a-date", id: 1 },
    { uploadedAt: "2026-02-31T12:00:00Z", id: 1 },
    { uploadedAt: "2026-13-01T12:00:00Z", id: 1 },
    { uploadedAt: "2026-06-01 12:00:00", id: 1 },
    { uploadedAt: "2026-06-01T12:00:00+05:30", id: 1 },
    { uploadedAt: "2026-06-01T12:00:00+16:00", id: 1 },
    { uploadedAt: "2026-06-01T12:00:00+20:00", id: 1 },
    { uploadedAt: "2026-06-01T12:00:00-16:00", id: 1 },
    { uploadedAt: "2026-06-01T12:00:00Z", id: 0 },
    { uploadedAt: "2026-06-01T12:00:00Z", id: -5 },
    { uploadedAt: "2026-06-01T12:00:00Z", id: 1.5 },
    { uploadedAt: "2026-06-01T12:00:00Z", id: 2_147_483_648 },
    { uploadedAt: "2026-06-01T12:00:00Z", id: "42" },
  ]) {
    assert.equal(parseWallCursor(bad), null, JSON.stringify(bad))
  }

  for (const offsetTs of [
    "2026-06-01T12:00:00+05:30",
    "2026-06-01T12:00:00+16:00",
    "2026-06-01T12:00:00+20:00",
    "2026-06-01T12:00:00-16:00",
  ]) {
    assert.equal(
      parseAdminUserCursor({ sortAt: offsetTs, id: "user_1" }),
      null,
      offsetTs,
    )
    assert.equal(
      parseAdminInviteRequestCursor({ requestedAt: offsetTs, id: 1 }),
      null,
      offsetTs,
    )
    assert.equal(
      parseAdminInviteCursor({ invitedAt: offsetTs, id: 1 }),
      null,
      offsetTs,
    )
  }

  assert.deepEqual(
    parseAdminUserCursor({
      sortAt: "2026-06-01T12:00:00.000000Z",
      id: "user_123",
    }),
    { sortAt: "2026-06-01T12:00:00.000000Z", id: "user_123" },
  )
  assert.equal(
    parseAdminUserCursor({ sortAt: "2026-06-01T12:00:00Z", id: "" }),
    null,
  )
  assert.equal(
    parseAdminUserCursor({ sortAt: "2026-06-01T12:00:00Z", id: "bad\0id" }),
    null,
  )
  assert.equal(
    parseAdminUserCursor({
      sortAt: "2026-06-01T12:00:00Z",
      id: "x".repeat(256),
    }),
    null,
  )

  assert.deepEqual(
    parseAdminInviteRequestCursor({
      requestedAt: "2026-06-01T12:00:00Z",
      id: 7,
    }),
    { requestedAt: "2026-06-01T12:00:00Z", id: 7 },
  )
  assert.equal(
    parseAdminInviteRequestCursor({
      requestedAt: "2026-06-01T12:00:00Z",
      id: 0,
    }),
    null,
  )

  assert.deepEqual(
    parseAdminInviteCursor({ invitedAt: "2026-06-01T12:00:00Z", id: 9 }),
    { invitedAt: "2026-06-01T12:00:00Z", id: 9 },
  )
  assert.equal(parseAdminInviteCursor({ invitedAt: "invalid", id: 9 }), null)

  assert.deepEqual(validateOptionalCursor(undefined, parseWallCursor), {
    ok: true,
    cursor: null,
  })
  assert.deepEqual(validateOptionalCursor(null, parseWallCursor), {
    ok: true,
    cursor: null,
  })
  assert.deepEqual(validateOptionalCursor({ bad: true }, parseWallCursor), {
    ok: false,
  })
})

test("buildCursorPage applies the limit + 1 pattern without mutating input", () => {
  const getCursor = (row) => ({ uploadedAt: row.t, id: row.id })

  assert.deepEqual(buildCursorPage([], 3, getCursor), {
    items: [],
    nextCursor: null,
  })

  const two = [
    { id: 10, t: "2026-01-02T00:00:00Z" },
    { id: 9, t: "2026-01-01T00:00:00Z" },
  ]
  assert.deepEqual(buildCursorPage(two, 3, getCursor), {
    items: two,
    nextCursor: null,
  })

  const exact = [
    { id: 10, t: "2026-01-03T00:00:00Z" },
    { id: 9, t: "2026-01-02T00:00:00Z" },
    { id: 8, t: "2026-01-01T00:00:00Z" },
  ]
  assert.deepEqual(buildCursorPage(exact, 3, getCursor), {
    items: exact,
    nextCursor: null,
  })

  const plusOne = [...exact, { id: 7, t: "2025-12-31T00:00:00Z" }]
  const page = buildCursorPage(plusOne, 3, getCursor)
  assert.equal(plusOne.length, 4)
  assert.deepEqual(page, {
    items: exact,
    nextCursor: { uploadedAt: "2026-01-01T00:00:00Z", id: 8 },
  })
})

// ── Gallery Server Action auth & validation guards ──────────────────

test("loadHomepageWallsAction enforces guest viewing policy and blocks blocked users", async () => {
  // Signed-out when guest viewing is disabled -> denied before querying walls_file
  {
    const { operations } = setupMocks({
      session: null,
      selectHandler: (op) => {
        if (op.table === appSettings) return [{ value: "false" }]
        throw new Error("Should not query walls_file when guest viewing is off")
      },
    })
    const res = await loadHomepageWallsAction({ maxNsfw: 0 })
    assert.deepEqual(res, { ok: false, error: "Not authorized" })
    assert.deepEqual(
      operations.map((o) => o.table),
      [appSettings],
    )
  }

  // Signed-out when guest viewing is enabled -> allowed, never selects base64, and batches heart counts
  {
    let heartOp = null
    const { operations } = setupMocks({
      session: null,
      selectHandler: (op) => {
        if (op.table === appSettings) return [{ value: "true" }]
        if (op.table === file) {
          assert.equal("base64" in op.fields, false)
          assert.equal(op.limit, 3)
          return [
            {
              id: 3,
              name: "c.jpg",
              nsfw: 0,
              width: 3840,
              height: 2160,
              size: 2_500_000,
              viewCount: 120,
              publicVisibility: true,
              uploadedAtCursor: "2026-01-03T00:00:00.000000Z",
            },
            {
              id: 2,
              name: "b.jpg",
              nsfw: 0,
              width: 2560,
              height: 1440,
              size: 1_200_000,
              viewCount: 45,
              publicVisibility: true,
              uploadedAtCursor: "2026-01-02T00:00:00.000000Z",
            },
            {
              id: 1,
              name: "a.jpg",
              nsfw: 0,
              width: 1920,
              height: 1080,
              size: 800_000,
              viewCount: 10,
              publicVisibility: true,
              uploadedAtCursor: "2026-01-01T00:00:00.000000Z",
            },
          ]
        }
        if (op.table === heart) {
          heartOp = op
          return [{ fileId: 3, count: 7 }]
        }
        return []
      },
    })
    const res = await loadHomepageWallsAction({ maxNsfw: 0, limit: 2 })
    assert.deepEqual(res, {
      ok: true,
      items: [
        {
          id: 3,
          name: "c.jpg",
          nsfw: 0,
          width: 3840,
          height: 2160,
          size: 2_500_000,
          viewCount: 120,
          uploadedAt: "2026-01-03T00:00:00.000000Z",
          publicVisibility: true,
          heartCount: 7,
        },
        {
          id: 2,
          name: "b.jpg",
          nsfw: 0,
          width: 2560,
          height: 1440,
          size: 1_200_000,
          viewCount: 45,
          uploadedAt: "2026-01-02T00:00:00.000000Z",
          publicVisibility: true,
          heartCount: 0,
        },
      ],
      nextCursor: { uploadedAt: "2026-01-02T00:00:00.000000Z", id: 2 },
    })
    assert.deepEqual(
      operations.map((o) => o.table),
      [appSettings, file, heart],
    )
    assert.ok(
      heartOp?.where,
      "expected walls_heart count query to have a WHERE clause",
    )
    assert.equal(collectSqlColumnNames(heartOp.where).has("file_id"), true)
    assert.ok(
      Array.isArray(heartOp?.groupBy) && heartOp.groupBy.length === 1,
      "expected walls_heart count query to GROUP BY file_id",
    )
  }

  // Empty homepage skips walls_heart query completely
  {
    const { operations } = setupMocks({
      session: { user: { id: "u1", isAdmin: false, blocked: false } },
      selectHandler: (op) => {
        if (op.table === file) return []
        throw new Error("Should not query walls_heart when wall page is empty")
      },
    })
    const res = await loadHomepageWallsAction({ maxNsfw: 0 })
    assert.deepEqual(res, { ok: true, items: [], nextCursor: null })
    assert.deepEqual(
      operations.map((o) => o.table),
      [file],
    )
  }

  // Signed-in blocked user -> denied with 0 DB queries
  {
    const { operations } = setupMocks({
      session: { user: { id: "u-blocked", isAdmin: false, blocked: true } },
    })
    const res = await loadHomepageWallsAction()
    assert.deepEqual(res, { ok: false, error: "Account is blocked" })
    assert.equal(operations.length, 0)
  }

  // Signed-in active user -> skips appSettings check and rejects malformed cursor before querying file
  {
    const { operations } = setupMocks({
      session: { user: { id: "u1", isAdmin: false, blocked: false } },
    })
    const badCursor = await loadHomepageWallsAction({
      cursor: { uploadedAt: "bad", id: 1 },
    })
    assert.deepEqual(badCursor, {
      ok: false,
      error: "Invalid pagination cursor",
    })
    const badNsfw = await loadHomepageWallsAction({ maxNsfw: 99 })
    assert.deepEqual(badNsfw, { ok: false, error: "Invalid NSFW filter" })
    assert.equal(operations.length, 0)
  }
})

test("loadMyWallsAction requires an active signed-in session and validates input", async () => {
  {
    const { operations } = setupMocks({ session: null })
    assert.deepEqual(await loadMyWallsAction(), {
      ok: false,
      error: "Not authenticated",
    })
    assert.equal(operations.length, 0)
  }

  {
    const { operations } = setupMocks({
      session: { user: { id: "u1", blocked: true } },
    })
    assert.deepEqual(await loadMyWallsAction(), {
      ok: false,
      error: "Account is blocked",
    })
    assert.equal(operations.length, 0)
  }

  {
    const { operations } = setupMocks({
      session: { user: { id: "u1", blocked: false } },
      selectHandler: (op) => {
        if (op.table === file) {
          assert.equal("base64" in op.fields, false)
          assert.equal(op.limit, DEFAULT_WALL_PAGE_SIZE + 1)
          return [
            {
              id: 5,
              name: "mine.jpg",
              nsfw: 1,
              width: 1920,
              height: 1080,
              size: 512_000,
              viewCount: 33,
              publicVisibility: false,
              uploadedAtCursor: "2026-01-05T00:00:00.000000Z",
            },
          ]
        }
        if (op.table === heart) {
          return [{ fileId: 5, count: 2 }]
        }
        throw new Error("Unexpected table queried")
      },
    })
    const res = await loadMyWallsAction({ maxNsfw: 1 })
    assert.deepEqual(res, {
      ok: true,
      items: [
        {
          id: 5,
          name: "mine.jpg",
          nsfw: 1,
          width: 1920,
          height: 1080,
          size: 512_000,
          viewCount: 33,
          uploadedAt: "2026-01-05T00:00:00.000000Z",
          publicVisibility: false,
          heartCount: 2,
        },
      ],
      nextCursor: null,
    })
    assert.deepEqual(
      operations.map((o) => o.table),
      [file, heart],
    )
  }
})

test("loadProfileWallsAction enforces guest access and derives includePrivate strictly server-side", async () => {
  // Guest viewing disabled -> denied
  {
    const { operations } = setupMocks({
      session: null,
      selectHandler: (op) =>
        op.table === appSettings ? [{ value: "false" }] : [],
    })
    assert.deepEqual(await loadProfileWallsAction({ userId: "owner-1" }), {
      ok: false,
      error: "Not authorized",
    })
    assert.deepEqual(
      operations.map((o) => o.table),
      [appSettings],
    )
  }

  // Non-owner non-admin cannot forge includePrivate=true
  {
    let whereColumns = new Set()
    setupMocks({
      session: { user: { id: "other-user", isAdmin: false, blocked: false } },
      selectHandler: (op) => {
        assert.equal(op.table, file)
        whereColumns = collectSqlColumnNames(op.where)
        return []
      },
    })
    const res = await loadProfileWallsAction({
      userId: "owner-1",
      // Extra client-supplied field must be ignored
      includePrivate: true,
    })
    assert.deepEqual(res, { ok: true, items: [], nextCursor: null })
    assert.equal(whereColumns.has("public_visibility"), true)
  }

  // Owner and admin get includePrivate=true (no public_visibility filter)
  for (const session of [
    { user: { id: "owner-1", isAdmin: false, blocked: false } },
    { user: { id: "admin-1", isAdmin: true, blocked: false } },
  ]) {
    let whereColumns = new Set()
    setupMocks({
      session,
      selectHandler: (op) => {
        if (op.table === file) {
          assert.equal("base64" in op.fields, false)
          whereColumns = collectSqlColumnNames(op.where)
          return [
            {
              id: 10,
              name: "secret.jpg",
              nsfw: 0,
              width: 3440,
              height: 1440,
              size: 1_500_000,
              viewCount: 88,
              publicVisibility: false,
              uploadedAtCursor: "2026-01-10T00:00:00.000000Z",
            },
          ]
        }
        if (op.table === heart) {
          return [{ fileId: 10, count: 4 }]
        }
        return []
      },
    })
    const res = await loadProfileWallsAction({ userId: "owner-1", maxNsfw: 0 })
    assert.deepEqual(res, {
      ok: true,
      items: [
        {
          id: 10,
          name: "secret.jpg",
          nsfw: 0,
          width: 3440,
          height: 1440,
          size: 1_500_000,
          viewCount: 88,
          uploadedAt: "2026-01-10T00:00:00.000000Z",
          publicVisibility: false,
          heartCount: 4,
          isPrivate: true,
        },
      ],
      nextCursor: null,
    })
    assert.equal(whereColumns.has("public_visibility"), false)
  }

  // Invalid userId rejected
  {
    const { operations } = setupMocks({
      session: { user: { id: "u1", isAdmin: false, blocked: false } },
    })
    assert.deepEqual(await loadProfileWallsAction({ userId: "" }), {
      ok: false,
      error: "Invalid user",
    })
    assert.equal(operations.length, 0)
  }
})

// ── Admin Server Action auth & validation guards ────────────────────

test("admin pagination actions reject signed-out, non-admin, and blocked admin callers", async () => {
  const deniedSessions = [
    null,
    { user: { id: "u1", isAdmin: false, blocked: false } },
    { user: { id: "admin-blocked", isAdmin: true, blocked: true } },
  ]

  for (const session of deniedSessions) {
    const { operations } = setupMocks({ session })
    assert.deepEqual(await loadAdminUsersPageAction(), {
      ok: false,
      error: "Not authorized",
    })
    assert.deepEqual(await loadAdminInviteRequestsPageAction(), {
      ok: false,
      error: "Not authorized",
    })
    assert.deepEqual(await loadAdminInvitesPageAction(), {
      ok: false,
      error: "Not authorized",
    })
    assert.equal(operations.length, 0)
  }
})

test("admin pagination actions validate cursors and scope user upload counts to page IDs", async () => {
  const adminSession = {
    user: { id: "admin-1", isAdmin: true, blocked: false },
  }

  // Invalid cursors rejected before hitting DB
  {
    const { operations } = setupMocks({ session: adminSession })
    assert.deepEqual(
      await loadAdminUsersPageAction({ cursor: { sortAt: "bad", id: "u1" } }),
      { ok: false, error: "Invalid pagination cursor" },
    )
    assert.deepEqual(
      await loadAdminInviteRequestsPageAction({
        cursor: { requestedAt: "2026-01-01T00:00:00Z", id: -1 },
      }),
      { ok: false, error: "Invalid pagination cursor" },
    )
    assert.deepEqual(
      await loadAdminInvitesPageAction({
        cursor: { invitedAt: "2026-01-01T00:00:00Z", id: 0 },
      }),
      { ok: false, error: "Invalid pagination cursor" },
    )
    assert.equal(operations.length, 0)
  }

  // Empty users page skips walls_file GROUP BY completely
  {
    const { operations } = setupMocks({
      session: adminSession,
      selectHandler: (op) => {
        if (op.table === users && "count" in op.fields) return [{ count: 0 }]
        if (op.table === users) return []
        throw new Error("Should not query walls_file when user page is empty")
      },
    })
    const res = await loadAdminUsersPageAction({ limit: 10 })
    assert.deepEqual(res, {
      ok: true,
      items: [],
      nextCursor: null,
      totalCount: 0,
    })
    assert.equal(
      operations.some((op) => op.table === file),
      false,
    )
  }

  // Non-empty users page scopes file counts with WHERE uploaded_by IN (...)
  {
    let fileOp = null
    const joinedAt = new Date("2026-02-01T00:00:00.000Z")
    setupMocks({
      session: adminSession,
      selectHandler: (op) => {
        if (op.table === users && "count" in op.fields) return [{ count: 3 }]
        if (op.table === users) {
          assert.equal(op.limit, 2)
          return [
            {
              id: "u2",
              name: "Bob",
              email: "bob@example.com",
              image: null,
              joinedAt,
              isAdmin: false,
              blocked: false,
              lastSeen: null,
              sortAtCursor: "2026-02-01T00:00:00.000000Z",
            },
            {
              id: "u1",
              name: "Ada",
              email: "ada@example.com",
              image: null,
              joinedAt,
              isAdmin: true,
              blocked: false,
              lastSeen: null,
              sortAtCursor: "2026-01-01T00:00:00.000000Z",
            },
          ]
        }
        if (op.table === file) {
          fileOp = op
          return [{ uploadedBy: "u2", count: 4 }]
        }
        return []
      },
    })
    const res = await loadAdminUsersPageAction({ limit: 1 })
    assert.equal(res.ok, true)
    assert.equal(res.totalCount, 3)
    assert.deepEqual(res.nextCursor, {
      sortAt: "2026-02-01T00:00:00.000000Z",
      id: "u2",
    })
    assert.equal(res.items.length, 1)
    assert.equal(res.items[0].wallCount, 4)
    assert.ok(
      fileOp?.where,
      "expected walls_file count query to have a WHERE clause",
    )
    assert.equal(collectSqlColumnNames(fileOp.where).has("uploaded_by"), true)
  }

  // Invite requests & invite list return counted pages
  {
    const ts = new Date("2026-03-01T00:00:00.000Z")
    setupMocks({
      session: adminSession,
      selectHandler: (op) => {
        if (op.table === inviteRequest && "count" in op.fields)
          return [{ count: 5 }]
        if (op.table === inviteRequest) {
          return [
            {
              id: 2,
              email: "req2@example.com",
              requestedAt: ts,
              requestedAtCursor: "2026-03-01T00:00:00.000000Z",
            },
          ]
        }
        if (op.table === invite && "count" in op.fields) return [{ count: 2 }]
        if (op.table === invite) {
          return [
            {
              id: 1,
              email: "inv1@example.com",
              invitedBy: "admin-1",
              invitedAt: ts,
              inviterName: "Admin",
              invitedAtCursor: "2026-03-01T00:00:00.000000Z",
            },
          ]
        }
        return []
      },
    })
    const reqs = await loadAdminInviteRequestsPageAction({ limit: 10 })
    assert.equal(reqs.ok, true)
    assert.equal(reqs.totalCount, 5)
    assert.equal(reqs.nextCursor, null)

    const invs = await loadAdminInvitesPageAction({ limit: 10 })
    assert.equal(invs.ok, true)
    assert.equal(invs.totalCount, 2)
    assert.equal(invs.nextCursor, null)
  }
})

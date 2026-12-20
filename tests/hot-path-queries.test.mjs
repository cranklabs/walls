import assert from "node:assert/strict"
import { register } from "node:module"
import test from "node:test"

import {
  appSettings,
  file,
  imageAccess,
  settings,
  shareLink,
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
      source: \`
        export function revalidatePath(path) {
          globalThis.__hotPathTestMocks.revalidatePath(path);
        }
        export function cacheLife() {}
      \`,
    };
  }
  if (url === "mock:auth") {
    return {
      format: "module",
      shortCircuit: true,
      source: \`
        export async function getSession() {
          return globalThis.__hotPathTestMocks.getSession();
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
            return globalThis.__hotPathTestMocks.db[prop];
          },
        });
      \`,
    };
  }
  return nextLoad(url, context);
}
`

register(`data:text/javascript,${encodeURIComponent(loaderSource)}`)

const { _getSettings, _getRedirectToMyWallCurrentUser, defaultSettings } =
  await import("../src/server/settings.ts")
const { setSelfAbsorbedMode } =
  await import("../src/server/actions/toggle-self-absorbed.ts")
const { getImageMd } = await import("../src/server/db/queries.ts")
const { checkImageAccess } = await import("../src/server/image-access.ts")

function setupMocks({
  session = null,
  selectHandler = () => [],
  insertHandler = () => [],
  updateHandler = () => [],
} = {}) {
  const operations = []
  const revalidated = []

  const db = {
    select(fields) {
      const op = {
        type: "select",
        fields,
        table: null,
        joins: [],
        where: null,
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
    insert(table) {
      const op = {
        type: "insert",
        table,
        values: null,
        onConflictDoUpdate: null,
        onConflictDoNothing: false,
      }
      const chain = {
        values(vals) {
          op.values = vals
          return chain
        },
        onConflictDoUpdate(config) {
          op.onConflictDoUpdate = config
          return chain
        },
        onConflictDoNothing() {
          op.onConflictDoNothing = true
          return chain
        },
        then(resolve, reject) {
          operations.push(op)
          return Promise.resolve(insertHandler(op)).then(resolve, reject)
        },
      }
      return chain
    },
    update(table) {
      const op = {
        type: "update",
        table,
        set: null,
        where: null,
      }
      const chain = {
        set(vals) {
          op.set = vals
          return chain
        },
        where(condition) {
          op.where = condition
          return chain
        },
        then(resolve, reject) {
          operations.push(op)
          return Promise.resolve(updateHandler(op)).then(resolve, reject)
        },
      }
      return chain
    },
  }

  globalThis.__hotPathTestMocks = {
    getSession: () => session,
    revalidatePath: (path) => revalidated.push(path),
    db,
  }

  return { operations, revalidated }
}

// ── _getSettings & setSelfAbsorbedMode ──────────────────────────────

test("_getSettings returns default settings on missing row with 1 SELECT and 0 writes", async () => {
  const { operations } = setupMocks({
    selectHandler: () => [],
  })

  const result = await _getSettings("user-new")

  assert.deepEqual(result, defaultSettings("user-new"))
  assert.deepEqual(result, {
    userId: "user-new",
    redirectToMyWall: false,
    defaultPublicVisibility: false,
  })
  assert.equal(operations.length, 1)
  assert.equal(operations[0].type, "select")
  assert.equal(operations[0].table, settings)
  assert.equal(operations[0].limit, 1)
})

test("_getSettings handles concurrent first visits without writes or PK races", async () => {
  const { operations } = setupMocks({
    selectHandler: () => [],
  })

  const results = await Promise.all([
    _getSettings("user-concurrent"),
    _getSettings("user-concurrent"),
    _getSettings("user-concurrent"),
  ])

  for (const result of results) {
    assert.deepEqual(result, {
      userId: "user-concurrent",
      redirectToMyWall: false,
      defaultPublicVisibility: false,
    })
  }
  assert.equal(operations.length, 3)
  assert.equal(
    operations.every((op) => op.type === "select" && op.table === settings),
    true,
  )
})

test("_getSettings returns persisted settings row when present", async () => {
  const stored = {
    userId: "user-existing",
    redirectToMyWall: true,
    defaultPublicVisibility: true,
  }
  const { operations } = setupMocks({
    selectHandler: () => [stored],
  })

  const result = await _getSettings("user-existing")

  assert.deepEqual(result, stored)
  assert.equal(operations.length, 1)
  assert.equal(operations[0].type, "select")
})

test("_getRedirectToMyWallCurrentUser skips DB when signed out and reads once when signed in", async () => {
  const signedOut = setupMocks({ session: null })
  assert.equal(await _getRedirectToMyWallCurrentUser(), false)
  assert.equal(signedOut.operations.length, 0)

  const signedInMissing = setupMocks({
    session: { user: { id: "u1" } },
    selectHandler: () => [],
  })
  assert.equal(await _getRedirectToMyWallCurrentUser(), false)
  assert.equal(signedInMissing.operations.length, 1)

  const signedInTrue = setupMocks({
    session: { user: { id: "u2" } },
    selectHandler: () => [
      { userId: "u2", redirectToMyWall: true, defaultPublicVisibility: false },
    ],
  })
  assert.equal(await _getRedirectToMyWallCurrentUser(), true)
  assert.equal(signedInTrue.operations.length, 1)
})

test("setSelfAbsorbedMode upserts cleanly whether or not a settings row exists", async () => {
  const store = new Map()

  const createStatefulFixture = (userId) =>
    setupMocks({
      session: userId ? { user: { id: userId } } : null,
      selectHandler: (op) => {
        assert.equal(op.table, settings)
        const row = store.get(userId)
        return row ? [row] : []
      },
      insertHandler: (op) => {
        assert.equal(op.table, settings)
        assert.ok(
          op.onConflictDoUpdate,
          "expected insert().onConflictDoUpdate() upsert",
        )
        assert.equal(op.onConflictDoUpdate.target, settings.userId)
        const existing = store.get(op.values.userId)
        if (existing) {
          store.set(op.values.userId, {
            ...existing,
            ...op.onConflictDoUpdate.set,
          })
        } else {
          store.set(op.values.userId, { ...op.values })
        }
      },
    })

  // Unauthenticated
  {
    const { operations, revalidated } = createStatefulFixture(null)
    const res = await setSelfAbsorbedMode(true)
    assert.deepEqual(res, { success: false, message: "Not authenticated" })
    assert.equal(operations.length, 0)
    assert.deepEqual(revalidated, [])
  }

  // Missing row + false -> no-op, 0 writes
  {
    const { operations, revalidated } = createStatefulFixture("u-new")
    const res = await setSelfAbsorbedMode(false)
    assert.deepEqual(res, { success: true, message: "No change" })
    assert.equal(operations.length, 1)
    assert.equal(operations[0].type, "select")
    assert.deepEqual(revalidated, [])
    assert.equal(store.has("u-new"), false)
  }

  // Missing row + true -> upserts new row with redirectToMyWall: true
  {
    const { operations, revalidated } = createStatefulFixture("u-new")
    const res = await setSelfAbsorbedMode(true)
    assert.deepEqual(res, {
      success: true,
      message: "Turned on self absorbed mode",
    })
    assert.equal(operations.length, 2)
    assert.equal(operations[0].type, "select")
    assert.equal(operations[1].type, "insert")
    assert.deepEqual(operations[1].values, {
      userId: "u-new",
      redirectToMyWall: true,
    })
    assert.deepEqual(operations[1].onConflictDoUpdate.set, {
      redirectToMyWall: true,
    })
    assert.deepEqual(store.get("u-new"), {
      userId: "u-new",
      redirectToMyWall: true,
    })
    assert.deepEqual(revalidated, ["/settings"])
  }

  // Existing row (true) + true -> no-op, 0 writes
  {
    const { operations, revalidated } = createStatefulFixture("u-new")
    const res = await setSelfAbsorbedMode(true)
    assert.deepEqual(res, { success: true, message: "No change" })
    assert.equal(operations.length, 1)
    assert.deepEqual(revalidated, [])
  }

  // Existing row (true) + false -> upserts existing row to false
  {
    const { operations, revalidated } = createStatefulFixture("u-new")
    const res = await setSelfAbsorbedMode(false)
    assert.deepEqual(res, {
      success: true,
      message: "Turned off self absorbed mode",
    })
    assert.equal(operations.length, 2)
    assert.equal(operations[1].type, "insert")
    assert.deepEqual(store.get("u-new"), {
      userId: "u-new",
      redirectToMyWall: false,
    })
    assert.deepEqual(revalidated, ["/settings"])
  }
})

// ── getImageMd single joined query ──────────────────────────────────

test("getImageMd fetches file metadata and uploader in a single inner-joined SELECT", async () => {
  const validRemixConfig = {
    type: "text-overlay",
    version: 1,
    blocks: [],
  }
  const { operations } = setupMocks({
    selectHandler: () => [
      {
        id: 7,
        name: "sunset.jpg",
        size: 123456,
        height: 1080,
        width: 1920,
        nsfw: 0,
        publicVisibility: true,
        parentId: 3,
        remixConfig: validRemixConfig,
        viewCount: 19,
        uploader: {
          id: "user-1",
          name: "Ada",
          image: "/avatars/user-1?v=1",
        },
      },
    ],
  })

  const md = await getImageMd(7)

  assert.equal(operations.length, 1)
  assert.equal(operations[0].type, "select")
  assert.equal(operations[0].table, file)
  assert.equal(operations[0].limit, 1)
  assert.equal(operations[0].joins.length, 1)
  assert.equal(operations[0].joins[0].kind, "inner")
  assert.equal(operations[0].joins[0].table, users)

  assert.deepEqual(md, {
    id: 7,
    name: "sunset.jpg",
    size: 123456,
    width: 1920,
    height: 1080,
    nsfw: 0,
    uploader: {
      id: "user-1",
      name: "Ada",
      image: "/avatars/user-1?v=1",
    },
    publicVisibility: true,
    parentId: 3,
    remixConfig: validRemixConfig,
    viewCount: 19,
  })
})

test("getImageMd returns null when file is missing and handles invalid remixConfig gracefully", async () => {
  {
    const { operations } = setupMocks({ selectHandler: () => [] })
    const md = await getImageMd(999)
    assert.equal(md, null)
    assert.equal(operations.length, 1)
  }

  {
    const warnings = []
    const originalWarn = console.warn
    console.warn = (...args) => warnings.push(args)
    try {
      const { operations } = setupMocks({
        selectHandler: () => [
          {
            id: 8,
            name: "bad-remix.jpg",
            size: 100,
            height: 100,
            width: 100,
            nsfw: 0,
            publicVisibility: false,
            parentId: null,
            remixConfig: { version: 999, blocks: "invalid" },
            viewCount: 0,
            uploader: { id: "u1", name: null, image: null },
          },
        ],
      })

      const md = await getImageMd(8)
      assert.equal(operations.length, 1)
      assert.equal(md?.remixConfig, null)
      assert.equal(warnings.length, 1)
    } finally {
      console.warn = originalWarn
    }
  }
})

// ── checkImageAccess DB query counts ────────────────────────────────

test("checkImageAccess executes 0 DB queries for owner, admin, signed-in public, and signed-out private (no token)", async () => {
  const priv = { id: 10, ownerId: "owner-1", publicVisibility: false }
  const pub = { id: 11, ownerId: "owner-1", publicVisibility: true }

  const zeroQueryCases = [
    {
      session: { user: { id: "owner-1", isAdmin: false } },
      image: priv,
      shareToken: "tok",
      expected: { allowed: true, reason: "owner" },
    },
    {
      session: { user: { id: "admin-1", isAdmin: true } },
      image: priv,
      shareToken: "tok",
      expected: { allowed: true, reason: "admin" },
    },
    {
      session: { user: { id: "member-1", isAdmin: false } },
      image: pub,
      shareToken: "tok",
      expected: { allowed: true, reason: "public" },
    },
    {
      session: null,
      image: priv,
      shareToken: null,
      expected: { allowed: false, reason: "signin" },
    },
  ]

  for (const { session, image, shareToken, expected } of zeroQueryCases) {
    const { operations } = setupMocks({ session })
    const decision = await checkImageAccess(image, { shareToken })
    assert.deepEqual(decision, expected)
    assert.equal(operations.length, 0)
  }
})

test("checkImageAccess only runs needed DB queries for private member grants and share links", async () => {
  const priv = { id: 20, ownerId: "owner-1", publicVisibility: false }

  // Signed-in member with grant: 1 query (imageAccess), skips shareLink and appSettings
  {
    const { operations } = setupMocks({
      session: { user: { id: "member-1", isAdmin: false } },
      selectHandler: (op) => {
        if (op.table === imageAccess) return [{ fileId: 20 }]
        return []
      },
    })
    const decision = await checkImageAccess(priv, { shareToken: "tok" })
    assert.deepEqual(decision, { allowed: true, reason: "grant" })
    assert.deepEqual(
      operations.map((op) => op.table),
      [imageAccess],
    )
  }

  // Signed-in member without grant + valid shareToken: 2 queries (imageAccess, shareLink), skips appSettings
  {
    const { operations } = setupMocks({
      session: { user: { id: "member-1", isAdmin: false } },
      selectHandler: (op) => {
        if (op.table === imageAccess) return []
        if (op.table === shareLink)
          return [{ id: 1, fileId: 20, allowGuests: false }]
        return []
      },
    })
    const decision = await checkImageAccess(priv, { shareToken: "tok" })
    assert.deepEqual(decision, { allowed: true, reason: "link" })
    assert.deepEqual(
      operations.map((op) => op.table),
      [imageAccess, shareLink],
    )
  }

  // Signed-out viewer with guest link: 1 query (shareLink), skips imageAccess and appSettings
  {
    const { operations } = setupMocks({
      session: null,
      selectHandler: (op) => {
        if (op.table === shareLink)
          return [{ id: 2, fileId: 20, allowGuests: true }]
        return []
      },
    })
    const decision = await checkImageAccess(priv, { shareToken: "guest-tok" })
    assert.deepEqual(decision, { allowed: true, reason: "link" })
    assert.deepEqual(
      operations.map((op) => op.table),
      [shareLink],
    )
  }

  // Signed-out viewer on public image without token: 1 query (appSettings)
  {
    const pub = { id: 21, ownerId: "owner-1", publicVisibility: true }
    const { operations } = setupMocks({
      session: null,
      selectHandler: (op) => {
        if (op.table === appSettings) return [{ value: "false" }]
        return []
      },
    })
    const decision = await checkImageAccess(pub)
    assert.deepEqual(decision, { allowed: false, reason: "signin" })
    assert.deepEqual(
      operations.map((op) => op.table),
      [appSettings],
    )
  }
})

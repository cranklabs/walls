import assert from "node:assert/strict"
import { register } from "node:module"
import test from "node:test"
import sharp from "sharp"

import { file, imageAccess, settings } from "../src/server/db/schema.ts"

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
          globalThis.__defaultVisibilityMocks.revalidatePath(path);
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
          return globalThis.__defaultVisibilityMocks.getSession();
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
            return globalThis.__defaultVisibilityMocks.db[prop];
          },
        });
      \`,
    };
  }
  return nextLoad(url, context);
}
`

register(`data:text/javascript,${encodeURIComponent(loaderSource)}`)

const { _getSettings, defaultSettings } =
  await import("../src/server/settings.ts")
const { setDefaultPublicVisibility } =
  await import("../src/server/actions/set-default-public-visibility.ts")
const { setSelfAbsorbedMode } =
  await import("../src/server/actions/toggle-self-absorbed.ts")
const { uploadFile } = await import("../src/server/actions/uploadFile.ts")
const { saveRemix } = await import("../src/server/actions/saveRemix.ts")

const sampleJpeg = await sharp({
  create: {
    width: 16,
    height: 16,
    channels: 3,
    background: { r: 24, g: 48, b: 96 },
  },
})
  .jpeg()
  .toBuffer()

const sampleBase64 = sampleJpeg.toString("base64")

const emptyRemixConfig = {
  type: "text-overlay",
  version: 1,
  blocks: [],
}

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
        returning: null,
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
        returning(fields) {
          op.returning = fields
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

  globalThis.__defaultVisibilityMocks = {
    getSession: () => session,
    revalidatePath: (path) => revalidated.push(path),
    db,
  }

  return { operations, revalidated }
}

// ── Default fallback & setDefaultPublicVisibility ────────────────────

test("defaultSettings and _getSettings fall back to defaultPublicVisibility: false", async () => {
  assert.deepEqual(defaultSettings("u-default"), {
    userId: "u-default",
    redirectToMyWall: false,
    defaultPublicVisibility: false,
  })

  const { operations } = setupMocks({ selectHandler: () => [] })
  const result = await _getSettings("u-default")
  assert.deepEqual(result, {
    userId: "u-default",
    redirectToMyWall: false,
    defaultPublicVisibility: false,
  })
  assert.equal(operations.length, 1)
  assert.equal(operations[0].type, "select")
  assert.equal(operations[0].table, settings)
})

test("setDefaultPublicVisibility enforces auth & blocked guards and upserts without clobbering redirectToMyWall", async () => {
  const store = new Map()

  const createFixture = (user) =>
    setupMocks({
      session: user ? { user } : null,
      selectHandler: (op) => {
        assert.equal(op.table, settings)
        const row = store.get(user?.id)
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
          store.set(op.values.userId, {
            redirectToMyWall: false,
            defaultPublicVisibility: false,
            ...op.values,
          })
        }
      },
    })

  // Unauthenticated
  {
    const { operations, revalidated } = createFixture(null)
    const res = await setDefaultPublicVisibility(true)
    assert.deepEqual(res, { success: false, message: "Not authenticated" })
    assert.equal(operations.length, 0)
    assert.deepEqual(revalidated, [])
  }

  // Blocked user
  {
    const { operations, revalidated } = createFixture({
      id: "u-blocked",
      blocked: true,
    })
    const res = await setDefaultPublicVisibility(true)
    assert.deepEqual(res, { success: false, message: "Account is blocked" })
    assert.equal(operations.length, 0)
    assert.deepEqual(revalidated, [])
  }

  // Missing row + false -> no-op, 0 writes
  {
    const { operations, revalidated } = createFixture({
      id: "u-1",
      blocked: false,
    })
    const res = await setDefaultPublicVisibility(false)
    assert.deepEqual(res, {
      success: true,
      defaultPublicVisibility: false,
      message: "No change",
    })
    assert.equal(operations.length, 1)
    assert.equal(operations[0].type, "select")
    assert.deepEqual(revalidated, [])
    assert.equal(store.has("u-1"), false)
  }

  // Missing row + true -> inserts row with defaultPublicVisibility: true
  {
    const { operations, revalidated } = createFixture({
      id: "u-1",
      blocked: false,
    })
    const res = await setDefaultPublicVisibility(true)
    assert.deepEqual(res, {
      success: true,
      defaultPublicVisibility: true,
      message: "New wallpapers will default to Public",
    })
    assert.equal(operations.length, 2)
    assert.equal(operations[1].type, "insert")
    assert.deepEqual(operations[1].values, {
      userId: "u-1",
      defaultPublicVisibility: true,
    })
    assert.deepEqual(operations[1].onConflictDoUpdate.set, {
      defaultPublicVisibility: true,
    })
    assert.deepEqual(store.get("u-1"), {
      userId: "u-1",
      redirectToMyWall: false,
      defaultPublicVisibility: true,
    })
    assert.deepEqual(revalidated, ["/settings"])
  }

  // Toggling Self Absorbed Mode preserves defaultPublicVisibility: true
  {
    const { revalidated } = createFixture({ id: "u-1", blocked: false })
    const res = await setSelfAbsorbedMode(true)
    assert.equal(res.success, true)
    assert.deepEqual(store.get("u-1"), {
      userId: "u-1",
      redirectToMyWall: true,
      defaultPublicVisibility: true,
    })
    assert.deepEqual(revalidated, ["/settings"])
  }

  // Existing row (true) + false -> updates only defaultPublicVisibility, preserves redirectToMyWall
  {
    const { operations, revalidated } = createFixture({
      id: "u-1",
      blocked: false,
    })
    const res = await setDefaultPublicVisibility(false)
    assert.deepEqual(res, {
      success: true,
      defaultPublicVisibility: false,
      message: "New wallpapers will default to Private",
    })
    assert.equal(operations.length, 2)
    assert.deepEqual(operations[1].onConflictDoUpdate.set, {
      defaultPublicVisibility: false,
    })
    assert.deepEqual(store.get("u-1"), {
      userId: "u-1",
      redirectToMyWall: true,
      defaultPublicVisibility: false,
    })
    assert.deepEqual(revalidated, ["/settings"])
  }
})

// ── uploadFile applies defaultPublicVisibility ───────────────────────

test("uploadFile applies defaultPublicVisibility false vs true and revalidates homepage only when public", async () => {
  // Default (missing settings row -> false)
  {
    const { operations, revalidated } = setupMocks({
      session: { user: { id: "u-priv", blocked: false } },
      selectHandler: (op) => {
        if (op.table === file) return []
        if (op.table === settings) return []
        return []
      },
      insertHandler: (op) => {
        assert.equal(op.table, file)
        return [{ id: 101 }]
      },
    })

    const upload = new File([sampleJpeg], "mountain.jpg", {
      type: "image/jpeg",
    })
    const res = await uploadFile(upload)
    assert.deepEqual(res, { status: "success" })

    const fileInsert = operations.find(
      (op) => op.type === "insert" && op.table === file,
    )
    assert.ok(fileInsert)
    assert.equal(fileInsert.values.publicVisibility, false)
    assert.deepEqual(revalidated, ["/my-walls"])
  }

  // User enabled defaultPublicVisibility: true
  {
    const { operations, revalidated } = setupMocks({
      session: { user: { id: "u-pub", blocked: false } },
      selectHandler: (op) => {
        if (op.table === file) return []
        if (op.table === settings) {
          return [
            {
              userId: "u-pub",
              redirectToMyWall: false,
              defaultPublicVisibility: true,
            },
          ]
        }
        return []
      },
      insertHandler: (op) => {
        assert.equal(op.table, file)
        return [{ id: 102 }]
      },
    })

    const upload = new File([sampleJpeg], "sunrise.jpg", {
      type: "image/jpeg",
    })
    const res = await uploadFile(upload)
    assert.deepEqual(res, { status: "success" })

    const fileInsert = operations.find(
      (op) => op.type === "insert" && op.table === file,
    )
    assert.ok(fileInsert)
    assert.equal(fileInsert.values.publicVisibility, true)
    assert.deepEqual(revalidated, ["/my-walls", "/"])
  }
})

// ── saveRemix applies defaultPublicVisibility with private-source guard

function makeSourceRow({ id, ownerId, publicVisibility }) {
  return {
    id,
    name: `source-${id}.jpg`,
    size: sampleJpeg.byteLength,
    height: 16,
    width: 16,
    nsfw: 0,
    publicVisibility,
    parentId: null,
    remixConfig: null,
    viewCount: 0,
    uploader: {
      id: ownerId,
      name: "Owner",
      image: null,
    },
  }
}

function setupRemixFixture({
  sessionUser,
  source,
  userDefaultPublicVisibility,
  hasAccessGrant = false,
  insertedId = 500,
}) {
  return setupMocks({
    session: { user: sessionUser },
    selectHandler: (op) => {
      if (op.table === file) {
        if (op.joins.length > 0) {
          return [source]
        }
        if (op.fields && "base64" in op.fields) {
          return [{ base64: sampleBase64 }]
        }
        // existsFileName check
        return []
      }
      if (op.table === imageAccess) {
        return hasAccessGrant ? [{ fileId: source.id }] : []
      }
      if (op.table === settings) {
        return [
          {
            userId: sessionUser.id,
            redirectToMyWall: false,
            defaultPublicVisibility: userDefaultPublicVisibility,
          },
        ]
      }
      return []
    },
    insertHandler: (op) => {
      assert.equal(op.table, file)
      return [{ id: insertedId }]
    },
  })
}

test("saveRemix applies user defaultPublicVisibility for own wallpapers and public sources", async () => {
  // Own private wallpaper + user defaultPublicVisibility: true -> public
  {
    const { operations, revalidated } = setupRemixFixture({
      sessionUser: { id: "owner-1", blocked: false, isAdmin: false },
      source: makeSourceRow({
        id: 10,
        ownerId: "owner-1",
        publicVisibility: false,
      }),
      userDefaultPublicVisibility: true,
      insertedId: 501,
    })

    const res = await saveRemix({
      sourceId: 10,
      mode: "new-variant",
      config: emptyRemixConfig,
    })
    assert.deepEqual(res, { status: "success", fileId: 501 })

    const fileInsert = operations.find(
      (op) => op.type === "insert" && op.table === file,
    )
    assert.equal(fileInsert.values.publicVisibility, true)
    assert.ok(revalidated.includes("/"))
    assert.ok(revalidated.includes("/my-walls"))
    assert.ok(revalidated.includes("/walls/10"))
    assert.ok(revalidated.includes("/walls/501"))
  }

  // Own public wallpaper + user defaultPublicVisibility: false -> private
  {
    const { operations, revalidated } = setupRemixFixture({
      sessionUser: { id: "owner-1", blocked: false, isAdmin: false },
      source: makeSourceRow({
        id: 11,
        ownerId: "owner-1",
        publicVisibility: true,
      }),
      userDefaultPublicVisibility: false,
      insertedId: 502,
    })

    const res = await saveRemix({
      sourceId: 11,
      mode: "new-variant",
      config: emptyRemixConfig,
    })
    assert.deepEqual(res, { status: "success", fileId: 502 })

    const fileInsert = operations.find(
      (op) => op.type === "insert" && op.table === file,
    )
    assert.equal(fileInsert.values.publicVisibility, false)
    assert.equal(revalidated.includes("/"), false)
  }

  // Someone else's public wallpaper + user defaultPublicVisibility: true -> public
  {
    const { operations, revalidated } = setupRemixFixture({
      sessionUser: { id: "remixer-1", blocked: false, isAdmin: false },
      source: makeSourceRow({
        id: 12,
        ownerId: "owner-1",
        publicVisibility: true,
      }),
      userDefaultPublicVisibility: true,
      insertedId: 503,
    })

    const res = await saveRemix({
      sourceId: 12,
      mode: "new-variant",
      config: emptyRemixConfig,
    })
    assert.deepEqual(res, { status: "success", fileId: 503 })

    const fileInsert = operations.find(
      (op) => op.type === "insert" && op.table === file,
    )
    assert.equal(fileInsert.values.publicVisibility, true)
    assert.ok(revalidated.includes("/"))
  }
})

test("saveRemix forces publicVisibility: false when non-owner remixes a private source even with defaultPublicVisibility: true", async () => {
  // Non-owner with share grant remixing someone else's private wallpaper
  {
    const { operations, revalidated } = setupRemixFixture({
      sessionUser: { id: "guest-member", blocked: false, isAdmin: false },
      source: makeSourceRow({
        id: 20,
        ownerId: "owner-1",
        publicVisibility: false,
      }),
      userDefaultPublicVisibility: true,
      hasAccessGrant: true,
      insertedId: 601,
    })

    const res = await saveRemix({
      sourceId: 20,
      mode: "new-variant",
      config: emptyRemixConfig,
    })
    assert.deepEqual(res, { status: "success", fileId: 601 })

    const fileInsert = operations.find(
      (op) => op.type === "insert" && op.table === file,
    )
    assert.equal(fileInsert.values.publicVisibility, false)
    assert.equal(revalidated.includes("/"), false)
  }

  // Admin (still non-owner) remixing someone else's private wallpaper
  {
    const { operations, revalidated } = setupRemixFixture({
      sessionUser: { id: "admin-1", blocked: false, isAdmin: true },
      source: makeSourceRow({
        id: 21,
        ownerId: "owner-1",
        publicVisibility: false,
      }),
      userDefaultPublicVisibility: true,
      insertedId: 602,
    })

    const res = await saveRemix({
      sourceId: 21,
      mode: "new-variant",
      config: emptyRemixConfig,
    })
    assert.deepEqual(res, { status: "success", fileId: 602 })

    const fileInsert = operations.find(
      (op) => op.type === "insert" && op.table === file,
    )
    assert.equal(fileInsert.values.publicVisibility, false)
    assert.equal(revalidated.includes("/"), false)
  }
})

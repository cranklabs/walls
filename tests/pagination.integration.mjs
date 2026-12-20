import assert from "node:assert/strict"
import { register } from "node:module"
import path from "node:path"
import test from "node:test"
import { fileURLToPath } from "node:url"
import { drizzle } from "drizzle-orm/node-postgres"
import { migrate } from "drizzle-orm/node-postgres/migrator"
import pg from "pg"

const srcRootUrl = new URL("../src/", import.meta.url).href

// Resolve @/ path aliases and extensionless relative TypeScript imports so we
// can run the exact production pagination queries against real PostgreSQL.
const loaderSource = `
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

const srcRootUrl = ${JSON.stringify(srcRootUrl)};

function resolveTsTarget(candidateUrl) {
  const filePath = fileURLToPath(candidateUrl);
  if (existsSync(filePath + ".ts")) return candidateUrl + ".ts";
  if (existsSync(filePath + "/index.ts")) return candidateUrl + "/index.ts";
  return null;
}

export async function resolve(specifier, context, nextResolve) {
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
    if (resolvedUrl) {
      return { url: resolvedUrl, shortCircuit: true };
    }
  }
  return nextResolve(specifier, context);
}
`

register(`data:text/javascript,${encodeURIComponent(loaderSource)}`)

const { createPaginationQueries } =
  await import("../src/server/db/pagination-queries.ts")

const root = fileURLToPath(new URL("../", import.meta.url))
const database = "walls_auth_test_pagination"

async function collectAllPages(fetchPage) {
  const items = []
  let cursor = null
  let pages = 0
  let lastTotalCount
  while (true) {
    pages++
    assert.ok(pages <= 50, "Pagination loop exceeded safety bound")
    const page = await fetchPage(cursor)
    items.push(...page.items)
    if ("totalCount" in page) {
      if (lastTotalCount !== undefined) {
        assert.equal(page.totalCount, lastTotalCount)
      }
      lastTotalCount = page.totalCount
    }
    if (page.nextCursor === null) break
    cursor = page.nextCursor
  }
  return { items, pages, totalCount: lastTotalCount }
}

test("cursor pagination over galleries, profiles, and admin tables against Postgres", async (t) => {
  assert.ok(
    process.env.TEST_DATABASE_URL,
    "Set TEST_DATABASE_URL to an empty isolated fixture database",
  )
  const url = new URL(process.env.TEST_DATABASE_URL)
  // Never run fixture writes against an arbitrary database supplied by mistake.
  assert.ok(["localhost", "127.0.0.1"].includes(url.hostname))
  assert.equal(url.pathname, "/walls_auth_test")
  assert.equal(url.username, "walls_test")
  assert.equal(url.password, "walls_test_fixture")

  const admin = new pg.Client({ connectionString: url.toString() })
  await admin.connect()
  await admin.query(`drop database if exists ${database}`)
  await admin.query(`create database ${database}`)
  const fixtureUrl = new URL(url)
  fixtureUrl.pathname = `/${database}`
  const client = new pg.Client({ connectionString: fixtureUrl.toString() })

  try {
    await client.connect()
    const db = drizzle(client)
    await migrate(db, { migrationsFolder: path.join(root, "drizzle") })

    const queries = createPaginationQueries(db)

    // Seed users with mixed joined_at, NULL joined_at (falls back to created_at), and tied timestamps
    await client.query(`
      INSERT INTO walls_user (id, email, name, created_at, joined_at, is_admin) VALUES
        ('u-a', 'a@example.com', 'Alpha', '2026-01-01T10:00:00.000000Z', '2026-01-05T10:00:00.123456Z', true),
        ('u-b', 'b@example.com', 'Bravo', '2026-01-02T10:00:00.000000Z', '2026-01-05T10:00:00.123456Z', false),
        ('u-c', 'c@example.com', 'Charlie', '2026-01-04T10:00:00.500000Z', NULL, false),
        ('u-d', 'd@example.com', 'Delta', '2026-01-03T10:00:00.123200Z', '2026-01-03T10:00:00.123200Z', false),
        ('u-e', 'e@example.com', 'Echo', '2026-01-03T10:00:00.123600Z', '2026-01-03T10:00:00.123600Z', false)
    `)

    // Seed wallpapers including identical timestamps AND sub-millisecond microsecond differences
    const insertedFiles = await client.query(`
      INSERT INTO walls_file (name, base64, uploaded_by, uploaded_at, height, width, size, nsfw, public_visibility, view_count) VALUES
        ('pub-0-newest.jpg',    'YQ==', 'u-a', '2026-06-05 12:00:00.000000', 2160, 3840, 2048000, 0, true,  10),
        ('pub-0-tie-low.jpg',   'YQ==', 'u-a', '2026-06-04 12:00:00.123456', 1080, 1920, 512000,  0, true,  20),
        ('pub-0-tie-mid.jpg',   'YQ==', 'u-b', '2026-06-04 12:00:00.123456', 1440, 2560, 1024000, 0, true,  30),
        ('pub-0-tie-high.jpg',  'YQ==', 'u-a', '2026-06-04 12:00:00.123456', 1440, 3440, 1536000, 0, true,  40),
        ('pub-0-micro-hi.jpg',  'YQ==', 'u-b', '2026-06-03 12:00:00.123600', 100,  100,  10,      0, true,  5),
        ('pub-0-micro-lo.jpg',  'YQ==', 'u-b', '2026-06-03 12:00:00.123200', 100,  100,  10,      0, true,  5),
        ('pub-1-mild.jpg',      'YQ==', 'u-a', '2026-06-04 12:00:00.123456', 100,  100,  10,      1, true,  15),
        ('pub-2-explicit.jpg',  'YQ==', 'u-a', '2026-06-06 12:00:00.000000', 100,  100,  10,      2, true,  25),
        ('priv-0-a.jpg',        'YQ==', 'u-a', '2026-06-04 12:00:00.123456', 1600, 2560, 900000,  0, false, 100),
        ('priv-1-a.jpg',        'YQ==', 'u-a', '2026-06-02 12:00:00.000000', 100,  100,  10,      1, false, 50)
      RETURNING id, name
    `)
    const fileIdByName = new Map(insertedFiles.rows.map((r) => [r.name, r.id]))

    // Seed hearts on one public and one private wall of u-a
    await client.query(
      `INSERT INTO walls_heart (file_id, user_id) VALUES ($1, 'u-b'), ($2, 'u-b'), ($2, 'u-c')`,
      [fileIdByName.get("pub-0-newest.jpg"), fileIdByName.get("priv-0-a.jpg")],
    )

    // Seed invite requests (with tied requested_at) and invites (with tied invited_at)
    await client.query(`
      INSERT INTO walls_invite_request (email, requested_at) VALUES
        ('r1@example.com', '2026-05-01 09:00:00.000000'),
        ('r2@example.com', '2026-05-02 09:00:00.123456'),
        ('r3@example.com', '2026-05-02 09:00:00.123456'),
        ('r4@example.com', '2026-05-02 09:00:00.123456'),
        ('r5@example.com', '2026-05-03 09:00:00.000000')
    `)

    await client.query(`
      INSERT INTO walls_invite (email, invited_by, invited_at) VALUES
        ('i1@example.com', 'u-a', '2026-05-10 08:00:00.000000'),
        ('i2@example.com', 'u-a', '2026-05-11 08:00:00.654321'),
        ('i3@example.com', 'u-a', '2026-05-11 08:00:00.654321'),
        ('i4@example.com', 'u-b', '2026-05-12 08:00:00.000000')
    `)

    await t.test(
      "getHomepageImages walks all pages without skips or duplicates across tied and microsecond timestamps",
      async () => {
        // maxNsfw: 0 -> 6 public SFW items; limit: 2 -> 3 exact pages (no trailing empty page)
        const sfw = await collectAllPages((cursor) =>
          queries.getHomepageImages({ cursor, limit: 2, maxNsfw: 0 }),
        )
        assert.deepEqual(
          sfw.items.map((w) => w.name),
          [
            "pub-0-newest.jpg",
            "pub-0-tie-high.jpg",
            "pub-0-tie-mid.jpg",
            "pub-0-tie-low.jpg",
            "pub-0-micro-hi.jpg",
            "pub-0-micro-lo.jpg",
          ],
        )
        assert.equal(new Set(sfw.items.map((w) => w.id)).size, 6)
        assert.equal(sfw.pages, 3)

        // Verify metadata & batched heartCount fields on homepage items (and never base64)
        const newest = sfw.items[0]
        assert.equal("base64" in newest, false)
        assert.deepEqual(
          {
            name: newest.name,
            width: newest.width,
            height: newest.height,
            size: newest.size,
            viewCount: newest.viewCount,
            uploadedAt: newest.uploadedAt,
            publicVisibility: newest.publicVisibility,
            heartCount: newest.heartCount,
          },
          {
            name: "pub-0-newest.jpg",
            width: 3840,
            height: 2160,
            size: 2048000,
            viewCount: 10,
            uploadedAt: "2026-06-05T12:00:00.000000Z",
            publicVisibility: true,
            heartCount: 1,
          },
        )
        assert.equal(sfw.items[1].heartCount, 0)

        // Exact boundary check: limit === total rows returns nextCursor === null
        const exactBoundary = await queries.getHomepageImages({
          limit: 6,
          maxNsfw: 0,
        })
        assert.equal(exactBoundary.items.length, 6)
        assert.equal(exactBoundary.nextCursor, null)

        // maxNsfw: 1 includes pub-1-mild.jpg in exact (uploaded_at DESC, id DESC) position
        const mild = await collectAllPages((cursor) =>
          queries.getHomepageImages({ cursor, limit: 2, maxNsfw: 1 }),
        )
        assert.deepEqual(
          mild.items.map((w) => w.name),
          [
            "pub-0-newest.jpg",
            "pub-1-mild.jpg",
            "pub-0-tie-high.jpg",
            "pub-0-tie-mid.jpg",
            "pub-0-tie-low.jpg",
            "pub-0-micro-hi.jpg",
            "pub-0-micro-lo.jpg",
          ],
        )

        // maxNsfw: 2 includes pub-2-explicit.jpg first, still excludes private walls
        const all = await collectAllPages((cursor) =>
          queries.getHomepageImages({ cursor, limit: 3, maxNsfw: 2 }),
        )
        assert.equal(all.items[0].name, "pub-2-explicit.jpg")
        assert.equal(all.items.length, 8)
        assert.equal(
          all.items.some((w) => w.name.startsWith("priv-")),
          false,
        )
      },
    )

    await t.test(
      "getUploads and getUploadCount paginate strictly within the owning user's walls",
      async () => {
        assert.equal(await queries.getUploadCount("u-a"), 7)
        assert.equal(await queries.getUploadCount("u-b"), 3)
        assert.equal(await queries.getUploadCount("u-e"), 0)

        const sfw = await collectAllPages((cursor) =>
          queries.getUploads("u-a", { cursor, limit: 2, maxNsfw: 0 }),
        )
        assert.deepEqual(
          sfw.items.map((w) => w.name),
          [
            "pub-0-newest.jpg",
            "priv-0-a.jpg",
            "pub-0-tie-high.jpg",
            "pub-0-tie-low.jpg",
          ],
        )

        // Verify getUploads exposes publicVisibility, metadata, and batched heartCount
        const privateWall = sfw.items.find((w) => w.name === "priv-0-a.jpg")
        assert.ok(privateWall)
        assert.equal("base64" in privateWall, false)
        assert.deepEqual(
          {
            width: privateWall.width,
            height: privateWall.height,
            size: privateWall.size,
            viewCount: privateWall.viewCount,
            uploadedAt: privateWall.uploadedAt,
            publicVisibility: privateWall.publicVisibility,
            heartCount: privateWall.heartCount,
          },
          {
            width: 2560,
            height: 1600,
            size: 900000,
            viewCount: 100,
            uploadedAt: "2026-06-04T12:00:00.123456Z",
            publicVisibility: false,
            heartCount: 2,
          },
        )

        // Empty uploads page returns empty items with null cursor
        const emptyUploads = await queries.getUploads("u-e", {
          limit: 2,
          maxNsfw: 2,
        })
        assert.deepEqual(emptyUploads, { items: [], nextCursor: null })

        const all = await collectAllPages((cursor) =>
          queries.getUploads("u-a", { cursor, limit: 2, maxNsfw: 2 }),
        )
        assert.equal(all.items.length, 7)
        assert.equal(new Set(all.items.map((w) => w.id)).size, 7)
      },
    )

    await t.test(
      "getProfileWalls and getProfileStats respect includePrivate and compute privateWalls",
      async () => {
        const publicWalls = await collectAllPages((cursor) =>
          queries.getProfileWalls("u-a", {
            includePrivate: false,
            cursor,
            limit: 2,
            maxNsfw: 2,
          }),
        )
        assert.equal(publicWalls.items.length, 5)
        assert.equal(
          publicWalls.items.every((w) => w.publicVisibility === true),
          true,
        )

        const allWalls = await collectAllPages((cursor) =>
          queries.getProfileWalls("u-a", {
            includePrivate: true,
            cursor,
            limit: 2,
            maxNsfw: 2,
          }),
        )
        assert.equal(allWalls.items.length, 7)
        assert.equal(
          allWalls.items.filter((w) => !w.publicVisibility).length,
          2,
        )
        const profilePrivate = allWalls.items.find(
          (w) => w.name === "priv-0-a.jpg",
        )
        assert.ok(profilePrivate)
        assert.equal(profilePrivate.heartCount, 2)
        assert.equal(profilePrivate.width, 2560)
        assert.equal(profilePrivate.height, 1600)
        assert.equal(profilePrivate.size, 900000)
        assert.equal(profilePrivate.viewCount, 100)
        assert.equal(profilePrivate.uploadedAt, "2026-06-04T12:00:00.123456Z")

        const publicStats = await queries.getProfileStats("u-a", {
          includePrivate: false,
        })
        assert.deepEqual(publicStats, {
          walls: 5,
          views: 10 + 20 + 40 + 15 + 25,
          hearts: 1,
          privateWalls: 0,
        })

        const ownerStats = await queries.getProfileStats("u-a", {
          includePrivate: true,
        })
        assert.deepEqual(ownerStats, {
          walls: 7,
          views: 10 + 20 + 40 + 15 + 25 + 100 + 50,
          hearts: 3,
          privateWalls: 2,
        })
      },
    )

    await t.test(
      "getAllUsers paginates deterministically with COALESCE(joined_at, created_at) and scoped wall counts",
      async () => {
        const result = await collectAllPages((cursor) =>
          queries.getAllUsers({ cursor, limit: 2 }),
        )
        assert.equal(result.totalCount, 5)
        assert.deepEqual(
          result.items.map((u) => ({ id: u.id, wallCount: u.wallCount })),
          [
            { id: "u-b", wallCount: 3 },
            { id: "u-a", wallCount: 7 },
            { id: "u-c", wallCount: 0 },
            { id: "u-e", wallCount: 0 },
            { id: "u-d", wallCount: 0 },
          ],
        )
      },
    )

    await t.test(
      "getInviteRequests and getInviteList paginate deterministically with accurate totalCount",
      async () => {
        const requests = await collectAllPages((cursor) =>
          queries.getInviteRequests({ cursor, limit: 2 }),
        )
        assert.equal(requests.totalCount, 5)
        assert.deepEqual(
          requests.items.map((r) => r.email),
          [
            "r5@example.com",
            "r4@example.com",
            "r3@example.com",
            "r2@example.com",
            "r1@example.com",
          ],
        )

        const invites = await collectAllPages((cursor) =>
          queries.getInviteList({ cursor, limit: 2 }),
        )
        assert.equal(invites.totalCount, 4)
        assert.deepEqual(
          invites.items.map((i) => ({
            email: i.email,
            inviterName: i.inviterName,
          })),
          [
            { email: "i4@example.com", inviterName: "Bravo" },
            { email: "i3@example.com", inviterName: "Alpha" },
            { email: "i2@example.com", inviterName: "Alpha" },
            { email: "i1@example.com", inviterName: "Alpha" },
          ],
        )
      },
    )
  } finally {
    await client.end()
    await admin.query(`drop database if exists ${database}`)
    await admin.end()
  }
})

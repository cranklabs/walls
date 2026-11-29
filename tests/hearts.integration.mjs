import assert from "node:assert/strict"
import path from "node:path"
import test from "node:test"
import { fileURLToPath } from "node:url"
import { drizzle } from "drizzle-orm/node-postgres"
import { migrate } from "drizzle-orm/node-postgres/migrator"
import pg from "pg"

import { createHeartQueries } from "../src/server/db/heart-queries.ts"
import * as schema from "../src/server/db/schema.ts"

const root = fileURLToPath(new URL("../", import.meta.url))
// A separate database on the fixture server, so this suite does not depend on
// (or disturb) the empty-database migration checks in other integration tests.
const database = "walls_auth_test_hearts"

test("hearts are idempotent and cascade with files and users", async (t) => {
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
    await client.query(
      "insert into walls_user(id,email,name) values ('owner','owner@example.com','Owner'),('fan','fan@example.com','Fan'),('other','other@example.com','Other')",
    )
    const files = await client.query(
      "insert into walls_file(name,base64,uploaded_by,height,width,size) values ('one.jpeg','b25l','owner',1,1,3),('two.jpeg','dHdv','owner',1,1,3) returning id",
    )
    const [one, two] = files.rows.map((row) => row.id)
    const hearts = createHeartQueries(db, schema.heart)

    await t.test("an image starts with no hearts", async () => {
      assert.deepEqual(await hearts.getHeartState(one, "fan"), {
        count: 0,
        hearted: false,
      })
      assert.deepEqual(await hearts.getHeartState(one, null), {
        count: 0,
        hearted: false,
      })
    })

    await t.test("hearting twice counts once", async () => {
      assert.deepEqual(await hearts.setHeart(one, "fan", true), {
        count: 1,
        hearted: true,
      })
      assert.deepEqual(await hearts.setHeart(one, "fan", true), {
        count: 1,
        hearted: true,
      })
      assert.equal(await hearts.hasHearted(one, "fan"), true)
      assert.equal(await hearts.hasHearted(one, "other"), false)
    })

    await t.test("concurrent hearts by the same user count once", async () => {
      const pool = new pg.Pool({
        connectionString: fixtureUrl.toString(),
        max: 3,
      })
      try {
        const pooled = createHeartQueries(drizzle(pool), schema.heart)
        await Promise.all([
          pooled.addHeart(two, "fan"),
          pooled.addHeart(two, "fan"),
          pooled.addHeart(two, "fan"),
        ])
      } finally {
        await pool.end()
      }
      assert.equal(await hearts.getHeartCount(two), 1)
    })

    await t.test("owners can heart their own images", async () => {
      assert.deepEqual(await hearts.setHeart(one, "owner", true), {
        count: 2,
        hearted: true,
      })
      assert.deepEqual(await hearts.getHeartState(one, null), {
        count: 2,
        hearted: false,
      })
    })

    await t.test(
      "un-hearting twice removes only that user's heart",
      async () => {
        assert.deepEqual(await hearts.setHeart(one, "owner", false), {
          count: 1,
          hearted: false,
        })
        assert.deepEqual(await hearts.setHeart(one, "owner", false), {
          count: 1,
          hearted: false,
        })
        assert.equal(await hearts.hasHearted(one, "fan"), true)
      },
    )

    await t.test("hearting a missing image is rejected", async () => {
      await assert.rejects(
        hearts.addHeart(2_000_000_000, "fan"),
        (error) => error.cause?.code === "23503",
      )
    })

    await t.test("deleting an image removes its hearts", async () => {
      await hearts.setHeart(one, "other", true)
      await client.query("delete from walls_file where id=$1", [one])
      assert.equal(
        (
          await client.query(
            "select count(*)::int as count from walls_heart where file_id=$1",
            [one],
          )
        ).rows[0].count,
        0,
      )
      assert.equal(await hearts.getHeartCount(two), 1)
    })

    await t.test("deleting a user removes their hearts", async () => {
      await hearts.setHeart(two, "other", true)
      assert.equal(await hearts.getHeartCount(two), 2)
      await client.query("delete from walls_user where id='fan'")
      assert.deepEqual(await hearts.getHeartState(two, "other"), {
        count: 1,
        hearted: true,
      })
    })
  } finally {
    await client.end()
    await admin.query(`drop database if exists ${database}`)
    await admin.end()
  }
})

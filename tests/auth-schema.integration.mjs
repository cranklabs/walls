import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import { existsSync } from "node:fs"
import {
  copyFile,
  mkdir,
  mkdtemp,
  readFile,
  rm,
  writeFile,
} from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import test from "node:test"
import { fileURLToPath } from "node:url"
import { betterAuth, getAuthStateVerificationIdentifier } from "better-auth"
import { drizzleAdapter } from "better-auth/adapters/drizzle"
import { drizzle } from "drizzle-orm/node-postgres"
import { migrate } from "drizzle-orm/node-postgres/migrator"
import pg from "pg"

import {
  createAuthAccessPolicy,
  getDiscordProviderOptions,
} from "../src/server/auth/access-policy.ts"
import * as schema from "../src/server/db/schema.ts"

const root = fileURLToPath(new URL("../", import.meta.url))

test("compatible auth migrations preserve data and prevent duplicate identities", async (t) => {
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
  const client = new pg.Client({ connectionString: url.toString() })
  const temporary = await mkdtemp(
    path.join(
      existsSync("/tmp/opencode") ? "/tmp/opencode" : tmpdir(),
      "walls-auth-schema-",
    ),
  )
  try {
    await client.connect()
    const empty = await client.query(
      "select count(*)::int as count from pg_tables where schemaname in ('public','drizzle')",
    )
    assert.equal(
      empty.rows[0].count,
      0,
      "Refusing to overwrite an existing database; use a new disposable fixture",
    )
    const journal = JSON.parse(
      await readFile(path.join(root, "drizzle/meta/_journal.json"), "utf8"),
    )
    await mkdir(path.join(temporary, "meta"))
    await writeFile(
      path.join(temporary, "meta/_journal.json"),
      JSON.stringify({ ...journal, entries: journal.entries.slice(0, 7) }),
    )
    for (const entry of journal.entries.slice(0, 7)) {
      await copyFile(
        path.join(root, "drizzle", `${entry.tag}.sql`),
        path.join(temporary, `${entry.tag}.sql`),
      )
    }
    const db = drizzle(client)
    await migrate(db, { migrationsFolder: temporary })
    await client.query(
      "insert into walls_user(id,email,name) values ('original-owner','member@example.com','Original Name'),('second-owner','other@example.com','Other Name')",
    )
    await client.query(
      "insert into walls_account(id,user_id,provider_id,account_id) values ('original-account','original-owner','discord','preserved-discord-id')",
    )
    await client.query(
      "insert into walls_file(name,base64,uploaded_by,height,width,size) values ('fixture.jpeg','Zml4dHVyZQ==','original-owner',1,1,7)",
    )
    await client.query(
      "insert into walls_verification(id,identifier,value,expires_at) values ('preserved-verification','preserved-identifier','preserved-value',now()+interval '1 day')",
    )
    const projection =
      "select id,name,base64,uploaded_by,height,width,size,nsfw,public_visibility,uploaded_at from walls_file order by id"
    const before = await client.query(projection)
    const beforeHash = createHash("sha256")
      .update(JSON.stringify(before.rows))
      .digest("hex")

    await migrate(db, { migrationsFolder: path.join(root, "drizzle") })
    const after = await client.query(projection)
    assert.equal(after.rows.length, 1)
    assert.equal(
      createHash("sha256").update(JSON.stringify(after.rows)).digest("hex"),
      beforeHash,
    )
    const users = await client.query(
      "select id,email,name from walls_user order by id",
    )
    assert.equal(users.rows.length, 2)
    assert.equal(users.rows[0].id, "original-owner")
    const account = await client.query(
      "select id,user_id,provider_id,account_id from walls_account",
    )
    assert.deepEqual(account.rows, [
      {
        id: "original-account",
        user_id: "original-owner",
        provider_id: "discord",
        account_id: "preserved-discord-id",
      },
    ])
    const migrated = await client.query(
      "select count(*)::int as count from drizzle.__drizzle_migrations",
    )
    assert.equal(migrated.rows[0].count, journal.entries.length)
    await migrate(db, { migrationsFolder: path.join(root, "drizzle") })
    assert.equal(
      (
        await client.query(
          "select count(*)::int as count from drizzle.__drizzle_migrations",
        )
      ).rows[0].count,
      journal.entries.length,
    )

    const preserved = await client.query(
      "select identifier,value from walls_verification where id='preserved-verification'",
    )
    assert.deepEqual(preserved.rows, [
      { identifier: "preserved-identifier", value: "preserved-value" },
    ])

    await t.test(
      "verification storage accepts complete OAuth state without truncation",
      async () => {
        const identifier = `oauth-${"x".repeat(300)}`
        const value = JSON.stringify({
          callbackURL: "http://localhost:3000/",
          errorURL: "http://localhost:3000/signin",
          codeVerifier: "v".repeat(128),
          additionalData: "fixture".repeat(40),
        })
        await client.query(
          "insert into walls_verification(id,identifier,value,expires_at) values ($1,$2,$3,now()+interval '10 minutes')",
          ["long-oauth-fixture", identifier, value],
        )
        const stored = await client.query(
          "select identifier,value from walls_verification where id=$1",
          ["long-oauth-fixture"],
        )
        assert.deepEqual(stored.rows, [{ identifier, value }])
      },
    )

    await t.test(
      "Better Auth OAuth start writes full state through the real Drizzle adapter",
      async () => {
        const baseURL = "http://localhost:3000"
        const callbackURL = `${baseURL}/?fixture=${"x".repeat(300)}`
        const policy = createAuthAccessPolicy({
          findUserByEmail: async () => undefined,
          findUserById: async () => undefined,
          findDiscordUser: async () => undefined,
          isInviteOnly: async () => true,
          isEmailInvited: async () => false,
        })
        const auth = betterAuth({
          baseURL,
          secret: "isolated-drizzle-oauth-fixture-secret-not-for-production",
          database: drizzleAdapter(db, {
            provider: "pg",
            schema: {
              user: schema.users,
              session: schema.sessions,
              account: schema.accounts,
              verification: schema.verification,
            },
          }),
          telemetry: { enabled: false },
          logger: { disabled: true },
          socialProviders: {
            discord: getDiscordProviderOptions(
              {
                clientId: "123456789012345679",
                clientSecret: "discord-db-fixture-secret",
              },
              policy,
            ),
          },
        })
        const response = await auth.handler(
          new Request(`${baseURL}/api/auth/sign-in/social`, {
            method: "POST",
            headers: { "content-type": "application/json", origin: baseURL },
            body: JSON.stringify({
              provider: "discord",
              callbackURL,
              errorCallbackURL: `${baseURL}/signin`,
            }),
          }),
        )
        assert.equal(response.status, 200)
        const body = await response.text()
        assert.ok(!body.includes("discord-db-fixture-secret"))
        const authorization = new URL(JSON.parse(body).url)
        assert.equal(authorization.origin, "https://discord.com")
        const stored = await client.query(
          "select value from walls_verification where identifier=$1",
          [
            getAuthStateVerificationIdentifier(
              authorization.searchParams.get("state"),
            ),
          ],
        )
        assert.equal(stored.rows.length, 1)
        assert.ok(stored.rows[0].value.length > 255)
        assert.equal(JSON.parse(stored.rows[0].value).callbackURL, callbackURL)
      },
    )

    await t.test("case-folded duplicate emails are rejected", async () => {
      await assert.rejects(
        client.query(
          "insert into walls_user(id,email,name) values ('duplicate','MEMBER@example.com','Duplicate')",
        ),
        { code: "23505" },
      )
    })
    await t.test(
      "a provider identity cannot be attached to a second user",
      async () => {
        await assert.rejects(
          client.query(
            "insert into walls_account(id,user_id,provider_id,account_id) values ('duplicate-account','second-owner','discord','preserved-discord-id')",
          ),
          { code: "23505" },
        )
      },
    )
    await t.test(
      "different providers may have the same provider-local ID",
      async () => {
        await client.query(
          "insert into walls_account(id,user_id,provider_id,account_id) values ('google-account','second-owner','google','preserved-discord-id')",
        )
      },
    )
    await t.test(
      "concurrent same-email signups create at most one user",
      async () => {
        const pool = new pg.Pool({ connectionString: url.toString(), max: 2 })
        try {
          const results = await Promise.allSettled([
            pool.query(
              "insert into walls_user(id,email,name) values ('race-one','race@example.com','Race One')",
            ),
            pool.query(
              "insert into walls_user(id,email,name) values ('race-two','RACE@example.com','Race Two')",
            ),
          ])
          assert.equal(
            results.filter((result) => result.status === "fulfilled").length,
            1,
          )
          const rejected = results.find(
            (result) => result.status === "rejected",
          )
          assert.equal(rejected.reason.code, "23505")
        } finally {
          await pool.end()
        }
      },
    )
    await t.test(
      "share link grants persist after revocation and cascade with the image",
      async () => {
        const fileId = (
          await client.query(
            "insert into walls_file(name,base64,uploaded_by,height,width,size) values ('shared.jpeg','c2hhcmVk','original-owner',1,1,6) returning id",
          )
        ).rows[0].id
        const linkId = (
          await client.query(
            "insert into walls_share_link(token,file_id,created_by,allow_guests) values ('fixture-token',$1,'original-owner',true) returning id",
            [fileId],
          )
        ).rows[0].id
        await assert.rejects(
          client.query(
            "insert into walls_share_link(token,file_id,created_by) values ('fixture-token',$1,'original-owner')",
            [fileId],
          ),
          { code: "23505" },
        )

        const grant =
          "insert into walls_image_access(file_id,user_id,share_link_id) values ($1,'second-owner',$2) on conflict do nothing"
        await client.query(grant, [fileId, linkId])
        await client.query(grant, [fileId, linkId])
        const grants = () =>
          client.query(
            "select user_id,share_link_id from walls_image_access where file_id=$1",
            [fileId],
          )
        assert.deepEqual((await grants()).rows, [
          { user_id: "second-owner", share_link_id: linkId },
        ])

        await client.query("delete from walls_share_link where id=$1", [linkId])
        assert.deepEqual((await grants()).rows, [
          { user_id: "second-owner", share_link_id: null },
        ])

        await client.query(
          "insert into walls_share_link(token,file_id,created_by) values ('fixture-token-2',$1,'original-owner')",
          [fileId],
        )
        await client.query("delete from walls_file where id=$1", [fileId])
        assert.equal((await grants()).rows.length, 0)
        const links = await client.query(
          "select count(*)::int as count from walls_share_link where file_id=$1",
          [fileId],
        )
        assert.equal(links.rows[0].count, 0)
      },
    )
    await t.test(
      "walls_file defines composite hot-query indexes with DESC ordering",
      async () => {
        const indexes = await client.query(
          `select indexname, indexdef
           from pg_indexes
           where schemaname = 'public'
             and tablename = 'walls_file'
             and indexname in (
               'file_parent_id_idx',
               'file_public_visibility_uploaded_at_id_idx',
               'file_uploaded_by_uploaded_at_id_idx'
             )
           order by indexname`,
        )
        assert.deepEqual(indexes.rows, [
          {
            indexname: "file_parent_id_idx",
            indexdef:
              "CREATE INDEX file_parent_id_idx ON public.walls_file USING btree (parent_id)",
          },
          {
            indexname: "file_public_visibility_uploaded_at_id_idx",
            indexdef:
              "CREATE INDEX file_public_visibility_uploaded_at_id_idx ON public.walls_file USING btree (public_visibility, uploaded_at DESC, id DESC)",
          },
          {
            indexname: "file_uploaded_by_uploaded_at_id_idx",
            indexdef:
              "CREATE INDEX file_uploaded_by_uploaded_at_id_idx ON public.walls_file USING btree (uploaded_by, uploaded_at DESC, id DESC)",
          },
        ])
      },
    )
    await t.test(
      "walls_settings includes default_public_visibility defaulting to false",
      async () => {
        await client.query(
          "insert into walls_settings(user_id,redirect_to_my_wall) values ('original-owner',true)",
        )
        const initial = await client.query(
          "select redirect_to_my_wall, default_public_visibility from walls_settings where user_id='original-owner'",
        )
        assert.deepEqual(initial.rows, [
          { redirect_to_my_wall: true, default_public_visibility: false },
        ])

        await client.query(
          `insert into walls_settings(user_id,default_public_visibility)
           values ('original-owner',true)
           on conflict (user_id) do update set default_public_visibility = excluded.default_public_visibility`,
        )
        const updated = await client.query(
          "select redirect_to_my_wall, default_public_visibility from walls_settings where user_id='original-owner'",
        )
        assert.deepEqual(updated.rows, [
          { redirect_to_my_wall: true, default_public_visibility: true },
        ])
      },
    )
  } finally {
    await client.end()
    await rm(temporary, { recursive: true })
  }
})

import { and, count, desc, eq, inArray, lte, sql, type SQL } from "drizzle-orm"
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core"

import {
  buildCursorPage,
  clampAdminPageSize,
  clampWallPageSize,
  type AdminInviteCursor,
  type AdminInviteRequestCursor,
  type AdminUserCursor,
  type CountedCursorPage,
  type CursorPage,
  type NsfwLevel,
  type WallCursor,
} from "@/lib/pagination"

import { file, heart, invite, inviteRequest, users } from "./schema"

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Database = PgDatabase<PgQueryResultHKT, any>

export type WallQueryOptions = {
  cursor?: WallCursor | null
  limit?: number
  maxNsfw?: NsfwLevel
}

export type ProfileWallQueryOptions = WallQueryOptions & {
  includePrivate: boolean
}

export type WallRow = {
  id: number
  name: string
  nsfw: number
  width: number
  height: number
  size: number
  viewCount: number
  uploadedAt: string
  publicVisibility: boolean
  heartCount: number
}

export type ProfileWallRow = WallRow

export type AdminUserRow = {
  id: string
  name: string | null
  email: string
  image: string | null
  joinedAt: Date | null
  isAdmin: boolean
  blocked: boolean
  lastSeen: Date | null
  wallCount: number
}

export type AdminInviteRow = {
  id: number
  email: string
  invitedBy: string
  invitedAt: Date
  inviterName: string | null
}

export type AdminInviteRequestRow = {
  id: number
  email: string
  requestedAt: Date
}

function wallsOf(userId: string, includePrivate: boolean): SQL {
  return includePrivate
    ? eq(file.uploadedBy, userId)
    : and(eq(file.uploadedBy, userId), eq(file.publicVisibility, true))!
}

function wallKeysetCondition(cursor: WallCursor): SQL {
  return sql`(${file.uploadedAt}, ${file.id}) < (${cursor.uploadedAt}::timestamp, ${cursor.id})`
}

const fileUploadedAtCursorSql = sql<string>`to_char(${file.uploadedAt}, 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`

/**
 * Paginated gallery, profile, and admin queries bound to a Drizzle PgDatabase.
 * Kept free of app env/cache imports so DB integration tests can execute the
 * exact production queries against a disposable Postgres fixture.
 */
export function createPaginationQueries(db: Database) {
  async function getHeartCountMap(
    fileIds: number[],
  ): Promise<Map<number, number>> {
    if (fileIds.length === 0) return new Map()
    const rows = await db
      .select({
        fileId: heart.fileId,
        count: count(),
      })
      .from(heart)
      .where(inArray(heart.fileId, fileIds))
      .groupBy(heart.fileId)
    return new Map(rows.map((row) => [row.fileId, Number(row.count)]))
  }

  async function selectWallPage(
    conditions: SQL[],
    limit?: number,
  ): Promise<CursorPage<WallRow, WallCursor>> {
    const pageSize = clampWallPageSize(limit)

    const rows = await db
      .select({
        id: file.id,
        name: file.name,
        nsfw: file.nsfw,
        width: file.width,
        height: file.height,
        size: file.size,
        viewCount: file.viewCount,
        publicVisibility: file.publicVisibility,
        uploadedAtCursor: fileUploadedAtCursorSql,
      })
      .from(file)
      .where(and(...conditions))
      .orderBy(desc(file.uploadedAt), desc(file.id))
      .limit(pageSize + 1)

    const page = buildCursorPage(rows, pageSize, (row) => ({
      uploadedAt: row.uploadedAtCursor,
      id: row.id,
    }))

    const heartCounts = await getHeartCountMap(page.items.map((row) => row.id))

    return {
      items: page.items.map(
        ({
          id,
          name,
          nsfw,
          width,
          height,
          size,
          viewCount,
          publicVisibility,
          uploadedAtCursor,
        }) => ({
          id,
          name,
          nsfw,
          width,
          height,
          size,
          viewCount,
          uploadedAt: uploadedAtCursor,
          publicVisibility,
          heartCount: heartCounts.get(id) ?? 0,
        }),
      ),
      nextCursor: page.nextCursor,
    }
  }

  async function getHomepageImages(
    options?: WallQueryOptions,
  ): Promise<CursorPage<WallRow, WallCursor>> {
    const conditions: SQL[] = [eq(file.publicVisibility, true)]
    if (options?.maxNsfw !== undefined) {
      conditions.push(lte(file.nsfw, options.maxNsfw))
    }
    if (options?.cursor) {
      conditions.push(wallKeysetCondition(options.cursor))
    }

    return selectWallPage(conditions, options?.limit)
  }

  async function getUploads(
    userId: string,
    options?: WallQueryOptions,
  ): Promise<CursorPage<WallRow, WallCursor>> {
    const conditions: SQL[] = [eq(file.uploadedBy, userId)]
    if (options?.maxNsfw !== undefined) {
      conditions.push(lte(file.nsfw, options.maxNsfw))
    }
    if (options?.cursor) {
      conditions.push(wallKeysetCondition(options.cursor))
    }

    return selectWallPage(conditions, options?.limit)
  }

  async function getUploadCount(userId: string): Promise<number> {
    const [row] = await db
      .select({ count: count() })
      .from(file)
      .where(eq(file.uploadedBy, userId))
    return Number(row?.count ?? 0)
  }

  async function getProfileWalls(
    userId: string,
    options: ProfileWallQueryOptions,
  ): Promise<CursorPage<ProfileWallRow, WallCursor>> {
    const conditions: SQL[] = [wallsOf(userId, options.includePrivate)]
    if (options.maxNsfw !== undefined) {
      conditions.push(lte(file.nsfw, options.maxNsfw))
    }
    if (options.cursor) {
      conditions.push(wallKeysetCondition(options.cursor))
    }

    return selectWallPage(conditions, options.limit)
  }

  async function getProfileStats(
    userId: string,
    { includePrivate }: { includePrivate: boolean },
  ) {
    const where = wallsOf(userId, includePrivate)
    const [[walls], [hearts]] = await Promise.all([
      db
        .select({
          count: count(),
          views: sql<string>`coalesce(sum(${file.viewCount}), 0)`,
          privateWalls: sql<number>`count(*) filter (where not ${file.publicVisibility})::int`,
        })
        .from(file)
        .where(where),
      db
        .select({ count: count() })
        .from(heart)
        .innerJoin(file, eq(heart.fileId, file.id))
        .where(where),
    ])
    return {
      walls: Number(walls?.count ?? 0),
      views: Number(walls?.views ?? 0),
      hearts: Number(hearts?.count ?? 0),
      privateWalls: Number(walls?.privateWalls ?? 0),
    }
  }

  async function getAllUsers(options?: {
    cursor?: AdminUserCursor | null
    limit?: number
  }): Promise<CountedCursorPage<AdminUserRow, AdminUserCursor>> {
    const pageSize = clampAdminPageSize(options?.limit)
    const sortAtExpr = sql`coalesce(${users.joinedAt}, ${users.createdAt})`
    const sortAtCursorSql = sql<string>`to_char(coalesce(${users.joinedAt}, ${users.createdAt}) AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`

    const baseQuery = db
      .select({
        id: users.id,
        name: users.name,
        email: users.email,
        image: users.image,
        joinedAt: users.joinedAt,
        isAdmin: users.isAdmin,
        blocked: users.blocked,
        lastSeen: users.lastSeen,
        sortAtCursor: sortAtCursorSql,
      })
      .from(users)

    const usersQuery = options?.cursor
      ? baseQuery.where(
          sql`(coalesce(${users.joinedAt}, ${users.createdAt}), ${users.id}) < (${options.cursor.sortAt}::timestamptz, ${options.cursor.id})`,
        )
      : baseQuery

    const [userRows, [totalRow]] = await Promise.all([
      usersQuery.orderBy(desc(sortAtExpr), desc(users.id)).limit(pageSize + 1),
      db.select({ count: count() }).from(users),
    ])

    const page = buildCursorPage(userRows, pageSize, (row) => ({
      sortAt: row.sortAtCursor,
      id: row.id,
    }))

    const pageUserIds = page.items.map((u) => u.id)
    const fileCounts =
      pageUserIds.length > 0
        ? await db
            .select({
              uploadedBy: file.uploadedBy,
              count: count(),
            })
            .from(file)
            .where(inArray(file.uploadedBy, pageUserIds))
            .groupBy(file.uploadedBy)
        : []

    const countMap = new Map(
      fileCounts.map((fc) => [fc.uploadedBy, Number(fc.count)]),
    )

    return {
      items: page.items.map(({ sortAtCursor: _sortAtCursor, ...u }) => ({
        ...u,
        wallCount: countMap.get(u.id) ?? 0,
      })),
      nextCursor: page.nextCursor,
      totalCount: Number(totalRow?.count ?? 0),
    }
  }

  async function getInviteRequests(options?: {
    cursor?: AdminInviteRequestCursor | null
    limit?: number
  }): Promise<
    CountedCursorPage<AdminInviteRequestRow, AdminInviteRequestCursor>
  > {
    const pageSize = clampAdminPageSize(options?.limit)
    const requestedAtCursorSql = sql<string>`to_char(${inviteRequest.requestedAt}, 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`

    const baseQuery = db
      .select({
        id: inviteRequest.id,
        email: inviteRequest.email,
        requestedAt: inviteRequest.requestedAt,
        requestedAtCursor: requestedAtCursorSql,
      })
      .from(inviteRequest)

    const requestsQuery = options?.cursor
      ? baseQuery.where(
          sql`(${inviteRequest.requestedAt}, ${inviteRequest.id}) < (${options.cursor.requestedAt}::timestamp, ${options.cursor.id})`,
        )
      : baseQuery

    const [rows, [totalRow]] = await Promise.all([
      requestsQuery
        .orderBy(desc(inviteRequest.requestedAt), desc(inviteRequest.id))
        .limit(pageSize + 1),
      db.select({ count: count() }).from(inviteRequest),
    ])

    const page = buildCursorPage(rows, pageSize, (row) => ({
      requestedAt: row.requestedAtCursor,
      id: row.id,
    }))

    return {
      items: page.items.map(({ id, email, requestedAt }) => ({
        id,
        email,
        requestedAt,
      })),
      nextCursor: page.nextCursor,
      totalCount: Number(totalRow?.count ?? 0),
    }
  }

  async function getInviteList(options?: {
    cursor?: AdminInviteCursor | null
    limit?: number
  }): Promise<CountedCursorPage<AdminInviteRow, AdminInviteCursor>> {
    const pageSize = clampAdminPageSize(options?.limit)
    const invitedAtCursorSql = sql<string>`to_char(${invite.invitedAt}, 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`

    const baseQuery = db
      .select({
        id: invite.id,
        email: invite.email,
        invitedBy: invite.invitedBy,
        invitedAt: invite.invitedAt,
        inviterName: users.name,
        invitedAtCursor: invitedAtCursorSql,
      })
      .from(invite)
      .leftJoin(users, eq(invite.invitedBy, users.id))

    const invitesQuery = options?.cursor
      ? baseQuery.where(
          sql`(${invite.invitedAt}, ${invite.id}) < (${options.cursor.invitedAt}::timestamp, ${options.cursor.id})`,
        )
      : baseQuery

    const [rows, [totalRow]] = await Promise.all([
      invitesQuery
        .orderBy(desc(invite.invitedAt), desc(invite.id))
        .limit(pageSize + 1),
      db.select({ count: count() }).from(invite),
    ])

    const page = buildCursorPage(rows, pageSize, (row) => ({
      invitedAt: row.invitedAtCursor,
      id: row.id,
    }))

    return {
      items: page.items.map(
        ({ id, email, invitedBy, invitedAt, inviterName }) => ({
          id,
          email,
          invitedBy,
          invitedAt,
          inviterName,
        }),
      ),
      nextCursor: page.nextCursor,
      totalCount: Number(totalRow?.count ?? 0),
    }
  }

  return {
    getHomepageImages,
    getUploads,
    getUploadCount,
    getProfileWalls,
    getProfileStats,
    getAllUsers,
    getInviteRequests,
    getInviteList,
  }
}

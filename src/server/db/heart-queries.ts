import { and, count, eq } from "drizzle-orm"
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core"

import type { HeartState } from "../../lib/hearts"
import type { heart as heartTable } from "./schema"

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Database = PgDatabase<PgQueryResultHKT, any>

/**
 * Heart queries bound to a database and the heart table. Kept free of app
 * imports so integration tests can run them against a fixture database.
 */
export function createHeartQueries(db: Database, heart: typeof heartTable) {
  async function getHeartCount(fileId: number) {
    const [row] = await db
      .select({ count: count() })
      .from(heart)
      .where(eq(heart.fileId, fileId))
    return row?.count ?? 0
  }

  async function hasHearted(fileId: number, userId: string) {
    const [row] = await db
      .select({ fileId: heart.fileId })
      .from(heart)
      .where(and(eq(heart.fileId, fileId), eq(heart.userId, userId)))
      .limit(1)
    return Boolean(row)
  }

  async function getHeartState(
    fileId: number,
    userId?: string | null,
  ): Promise<HeartState> {
    const [heartCount, hearted] = await Promise.all([
      getHeartCount(fileId),
      userId ? hasHearted(fileId, userId) : false,
    ])
    return { count: heartCount, hearted }
  }

  async function addHeart(fileId: number, userId: string) {
    await db.insert(heart).values({ fileId, userId }).onConflictDoNothing()
  }

  async function removeHeart(fileId: number, userId: string) {
    await db
      .delete(heart)
      .where(and(eq(heart.fileId, fileId), eq(heart.userId, userId)))
  }

  /** Idempotently sets whether the user hearts the file. */
  async function setHeart(
    fileId: number,
    userId: string,
    hearted: boolean,
  ): Promise<HeartState> {
    if (hearted) await addHeart(fileId, userId)
    else await removeHeart(fileId, userId)
    return { count: await getHeartCount(fileId), hearted }
  }

  return {
    getHeartCount,
    hasHearted,
    getHeartState,
    addHeart,
    removeHeart,
    setHeart,
  }
}

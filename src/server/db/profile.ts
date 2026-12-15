import { eq } from "drizzle-orm"

import { db } from "."
import { createPaginationQueries } from "./pagination-queries"
import { userAvatar, users } from "./schema"

const paginationQueries = createPaginationQueries(db)

export async function getProfileUser(userId: string) {
  const [user] = await db
    .select({
      id: users.id,
      name: users.name,
      image: users.image,
      joinedAt: users.joinedAt,
      createdAt: users.createdAt,
    })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1)
  return user ?? null
}

/**
 * Walls shown on a profile. Private walls are only included when the viewer
 * is the owner or an admin; use `getUploads` for the owner's own collection.
 */
export const getProfileWalls = paginationQueries.getProfileWalls

/** Wall, heart, view, and private-wall totals over the same walls `getProfileWalls` shows. */
export const getProfileStats = paginationQueries.getProfileStats

export async function getUserAvatar(userId: string) {
  const [avatar] = await db
    .select({
      base64: userAvatar.base64,
      contentType: userAvatar.contentType,
      updatedAt: userAvatar.updatedAt,
    })
    .from(userAvatar)
    .where(eq(userAvatar.userId, userId))
    .limit(1)
  return avatar ?? null
}

/** Stores an avatar and points `users.image` at it, atomically. */
export async function saveUserAvatar({
  userId,
  base64,
  contentType,
  updatedAt,
  image,
}: {
  userId: string
  base64: string
  contentType: string
  updatedAt: Date
  image: string
}) {
  await db.transaction(async (tx) => {
    await tx
      .insert(userAvatar)
      .values({ userId, base64, contentType, updatedAt })
      .onConflictDoUpdate({
        target: userAvatar.userId,
        set: { base64, contentType, updatedAt },
      })
    await tx.update(users).set({ image, updatedAt }).where(eq(users.id, userId))
  })
}

/** Removes the stored avatar and clears `users.image` (initials fallback). */
export async function removeUserAvatar(userId: string) {
  await db.transaction(async (tx) => {
    await tx.delete(userAvatar).where(eq(userAvatar.userId, userId))
    await tx
      .update(users)
      .set({ image: null, updatedAt: new Date() })
      .where(eq(users.id, userId))
  })
}

export async function updateUserName(userId: string, name: string) {
  await db
    .update(users)
    .set({ name, updatedAt: new Date() })
    .where(eq(users.id, userId))
}

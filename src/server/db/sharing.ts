import { randomBytes } from "crypto"
import { and, asc, count, desc, eq } from "drizzle-orm"

import { db } from "."
import { file, imageAccess, shareLink, users } from "./schema"

export function generateShareToken() {
  return randomBytes(24).toString("base64url")
}

export async function getFileOwnerId(fileId: number) {
  const [row] = await db
    .select({ ownerId: file.uploadedBy })
    .from(file)
    .where(eq(file.id, fileId))
    .limit(1)
  return row?.ownerId ?? null
}

export async function getShareLinks(fileId: number) {
  return await db
    .select({
      id: shareLink.id,
      token: shareLink.token,
      allowGuests: shareLink.allowGuests,
      createdAt: shareLink.createdAt,
      joinedCount: count(imageAccess.userId),
    })
    .from(shareLink)
    .leftJoin(imageAccess, eq(imageAccess.shareLinkId, shareLink.id))
    .where(eq(shareLink.fileId, fileId))
    .groupBy(shareLink.id)
    .orderBy(desc(shareLink.createdAt), desc(shareLink.id))
}

export async function getImageAccessList(fileId: number) {
  return await db
    .select({
      userId: users.id,
      name: users.name,
      image: users.image,
      grantedAt: imageAccess.grantedAt,
      shareLinkId: imageAccess.shareLinkId,
    })
    .from(imageAccess)
    .innerJoin(users, eq(users.id, imageAccess.userId))
    .where(eq(imageAccess.fileId, fileId))
    .orderBy(asc(imageAccess.grantedAt))
}

export async function insertShareLink({
  fileId,
  createdBy,
  allowGuests,
}: {
  fileId: number
  createdBy: string
  allowGuests: boolean
}) {
  const [row] = await db
    .insert(shareLink)
    .values({ token: generateShareToken(), fileId, createdBy, allowGuests })
    .returning({ id: shareLink.id, token: shareLink.token })
  return row!
}

export async function updateShareLinkGuests({
  linkId,
  fileId,
  allowGuests,
}: {
  linkId: number
  fileId: number
  allowGuests: boolean
}) {
  const changed = await db
    .update(shareLink)
    .set({ allowGuests })
    .where(and(eq(shareLink.id, linkId), eq(shareLink.fileId, fileId)))
    .returning({ id: shareLink.id })
  return changed.length > 0
}

/** Deletes a link. Grants made through it stay (their link reference is cleared). */
export async function deleteShareLink({
  linkId,
  fileId,
}: {
  linkId: number
  fileId: number
}) {
  const deleted = await db
    .delete(shareLink)
    .where(and(eq(shareLink.id, linkId), eq(shareLink.fileId, fileId)))
    .returning({ id: shareLink.id })
  return deleted.length > 0
}

export async function grantImageAccess({
  fileId,
  userId,
  shareLinkId,
}: {
  fileId: number
  userId: string
  shareLinkId: number | null
}) {
  await db
    .insert(imageAccess)
    .values({ fileId, userId, shareLinkId })
    .onConflictDoNothing()
}

export async function deleteImageAccess({
  fileId,
  userId,
}: {
  fileId: number
  userId: string
}) {
  const deleted = await db
    .delete(imageAccess)
    .where(and(eq(imageAccess.fileId, fileId), eq(imageAccess.userId, userId)))
    .returning({ userId: imageAccess.userId })
  return deleted.length > 0
}

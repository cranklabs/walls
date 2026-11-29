import { and, eq } from "drizzle-orm"

import { getSession } from "./auth"
import { db } from "./db"
import { isGuestViewingAllowed } from "./db/queries"
import { file, imageAccess, shareLink } from "./db/schema"
import {
  decideImageAccess,
  type ImageAccessDecision,
  type ImageAccessSubject,
} from "./image-access-policy"

export { decideImageAccess }
export type { ImageAccessDecision }

export async function findShareLink(token: string) {
  const [link] = await db
    .select({
      id: shareLink.id,
      fileId: shareLink.fileId,
      allowGuests: shareLink.allowGuests,
    })
    .from(shareLink)
    .where(eq(shareLink.token, token))
    .limit(1)
  return link ?? null
}

export async function hasImageGrant(fileId: number, userId: string) {
  const [grant] = await db
    .select({ fileId: imageAccess.fileId })
    .from(imageAccess)
    .where(and(eq(imageAccess.fileId, fileId), eq(imageAccess.userId, userId)))
    .limit(1)
  return Boolean(grant)
}

/**
 * Resolves whether the current request may view an image. Pass the share
 * token from the URL (if any) so signed-out visitors can use guest links.
 */
export async function checkImageAccess(
  image: { id: number } & ImageAccessSubject,
  { shareToken }: { shareToken?: string | null } = {},
): Promise<ImageAccessDecision> {
  const session = await getSession()
  const viewer = session
    ? { id: session.user.id, isAdmin: Boolean(session.user.isAdmin) }
    : null

  const link = shareToken ? await findShareLink(shareToken) : null
  const matchingLink = link?.fileId === image.id ? link : null

  return decideImageAccess(viewer, image, {
    guestViewingAllowed: await isGuestViewingAllowed(),
    hasGrant: viewer ? await hasImageGrant(image.id, viewer.id) : false,
    shareLink: matchingLink,
  })
}

export async function checkImageAccessByName(
  name: string,
  options: { shareToken?: string | null } = {},
) {
  const [image] = await db
    .select({
      id: file.id,
      ownerId: file.uploadedBy,
      publicVisibility: file.publicVisibility,
    })
    .from(file)
    .where(eq(file.name, name))
    .limit(1)
  if (!image) return null
  return { image, decision: await checkImageAccess(image, options) }
}

"use server"

import { eq } from "drizzle-orm"

import { setHeartInputSchema, type SetHeartInput } from "@/lib/hearts"

import { getSession } from "../auth"
import { db } from "../db"
import { setHeart as setHeartQuery } from "../db/hearts"
import { file } from "../db/schema"
import { checkImageAccess } from "../image-access"

export type SetHeartResult =
  | { status: "success"; count: number; hearted: boolean }
  | { status: "error"; message: string }

/**
 * Sets whether the signed-in user hearts an image. The desired state is
 * explicit rather than a toggle so repeated or concurrent requests converge.
 */
export async function setHeart(input: SetHeartInput): Promise<SetHeartResult> {
  const session = await getSession()
  if (!session) {
    return { status: "error", message: "Sign in to heart images" }
  }
  if (session.user.blocked) {
    return { status: "error", message: "Account is blocked" }
  }

  const parsed = setHeartInputSchema.safeParse(input)
  if (!parsed.success) {
    return { status: "error", message: "Invalid request" }
  }
  const { id, hearted, shareToken } = parsed.data

  const [image] = await db
    .select({
      id: file.id,
      ownerId: file.uploadedBy,
      publicVisibility: file.publicVisibility,
    })
    .from(file)
    .where(eq(file.id, id))
    .limit(1)
  if (!image) {
    return { status: "error", message: "Image not found" }
  }

  const access = await checkImageAccess(image, { shareToken })
  if (!access.allowed) {
    return { status: "error", message: "Image not found" }
  }

  try {
    const state = await setHeartQuery(image.id, session.user.id, hearted)
    return { status: "success", ...state }
  } catch (error) {
    // The image may have been deleted after the access check.
    console.error("[setHeart] Failed to update heart", error)
    return { status: "error", message: "Could not update heart" }
  }
}

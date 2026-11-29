"use server"

import { eq, sql } from "drizzle-orm"

import { parseImageId } from "@/lib/view-count"

import { db } from "../db"
import { file } from "../db/schema"
import { checkImageAccess } from "../image-access"

/**
 * Records one view of an image and returns the updated count. Called from the
 * image page after it mounts in the browser, so prefetches and server renders
 * are never counted. The owner's own views are not counted.
 */
export async function recordView({
  id,
  shareToken,
}: {
  id: number
  shareToken?: string | null
}) {
  const imageId = parseImageId(id)
  if (imageId === null) {
    return { status: "error" as const, message: "Invalid image" }
  }
  const token =
    typeof shareToken === "string" && shareToken.length <= 256
      ? shareToken
      : null

  const [image] = await db
    .select({
      id: file.id,
      ownerId: file.uploadedBy,
      publicVisibility: file.publicVisibility,
      viewCount: file.viewCount,
    })
    .from(file)
    .where(eq(file.id, imageId))
    .limit(1)
  if (!image) {
    return { status: "error" as const, message: "Image not found" }
  }

  const access = await checkImageAccess(image, { shareToken: token })
  if (!access.allowed) {
    return { status: "error" as const, message: "Image not found" }
  }
  if (access.reason === "owner") {
    return {
      status: "success" as const,
      counted: false,
      viewCount: image.viewCount,
    }
  }

  const [updated] = await db
    .update(file)
    .set({ viewCount: sql`${file.viewCount} + 1` })
    .where(eq(file.id, imageId))
    .returning({ viewCount: file.viewCount })
  if (!updated) {
    return { status: "error" as const, message: "Image not found" }
  }

  return {
    status: "success" as const,
    counted: true,
    viewCount: updated.viewCount,
  }
}

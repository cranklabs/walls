"use server"

import { fromByteArray } from "base64-js"
import { revalidatePath } from "next/cache"

import {
  AVATAR_CONTENT_TYPE,
  AVATAR_MAX_BYTES,
  AVATAR_SIZE,
  buildAvatarUrl,
} from "@/lib/profile"

import { getSession } from "../auth"
import { AvatarImageError, processAvatarImage } from "../avatar-image"
import { saveUserAvatar } from "../db/profile"

export async function updateAvatar(
  formData: FormData,
): Promise<{ success: boolean; message: string; image?: string }> {
  const user = (await getSession())?.user
  if (!user || user.blocked) {
    return { success: false, message: "Not authenticated" }
  }

  const upload = formData.get("avatar")
  if (!(upload instanceof File)) {
    return { success: false, message: "Choose an image first." }
  }
  if (upload.size > AVATAR_MAX_BYTES) {
    return { success: false, message: "The image is too large (max 10 MB)." }
  }

  let webp: Buffer
  try {
    webp = await processAvatarImage(
      new Uint8Array(await upload.arrayBuffer()),
      {
        size: AVATAR_SIZE,
        maxBytes: AVATAR_MAX_BYTES,
      },
    )
  } catch (error) {
    if (error instanceof AvatarImageError) {
      return { success: false, message: error.message }
    }
    throw error
  }

  const updatedAt = new Date()
  const image = buildAvatarUrl(user.id, updatedAt)
  await saveUserAvatar({
    userId: user.id,
    base64: fromByteArray(webp),
    contentType: AVATAR_CONTENT_TYPE,
    updatedAt,
    image,
  })

  revalidatePath("/", "layout")
  return { success: true, message: "Profile picture updated", image }
}

"use server"

import { revalidatePath } from "next/cache"

import { getSession } from "../auth"
import { removeUserAvatar } from "../db/profile"

export async function removeAvatar(): Promise<{
  success: boolean
  message: string
}> {
  const user = (await getSession())?.user
  if (!user || user.blocked) {
    return { success: false, message: "Not authenticated" }
  }

  await removeUserAvatar(user.id)

  revalidatePath("/", "layout")
  return { success: true, message: "Profile picture removed" }
}

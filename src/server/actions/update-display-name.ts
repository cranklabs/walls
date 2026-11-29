"use server"

import { revalidatePath } from "next/cache"

import { validateDisplayName } from "@/lib/profile"

import { getSession } from "../auth"
import { updateUserName } from "../db/profile"

export async function updateDisplayName(input: string): Promise<{
  success: boolean
  message: string
  name?: string
}> {
  const user = (await getSession())?.user
  if (!user || user.blocked) {
    return { success: false, message: "Not authenticated" }
  }

  const result = validateDisplayName(input)
  if (!result.ok) return { success: false, message: result.message }
  if (result.name === user.name) {
    return { success: true, message: "No change", name: result.name }
  }

  await updateUserName(user.id, result.name)

  revalidatePath("/", "layout")
  return { success: true, message: "Name updated", name: result.name }
}

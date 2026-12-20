"use server"

import { revalidatePath } from "next/cache"

import { getSession } from "../auth"
import { db } from "../db"
import { settings } from "../db/schema"
import { _getSettings } from "../settings"

export type SetDefaultPublicVisibilityResult =
  | {
      success: true
      defaultPublicVisibility: boolean
      message: string
    }
  | {
      success: false
      message: string
    }

export async function setDefaultPublicVisibility(
  enabled: boolean,
): Promise<SetDefaultPublicVisibilityResult> {
  const session = await getSession()
  const user = session?.user
  if (!user) return { success: false, message: "Not authenticated" }
  if (user.blocked) return { success: false, message: "Account is blocked" }

  const defaultPublicVisibility = Boolean(enabled)

  const userSettings = await _getSettings(user.id)
  if (userSettings.defaultPublicVisibility === defaultPublicVisibility) {
    return {
      success: true,
      defaultPublicVisibility,
      message: "No change",
    }
  }

  await db
    .insert(settings)
    .values({ userId: user.id, defaultPublicVisibility })
    .onConflictDoUpdate({
      target: settings.userId,
      set: { defaultPublicVisibility },
    })

  revalidatePath("/settings")

  return {
    success: true,
    defaultPublicVisibility,
    message: defaultPublicVisibility
      ? "New wallpapers will default to Public"
      : "New wallpapers will default to Private",
  }
}

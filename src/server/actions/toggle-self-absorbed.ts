"use server"

import { revalidatePath } from "next/cache"

import { getSession } from "../auth"
import { db } from "../db"
import { settings } from "../db/schema"
import { _getSettings } from "../settings"

export async function setSelfAbsorbedMode(
  selfAbsorbedMode: boolean,
): Promise<{ success: boolean; message: string }> {
  const user = (await getSession())?.user
  if (!user) return { success: false, message: "Not authenticated" }

  const redirectToMyWall = selfAbsorbedMode ? true : false

  const userSettings = await _getSettings(user.id)
  if (userSettings.redirectToMyWall === redirectToMyWall)
    return { success: true, message: "No change" }

  await db
    .insert(settings)
    .values({ userId: user.id, redirectToMyWall })
    .onConflictDoUpdate({
      target: settings.userId,
      set: { redirectToMyWall },
    })

  revalidatePath("/settings")

  return {
    success: true,
    message: `Turned ${redirectToMyWall ? "on" : "off"} self absorbed mode`,
  }
}

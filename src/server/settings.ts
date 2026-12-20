import { eq } from "drizzle-orm"

import { getSession } from "./auth"
import { db } from "./db"
import { settings } from "./db/schema"

export type UserSettings = typeof settings.$inferSelect

export function defaultSettings(userId: string): UserSettings {
  return {
    userId,
    redirectToMyWall: false,
    defaultPublicVisibility: false,
  }
}

/**
 * INTERNAL
 */
export async function _getSettings(userId: string): Promise<UserSettings> {
  const [userSettings] = await db
    .select()
    .from(settings)
    .where(eq(settings.userId, userId))
    .limit(1)

  return userSettings ?? defaultSettings(userId)
}

export async function _getRedirectToMyWallCurrentUser(): Promise<boolean> {
  const session = await getSession()
  const user = session?.user
  if (!user) return false
  const userSettings = await _getSettings(user.id)
  return userSettings.redirectToMyWall
}

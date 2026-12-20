"use server"

import {
  DEFAULT_WALL_PAGE_SIZE,
  isValidStringId,
  MAX_WALL_PAGE_SIZE,
  MIN_WALL_PAGE_SIZE,
  parseMaxNsfw,
  parseWallCursor,
  validateOptionalCursor,
  validatePageSize,
  type NsfwLevel,
  type WallCursor,
} from "@/lib/pagination"
import { getSession } from "@/server/auth"
import { getProfileWalls } from "@/server/db/profile"
import {
  getHomepageImages,
  getUploads,
  isGuestViewingAllowed,
} from "@/server/db/queries"

export type WallImageItem = {
  id: number
  name: string
  nsfw: number
  width: number
  height: number
  size: number
  viewCount: number
  uploadedAt: string
  publicVisibility: boolean
  heartCount: number
  isPrivate?: boolean
}

export type LoadWallsResult =
  | {
      ok: true
      items: WallImageItem[]
      nextCursor: WallCursor | null
    }
  | {
      ok: false
      error: string
    }

const WALL_PAGE_BOUNDS = {
  defaultSize: DEFAULT_WALL_PAGE_SIZE,
  min: MIN_WALL_PAGE_SIZE,
  max: MAX_WALL_PAGE_SIZE,
}

function validateWallPageInput(input?: {
  cursor?: WallCursor | null
  maxNsfw?: NsfwLevel
  limit?: number
}):
  | {
      ok: true
      cursor: WallCursor | null
      maxNsfw: NsfwLevel | undefined
      limit: number
    }
  | { ok: false; error: string } {
  const cursorResult = validateOptionalCursor(input?.cursor, parseWallCursor)
  if (!cursorResult.ok) {
    return { ok: false, error: "Invalid pagination cursor" }
  }

  const nsfwResult = parseMaxNsfw(input?.maxNsfw)
  if (!nsfwResult.ok) {
    return { ok: false, error: "Invalid NSFW filter" }
  }

  const limitResult = validatePageSize(input?.limit, WALL_PAGE_BOUNDS)
  if (!limitResult.ok) {
    return { ok: false, error: "Invalid page size" }
  }

  return {
    ok: true,
    cursor: cursorResult.cursor,
    maxNsfw: nsfwResult.maxNsfw,
    limit: limitResult.limit,
  }
}

export async function loadHomepageWallsAction(input?: {
  cursor?: WallCursor | null
  maxNsfw?: NsfwLevel
  limit?: number
}): Promise<LoadWallsResult> {
  const session = await getSession()
  if (session) {
    if (session.user.blocked) {
      return { ok: false, error: "Account is blocked" }
    }
  } else {
    const guestAllowed = await isGuestViewingAllowed()
    if (!guestAllowed) {
      return { ok: false, error: "Not authorized" }
    }
  }

  const validated = validateWallPageInput(input)
  if (!validated.ok) return validated

  const page = await getHomepageImages({
    cursor: validated.cursor,
    limit: validated.limit,
    maxNsfw: validated.maxNsfw,
  })

  return {
    ok: true,
    items: page.items,
    nextCursor: page.nextCursor,
  }
}

export async function loadMyWallsAction(input?: {
  cursor?: WallCursor | null
  maxNsfw?: NsfwLevel
  limit?: number
}): Promise<LoadWallsResult> {
  const session = await getSession()
  if (!session) {
    return { ok: false, error: "Not authenticated" }
  }
  if (session.user.blocked) {
    return { ok: false, error: "Account is blocked" }
  }

  const validated = validateWallPageInput(input)
  if (!validated.ok) return validated

  const page = await getUploads(session.user.id, {
    cursor: validated.cursor,
    limit: validated.limit,
    maxNsfw: validated.maxNsfw,
  })

  return {
    ok: true,
    items: page.items,
    nextCursor: page.nextCursor,
  }
}

export async function loadProfileWallsAction(input: {
  userId: string
  cursor?: WallCursor | null
  maxNsfw?: NsfwLevel
  limit?: number
}): Promise<LoadWallsResult> {
  const session = await getSession()
  if (session) {
    if (session.user.blocked) {
      return { ok: false, error: "Account is blocked" }
    }
  } else {
    const guestAllowed = await isGuestViewingAllowed()
    if (!guestAllowed) {
      return { ok: false, error: "Not authorized" }
    }
  }

  if (!isValidStringId(input?.userId)) {
    return { ok: false, error: "Invalid user" }
  }

  const validated = validateWallPageInput(input)
  if (!validated.ok) return validated

  // Derive private-wall visibility strictly server-side; never trust client input.
  const includePrivate = Boolean(
    session && (session.user.id === input.userId || session.user.isAdmin),
  )

  const page = await getProfileWalls(input.userId, {
    includePrivate,
    cursor: validated.cursor,
    limit: validated.limit,
    maxNsfw: validated.maxNsfw,
  })

  return {
    ok: true,
    items: page.items.map((w) => ({
      ...w,
      isPrivate: !w.publicVisibility,
    })),
    nextCursor: page.nextCursor,
  }
}

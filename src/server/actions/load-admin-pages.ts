"use server"

import {
  DEFAULT_ADMIN_PAGE_SIZE,
  MAX_ADMIN_PAGE_SIZE,
  MIN_ADMIN_PAGE_SIZE,
  parseAdminInviteCursor,
  parseAdminInviteRequestCursor,
  parseAdminUserCursor,
  validateOptionalCursor,
  validatePageSize,
  type AdminInviteCursor,
  type AdminInviteRequestCursor,
  type AdminUserCursor,
  type CountedCursorPage,
} from "@/lib/pagination"
import { getSession } from "@/server/auth"
import type {
  AdminInviteRequestRow,
  AdminInviteRow,
  AdminUserRow,
} from "@/server/db/pagination-queries"
import {
  getAllUsers,
  getInviteList,
  getInviteRequests,
} from "@/server/db/queries"

export type LoadAdminPageResult<TItem, TCursor> =
  | ({ ok: true } & CountedCursorPage<TItem, TCursor>)
  | { ok: false; error: string }

const ADMIN_PAGE_BOUNDS = {
  defaultSize: DEFAULT_ADMIN_PAGE_SIZE,
  min: MIN_ADMIN_PAGE_SIZE,
  max: MAX_ADMIN_PAGE_SIZE,
}

async function requireAdminSession() {
  const session = await getSession()
  if (!session || !session.user.isAdmin || session.user.blocked) {
    return null
  }
  return session
}

export async function loadAdminUsersPageAction(input?: {
  cursor?: AdminUserCursor | null
  limit?: number
}): Promise<LoadAdminPageResult<AdminUserRow, AdminUserCursor>> {
  const session = await requireAdminSession()
  if (!session) {
    return { ok: false, error: "Not authorized" }
  }

  const cursorResult = validateOptionalCursor(
    input?.cursor,
    parseAdminUserCursor,
  )
  if (!cursorResult.ok) {
    return { ok: false, error: "Invalid pagination cursor" }
  }

  const limitResult = validatePageSize(input?.limit, ADMIN_PAGE_BOUNDS)
  if (!limitResult.ok) {
    return { ok: false, error: "Invalid page size" }
  }

  const page = await getAllUsers({
    cursor: cursorResult.cursor,
    limit: limitResult.limit,
  })

  return { ok: true, ...page }
}

export async function loadAdminInviteRequestsPageAction(input?: {
  cursor?: AdminInviteRequestCursor | null
  limit?: number
}): Promise<
  LoadAdminPageResult<AdminInviteRequestRow, AdminInviteRequestCursor>
> {
  const session = await requireAdminSession()
  if (!session) {
    return { ok: false, error: "Not authorized" }
  }

  const cursorResult = validateOptionalCursor(
    input?.cursor,
    parseAdminInviteRequestCursor,
  )
  if (!cursorResult.ok) {
    return { ok: false, error: "Invalid pagination cursor" }
  }

  const limitResult = validatePageSize(input?.limit, ADMIN_PAGE_BOUNDS)
  if (!limitResult.ok) {
    return { ok: false, error: "Invalid page size" }
  }

  const page = await getInviteRequests({
    cursor: cursorResult.cursor,
    limit: limitResult.limit,
  })

  return { ok: true, ...page }
}

export async function loadAdminInvitesPageAction(input?: {
  cursor?: AdminInviteCursor | null
  limit?: number
}): Promise<LoadAdminPageResult<AdminInviteRow, AdminInviteCursor>> {
  const session = await requireAdminSession()
  if (!session) {
    return { ok: false, error: "Not authorized" }
  }

  const cursorResult = validateOptionalCursor(
    input?.cursor,
    parseAdminInviteCursor,
  )
  if (!cursorResult.ok) {
    return { ok: false, error: "Invalid pagination cursor" }
  }

  const limitResult = validatePageSize(input?.limit, ADMIN_PAGE_BOUNDS)
  if (!limitResult.ok) {
    return { ok: false, error: "Invalid page size" }
  }

  const page = await getInviteList({
    cursor: cursorResult.cursor,
    limit: limitResult.limit,
  })

  return { ok: true, ...page }
}

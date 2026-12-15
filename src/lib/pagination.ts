export const DEFAULT_WALL_PAGE_SIZE = 30
export const MIN_WALL_PAGE_SIZE = 1
export const MAX_WALL_PAGE_SIZE = 48

export const DEFAULT_ADMIN_PAGE_SIZE = 25
export const MIN_ADMIN_PAGE_SIZE = 1
export const MAX_ADMIN_PAGE_SIZE = 100

export type NsfwFilter = "none" | "mild" | "all"
export type NsfwLevel = 0 | 1 | 2

export type WallCursor = {
  uploadedAt: string
  id: number
}

export type AdminUserCursor = {
  sortAt: string
  id: string
}

export type AdminInviteRequestCursor = {
  requestedAt: string
  id: number
}

export type AdminInviteCursor = {
  invitedAt: string
  id: number
}

export type CursorPage<TItem, TCursor> = {
  items: TItem[]
  nextCursor: TCursor | null
}

export type CountedCursorPage<TItem, TCursor> = CursorPage<TItem, TCursor> & {
  totalCount: number
}

const PG_INT4_MAX = 2_147_483_647
const MAX_STRING_ID_LENGTH = 255

const ISO_TIMESTAMP_RE =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d{1,6})?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

export function isValidIsoTimestamp(value: unknown): value is string {
  if (typeof value !== "string" || value.length > 64) return false
  const match = ISO_TIMESTAMP_RE.exec(value)
  if (!match) return false

  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  const hour = Number(match[4])
  const minute = Number(match[5])
  const second = Number(match[6])

  if (
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > 31 ||
    hour > 23 ||
    minute > 59 ||
    second > 59
  ) {
    return false
  }

  // Reject rolled-over calendar dates such as Feb 31.
  const dateCheck = new Date(Date.UTC(year, month - 1, day))
  if (
    dateCheck.getUTCFullYear() !== year ||
    dateCheck.getUTCMonth() !== month - 1 ||
    dateCheck.getUTCDate() !== day
  ) {
    return false
  }

  return !Number.isNaN(Date.parse(value))
}

export function isValidPositiveIntId(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isSafeInteger(value) &&
    value >= 1 &&
    value <= PG_INT4_MAX
  )
}

export function isValidStringId(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length >= 1 &&
    value.length <= MAX_STRING_ID_LENGTH &&
    !value.includes("\0")
  )
}

export function clampPageSize(
  limit: unknown,
  { defaultSize, min, max }: { defaultSize: number; min: number; max: number },
): number {
  if (typeof limit !== "number" || !Number.isFinite(limit)) {
    return defaultSize
  }
  const truncated = Math.trunc(limit)
  return Math.min(max, Math.max(min, truncated))
}

export function clampWallPageSize(limit?: number): number {
  return clampPageSize(limit, {
    defaultSize: DEFAULT_WALL_PAGE_SIZE,
    min: MIN_WALL_PAGE_SIZE,
    max: MAX_WALL_PAGE_SIZE,
  })
}

export function clampAdminPageSize(limit?: number): number {
  return clampPageSize(limit, {
    defaultSize: DEFAULT_ADMIN_PAGE_SIZE,
    min: MIN_ADMIN_PAGE_SIZE,
    max: MAX_ADMIN_PAGE_SIZE,
  })
}

export function validatePageSize(
  limit: unknown,
  bounds: { defaultSize: number; min: number; max: number },
): { ok: true; limit: number } | { ok: false } {
  if (limit === undefined || limit === null) {
    return { ok: true, limit: bounds.defaultSize }
  }
  if (typeof limit !== "number" || !Number.isFinite(limit)) {
    return { ok: false }
  }
  return { ok: true, limit: clampPageSize(limit, bounds) }
}

export function nsfwFilterToMaxLevel(filter: NsfwFilter): NsfwLevel {
  switch (filter) {
    case "none":
      return 0
    case "mild":
      return 1
    case "all":
      return 2
  }
}

export function isValidNsfwLevel(value: unknown): value is NsfwLevel {
  return value === 0 || value === 1 || value === 2
}

export function parseMaxNsfw(
  value: unknown,
): { ok: true; maxNsfw: NsfwLevel | undefined } | { ok: false } {
  if (value === undefined || value === null) {
    return { ok: true, maxNsfw: undefined }
  }
  if (isValidNsfwLevel(value)) {
    return { ok: true, maxNsfw: value }
  }
  return { ok: false }
}

export function parseWallCursor(input: unknown): WallCursor | null {
  if (!isRecord(input)) return null
  if (!isValidIsoTimestamp(input.uploadedAt)) return null
  if (!isValidPositiveIntId(input.id)) return null
  return {
    uploadedAt: input.uploadedAt,
    id: input.id,
  }
}

export function parseAdminUserCursor(input: unknown): AdminUserCursor | null {
  if (!isRecord(input)) return null
  if (!isValidIsoTimestamp(input.sortAt)) return null
  if (!isValidStringId(input.id)) return null
  return {
    sortAt: input.sortAt,
    id: input.id,
  }
}

export function parseAdminInviteRequestCursor(
  input: unknown,
): AdminInviteRequestCursor | null {
  if (!isRecord(input)) return null
  if (!isValidIsoTimestamp(input.requestedAt)) return null
  if (!isValidPositiveIntId(input.id)) return null
  return {
    requestedAt: input.requestedAt,
    id: input.id,
  }
}

export function parseAdminInviteCursor(
  input: unknown,
): AdminInviteCursor | null {
  if (!isRecord(input)) return null
  if (!isValidIsoTimestamp(input.invitedAt)) return null
  if (!isValidPositiveIntId(input.id)) return null
  return {
    invitedAt: input.invitedAt,
    id: input.id,
  }
}

export function validateOptionalCursor<TCursor>(
  input: unknown,
  parse: (value: unknown) => TCursor | null,
): { ok: true; cursor: TCursor | null } | { ok: false } {
  if (input === undefined || input === null) {
    return { ok: true, cursor: null }
  }
  const cursor = parse(input)
  if (!cursor) {
    return { ok: false }
  }
  return { ok: true, cursor }
}

export function buildCursorPage<TRow, TCursor>(
  rows: readonly TRow[],
  limit: number,
  getCursor: (row: TRow) => TCursor,
): CursorPage<TRow, TCursor> {
  const safeLimit = Math.max(1, Math.trunc(limit))
  const hasMore = rows.length > safeLimit
  const items = hasMore ? rows.slice(0, safeLimit) : rows.slice()
  const lastItem = items[items.length - 1]
  const nextCursor =
    hasMore && lastItem !== undefined ? getCursor(lastItem) : null
  return { items, nextCursor }
}

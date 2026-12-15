"use server"

import { revalidatePath } from "next/cache"
import { headers } from "next/headers"
import { z } from "zod"

import {
  createInviteRequest,
  hasExistingRequest,
  isEmailInvited,
  isExistingUser,
} from "@/server/db/queries"
import { createRateLimiter, extractClientIp } from "@/server/rate-limit"

const INVITE_REQUEST_MAX_PER_WINDOW = 5
const INVITE_REQUEST_WINDOW_MS = 15 * 60 * 1000

const inviteRequestLimiter = createRateLimiter({
  maxRequests: INVITE_REQUEST_MAX_PER_WINDOW,
  windowMs: INVITE_REQUEST_WINDOW_MS,
})

const inviteEmailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .max(254)
  .pipe(z.email())

const UNIFORM_SUCCESS_MESSAGE =
  "If this email is eligible, your access request has been submitted for administrator review."
const INVALID_EMAIL_MESSAGE = "Please enter a valid email address."
const RATE_LIMIT_MESSAGE = "Too many requests. Please try again later."

function uniformSuccessResponse() {
  return {
    success: true,
    message: UNIFORM_SUCCESS_MESSAGE,
  }
}

function isUniqueConstraintError(error: unknown): boolean {
  let current: unknown = error
  const seen = new Set<unknown>()

  while (current && typeof current === "object" && !seen.has(current)) {
    seen.add(current)
    const record = current as { code?: unknown; cause?: unknown }
    if (record.code === "23505") {
      return true
    }
    current = record.cause
  }

  return false
}

export async function requestInvite(email: string): Promise<{
  success: boolean
  message: string
}> {
  const clientIp = extractClientIp(await headers())
  const rateLimit = inviteRequestLimiter.check(clientIp)
  if (!rateLimit.allowed) {
    return { success: false, message: RATE_LIMIT_MESSAGE }
  }

  const parsed = inviteEmailSchema.safeParse(email)
  if (!parsed.success) {
    return { success: false, message: INVALID_EMAIL_MESSAGE }
  }
  const normalizedEmail = parsed.data

  // Return the same generic success response regardless of account, invite, or
  // prior request state so callers cannot enumerate email addresses.
  if (await isExistingUser(normalizedEmail)) {
    return uniformSuccessResponse()
  }

  if (await isEmailInvited(normalizedEmail)) {
    return uniformSuccessResponse()
  }

  if (await hasExistingRequest(normalizedEmail)) {
    return uniformSuccessResponse()
  }

  try {
    await createInviteRequest(normalizedEmail)
  } catch (error) {
    if (isUniqueConstraintError(error)) {
      return uniformSuccessResponse()
    }
    throw error
  }

  revalidatePath("/settings")

  return uniformSuccessResponse()
}

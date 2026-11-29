"use server"

import { revalidatePath } from "next/cache"
import { z } from "zod"

import { getSession } from "../auth"
import {
  deleteImageAccess,
  deleteShareLink,
  getFileOwnerId,
  insertShareLink,
  updateShareLinkGuests,
} from "../db/sharing"

type SharingResult = { status: "success" | "error"; message: string }

const fileIdSchema = z.number().int().positive()
const linkIdSchema = z.number().int().positive()

const createSchema = z.object({
  fileId: fileIdSchema,
  allowGuests: z.boolean(),
})

const toggleGuestsSchema = z.object({
  fileId: fileIdSchema,
  linkId: linkIdSchema,
  allowGuests: z.boolean(),
})

const revokeSchema = z.object({
  fileId: fileIdSchema,
  linkId: linkIdSchema,
})

const removeAccessSchema = z.object({
  fileId: fileIdSchema,
  userId: z.string().min(1).max(255),
})

function error(message: string): SharingResult {
  return { status: "error", message }
}

/** Resolves the signed-in user if they own the image or are an admin. */
async function authorizeManager(fileId: number) {
  const session = await getSession()
  if (!session) return { error: error("Not authenticated") }
  if (session.user.blocked) return { error: error("Account is blocked") }

  const ownerId = await getFileOwnerId(fileId)
  if (!ownerId) return { error: error("Image not found") }
  if (ownerId !== session.user.id && !session.user.isAdmin) {
    return { error: error("You do not own this image") }
  }
  return { session }
}

export async function createShareLink(
  input: z.input<typeof createSchema>,
): Promise<SharingResult> {
  const parsed = createSchema.safeParse(input)
  if (!parsed.success) return error("Invalid request")
  const { fileId, allowGuests } = parsed.data

  const auth = await authorizeManager(fileId)
  if (auth.error) return auth.error

  await insertShareLink({
    fileId,
    createdBy: auth.session.user.id,
    allowGuests,
  })
  revalidatePath(`/walls/${fileId}`)
  return {
    status: "success",
    message: allowGuests
      ? "Anyone with the link can view this wall"
      : "Members who open the link will get access",
  }
}

export async function setShareLinkGuests(
  input: z.input<typeof toggleGuestsSchema>,
): Promise<SharingResult> {
  const parsed = toggleGuestsSchema.safeParse(input)
  if (!parsed.success) return error("Invalid request")
  const { fileId, linkId, allowGuests } = parsed.data

  const auth = await authorizeManager(fileId)
  if (auth.error) return auth.error

  if (!(await updateShareLinkGuests({ fileId, linkId, allowGuests }))) {
    return error("Share link not found")
  }
  revalidatePath(`/walls/${fileId}`)
  return {
    status: "success",
    message: allowGuests
      ? "Signed-out visitors can now use this link"
      : "This link now requires signing in",
  }
}

export async function revokeShareLink(
  input: z.input<typeof revokeSchema>,
): Promise<SharingResult> {
  const parsed = revokeSchema.safeParse(input)
  if (!parsed.success) return error("Invalid request")
  const { fileId, linkId } = parsed.data

  const auth = await authorizeManager(fileId)
  if (auth.error) return auth.error

  if (!(await deleteShareLink({ fileId, linkId }))) {
    return error("Share link not found")
  }
  revalidatePath(`/walls/${fileId}`)
  return {
    status: "success",
    message: "The link no longer works. People who already joined keep access.",
  }
}

export async function removeImageAccess(
  input: z.input<typeof removeAccessSchema>,
): Promise<SharingResult> {
  const parsed = removeAccessSchema.safeParse(input)
  if (!parsed.success) return error("Invalid request")
  const { fileId, userId } = parsed.data

  const auth = await authorizeManager(fileId)
  if (auth.error) return auth.error

  if (!(await deleteImageAccess({ fileId, userId }))) {
    return error("This person does not have access")
  }
  revalidatePath(`/walls/${fileId}`)
  return { status: "success", message: "Access removed" }
}

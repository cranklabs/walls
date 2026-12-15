"use server"

import { eq } from "drizzle-orm"
import { revalidatePath } from "next/cache"

import { formatWallpaperFilename, validateBasename } from "@/lib/filename"

import { getSession } from "../auth"
import { db } from "../db"
import { existsFileName, updateFile } from "../db/queries"
import { file } from "../db/schema"

export async function renameFile({
  id,
  basename,
}: {
  id: number
  basename: string
}) {
  const session = await getSession()
  if (!session)
    return {
      status: "error" as const,
      message: "Not authenticated",
    }
  if (session.user.blocked) {
    return {
      status: "error" as const,
      message: "Account is blocked",
    }
  }

  const validation = validateBasename(basename)
  if (!validation.ok) {
    return {
      status: "error" as const,
      message: validation.message,
    }
  }

  const owners = await db
    .select({
      owner: file.uploadedBy,
    })
    .from(file)
    .where(eq(file.id, id))
    .limit(1)

  if (!owners[0]) return { status: "error" as const, message: "File not found" }
  if (!session.user.isAdmin && owners[0].owner !== session.user.id) {
    return {
      status: "error" as const,
      message: "Not authorized",
    }
  }

  let count = 1
  while (
    await existsFileName(formatWallpaperFilename(validation.basename, count))
  ) {
    count++
  }

  const newName = formatWallpaperFilename(validation.basename, count)
  await updateFile({
    id,
    name: newName,
  })

  revalidatePath(`/walls/${id}`)

  return {
    status: "success" as const,
    message: `Renamed to ${newName}`,
  }
}

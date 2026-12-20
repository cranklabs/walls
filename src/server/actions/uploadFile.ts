"use server"

import { fromByteArray } from "base64-js"
import { revalidatePath } from "next/cache"

import {
  extractSanitizedBasename,
  formatWallpaperFilename,
} from "@/lib/filename"

import { getSession } from "../auth"
import { existsFileName, insertFile } from "../db/queries"
import { _getSettings } from "../settings"
import {
  processWallpaperImage,
  WALLPAPER_MAX_BYTES,
  WallpaperImageError,
  type ProcessedWallpaperImage,
} from "../wallpaper-image"

export async function uploadFile(file: File) {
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

  if (file.size === 0) {
    return {
      status: "error" as const,
      message: "The file is empty.",
    }
  }
  if (file.size > WALLPAPER_MAX_BYTES) {
    return {
      status: "error" as const,
      message: `The image is too large (max ${Math.round(WALLPAPER_MAX_BYTES / 1024 / 1024)} MB).`,
    }
  }

  let processed: ProcessedWallpaperImage
  try {
    processed = await processWallpaperImage(
      new Uint8Array(await file.arrayBuffer()),
    )
  } catch (error) {
    if (error instanceof WallpaperImageError) {
      return {
        status: "error" as const,
        message: error.message,
      }
    }
    throw error
  }

  const basename = extractSanitizedBasename(file.name)
  let count = 1
  while (await existsFileName(formatWallpaperFilename(basename, count))) {
    count++
  }

  const resolvedName = formatWallpaperFilename(basename, count)
  const base64 = fromByteArray(processed.buffer)
  const userSettings = await _getSettings(session.user.id)
  const publicVisibility = userSettings.defaultPublicVisibility

  await insertFile({
    userId: session.user.id,
    name: resolvedName,
    base64,
    height: processed.height,
    width: processed.width,
    size: processed.size,
    publicVisibility,
  })

  revalidatePath("/my-walls")
  if (publicVisibility) {
    revalidatePath("/")
  }

  return {
    status: "success" as const,
  }
}

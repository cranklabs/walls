import sharp from "sharp"

// Explicit allowlist of raster input formats reported by sharp.
// Rejects SVG, PDF, and non-image inputs before pixel decoding.
export const ALLOWED_WALLPAPER_FORMATS = new Set([
  "jpeg",
  "png",
  "webp",
  "avif",
  "gif",
  "tiff",
  "heif",
])

export const WALLPAPER_MAX_BYTES = 100 * 1024 * 1024 // 100 MB
export const WALLPAPER_MAX_DIMENSION = 16384
export const WALLPAPER_MAX_PIXELS = 100_000_000

export class WallpaperImageError extends Error {}

export type WallpaperImageOptions = {
  maxBytes?: number
  maxDimension?: number
  maxPixels?: number
}

export type ProcessedWallpaperImage = {
  buffer: Buffer
  width: number
  height: number
  size: number
}

/**
 * Validates an uploaded wallpaper image and transcodes it to an upright JPEG
 * with all EXIF, GPS, ICC, XMP, and IPTC metadata stripped.
 */
export async function processWallpaperImage(
  input: Uint8Array,
  options: WallpaperImageOptions = {},
): Promise<ProcessedWallpaperImage> {
  const maxBytes = options.maxBytes ?? WALLPAPER_MAX_BYTES
  const maxDimension = options.maxDimension ?? WALLPAPER_MAX_DIMENSION
  const maxPixels = options.maxPixels ?? WALLPAPER_MAX_PIXELS

  if (input.byteLength === 0) {
    throw new WallpaperImageError("The file is empty.")
  }
  if (input.byteLength > maxBytes) {
    throw new WallpaperImageError(
      `The image is too large (max ${Math.round(maxBytes / 1024 / 1024)} MB).`,
    )
  }

  let format: string | undefined
  let width: number | undefined
  let height: number | undefined
  try {
    ;({ format, width, height } = await sharp(input, {
      failOn: "error",
      limitInputPixels: maxPixels,
    }).metadata())
  } catch (error) {
    if (error instanceof Error && /pixel limit/i.test(error.message)) {
      throw new WallpaperImageError(
        `Image exceeds the maximum allowed pixel count (${maxPixels.toLocaleString("en-US")} pixels).`,
      )
    }
    throw new WallpaperImageError("That file is not a supported image.")
  }

  if (!format || !ALLOWED_WALLPAPER_FORMATS.has(format)) {
    throw new WallpaperImageError(
      "Unsupported image format. Use a JPEG, PNG, WebP, AVIF, GIF, TIFF, or HEIF image.",
    )
  }
  if (!width || !height || width <= 0 || height <= 0) {
    throw new WallpaperImageError("That file is not a valid image.")
  }
  if (width > maxDimension || height > maxDimension) {
    throw new WallpaperImageError(
      `Image dimensions exceed the maximum allowed (${maxDimension}x${maxDimension}).`,
    )
  }
  if (width * height > maxPixels) {
    throw new WallpaperImageError(
      `Image exceeds the maximum allowed pixel count (${maxPixels.toLocaleString("en-US")} pixels).`,
    )
  }

  try {
    // `.rotate()` bakes EXIF orientation into the pixel data before transcoding.
    // Omitting `.keepMetadata()`/`.withMetadata()` strips EXIF, GPS, ICC, XMP,
    // and IPTC metadata by default.
    const { data, info } = await sharp(input, {
      failOn: "error",
      limitInputPixels: maxPixels,
    })
      .rotate()
      .toFormat("jpeg")
      .toBuffer({ resolveWithObject: true })

    if (!info.width || !info.height) {
      throw new WallpaperImageError("Invalid image dimensions.")
    }

    return {
      buffer: data,
      width: info.width,
      height: info.height,
      size: data.byteLength,
    }
  } catch (error) {
    if (error instanceof WallpaperImageError) throw error
    throw new WallpaperImageError("That image could not be processed.")
  }
}

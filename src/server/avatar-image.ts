import sharp from "sharp"

// Formats sharp reports for the image types accepted as avatars. AVIF files
// are reported as "heif".
const ALLOWED_FORMATS = new Set(["jpeg", "png", "webp", "gif", "heif"])

export class AvatarImageError extends Error {}

/**
 * Validates an uploaded image and turns it into a square WebP avatar:
 * auto-rotated, center-cropped, resized and without any metadata.
 */
export async function processAvatarImage(
  input: Uint8Array,
  { size, maxBytes }: { size: number; maxBytes: number },
) {
  if (input.byteLength === 0) throw new AvatarImageError("The file is empty.")
  if (input.byteLength > maxBytes) {
    throw new AvatarImageError(
      `The image is too large (max ${Math.round(maxBytes / 1024 / 1024)} MB).`,
    )
  }

  let format: string | undefined
  let width: number | undefined
  let height: number | undefined
  try {
    ;({ format, width, height } = await sharp(input).metadata())
  } catch {
    throw new AvatarImageError("That file is not a supported image.")
  }
  if (!format || !ALLOWED_FORMATS.has(format) || !width || !height) {
    throw new AvatarImageError(
      "Use a JPEG, PNG, WebP, GIF or AVIF image for your picture.",
    )
  }

  try {
    // sharp drops EXIF/ICC/XMP metadata unless explicitly asked to keep it.
    return await sharp(input, { failOn: "error" })
      .rotate()
      .resize(size, size, { fit: "cover", position: "centre" })
      .webp({ quality: 85 })
      .toBuffer()
  } catch {
    throw new AvatarImageError("That image could not be processed.")
  }
}

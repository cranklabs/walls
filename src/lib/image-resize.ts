export const ALLOWED_IMAGE_WIDTHS = [400, 800, 1280, 1920] as const
export type AllowedImageWidth = (typeof ALLOWED_IMAGE_WIDTHS)[number]

export const ALLOWED_IMAGE_QUALITIES = [75, 80, 85] as const
export type AllowedImageQuality = (typeof ALLOWED_IMAGE_QUALITIES)[number]

export const ALLOWED_IMAGE_FORMATS = ["webp", "jpeg", "avif"] as const
export type AllowedImageFormat = (typeof ALLOWED_IMAGE_FORMATS)[number]

export const DEFAULT_IMAGE_QUALITY: AllowedImageQuality = 80
export const DEFAULT_IMAGE_FORMAT: AllowedImageFormat = "webp"

export const IMAGE_CONTENT_TYPES: Record<AllowedImageFormat, string> = {
  webp: "image/webp",
  jpeg: "image/jpeg",
  avif: "image/avif",
}

export const IMAGE_RESIZE_OPTIONS = {
  withoutEnlargement: true,
} as const

export type ImageResizeParams = {
  width: AllowedImageWidth
  quality: AllowedImageQuality
  format: AllowedImageFormat
}

export type ParsedImageResizeResult =
  | { kind: "original" }
  | { kind: "optimized"; params: ImageResizeParams }
  | { kind: "invalid"; reason: string }

const STRICT_POSITIVE_INT = /^[1-9]\d*$/

const ALLOWED_WIDTH_SET: ReadonlySet<number> = new Set<number>(
  ALLOWED_IMAGE_WIDTHS,
)
const ALLOWED_QUALITY_SET: ReadonlySet<number> = new Set<number>(
  ALLOWED_IMAGE_QUALITIES,
)
const ALLOWED_FORMAT_SET: ReadonlySet<string> = new Set<string>(
  ALLOWED_IMAGE_FORMATS,
)

export function isAllowedImageWidth(value: number): value is AllowedImageWidth {
  return Number.isInteger(value) && ALLOWED_WIDTH_SET.has(value)
}

export function isAllowedImageQuality(
  value: number,
): value is AllowedImageQuality {
  return Number.isInteger(value) && ALLOWED_QUALITY_SET.has(value)
}

export function isAllowedImageFormat(
  value: string,
): value is AllowedImageFormat {
  return ALLOWED_FORMAT_SET.has(value)
}

function parseStrictPositiveInt(raw: string): number | null {
  if (!STRICT_POSITIVE_INT.test(raw)) return null
  const parsed = Number(raw)
  return Number.isSafeInteger(parsed) ? parsed : null
}

export function assertValidImageResizeParams(
  width: number,
  quality: number,
  format: string,
): ImageResizeParams {
  if (!isAllowedImageWidth(width)) {
    throw new RangeError(`Unsupported image width: ${width}`)
  }
  if (!isAllowedImageQuality(quality)) {
    throw new RangeError(`Unsupported image quality: ${quality}`)
  }
  if (!isAllowedImageFormat(format)) {
    throw new RangeError(`Unsupported image format: ${format}`)
  }
  return { width, quality, format }
}

export function parseImageResizeParams(
  searchParams: URLSearchParams,
): ParsedImageResizeResult {
  if (
    searchParams.getAll("w").length > 1 ||
    searchParams.getAll("q").length > 1 ||
    searchParams.getAll("f").length > 1
  ) {
    return { kind: "invalid", reason: "Duplicate resize parameters" }
  }

  const w = searchParams.get("w")
  const q = searchParams.get("q")
  const f = searchParams.get("f")

  // Preserve original full-file download when no resize/transform params are requested.
  if (w === null && q === null && f === null) {
    return { kind: "original" }
  }

  if (w === null) {
    return { kind: "invalid", reason: "Width parameter is required" }
  }

  const parsedWidth = parseStrictPositiveInt(w)
  if (parsedWidth === null || !isAllowedImageWidth(parsedWidth)) {
    return { kind: "invalid", reason: "Unsupported width parameter" }
  }

  let quality: AllowedImageQuality = DEFAULT_IMAGE_QUALITY
  if (q !== null) {
    const parsedQuality = parseStrictPositiveInt(q)
    if (parsedQuality === null || !isAllowedImageQuality(parsedQuality)) {
      return { kind: "invalid", reason: "Unsupported quality parameter" }
    }
    quality = parsedQuality
  }

  let format: AllowedImageFormat = DEFAULT_IMAGE_FORMAT
  if (f !== null) {
    if (!isAllowedImageFormat(f)) {
      return { kind: "invalid", reason: "Unsupported format parameter" }
    }
    format = f
  }

  return {
    kind: "optimized",
    params: {
      width: parsedWidth,
      quality,
      format,
    },
  }
}

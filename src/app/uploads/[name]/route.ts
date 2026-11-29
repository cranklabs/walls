import { getImage, getOptimizedImage } from "@/server/db/queries"
import { checkImageAccessByName } from "@/server/image-access"

const VALID_FORMATS = ["webp", "jpeg", "avif"] as const
type ImageFormat = (typeof VALID_FORMATS)[number]

const PUBLIC_CACHE = "public, max-age=31536000, immutable"
// Restricted images must never be stored by shared caches, and browsers should
// re-check access soon so removed grants and revoked links take effect.
const PRIVATE_CACHE = "private, max-age=300"
const NO_STORE = "private, no-store"

const CONTENT_TYPES: Record<ImageFormat, string> = {
  webp: "image/webp",
  jpeg: "image/jpeg",
  avif: "image/avif",
}

export async function GET(
  req: Request,
  { params }: { params: Promise<{ name: string }> },
) {
  const name = (await params).name
  const url = new URL(req.url)

  const result = await checkImageAccessByName(name, {
    shareToken: url.searchParams.get("share")?.slice(0, 64),
  })
  if (!result) {
    return new Response("Not found", {
      status: 404,
      headers: { "Cache-Control": NO_STORE },
    })
  }
  if (!result.decision.allowed) {
    return result.decision.reason === "signin"
      ? new Response("Unauthorized", {
          status: 401,
          headers: { "Cache-Control": NO_STORE },
        })
      : new Response("Not found", {
          status: 404,
          headers: { "Cache-Control": NO_STORE },
        })
  }
  const cacheControl = result.image.publicVisibility
    ? PUBLIC_CACHE
    : PRIVATE_CACHE
  const w = url.searchParams.get("w")
  const q = url.searchParams.get("q")
  const f = url.searchParams.get("f")

  // Optimized path: w param present → resize + format conversion
  if (w) {
    const width = parseInt(w)
    const quality = q ? parseInt(q) : 80

    if (
      isNaN(width) ||
      width <= 0 ||
      isNaN(quality) ||
      quality < 1 ||
      quality > 100
    ) {
      return new Response("Invalid parameters", { status: 400 })
    }

    const format: ImageFormat =
      f && VALID_FORMATS.includes(f as ImageFormat)
        ? (f as ImageFormat)
        : "webp"

    const image = await getOptimizedImage(name, width, quality, format)
    if (!image) {
      return new Response("Not found", { status: 404 })
    }

    const buffer = Buffer.from(image)
    return new Response(buffer, {
      headers: {
        "Content-Type": CONTENT_TYPES[format],
        "Content-Length": buffer.byteLength.toString(),
        "Cache-Control": cacheControl,
      },
    })
  }

  // Raw path: no params → original JPEG (for downloads)
  const image = await getImage(name)
  if (!image) {
    return new Response("Not found", { status: 404 })
  }

  const buffer = Buffer.from(image)
  return new Response(buffer, {
    headers: {
      "Content-Type": "image/jpeg",
      "Content-Length": buffer.byteLength.toString(),
      "Cache-Control": cacheControl,
    },
  })
}

import { IMAGE_CONTENT_TYPES, parseImageResizeParams } from "@/lib/image-resize"
import { getImage, getOptimizedImage } from "@/server/db/queries"
import { checkImageAccessByName } from "@/server/image-access"

const PUBLIC_CACHE = "public, max-age=31536000, immutable"
// Restricted images must never be stored by shared caches, and browsers should
// re-check access soon so removed grants and revoked links take effect.
const PRIVATE_CACHE = "private, max-age=300"
const NO_STORE = "private, no-store"

export async function GET(
  req: Request,
  { params }: { params: Promise<{ name: string }> },
) {
  const name = (await params).name
  const url = new URL(req.url)

  const resize = parseImageResizeParams(url.searchParams)
  if (resize.kind === "invalid") {
    return new Response("Invalid parameters", {
      status: 400,
      headers: { "Cache-Control": NO_STORE },
    })
  }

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

  // Optimized path: resize + format conversion
  if (resize.kind === "optimized") {
    const { width, quality, format } = resize.params

    const image = await getOptimizedImage(name, width, quality, format)
    if (!image) {
      return new Response("Not found", { status: 404 })
    }

    const buffer = Buffer.from(image)
    return new Response(buffer, {
      headers: {
        "Content-Type": IMAGE_CONTENT_TYPES[format],
        "Content-Length": buffer.byteLength.toString(),
        "Cache-Control": cacheControl,
        "X-Content-Type-Options": "nosniff",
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
      "X-Content-Type-Options": "nosniff",
    },
  })
}

import { toByteArray } from "base64-js"

import { getUserAvatar } from "@/server/db/profile"

const IMMUTABLE = "public, max-age=31536000, immutable"
const REVALIDATE = "public, max-age=0, must-revalidate"

export async function GET(
  req: Request,
  { params }: { params: Promise<{ userId: string }> },
) {
  const { userId } = await params
  const avatar = await getUserAvatar(userId)
  if (!avatar) {
    return new Response("Not found", {
      status: 404,
      headers: { "Cache-Control": REVALIDATE },
    })
  }

  const version = String(avatar.updatedAt.getTime())
  const etag = `"${version}"`
  // Only the current `?v=` URL may be cached forever; anything else (a stale
  // or missing version) must be revalidated so updates show up.
  const headers = {
    "Cache-Control":
      new URL(req.url).searchParams.get("v") === version
        ? IMMUTABLE
        : REVALIDATE,
    ETag: etag,
    "X-Content-Type-Options": "nosniff",
  }

  if (req.headers.get("if-none-match") === etag) {
    return new Response(null, { status: 304, headers })
  }

  const body = Buffer.from(toByteArray(avatar.base64))
  return new Response(body, {
    headers: {
      ...headers,
      "Content-Type": avatar.contentType.startsWith("image/")
        ? avatar.contentType
        : "application/octet-stream",
      "Content-Length": body.byteLength.toString(),
    },
  })
}

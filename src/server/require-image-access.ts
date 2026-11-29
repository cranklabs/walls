import { notFound, redirect } from "next/navigation"

import { signInPath } from "@/lib/return-path"

import { getSession } from "./auth"
import { checkImageAccess, findShareLink } from "./image-access"

/**
 * Page guard for image routes. Redirects signed-out visitors to sign-in,
 * hides images the viewer may not see, and turns a share link opened by a
 * signed-in member into a permanent grant via `/s/<token>`.
 *
 * Returns the access decision and the share token to forward to image
 * requests when the viewer is relying on the link.
 */
export async function requireImageAccess(
  image: { id: number; ownerId: string; publicVisibility: boolean },
  {
    shareToken,
    returnPath,
  }: { shareToken?: string | null; returnPath: string },
) {
  const token = shareToken ? shareToken.slice(0, 64) : null
  const access = await checkImageAccess(image, { shareToken: token })

  if (!access.allowed) {
    if (access.reason === "forbidden") notFound()
    const link = token ? await findShareLink(token) : null
    redirect(
      signInPath(
        link?.fileId === image.id
          ? `/s/${encodeURIComponent(token!)}`
          : returnPath,
      ),
    )
  }

  if (access.reason === "link" && token) {
    const session = await getSession()
    if (session && !session.user.blocked) {
      redirect(`/s/${encodeURIComponent(token)}`)
    }
  }

  return {
    access,
    shareToken: access.reason === "link" ? token : null,
  }
}

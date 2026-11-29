export type ImageAccessViewer = {
  id: string
  isAdmin: boolean
} | null

export type ImageAccessSubject = {
  ownerId: string
  publicVisibility: boolean
}

export type ImageAccessFacts = {
  /** Site-wide "allow guest viewing" setting. */
  guestViewingAllowed: boolean
  /** The signed-in viewer has a persistent grant for this image. */
  hasGrant: boolean
  /** A share link token for this image was presented and still exists. */
  shareLink: { allowGuests: boolean } | null
}

export type ImageAccessDecision =
  | {
      allowed: true
      reason: "owner" | "admin" | "public" | "grant" | "link"
    }
  | { allowed: false; reason: "signin" | "forbidden" }

/**
 * Decides whether a viewer may see an image. Private images are visible only
 * to their owner, admins, users granted access through a share link, and, when
 * the owner enabled it on the link, signed-out visitors holding that link.
 */
export function decideImageAccess(
  viewer: ImageAccessViewer,
  image: ImageAccessSubject,
  facts: ImageAccessFacts,
): ImageAccessDecision {
  if (viewer) {
    if (viewer.id === image.ownerId) return { allowed: true, reason: "owner" }
    if (viewer.isAdmin) return { allowed: true, reason: "admin" }
    if (image.publicVisibility) return { allowed: true, reason: "public" }
    if (facts.hasGrant) return { allowed: true, reason: "grant" }
    if (facts.shareLink) return { allowed: true, reason: "link" }
    return { allowed: false, reason: "forbidden" }
  }

  if (facts.shareLink?.allowGuests) return { allowed: true, reason: "link" }
  if (!facts.guestViewingAllowed) return { allowed: false, reason: "signin" }
  if (image.publicVisibility) return { allowed: true, reason: "public" }
  return { allowed: false, reason: "signin" }
}

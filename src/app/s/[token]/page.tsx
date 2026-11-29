import { notFound, redirect } from "next/navigation"

import { signInPath } from "@/lib/return-path"
import { getSession } from "@/server/auth"
import { getFileOwnerId, grantImageAccess } from "@/server/db/sharing"
import { findShareLink } from "@/server/image-access"

const TOKEN_PATTERN = /^[A-Za-z0-9_-]{1,64}$/

export default async function Page({
  params,
}: {
  params: Promise<{ token: string }>
}) {
  const { token } = await params
  if (!TOKEN_PATTERN.test(token)) notFound()

  const link = await findShareLink(token)
  if (!link) notFound()

  const imagePath = `/walls/${link.fileId}`
  const session = await getSession()

  if (!session) {
    if (link.allowGuests) redirect(`${imagePath}?share=${token}`)
    redirect(signInPath(`/s/${token}`))
  }

  const ownerId = await getFileOwnerId(link.fileId)
  if (!ownerId) notFound()

  const canGainAccess =
    ownerId !== session.user.id &&
    !session.user.isAdmin &&
    !session.user.blocked
  if (canGainAccess) {
    await grantImageAccess({
      fileId: link.fileId,
      userId: session.user.id,
      shareLinkId: link.id,
    })
  }

  redirect(imagePath)
}

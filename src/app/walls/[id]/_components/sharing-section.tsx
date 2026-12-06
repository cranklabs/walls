import moment from "moment"

import { env } from "@/env"
import { getImageAccessList, getShareLinks } from "@/server/db/sharing"

import { SharingPanel } from "./sharing-panel"

export async function SharingSection({
  fileId,
  publicVisibility,
  className,
}: {
  fileId: number
  publicVisibility: boolean
  className?: string
}) {
  const [links, people] = await Promise.all([
    getShareLinks(fileId),
    getImageAccessList(fileId),
  ])
  const baseUrl = env.APP_URL.replace(/\/+$/, "")

  return (
    <SharingPanel
      fileId={fileId}
      publicVisibility={publicVisibility}
      className={className}
      links={links.map((link) => ({
        id: link.id,
        url: `${baseUrl}/s/${link.token}`,
        allowGuests: link.allowGuests,
        joinedCount: Number(link.joinedCount),
        createdAt: link.createdAt.toISOString(),
        createdLabel: moment(link.createdAt).fromNow(),
      }))}
      people={people.map((person) => ({
        userId: person.userId,
        name: person.name ?? "Unnamed member",
        image: person.image,
        grantedAt: person.grantedAt.toISOString(),
        grantedLabel: moment(person.grantedAt).fromNow(),
      }))}
    />
  )
}

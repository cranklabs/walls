"use client"

import { Pencil } from "lucide-react"
import Link from "next/link"

import { EditProfileDialog } from "@/components/profile/edit-profile-dialog"
import { UserAvatar } from "@/components/profile/user-avatar"
import { buttonVariants } from "@/components/ui/button"
import { Card } from "@/components/ui/card"

export function ProfileSettings({
  userId,
  name,
  image,
}: {
  userId: string
  name: string | null
  image: string | null
}) {
  return (
    <Card className="mt-4">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 items-center gap-4">
          <UserAvatar
            name={name}
            image={image}
            className="size-14"
            fallbackClassName="text-xl"
          />
          <div className="flex min-w-0 flex-col">
            <div className="font-semibold">Profile picture</div>
            <div className="text-sm text-neutral-400">
              Shown on{" "}
              <Link
                href={`/profile/${userId}`}
                className="underline underline-offset-4"
              >
                your profile
              </Link>{" "}
              and next to your walls.
            </div>
          </div>
        </div>
        <EditProfileDialog
          user={{ name, image }}
          triggerClassName={buttonVariants({ variant: "secondary" })}
        >
          <Pencil />
          Edit profile
        </EditProfileDialog>
      </div>
    </Card>
  )
}

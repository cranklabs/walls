import {
  CalendarDays,
  Camera,
  Eye,
  Heart,
  Images,
  Lock,
  LogOut,
  Pencil,
  Settings,
  Upload,
} from "lucide-react"
import moment from "moment"
import Link from "next/link"
import { notFound } from "next/navigation"
import type { ReactNode } from "react"

import { EditProfileDialog } from "@/components/profile/edit-profile-dialog"
import { UserAvatar } from "@/components/profile/user-avatar"
import { Button, buttonVariants } from "@/components/ui/button"
import { Wall } from "@/components/wall"
import { cn } from "@/lib/utils"
import {
  getProfileStats,
  getProfileUser,
  getProfileWalls,
} from "@/server/db/profile"
import { ensureGuestAccessOrAuth } from "@/server/guest-access"

const compact = new Intl.NumberFormat("en", {
  notation: "compact",
  maximumFractionDigits: 1,
})

export default async function Page({
  params,
}: {
  params: Promise<{ userId: string }>
}) {
  const session = await ensureGuestAccessOrAuth()
  const { userId } = await params
  const user = await getProfileUser(userId)
  if (!user) notFound()

  const isOwner = session?.user.id === user.id
  // Private walls are only listed (and counted) for their owner and admins.
  const includePrivate = isOwner || Boolean(session?.user.isAdmin)
  const [wallsPage, stats] = await Promise.all([
    getProfileWalls(user.id, { includePrivate, maxNsfw: 0 }),
    getProfileStats(user.id, { includePrivate }),
  ])
  const privateCount = stats.privateWalls

  const displayName = user.name?.trim() ? user.name : "Unnamed member"
  const joined = user.joinedAt ?? user.createdAt
  const editable = { name: user.name, image: user.image }
  const avatar = (
    <UserAvatar
      name={user.name}
      image={user.image}
      className="size-28 border-4 border-card bg-card shadow-lg sm:size-32"
      fallbackClassName="text-5xl"
    />
  )

  return (
    <div className="mx-auto w-full px-4 pb-16 md:w-4/5 md:px-0">
      <section className="mt-4 overflow-hidden rounded-3xl border bg-card shadow-sm">
        <div
          aria-hidden
          className="relative h-28 overflow-hidden bg-gradient-to-br from-sky-200 via-violet-200 to-rose-200 dark:from-sky-950 dark:via-violet-950 dark:to-rose-950 sm:h-40"
        >
          <div className="absolute -left-10 -top-16 size-56 rounded-full bg-white/40 blur-3xl dark:bg-sky-500/20" />
          <div className="absolute -bottom-20 right-0 size-64 rounded-full bg-amber-100/60 blur-3xl dark:bg-rose-500/20" />
        </div>

        <div className="px-4 pb-6 sm:px-8">
          <div className="flex flex-col items-center gap-3 sm:flex-row sm:items-start sm:gap-6">
            <div className="relative -mt-14 shrink-0 sm:-mt-16">
              {isOwner ? (
                <EditProfileDialog
                  user={editable}
                  triggerLabel="Change profile picture"
                  triggerClassName="group relative shrink-0 rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
                >
                  {avatar}
                  <span className="absolute inset-1 flex items-center justify-center rounded-full bg-black/45 text-white opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100">
                    <Camera className="size-7" aria-hidden />
                  </span>
                  <span className="absolute bottom-1 right-1 flex size-8 items-center justify-center rounded-full border bg-background text-foreground shadow-md sm:hidden">
                    <Camera className="size-4" aria-hidden />
                  </span>
                </EditProfileDialog>
              ) : (
                avatar
              )}
            </div>
            <div className="flex min-w-0 flex-1 flex-col items-center gap-4 sm:flex-row sm:items-start sm:justify-between sm:pt-4">
              <div className="flex min-w-0 flex-col items-center gap-1 sm:items-start">
                <h1 className="max-w-full break-words text-center font-clash text-3xl font-bold sm:text-left sm:text-4xl">
                  {displayName}
                </h1>
                {joined ? (
                  <p
                    className="flex items-center gap-1.5 text-sm text-muted-foreground"
                    title={`${moment(joined).format("LL")} (${moment(joined).fromNow()})`}
                  >
                    <CalendarDays className="size-4" aria-hidden />
                    Joined {moment(joined).format("MMMM YYYY")}
                  </p>
                ) : null}
              </div>
            </div>

            {isOwner ? (
              <div className="flex flex-wrap items-center justify-center gap-2 sm:justify-end sm:pt-1">
                <EditProfileDialog
                  user={editable}
                  triggerClassName={buttonVariants({
                    variant: "outline",
                    size: "sm",
                  })}
                >
                  <Pencil />
                  Edit profile
                </EditProfileDialog>
                <Button variant="outline" size="sm" asChild>
                  <Link href="/settings">
                    <Settings />
                    Settings
                  </Link>
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  className="text-muted-foreground"
                  asChild
                >
                  <Link href="/signout">
                    <LogOut />
                    Sign out
                  </Link>
                </Button>
              </div>
            ) : null}
          </div>

          <div className="mt-6 grid grid-cols-3 gap-2 sm:gap-4">
            <StatTile
              label={stats.walls === 1 ? "Wall" : "Walls"}
              value={stats.walls}
              icon={<Images />}
              className="bg-sky-100 text-sky-600 dark:bg-sky-950 dark:text-sky-300"
            />
            <StatTile
              label={stats.hearts === 1 ? "Heart" : "Hearts"}
              value={stats.hearts}
              icon={<Heart />}
              className="bg-rose-100 text-rose-600 dark:bg-rose-950 dark:text-rose-300"
            />
            <StatTile
              label={stats.views === 1 ? "View" : "Views"}
              value={stats.views}
              icon={<Eye />}
              className="bg-violet-100 text-violet-600 dark:bg-violet-950 dark:text-violet-300"
            />
          </div>
        </div>
      </section>

      <section className="mt-10">
        <div className="mb-2 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <h2 className="font-clash text-2xl font-semibold">Walls</h2>
          {privateCount > 0 ? (
            <p className="flex items-center gap-1.5 text-sm text-muted-foreground">
              <Lock className="size-3.5" aria-hidden />
              {isOwner
                ? `${privateCount} private ${privateCount === 1 ? "wall is" : "walls are"} only visible to you`
                : `Includes ${privateCount} private ${privateCount === 1 ? "wall" : "walls"}, shown because you're an admin`}
            </p>
          ) : null}
        </div>
        {stats.walls > 0 ? (
          <Wall
            initialImages={wallsPage.items.map((w) => ({
              id: w.id,
              name: w.name,
              nsfw: w.nsfw,
              isPrivate: !w.publicVisibility,
            }))}
            initialNextCursor={wallsPage.nextCursor}
            source={{ kind: "profile", userId: user.id }}
          />
        ) : (
          <div className="flex flex-col items-center gap-3 rounded-3xl border-2 border-dashed px-6 py-14 text-center">
            <div className="flex size-14 items-center justify-center rounded-full bg-muted text-muted-foreground">
              <Images className="size-7" aria-hidden />
            </div>
            <div className="font-clash text-xl font-semibold">No walls yet</div>
            <p className="max-w-sm text-sm text-muted-foreground">
              {isOwner
                ? "Upload your first wallpaper and it will show up here."
                : `${user.name?.trim() ? user.name : "This member"} hasn't shared any walls yet.`}
            </p>
            {isOwner ? (
              <Button asChild className="mt-2">
                <Link href="/my-walls">
                  <Upload />
                  Upload walls
                </Link>
              </Button>
            ) : null}
          </div>
        )}
      </section>
    </div>
  )
}

function StatTile({
  label,
  value,
  icon,
  className,
}: {
  label: string
  value: number
  icon: ReactNode
  className: string
}) {
  return (
    <div className="flex flex-col items-center gap-2 rounded-2xl border bg-background/60 p-3 text-center sm:flex-row sm:gap-3 sm:p-4 sm:text-left">
      <div
        className={cn(
          "flex size-9 shrink-0 items-center justify-center rounded-xl sm:size-11 [&_svg]:size-4 sm:[&_svg]:size-5",
          className,
        )}
        aria-hidden
      >
        {icon}
      </div>
      <div className="flex min-w-0 flex-col-reverse">
        <div className="text-xs text-muted-foreground sm:text-sm">{label}</div>
        <div
          className="font-clash text-xl font-semibold tabular-nums sm:text-2xl"
          title={value.toLocaleString("en")}
        >
          {compact.format(value)}
        </div>
      </div>
    </div>
  )
}

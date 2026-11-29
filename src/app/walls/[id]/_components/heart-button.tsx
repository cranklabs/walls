"use client"

import { Heart } from "lucide-react"
import Link from "next/link"
import { useOptimistic, useState, useTransition } from "react"
import { toast } from "sonner"

import { applyHeart, describeHearts, formatHeartCount } from "@/lib/hearts"
import { cn } from "@/lib/utils"
import { setHeart } from "@/server/actions/set-heart"

const pillClassName =
  "relative inline-flex h-[22px] items-center gap-1 rounded-md border px-2 text-xs font-semibold tabular-nums transition before:absolute before:-inset-x-1 before:-inset-y-2 before:content-[''] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"

function HeartIcon({ hearted }: { hearted: boolean }) {
  return (
    <Heart
      // Remount when hearted so the pop animation replays.
      key={hearted ? "hearted" : "not-hearted"}
      aria-hidden
      className={cn(
        "size-3.5 shrink-0",
        hearted &&
          "fill-current text-red-500 duration-300 animate-in zoom-in-50 motion-reduce:animate-none",
      )}
      strokeWidth={2.25}
    />
  )
}

export function HeartButton({
  id,
  count,
  hearted,
  viewer,
  shareToken,
  className,
}: {
  id: number
  count: number
  hearted: boolean
  /** "member" can heart; "guest" is prompted to sign in; "blocked" sees the count only. */
  viewer: "member" | "guest" | "blocked"
  shareToken?: string | null
  className?: string
}) {
  const [state, setState] = useState({ count, hearted })
  const [optimistic, setOptimistic] = useOptimistic(state, applyHeart)
  const [, startTransition] = useTransition()

  const label = formatHeartCount(optimistic.count)
  const description = describeHearts(optimistic.count)

  if (viewer === "guest") {
    return (
      <Link
        href="/signin"
        title={`${description}. Sign in to heart this image`}
        aria-label={`${description}. Sign in to heart this image`}
        className={cn(
          pillClassName,
          "border-input text-foreground hover:bg-accent hover:text-accent-foreground",
          className,
        )}
      >
        <HeartIcon hearted={false} />
        {label}
      </Link>
    )
  }

  if (viewer === "blocked") {
    return (
      <span
        title={description}
        aria-label={description}
        className={cn(pillClassName, "border-input text-foreground", className)}
      >
        <HeartIcon hearted={optimistic.hearted} />
        {label}
      </span>
    )
  }

  function onClick() {
    const next = !optimistic.hearted
    startTransition(async () => {
      setOptimistic(next)
      const result = await setHeart({ id, hearted: next, shareToken })
      if (result.status === "success") {
        startTransition(() =>
          setState({ count: result.count, hearted: result.hearted }),
        )
      } else {
        toast.error("Could not update heart", {
          description: result.message,
        })
      }
    })
  }

  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={optimistic.hearted}
      aria-label={`Heart this image, ${description}`}
      title={optimistic.hearted ? "Remove heart" : "Heart this image"}
      className={cn(
        pillClassName,
        "select-none active:scale-95 motion-reduce:active:scale-100",
        optimistic.hearted
          ? "border-red-500/30 bg-red-500/10 text-red-600 hover:bg-red-500/20 dark:text-red-400"
          : "border-input text-foreground hover:bg-accent hover:text-accent-foreground",
        className,
      )}
    >
      <HeartIcon hearted={optimistic.hearted} />
      {label}
    </button>
  )
}

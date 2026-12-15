"use client"

import { Loader2, Lock } from "lucide-react"
import Link from "next/link"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"

import { OptimizedImage } from "@/components/optimized-image"
import { Button } from "@/components/ui/button"
import {
  nsfwFilterToMaxLevel,
  type NsfwFilter,
  type NsfwLevel,
  type WallCursor,
} from "@/lib/pagination"
import { cn } from "@/lib/utils"
import {
  loadHomepageWallsAction,
  loadMyWallsAction,
  loadProfileWallsAction,
  type LoadWallsResult,
  type WallImageItem,
} from "@/server/actions/load-walls"

export type WallSource =
  | { kind: "homepage" }
  | { kind: "my-walls" }
  | { kind: "profile"; userId: string }

function getNextNsfwFilter(current: NsfwFilter): NsfwFilter {
  if (current === "none") return "mild"
  if (current === "mild") return "all"
  return "none"
}

async function fetchWallPage(
  source: WallSource,
  cursor: WallCursor | null,
  maxNsfw: NsfwLevel,
): Promise<LoadWallsResult> {
  if (source.kind === "homepage") {
    return loadHomepageWallsAction({ cursor, maxNsfw })
  }
  if (source.kind === "my-walls") {
    return loadMyWallsAction({ cursor, maxNsfw })
  }
  return loadProfileWallsAction({
    userId: source.userId,
    cursor,
    maxNsfw,
  })
}

export function Wall({
  initialImages,
  initialNextCursor,
  source,
}: {
  initialImages: WallImageItem[]
  initialNextCursor: WallCursor | null
  source: WallSource
}) {
  const [nsfwFilter, setNsfwFilter] = useState<NsfwFilter>("none")
  const [images, setImages] = useState<WallImageItem[]>(initialImages)
  const [nextCursor, setNextCursor] = useState<WallCursor | null>(
    initialNextCursor,
  )
  const [isLoadingMore, setIsLoadingMore] = useState(false)
  const [isSwitchingFilter, setIsSwitchingFilter] = useState(false)
  const [errorState, setErrorState] = useState<{
    message: string
    mode: "filter" | "load-more"
  } | null>(null)

  const requestIdRef = useRef(0)
  const nsfwFilterRef = useRef<NsfwFilter>(nsfwFilter)
  const isInitialMountRef = useRef(true)

  const [syncedInitial, setSyncedInitial] = useState({
    initialImages,
    initialNextCursor,
  })

  if (
    syncedInitial.initialImages !== initialImages ||
    syncedInitial.initialNextCursor !== initialNextCursor
  ) {
    setSyncedInitial({ initialImages, initialNextCursor })
    if (nsfwFilter === "none") {
      setImages(initialImages)
      setNextCursor(initialNextCursor)
      setErrorState(null)
      setIsLoadingMore(false)
      setIsSwitchingFilter(false)
    }
  }

  const loadFirstPageForFilter = useCallback(
    async (filter: NsfwFilter) => {
      const requestId = ++requestIdRef.current
      setIsSwitchingFilter(true)
      setIsLoadingMore(false)
      setErrorState(null)

      try {
        const res = await fetchWallPage(
          source,
          null,
          nsfwFilterToMaxLevel(filter),
        )
        if (requestId !== requestIdRef.current) return

        if (res.ok) {
          setImages(res.items)
          setNextCursor(res.nextCursor)
          setErrorState(null)
        } else {
          setErrorState({ message: res.error, mode: "filter" })
        }
      } catch {
        if (requestId !== requestIdRef.current) return
        setErrorState({
          message: "Failed to load wallpapers. Please try again.",
          mode: "filter",
        })
      } finally {
        if (requestId === requestIdRef.current) {
          setIsSwitchingFilter(false)
        }
      }
    },
    [source],
  )

  useEffect(() => {
    nsfwFilterRef.current = nsfwFilter
  }, [nsfwFilter])

  // Cancel stale requests when RSC refreshes initial props; if a non-default
  // NSFW filter is active, re-fetch page 1 so newly uploaded/deleted walls stay in sync.
  useEffect(() => {
    if (isInitialMountRef.current) {
      isInitialMountRef.current = false
      return
    }
    requestIdRef.current += 1
    if (nsfwFilterRef.current !== "none") {
      void loadFirstPageForFilter(nsfwFilterRef.current)
    }
  }, [initialImages, initialNextCursor, loadFirstPageForFilter])

  function handleToggleNsfwFilter() {
    const nextFilter = getNextNsfwFilter(nsfwFilter)
    setNsfwFilter(nextFilter)
    nsfwFilterRef.current = nextFilter
    void loadFirstPageForFilter(nextFilter)
  }

  async function handleLoadMore() {
    if (!nextCursor || isLoadingMore || isSwitchingFilter) return

    const requestId = ++requestIdRef.current
    setIsLoadingMore(true)
    setErrorState(null)

    try {
      const res = await fetchWallPage(
        source,
        nextCursor,
        nsfwFilterToMaxLevel(nsfwFilter),
      )
      if (requestId !== requestIdRef.current) return

      if (res.ok) {
        setImages((prev) => {
          const seen = new Set(prev.map((img) => img.id))
          const uniqueNext = res.items.filter((img) => !seen.has(img.id))
          return [...prev, ...uniqueNext]
        })
        setNextCursor(res.nextCursor)
        setErrorState(null)
      } else {
        setErrorState({ message: res.error, mode: "load-more" })
      }
    } catch {
      if (requestId !== requestIdRef.current) return
      setErrorState({
        message: "Failed to load more wallpapers. Please try again.",
        mode: "load-more",
      })
    } finally {
      if (requestId === requestIdRef.current) {
        setIsLoadingMore(false)
      }
    }
  }

  function handleRetry() {
    if (errorState?.mode === "filter") {
      void loadFirstPageForFilter(nsfwFilter)
    } else {
      void handleLoadMore()
    }
  }

  const maxNsfw = nsfwFilterToMaxLevel(nsfwFilter)
  const filteredImages = useMemo(
    () => images.filter((image) => image.nsfw <= maxNsfw),
    [images, maxNsfw],
  )

  return (
    <div className="flex flex-col gap-4">
      <div className="ml-auto flex items-center gap-2">
        {isSwitchingFilter ? (
          <Loader2
            className="size-4 animate-spin text-muted-foreground"
            aria-label="Loading wallpapers"
          />
        ) : null}
        <div className="text-sm font-semibold">NSFW</div>
        <button
          type="button"
          aria-label={`NSFW filter: ${nsfwFilter}. Click to change.`}
          className="relative h-8 w-16 cursor-pointer select-none overflow-hidden rounded-md bg-neutral-100 px-2 py-1 text-center text-xs uppercase focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring dark:bg-neutral-900"
          onClick={handleToggleNsfwFilter}
        >
          <div
            className={cn(
              "absolute left-1/2 flex -translate-x-1/2 flex-col gap-4 font-semibold transition-all",
              {
                "top-2": nsfwFilter === "none",
                "-top-6": nsfwFilter === "mild",
                "-top-14": nsfwFilter === "all",
              },
            )}
          >
            <div className="text-neutral-500">NONE</div>
            <div className="text-amber-500">MILD</div>
            <div className="text-rose-500">ALL</div>
          </div>
        </button>
      </div>

      {filteredImages.length === 0 && !isSwitchingFilter && !errorState ? (
        <p className="py-12 text-center text-sm text-muted-foreground">
          {nsfwFilter !== "all"
            ? "No wallpapers match the current filter."
            : "No wallpapers to display."}
        </p>
      ) : (
        <div
          className={cn(
            "columns-3xs gap-4 transition-opacity",
            isSwitchingFilter && "opacity-60",
          )}
        >
          {filteredImages.map((image) => (
            <Link
              key={image.id}
              href={`/walls/${image.id}`}
              className={
                image.isPrivate ? "relative block break-inside-avoid" : ""
              }
            >
              <OptimizedImage
                name={image.name}
                width={400}
                height={400}
                className="mb-4 w-full rounded-lg transition-transform hover:scale-105"
              />
              {image.isPrivate ? <PrivateBadge /> : null}
            </Link>
          ))}
        </div>
      )}

      {errorState ? (
        <div
          role="alert"
          className="my-4 flex flex-col items-center gap-2 text-center"
        >
          <p className="text-sm text-muted-foreground">{errorState.message}</p>
          <Button variant="outline" size="sm" onClick={handleRetry}>
            Retry
          </Button>
        </div>
      ) : null}

      {nextCursor !== null && errorState === null ? (
        <div className="mb-8 mt-2 flex justify-center">
          <Button
            variant="outline"
            disabled={isLoadingMore || isSwitchingFilter}
            onClick={handleLoadMore}
          >
            {isLoadingMore ? (
              <>
                <Loader2 className="animate-spin" aria-hidden />
                Loading...
              </>
            ) : (
              "Load more"
            )}
          </Button>
        </div>
      ) : null}
    </div>
  )
}

function PrivateBadge() {
  return (
    <span className="pointer-events-none absolute left-2 top-2 flex items-center gap-1 rounded-full bg-black/60 px-2 py-0.5 text-xs font-medium text-white backdrop-blur">
      <Lock className="size-3" aria-hidden />
      Private
    </span>
  )
}

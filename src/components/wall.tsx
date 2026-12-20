"use client"

import {
  Calendar,
  Eye,
  Globe,
  Heart,
  LayoutGrid,
  List,
  Loader2,
  Lock,
} from "lucide-react"
import Link from "next/link"
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react"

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
  formatWallCompactCount,
  formatWallFileSize,
  formatWallResolution,
  formatWallUploadDate,
  formatWallUploadDateTitle,
  getWallNsfwLabel,
  getWallViewModeServerSnapshot,
  readWallViewMode,
  subscribeWallViewMode,
  writeWallViewMode,
  type WallViewMode,
} from "@/lib/wall-view-mode"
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
  showVisibilityBadge,
}: {
  initialImages: WallImageItem[]
  initialNextCursor: WallCursor | null
  source: WallSource
  showVisibilityBadge?: boolean
}) {
  const persistedViewMode = useSyncExternalStore(
    subscribeWallViewMode,
    readWallViewMode,
    getWallViewModeServerSnapshot,
  )
  const [fallbackViewMode, setFallbackViewMode] = useState<WallViewMode | null>(
    null,
  )
  const viewMode = fallbackViewMode ?? persistedViewMode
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

  function handleChangeViewMode(nextMode: WallViewMode) {
    const persisted = writeWallViewMode(undefined, nextMode)
    setFallbackViewMode(persisted ? null : nextMode)
  }

  function handleRetry() {
    if (errorState?.mode === "filter") {
      void loadFirstPageForFilter(nsfwFilter)
    } else {
      void handleLoadMore()
    }
  }

  const shouldShowVisibilityBadge =
    showVisibilityBadge ?? source.kind === "my-walls"
  const maxNsfw = nsfwFilterToMaxLevel(nsfwFilter)
  const filteredImages = useMemo(
    () => images.filter((image) => image.nsfw <= maxNsfw),
    [images, maxNsfw],
  )

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-end gap-3">
        {isSwitchingFilter ? (
          <Loader2
            className="size-4 animate-spin text-muted-foreground"
            aria-label="Loading wallpapers"
          />
        ) : null}
        <div className="flex items-center gap-2">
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

        <div
          role="group"
          aria-label="Gallery view mode"
          className="inline-flex items-center rounded-md border border-border bg-neutral-100 p-0.5 dark:bg-neutral-900"
        >
          <button
            type="button"
            aria-pressed={viewMode === "grid"}
            aria-label="Grid view"
            title="Grid view"
            onClick={() => handleChangeViewMode("grid")}
            className={cn(
              "inline-flex h-7 items-center gap-1.5 rounded-sm px-2.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring",
              viewMode === "grid"
                ? "bg-background text-foreground shadow-sm"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            <LayoutGrid className="size-3.5" aria-hidden />
            <span className="hidden sm:inline">Grid</span>
          </button>
          <button
            type="button"
            aria-pressed={viewMode === "list"}
            aria-label="List view"
            title="List view"
            onClick={() => handleChangeViewMode("list")}
            className={cn(
              "inline-flex h-7 items-center gap-1.5 rounded-sm px-2.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring",
              viewMode === "list"
                ? "bg-background text-foreground shadow-sm"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            <List className="size-3.5" aria-hidden />
            <span className="hidden sm:inline">List</span>
          </button>
        </div>
      </div>

      {filteredImages.length === 0 && !isSwitchingFilter && !errorState ? (
        <p className="py-12 text-center text-sm text-muted-foreground">
          {nsfwFilter !== "all"
            ? "No wallpapers match the current filter."
            : "No wallpapers to display."}
        </p>
      ) : viewMode === "list" ? (
        <div
          className={cn(
            "flex flex-col divide-y divide-border overflow-hidden rounded-xl border border-border bg-card transition-opacity",
            isSwitchingFilter && "opacity-60",
          )}
        >
          {filteredImages.map((image) => (
            <WallListRow
              key={image.id}
              image={image}
              showVisibilityBadge={shouldShowVisibilityBadge}
            />
          ))}
        </div>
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

function WallListRow({
  image,
  showVisibilityBadge,
}: {
  image: WallImageItem
  showVisibilityBadge: boolean
}) {
  const isPublic =
    image.isPrivate !== undefined ? !image.isPrivate : image.publicVisibility
  const nsfwLabel = getWallNsfwLabel(image.nsfw)
  const uploadDate = formatWallUploadDate(image.uploadedAt)
  const uploadDateTitle = formatWallUploadDateTitle(image.uploadedAt)

  return (
    <Link
      href={`/walls/${image.id}`}
      className="group flex min-w-0 items-center gap-3 px-3 py-2.5 transition-colors hover:bg-neutral-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring dark:hover:bg-neutral-900/70 sm:gap-4 sm:px-4 sm:py-3"
    >
      <div className="relative h-14 w-20 shrink-0 overflow-hidden rounded-md bg-neutral-100 dark:bg-neutral-900 sm:h-16 sm:w-28">
        <OptimizedImage
          name={image.name}
          width={400}
          height={400}
          className="size-full object-cover transition-transform duration-200 group-hover:scale-105"
        />
      </div>

      <div className="flex min-w-0 flex-1 flex-col gap-1.5 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
        <div className="flex min-w-0 flex-col gap-1">
          <div className="flex min-w-0 items-center gap-2">
            <span
              className="truncate text-sm font-medium text-foreground"
              title={image.name}
            >
              {image.name}
            </span>
            {showVisibilityBadge ? (
              <VisibilityBadge isPublic={isPublic} />
            ) : null}
            {nsfwLabel ? (
              <NsfwBadge level={image.nsfw} label={nsfwLabel} />
            ) : null}
          </div>

          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-muted-foreground">
            <span className="tabular-nums">
              {formatWallResolution(image.width, image.height)}
            </span>
            <span aria-hidden className="text-border">
              •
            </span>
            <span className="tabular-nums">
              {formatWallFileSize(image.size)}
            </span>
            {uploadDate ? (
              <>
                <span aria-hidden className="text-border">
                  •
                </span>
                <time
                  dateTime={image.uploadedAt}
                  title={uploadDateTitle || undefined}
                  className="inline-flex items-center gap-1 tabular-nums"
                >
                  <Calendar className="size-3 shrink-0" aria-hidden />
                  {uploadDate}
                </time>
              </>
            ) : null}
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-3 text-xs text-muted-foreground sm:gap-4">
          <span
            className="inline-flex items-center gap-1 tabular-nums"
            title={`${image.viewCount.toLocaleString("en-US")} ${image.viewCount === 1 ? "view" : "views"}`}
          >
            <Eye className="size-3.5 shrink-0" aria-hidden />
            {formatWallCompactCount(image.viewCount)}
          </span>
          <span
            className="inline-flex items-center gap-1 tabular-nums"
            title={`${image.heartCount.toLocaleString("en-US")} ${image.heartCount === 1 ? "heart" : "hearts"}`}
          >
            <Heart className="size-3.5 shrink-0" aria-hidden />
            {formatWallCompactCount(image.heartCount)}
          </span>
        </div>
      </div>
    </Link>
  )
}

function VisibilityBadge({ isPublic }: { isPublic: boolean }) {
  if (!isPublic) {
    return (
      <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-neutral-300 bg-neutral-100 px-2 py-0.5 text-[11px] font-medium text-neutral-700 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-200">
        <Lock className="size-3" aria-hidden />
        Private
      </span>
    )
  }

  return (
    <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-border bg-background px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
      <Globe className="size-3" aria-hidden />
      Public
    </span>
  )
}

function NsfwBadge({
  level,
  label,
}: {
  level: number
  label: "Mild" | "NSFW"
}) {
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center rounded-full border px-2 py-0.5 text-[11px] font-medium",
        level === 1
          ? "border-amber-500/30 bg-amber-500/10 text-amber-600 dark:text-amber-400"
          : "border-rose-500/30 bg-rose-500/10 text-rose-600 dark:text-rose-400",
      )}
    >
      {label}
    </span>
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

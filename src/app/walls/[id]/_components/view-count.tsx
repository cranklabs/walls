"use client"

import { Eye } from "lucide-react"
import { useEffect, useState } from "react"

import { Badge } from "@/components/ui/badge"
import {
  claimView,
  createMemoryStorage,
  describeViewCount,
  releaseView,
  type ViewStorage,
} from "@/lib/view-count"
import { recordView } from "@/server/actions/record-view"

const memoryStorage = createMemoryStorage()

function viewStorage(): ViewStorage {
  try {
    return window.sessionStorage
  } catch {
    return memoryStorage
  }
}

/**
 * Shows an image's view count and records the current visit once per browser
 * tab session (reloads in the same tab are not counted again).
 */
export function ViewCount({
  id,
  viewCount,
  shareToken,
}: {
  id: number
  viewCount: number
  /** Share token the viewer relies on, so guests on share links are counted. */
  shareToken?: string | null
}) {
  const [recorded, setRecorded] = useState<{ id: number; count: number }>()

  useEffect(() => {
    const storage = viewStorage()
    if (!claimView(storage, id)) return

    recordView({ id, shareToken })
      .then((result) => {
        if (result.status === "success") {
          setRecorded({ id, count: result.viewCount })
        } else {
          releaseView(storage, id)
        }
      })
      .catch(() => releaseView(storage, id))
  }, [id, shareToken])

  const count = recorded?.id === id ? recorded.count : viewCount
  const { short, unit, title } = describeViewCount(count)

  return (
    <Badge title={title} className="gap-1 tabular-nums">
      <Eye className="size-3.5 shrink-0" aria-hidden />
      {short}
      <span className="sr-only sm:not-sr-only">{unit}</span>
    </Badge>
  )
}

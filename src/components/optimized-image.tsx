import Image from "next/image"

export function OptimizedImage({
  name,
  width,
  height,
  quality = 80,
  format = "webp",
  className,
  alt,
  shareToken,
}: {
  name: string
  width: number
  height: number
  quality?: number
  format?: "webp" | "jpeg" | "avif"
  className?: string
  alt?: string
  /** Share link token for viewers who can only see the image through a link. */
  shareToken?: string | null
}) {
  const share = shareToken ? `&share=${encodeURIComponent(shareToken)}` : ""
  return (
    <Image
      src={`/uploads/${encodeURIComponent(name)}?w=${width}&q=${quality}&f=${format}${share}`}
      alt={alt ?? name}
      width={width}
      height={height}
      className={className}
      unoptimized
    />
  )
}

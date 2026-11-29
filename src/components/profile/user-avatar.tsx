import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"
import { getInitial } from "@/lib/profile"
import { cn } from "@/lib/utils"

/** A user's picture, falling back to the first letter of their name. */
export function UserAvatar({
  name,
  image,
  className,
  fallbackClassName,
}: {
  name: string | null | undefined
  image: string | null | undefined
  className?: string
  fallbackClassName?: string
}) {
  return (
    <Avatar className={className}>
      {image ? (
        <AvatarImage src={image} alt={name ?? ""} className="object-cover" />
      ) : null}
      <AvatarFallback
        className={cn(
          "bg-gradient-to-br from-sky-200 to-violet-300 font-clash font-semibold text-neutral-800 dark:from-sky-800 dark:to-violet-900 dark:text-neutral-100",
          fallbackClassName,
        )}
      >
        {getInitial(name)}
      </AvatarFallback>
    </Avatar>
  )
}

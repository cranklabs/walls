"use client"

import { Copy, Link2, Share2, Trash2, UserMinus } from "lucide-react"
import Link from "next/link"
import { useId, useState, useTransition } from "react"
import { toast } from "sonner"

import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import { Label } from "@/components/ui/label"
import { Switch } from "@/components/ui/switch"
import { cn } from "@/lib/utils"
import {
  createShareLink,
  removeImageAccess,
  revokeShareLink,
  setShareLinkGuests,
} from "@/server/actions/sharing"

type ShareLinkItem = {
  id: number
  url: string
  allowGuests: boolean
  joinedCount: number
  createdAt: string
  createdLabel: string
}

type PersonItem = {
  userId: string
  name: string
  image: string | null
  grantedAt: string
  grantedLabel: string
}

type ActionResult = { status: "success" | "error"; message: string }

function report(result: ActionResult, failure: string) {
  if (result.status === "error") {
    toast.error(failure, { description: result.message })
  } else {
    toast.success(result.message)
  }
}

export function SharingPanel({
  fileId,
  publicVisibility,
  links,
  people,
  className,
}: {
  fileId: number
  publicVisibility: boolean
  links: ShareLinkItem[]
  people: PersonItem[]
  className?: string
}) {
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button
          variant="secondary"
          className={cn("flex items-center", className)}
        >
          Share
          <Share2 />
          {people.length > 0 ? (
            <Badge
              variant="outline"
              className="px-1.5 py-0 text-xs font-normal"
            >
              <span aria-hidden="true">{people.length}</span>
              <span className="sr-only">, {people.length} with access</span>
            </Badge>
          ) : null}
        </Button>
      </DialogTrigger>
      <DialogContent className="flex max-h-[90dvh] flex-col gap-6 overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Share this wall</DialogTitle>
          <DialogDescription>
            {publicVisibility
              ? "This wall is public, so every member can already see it. People who join through a link keep access even if you make it private later."
              : "This wall is private. Only you, admins and the people below can see it; it stays hidden from everyone else."}{" "}
            Members who open a link while signed in keep access until you remove
            them.
          </DialogDescription>
        </DialogHeader>
        <CreateLink fileId={fileId} />
        <div className="flex flex-col gap-2">
          <h3 className="text-sm font-semibold">Links</h3>
          {links.length === 0 ? (
            <p className="rounded-lg border border-dashed p-4 text-center text-sm text-muted-foreground">
              No share links yet. Create one above and send it to the people you
              want to share this wall with.
            </p>
          ) : (
            <ul className="divide-y rounded-lg border">
              {links.map((link) => (
                <ShareLinkRow key={link.id} fileId={fileId} link={link} />
              ))}
            </ul>
          )}
        </div>
        <div className="flex flex-col gap-2">
          <h3 className="text-sm font-semibold">
            People with access{people.length > 0 ? ` (${people.length})` : ""}
          </h3>
          {people.length === 0 ? (
            <p className="rounded-lg border border-dashed p-4 text-center text-sm text-muted-foreground">
              Nobody has joined yet. Members who open one of your links while
              signed in will show up here.
            </p>
          ) : (
            <ul className="divide-y rounded-lg border">
              {people.map((person) => (
                <PersonRow
                  key={person.userId}
                  fileId={fileId}
                  person={person}
                />
              ))}
            </ul>
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}

function CreateLink({ fileId }: { fileId: number }) {
  const switchId = useId()
  const [allowGuests, setAllowGuests] = useState(false)
  const [pending, startTransition] = useTransition()

  function create() {
    startTransition(async () => {
      const result = await createShareLink({ fileId, allowGuests })
      report(result, "Could not create link")
      if (result.status === "success") setAllowGuests(false)
    })
  }

  return (
    <div className="flex flex-col gap-3 rounded-lg bg-neutral-100 p-3 dark:bg-neutral-900 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex items-start gap-3 sm:items-center">
        <Switch
          id={switchId}
          checked={allowGuests}
          onCheckedChange={setAllowGuests}
          disabled={pending}
          className="mt-0.5 sm:mt-0"
        />
        <Label htmlFor={switchId} className="cursor-pointer leading-snug">
          Anyone with the link can view without signing in
        </Label>
      </div>
      <Button onClick={create} disabled={pending} className="shrink-0">
        <Link2 />
        {pending ? "Creating..." : "Create link"}
      </Button>
    </div>
  )
}

function ShareLinkRow({
  fileId,
  link,
}: {
  fileId: number
  link: ShareLinkItem
}) {
  const switchId = useId()
  const [pending, startTransition] = useTransition()

  async function copy() {
    try {
      await navigator.clipboard.writeText(link.url)
      toast.success("Link copied")
    } catch {
      toast.error("Could not copy the link", {
        description: "Select the link and copy it manually.",
      })
    }
  }

  function toggleGuests(allowGuests: boolean) {
    startTransition(async () => {
      report(
        await setShareLinkGuests({ fileId, linkId: link.id, allowGuests }),
        "Could not update link",
      )
    })
  }

  return (
    <li className="flex flex-col gap-3 p-3">
      <div className="flex items-center gap-2">
        <input
          readOnly
          value={link.url}
          aria-label="Share link"
          onFocus={(event) => event.currentTarget.select()}
          className="h-9 min-w-0 flex-1 truncate rounded-md bg-muted px-3 font-mono text-xs"
        />
        <Button
          variant="outline"
          size="icon"
          onClick={() => void copy()}
          aria-label="Copy link"
          title="Copy link"
          className="shrink-0"
        >
          <Copy />
        </Button>
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-muted-foreground">
        <div className="flex items-center gap-2">
          <Switch
            id={switchId}
            checked={link.allowGuests}
            onCheckedChange={toggleGuests}
            disabled={pending}
          />
          <Label htmlFor={switchId} className="cursor-pointer text-xs">
            {link.allowGuests ? "Guests can view" : "Sign-in required"}
          </Label>
        </div>
        <time dateTime={link.createdAt}>Created {link.createdLabel}</time>
        <Badge variant="secondary">
          {link.joinedCount} {link.joinedCount === 1 ? "person" : "people"}{" "}
          joined
        </Badge>
        <ConfirmDialog
          title="Revoke this link?"
          description="The link will stop working right away. People who already joined through it keep access; remove them below if needed."
          confirmLabel="Revoke link"
          onConfirm={() => revokeShareLink({ fileId, linkId: link.id })}
          failure="Could not revoke link"
        >
          <Button
            variant="ghost"
            size="sm"
            className="ml-auto text-destructive"
          >
            <Trash2 />
            Revoke
          </Button>
        </ConfirmDialog>
      </div>
    </li>
  )
}

function PersonRow({ fileId, person }: { fileId: number; person: PersonItem }) {
  return (
    <li className="flex items-center gap-3 p-3">
      <Avatar className="size-8">
        {person.image ? (
          <AvatarImage src={person.image} alt={person.name} />
        ) : null}
        <AvatarFallback className="text-xs">
          {person.name.slice(0, 1).toUpperCase()}
        </AvatarFallback>
      </Avatar>
      <div className="flex min-w-0 flex-1 flex-col">
        <Link
          href={`/profile/${person.userId}`}
          className="truncate text-sm font-medium hover:underline"
          title={person.name}
        >
          {person.name}
        </Link>
        <time
          dateTime={person.grantedAt}
          className="text-xs text-muted-foreground"
        >
          Has access since {person.grantedLabel}
        </time>
      </div>
      <ConfirmDialog
        title={`Remove ${person.name}'s access?`}
        description="They will no longer be able to see this wall. If they still have an active link they can rejoin with it, so revoke that link too if needed."
        confirmLabel="Remove access"
        onConfirm={() => removeImageAccess({ fileId, userId: person.userId })}
        failure="Could not remove access"
      >
        <Button
          variant="ghost"
          size="sm"
          className="shrink-0 text-destructive"
          aria-label={`Remove ${person.name}'s access`}
        >
          <UserMinus />
          <span className="hidden sm:inline">Remove</span>
        </Button>
      </ConfirmDialog>
    </li>
  )
}

function ConfirmDialog({
  title,
  description,
  confirmLabel,
  failure,
  onConfirm,
  children,
}: {
  title: string
  description: string
  confirmLabel: string
  failure: string
  onConfirm: () => Promise<ActionResult>
  children: React.ReactNode
}) {
  const [open, setOpen] = useState(false)
  const [pending, startTransition] = useTransition()

  function confirm() {
    startTransition(async () => {
      const result = await onConfirm()
      report(result, failure)
      if (result.status === "success") setOpen(false)
    })
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{children}</DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="break-words leading-snug">
            {title}
          </DialogTitle>
          <DialogDescription>{description}</DialogDescription>
          <div className="flex gap-4 pt-4">
            <Button
              variant="secondary"
              className="flex-grow"
              onClick={() => setOpen(false)}
            >
              Cancel
            </Button>
            <Button
              variant="destructive"
              className="flex-grow"
              disabled={pending}
              onClick={confirm}
            >
              {confirmLabel}
            </Button>
          </div>
        </DialogHeader>
      </DialogContent>
    </Dialog>
  )
}

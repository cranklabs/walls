"use client"

import { Camera, ImagePlus, Loader2, Trash2 } from "lucide-react"
import { useRouter } from "next/navigation"
import { useState, type FormEvent, type ReactNode } from "react"
import { useDropzone, type FileRejection } from "react-dropzone"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import {
  AVATAR_ACCEPT,
  AVATAR_MAX_BYTES,
  DISPLAY_NAME_MAX_LENGTH,
  validateDisplayName,
} from "@/lib/profile"
import { cn } from "@/lib/utils"
import { removeAvatar } from "@/server/actions/remove-avatar"
import { updateAvatar } from "@/server/actions/update-avatar"
import { updateDisplayName } from "@/server/actions/update-display-name"

import { UserAvatar } from "./user-avatar"

type Pending = "save" | "remove" | null

function rejectionMessage(rejections: FileRejection[]) {
  const code = rejections[0]?.errors[0]?.code
  if (code === "file-too-large") return "That image is larger than 10 MB."
  if (code === "file-invalid-type")
    return "Use a JPEG, PNG, WebP, GIF or AVIF image."
  if (code === "too-many-files") return "Choose a single image."
  return "That file can't be used."
}

/**
 * The trigger is a button rendered here, around `children`, so server
 * components can pass their own trigger content.
 */
export function EditProfileDialog({
  user,
  children,
  triggerClassName,
  triggerLabel,
}: {
  user: { name: string | null; image: string | null }
  children: ReactNode
  triggerClassName?: string
  triggerLabel?: string
}) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [selected, setSelected] = useState<{ file: File; url: string } | null>(
    null,
  )
  const [name, setName] = useState(user.name ?? "")
  const [nameError, setNameError] = useState<string | null>(null)
  const [pending, setPending] = useState<Pending>(null)

  const file = selected?.file ?? null

  function setFile(next: File | null) {
    if (selected) URL.revokeObjectURL(selected.url)
    setSelected(next ? { file: next, url: URL.createObjectURL(next) } : null)
  }

  const {
    getRootProps,
    getInputProps,
    open: openPicker,
    isDragActive,
  } = useDropzone({
    accept: AVATAR_ACCEPT,
    maxSize: AVATAR_MAX_BYTES,
    multiple: false,
    disabled: pending !== null,
    noKeyboard: true,
    onDropAccepted: ([accepted]) => {
      if (accepted) setFile(accepted)
    },
    onDropRejected: (rejections) => {
      toast.error(rejectionMessage(rejections))
    },
  })

  function handleOpenChange(next: boolean) {
    if (pending) return
    setOpen(next)
    if (next) {
      setFile(null)
      setName(user.name ?? "")
      setNameError(null)
    }
  }

  const trimmedName = name.trim()
  const nameChanged = trimmedName !== (user.name ?? "").trim()
  const hasChanges = file !== null || nameChanged

  async function save(event: FormEvent) {
    event.preventDefault()
    if (!hasChanges) {
      setOpen(false)
      return
    }

    let validName: string | null = null
    if (nameChanged) {
      const result = validateDisplayName(name)
      if (!result.ok) {
        setNameError(result.message)
        return
      }
      validName = result.name
    }

    setPending("save")
    try {
      if (file) {
        const data = new FormData()
        data.set("avatar", file)
        const resp = await updateAvatar(data)
        if (!resp.success) {
          toast.error(resp.message)
          return
        }
      }
      if (validName !== null) {
        const resp = await updateDisplayName(validName)
        if (!resp.success) {
          setNameError(resp.message)
          toast.error(resp.message)
          return
        }
      }
      toast.success(
        file && validName !== null
          ? "Profile updated"
          : file
            ? "Profile picture updated"
            : "Name updated",
      )
      setOpen(false)
      router.refresh()
    } catch {
      toast.error("Something went wrong. Please try again.")
    } finally {
      setPending(null)
    }
  }

  async function remove() {
    setPending("remove")
    try {
      const resp = await removeAvatar()
      if (!resp.success) {
        toast.error(resp.message)
        return
      }
      toast.success(resp.message)
      setFile(null)
      setOpen(false)
      router.refresh()
    } catch {
      toast.error("Something went wrong. Please try again.")
    } finally {
      setPending(null)
    }
  }

  const shownImage = selected?.url ?? user.image
  const canRemove = !file && Boolean(user.image)

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger asChild>
        <button
          type="button"
          className={triggerClassName}
          aria-label={triggerLabel}
        >
          {children}
        </button>
      </DialogTrigger>
      <DialogContent className="max-w-[calc(100%-2rem)] rounded-xl sm:max-w-md">
        <form onSubmit={save} className="grid gap-6">
          <DialogHeader>
            <DialogTitle>Edit profile</DialogTitle>
            <DialogDescription>
              Your picture and name are visible to everyone who can see your
              profile.
            </DialogDescription>
          </DialogHeader>

          <div className="flex flex-col items-center gap-4">
            <div
              {...getRootProps({
                "aria-label": "Choose a profile picture",
                className: cn(
                  "group relative cursor-pointer rounded-full outline-none ring-offset-background transition focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
                  isDragActive && "ring-2 ring-sky-400 ring-offset-2",
                  pending && "cursor-not-allowed opacity-70",
                ),
              })}
            >
              <input {...getInputProps()} />
              <UserAvatar
                name={trimmedName || user.name}
                image={shownImage}
                className="size-32 border shadow-md"
                fallbackClassName="text-5xl"
              />
              <div className="absolute inset-0 flex items-center justify-center rounded-full bg-black/45 text-white opacity-0 transition-opacity group-hover:opacity-100">
                <Camera className="size-7" />
              </div>
            </div>
            <div className="flex flex-wrap justify-center gap-2">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={openPicker}
                disabled={pending !== null}
              >
                <ImagePlus />
                {file || user.image ? "Choose another" : "Upload picture"}
              </Button>
              {file ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setFile(null)}
                  disabled={pending !== null}
                >
                  Undo
                </Button>
              ) : null}
              {canRemove ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="text-red-500 hover:text-red-600"
                  onClick={() => void remove()}
                  disabled={pending !== null}
                >
                  {pending === "remove" ? (
                    <Loader2 className="animate-spin" />
                  ) : (
                    <Trash2 />
                  )}
                  Remove photo
                </Button>
              ) : null}
            </div>
            <p className="text-center text-xs text-muted-foreground">
              Drop an image or click the picture. JPEG, PNG, WebP, GIF or AVIF,
              up to 10 MB. It will be cropped to a square.
            </p>
          </div>

          <div className="grid gap-1.5">
            <Label htmlFor="profile-name">Display name</Label>
            <Input
              id="profile-name"
              value={name}
              maxLength={DISPLAY_NAME_MAX_LENGTH}
              autoComplete="nickname"
              onChange={(e) => {
                setName(e.target.value)
                setNameError(null)
              }}
              disabled={pending !== null}
              aria-invalid={nameError ? true : undefined}
              aria-describedby={nameError ? "profile-name-error" : undefined}
            />
            {nameError ? (
              <p
                id="profile-name-error"
                role="alert"
                className="text-sm text-destructive"
              >
                {nameError}
              </p>
            ) : null}
          </div>

          <DialogFooter className="gap-2 sm:gap-0">
            <Button
              type="button"
              variant="ghost"
              onClick={() => handleOpenChange(false)}
              disabled={pending !== null}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={pending !== null || !hasChanges}>
              {pending === "save" ? <Loader2 className="animate-spin" /> : null}
              {pending === "save" ? "Saving..." : "Save"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

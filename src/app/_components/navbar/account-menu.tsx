"use client"

import { useTheme } from "next-themes"
import Image from "next/image"
import Link from "next/link"
import { usePathname } from "next/navigation"
import { useCallback, useEffect, useId, useRef, useState } from "react"
import {
  PiCaretDown,
  PiGear,
  PiGithubLogo,
  PiMoon,
  PiSignOut,
  PiSun,
  PiUser,
} from "react-icons/pi"

import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"

export interface AccountMenuProps {
  user: {
    id: string
    name?: string | null
    image?: string | null
    isAdmin?: boolean | null
  }
  version: string
  repoUrl: string
}

const menuItemClassName =
  "flex w-full items-center gap-2 rounded-sm px-2.5 py-2 text-sm text-popover-foreground outline-none transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:bg-accent focus-visible:text-accent-foreground"

export function AccountMenu({ user, version, repoUrl }: AccountMenuProps) {
  const pathname = usePathname()
  const { resolvedTheme, setTheme } = useTheme()
  const [open, setOpen] = useState(false)
  const [lastPathname, setLastPathname] = useState(pathname)
  if (lastPathname !== pathname) {
    setLastPathname(pathname)
    if (open) setOpen(false)
  }

  const containerRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const pendingFocusRef = useRef<"first" | "last" | null>(null)

  const triggerId = useId()
  const menuId = useId()

  const displayName = user.name?.trim() ? user.name.trim() : "Account"

  const getMenuItems = useCallback((): HTMLElement[] => {
    if (!menuRef.current) return []
    return Array.from(
      menuRef.current.querySelectorAll<HTMLElement>('[role="menuitem"]'),
    )
  }, [])

  const closeMenu = useCallback((returnFocus = false) => {
    setOpen(false)
    if (returnFocus) {
      triggerRef.current?.focus()
    }
  }, [])

  useEffect(() => {
    if (!open) return

    if (pendingFocusRef.current) {
      const items = getMenuItems()
      const target =
        pendingFocusRef.current === "last" ? items.at(-1) : items.at(0)
      pendingFocusRef.current = null
      target?.focus()
    }

    const handlePointerDown = (event: PointerEvent) => {
      if (!containerRef.current?.contains(event.target as Node)) {
        closeMenu(false)
      }
    }

    const handleFocusIn = (event: FocusEvent) => {
      if (!containerRef.current?.contains(event.target as Node)) {
        closeMenu(false)
      }
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault()
        closeMenu(true)
      }
    }

    document.addEventListener("pointerdown", handlePointerDown)
    document.addEventListener("focusin", handleFocusIn)
    document.addEventListener("keydown", handleKeyDown)
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown)
      document.removeEventListener("focusin", handleFocusIn)
      document.removeEventListener("keydown", handleKeyDown)
    }
  }, [open, closeMenu, getMenuItems])

  const handleTriggerKeyDown = (
    event: React.KeyboardEvent<HTMLButtonElement>,
  ) => {
    if (event.key === "ArrowDown") {
      event.preventDefault()
      if (!open) {
        pendingFocusRef.current = "first"
        setOpen(true)
      } else {
        getMenuItems().at(0)?.focus()
      }
    } else if (event.key === "ArrowUp") {
      event.preventDefault()
      if (!open) {
        pendingFocusRef.current = "last"
        setOpen(true)
      } else {
        getMenuItems().at(-1)?.focus()
      }
    }
  }

  const handleMenuKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const items = getMenuItems()
    if (items.length === 0) return

    const currentIndex = items.indexOf(document.activeElement as HTMLElement)

    if (event.key === "ArrowDown") {
      event.preventDefault()
      const nextIndex =
        currentIndex === -1 ? 0 : (currentIndex + 1) % items.length
      items[nextIndex]?.focus()
    } else if (event.key === "ArrowUp") {
      event.preventDefault()
      const prevIndex = currentIndex <= 0 ? items.length - 1 : currentIndex - 1
      items[prevIndex]?.focus()
    } else if (event.key === "Home") {
      event.preventDefault()
      items[0]?.focus()
    } else if (event.key === "End") {
      event.preventDefault()
      items[items.length - 1]?.focus()
    }
  }

  return (
    <div ref={containerRef} className="relative">
      <Button
        ref={triggerRef}
        id={triggerId}
        type="button"
        variant="secondary"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        aria-label={`${displayName} account menu`}
        className="gap-2 px-2.5 sm:px-3"
        onClick={() => {
          setOpen((prev) => !prev)
        }}
        onKeyDown={handleTriggerKeyDown}
      >
        {user.image ? (
          <Image
            src={user.image}
            alt=""
            width={24}
            height={24}
            className="size-6 shrink-0 rounded-full object-cover"
          />
        ) : (
          <span
            aria-hidden="true"
            className="flex size-6 shrink-0 items-center justify-center rounded-full bg-neutral-300/70 text-foreground dark:bg-neutral-700/70"
          >
            <PiUser className="!size-3.5" />
          </span>
        )}
        <span className="hidden max-w-40 truncate sm:inline">
          {displayName}
        </span>
        <PiCaretDown
          aria-hidden="true"
          className={cn(
            "!size-3.5 shrink-0 text-muted-foreground transition-transform duration-150",
            open && "rotate-180",
          )}
        />
      </Button>

      {open ? (
        <div
          ref={menuRef}
          id={menuId}
          role="menu"
          aria-labelledby={triggerId}
          onKeyDown={handleMenuKeyDown}
          className="absolute right-0 top-full z-50 mt-2 w-60 max-w-[calc(100vw-1rem)] origin-top-right rounded-md border bg-popover p-1 text-popover-foreground shadow-md outline-none animate-in fade-in-0 zoom-in-95"
        >
          <div className="flex items-center justify-between gap-2 px-2.5 py-2">
            <span className="truncate text-sm font-medium">{displayName}</span>
            {user.isAdmin ? (
              <span className="shrink-0 rounded-full border border-red-200 bg-red-50 px-2 py-0.5 text-[11px] font-medium leading-none text-red-700 dark:border-red-900 dark:bg-red-950 dark:text-red-300">
                Admin
              </span>
            ) : null}
          </div>

          <div role="separator" className="-mx-1 my-1 h-px bg-border" />

          <Link
            href={`/profile/${user.id}`}
            role="menuitem"
            onClick={() => closeMenu()}
            className={menuItemClassName}
          >
            <PiUser
              className="size-4 shrink-0 text-muted-foreground"
              aria-hidden="true"
            />
            <span>Profile</span>
          </Link>

          <Link
            href="/settings"
            role="menuitem"
            onClick={() => closeMenu()}
            className={menuItemClassName}
          >
            <PiGear
              className="size-4 shrink-0 text-muted-foreground"
              aria-hidden="true"
            />
            <span>Settings</span>
          </Link>

          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setTheme(resolvedTheme === "dark" ? "light" : "dark")
            }}
            className={cn(menuItemClassName, "justify-between")}
          >
            <span className="flex items-center gap-2">
              <span
                className="flex size-4 shrink-0 items-center justify-center text-muted-foreground"
                aria-hidden="true"
              >
                <PiSun className="size-4 dark:hidden" />
                <PiMoon className="hidden size-4 dark:block" />
              </span>
              <span>Theme</span>
            </span>
            <span className="text-xs text-muted-foreground">
              <span className="dark:hidden">Light</span>
              <span className="hidden dark:inline">Dark</span>
            </span>
          </button>

          <div role="separator" className="-mx-1 my-1 h-px bg-border" />

          <a
            href={repoUrl}
            target="_blank"
            rel="noopener noreferrer"
            role="menuitem"
            onClick={() => closeMenu()}
            className={cn(menuItemClassName, "justify-between")}
          >
            <span className="flex items-center gap-2">
              <PiGithubLogo
                className="size-4 shrink-0 text-muted-foreground"
                aria-hidden="true"
              />
              <span>GitHub</span>
            </span>
            <span className="text-xs text-muted-foreground">{`v${version}`}</span>
          </a>

          <Link
            href="/signout"
            role="menuitem"
            onClick={() => closeMenu()}
            className={cn(
              menuItemClassName,
              "text-red-600 hover:bg-red-500/10 hover:text-red-600 focus-visible:bg-red-500/10 focus-visible:text-red-600 dark:text-red-400 dark:hover:text-red-400 dark:focus-visible:text-red-400",
            )}
          >
            <PiSignOut className="size-4 shrink-0" aria-hidden="true" />
            <span>Sign Out</span>
          </Link>
        </div>
      ) : null}
    </div>
  )
}

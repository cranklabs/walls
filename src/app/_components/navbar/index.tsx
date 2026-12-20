import Link from "next/link"

import { Button } from "@/components/ui/button"
import { env } from "@/env"
import { getSession } from "@/server/auth"

import { AccountMenu } from "./account-menu"
import { ThemeToggle } from "./theme-toggle"

export const WALLS_REPO_URL = "https://github.com/cranklabs/walls"

export async function Navbar() {
  const session = await getSession()

  return (
    <nav
      aria-label="Main navigation"
      className="flex items-center justify-between gap-2 px-2 py-2 sm:px-4"
    >
      <div className="flex items-center gap-1 sm:gap-2">
        <Link
          href="/?redirect=false"
          className="whitespace-nowrap rounded-md px-2.5 py-1.5 text-sm font-medium transition-colors hover:bg-secondary focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
        >
          Home
        </Link>
        {session ? (
          <Link
            href="/my-walls"
            className="whitespace-nowrap rounded-md px-2.5 py-1.5 text-sm font-medium transition-colors hover:bg-secondary focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
          >
            My Walls
          </Link>
        ) : null}
      </div>
      <div className="flex items-center gap-1.5 sm:gap-2">
        {session ? (
          <AccountMenu
            user={{
              id: session.user.id,
              name: session.user.name,
              image: session.user.image,
              isAdmin: Boolean(session.user.isAdmin),
            }}
            version={env.NEXT_PUBLIC_APP_VERSION}
            repoUrl={WALLS_REPO_URL}
          />
        ) : (
          <>
            <ThemeToggle />
            <Button variant="secondary" asChild>
              <Link href="/signin">Log In</Link>
            </Button>
          </>
        )}
      </div>
    </nav>
  )
}

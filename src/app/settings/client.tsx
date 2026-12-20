"use client"

import { Loader2 } from "lucide-react"
import moment from "moment"
import dynamic from "next/dynamic"
import { useEffect, useRef, useState } from "react"
import { toast } from "sonner"

import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Switch } from "@/components/ui/switch"
import type { CountedCursorPage } from "@/lib/pagination"
import { addInvite } from "@/server/actions/admin/add-invite"
import { approveRequest } from "@/server/actions/admin/approve-request"
import { denyRequest } from "@/server/actions/admin/deny-request"
import { removeInvite } from "@/server/actions/admin/remove-invite"
import { toggleGuestViewing } from "@/server/actions/admin/toggle-guest-viewing"
import { toggleInviteOnly } from "@/server/actions/admin/toggle-invite-only"
import { toggleUserAdmin } from "@/server/actions/admin/toggle-user-admin"
import { toggleUserBlocked } from "@/server/actions/admin/toggle-user-blocked"
import {
  loadAdminInviteRequestsPageAction,
  loadAdminInvitesPageAction,
  loadAdminUsersPageAction,
  type LoadAdminPageResult,
} from "@/server/actions/load-admin-pages"
import { setDefaultPublicVisibility } from "@/server/actions/set-default-public-visibility"
import { setSelfAbsorbedMode } from "@/server/actions/toggle-self-absorbed"
import type {
  getAllUsers,
  getInviteList,
  getInviteRequests,
} from "@/server/db/queries"
import type { _getSettings } from "@/server/settings"

import { PasswordSettings } from "./password-settings"
import { ProfileSettings } from "./profile-settings"

const DarkModeToggle = dynamic(
  () => import("./dark-mode-toggle").then((mod) => mod.DarkModeToggle),
  { ssr: false },
)

type AdminData = {
  users: Awaited<ReturnType<typeof getAllUsers>>
  invites: Awaited<ReturnType<typeof getInviteList>>
  inviteRequests: Awaited<ReturnType<typeof getInviteRequests>>
  inviteOnly: boolean
  guestViewing: boolean
}

function useAdminPagination<TItem extends { id: string | number }, TCursor>(
  initialPage: CountedCursorPage<TItem, TCursor>,
  loadPage: (input: {
    cursor: TCursor
  }) => Promise<LoadAdminPageResult<TItem, TCursor>>,
) {
  const [items, setItems] = useState<TItem[]>(initialPage.items)
  const [nextCursor, setNextCursor] = useState<TCursor | null>(
    initialPage.nextCursor,
  )
  const [totalCount, setTotalCount] = useState<number>(initialPage.totalCount)
  const [loadingMore, setLoadingMore] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [syncedPage, setSyncedPage] = useState(initialPage)

  const requestIdRef = useRef(0)

  if (syncedPage !== initialPage) {
    setSyncedPage(initialPage)
    setItems(initialPage.items)
    setNextCursor(initialPage.nextCursor)
    setTotalCount(initialPage.totalCount)
    setLoadingMore(false)
    setError(null)
  }

  useEffect(() => {
    requestIdRef.current += 1
  }, [initialPage])

  async function loadMore() {
    if (!nextCursor || loadingMore) return

    const requestId = ++requestIdRef.current
    setLoadingMore(true)
    setError(null)

    try {
      const res = await loadPage({ cursor: nextCursor })
      if (requestId !== requestIdRef.current) return

      if (res.ok) {
        setItems((prev) => {
          const seen = new Set(prev.map((item) => item.id))
          const uniqueNext = res.items.filter((item) => !seen.has(item.id))
          return [...prev, ...uniqueNext]
        })
        setNextCursor(res.nextCursor)
        setTotalCount(res.totalCount)
        setError(null)
      } else {
        setError(res.error)
      }
    } catch {
      if (requestId !== requestIdRef.current) return
      setError("Failed to load more entries. Please try again.")
    } finally {
      if (requestId === requestIdRef.current) {
        setLoadingMore(false)
      }
    }
  }

  return {
    items,
    nextCursor,
    totalCount,
    loadingMore,
    error,
    loadMore,
  }
}

function PaginationFooter({
  shownCount,
  totalCount,
  hasMore,
  loadingMore,
  error,
  onLoadMore,
}: {
  shownCount: number
  totalCount: number
  hasMore: boolean
  loadingMore: boolean
  error: string | null
  onLoadMore: () => void
}) {
  if (!hasMore && !error) return null

  return (
    <div className="mt-3 flex flex-col items-center justify-between gap-2 border-t border-neutral-200 pt-3 dark:border-neutral-800 sm:flex-row">
      <div className="text-xs text-neutral-400">
        {error ? (
          <span role="alert">{error}</span>
        ) : (
          `Showing ${shownCount} of ${totalCount}`
        )}
      </div>
      {hasMore ? (
        <Button
          variant="outline"
          size="sm"
          disabled={loadingMore}
          onClick={onLoadMore}
        >
          {loadingMore ? (
            <>
              <Loader2 className="animate-spin" aria-hidden />
              Loading...
            </>
          ) : error ? (
            "Retry"
          ) : (
            "Load more"
          )}
        </Button>
      ) : null}
    </div>
  )
}

export function Settings({
  settings,
  isAdmin,
  currentUserId,
  profile,
  email,
  hasPassword,
  adminData,
}: {
  settings: Awaited<ReturnType<typeof _getSettings>>
  isAdmin: boolean
  currentUserId: string
  profile: { name: string | null; image: string | null }
  email: string
  hasPassword: boolean
  adminData: AdminData | null
}) {
  const [defaultPublicVisibility, setDefaultPublicVisibilityState] = useState(
    settings.defaultPublicVisibility,
  )
  const [syncedDefaultVisibility, setSyncedDefaultVisibility] = useState(
    settings.defaultPublicVisibility,
  )
  const [savingDefaultVisibility, setSavingDefaultVisibility] = useState(false)

  if (syncedDefaultVisibility !== settings.defaultPublicVisibility) {
    setSyncedDefaultVisibility(settings.defaultPublicVisibility)
    setDefaultPublicVisibilityState(settings.defaultPublicVisibility)
  }

  async function handleDefaultVisibilityChange(nextValue: boolean) {
    if (savingDefaultVisibility) return
    const previous = defaultPublicVisibility
    setDefaultPublicVisibilityState(nextValue)
    setSavingDefaultVisibility(true)
    try {
      const resp = await setDefaultPublicVisibility(nextValue)
      if (resp.success) {
        setDefaultPublicVisibilityState(resp.defaultPublicVisibility)
        toast.success(resp.message)
      } else {
        setDefaultPublicVisibilityState(previous)
        toast.error(resp.message)
      }
    } catch {
      setDefaultPublicVisibilityState(previous)
      toast.error("Failed to update default visibility")
    } finally {
      setSavingDefaultVisibility(false)
    }
  }

  return (
    <div className="mx-auto w-full px-4 md:w-4/5 md:px-0">
      <div className="font-clash text-4xl font-bold">Settings</div>
      <ProfileSettings userId={currentUserId} {...profile} />
      <Card className="mt-4">
        <div className="flex items-center justify-between gap-4">
          <div className="flex flex-col">
            <div className="font-semibold">Self Absorbed Mode</div>
            <div className="text-sm text-neutral-400">
              Will redirect you to your walls instead of the homepage
            </div>
          </div>
          <Switch
            checked={settings.redirectToMyWall}
            onCheckedChange={async () => {
              const resp = await setSelfAbsorbedMode(!settings.redirectToMyWall)
              if (resp.success) {
                toast.success(resp.message)
              } else {
                toast.error(resp.message)
              }
            }}
          />
        </div>
      </Card>
      <Card className="mt-4">
        <div className="flex items-center justify-between gap-4">
          <div className="flex flex-col">
            <div className="font-semibold">
              Default New Wallpapers to Public
            </div>
            <div className="text-sm text-neutral-400">
              Newly uploaded and remixed wallpapers will default to Public when
              enabled, or Private when off. Existing wallpapers are unchanged.
            </div>
          </div>
          <Switch
            aria-label="Default New Wallpapers to Public"
            checked={defaultPublicVisibility}
            disabled={savingDefaultVisibility}
            onCheckedChange={(checked) => {
              void handleDefaultVisibilityChange(checked)
            }}
          />
        </div>
      </Card>
      <DarkModeToggle />
      <PasswordSettings email={email} hasPassword={hasPassword} />

      {isAdmin && adminData && (
        <AdminSettings adminData={adminData} currentUserId={currentUserId} />
      )}
    </div>
  )
}

function AdminSettings({
  adminData,
  currentUserId,
}: {
  adminData: AdminData
  currentUserId: string
}) {
  return (
    <>
      <div className="mt-10 font-clash text-4xl font-bold">Admin</div>

      {/* App Settings */}
      <div className="mt-4 text-lg font-semibold text-neutral-500">
        App Settings
      </div>
      <Card className="mt-2">
        <div className="flex items-center justify-between gap-4">
          <div className="flex flex-col">
            <div className="font-semibold">Invite-Only Mode</div>
            <div className="text-sm text-neutral-400">
              Only invited emails and existing users can sign in
            </div>
          </div>
          <Switch
            checked={adminData.inviteOnly}
            onCheckedChange={async () => {
              const resp = await toggleInviteOnly()
              if (resp.success) {
                toast.success(resp.message)
              } else {
                toast.error(resp.message)
              }
            }}
          />
        </div>
      </Card>
      <Card className="mt-2">
        <div className="flex items-center justify-between gap-4">
          <div className="flex flex-col">
            <div className="font-semibold">Allow Guest Viewing</div>
            <div className="text-sm text-neutral-400">
              Let unauthenticated visitors browse public wallpapers
            </div>
          </div>
          <Switch
            checked={adminData.guestViewing}
            onCheckedChange={async () => {
              const resp = await toggleGuestViewing()
              if (resp.success) {
                toast.success(resp.message)
              } else {
                toast.error(resp.message)
              }
            }}
          />
        </div>
      </Card>

      {/* Invite List */}
      <div className="mt-8 text-lg font-semibold text-neutral-500">
        Invite List
      </div>
      <InviteSection invites={adminData.invites} />

      {/* Access Requests */}
      <AccessRequests requests={adminData.inviteRequests} />

      {/* User Management */}
      <div className="mt-8 text-lg font-semibold text-neutral-500">Users</div>
      <UserManagement users={adminData.users} currentUserId={currentUserId} />
    </>
  )
}

function InviteSection({ invites }: { invites: AdminData["invites"] }) {
  const [email, setEmail] = useState("")
  const [loading, setLoading] = useState(false)
  const { items, nextCursor, totalCount, loadingMore, error, loadMore } =
    useAdminPagination(invites, loadAdminInvitesPageAction)

  const handleInvite = async () => {
    if (!email.trim()) return
    setLoading(true)
    const resp = await addInvite(email)
    setLoading(false)
    if (resp.success) {
      toast.success(resp.message)
      setEmail("")
    } else {
      toast.error(resp.message)
    }
  }

  return (
    <>
      <Card className="mt-2">
        <div className="flex gap-2">
          <Input
            type="email"
            placeholder="email@example.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") void handleInvite()
            }}
            disabled={loading}
          />
          <Button onClick={handleInvite} disabled={loading || !email.trim()}>
            {loading ? "Inviting..." : "Invite"}
          </Button>
        </div>
      </Card>
      {items.length > 0 && (
        <Card className="mt-2">
          <div className="flex flex-col divide-y divide-neutral-200 dark:divide-neutral-800">
            {items.map((inv) => (
              <div
                key={inv.id}
                className="flex items-center justify-between gap-2 py-3 first:pt-0 last:pb-0"
              >
                <div className="flex min-w-0 flex-col">
                  <div className="break-all text-sm font-medium">
                    {inv.email}
                  </div>
                  <div className="text-xs text-neutral-400">
                    Invited by {inv.inviterName ?? "Unknown"} on{" "}
                    {new Date(inv.invitedAt).toLocaleDateString()}
                  </div>
                </div>
                <Button
                  variant="ghost"
                  size="sm"
                  className="shrink-0 text-red-500 hover:text-red-600"
                  onClick={async () => {
                    const resp = await removeInvite(inv.id)
                    if (resp.success) {
                      toast.success(resp.message)
                    } else {
                      toast.error(resp.message)
                    }
                  }}
                >
                  Remove
                </Button>
              </div>
            ))}
          </div>
          <PaginationFooter
            shownCount={items.length}
            totalCount={totalCount}
            hasMore={nextCursor !== null}
            loadingMore={loadingMore}
            error={error}
            onLoadMore={() => {
              void loadMore()
            }}
          />
        </Card>
      )}
      {items.length === 0 && (
        <Card className="mt-2">
          <div className="text-center text-sm text-neutral-400">
            No pending invites
          </div>
        </Card>
      )}
    </>
  )
}

function AccessRequests({
  requests,
}: {
  requests: AdminData["inviteRequests"]
}) {
  const { items, nextCursor, totalCount, loadingMore, error, loadMore } =
    useAdminPagination(requests, loadAdminInviteRequestsPageAction)

  return (
    <>
      <div className="mt-8 text-lg font-semibold text-neutral-500">
        Access Requests
        {totalCount > 0 && (
          <Badge variant="destructive" className="ml-2">
            {totalCount}
          </Badge>
        )}
      </div>
      {items.length === 0 ? (
        <Card className="mt-2">
          <div className="text-center text-sm text-neutral-400">
            No pending access requests
          </div>
        </Card>
      ) : (
        <Card className="mt-2">
          <div className="flex flex-col divide-y divide-neutral-200 dark:divide-neutral-800">
            {items.map((req) => (
              <div
                key={req.id}
                className="flex flex-col gap-2 py-3 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="flex min-w-0 flex-col">
                  <div className="break-all text-sm font-medium">
                    {req.email}
                  </div>
                  <div className="text-xs text-neutral-400">
                    Requested {moment(req.requestedAt).fromNow()}
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <Button
                    size="sm"
                    onClick={async () => {
                      const resp = await approveRequest(req.id)
                      if (resp.success) {
                        toast.success(resp.message)
                      } else {
                        toast.error(resp.message)
                      }
                    }}
                  >
                    Approve
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="text-red-500 hover:text-red-600"
                    onClick={async () => {
                      const resp = await denyRequest(req.id)
                      if (resp.success) {
                        toast.success(resp.message)
                      } else {
                        toast.error(resp.message)
                      }
                    }}
                  >
                    Deny
                  </Button>
                </div>
              </div>
            ))}
          </div>
          <PaginationFooter
            shownCount={items.length}
            totalCount={totalCount}
            hasMore={nextCursor !== null}
            loadingMore={loadingMore}
            error={error}
            onLoadMore={() => {
              void loadMore()
            }}
          />
        </Card>
      )}
    </>
  )
}

function UserManagement({
  users,
  currentUserId,
}: {
  users: AdminData["users"]
  currentUserId: string
}) {
  const { items, nextCursor, totalCount, loadingMore, error, loadMore } =
    useAdminPagination(users, loadAdminUsersPageAction)

  return (
    <Card className="mb-8 mt-2">
      <div className="flex flex-col divide-y divide-neutral-200 dark:divide-neutral-800">
        {items.map((user) => {
          const isSelf = user.id === currentUserId
          return (
            <div
              key={user.id}
              className="flex flex-col gap-2 py-3 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between sm:gap-4"
            >
              <div className="flex min-w-0 items-center gap-3">
                <Avatar className="h-8 w-8 shrink-0">
                  <AvatarImage src={user.image ?? undefined} />
                  <AvatarFallback>
                    {(user.name ?? user.email)?.[0]?.toUpperCase() ?? "?"}
                  </AvatarFallback>
                </Avatar>
                <div className="flex min-w-0 flex-col">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="text-sm font-medium">
                      {user.name ?? "Unnamed"}
                    </span>
                    {user.isAdmin && (
                      <Badge className="bg-red-50 text-red-400 dark:bg-red-950 dark:text-red-500">
                        admin
                      </Badge>
                    )}
                    {user.blocked && (
                      <Badge variant="destructive">blocked</Badge>
                    )}
                    {isSelf && <Badge variant="outline">you</Badge>}
                  </div>
                  <div className="text-xs text-neutral-400">
                    <span className="break-all">{user.email}</span> ·{" "}
                    {user.wallCount} {user.wallCount === 1 ? "wall" : "walls"} ·
                    Joined{" "}
                    {user.joinedAt
                      ? new Date(user.joinedAt).toLocaleDateString()
                      : "unknown"}{" "}
                    · Last seen{" "}
                    {user.lastSeen ? moment(user.lastSeen).fromNow() : "never"}
                  </div>
                </div>
              </div>
              {!isSelf && (
                <div className="flex shrink-0 items-center gap-2 pl-11 sm:pl-0">
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={async () => {
                      const resp = await toggleUserAdmin(user.id)
                      if (resp.success) {
                        toast.success(resp.message)
                      } else {
                        toast.error(resp.message)
                      }
                    }}
                  >
                    {user.isAdmin ? "Remove Admin" : "Make Admin"}
                  </Button>
                  <Button
                    variant={user.blocked ? "secondary" : "destructive"}
                    size="sm"
                    onClick={async () => {
                      const resp = await toggleUserBlocked(user.id)
                      if (resp.success) {
                        toast.success(resp.message)
                      } else {
                        toast.error(resp.message)
                      }
                    }}
                  >
                    {user.blocked ? "Unblock" : "Block"}
                  </Button>
                </div>
              )}
            </div>
          )
        })}
      </div>
      <PaginationFooter
        shownCount={items.length}
        totalCount={totalCount}
        hasMore={nextCursor !== null}
        loadingMore={loadingMore}
        error={error}
        onLoadMore={() => {
          void loadMore()
        }}
      />
    </Card>
  )
}

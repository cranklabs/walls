import assert from "node:assert/strict"
import test from "node:test"

import {
  decideImageAccess,
  resolveImageAccess,
} from "../src/server/image-access-policy.ts"

const owner = { id: "owner", isAdmin: false }
const ownerAdmin = { id: "owner", isAdmin: true }
const member = { id: "member", isAdmin: false }
const admin = { id: "admin", isAdmin: true }
const privateImage = { id: 42, ownerId: "owner", publicVisibility: false }
const publicImage = { id: 42, ownerId: "owner", publicVisibility: true }
const none = { guestViewingAllowed: true, hasGrant: false, shareLink: null }

test("owners and admins always see their images", () => {
  assert.equal(decideImageAccess(owner, privateImage, none).reason, "owner")
  assert.equal(decideImageAccess(admin, privateImage, none).reason, "admin")
})

test("private images are hidden from other members without access", () => {
  assert.deepEqual(decideImageAccess(member, privateImage, none), {
    allowed: false,
    reason: "forbidden",
  })
  assert.equal(decideImageAccess(member, publicImage, none).allowed, true)
})

test("share links and persistent grants open private images to members", () => {
  assert.equal(
    decideImageAccess(member, privateImage, { ...none, hasGrant: true }).reason,
    "grant",
  )
  assert.equal(
    decideImageAccess(member, privateImage, {
      ...none,
      shareLink: { allowGuests: false },
    }).reason,
    "link",
  )
})

test("signed-out visitors need a guest-enabled link for private images", () => {
  assert.equal(decideImageAccess(null, privateImage, none).allowed, false)
  assert.equal(
    decideImageAccess(null, privateImage, {
      ...none,
      shareLink: { allowGuests: false },
    }).allowed,
    false,
  )
  assert.equal(
    decideImageAccess(null, privateImage, {
      ...none,
      shareLink: { allowGuests: true },
    }).reason,
    "link",
  )
})

test("guest links work even when site-wide guest viewing is off", () => {
  const closed = { ...none, guestViewingAllowed: false }
  assert.deepEqual(decideImageAccess(null, publicImage, closed), {
    allowed: false,
    reason: "signin",
  })
  assert.equal(
    decideImageAccess(null, publicImage, {
      ...closed,
      shareLink: { allowGuests: true },
    }).allowed,
    true,
  )
})

function createSpyDeps({
  guestViewingAllowed = true,
  hasGrant = false,
  shareLink = null,
} = {}) {
  const calls = {
    isGuestViewingAllowed: 0,
    hasImageGrant: 0,
    findShareLink: 0,
  }
  const deps = {
    isGuestViewingAllowed: async () => {
      calls.isGuestViewingAllowed += 1
      return guestViewingAllowed
    },
    hasImageGrant: async () => {
      calls.hasImageGrant += 1
      return hasGrant
    },
    findShareLink: async () => {
      calls.findShareLink += 1
      return shareLink
    },
  }
  return { calls, deps }
}

test("resolveImageAccess short-circuits with 0 DB queries for owner, admin, and signed-in public images", async () => {
  const cases = [
    { viewer: owner, image: privateImage, expectedReason: "owner" },
    { viewer: owner, image: publicImage, expectedReason: "owner" },
    { viewer: admin, image: privateImage, expectedReason: "admin" },
    { viewer: admin, image: publicImage, expectedReason: "admin" },
    { viewer: member, image: publicImage, expectedReason: "public" },
  ]

  for (const { viewer, image, expectedReason } of cases) {
    const { calls, deps } = createSpyDeps({
      guestViewingAllowed: false,
      hasGrant: true,
      shareLink: { fileId: image.id, allowGuests: true },
    })
    const decision = await resolveImageAccess(viewer, image, deps, {
      shareToken: "tok-123",
    })
    assert.deepEqual(decision, { allowed: true, reason: expectedReason })
    assert.deepEqual(calls, {
      isGuestViewingAllowed: 0,
      hasImageGrant: 0,
      findShareLink: 0,
    })
  }
})

test("resolveImageAccess short-circuits signed-in private image checks cleanly", async () => {
  // Has persistent grant -> skips findShareLink and isGuestViewingAllowed
  {
    const { calls, deps } = createSpyDeps({
      hasGrant: true,
      shareLink: { fileId: privateImage.id, allowGuests: false },
    })
    const decision = await resolveImageAccess(member, privateImage, deps, {
      shareToken: "tok-123",
    })
    assert.deepEqual(decision, { allowed: true, reason: "grant" })
    assert.deepEqual(calls, {
      isGuestViewingAllowed: 0,
      hasImageGrant: 1,
      findShareLink: 0,
    })
  }

  // No grant, no shareToken -> only queries hasImageGrant
  {
    const { calls, deps } = createSpyDeps({ hasGrant: false })
    const decision = await resolveImageAccess(member, privateImage, deps)
    assert.deepEqual(decision, { allowed: false, reason: "forbidden" })
    assert.deepEqual(calls, {
      isGuestViewingAllowed: 0,
      hasImageGrant: 1,
      findShareLink: 0,
    })
  }

  // No grant, with shareToken -> queries hasImageGrant then findShareLink, never isGuestViewingAllowed
  {
    const { calls, deps } = createSpyDeps({
      hasGrant: false,
      shareLink: { fileId: privateImage.id, allowGuests: false },
    })
    const decision = await resolveImageAccess(member, privateImage, deps, {
      shareToken: "tok-123",
    })
    assert.deepEqual(decision, { allowed: true, reason: "link" })
    assert.deepEqual(calls, {
      isGuestViewingAllowed: 0,
      hasImageGrant: 1,
      findShareLink: 1,
    })
  }
})

test("resolveImageAccess short-circuits signed-out requests without unnecessary queries", async () => {
  // Private image, no share token -> 0 DB queries
  {
    const { calls, deps } = createSpyDeps({ guestViewingAllowed: true })
    const decision = await resolveImageAccess(null, privateImage, deps)
    assert.deepEqual(decision, { allowed: false, reason: "signin" })
    assert.deepEqual(calls, {
      isGuestViewingAllowed: 0,
      hasImageGrant: 0,
      findShareLink: 0,
    })
  }

  // Guest-enabled link on private or public image -> skips isGuestViewingAllowed
  for (const image of [privateImage, publicImage]) {
    const { calls, deps } = createSpyDeps({
      guestViewingAllowed: false,
      shareLink: { fileId: image.id, allowGuests: true },
    })
    const decision = await resolveImageAccess(null, image, deps, {
      shareToken: "guest-tok",
    })
    assert.deepEqual(decision, { allowed: true, reason: "link" })
    assert.deepEqual(calls, {
      isGuestViewingAllowed: 0,
      hasImageGrant: 0,
      findShareLink: 1,
    })
  }

  // Private image with non-guest share token -> skips isGuestViewingAllowed
  {
    const { calls, deps } = createSpyDeps({
      guestViewingAllowed: true,
      shareLink: { fileId: privateImage.id, allowGuests: false },
    })
    const decision = await resolveImageAccess(null, privateImage, deps, {
      shareToken: "member-only-tok",
    })
    assert.deepEqual(decision, { allowed: false, reason: "signin" })
    assert.deepEqual(calls, {
      isGuestViewingAllowed: 0,
      hasImageGrant: 0,
      findShareLink: 1,
    })
  }

  // Public image without token -> only queries isGuestViewingAllowed
  for (const guestViewingAllowed of [true, false]) {
    const { calls, deps } = createSpyDeps({ guestViewingAllowed })
    const decision = await resolveImageAccess(null, publicImage, deps)
    assert.deepEqual(
      decision,
      guestViewingAllowed
        ? { allowed: true, reason: "public" }
        : { allowed: false, reason: "signin" },
    )
    assert.deepEqual(calls, {
      isGuestViewingAllowed: 1,
      hasImageGrant: 0,
      findShareLink: 0,
    })
  }
})

test("resolveImageAccess matches decideImageAccess across every input combination", async () => {
  const viewers = [null, owner, ownerAdmin, admin, member]
  const images = [privateImage, publicImage]
  const shareTokens = [null, "share-token"]
  const shareLinks = [
    null,
    { fileId: 999, allowGuests: false },
    { fileId: 999, allowGuests: true },
    { fileId: 42, allowGuests: false },
    { fileId: 42, allowGuests: true },
  ]

  for (const viewer of viewers) {
    for (const image of images) {
      for (const shareToken of shareTokens) {
        for (const shareLink of shareLinks) {
          for (const hasGrant of [false, true]) {
            for (const guestViewingAllowed of [false, true]) {
              const matchingLink =
                shareToken && shareLink?.fileId === image.id ? shareLink : null

              const expected = decideImageAccess(viewer, image, {
                guestViewingAllowed,
                hasGrant: viewer ? hasGrant : false,
                shareLink: matchingLink,
              })

              const { calls, deps } = createSpyDeps({
                guestViewingAllowed,
                hasGrant,
                shareLink,
              })

              const actual = await resolveImageAccess(viewer, image, deps, {
                shareToken,
              })

              assert.deepEqual(actual, expected)

              // Verify exact short-circuit query invariants for every combination
              if (viewer) {
                assert.equal(calls.isGuestViewingAllowed, 0)
                const needsGrantCheck =
                  viewer.id !== image.ownerId &&
                  !viewer.isAdmin &&
                  !image.publicVisibility
                assert.equal(calls.hasImageGrant, needsGrantCheck ? 1 : 0)
                assert.equal(
                  calls.findShareLink,
                  needsGrantCheck && !hasGrant && shareToken ? 1 : 0,
                )
              } else {
                assert.equal(calls.hasImageGrant, 0)
                assert.equal(calls.findShareLink, shareToken ? 1 : 0)
                const needsGuestSetting =
                  !matchingLink?.allowGuests && image.publicVisibility
                assert.equal(
                  calls.isGuestViewingAllowed,
                  needsGuestSetting ? 1 : 0,
                )
              }
            }
          }
        }
      }
    }
  }
})

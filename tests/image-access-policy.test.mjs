import assert from "node:assert/strict"
import test from "node:test"

import { decideImageAccess } from "../src/server/image-access-policy.ts"

const owner = { id: "owner", isAdmin: false }
const member = { id: "member", isAdmin: false }
const admin = { id: "admin", isAdmin: true }
const privateImage = { ownerId: "owner", publicVisibility: false }
const publicImage = { ownerId: "owner", publicVisibility: true }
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

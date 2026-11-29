import assert from "node:assert/strict"
import test from "node:test"

import {
  applyHeart,
  describeHearts,
  formatHeartCount,
  setHeartInputSchema,
} from "../src/lib/hearts.ts"

test("applying a heart adds or removes exactly one heart", () => {
  assert.deepEqual(applyHeart({ count: 2, hearted: false }, true), {
    count: 3,
    hearted: true,
  })
  assert.deepEqual(applyHeart({ count: 3, hearted: true }, false), {
    count: 2,
    hearted: false,
  })
})

test("applying the current heart state is a no-op", () => {
  const hearted = { count: 4, hearted: true }
  assert.equal(applyHeart(hearted, true), hearted)
  const notHearted = { count: 4, hearted: false }
  assert.equal(applyHeart(notHearted, false), notHearted)
})

test("repeated explicit updates converge instead of flip-flopping", () => {
  let state = { count: 0, hearted: false }
  for (const hearted of [true, true, false, false, true]) {
    state = applyHeart(state, hearted)
  }
  assert.deepEqual(state, { count: 1, hearted: true })
})

test("heart counts never go negative", () => {
  assert.deepEqual(applyHeart({ count: 0, hearted: true }, false), {
    count: 0,
    hearted: false,
  })
  assert.equal(formatHeartCount(-3), "0")
})

test("heart counts are compact and described with plurals", () => {
  assert.equal(formatHeartCount(7), "7")
  assert.equal(formatHeartCount(1234), "1.2K")
  assert.equal(formatHeartCount(2_000_000), "2M")
  assert.equal(describeHearts(0), "0 hearts")
  assert.equal(describeHearts(1), "1 heart")
  assert.equal(describeHearts(5), "5 hearts")
})

test("heart input requires an image id and an explicit state", () => {
  assert.equal(
    setHeartInputSchema.safeParse({ id: 1, hearted: true }).success,
    true,
  )
  assert.equal(
    setHeartInputSchema.safeParse({ id: 1, hearted: false, shareToken: "abc" })
      .success,
    true,
  )
  for (const input of [
    { id: 1 },
    { id: "1", hearted: true },
    { id: 0, hearted: true },
    { id: 1.5, hearted: true },
    { id: 1, hearted: "true" },
    { id: 1, hearted: true, shareToken: "" },
    { id: 1, hearted: true, shareToken: "x".repeat(65) },
    null,
  ]) {
    assert.equal(setHeartInputSchema.safeParse(input).success, false)
  }
})

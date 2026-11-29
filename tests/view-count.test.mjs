import assert from "node:assert/strict"
import test from "node:test"

import {
  claimView,
  createMemoryStorage,
  describeViewCount,
  parseImageId,
  releaseView,
  viewedStorageKey,
} from "../src/lib/view-count.ts"

test("view counts use compact labels with exact tooltips", () => {
  assert.deepEqual(describeViewCount(0), {
    short: "0",
    unit: "views",
    label: "0 views",
    title: "0 views",
  })
  assert.deepEqual(describeViewCount(1), {
    short: "1",
    unit: "view",
    label: "1 view",
    title: "1 view",
  })
  assert.equal(describeViewCount(999).label, "999 views")
  assert.deepEqual(describeViewCount(1234), {
    short: "1.2K",
    unit: "views",
    label: "1.2K views",
    title: "1,234 views",
  })
  assert.equal(describeViewCount(1_500_000).label, "1.5M views")
})

test("only positive integer image ids are accepted", () => {
  assert.equal(parseImageId(42), 42)
  for (const value of [0, -1, 1.5, NaN, Infinity, 2 ** 31, "42", null]) {
    assert.equal(parseImageId(value), null)
  }
})

test("a view is claimed once per storage and can be released", () => {
  const storage = createMemoryStorage()
  assert.equal(claimView(storage, 7), true)
  assert.equal(claimView(storage, 7), false)
  assert.equal(claimView(storage, 8), true)
  assert.equal(storage.getItem(viewedStorageKey(7)), "1")

  releaseView(storage, 7)
  assert.equal(claimView(storage, 7), true)
})

test("unavailable storage falls back to counting the view", () => {
  const broken = {
    getItem: () => {
      throw new Error("denied")
    },
    setItem: () => {
      throw new Error("denied")
    },
    removeItem: () => {
      throw new Error("denied")
    },
  }
  assert.equal(claimView(broken, 1), true)
  assert.doesNotThrow(() => releaseView(broken, 1))
})

import assert from "node:assert/strict"
import test from "node:test"

import {
  safeReturnPath,
  signInPath,
  withReturnPath,
} from "../src/lib/return-path.ts"

test("relative same-site paths are kept", () => {
  assert.equal(safeReturnPath("/"), "/")
  assert.equal(safeReturnPath("/s/abc_DEF-123"), "/s/abc_DEF-123")
  assert.equal(safeReturnPath("/walls/1?share=x#top"), "/walls/1?share=x#top")
  assert.equal(safeReturnPath("/walls/1/remix"), "/walls/1/remix")
})

test("external, protocol-relative and malformed targets fall back", () => {
  for (const value of [
    undefined,
    null,
    42,
    ["/walls/1"],
    "",
    "walls/1",
    "https://evil.example/",
    "javascript:alert(1)",
    "//evil.example",
    "///evil.example",
    "/\\evil.example",
    "\\\\evil.example",
    "/walls\\..\\..",
    "/\tevil",
    "/walls/1\nLocation: https://evil.example",
    `/${"a".repeat(3000)}`,
  ]) {
    assert.equal(safeReturnPath(value), "/", JSON.stringify(value))
  }
  assert.equal(safeReturnPath("//evil.example", "/home"), "/home")
})

test("return paths are appended to auth links only when needed", () => {
  assert.equal(withReturnPath("/signin", "/"), "/signin")
  assert.equal(withReturnPath("/signin", "//evil.example"), "/signin")
  assert.equal(
    withReturnPath("/signin/otp?email=a%40b.c", "/s/tok"),
    "/signin/otp?email=a%40b.c&next=%2Fs%2Ftok",
  )
  assert.equal(
    signInPath("/walls/1?share=tok"),
    "/signin?next=%2Fwalls%2F1%3Fshare%3Dtok",
  )
})

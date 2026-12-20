import assert from "node:assert/strict"
import test from "node:test"

import {
  GENERIC_SIGN_IN_ERROR_MESSAGE,
  MAX_SIGN_IN_ERROR_CODE_LENGTH,
  REPORT_ISSUE_URL,
  resolveSignInError,
  sanitizeSignInErrorCode,
} from "../src/lib/sign-in-error.ts"

test("report issue URL points to the Walls GitHub issue tracker", () => {
  assert.equal(
    REPORT_ISSUE_URL,
    "https://github.com/cranklabs/walls/issues/new",
  )
})

test("empty or missing error parameters resolve to null", () => {
  for (const input of [undefined, null, "", "   ", "\t\n"]) {
    assert.equal(sanitizeSignInErrorCode(input), null, JSON.stringify(input))
    assert.equal(resolveSignInError(input), null, JSON.stringify(input))
  }
})

test("expected user-actionable sign-in errors omit the report link", () => {
  const cases = [
    [
      "blocked",
      "Your account has been blocked. Contact an administrator for assistance.",
    ],
    [
      "email_not_found",
      "Discord sign-in requires a verified email address and permission to access Walls. Check your Discord account or contact an administrator.",
    ],
    ["access_denied", "Discord sign-in was cancelled. You can try again."],
    [
      "account_not_linked",
      "This Discord account could not be linked. Use the same verified email address as your Walls account.",
    ],
    [
      "state_not_found",
      "Your sign-in session expired or became invalid. Please try signing in again.",
    ],
  ]

  for (const [code, expectedMessage] of cases) {
    assert.deepEqual(resolveSignInError(code), {
      message: expectedMessage,
      sanitizedCode: code,
      showReportLink: false,
    })
  }
})

test("server-side sign-in failures include sanitized code and report link", () => {
  const cases = [
    [
      "unable_to_link_account",
      "This Discord account could not be linked. Contact an administrator for assistance.",
    ],
    [
      "unable_to_create_user",
      "Sign-up could not be completed. Check that you have an invitation if one is required.",
    ],
    [
      "unable_to_create_session",
      "Sign-in could not be completed. Contact an administrator if this continues.",
    ],
  ]

  for (const [code, expectedMessage] of cases) {
    assert.deepEqual(resolveSignInError(code), {
      message: expectedMessage,
      sanitizedCode: code,
      showReportLink: true,
    })
  }
})

test("known error codes are matched case-insensitively after trimming spaces", () => {
  assert.deepEqual(resolveSignInError("  STATE_NOT_FOUND  "), {
    message:
      "Your sign-in session expired or became invalid. Please try signing in again.",
    sanitizedCode: "STATE_NOT_FOUND",
    showReportLink: false,
  })
  assert.deepEqual(resolveSignInError("Unable_To_Create_Session"), {
    message:
      "Sign-in could not be completed. Contact an administrator if this continues.",
    sanitizedCode: "Unable_To_Create_Session",
    showReportLink: true,
  })
})

test("unknown safe error codes fall back to the generic message with code and report link", () => {
  for (const code of [
    "oauth_callback_failed",
    "OAuthError-500",
    "a".repeat(MAX_SIGN_IN_ERROR_CODE_LENGTH),
    "constructor",
    "toString",
    "__proto__",
  ]) {
    assert.deepEqual(resolveSignInError(code), {
      message: GENERIC_SIGN_IN_ERROR_MESSAGE,
      sanitizedCode: code,
      showReportLink: true,
    })
  }
})

test("spoofing, injection, control-char, and overlong values omit the error code badge", () => {
  const unsafeInputs = [
    "Visit evil.com to verify",
    "<script>alert(1)</script>",
    "https://evil.example/login",
    "error\ninjected_line",
    "error\r\ninjected",
    "state_not_found\n",
    "bad\u0000code",
    "error\tcode",
    "code with spaces",
    "error.code",
    "error:code",
    "error/code",
    "error?next=/evil",
    "a".repeat(MAX_SIGN_IN_ERROR_CODE_LENGTH + 1),
  ]

  for (const input of unsafeInputs) {
    assert.equal(sanitizeSignInErrorCode(input), null, JSON.stringify(input))
    assert.deepEqual(
      resolveSignInError(input),
      {
        message: GENERIC_SIGN_IN_ERROR_MESSAGE,
        sanitizedCode: null,
        showReportLink: true,
      },
      JSON.stringify(input),
    )
  }
})

export const REPORT_ISSUE_URL = "https://github.com/cranklabs/walls/issues/new"
export const MAX_SIGN_IN_ERROR_CODE_LENGTH = 64
export const GENERIC_SIGN_IN_ERROR_MESSAGE =
  "Sign-in could not be completed. Please try again."

const CONTROL_CHAR_PATTERN = /[\u0000-\u001f\u007f]/
const SAFE_ERROR_CODE_PATTERN = /^[A-Za-z0-9_-]+$/

export type ResolvedSignInError = {
  message: string
  sanitizedCode: string | null
  showReportLink: boolean
}

type KnownSignInError = {
  message: string
  showReportLink: boolean
}

const KNOWN_SIGN_IN_ERRORS: Record<string, KnownSignInError> = {
  blocked: {
    message:
      "Your account has been blocked. Contact an administrator for assistance.",
    showReportLink: false,
  },
  email_not_found: {
    message:
      "Discord sign-in requires a verified email address and permission to access Walls. Check your Discord account or contact an administrator.",
    showReportLink: false,
  },
  access_denied: {
    message: "Discord sign-in was cancelled. You can try again.",
    showReportLink: false,
  },
  account_not_linked: {
    message:
      "This Discord account could not be linked. Use the same verified email address as your Walls account.",
    showReportLink: false,
  },
  state_not_found: {
    message:
      "Your sign-in session expired or became invalid. Please try signing in again.",
    showReportLink: false,
  },
  unable_to_link_account: {
    message:
      "This Discord account could not be linked. Contact an administrator for assistance.",
    showReportLink: true,
  },
  unable_to_create_user: {
    message:
      "Sign-up could not be completed. Check that you have an invitation if one is required.",
    showReportLink: true,
  },
  unable_to_create_session: {
    message:
      "Sign-in could not be completed. Contact an administrator if this continues.",
    showReportLink: true,
  },
}

/**
 * Returns a trimmed sign-in error code only when it consists strictly of
 * `[A-Za-z0-9_-]` characters, contains no control characters, and stays within
 * `MAX_SIGN_IN_ERROR_CODE_LENGTH`. Rejects arbitrary user-controlled text so
 * crafted `?error=` query values cannot be reflected back on the sign-in page.
 */
export function sanitizeSignInErrorCode(
  error: string | null | undefined,
): string | null {
  if (typeof error !== "string") return null
  if (CONTROL_CHAR_PATTERN.test(error)) return null

  const trimmed = error.trim()
  if (trimmed.length === 0 || trimmed.length > MAX_SIGN_IN_ERROR_CODE_LENGTH) {
    return null
  }
  if (!SAFE_ERROR_CODE_PATTERN.test(trimmed)) return null

  return trimmed
}

/**
 * Resolves a sign-in `?error=` query parameter into a user-facing message,
 * an optional sanitized error code badge value, and whether to display the
 * issue-reporting link.
 */
export function resolveSignInError(
  error: string | null | undefined,
): ResolvedSignInError | null {
  if (typeof error !== "string" || error.trim().length === 0) return null

  const sanitizedCode = sanitizeSignInErrorCode(error)
  if (sanitizedCode !== null) {
    const key = sanitizedCode.toLowerCase()
    const known = Object.hasOwn(KNOWN_SIGN_IN_ERRORS, key)
      ? KNOWN_SIGN_IN_ERRORS[key]
      : undefined
    if (known) {
      return {
        message: known.message,
        sanitizedCode,
        showReportLink: known.showReportLink,
      }
    }
  }

  return {
    message: GENERIC_SIGN_IN_ERROR_MESSAGE,
    sanitizedCode,
    showReportLink: true,
  }
}

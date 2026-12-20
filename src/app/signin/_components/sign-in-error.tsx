import { REPORT_ISSUE_URL, resolveSignInError } from "@/lib/sign-in-error"

export function SignInError({ error }: { error?: string }) {
  const resolved = resolveSignInError(error)
  if (!resolved) return null

  return (
    <div
      role="alert"
      className="flex w-full max-w-72 flex-col items-center gap-2 rounded-md border border-red-200 bg-red-50 px-4 py-3 text-center text-sm text-red-600 dark:border-red-900 dark:bg-red-950 dark:text-red-400"
    >
      <p>{resolved.message}</p>
      {resolved.showReportLink && (
        <div className="flex flex-col items-center gap-1.5 text-xs">
          {resolved.sanitizedCode && (
            <p className="text-red-600/90 dark:text-red-400/90">
              Error code:{" "}
              <code className="break-all rounded bg-red-100 px-1.5 py-0.5 font-mono text-[11px] text-red-700 dark:bg-red-900/60 dark:text-red-300">
                {resolved.sanitizedCode}
              </code>
            </p>
          )}
          <p>
            If this keeps happening,{" "}
            <a
              href={REPORT_ISSUE_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="font-medium underline underline-offset-4 hover:text-red-800 dark:hover:text-red-300"
            >
              report an issue
            </a>
            .
          </p>
        </div>
      )}
    </div>
  )
}

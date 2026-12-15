"use server"

import { randomUUID } from "node:crypto"

import { getSession } from "../auth"
import {
  DEFAULT_MAX_BYTES,
  DEFAULT_MAX_REDIRECTS,
  DEFAULT_TIMEOUT_MS,
  fetchSafeUrl,
  UrlFetchError,
} from "../url-fetch"
import { uploadFile } from "./uploadFile"

export async function uploadFileUsingUrl(url: string) {
  const session = await getSession()
  if (!session || session.user.blocked) {
    return {
      status: "error" as const,
      message: "Unauthorized",
    }
  }

  try {
    const fetched = await fetchSafeUrl(url, {
      maxBytes: DEFAULT_MAX_BYTES,
      timeoutMs: DEFAULT_TIMEOUT_MS,
      maxRedirects: DEFAULT_MAX_REDIRECTS,
    })

    const pathSegment = fetched.finalUrl.pathname
      .split("/")
      .filter(Boolean)
      .pop()
    const filename = pathSegment ?? `file-${randomUUID()}`

    const file = new File([new Uint8Array(fetched.buffer)], filename, {
      type: fetched.contentType,
    })
    const resp = await uploadFile(file)
    if (resp.status === "success") {
      return {
        status: "success" as const,
        message: `Uploaded ${file.name}`,
      }
    }
    return resp
  } catch (err) {
    if (err instanceof UrlFetchError) {
      return {
        status: "error" as const,
        message: err.message,
      }
    }
    console.error("Failed to upload file from URL", err)
  }
  return {
    status: "error" as const,
    message: "Failed to upload file",
  }
}

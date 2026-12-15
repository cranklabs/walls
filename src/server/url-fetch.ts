import dns from "node:dns"
import http from "node:http"
import https from "node:https"
import net from "node:net"

export const DEFAULT_MAX_BYTES = 100 * 1024 * 1024
export const DEFAULT_TIMEOUT_MS = 15_000
export const DEFAULT_MAX_REDIRECTS = 5

const REDIRECT_STATUS_CODES = new Set([301, 302, 303, 307, 308])

export type UrlFetchErrorCode =
  | "INVALID_URL"
  | "BLOCKED_HOST"
  | "TOO_MANY_REDIRECTS"
  | "TIMEOUT"
  | "TOO_LARGE"
  | "INVALID_CONTENT_TYPE"
  | "UPSTREAM_ERROR"
  | "NETWORK_ERROR"

export class UrlFetchError extends Error {
  readonly code: UrlFetchErrorCode

  constructor(code: UrlFetchErrorCode, message: string) {
    super(message)
    this.name = "UrlFetchError"
    this.code = code
  }
}

export interface LookupAddress {
  address: string
  family: number
}

export type LookupFunction = (
  hostname: string,
  options: { all: true; verbatim: true },
) => Promise<LookupAddress[]>

export interface UrlFetchDeps {
  lookup?: LookupFunction
  httpRequest?: typeof http.request
  httpsRequest?: typeof https.request
}

export interface FetchSafeUrlOptions {
  maxBytes?: number
  timeoutMs?: number
  maxRedirects?: number
  deps?: UrlFetchDeps
}

export interface SafeUrlFetchResult {
  buffer: Buffer
  contentType: string
  finalUrl: URL
}

interface Ipv4Cidr {
  base: number
  prefix: number
}

interface Ipv6Cidr {
  base: bigint
  prefix: number
}

function parseIpv4ToInt(ip: string): number | null {
  const parts = ip.split(".")
  if (parts.length !== 4) return null

  let result = 0
  for (const part of parts) {
    if (!/^(0|[1-9]\d{0,2})$/.test(part)) return null
    const octet = Number(part)
    if (octet < 0 || octet > 255) return null
    result = ((result << 8) | octet) >>> 0
  }
  return result
}

function ipv4Cidr(cidr: string): Ipv4Cidr {
  const [ipPart, prefixPart] = cidr.split("/")
  const base = ipPart ? parseIpv4ToInt(ipPart) : null
  const prefix = Number(prefixPart)
  if (base === null || !Number.isInteger(prefix) || prefix < 0 || prefix > 32) {
    throw new Error(`Invalid IPv4 CIDR: ${cidr}`)
  }
  return { base, prefix }
}

function matchesIpv4Cidr(ipInt: number, cidr: Ipv4Cidr): boolean {
  const mask = cidr.prefix === 0 ? 0 : (~0 << (32 - cidr.prefix)) >>> 0
  return (ipInt & mask) === (cidr.base & mask)
}

// Non-global / special-purpose IPv4 ranges per RFC 6890 & IANA IPv4 registry.
const BLOCKED_IPV4_CIDRS: readonly Ipv4Cidr[] = [
  ipv4Cidr("0.0.0.0/8"), // Unspecified / "this network"
  ipv4Cidr("10.0.0.0/8"), // RFC 1918 private
  ipv4Cidr("100.64.0.0/10"), // RFC 6598 shared / CGNAT
  ipv4Cidr("127.0.0.0/8"), // Loopback
  ipv4Cidr("169.254.0.0/16"), // Link-local / cloud metadata
  ipv4Cidr("172.16.0.0/12"), // RFC 1918 private
  ipv4Cidr("192.0.0.0/24"), // IETF protocol assignments
  ipv4Cidr("192.0.2.0/24"), // Documentation TEST-NET-1
  ipv4Cidr("192.88.99.0/24"), // Deprecated 6to4 relay anycast
  ipv4Cidr("192.168.0.0/16"), // RFC 1918 private
  ipv4Cidr("198.18.0.0/15"), // Benchmarking
  ipv4Cidr("198.51.100.0/24"), // Documentation TEST-NET-2
  ipv4Cidr("203.0.113.0/24"), // Documentation TEST-NET-3
  ipv4Cidr("224.0.0.0/4"), // Multicast
  ipv4Cidr("240.0.0.0/4"), // Reserved & limited broadcast (255.255.255.255)
]

function parseIpv6ToBigInt(rawIp: string): bigint | null {
  let ip = rawIp
  if (ip.includes(".")) {
    const lastColon = ip.lastIndexOf(":")
    if (lastColon === -1) return null
    const ipv4Int = parseIpv4ToInt(ip.slice(lastColon + 1))
    if (ipv4Int === null) return null
    const high = ((ipv4Int >>> 16) & 0xffff).toString(16)
    const low = (ipv4Int & 0xffff).toString(16)
    ip = `${ip.slice(0, lastColon + 1)}${high}:${low}`
  }

  const halves = ip.split("::")
  if (halves.length > 2) return null

  let groups: string[]
  if (halves.length === 2) {
    const leftStr = halves[0] ?? ""
    const rightStr = halves[1] ?? ""
    const left = leftStr === "" ? [] : leftStr.split(":")
    const right = rightStr === "" ? [] : rightStr.split(":")
    const missing = 8 - left.length - right.length
    if (missing < 1) return null
    groups = [...left, ...Array<string>(missing).fill("0"), ...right]
  } else {
    groups = ip.split(":")
    if (groups.length !== 8) return null
  }

  let value = 0n
  for (const group of groups) {
    if (!/^[0-9a-fA-F]{1,4}$/.test(group)) return null
    value = (value << 16n) | BigInt(Number.parseInt(group, 16))
  }
  return value
}

function ipv6Cidr(cidr: string): Ipv6Cidr {
  const [ipPart, prefixPart] = cidr.split("/")
  const base = ipPart ? parseIpv6ToBigInt(ipPart) : null
  const prefix = Number(prefixPart)
  if (
    base === null ||
    !Number.isInteger(prefix) ||
    prefix < 0 ||
    prefix > 128
  ) {
    throw new Error(`Invalid IPv6 CIDR: ${cidr}`)
  }
  return { base, prefix }
}

function matchesIpv6Cidr(ipBigInt: bigint, cidr: Ipv6Cidr): boolean {
  if (cidr.prefix === 0) return true
  const shift = BigInt(128 - cidr.prefix)
  return ipBigInt >> shift === cidr.base >> shift
}

// Only 2000::/3 is allocated for IPv6 Global Unicast. Everything outside it
// (::, ::1, ::ffff:0:0/96, 64:ff9b::/96, 100::/64, fc00::/7, fe80::/10,
// fec0::/10, ff00::/8, and unassigned space) is non-public/reserved.
const IPV6_GLOBAL_UNICAST = ipv6Cidr("2000::/3")

// Non-global / special-purpose ranges inside 2000::/3.
const BLOCKED_IPV6_GLOBAL_SUB_CIDRS: readonly Ipv6Cidr[] = [
  ipv6Cidr("2001::/23"), // IETF protocol assignments (Teredo, benchmarking, ORCHID)
  ipv6Cidr("2001:db8::/32"), // Documentation (RFC 3849)
  ipv6Cidr("2002::/16"), // 6to4 transition (can embed private IPv4)
  ipv6Cidr("3fff::/20"), // Documentation (RFC 9637)
]

/**
 * Returns true if the given IP string is private, loopback, link-local, CGNAT,
 * multicast, unspecified, unique-local, documentation, reserved, or unparseable.
 * Accepts IPv4, IPv6, bracketed IPv6, and IPv4-mapped IPv6 literals.
 */
export function isPrivateOrReservedIp(rawIp: string): boolean {
  if (typeof rawIp !== "string" || rawIp.length === 0) return true

  const trimmed = rawIp.trim()
  const unwrapped =
    trimmed.startsWith("[") && trimmed.endsWith("]")
      ? trimmed.slice(1, -1)
      : trimmed

  // Reject zone-scoped addresses (e.g., fe80::1%eth0) and empty values.
  if (unwrapped.length === 0 || unwrapped.includes("%")) return true

  const version = net.isIP(unwrapped)
  if (version === 4) {
    const ipInt = parseIpv4ToInt(unwrapped)
    if (ipInt === null) return true
    return BLOCKED_IPV4_CIDRS.some((cidr) => matchesIpv4Cidr(ipInt, cidr))
  }

  if (version === 6) {
    const ipBigInt = parseIpv6ToBigInt(unwrapped)
    if (ipBigInt === null) return true
    if (!matchesIpv6Cidr(ipBigInt, IPV6_GLOBAL_UNICAST)) return true
    return BLOCKED_IPV6_GLOBAL_SUB_CIDRS.some((cidr) =>
      matchesIpv6Cidr(ipBigInt, cidr),
    )
  }

  // Fail closed on unrecognized IP syntax.
  return true
}

function unwrapHostname(hostname: string): string {
  return hostname.startsWith("[") && hostname.endsWith("]")
    ? hostname.slice(1, -1)
    : hostname
}

function hasControlCharacter(value: string): boolean {
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i)
    if (code <= 0x1f || code === 0x7f) return true
  }
  return false
}

/**
 * Parses and validates a caller-supplied URL:
 * - Only http: and https: schemes are permitted.
 * - Embedded username/password credentials are rejected.
 */
export function parseAndValidateUrl(rawUrl: string): URL {
  if (typeof rawUrl !== "string") {
    throw new UrlFetchError("INVALID_URL", "Invalid URL")
  }

  const trimmed = rawUrl.trim()
  if (trimmed.length === 0 || hasControlCharacter(trimmed)) {
    throw new UrlFetchError("INVALID_URL", "Invalid URL")
  }

  let parsed: URL
  try {
    parsed = new URL(trimmed)
  } catch {
    throw new UrlFetchError("INVALID_URL", "Invalid URL")
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new UrlFetchError("INVALID_URL", "URL must use http or https")
  }

  if (parsed.username !== "" || parsed.password !== "") {
    throw new UrlFetchError("INVALID_URL", "URL must not include credentials")
  }

  if (parsed.hostname.length === 0) {
    throw new UrlFetchError("INVALID_URL", "Invalid URL")
  }

  return parsed
}

function defaultLookup(
  hostname: string,
  options: { all: true; verbatim: true },
): Promise<LookupAddress[]> {
  return dns.promises.lookup(hostname, options)
}

function sizeLimitMessage(maxBytes: number): string {
  const megabytes = maxBytes / (1024 * 1024)
  const label = Number.isInteger(megabytes)
    ? `${megabytes}MB`
    : `${maxBytes} bytes`
  return `File exceeds size limit (${label})`
}

function firstHeaderValue(
  rawHeader: string | string[] | undefined,
): string | undefined {
  return Array.isArray(rawHeader) ? rawHeader[0] : rawHeader
}

function normalizeImageContentType(
  rawHeader: string | string[] | undefined,
): string {
  const headerValue = firstHeaderValue(rawHeader)
  if (!headerValue) return ""

  const mimeType = headerValue.split(";")[0]?.trim().toLowerCase() ?? ""
  if (mimeType.length === 0) return ""

  if (!mimeType.startsWith("image/") || mimeType.length <= "image/".length) {
    throw new UrlFetchError(
      "INVALID_CONTENT_TYPE",
      "URL did not return an image",
    )
  }

  return mimeType
}

async function withTimeout<T>(
  promise: Promise<T>,
  remainingMs: number,
): Promise<T> {
  if (remainingMs <= 0) {
    throw new UrlFetchError("TIMEOUT", "Request timed out")
  }

  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          reject(new UrlFetchError("TIMEOUT", "Request timed out"))
        }, remainingMs)
      }),
    ])
  } finally {
    if (timer !== undefined) clearTimeout(timer)
  }
}

async function resolveAndValidateHost(
  url: URL,
  lookup: LookupFunction,
  deadline: number,
): Promise<LookupAddress> {
  const bareHost = unwrapHostname(url.hostname)

  if (bareHost.includes("%")) {
    throw new UrlFetchError("BLOCKED_HOST", "URL host is not allowed")
  }

  const literalFamily = net.isIP(bareHost)
  if (literalFamily === 4 || literalFamily === 6) {
    if (isPrivateOrReservedIp(bareHost)) {
      throw new UrlFetchError("BLOCKED_HOST", "URL host is not allowed")
    }
    return { address: bareHost, family: literalFamily }
  }

  const normalizedName = bareHost.replace(/\.+$/, "").toLowerCase()
  if (normalizedName === "localhost" || normalizedName.endsWith(".localhost")) {
    throw new UrlFetchError("BLOCKED_HOST", "URL host is not allowed")
  }

  let records: LookupAddress[]
  try {
    records = await withTimeout(
      lookup(bareHost, { all: true, verbatim: true }),
      deadline - Date.now(),
    )
  } catch (err) {
    if (err instanceof UrlFetchError) throw err
    throw new UrlFetchError("NETWORK_ERROR", "Failed to fetch file from URL")
  }

  if (!Array.isArray(records) || records.length === 0) {
    throw new UrlFetchError("NETWORK_ERROR", "Failed to fetch file from URL")
  }

  for (const record of records) {
    if (
      (record.family !== 4 && record.family !== 6) ||
      isPrivateOrReservedIp(record.address)
    ) {
      throw new UrlFetchError("BLOCKED_HOST", "URL host is not allowed")
    }
  }

  const primary = records[0]
  if (!primary) {
    throw new UrlFetchError("NETWORK_ERROR", "Failed to fetch file from URL")
  }

  return primary
}

type HopResult =
  | { kind: "redirect"; location: string }
  | { kind: "response"; buffer: Buffer; contentType: string }

function performPinnedRequest(
  url: URL,
  pinned: LookupAddress,
  maxBytes: number,
  deadline: number,
  deps: UrlFetchDeps,
): Promise<HopResult> {
  const remainingMs = deadline - Date.now()
  if (remainingMs <= 0) {
    return Promise.reject(new UrlFetchError("TIMEOUT", "Request timed out"))
  }

  const bareHost = unwrapHostname(url.hostname)
  const isHttps = url.protocol === "https:"
  const requestFn = isHttps
    ? (deps.httpsRequest ?? https.request)
    : (deps.httpRequest ?? http.request)

  const pinnedLookup: NonNullable<http.RequestOptions["lookup"]> = (
    _hostname,
    options,
    callback,
  ) => {
    if (typeof options === "function") {
      const cb = options as unknown as (
        err: NodeJS.ErrnoException | null,
        address: string,
        family: number,
      ) => void
      cb(null, pinned.address, pinned.family)
      return
    }
    if (options.all) {
      const cb = callback as unknown as (
        err: NodeJS.ErrnoException | null,
        addresses: dns.LookupAddress[],
      ) => void
      cb(null, [{ address: pinned.address, family: pinned.family }])
      return
    }
    callback(null, pinned.address, pinned.family)
  }

  const port = url.port ? Number.parseInt(url.port, 10) : isHttps ? 443 : 80

  const baseOptions: http.RequestOptions = {
    protocol: url.protocol,
    hostname: bareHost,
    port,
    path: `${url.pathname}${url.search}`,
    method: "GET",
    agent: false,
    lookup: pinnedLookup,
    headers: {
      host: url.host,
      accept: "image/*,*/*;q=0.8",
      "accept-encoding": "identity",
      "user-agent": "walls-url-fetcher/1.0",
    },
  }

  const requestOptions: https.RequestOptions = isHttps
    ? {
        ...baseOptions,
        servername: net.isIP(bareHost) ? undefined : bareHost,
      }
    : baseOptions

  return new Promise<HopResult>((resolve, reject) => {
    let settled = false
    let activeRes: http.IncomingMessage | undefined
    let req: http.ClientRequest | undefined

    const finishResolve = (result: HopResult) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolve(result)
    }

    const finishReject = (error: UrlFetchError) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      activeRes?.destroy()
      req?.destroy()
      reject(error)
    }

    const timer = setTimeout(() => {
      finishReject(new UrlFetchError("TIMEOUT", "Request timed out"))
    }, remainingMs)

    try {
      req = requestFn(requestOptions, (res) => {
        activeRes = res
        res.on("error", () => {
          finishReject(
            new UrlFetchError("NETWORK_ERROR", "Failed to fetch file from URL"),
          )
        })

        const statusCode = res.statusCode ?? 0

        if (REDIRECT_STATUS_CODES.has(statusCode)) {
          const location = firstHeaderValue(res.headers.location)
          res.destroy()
          if (!location) {
            finishReject(
              new UrlFetchError(
                "UPSTREAM_ERROR",
                "Failed to fetch file from URL",
              ),
            )
            return
          }
          finishResolve({ kind: "redirect", location })
          return
        }

        if (statusCode < 200 || statusCode >= 300) {
          res.destroy()
          finishReject(
            new UrlFetchError(
              "UPSTREAM_ERROR",
              "Failed to fetch file from URL",
            ),
          )
          return
        }

        let contentType: string
        try {
          contentType = normalizeImageContentType(res.headers["content-type"])
        } catch (err) {
          res.destroy()
          finishReject(
            err instanceof UrlFetchError
              ? err
              : new UrlFetchError(
                  "INVALID_CONTENT_TYPE",
                  "URL did not return an image",
                ),
          )
          return
        }

        const lengthHeader = firstHeaderValue(res.headers["content-length"])
        if (lengthHeader !== undefined && /^\d+$/.test(lengthHeader.trim())) {
          const declaredLength = Number(lengthHeader.trim())
          if (Number.isFinite(declaredLength) && declaredLength > maxBytes) {
            res.destroy()
            finishReject(
              new UrlFetchError("TOO_LARGE", sizeLimitMessage(maxBytes)),
            )
            return
          }
        }

        const chunks: Buffer[] = []
        let totalBytes = 0

        res.on("data", (chunk: Buffer | string) => {
          if (settled) return
          const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
          totalBytes += buf.byteLength
          if (totalBytes > maxBytes) {
            chunks.length = 0
            finishReject(
              new UrlFetchError("TOO_LARGE", sizeLimitMessage(maxBytes)),
            )
            return
          }
          chunks.push(buf)
        })

        res.on("end", () => {
          if (settled) return
          if (!res.complete) {
            chunks.length = 0
            finishReject(
              new UrlFetchError(
                "NETWORK_ERROR",
                "Failed to fetch file from URL",
              ),
            )
            return
          }
          finishResolve({
            kind: "response",
            buffer: Buffer.concat(chunks, totalBytes),
            contentType,
          })
        })

        res.on("aborted", () => {
          chunks.length = 0
          finishReject(
            new UrlFetchError("NETWORK_ERROR", "Failed to fetch file from URL"),
          )
        })
      })

      req.on("error", () => {
        finishReject(
          new UrlFetchError("NETWORK_ERROR", "Failed to fetch file from URL"),
        )
      })

      req.end()
    } catch {
      finishReject(
        new UrlFetchError("NETWORK_ERROR", "Failed to fetch file from URL"),
      )
    }
  })
}

/**
 * Fetches an image from a caller-supplied URL with SSRF protection:
 * - Allows only http: and https: without embedded credentials.
 * - Resolves DNS and blocks all private, loopback, link-local, CGNAT,
 *   multicast, unspecified, unique-local, documentation, and reserved IPs.
 * - Pins the TCP connection to the pre-validated IP to prevent DNS rebinding
 *   while preserving TLS SNI and Host header.
 * - Follows redirects manually (up to maxRedirects), re-validating every hop.
 * - Enforces a strict total timeout and hard streaming byte limit.
 * - Validates Content-Type (requiring image/* when present).
 * - Sanitizes all errors into generic user-facing UrlFetchError messages.
 */
export async function fetchSafeUrl(
  rawUrl: string,
  options: FetchSafeUrlOptions = {},
): Promise<SafeUrlFetchResult> {
  const maxBytes = options.maxBytes ?? DEFAULT_MAX_BYTES
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS
  const maxRedirects = options.maxRedirects ?? DEFAULT_MAX_REDIRECTS
  const deps = options.deps ?? {}
  const lookup = deps.lookup ?? defaultLookup

  let currentUrl = parseAndValidateUrl(rawUrl)
  const deadline = Date.now() + timeoutMs

  for (let redirects = 0; ; redirects++) {
    const pinned = await resolveAndValidateHost(currentUrl, lookup, deadline)
    const hop = await performPinnedRequest(
      currentUrl,
      pinned,
      maxBytes,
      deadline,
      deps,
    )

    if (hop.kind === "response") {
      return {
        buffer: hop.buffer,
        contentType: hop.contentType,
        finalUrl: currentUrl,
      }
    }

    if (redirects >= maxRedirects) {
      throw new UrlFetchError("TOO_MANY_REDIRECTS", "Too many redirects")
    }

    let nextRawUrl: string
    try {
      nextRawUrl = new URL(hop.location, currentUrl).toString()
    } catch {
      throw new UrlFetchError("INVALID_URL", "Invalid URL")
    }

    currentUrl = parseAndValidateUrl(nextRawUrl)
  }
}

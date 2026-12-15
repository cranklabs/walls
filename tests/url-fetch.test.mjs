import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import http from "node:http"
import test from "node:test"

import {
  fetchSafeUrl,
  isPrivateOrReservedIp,
  parseAndValidateUrl,
  UrlFetchError,
} from "../src/server/url-fetch.ts"

/**
 * Starts a local HTTP test server on 127.0.0.1:0 and returns a helper that
 * routes fetchSafeUrl's outbound http.request calls to it while preserving the
 * real IP validation, pinned lookup, Host header, and redirect logic.
 */
async function startTestServer(handler) {
  const server = http.createServer(handler)
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve))
  const address = server.address()
  assert.ok(address && typeof address === "object")
  const { port } = address

  const capturedOptions = []

  const httpRequest = (options, callback) => {
    capturedOptions.push(options)
    return http.request(
      {
        ...options,
        hostname: "127.0.0.1",
        port,
        lookup: undefined,
      },
      callback,
    )
  }

  return {
    port,
    capturedOptions,
    httpRequest,
    close: () =>
      new Promise((resolve, reject) =>
        server.close((err) => (err ? reject(err) : resolve())),
      ),
  }
}

test("parseAndValidateUrl allows http/https and rejects unsafe schemes, credentials, and malformed URLs", () => {
  assert.equal(
    parseAndValidateUrl("https://cdn.example.com/wall.png?w=1080").href,
    "https://cdn.example.com/wall.png?w=1080",
  )
  assert.equal(
    parseAndValidateUrl("http://cdn.example.com:8080/wall.jpg").href,
    "http://cdn.example.com:8080/wall.jpg",
  )

  const badUrls = [
    "",
    "   ",
    "not-a-url",
    "file:///etc/passwd",
    "ftp://example.com/wall.png",
    "gopher://127.0.0.1:6379/_INFO",
    "data:image/png;base64,iVBORw0KGgo=",
    "javascript:alert(1)",
    "http://user:pass@example.com/wall.png",
    "https://user@example.com/wall.png",
    "https://:secret@example.com/wall.png",
    "https://example.com/wall.png\r\nX-Injected: 1",
    "https://example.com/\u0000wall.png",
  ]

  for (const bad of badUrls) {
    assert.throws(
      () => parseAndValidateUrl(bad),
      (err) => {
        assert.ok(
          err instanceof UrlFetchError,
          `expected UrlFetchError: ${bad}`,
        )
        assert.equal(err.code, "INVALID_URL")
        assert.ok(!err.message.includes("secret"))
        assert.ok(!err.message.includes("pass"))
        return true
      },
      `expected rejection for ${JSON.stringify(bad)}`,
    )
  }
})

test("isPrivateOrReservedIp blocks all private, loopback, link-local, CGNAT, multicast, documentation, and reserved IPv4 addresses", () => {
  const blockedIpv4 = [
    "0.0.0.0",
    "0.255.255.255",
    "10.0.0.0",
    "10.0.0.1",
    "10.255.255.255",
    "100.64.0.0",
    "100.64.0.1",
    "100.127.255.255",
    "127.0.0.1",
    "127.0.0.2",
    "127.255.255.254",
    "169.254.0.1",
    "169.254.169.254",
    "172.16.0.0",
    "172.16.0.1",
    "172.31.255.255",
    "192.0.0.1",
    "192.0.2.1",
    "192.88.99.1",
    "192.168.0.1",
    "192.168.255.254",
    "198.18.0.1",
    "198.19.255.255",
    "198.51.100.1",
    "203.0.113.1",
    "224.0.0.1",
    "239.255.255.255",
    "240.0.0.1",
    "255.255.255.255",
  ]

  for (const ip of blockedIpv4) {
    assert.equal(isPrivateOrReservedIp(ip), true, `expected blocked: ${ip}`)
  }
})

test("isPrivateOrReservedIp blocks IPv6, bracketed IPv6, zone-scoped, and IPv4-mapped IPv6 non-public addresses", () => {
  const blockedIpv6 = [
    "::",
    "[::]",
    "::1",
    "[::1]",
    "0000:0000:0000:0000:0000:0000:0000:0001",
    "::ffff:127.0.0.1",
    "[::ffff:127.0.0.1]",
    "::ffff:7f00:1",
    "::ffff:169.254.169.254",
    "::ffff:a9fe:a9fe",
    "::ffff:10.0.0.1",
    "::ffff:192.168.1.1",
    "::ffff:100.64.0.1",
    "::ffff:0.0.0.0",
    "::127.0.0.1",
    "64:ff9b::127.0.0.1",
    "100::1",
    "fc00::1",
    "fd12:3456:789a::1",
    "fe80::1",
    "[fe80::1]",
    "fe80::1%eth0",
    "fec0::1",
    "ff02::1",
    "ff05::2",
    "2001::1",
    "2001:2::1",
    "2001:db8::1",
    "2001:0db8:85a3::8a2e:0370:7334",
    "2002:7f00:0001::1",
    "3fff::1",
    "",
    "not-an-ip",
  ]

  for (const ip of blockedIpv6) {
    assert.equal(isPrivateOrReservedIp(ip), true, `expected blocked: ${ip}`)
  }
})

test("isPrivateOrReservedIp allows public IPv4 and global unicast IPv6 addresses", () => {
  const publicIps = [
    "1.1.1.1",
    "8.8.8.8",
    "93.184.216.34",
    "100.63.255.255",
    "100.128.0.0",
    "172.15.255.255",
    "172.32.0.0",
    "192.167.255.255",
    "192.169.0.0",
    "198.17.255.255",
    "198.20.0.0",
    "223.255.255.255",
    "2606:2800:220:1:248:1893:25c8:1946",
    "2606:4700:4700::1111",
    "[2606:4700:4700::1111]",
    "2001:4860:4860::8888",
  ]

  for (const ip of publicIps) {
    assert.equal(isPrivateOrReservedIp(ip), false, `expected public: ${ip}`)
  }
})

test("fetchSafeUrl rejects literal private IPs, obfuscated IPv4 literals, localhost, and mixed public+private DNS responses without making requests", async () => {
  let requestAttempted = false
  const noRequest = () => {
    requestAttempted = true
    throw new Error("should not attempt network request")
  }

  const blockedUrls = [
    "http://127.0.0.1/secret",
    "http://169.254.169.254/latest/meta-data/",
    "http://10.0.0.1/internal",
    "http://[::1]/secret",
    "http://[::ffff:127.0.0.1]/secret",
    "http://[::ffff:169.254.169.254]/latest/meta-data/",
    "http://2130706433/secret",
    "http://0x7f000001/secret",
    "http://0177.0.0.1/secret",
    "http://127.1/secret",
    "http://localhost/secret",
    "http://sub.localhost./secret",
  ]

  for (const url of blockedUrls) {
    await assert.rejects(
      fetchSafeUrl(url, {
        deps: {
          lookup: async () => [{ address: "93.184.216.34", family: 4 }],
          httpRequest: noRequest,
          httpsRequest: noRequest,
        },
      }),
      (err) => {
        assert.ok(err instanceof UrlFetchError)
        assert.equal(err.code, "BLOCKED_HOST")
        return true
      },
      `expected BLOCKED_HOST for ${url}`,
    )
  }

  // Hostname resolving to one public IP and one private IP must still be blocked.
  await assert.rejects(
    fetchSafeUrl("https://dual.example.com/wall.png", {
      deps: {
        lookup: async () => [
          { address: "93.184.216.34", family: 4 },
          { address: "10.0.0.5", family: 4 },
        ],
        httpRequest: noRequest,
        httpsRequest: noRequest,
      },
    }),
    (err) => err instanceof UrlFetchError && err.code === "BLOCKED_HOST",
  )

  assert.equal(requestAttempted, false)
})

test("fetchSafeUrl pins connections to the pre-validated IP while preserving Host header and TLS SNI", async () => {
  const payload = Buffer.from("fake-png-bytes")
  const receivedHosts = []
  const server = await startTestServer((req, res) => {
    receivedHosts.push(req.headers.host)
    res.writeHead(200, { "content-type": "image/png; charset=binary" })
    res.end(payload)
  })

  try {
    const result = await fetchSafeUrl("http://images.example.com/hero.png", {
      deps: {
        lookup: async (hostname, opts) => {
          assert.equal(hostname, "images.example.com")
          assert.deepEqual(opts, { all: true, verbatim: true })
          return [{ address: "93.184.216.34", family: 4 }]
        },
        httpRequest: server.httpRequest,
      },
    })

    assert.deepEqual(result.buffer, payload)
    assert.equal(result.contentType, "image/png")
    assert.equal(result.finalUrl.href, "http://images.example.com/hero.png")

    const reqOpts = server.capturedOptions[0]
    assert.ok(reqOpts)
    assert.equal(reqOpts.agent, false)
    assert.equal(typeof reqOpts.lookup, "function")

    // Verify pinned lookup returns the validated IP in both single and all:true modes.
    await new Promise((resolve, reject) => {
      reqOpts.lookup("rebound.attacker.test", {}, (err, address, family) => {
        if (err) return reject(err)
        assert.equal(address, "93.184.216.34")
        assert.equal(family, 4)
        resolve()
      })
    })
    await new Promise((resolve, reject) => {
      reqOpts.lookup(
        "rebound.attacker.test",
        { all: true },
        (err, addresses) => {
          if (err) return reject(err)
          assert.deepEqual(addresses, [{ address: "93.184.216.34", family: 4 }])
          resolve()
        },
      )
    })

    // Verify HTTPS preserves TLS SNI servername for domains and omits it for IP literals.
    const httpsCaptures = []
    const mockHttpsRequest = (options, callback) => {
      httpsCaptures.push(options)
      return http.request(
        {
          ...options,
          protocol: "http:",
          hostname: "127.0.0.1",
          port: server.port,
          lookup: undefined,
        },
        callback,
      )
    }

    await fetchSafeUrl("https://images.example.com/hero.png", {
      deps: {
        lookup: async () => [{ address: "93.184.216.34", family: 4 }],
        httpsRequest: mockHttpsRequest,
      },
    })
    assert.equal(httpsCaptures[0].servername, "images.example.com")
    assert.equal(httpsCaptures[0].headers.host, "images.example.com")

    await fetchSafeUrl("https://93.184.216.34/hero.png", {
      deps: {
        lookup: async () => assert.fail("literal IP should not invoke DNS"),
        httpsRequest: mockHttpsRequest,
      },
    })
    assert.equal(httpsCaptures[1].servername, undefined)
    assert.equal(httpsCaptures[1].headers.host, "93.184.216.34")
    assert.deepEqual(receivedHosts, [
      "images.example.com",
      "images.example.com",
      "93.184.216.34",
    ])
  } finally {
    await server.close()
  }
})

test("fetchSafeUrl follows valid redirects manually and re-validates every hop", async () => {
  const payload = Buffer.from("redirected-image")
  const server = await startTestServer((req, res) => {
    if (req.url === "/start") {
      res.writeHead(302, { location: "/step-2" })
      res.end()
      return
    }
    if (req.url === "/step-2") {
      res.writeHead(307, { location: "http://cdn.example.com/final.webp" })
      res.end()
      return
    }
    if (req.url === "/final.webp") {
      res.writeHead(200, { "content-type": "IMAGE/WEBP" })
      res.end(payload)
      return
    }
    if (req.url === "/to-loopback") {
      res.writeHead(302, { location: "http://127.0.0.1/admin" })
      res.end()
      return
    }
    if (req.url === "/to-metadata") {
      res.writeHead(301, {
        location: "http://169.254.169.254/latest/meta-data/",
      })
      res.end()
      return
    }
    if (req.url === "/to-private-dns") {
      res.writeHead(302, { location: "http://internal.corp.example/secret" })
      res.end()
      return
    }
    if (req.url === "/to-file-scheme") {
      res.writeHead(302, { location: "file:///etc/passwd" })
      res.end()
      return
    }
    if (req.url === "/to-mapped-ipv6") {
      res.writeHead(302, { location: "http://[::ffff:127.0.0.1]/admin" })
      res.end()
      return
    }
    if (req.url === "/to-creds") {
      res.writeHead(302, {
        location: "http://user:pass@cdn.example.com/final.webp",
      })
      res.end()
      return
    }
    if (req.url === "/missing-location") {
      res.writeHead(302)
      res.end()
      return
    }
    if (req.url?.startsWith("/hop/")) {
      const n = Number(req.url.slice("/hop/".length))
      if (n > 0) {
        res.writeHead(302, { location: `/hop/${n - 1}` })
        res.end()
        return
      }
      res.writeHead(200, { "content-type": "image/jpeg" })
      res.end(payload)
      return
    }
    res.writeHead(404)
    res.end()
  })

  const lookup = async (hostname) => {
    if (hostname === "internal.corp.example") {
      return [{ address: "192.168.1.50", family: 4 }]
    }
    return [{ address: "93.184.216.34", family: 4 }]
  }

  try {
    // Valid multi-hop redirect (relative + cross-host public) succeeds.
    const ok = await fetchSafeUrl("http://origin.example.com/start", {
      deps: { lookup, httpRequest: server.httpRequest },
    })
    assert.deepEqual(ok.buffer, payload)
    assert.equal(ok.contentType, "image/webp")
    assert.equal(ok.finalUrl.href, "http://cdn.example.com/final.webp")

    // Redirects to private literal IPs, private DNS targets, and unsafe schemes are blocked.
    for (const [path, expectedCode] of [
      ["/to-loopback", "BLOCKED_HOST"],
      ["/to-metadata", "BLOCKED_HOST"],
      ["/to-private-dns", "BLOCKED_HOST"],
      ["/to-mapped-ipv6", "BLOCKED_HOST"],
      ["/to-file-scheme", "INVALID_URL"],
      ["/to-creds", "INVALID_URL"],
      ["/missing-location", "UPSTREAM_ERROR"],
    ]) {
      await assert.rejects(
        fetchSafeUrl(`http://origin.example.com${path}`, {
          deps: { lookup, httpRequest: server.httpRequest },
        }),
        (err) => err instanceof UrlFetchError && err.code === expectedCode,
        `expected ${expectedCode} for redirect ${path}`,
      )
    }

    // Redirect cap: 5 redirects succeeds; 6 redirects fails with TOO_MANY_REDIRECTS.
    const atCap = await fetchSafeUrl("http://origin.example.com/hop/5", {
      maxRedirects: 5,
      deps: { lookup, httpRequest: server.httpRequest },
    })
    assert.deepEqual(atCap.buffer, payload)

    await assert.rejects(
      fetchSafeUrl("http://origin.example.com/hop/6", {
        maxRedirects: 5,
        deps: { lookup, httpRequest: server.httpRequest },
      }),
      (err) =>
        err instanceof UrlFetchError && err.code === "TOO_MANY_REDIRECTS",
    )
  } finally {
    await server.close()
  }
})

test("fetchSafeUrl rejects oversized Content-Length early and aborts unbounded streams immediately", async () => {
  let chunksWritten = 0
  let streamClosedEarly = false

  const server = await startTestServer((req, res) => {
    if (req.url === "/huge-header") {
      res.writeHead(200, {
        "content-type": "image/png",
        "content-length": String(10 * 1024 * 1024),
      })
      res.end()
      return
    }

    if (req.url === "/exact") {
      res.writeHead(200, { "content-type": "image/png" })
      res.end(Buffer.alloc(1024, 0x41))
      return
    }

    if (req.url === "/one-over") {
      res.writeHead(200, { "content-type": "image/png" })
      res.end(Buffer.alloc(1025, 0x41))
      return
    }

    if (req.url === "/unbounded-stream") {
      res.writeHead(200, { "content-type": "image/png" })
      const chunk = Buffer.alloc(512, 0x42)
      const interval = setInterval(() => {
        if (res.destroyed || res.writableEnded) {
          clearInterval(interval)
          return
        }
        chunksWritten++
        res.write(chunk)
        if (chunksWritten >= 1000) {
          clearInterval(interval)
          res.end()
        }
      }, 2)
      res.on("close", () => {
        streamClosedEarly = chunksWritten < 50
        clearInterval(interval)
      })
      return
    }

    if (req.url === "/html") {
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" })
      res.end("<html>not an image</html>")
      return
    }

    if (req.url === "/no-content-type") {
      res.writeHead(200)
      res.end(Buffer.from("raw-image-bytes"))
      return
    }

    res.writeHead(404)
    res.end()
  })

  const lookup = async () => [{ address: "93.184.216.34", family: 4 }]

  try {
    // Early Content-Length rejection.
    await assert.rejects(
      fetchSafeUrl("http://cdn.example.com/huge-header", {
        maxBytes: 1024,
        deps: { lookup, httpRequest: server.httpRequest },
      }),
      (err) => err instanceof UrlFetchError && err.code === "TOO_LARGE",
    )

    // Exact boundary allowed; maxBytes + 1 rejected.
    const exact = await fetchSafeUrl("http://cdn.example.com/exact", {
      maxBytes: 1024,
      deps: { lookup, httpRequest: server.httpRequest },
    })
    assert.equal(exact.buffer.byteLength, 1024)

    await assert.rejects(
      fetchSafeUrl("http://cdn.example.com/one-over", {
        maxBytes: 1024,
        deps: { lookup, httpRequest: server.httpRequest },
      }),
      (err) => err instanceof UrlFetchError && err.code === "TOO_LARGE",
    )

    // Unbounded chunked stream aborts immediately without buffering the full stream.
    await assert.rejects(
      fetchSafeUrl("http://cdn.example.com/unbounded-stream", {
        maxBytes: 1024,
        deps: { lookup, httpRequest: server.httpRequest },
      }),
      (err) => err instanceof UrlFetchError && err.code === "TOO_LARGE",
    )

    // Give the server socket close event a brief tick to settle.
    await new Promise((resolve) => setTimeout(resolve, 25))
    assert.equal(
      streamClosedEarly,
      true,
      `expected server stream to abort early, wrote ${chunksWritten} chunks`,
    )

    // Non-image Content-Type is rejected cleanly; missing Content-Type is allowed.
    await assert.rejects(
      fetchSafeUrl("http://cdn.example.com/html", {
        deps: { lookup, httpRequest: server.httpRequest },
      }),
      (err) =>
        err instanceof UrlFetchError &&
        err.code === "INVALID_CONTENT_TYPE" &&
        err.message === "URL did not return an image",
    )

    const missingCt = await fetchSafeUrl(
      "http://cdn.example.com/no-content-type",
      {
        deps: { lookup, httpRequest: server.httpRequest },
      },
    )
    assert.equal(missingCt.contentType, "")
    assert.equal(missingCt.buffer.toString(), "raw-image-bytes")
  } finally {
    await server.close()
  }
})

test("fetchSafeUrl enforces strict timeouts and sanitizes DNS and network error messages", async () => {
  const openTimers = []
  const server = await startTestServer((req, res) => {
    if (req.url === "/slow-headers") {
      const timer = setTimeout(() => {
        if (!res.destroyed) {
          res.writeHead(200, { "content-type": "image/png" })
          res.end("late")
        }
      }, 2000)
      openTimers.push(timer)
      res.on("close", () => clearTimeout(timer))
      return
    }

    if (req.url === "/slow-body") {
      res.writeHead(200, { "content-type": "image/png" })
      res.write("part-1")
      const timer = setTimeout(() => {
        if (!res.destroyed) res.end("part-2")
      }, 2000)
      openTimers.push(timer)
      res.on("close", () => clearTimeout(timer))
      return
    }

    if (req.url === "/server-error") {
      res.writeHead(500, { "content-type": "text/plain" })
      res.end("internal stack trace: postgres://secret")
      return
    }

    res.writeHead(404)
    res.end()
  })

  const lookup = async () => [{ address: "93.184.216.34", family: 4 }]

  try {
    // Slow headers time out.
    await assert.rejects(
      fetchSafeUrl("http://slow.example.com/slow-headers", {
        timeoutMs: 80,
        deps: { lookup, httpRequest: server.httpRequest },
      }),
      (err) =>
        err instanceof UrlFetchError &&
        err.code === "TIMEOUT" &&
        err.message === "Request timed out",
    )

    // Slow body streaming times out.
    await assert.rejects(
      fetchSafeUrl("http://slow.example.com/slow-body", {
        timeoutMs: 80,
        deps: { lookup, httpRequest: server.httpRequest },
      }),
      (err) =>
        err instanceof UrlFetchError &&
        err.code === "TIMEOUT" &&
        err.message === "Request timed out",
    )

    // Slow DNS lookup times out.
    await assert.rejects(
      fetchSafeUrl("http://slow-dns.example.com/img.png", {
        timeoutMs: 50,
        deps: {
          lookup: () =>
            new Promise((resolve) => {
              const t = setTimeout(
                () => resolve([{ address: "93.184.216.34", family: 4 }]),
                500,
              )
              t.unref()
            }),
          httpRequest: server.httpRequest,
        },
      }),
      (err) => err instanceof UrlFetchError && err.code === "TIMEOUT",
    )

    // DNS error details are never leaked to callers.
    await assert.rejects(
      fetchSafeUrl("http://internal-db.example.com/img.png", {
        deps: {
          lookup: async () => {
            throw new Error(
              "getaddrinfo ENOTFOUND internal-db.example.com 10.20.30.40",
            )
          },
          httpRequest: server.httpRequest,
        },
      }),
      (err) => {
        assert.ok(err instanceof UrlFetchError)
        assert.equal(err.code, "NETWORK_ERROR")
        assert.equal(err.message, "Failed to fetch file from URL")
        assert.ok(!err.message.includes("ENOTFOUND"))
        assert.ok(!err.message.includes("10.20.30.40"))
        assert.ok(!err.message.includes("internal-db"))
        return true
      },
    )

    // Transport error details are never leaked to callers.
    await assert.rejects(
      fetchSafeUrl("http://broken.example.com/img.png", {
        deps: {
          lookup,
          httpRequest: () => {
            throw new Error("ECONNREFUSED 172.17.0.3:5432 secret-detail")
          },
        },
      }),
      (err) => {
        assert.ok(err instanceof UrlFetchError)
        assert.equal(err.code, "NETWORK_ERROR")
        assert.equal(err.message, "Failed to fetch file from URL")
        assert.ok(!err.message.includes("ECONNREFUSED"))
        assert.ok(!err.message.includes("172.17.0.3"))
        assert.ok(!err.message.includes("secret-detail"))
        return true
      },
    )

    // Upstream 500 does not leak upstream body or status details.
    await assert.rejects(
      fetchSafeUrl("http://cdn.example.com/server-error", {
        deps: { lookup, httpRequest: server.httpRequest },
      }),
      (err) => {
        assert.ok(err instanceof UrlFetchError)
        assert.equal(err.code, "UPSTREAM_ERROR")
        assert.equal(err.message, "Failed to fetch file from URL")
        assert.ok(!err.message.includes("postgres"))
        return true
      },
    )
  } finally {
    for (const t of openTimers) clearTimeout(t)
    await server.close()
  }
})

test("uploadFileUsingUrl enforces authentication and blocked-user check before any URL fetch and sanitizes unexpected errors", async () => {
  const actionSource = await readFile(
    new URL("../src/server/actions/uploadFileUsingUrl.ts", import.meta.url),
    "utf8",
  )

  const sessionIdx = actionSource.indexOf("await getSession()")
  const blockedIdx = actionSource.indexOf("session.user.blocked")
  const fetchIdx = actionSource.indexOf("await fetchSafeUrl(")

  assert.ok(sessionIdx !== -1, "must call getSession()")
  assert.ok(blockedIdx !== -1, "must reject blocked users")
  assert.ok(fetchIdx !== -1, "must use fetchSafeUrl")
  assert.ok(
    sessionIdx < blockedIdx && blockedIdx < fetchIdx,
    "getSession() and blocked check must run before fetchSafeUrl()",
  )
  assert.ok(
    !/\bfetch\s*\(/.test(actionSource),
    "must not use raw global fetch()",
  )
  assert.ok(
    !actionSource.includes("err instanceof Error"),
    "must not expose raw Error.message from unexpected errors",
  )
})

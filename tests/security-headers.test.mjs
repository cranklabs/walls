import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import test from "node:test"

import {
  buildContentSecurityPolicy,
  getSecurityHeaders,
} from "../src/lib/security-headers.ts"

function parseCsp(csp) {
  const directives = new Map()
  for (const part of csp.split(";")) {
    const trimmed = part.trim()
    if (!trimmed) continue
    const [name, ...values] = trimmed.split(/\s+/)
    directives.set(name, values)
  }
  return directives
}

function parseDockerfileStages(dockerfile) {
  const stages = new Map()
  let currentStage = null
  for (const rawLine of dockerfile.split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line || line.startsWith("#")) continue
    const fromMatch = /^FROM\s+\S+(?:\s+AS\s+(\S+))?/i.exec(line)
    if (fromMatch) {
      currentStage = fromMatch[1] ?? `stage-${stages.size}`
      stages.set(currentStage, [])
      continue
    }
    if (currentStage) {
      stages.get(currentStage).push(line)
    }
  }
  return stages
}

test("baseline security headers include expected values and CSP directives", () => {
  const headers = getSecurityHeaders()
  const byKey = new Map(headers.map((h) => [h.key, h.value]))

  assert.equal(byKey.get("X-Content-Type-Options"), "nosniff")
  assert.equal(byKey.get("X-Frame-Options"), "DENY")
  assert.equal(byKey.get("Referrer-Policy"), "strict-origin-when-cross-origin")
  assert.equal(
    byKey.get("Permissions-Policy"),
    "camera=(), microphone=(), geolocation=()",
  )

  const csp = byKey.get("Content-Security-Policy")
  assert.ok(csp, "Content-Security-Policy header must be present")

  const directives = parseCsp(csp)
  assert.deepEqual(directives.get("default-src"), ["'self'"])
  assert.deepEqual(directives.get("object-src"), ["'none'"])
  assert.deepEqual(directives.get("base-uri"), ["'self'"])
  assert.deepEqual(directives.get("form-action"), ["'self'"])
  assert.deepEqual(directives.get("frame-ancestors"), ["'none'"])
  assert.deepEqual(directives.get("connect-src"), ["'self'"])

  const scriptSrc = directives.get("script-src") ?? []
  assert.ok(scriptSrc.includes("'self'"))
  assert.ok(scriptSrc.includes("'unsafe-inline'"))
  assert.ok(
    !scriptSrc.includes("'unsafe-eval'"),
    "production CSP must not allow 'unsafe-eval'",
  )

  const styleSrc = directives.get("style-src") ?? []
  assert.ok(styleSrc.includes("'self'"))
  assert.ok(styleSrc.includes("'unsafe-inline'"))

  const imgSrc = directives.get("img-src") ?? []
  for (const source of [
    "'self'",
    "data:",
    "blob:",
    "https://cdn.discordapp.com",
    "https://lh3.googleusercontent.com",
  ]) {
    assert.ok(imgSrc.includes(source), `img-src must include ${source}`)
  }

  const fontSrc = directives.get("font-src") ?? []
  assert.ok(fontSrc.includes("'self'"))
})

test("development CSP enables unsafe-eval without weakening production default", () => {
  const prodDirectives = parseCsp(buildContentSecurityPolicy())
  const devDirectives = parseCsp(buildContentSecurityPolicy({ isDev: true }))

  assert.ok(!(prodDirectives.get("script-src") ?? []).includes("'unsafe-eval'"))
  assert.ok((devDirectives.get("script-src") ?? []).includes("'unsafe-eval'"))
})

test("next.config.ts applies baseline security headers to all routes", () => {
  const nextConfig = readFileSync(
    new URL("../next.config.ts", import.meta.url),
    "utf8",
  )

  assert.match(nextConfig, /async\s+headers\s*\(\)/)
  assert.match(nextConfig, /source:\s*["']\/\(\.\*\)["']/)
  assert.match(nextConfig, /getSecurityHeaders/)
})

test("uploads route explicitly sets X-Content-Type-Options: nosniff on both 200 paths", () => {
  const uploadsRoute = readFileSync(
    new URL("../src/app/uploads/[name]/route.ts", import.meta.url),
    "utf8",
  )

  const matches = uploadsRoute.match(/"X-Content-Type-Options":\s*"nosniff"/g)
  assert.equal(
    matches?.length,
    2,
    "expected explicit nosniff on both optimized and original 200 responses",
  )
})

test("Dockerfile runs both migrate and app stages as non-root user node", () => {
  const dockerfile = readFileSync(
    new URL("../Dockerfile", import.meta.url),
    "utf8",
  )
  const stages = parseDockerfileStages(dockerfile)

  for (const stageName of ["migrate", "app"]) {
    const instructions = stages.get(stageName)
    assert.ok(instructions, `expected ${stageName} stage in Dockerfile`)

    const userInstructions = instructions.filter((line) =>
      /^USER\s+/i.test(line),
    )
    assert.ok(
      userInstructions.length > 0,
      `expected USER directive in ${stageName} stage`,
    )
    assert.equal(
      userInstructions.at(-1),
      "USER node",
      `final USER directive in ${stageName} stage must be 'USER node'`,
    )

    assert.ok(
      instructions.some((line) => line.includes("node:node")),
      `expected node:node ownership configuration in ${stageName} stage`,
    )
  }
})

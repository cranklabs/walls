import assert from "node:assert/strict"
import test from "node:test"
import sharp from "sharp"

import {
  ALLOWED_IMAGE_FORMATS,
  ALLOWED_IMAGE_QUALITIES,
  ALLOWED_IMAGE_WIDTHS,
  assertValidImageResizeParams,
  DEFAULT_IMAGE_FORMAT,
  DEFAULT_IMAGE_QUALITY,
  IMAGE_RESIZE_OPTIONS,
  parseImageResizeParams,
} from "../src/lib/image-resize.ts"

test("unresized requests preserve original full-file download behavior", () => {
  assert.deepEqual(parseImageResizeParams(new URLSearchParams()), {
    kind: "original",
  })
  assert.deepEqual(
    parseImageResizeParams(new URLSearchParams("share=tok_123")),
    {
      kind: "original",
    },
  )
})

test("allowlisted width, quality, and format combinations are accepted", () => {
  for (const width of ALLOWED_IMAGE_WIDTHS) {
    assert.deepEqual(
      parseImageResizeParams(new URLSearchParams(`w=${width}`)),
      {
        kind: "optimized",
        params: {
          width,
          quality: DEFAULT_IMAGE_QUALITY,
          format: DEFAULT_IMAGE_FORMAT,
        },
      },
    )
  }

  for (const quality of ALLOWED_IMAGE_QUALITIES) {
    for (const format of ALLOWED_IMAGE_FORMATS) {
      assert.deepEqual(
        parseImageResizeParams(
          new URLSearchParams(`w=400&q=${quality}&f=${format}`),
        ),
        {
          kind: "optimized",
          params: { width: 400, quality, format },
        },
      )
    }
  }

  // Legitimate app callers with share tokens
  assert.deepEqual(
    parseImageResizeParams(
      new URLSearchParams("w=1920&q=80&f=webp&share=abc_123"),
    ),
    {
      kind: "optimized",
      params: { width: 1920, quality: 80, format: "webp" },
    },
  )
})

test("invalid and unlisted widths are rejected", () => {
  for (const query of [
    "w=50000",
    "w=401",
    "w=0",
    "w=-1",
    "w=abc",
    "w=",
    "w=400.5",
    "w=400px",
    "w=0400",
    "w=+400",
    "w=%20400",
    "w=400&w=800",
  ]) {
    const result = parseImageResizeParams(new URLSearchParams(query))
    assert.equal(result.kind, "invalid", `expected invalid for ${query}`)
  }
})

test("invalid and unlisted qualities are rejected", () => {
  for (const query of [
    "w=400&q=99",
    "w=400&q=100",
    "w=400&q=1",
    "w=400&q=0",
    "w=400&q=-1",
    "w=400&q=abc",
    "w=400&q=",
    "w=400&q=80.5",
    "w=400&q=80px",
    "w=400&q=080",
    "w=400&q=80&q=85",
  ]) {
    const result = parseImageResizeParams(new URLSearchParams(query))
    assert.equal(result.kind, "invalid", `expected invalid for ${query}`)
  }
})

test("unknown and malformed formats are rejected", () => {
  for (const query of [
    "w=400&f=gif",
    "w=400&f=png",
    "w=400&f=svg",
    "w=400&f=jpg",
    "w=400&f=WEBP",
    "w=400&f=",
    "w=400&f=webp&f=avif",
  ]) {
    const result = parseImageResizeParams(new URLSearchParams(query))
    assert.equal(result.kind, "invalid", `expected invalid for ${query}`)
  }
})

test("quality or format without width is rejected", () => {
  for (const query of ["q=80", "q=99", "f=webp", "f=gif"]) {
    const result = parseImageResizeParams(new URLSearchParams(query))
    assert.equal(result.kind, "invalid", `expected invalid for ${query}`)
  }
})

test("defense-in-depth assertion validates allowlisted values directly", () => {
  assert.deepEqual(assertValidImageResizeParams(1920, 80, "webp"), {
    width: 1920,
    quality: 80,
    format: "webp",
  })

  for (const [w, q, f] of [
    [50000, 80, "webp"],
    [401, 80, "webp"],
    [-1, 80, "webp"],
    [400.5, 80, "webp"],
    [Number.NaN, 80, "webp"],
    [400, 99, "webp"],
    [400, 0, "webp"],
    [400, 80, "gif"],
    [400, 80, "png"],
  ]) {
    assert.throws(
      () => assertValidImageResizeParams(w, q, f),
      RangeError,
      `expected RangeError for (${String(w)}, ${String(q)}, ${String(f)})`,
    )
  }
})

test("sharp resize with withoutEnlargement does not upscale smaller images", async () => {
  const smallInput = await sharp({
    create: {
      width: 200,
      height: 100,
      channels: 3,
      background: { r: 30, g: 120, b: 220 },
    },
  })
    .jpeg()
    .toBuffer()

  const params = assertValidImageResizeParams(1920, 80, "webp")
  const output = await sharp(smallInput)
    .resize(params.width, undefined, IMAGE_RESIZE_OPTIONS)
    .toFormat(params.format, { quality: params.quality })
    .toBuffer()

  const meta = await sharp(output).metadata()
  assert.equal(meta.format, "webp")
  assert.equal(meta.width, 200)
  assert.equal(meta.height, 100)
})

test("sharp resize cleanly downscales larger images to the requested allowlisted width", async () => {
  const largeInput = await sharp({
    create: {
      width: 2400,
      height: 1200,
      channels: 3,
      background: { r: 220, g: 90, b: 40 },
    },
  })
    .jpeg()
    .toBuffer()

  const thumbParams = assertValidImageResizeParams(400, 80, "webp")
  const thumbOutput = await sharp(largeInput)
    .resize(thumbParams.width, undefined, IMAGE_RESIZE_OPTIONS)
    .toFormat(thumbParams.format, { quality: thumbParams.quality })
    .toBuffer()

  const thumbMeta = await sharp(thumbOutput).metadata()
  assert.equal(thumbMeta.format, "webp")
  assert.equal(thumbMeta.width, 400)
  assert.equal(thumbMeta.height, 200)

  const midParams = assertValidImageResizeParams(1280, 85, "jpeg")
  const midOutput = await sharp(largeInput)
    .resize(midParams.width, undefined, IMAGE_RESIZE_OPTIONS)
    .toFormat(midParams.format, { quality: midParams.quality })
    .toBuffer()

  const midMeta = await sharp(midOutput).metadata()
  assert.equal(midMeta.format, "jpeg")
  assert.equal(midMeta.width, 1280)
  assert.equal(midMeta.height, 640)
})

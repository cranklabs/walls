import assert from "node:assert/strict"
import test from "node:test"
import sharp from "sharp"

import {
  processWallpaperImage,
  WallpaperImageError,
} from "../src/server/wallpaper-image.ts"

/** Inserts a standard XMP APP1 segment right after the JPEG SOI marker. */
function injectXmpIntoJpeg(jpeg) {
  const xmpHeader = Buffer.from("http://ns.adobe.com/xap/1.0/\0", "ascii")
  const xmpXml = Buffer.from(
    '<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:creator><rdf:Seq><rdf:li>secret-author</rdf:li></rdf:Seq></dc:creator></rdf:Description></rdf:RDF></x:xmpmeta>',
    "utf8",
  )
  const payload = Buffer.concat([xmpHeader, xmpXml])
  const app1 = Buffer.alloc(4 + payload.length)
  app1[0] = 0xff
  app1[1] = 0xe1
  app1.writeUInt16BE(payload.length + 2, 2)
  payload.copy(app1, 4)

  // JPEG SOI marker is 0xFFD8 (first 2 bytes)
  return Buffer.concat([jpeg.subarray(0, 2), app1, jpeg.subarray(2)])
}

test("wallpapers are transcoded to JPEG with EXIF, ICC, and XMP metadata stripped", async () => {
  const withExifAndIcc = await sharp({
    create: {
      width: 320,
      height: 180,
      channels: 3,
      background: { r: 40, g: 120, b: 210 },
    },
  })
    .withIccProfile("srgb")
    .withExif({
      IFD0: {
        Copyright: "secret-photographer",
        Software: "SecretCamera 1.0",
      },
      GPS: {
        GPSLatitudeRef: "N",
        GPSLongitudeRef: "W",
      },
    })
    .jpeg()
    .toBuffer()

  const input = injectXmpIntoJpeg(withExifAndIcc)
  const inputMeta = await sharp(input).metadata()
  assert.ok(inputMeta.exif, "input fixture should contain EXIF metadata")
  assert.ok(inputMeta.icc, "input fixture should contain an ICC profile")
  assert.ok(inputMeta.xmp, "input fixture should contain XMP metadata")

  const result = await processWallpaperImage(new Uint8Array(input))
  const outputMeta = await sharp(result.buffer).metadata()

  assert.equal(outputMeta.format, "jpeg")
  assert.equal(outputMeta.width, 320)
  assert.equal(outputMeta.height, 180)
  assert.equal(result.width, 320)
  assert.equal(result.height, 180)
  assert.equal(result.size, result.buffer.byteLength)
  assert.equal(outputMeta.exif, undefined)
  assert.equal(outputMeta.icc, undefined)
  assert.equal(outputMeta.xmp, undefined)
  assert.equal(outputMeta.iptc, undefined)
  assert.equal(outputMeta.orientation, undefined)
})

test("EXIF orientation is applied to pixel data and output dimensions match the rotated image", async () => {
  // Raw pixels: 120x60 with EXIF Orientation 6 (90° CW) -> upright should be 60x120.
  const input = await sharp({
    create: {
      width: 120,
      height: 60,
      channels: 3,
      background: { r: 180, g: 50, b: 90 },
    },
  })
    .withMetadata({
      orientation: 6,
      exif: {
        IFD0: {
          Artist: "strip-me",
        },
      },
    })
    .jpeg()
    .toBuffer()

  const inputMeta = await sharp(input).metadata()
  assert.equal(inputMeta.width, 120)
  assert.equal(inputMeta.height, 60)
  assert.equal(inputMeta.orientation, 6)

  const result = await processWallpaperImage(new Uint8Array(input))
  const outputMeta = await sharp(result.buffer).metadata()

  assert.equal(result.width, 60)
  assert.equal(result.height, 120)
  assert.equal(outputMeta.width, 60)
  assert.equal(outputMeta.height, 120)
  assert.equal(outputMeta.orientation, undefined)
  assert.equal(outputMeta.exif, undefined)
})

test("PNG and WebP raster images are accepted and transcoded to clean JPEG", async () => {
  const png = await sharp({
    create: { width: 80, height: 50, channels: 3, background: "#112233" },
  })
    .png()
    .toBuffer()

  const pngOut = await processWallpaperImage(new Uint8Array(png))
  const pngMeta = await sharp(pngOut.buffer).metadata()
  assert.equal(pngMeta.format, "jpeg")
  assert.equal(pngOut.width, 80)
  assert.equal(pngOut.height, 50)

  const webp = await sharp({
    create: { width: 64, height: 48, channels: 3, background: "#445566" },
  })
    .webp()
    .toBuffer()

  const webpOut = await processWallpaperImage(new Uint8Array(webp))
  const webpMeta = await sharp(webpOut.buffer).metadata()
  assert.equal(webpMeta.format, "jpeg")
  assert.equal(webpOut.width, 64)
  assert.equal(webpOut.height, 48)
})

test("non-images, SVG, PDF, oversized, and excessive-dimension inputs are rejected", async () => {
  await assert.rejects(
    processWallpaperImage(new TextEncoder().encode("not an image")),
    WallpaperImageError,
  )
  await assert.rejects(
    processWallpaperImage(new Uint8Array()),
    WallpaperImageError,
  )

  const svg = new TextEncoder().encode(
    '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"><rect width="100" height="100"/></svg>',
  )
  await assert.rejects(processWallpaperImage(svg), WallpaperImageError)

  const pdf = new TextEncoder().encode(
    "%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF\n",
  )
  await assert.rejects(processWallpaperImage(pdf), WallpaperImageError)

  const smallPng = await sharp({
    create: { width: 40, height: 30, channels: 3, background: "#ffffff" },
  })
    .png()
    .toBuffer()

  await assert.rejects(
    processWallpaperImage(new Uint8Array(smallPng), { maxBytes: 10 }),
    (err) =>
      err instanceof WallpaperImageError && /too large/.test(err.message),
  )

  await assert.rejects(
    processWallpaperImage(new Uint8Array(smallPng), { maxDimension: 30 }),
    (err) =>
      err instanceof WallpaperImageError && /dimensions/.test(err.message),
  )

  await assert.rejects(
    processWallpaperImage(new Uint8Array(smallPng), { maxPixels: 500 }),
    (err) => err instanceof WallpaperImageError && /pixel/.test(err.message),
  )
})

import assert from "node:assert/strict"
import { readdirSync, readFileSync, statSync } from "node:fs"
import { join } from "node:path"
import test from "node:test"
import { fileURLToPath } from "node:url"

const SRC_DIR = fileURLToPath(new URL("../src", import.meta.url))
const NAVBAR_PATH = fileURLToPath(
  new URL("../src/app/_components/navbar/index.tsx", import.meta.url),
)
const ACCOUNT_MENU_PATH = fileURLToPath(
  new URL("../src/app/_components/navbar/account-menu.tsx", import.meta.url),
)
const LAYOUT_PATH = fileURLToPath(
  new URL("../src/app/layout.tsx", import.meta.url),
)

function listSourceFiles(dir) {
  const results = []
  for (const entry of readdirSync(dir)) {
    const fullPath = join(dir, entry)
    const stat = statSync(fullPath)
    if (stat.isDirectory()) {
      results.push(...listSourceFiles(fullPath))
    } else {
      results.push(fullPath)
    }
  }
  return results
}

test("no stale guneet-xyz/walls repository URLs remain in src/", () => {
  const matches = []
  for (const file of listSourceFiles(SRC_DIR)) {
    const content = readFileSync(file, "utf8")
    if (content.includes("guneet-xyz/walls")) {
      matches.push(file)
    }
  }
  assert.deepEqual(matches, [])
})

test("navbar points to cranklabs/walls and consolidates signed-in chrome into AccountMenu", () => {
  const navbar = readFileSync(NAVBAR_PATH, "utf8")

  assert.match(navbar, /https:\/\/github\.com\/cranklabs\/walls/)
  assert.match(navbar, /<AccountMenu/)
  assert.match(navbar, /<ThemeToggle \/>/)
  assert.match(navbar, /href="\/signin"/)
  assert.match(navbar, /href="\/my-walls"/)
})

test("account menu includes accessible menu semantics and all required actions", () => {
  const accountMenu = readFileSync(ACCOUNT_MENU_PATH, "utf8")

  assert.match(accountMenu, /aria-haspopup="menu"/)
  assert.match(accountMenu, /aria-expanded=\{open\}/)
  assert.match(accountMenu, /role="menu"/)
  assert.match(accountMenu, /role="menuitem"/)
  assert.match(accountMenu, /event\.key === "Escape"/)
  assert.match(accountMenu, /href=\{`\/profile\/\$\{user\.id\}`\}/)
  assert.match(accountMenu, /href="\/settings"/)
  assert.match(accountMenu, /href="\/signout"/)
  assert.match(accountMenu, /setTheme/)
  assert.match(accountMenu, /rel="noopener noreferrer"/)
  assert.match(accountMenu, /target="_blank"/)
  assert.match(accountMenu, /Admin/)
})

test("root layout renders NEXT_PUBLIC_APP_VERSION in an unauthenticated footer for release smoke tests", () => {
  const layout = readFileSync(LAYOUT_PATH, "utf8")

  assert.match(layout, /<footer\b/)
  assert.match(layout, /env\.NEXT_PUBLIC_APP_VERSION/)
  assert.match(layout, /WALLS_REPO_URL/)
  assert.match(layout, /target="_blank"/)
  assert.match(layout, /rel="noopener noreferrer"/)
})

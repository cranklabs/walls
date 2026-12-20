import { Toaster } from "@/components/ui/sonner"
import { cn } from "@/lib/utils"

import "@/styles/globals.css"

import { GeistSans } from "geist/font/sans"
import { type Metadata, type Viewport } from "next"
import localFont from "next/font/local"
import { Suspense } from "react"
import { PiGithubLogo } from "react-icons/pi"

import { env } from "@/env"

import { Navbar, WALLS_REPO_URL } from "./_components/navbar"
import { Providers } from "./_components/providers"

export const metadata: Metadata = {
  title: "Walls",
  description: "Beautiful backgrounds for your screens",
  manifest: "/site.webmanifest",
}

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#ffffff" },
    { media: "(prefers-color-scheme: dark)", color: "#0a0a0a" },
  ],
}

const ClashDisplay = localFont({
  src: "../../fonts/ClashDisplay-Variable.woff2",
  variable: "--font-clash-display",
})

const Satoshi = localFont({
  src: [
    {
      path: "../../fonts/Satoshi-Variable.woff2",
      style: "normal",
    },
    {
      path: "../../fonts/Satoshi-VariableItalic.woff2",
      style: "italic",
    },
  ],
  variable: "--font-satoshi",
})

const RemixSatoshi = localFont({
  src: [
    { path: "../../fonts/Satoshi-Variable.woff2", style: "normal" },
    { path: "../../fonts/Satoshi-VariableItalic.woff2", style: "italic" },
  ],
  variable: "--font-remix-satoshi",
  display: "block",
})

const RemixClashDisplay = localFont({
  src: "../../fonts/ClashDisplay-Variable.woff2",
  variable: "--font-remix-clash-display",
  display: "block",
})

const RemixFraunces = localFont({
  src: "../../fonts/Fraunces-Variable.woff2",
  variable: "--font-remix-fraunces",
  display: "block",
})

const RemixJetBrainsMono = localFont({
  src: "../../fonts/JetBrainsMono-Variable.woff2",
  variable: "--font-remix-jetbrains-mono",
  display: "block",
})

const RemixCaveat = localFont({
  src: "../../fonts/Caveat-Variable.woff2",
  variable: "--font-remix-caveat",
  display: "block",
})

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html
      lang="en"
      className={cn(
        GeistSans.variable,
        ClashDisplay.variable,
        Satoshi.variable,
        RemixSatoshi.variable,
        RemixClashDisplay.variable,
        RemixFraunces.variable,
        RemixJetBrainsMono.variable,
        RemixCaveat.variable,
      )}
      suppressHydrationWarning
    >
      <body className="flex min-h-screen flex-col dark:bg-black">
        <Providers>
          <Suspense>
            <Navbar />
          </Suspense>
          <div className="flex flex-1 flex-col">
            <Suspense>{children}</Suspense>
          </div>
          <footer className="mt-8 border-t border-border/50 px-4 py-4 text-center text-xs text-muted-foreground">
            <a
              href={WALLS_REPO_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-sm transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
            >
              <PiGithubLogo className="size-3.5" aria-hidden="true" />
              <span>{`Walls · v${env.NEXT_PUBLIC_APP_VERSION}`}</span>
            </a>
          </footer>
          <Toaster />
        </Providers>
      </body>
    </html>
  )
}

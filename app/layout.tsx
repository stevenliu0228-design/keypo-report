import type { Metadata } from "next"
import "./globals.css"

export const metadata: Metadata = {
  title: "KEYPO 聲量報告產生器",
  description: "翠克數位行銷 內部聲量分析報告工具",
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="zh-TW">
      <body>{children}</body>
    </html>
  )
}

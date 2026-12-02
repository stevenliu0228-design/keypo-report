import { auth } from "@/auth"
import { NextRequest, NextResponse } from "next/server"

export const maxDuration = 30

function extractMeta(html: string) {
  const title = html.match(/<title[^>]*>([^<]+)<\/title>/i)?.[1]?.trim() || ""
  const desc =
    html.match(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']+)["']/i)?.[1]?.trim() ||
    html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+name=["']description["']/i)?.[1]?.trim() ||
    html.match(/<meta[^>]+property=["']og:description["'][^>]+content=["']([^"']+)["']/i)?.[1]?.trim() ||
    html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:description["']/i)?.[1]?.trim() ||
    ""
  const ogTitle =
    html.match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i)?.[1]?.trim() ||
    html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:title["']/i)?.[1]?.trim() ||
    ""
  // Extract h1/h2 text
  const headings: string[] = []
  const h1match = html.matchAll(/<h1[^>]*>([^<]+)<\/h1>/gi)
  const h2match = html.matchAll(/<h2[^>]*>([^<]+)<\/h2>/gi)
  for (const m of h1match) { const t = m[1].trim(); if (t) headings.push(t) }
  for (const m of h2match) { const t = m[1].trim(); if (t) headings.push(t) }
  // Extract keywords meta tag
  const kwMeta =
    html.match(/<meta[^>]+name=["']keywords["'][^>]+content=["']([^"']+)["']/i)?.[1]?.trim() ||
    html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+name=["']keywords["']/i)?.[1]?.trim() ||
    ""
  // Extract plain text from body
  const body = html.replace(/<script[^>]*>[\s\S]*?<\/script>/gi, "").replace(/<style[^>]*>[\s\S]*?<\/style>/gi, "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim()
  return { title: ogTitle || title, desc, headings: headings.slice(0, 6), kwMeta, fullText: body.slice(0, 10000) }
}

export async function POST(req: NextRequest) {
  const session = await auth()
  if (!session) return NextResponse.json({ error: { code: "auth", message: "未登入" } }, { status: 401 })

  let body: { url?: string }
  try { body = await req.json() } catch {
    return NextResponse.json({ error: { code: "bad_request", message: "無效的 JSON" } }, { status: 400 })
  }

  const rawUrl = (body.url || "").trim()
  if (!rawUrl) return NextResponse.json({ error: { code: "bad_request", message: "缺少 url" } }, { status: 400 })

  let url: URL
  try {
    url = new URL(rawUrl.startsWith("http") ? rawUrl : "https://" + rawUrl)
  } catch {
    return NextResponse.json({ error: { code: "bad_request", message: "URL 格式錯誤" } }, { status: 400 })
  }

  try {
    const res = await fetch(url.toString(), {
      headers: {
        "User-Agent": "Mozilla/5.0 (compatible; KeypoReportBot/1.0)",
        "Accept": "text/html,application/xhtml+xml",
        "Accept-Language": "zh-TW,zh;q=0.9",
      },
      signal: AbortSignal.timeout(10000),
    })
    if (!res.ok) {
      return NextResponse.json({ error: { code: "fetch_failed", message: `網站回傳 ${res.status}` } }, { status: 502 })
    }
    const contentType = res.headers.get("content-type") || ""
    if (!contentType.includes("text/html") && !contentType.includes("text/plain")) {
      return NextResponse.json({ error: { code: "not_html", message: "該 URL 不是 HTML 頁面" } }, { status: 400 })
    }
    const html = await res.text()
    const meta = extractMeta(html)
    return NextResponse.json({
      url: url.toString(),
      title: meta.title,
      desc: meta.desc,
      headings: meta.headings,
      kwMeta: meta.kwMeta,
      fullText: meta.fullText,
    })
  } catch (e: unknown) {
    const msg = (e as Error).message || "無法連線"
    return NextResponse.json({ error: { code: "fetch_failed", message: "無法載入網站：" + msg } }, { status: 502 })
  }
}

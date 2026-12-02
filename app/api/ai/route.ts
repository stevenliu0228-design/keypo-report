import { auth } from "@/auth"
import { NextRequest, NextResponse } from "next/server"
import Anthropic from "@anthropic-ai/sdk"

export const maxDuration = 60

type AITask = "translate" | "finder" | "noise" | "annotate"

// Daily rate limit per user
const rateLimits = new Map<string, { date: string; count: number }>()
const DAILY_LIMIT = 20

function checkRateLimit(email: string): boolean {
  const today = new Date().toISOString().slice(0, 10)
  const rec = rateLimits.get(email)
  if (!rec || rec.date !== today) {
    rateLimits.set(email, { date: today, count: 1 })
    return true
  }
  if (rec.count >= DAILY_LIMIT) return false
  rec.count++
  return true
}

const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY })

async function ai(prompt: string, system: string): Promise<string> {
  const msg = await client.messages.create({
    model: process.env.AI_MODEL_FAST || "claude-haiku-5-5",
    max_tokens: 1024,
    system,
    messages: [{ role: "user", content: prompt }],
  })
  // find text block (may not be first if model includes thinking blocks)
  const textBlock = msg.content.find(c => c.type === "text")
  if (!textBlock || textBlock.type !== "text") {
    const types = msg.content.map(c => c.type).join(",") || "empty"
    throw new Error(`AI 無法產生文字回應（${types}）`)
  }
  return textBlock.text
}

export async function POST(req: NextRequest) {
  const session = await auth()
  if (!session?.user?.email) {
    return NextResponse.json({ error: { code: "auth", message: "未登入" } }, { status: 401 })
  }

  const email = session.user.email
  if (!checkRateLimit(email)) {
    return NextResponse.json(
      { error: { code: "rate_limited", message: "今日 AI 額度已用完（每人每日 20 次）" } },
      { status: 429 }
    )
  }

  let body: { task?: AITask; input?: Record<string, unknown> }
  try { body = await req.json() } catch {
    return NextResponse.json({ error: { code: "bad_request", message: "無效的 JSON" } }, { status: 400 })
  }

  const { task, input = {} } = body
  if (!task) return NextResponse.json({ error: { code: "bad_request", message: "缺少 task" } }, { status: 400 })

  console.log(JSON.stringify({ ts: new Date().toISOString(), type: "ai", user: email, task }))
  try {
    switch (task) {
      case "translate": {
        const text = String(input.text || "").trim()
        if (!text) throw new Error("缺少 text")
        const result = await ai(
          `請將以下品牌/關鍵字描述轉換成 KEYPO 布林查詢語法，只回傳語法本身，不要說明：\n\n${text}`,
          "你是 KEYPO 關鍵字專家。規則：| 表示或，& 表示且，! 表示排除，() 分組，~ 表示鄰近。範例：「台積電 OR TSMC 或台積」→「台積電|TSMC|台積」。只輸出語法，不要加引號或說明。"
        )
        return NextResponse.json({ keyword: result.trim() })
      }

      case "noise": {
        const terms = (input.terms as string[]) || []
        const keyword = String(input.keyword || "")
        const posts = (input.posts as { title?: string; content?: string; media?: string }[]) || []
        if (!terms.length) throw new Error("缺少 terms")
        const postSample = posts.slice(0, 10)
          .map(p => `[${p.media}] ${(p.title || p.content || "").slice(0, 100)}`)
          .join("\n")
        const result = await ai(
          `查詢關鍵字：「${keyword}」\n\n可能雜訊詞：${terms.join("、")}\n\n貼文範例：\n${postSample}\n\n請用 JSON 陣列回答，格式：[{"term":"詞","noise":true/false,"reason":"原因10字內"}]`,
          "你是社群分析師。判斷詞彙是否為查詢雜訊（與品牌無關的同名詞）。JSON 格式輸出，不要說明。"
        )
        const json = result.match(/\[[\s\S]*\]/)?.[0]
        if (!json) throw new Error("AI 回傳格式錯誤")
        return NextResponse.json({ items: JSON.parse(json) })
      }

      case "annotate": {
        const peaks = (input.peaks as { i: number; label: string }[]) || []
        const brand = String(input.brand || "")
        if (!peaks.length) throw new Error("無峰值資料")
        const peakStr = peaks.map(p => `- ${p.label}`).join("\n")
        const result = await ai(
          `品牌「${brand}」在以下日期出現聲量高峰，請推測最可能的原因（15字以內）：\n${peakStr}\n\n請用 JSON 陣列：[{"label":"日期","reason":"原因"}]`,
          "你是品牌社群分析師。根據台灣市場推測聲量高峰可能原因（促銷活動、新聞事件、KOL分享等）。JSON 格式，不要說明。"
        )
        const json = result.match(/\[[\s\S]*\]/)?.[0]
        if (!json) throw new Error("AI 回傳格式錯誤")
        return NextResponse.json({ annotations: JSON.parse(json) })
      }

      case "finder": {
        const postsRaw = (input.posts as { title?: string; content?: string; link?: string; media?: string }[]) || []
        const pattern = String(input.pattern || "")
        if (!postsRaw.length || !pattern) throw new Error("缺少資料")
        const postStr = postsRaw.slice(0, 30)
          .map((p, i) => `[${i}] [${p.media}] ${(p.title || p.content || "").slice(0, 120)}`)
          .join("\n")
        const result = await ai(
          `從以下貼文中找出符合「${pattern}」的貼文索引，只回傳 JSON 陣列，如 [0,3,5]：\n\n${postStr}`,
          "你是內容分析師。只回傳符合描述的貼文索引陣列，格式如 [0,3,5]。"
        )
        const json = result.match(/\[[\s\S]*?\]/)?.[0]
        if (!json) return NextResponse.json({ posts: [] })
        const indices: number[] = JSON.parse(json)
        return NextResponse.json({ posts: indices.map(i => postsRaw[i]).filter(Boolean) })
      }

      default:
        return NextResponse.json({ error: { code: "bad_request", message: `未知 task: ${task}` } }, { status: 400 })
    }
  } catch (e: unknown) {
    const err = e as { code?: string; message?: string }
    return NextResponse.json(
      { error: { code: err.code || "ai_error", message: err.message || "AI 呼叫失敗" } },
      { status: 502 }
    )
  }
}

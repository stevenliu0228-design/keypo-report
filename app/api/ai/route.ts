import { auth } from "@/auth"
import { NextRequest, NextResponse } from "next/server"
import Anthropic from "@anthropic-ai/sdk"

export const maxDuration = 60

type AITask = "translate" | "finder" | "noise" | "annotate"

const rateLimits = new Map<string, { date: string; count: number }>()
const DAILY_LIMIT = 20

function checkRateLimit(email: string): boolean {
  const today = new Date().toISOString().slice(0, 10)
  const rec = rateLimits.get(email)
  if (!rec || rec.date !== today) { rateLimits.set(email, { date: today, count: 1 }); return true }
  if (rec.count >= DAILY_LIMIT) return false
  rec.count++
  return true
}

const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY })

function cleanTitle(s: unknown): string {
  return String(s || "").replace(/\n/g, " ").replace(/"/g, "「").slice(0, 90)
}

type ToolSchema = { type: "object"; properties: Record<string, unknown>; required: string[] }

async function aiTool(toolName: string, schema: ToolSchema, prompt: string, system: string): Promise<Record<string, unknown>> {
  const run = async () => {
    const msg = await client.messages.create({
      model: process.env.AI_MODEL_FAST || "claude-haiku-5-5",
      max_tokens: 4096,
      system,
      tools: [{ name: toolName, description: "結構化輸出", input_schema: schema }],
      tool_choice: { type: "tool", name: toolName },
      messages: [{ role: "user", content: prompt }],
    })
    const tb = msg.content.find(c => c.type === "tool_use")
    if (!tb || tb.type !== "tool_use") {
      const types = msg.content.map(c => c.type).join(",") || "empty"
      throw new Error(`AI 未產生結構化回應（${types}）`)
    }
    return tb.input as Record<string, unknown>
  }
  try {
    return await run()
  } catch {
    return await run()
  }
}

const RULES = `KEYPO 布林語法規則（必須遵守）：
- | 為 OR；& 為 AND；! 為 NOT（排除放在最後）；() 為群組優先運算。
- 鄰近：(A B ~N) 代表 A 與 B 相距 N 個字詞內，關鍵字與 ~ 之間一個半形空格，~ 與數字之間不空格；不填數字為 20；結尾是 ~ 時整段要加括號。
- 萬用字元：? 剛好 1 字（最多 5 個且須連續）；* 為 0～5 字（一個詞只能一個 *）；只能放在詞中間，不能放開頭或結尾；? 與 * 不能混用；不支援中英混合；含萬用字元的詞 10 字內；一組最多 3 個含萬用字元的詞。
- 要查符號本身時在前面加 \\，例如 H\\&M。
- 所有符號半形；不要加引號；不要用空格當分隔（空格算字元），要同時出現請用 &。
- 英文不分大小寫，全形半形視為不同字元。
- 排除多個詞寫 !(A|B|C) 或 !A!B!C；不可寫 !(A!B!C)。
- 建議結構：((主要詞與同義詞、簡稱、俗稱以 | 連接)&(情境詞))!(雜訊詞)。只有需要時才加情境詞。`

const wordItemSchema = {
  type: "object" as const,
  properties: { w: { type: "string" }, source: { type: "string" }, why: { type: "string" } },
  required: ["w", "source", "why"],
}

const SCHEMAS: Record<AITask, { name: string; schema: ToolSchema }> = {
  translate: {
    name: "translate_keyword",
    schema: {
      type: "object",
      properties: {
        query: { type: "string", description: "KEYPO 布林關鍵字語法" },
        explain: { type: "array", items: { type: "string" }, description: "3到5點白話說明" },
      },
      required: ["query", "explain"],
    },
  },
  finder: {
    name: "finder_keywords",
    schema: {
      type: "object",
      properties: {
        brand: { type: "array", items: wordItemSchema },
        product: { type: "array", items: wordItemSchema },
        exclude: { type: "array", items: wordItemSchema },
      },
      required: ["brand", "product", "exclude"],
    },
  },
  noise: {
    name: "noise_analysis",
    schema: {
      type: "object",
      properties: {
        noise: {
          type: "array",
          items: {
            type: "object",
            properties: {
              label: { type: "string" },
              reason: { type: "string" },
              terms: { type: "array", items: { type: "string" } },
              accounts: { type: "array", items: { type: "string" } },
              ids: { type: "array", items: { type: "integer" } },
            },
            required: ["label", "reason", "terms", "accounts", "ids"],
          },
        },
        note: { type: "string" },
      },
      required: ["noise", "note"],
    },
  },
  annotate: {
    name: "annotate_report",
    schema: {
      type: "object",
      properties: {
        peaks: {
          type: "array",
          items: {
            type: "object",
            properties: { date: { type: "string" }, label: { type: "string" }, post: { type: "integer" } },
            required: ["date", "label", "post"],
          },
        },
        types: {
          type: "array",
          items: {
            type: "object",
            properties: { id: { type: "integer" }, label: { type: "string" } },
            required: ["id", "label"],
          },
        },
      },
      required: ["peaks", "types"],
    },
  },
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
        const desc = String(input.desc || "").trim()
        if (!desc) throw new Error("缺少 desc")
        const fix = input.fix as { q: string; err: string } | undefined
        const prompt = `你是台灣 KEYPO 輿情系統的關鍵字設定專家。把使用者的白話需求轉成一組 KEYPO 查詢關鍵字。
${RULES}
${fix ? `上一版「${fix.q}」被系統判定語法錯誤：${fix.err}。請修正。` : ""}
query 填布林關鍵字，explain 填 3 到 5 點白話說明（每點一句）。
使用者需求：${desc}`
        const result = await aiTool(SCHEMAS.translate.name, SCHEMAS.translate.schema, prompt, "你是關鍵字設定專家。")
        return NextResponse.json(result)
      }

      case "finder": {
        const brand = String(input.brand || "").trim()
        const site = String(input.site || "").slice(0, 8000)
        const discussion = (input.discussion as string[]) || []
        if (!brand) throw new Error("缺少 brand")
        const prompt = `你是台灣 KEYPO 輿情系統的關鍵字設定專家，幫品牌「${brand}」整理查詢用的候選關鍵字。
資料一（官網文字，可能為空）：${site || "（無）"}
資料二（KEYPO 網友討論中與品牌一起出現的詞）：${[...new Set(discussion)].slice(0, 90).join("、") || "（無）"}
請分三組：
- brand：品牌字，品牌全名、簡稱、英文名、網友俗稱、常見錯字、分店或子品牌名。
- product：產品或服務字，招牌品項、產品線、服務名稱（只列有辨識度的；泛用詞如「便當」「好吃」不要列）。
- exclude：建議排除字，同名但無關的事物、徵才、抽獎、廣告等雜訊。
每個詞不含空格與符號，每組最多 15 個，依重要性排序；source 填「官網」「網路討論」或「推測」；why 填一句理由。`
        const result = await aiTool(SCHEMAS.finder.name, SCHEMAS.finder.schema, prompt, "只回傳結構化資料，不要說明。")
        return NextResponse.json(result)
      }

      case "noise": {
        const brand = String(input.brand || "")
        const keyword = String(input.keyword || "")
        const ov = (input.ov as { v: string; count: number }[]) || []
        const posts = (input.posts as { i: number; t: string; src: string }[]) || []
        if (!keyword) throw new Error("缺少 keyword")
        const prompt = `你是台灣 KEYPO 輿情系統的關鍵字品管人員。品牌是「${brand}」，查詢關鍵字是：${keyword}
任務：逐篇判斷下面每篇主文是否在講這個品牌或它的產品。特別注意「字面碰巧包含關鍵字但意思不同」的情況，例如品牌「髮基因」會被「白髮基因」「頭髮基因」「紅髮基因」包住；也注意同名的人、地、物，以及外語或香港粵語的無關討論。
程式已找出這些「關鍵字前面多黏一個字」的詞與出現篇數，請判斷各自是不是雜訊：${JSON.stringify(ov)}
把雜訊歸納成類型；每類給可加入 KEYPO 排除（! 後）的詞（不含空格符號，要能排除雜訊但盡量不誤刪品牌文章），必要時給要排除的帳號（格式 平台:帳號）。
noise 陣列填各類型；note 填一句整體建議。
文章：${JSON.stringify(posts)}`
        const result = await aiTool(SCHEMAS.noise.name, SCHEMAS.noise.schema, prompt, "只回傳結構化資料，不要說明。")
        return NextResponse.json(result)
      }

      case "annotate": {
        const brand = String(input.brand || "")
        const peaks = (input.peaks as { date: string; volume: number; posts: { title: string; source: string }[] }[]) || []
        const posts = (input.posts as { id: number; title: string; source: string }[]) || []
        if (!peaks.length) throw new Error("無峰值資料")
        const cleanedPeaks = peaks.map(p => ({
          date: p.date,
          volume: p.volume,
          posts: p.posts.map((x, idx) => ({ idx, title: cleanTitle(x.title), source: x.source })),
        }))
        const cleanedPosts = posts.map(x => ({ id: x.id, title: cleanTitle(x.title), source: x.source }))
        const prompt = `你是台灣數位行銷代理商的社群分析師，替品牌「${brand}」的聲量報告寫簡短標註。只用給定資料，不要猜測。
1) peaks：每個高峰日挑一篇最能代表該日高峰的文章，post 填該文章在該日 posts 陣列中的索引（從 0 開始），label 就是在描述這篇文章；標註寫成8 到 14 個中文字，可用 \\n 分成兩行，例如「護髮產品評測\\n達人推薦文」「換季掉髮問題\\n熱議討論」。
2) types：每篇貼文寫類型，6 到 12 個中文字，可用 \\n 分兩行，例如「護髮教學\\n使用心得」「品牌活動\\n抽獎分享文」。
資料：${JSON.stringify({ peaks: cleanedPeaks, posts: cleanedPosts })}`
        const result = await aiTool(SCHEMAS.annotate.name, SCHEMAS.annotate.schema, prompt, "只回傳結構化資料，不要說明。")
        return NextResponse.json(result)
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

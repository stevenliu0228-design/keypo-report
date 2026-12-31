import { Client } from "@modelcontextprotocol/sdk/client/index.js"
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js"

const ALLOWED_TOOLS = new Set([
  "keyword", "keyword_check", "volume_trend", "volume_distribution",
  "data_source_ranking", "textlist", "spread_trend", "opinion_leader",
  "hot_keyword", "sentiment", "interaction_power", "concept_explore",
  "keyword_network",
])

export { ALLOWED_TOOLS }

const CONNECT_TIMEOUT = 15_000
const CALL_TIMEOUT = 45_000
const RATE_WAIT = 2_000

// 同一個執行個體共用一條連線；壞掉時丟掉重建
let _conn: Promise<Client> | null = null

function getClient(): Promise<Client> {
  if (_conn) return _conn
  const p = (async () => {
    const url = process.env.KEYDATA_MCP_URL!
    const key = process.env.KEYDATA_API_KEY!
    const client = new Client({ name: "keypo-report", version: "1.0.0" })
    const transport = new StreamableHTTPClientTransport(new URL(url), {
      requestInit: { headers: { Authorization: `Bearer ${key}` } },
    })
    await client.connect(transport, { timeout: CONNECT_TIMEOUT })
    return client
  })()
  _conn = p
  // 連線本身失敗時不要把失敗結果留著
  p.catch(() => dropClient(p))
  return p
}

function dropClient(p: Promise<Client>) {
  // 只丟掉自己用的那一條，別人已經重建的新連線不動
  if (_conn !== p) return
  _conn = null
  // 晚一點再關，讓同一條連線上還在跑的請求有機會完成
  p.then(c => setTimeout(() => c.close().catch(() => {}), CALL_TIMEOUT)).catch(() => {})
}

// 單次呼叫：成功回傳資料，失敗丟出帶有 KEYDATA 原文的錯誤
async function callOnce(client: Client, tool: string, input: object): Promise<unknown> {
  const result = await client.callTool(
    { name: tool, arguments: input as Record<string, unknown> },
    undefined,
    { timeout: CALL_TIMEOUT },
  )
  const content = result.content
  const text = Array.isArray(content) ? (content[0] as { text?: string } | undefined)?.text : undefined
  if (!text) throw new Error("MCP 回傳無文字內容")
  if (result.isError) throw new Error(text)
  try {
    return JSON.parse(text)
  } catch {
    throw new Error(text)
  }
}

function errorText(e: unknown): string {
  const raw = e instanceof Error ? e.message : String(e)
  const key = process.env.KEYDATA_API_KEY
  return key ? raw.split(key).join("***") : raw
}

const isRateLimit = (msg: string) => /頻率|\brate\b|rate.?limit|too many|\b429\b/i.test(msg)

// 失敗時重新連線再試一次
async function callWithRetry(tool: string, input: object): Promise<unknown> {
  for (let attempt = 1; ; attempt++) {
    const conn = getClient()
    try {
      return await callOnce(await conn, tool, input)
    } catch (e) {
      const msg = errorText(e)
      const limited = isRateLimit(msg)
      console.error(JSON.stringify({ ts: new Date().toISOString(), type: "keydata_error", tool, attempt, message: msg.slice(0, 500) }))
      if (attempt >= 2) {
        if (limited) throw { code: "rate_limited", message: "請求太頻繁，請等 1 分鐘再試" }
        throw { code: "upstream", message: `KEYDATA 回覆：${msg.slice(0, 150)}` }
      }
      if (limited) await new Promise(r => setTimeout(r, RATE_WAIT))
      else dropClient(conn)
    }
  }
}

const cache = new Map<string, { data: unknown; exp: number }>()

export async function callKeydata(tool: string, input: object): Promise<unknown> {
  if (!ALLOWED_TOOLS.has(tool)) {
    throw { code: "forbidden", message: `工具 ${tool} 不在白名單內` }
  }

  const cacheKey = JSON.stringify({ tool, input })
  const cached = cache.get(cacheKey)
  if (cached && cached.exp > Date.now()) return cached.data

  const parsed = await callWithRetry(tool, input)

  cache.set(cacheKey, { data: parsed, exp: Date.now() + 10 * 60 * 1000 })
  return parsed
}

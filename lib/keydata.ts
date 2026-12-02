import { Client } from "@modelcontextprotocol/sdk/client/index.js"
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js"

const ALLOWED_TOOLS = new Set([
  "keyword", "keyword_check", "volume_trend", "volume_distribution",
  "data_source_ranking", "textlist", "spread_trend", "opinion_leader",
  "hot_keyword", "sentiment", "interaction_power", "concept_explore",
  "keyword_network",
])

export { ALLOWED_TOOLS }

let _client: Client | null = null
let _connectPromise: Promise<Client> | null = null

async function getClient(): Promise<Client> {
  if (_client) return _client
  if (_connectPromise) return _connectPromise

  _connectPromise = (async () => {
    const url = process.env.KEYDATA_MCP_URL!
    const key = process.env.KEYDATA_API_KEY!
    const client = new Client({ name: "keypo-report", version: "1.0.0" })
    const transport = new StreamableHTTPClientTransport(new URL(url), {
      requestInit: { headers: { Authorization: `Bearer ${key}` } },
    })
    await client.connect(transport)
    _client = client
    return client
  })()

  return _connectPromise
}

const cache = new Map<string, { data: unknown; exp: number }>()

export async function callKeydata(tool: string, input: object): Promise<unknown> {
  if (!ALLOWED_TOOLS.has(tool)) {
    throw { code: "forbidden", message: `工具 ${tool} 不在白名單內` }
  }

  const cacheKey = JSON.stringify({ tool, input })
  const cached = cache.get(cacheKey)
  if (cached && cached.exp > Date.now()) return cached.data

  const client = await getClient()
  const result = await client.callTool({ name: tool, arguments: input as Record<string, unknown> })

  // Parse MCP text content
  const content = result.content
  if (!Array.isArray(content) || !content[0]) {
    throw { code: "upstream", message: "MCP 回傳格式異常" }
  }
  const text = (content[0] as { type: string; text?: string }).text
  if (!text) throw { code: "upstream", message: "MCP 回傳無文字內容" }

  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    throw { code: "upstream", message: "MCP 回傳非 JSON" }
  }

  cache.set(cacheKey, { data: parsed, exp: Date.now() + 10 * 60 * 1000 })
  return parsed
}

import { auth } from "@/auth"
import { callKeydata, ALLOWED_TOOLS } from "@/lib/keydata"
import { NextRequest, NextResponse } from "next/server"

export const maxDuration = 150 // 含一次重新連線重試

export async function POST(req: NextRequest) {
  const session = await auth()
  if (!session) return NextResponse.json({ error: { code: "auth", message: "未登入" } }, { status: 401 })

  let body: { tool?: string; input?: object }
  try { body = await req.json() } catch { return NextResponse.json({ error: { code: "bad_request", message: "無效的 JSON" } }, { status: 400 }) }

  const { tool, input } = body
  if (!tool || typeof tool !== "string") return NextResponse.json({ error: { code: "bad_request", message: "缺少 tool 參數" } }, { status: 400 })
  if (!ALLOWED_TOOLS.has(tool)) return NextResponse.json({ error: { code: "bad_request", message: `工具 ${tool} 不在白名單` } }, { status: 400 })

  try {
    const data = await callKeydata(tool, input || {})
    console.log(JSON.stringify({ ts: new Date().toISOString(), type: "keydata", user: session.user?.email, tool }))
    return NextResponse.json(data)
  } catch (e: unknown) {
    const err = e as { code?: string; message?: string }
    const code = err?.code || "upstream"
    const msg = err?.message || "KEYDATA 呼叫失敗"
    const status = code === "auth" ? 401 : code === "rate_limited" ? 429 : 502
    return NextResponse.json({ error: { code, message: msg } }, { status })
  }
}

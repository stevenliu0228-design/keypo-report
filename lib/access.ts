// 登入權限：固定名單（Vercel 環境變數）＋ 管理頁核准名單（Upstash Redis）＋ 寄信通知（Resend）

const list = (v?: string) => (v || "").split(",").map(e => e.trim().toLowerCase()).filter(Boolean)
const norm = (email: string) => email.trim().toLowerCase()

export const adminEmail = () => norm(process.env.ADMIN_EMAIL || "")
export const isAdmin = (email?: string | null) => !!email && !!adminEmail() && norm(email) === adminEmail()

/** 管理者、ALLOWED_EMAILS、ALLOWED_DOMAIN 內的帳號，不需核准 */
export function isFixedAllowed(email: string) {
  const e = norm(email)
  const domain = norm(process.env.ALLOWED_DOMAIN || "")
  return isAdmin(e) || list(process.env.ALLOWED_EMAILS).includes(e) || (!!domain && e.endsWith("@" + domain))
}

const dbUrl = () => process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL || ""
const dbToken = () => process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN || ""
export const storeReady = () => !!dbUrl() && !!dbToken()

async function redis<T>(...cmd: string[]): Promise<T> {
  const r = await fetch(dbUrl(), {
    method: "POST",
    headers: { Authorization: `Bearer ${dbToken()}` },
    body: JSON.stringify(cmd),
    cache: "no-store",
  })
  if (!r.ok) throw new Error("名單資料庫連線失敗 " + r.status)
  return ((await r.json()) as { result: T }).result
}

const APPROVED = "keypo:approved"
const PENDING = "keypo:pending"
const MAX_PENDING = 100

export type Pending = { email: string; name: string; at: string }

export async function isApproved(email: string) {
  if (!storeReady()) return false
  try { return (await redis<number>("SISMEMBER", APPROVED, norm(email))) === 1 } catch { return false }
}

/** 記錄申請；同一個人只在第一次回傳 true（避免重複寄信） */
export async function addPending(email: string, name: string) {
  const e = norm(email)
  if ((await redis<number>("HLEN", PENDING)) >= MAX_PENDING) return false
  const value = JSON.stringify({ email: e, name: name.slice(0, 80), at: new Date().toISOString() })
  return (await redis<number>("HSETNX", PENDING, e, value)) === 1
}

export async function listPending(): Promise<Pending[]> {
  const flat = await redis<string[]>("HGETALL", PENDING)
  return flat.filter((_, i) => i % 2 === 1).map(v => JSON.parse(v) as Pending).sort((a, b) => b.at.localeCompare(a.at))
}

export const listApproved = async () => (await redis<string[]>("SMEMBERS", APPROVED)).sort()

export async function approve(email: string) {
  await redis("SADD", APPROVED, norm(email))
  await redis("HDEL", PENDING, norm(email))
}
export const reject = (email: string) => redis("HDEL", PENDING, norm(email))
export const revoke = (email: string) => redis("SREM", APPROVED, norm(email))

/** 寄通知信給管理者。寄失敗回傳 false，不影響登入流程 */
export async function notifyAdmin(email: string, name: string, origin: string) {
  const key = process.env.RESEND_API_KEY
  if (!key || !adminEmail()) return false
  try {
    const r = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from: "KEYPO 報告產生器 <onboarding@resend.dev>",
        to: [adminEmail()],
        subject: `有人申請使用 KEYPO 報告產生器：${email}`,
        text: `${name || "（未提供姓名）"} <${email}> 第一次嘗試登入，目前尚未開通。\n\n到管理頁核准或拒絕：\n${origin}/admin\n\n不認識這個人的話，請按拒絕。`,
      }),
    })
    return r.ok
  } catch { return false }
}

import { auth } from "@/auth"
import { revalidatePath } from "next/cache"
import { notFound } from "next/navigation"
import { approve, isAdmin, listApproved, listPending, reject, revoke, storeReady } from "@/lib/access"

export const instant = false

async function act(form: FormData) {
  "use server"
  const session = await auth()
  if (!isAdmin(session?.user?.email)) throw new Error("只有管理者可以操作")
  const email = String(form.get("email") || "")
  const fn = { approve, reject, revoke }[String(form.get("op")) as "approve" | "reject" | "revoke"]
  if (email && fn) await fn(email)
  revalidatePath("/admin")
}

function Btn({ email, op, label, color }: { email: string; op: string; label: string; color: string }) {
  return (
    <form action={act}>
      <input type="hidden" name="email" value={email} />
      <input type="hidden" name="op" value={op} />
      <button type="submit" style={{ background: color, color: "#fff", fontWeight: 700, border: 0, borderRadius: 8, padding: "8px 18px", cursor: "pointer" }}>{label}</button>
    </form>
  )
}

const card: React.CSSProperties = { background: "#fff", borderRadius: 14, padding: 20, marginTop: 14, boxShadow: "0 4px 18px rgba(0,0,0,.08)" }
const row: React.CSSProperties = { display: "flex", flexWrap: "wrap", alignItems: "center", gap: 10, padding: "10px 0", borderTop: "1px solid #eef1f4" }

export default async function AdminPage() {
  const session = await auth()
  if (!isAdmin(session?.user?.email)) notFound()

  const ready = storeReady()
  const [pending, approved] = ready ? await Promise.all([listPending(), listApproved()]) : [[], []]

  return (
    <main style={{ maxWidth: 720, margin: "0 auto", padding: 20, color: "#15191c" }}>
      <a href="/" style={{ color: "#459592", fontWeight: 700 }}>← 回報告產生器</a>
      <h1 style={{ fontSize: 24, fontWeight: 900, marginTop: 10 }}>帳號開通管理</h1>
      {!ready && <div style={{ ...card, color: "#c0392b", fontWeight: 700 }}>名單資料庫尚未設定，請先在 Vercel 完成設定並重新部署。</div>}

      <section style={card}>
        <h2 style={{ fontWeight: 800, marginBottom: 6 }}>等待開通（{pending.length}）</h2>
        {pending.length === 0 && <p style={{ color: "#5d676d" }}>目前沒有申請。</p>}
        {pending.map(p => (
          <div key={p.email} style={row}>
            <div style={{ flex: 1, minWidth: 220 }}>
              <strong>{p.email}</strong>
              <div style={{ fontSize: 13, color: "#5d676d" }}>{p.name}　{new Date(p.at).toLocaleString("zh-TW", { timeZone: "Asia/Taipei" })}</div>
            </div>
            <Btn email={p.email} op="approve" label="核准" color="#459592" />
            <Btn email={p.email} op="reject" label="拒絕" color="#777" />
          </div>
        ))}
      </section>

      <section style={card}>
        <h2 style={{ fontWeight: 800, marginBottom: 6 }}>已開通（{approved.length}）</h2>
        <p style={{ fontSize: 13, color: "#5d676d", marginBottom: 6 }}>這裡只列出在本頁核准的帳號；公司網域或寫在 Vercel 名單裡的帳號不會顯示。</p>
        {approved.map(e => (
          <div key={e} style={row}>
            <strong style={{ flex: 1 }}>{e}</strong>
            <Btn email={e} op="revoke" label="移除權限" color="#c0392b" />
          </div>
        ))}
      </section>
    </main>
  )
}

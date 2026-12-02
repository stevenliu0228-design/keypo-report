import { auth } from "@/auth"
import { signOut } from "@/auth"

export const instant = false

export default async function HomePage() {
  const session = await auth()

  return (
    <div className="min-h-screen" style={{ background: "#F3F5F9" }}>
      <header className="bg-white shadow-sm px-6 py-4 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 rounded flex items-center justify-center" style={{ background: "#459592" }}>
            <span className="text-white font-bold text-sm">T</span>
          </div>
          <h1 className="font-bold text-gray-800">KEYPO 聲量報告產生器</h1>
        </div>
        <div className="flex items-center gap-4">
          <span className="text-sm text-gray-600">{session?.user?.email}</span>
          <form action={async () => { "use server"; await signOut({ redirectTo: "/login" }) }}>
            <button type="submit" className="text-sm text-gray-500 hover:text-gray-700">登出</button>
          </form>
        </div>
      </header>

      <main className="max-w-4xl mx-auto py-12 px-6">
        <div className="bg-white rounded-2xl shadow-sm p-8 text-center">
          <h2 className="text-2xl font-bold text-gray-800 mb-2">🚧 建置中</h2>
          <p className="text-gray-500">第一階段（骨架與登入）已完成。</p>
          <p className="text-gray-500 mt-1">第二階段（KEYDATA 代理＋報告產生）開發中。</p>
        </div>
      </main>
    </div>
  )
}

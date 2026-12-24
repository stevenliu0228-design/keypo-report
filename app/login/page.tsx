import { signIn } from "@/auth"

export const instant = false

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ pending?: string; error?: string }> }) {
  const { pending, error } = await searchParams
  return (
    <div className="min-h-screen flex items-center justify-center" style={{ background: "#F3F5F9" }}>
      <div className="bg-white rounded-2xl shadow-lg p-10 w-full max-w-sm text-center">
        <div className="mb-6">
          <div className="w-16 h-16 rounded-full mx-auto mb-4 flex items-center justify-center" style={{ background: "#459592" }}>
            <span className="text-white text-2xl font-bold">T</span>
          </div>
          <h1 className="text-xl font-bold text-gray-800">KEYPO 聲量報告產生器</h1>
          <p className="text-sm text-gray-500 mt-1">翠克數位行銷 內部工具</p>
        </div>

        {pending && (
          <p role="status" className="text-sm font-bold rounded-lg p-3 mb-4" style={{ background: "#fffbe6", border: "1.5px solid #FFD60A", color: "#15191c" }}>
            已送出開通申請。請通知管理者核准，核准後再按一次下方按鈕登入。
          </p>
        )}
        {error && (
          <p role="alert" className="text-sm font-bold mb-4" style={{ color: "#c0392b" }}>
            這個帳號無法登入，請聯絡管理者。
          </p>
        )}

        <form
          action={async () => {
            "use server"
            await signIn("google", { redirectTo: "/" })
          }}
        >
          <button
            type="submit"
            className="w-full flex items-center justify-center gap-3 py-3 px-4 rounded-lg border border-gray-300 hover:bg-gray-50 transition-colors font-medium text-gray-700"
          >
            <svg width="20" height="20" viewBox="0 0 48 48">
              <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/>
              <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/>
              <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/>
              <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.18 1.48-4.97 2.31-8.16 2.31-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/>
            </svg>
            使用 Google 帳號登入
          </button>
        </form>

        <p className="text-xs text-gray-400 mt-6">僅限翠克數位行銷員工使用</p>
      </div>
    </div>
  )
}

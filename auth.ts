import NextAuth from "next-auth"
import Google from "next-auth/providers/google"
import { headers } from "next/headers"
import { addPending, isApproved, isFixedAllowed, notifyAdmin, storeReady } from "@/lib/access"

export const { handlers, auth, signIn, signOut } = NextAuth({
  providers: [
    Google({
      clientId: process.env.AUTH_GOOGLE_ID!,
      clientSecret: process.env.AUTH_GOOGLE_SECRET!,
    }),
  ],
  callbacks: {
    async signIn({ user, profile }) {
      const email = user.email || ""
      if (!email || profile?.email_verified === false) return false
      if (isFixedAllowed(email) || (await isApproved(email))) return true
      if (!storeReady()) return false
      // 名單外第一次登入：記錄申請並通知管理者
      try {
        if (await addPending(email, user.name || "")) {
          const h = await headers()
          const origin = `${h.get("x-forwarded-proto") || "https"}://${h.get("x-forwarded-host") || h.get("host")}`
          await notifyAdmin(email, user.name || "", origin)
        }
        return "/login?pending=1"
      } catch {
        return false
      }
    },
    // 每次都重新確認權限，管理頁移除後立即失效
    async jwt({ token }) {
      const email = token.email || ""
      return email && (isFixedAllowed(email) || (await isApproved(email))) ? token : null
    },
    async session({ session, token }) {
      if (session.user && token.sub) {
        session.user.id = token.sub
      }
      return session
    },
  },
  pages: {
    signIn: "/login",
    error: "/login",
  },
})

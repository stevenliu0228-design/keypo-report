import NextAuth from "next-auth"
import Google from "next-auth/providers/google"

const allowedEmails = (process.env.ALLOWED_EMAILS || "").split(",").map(e => e.trim()).filter(Boolean)
const allowedDomain = process.env.ALLOWED_DOMAIN || ""

export const { handlers, auth, signIn, signOut } = NextAuth({
  providers: [
    Google({
      clientId: process.env.AUTH_GOOGLE_ID!,
      clientSecret: process.env.AUTH_GOOGLE_SECRET!,
    }),
  ],
  callbacks: {
    async signIn({ user }) {
      const email = user.email || ""
      if (allowedEmails.includes(email)) return true
      if (allowedDomain && email.endsWith("@" + allowedDomain)) return true
      return false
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

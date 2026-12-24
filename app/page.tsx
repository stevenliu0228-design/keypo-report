export const instant = false

import { Suspense } from "react"
import HomeClient from "./HomeClient"
import { auth } from "@/auth"
import { isAdmin } from "@/lib/access"

export default async function Page() {
  const admin = isAdmin((await auth())?.user?.email)
  return (
    <Suspense>
      <HomeClient isAdmin={admin} />
    </Suspense>
  )
}

"use client"
import Guide from "./Guide"
import { useState, useEffect, useRef, useCallback } from "react"
import { build, findPeaks, posTerms, overlaps, type SlideData, type ReportData } from "@/lib/slides"

/* helpers */
const esc = (s: unknown) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
const fmt = (n: unknown) => Number(n || 0).toLocaleString("zh-TW")
const kwEsc = (w: string) => String(w).trim().replace(/\s+/g, "").replace(/[&|!?*~()\\]/g, m => "\\" + m)

function localCheck(k: string) {
  if (/[｜＆！（）～？＊]/.test(k)) return "含全形符號，請改用半形"
  let d = 0
  for (const ch of k) { if (ch === "(") d++; if (ch === ")") d--; if (d < 0) return "括號不對稱" }
  if (d) return "括號不對稱"
  if (/^[|&!]|[|&]$/.test(k.trim())) return "運算符號不可放在開頭或結尾"
  if (/!\([^)]*![^)]*\)/.test(k)) return "排除多個詞請寫 !(A|B)，不是 !(A!B)"
  return ""
}

function lastMonthRange() {
  const now = new Date()
  const y = now.getMonth() === 0 ? now.getFullYear() - 1 : now.getFullYear()
  const m = now.getMonth() === 0 ? 12 : now.getMonth()
  const last = new Date(y, m, 0).getDate()
  const mm = String(m).padStart(2, "0")
  return { sd: `${y}-${mm}-01`, ed: `${y}-${mm}-${last}` }
}

type StepStatus = { text: string; status: "run" | "ok" | "err" }
type Post = {
  media?: string; category?: string; author?: string; link?: string
  engagement?: { comments?: number; likes?: number }; title?: string; content?: string
  _type?: string; post_type?: string; published_at?: string
}
type FinderItem = { w: string; source: string; why: string }
type FinderResult = { brand: FinderItem[]; product: FinderItem[]; exclude: FinderItem[] }
type NoiseItem = { label: string; reason: string; terms: string[]; accounts: string[]; ids: number[] }

async function apiCall(tool: string, input: object): Promise<unknown> {
  const r = await fetch("/api/keydata", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ tool, input }),
  })
  const data = await r.json()
  if (!r.ok) {
    const code = data?.error?.code || ""
    const msg = data?.error?.message || "API 錯誤"
    if (r.status === 401) throw new Error("登入已過期，請重新整理頁面後再登入")
    if (r.status === 429) throw new Error(msg)
    if (r.status === 502) throw new Error("KEYDATA 資料來源暫時無法連線，請稍後重試（" + msg + "）")
    throw new Error(code ? `[${code}] ${msg}` : msg)
  }
  return data
}

async function aiCall(task: string, input: object): Promise<unknown> {
  const r = await fetch("/api/ai", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ task, input }),
  })
  const data = await r.json()
  if (!r.ok) throw new Error(data?.error?.message || "AI 錯誤")
  return data
}

export default function HomePage({ isAdmin = false }: { isAdmin?: boolean }) {
  const [brand, setBrand] = useState("上野烤肉飯")
  const [kw, setKw] = useState("上野烤肉飯")
  const [sd, setSd] = useState(() => lastMonthRange().sd)
  const [ed, setEd] = useState(() => lastMonthRange().ed)
  const [srcs, setSrcs] = useState({ NEWS: true, SM: true, BBS: true, BLOG: true })
  const [kwMsg, setKwMsg] = useState({ text: "", ok: true })
  const [steps, setSteps] = useState<StepStatus[]>([])
  const [slides, setSlides] = useState<SlideData[]>([])
  const [running, setRunning] = useState(false)
  const [ranOnce, setRanOnce] = useState(false)
  const [exclAccts, setExclAccts] = useState<string[]>([])
  const [reportHeader, setReportHeader] = useState("")
  const deckRef = useRef<HTMLDivElement>(null)
  const kwRef = useRef<HTMLTextAreaElement>(null)

  // Finder state
  const [siteUrl, setSiteUrl] = useState("")
  const [siteText, setSiteText] = useState("")
  const [siteLoading, setSiteLoading] = useState(false)
  const [siteErr, setSiteErr] = useState("")
  const [finderLoading, setFinderLoading] = useState(false)
  const [finderMsg, setFinderMsg] = useState({ text: "", ok: true })
  const [finderResult, setFinderResult] = useState<FinderResult | null>(null)
  const [brandChecked, setBrandChecked] = useState<string[]>([])
  const [productChecked, setProductChecked] = useState<string[]>([])
  const [excludeChecked, setExcludeChecked] = useState<string[]>([])
  const [productMode, setProductMode] = useState<"and" | "or">("and")
  const [brandExtra, setBrandExtra] = useState("")
  const [productExtra, setProductExtra] = useState("")
  const [excludeExtra, setExcludeExtra] = useState("")
  const [extraBrands, setExtraBrands] = useState<string[]>([])
  const [extraProducts, setExtraProducts] = useState<string[]>([])
  const [extraExcludes, setExtraExcludes] = useState<string[]>([])

  // Noise state
  const [noiseLoading, setNoiseLoading] = useState(false)
  const [noiseArts, setNoiseArts] = useState<Post[]>([])
  const [noiseOv, setNoiseOv] = useState<{ v: string; ids: number[] }[]>([])
  const [noiseAI, setNoiseAI] = useState<NoiseItem[]>([])
  const [noiseNote, setNoiseNote] = useState("")
  const [noiseOvChecked, setNoiseOvChecked] = useState<boolean[]>([])
  const [noiseJChecked, setNoiseJChecked] = useState<boolean[]>([])
  const [showNoiseOut, setShowNoiseOut] = useState(false)
  const [exclAcctNote, setExclAcctNote] = useState("")

  // NL translate state
  const [trDesc, setTrDesc] = useState("")
  const [method, setMethod] = useState<"A" | "B" | "C">("A")
  const [noiseMsg, setNoiseMsg] = useState({ text: "", ok: true })
  const [trLoading, setTrLoading] = useState(false)
  const [trResult, setTrResult] = useState<{ q: string; explain: string[]; err: string; total?: number } | null>(null)

  // ovwarn after generate
  const [ovwarn, setOvwarn] = useState<{ v: string; ids: number[] }[]>([])
  const [ovChecked, setOvChecked] = useState<boolean[]>([])

  // draft auto-restore on mount
  useEffect(() => {
    try {
      const raw = localStorage.getItem("keypo-draft")
      if (!raw) return
      const d = JSON.parse(raw) as { brand?: string; kw?: string; sd?: string; ed?: string; srcs?: typeof srcs }
      if (d.brand) setBrand(d.brand)
      if (d.kw) setKw(d.kw)
      if (d.sd) setSd(d.sd)
      if (d.ed) setEd(d.ed)
      if (d.srcs) setSrcs(d.srcs)
    } catch {}
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // draft auto-save on change
  useEffect(() => {
    try { localStorage.setItem("keypo-draft", JSON.stringify({ brand, kw, sd, ed, srcs })) } catch {}
  }, [brand, kw, sd, ed, srcs])

  // resize slides to fit container
  useEffect(() => {
    const fit = () => {
      deckRef.current?.querySelectorAll<HTMLElement>(".frame").forEach(f => {
        const s = f.firstElementChild as HTMLElement
        if (s) s.style.transform = `scale(${f.clientWidth / 1600})`
      })
    }
    fit()
    const ro = new ResizeObserver(fit)
    if (deckRef.current) ro.observe(deckRef.current)
    return () => ro.disconnect()
  }, [slides])

  useEffect(() => {
    deckRef.current?.querySelectorAll<HTMLElement>(".ph").forEach(p => {
      p.parentElement?.addEventListener("focus", e => {
        const ph = (e.target as HTMLElement).querySelector(".ph")
        if (ph) ph.remove()
      }, { once: true })
    })
  }, [slides])

  // clear exclAccts when kw changes manually
  const handleKwChange = (v: string) => {
    setKw(v)
    setExclAccts([])
    setExclAcctNote("")
    const e = localCheck(v.trim())
    setKwMsg({ text: e, ok: !e })
  }

  const searchType = Object.entries(srcs).filter(([, v]) => v).map(([k]) => k).join(",") || "NEWS,SM,BBS,BLOG"

  const addStep = useCallback((text: string, status: StepStatus["status"] = "run") => {
    setSteps(prev => [...prev, { text, status }])
    return (s: "ok" | "err", m?: string) => setSteps(prev => prev.map((p, i) => i === prev.length - 1 ? { text: m ? text + "：" + m : text, status: s } : p))
  }, [])

  /* ── 官網抓取 ── */
  async function fetchSite() {
    if (!siteUrl.trim()) return
    setSiteLoading(true); setSiteErr(""); setSiteText("")
    try {
      const r = await fetch("/api/site", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: siteUrl }),
      })
      const data = await r.json() as { title?: string; fullText?: string; error?: { message: string } }
      if (!r.ok) { setSiteErr(data?.error?.message || "無法載入網站"); setSiteLoading(false); return }
      if (data.fullText) {
        setSiteText(data.fullText)
      } else {
        setSiteErr("抓不到文字，請直接貼官網內容到下方文字框")
      }
      if (data.title && !brand) setBrand(data.title.split(/[｜|–—|-]/)[0].trim())
    } catch (e) { setSiteErr(String((e as Error).message)) }
    setSiteLoading(false)
  }

  /* ── 找出關鍵字 ── */
  async function runFinder() {
    if (!brand) { setFinderMsg({ text: "請先填寫品牌名稱", ok: false }); return }
    setFinderLoading(true); setFinderMsg({ text: "查詢 KEYPO 網友討論詞…", ok: true }); setFinderResult(null)
    const base = { keyword: kwEsc(brand), start_date: sd.replace(/-/g, ""), end_date: ed.replace(/-/g, ""), search_type: "NEWS,SM,BBS,BLOG" }
    let hot: string[] = [], con: string[] = [], net: string[] = []
    try { hot = ((await apiCall("hot_keyword", { ...base, top_k: 50 }) as { results?: { items?: { name: string }[] } }).results?.items || []).map(i => i.name) } catch {}
    try { con = ((await apiCall("concept_explore", { ...base, top_k: 20 }) as { results?: { items?: { name: string }[] } }).results?.items || []).map(i => i.name) } catch {}
    try { net = ((await apiCall("keyword_network", { ...base, top_k: 10 }) as { results?: { nodes?: { name: string; related?: ({ name?: string } | string)[] }[] } }).results?.nodes || []).flatMap(n => [n.name, ...(n.related || []).map(r => typeof r === "string" ? r : r.name || "")]) } catch {}
    const discussion = [...new Set([...hot, ...con, ...net])].filter(Boolean)
    setFinderMsg({ text: "AI 整理關鍵字…", ok: true })
    try {
      const r = await aiCall("finder", { brand, site: siteText.slice(0, 8000), discussion }) as FinderResult
      setFinderResult(r)
      setBrandChecked((r.brand || []).slice(0, 3).map(i => i.w))
      setProductChecked([])
      setExcludeChecked([])
      setExtraBrands([]); setExtraProducts([]); setExtraExcludes([])
      setFinderMsg({ text: "勾選要用的詞，再按「組成布林語法」", ok: true })
    } catch (e) { setFinderMsg({ text: "整理失敗：" + (e as Error).message, ok: false }) }
    setFinderLoading(false)
  }

  /* ── 組成布林語法 ── */
  function buildBoolSyntax() {
    const G = (a: string[]) => a.length > 1 ? "(" + a.join("|") + ")" : a[0]
    const b = [...brandChecked, ...extraBrands].map(kwEsc).filter(Boolean)
    const p = [...productChecked, ...extraProducts].map(kwEsc).filter(Boolean)
    const x = [...excludeChecked, ...extraExcludes].map(kwEsc).filter(Boolean)
    if (!b.length && !p.length) { setFinderMsg({ text: "請至少勾選一個品牌字或產品字", ok: false }); return }
    let q = (productMode === "or" || !b.length) ? G([...b, ...p]) : p.length ? "(" + G(b) + "&" + G(p) + ")" : G(b)
    if (x.length) q += "!" + G(x)
    setKw(q)
    setExclAccts([]); setExclAcctNote("")
    checkKw(q, [])
  }

  /* ── 雜訊檢查 ── */
  async function runNoise() {
    const k = kw.trim().replace(/\s*\n\s*/g, "")
    if (!k) return
    const le = localCheck(k)
    if (le) { setNoiseMsg({ text: le, ok: false }); return }
    setNoiseLoading(true); setShowNoiseOut(false); setNoiseMsg({ text: "抽樣主文中…", ok: true })
    try {
      const base = { keyword: k, start_date: sd.replace(/-/g, ""), end_date: ed.replace(/-/g, ""), search_type: searchType }
      if (exclAccts.length) Object.assign(base, { author_filter: exclAccts.map(a => "!" + a).join(",") })
      let arts: Post[] = []
      for (let pg = 1; pg <= 4; pg++) {
        const r = await apiCall("textlist", { ...base, post_type: "post", page: pg }) as { results?: Post[]; meta?: { total_pages?: number } }
        arts = arts.concat(r.results || [])
        if ((r.meta?.total_pages || 1) <= pg) break
      }
      if (!arts.length) { setNoiseMsg({ text: "期間內沒有抓到主文", ok: false }); setNoiseLoading(false); return }

      // Only check brand-name terms to avoid false positives (G4 fix)
      const brandTerms = posTerms(k).filter(t => t.length >= 2 && (t === brand || brand.includes(t) || t.includes(brand)))
      const termsToCheck = brandTerms.length ? brandTerms : posTerms(k).slice(0, 1)
      const ov = overlaps(arts, termsToCheck)

      setNoiseArts(arts)
      setNoiseOv(ov)
      setNoiseMsg({ text: `AI 判讀 ${arts.length} 篇主文…`, ok: true })

      let nzItems: NoiseItem[] = [], nzNote = ""
      try {
        const list = arts.map((a, i) => ({ i, t: String((a.title || "") + " " + (a.content || "")).replace(/\s+/g, " ").slice(0, 180), src: (a.media || "") + "/" + (a.category || a.author || "") }))
        const aiRes = await aiCall("noise", { brand, keyword: k, ov: ov.map(o => ({ v: o.v, count: o.ids.length })), posts: list }) as { noise?: NoiseItem[]; note?: string }
        nzItems = aiRes.noise || []
        nzNote = aiRes.note || ""
      } catch { nzNote = "AI 判讀未完成，以下只列程式比對結果。" }

      const aiTerms = new Set(nzItems.flatMap(n => n.terms || []))
      setNoiseAI(nzItems)
      setNoiseNote(nzNote)
      setNoiseOvChecked(ov.map(o => aiTerms.has(o.v)))
      setNoiseJChecked(nzItems.map(() => true))
      setShowNoiseOut(true)
      setNoiseMsg({ text: "", ok: true })
    } catch (e) { setNoiseMsg({ text: "雜訊檢查失敗：" + (e as Error).message, ok: false }) }
    setNoiseLoading(false)
  }

  /* ── 套用雜訊排除 ── */
  function applyNoise() {
    const pickedJ = noiseAI.filter((_, j) => noiseJChecked[j])
    const terms = [...new Set([
      ...pickedJ.flatMap(n => n.terms || []),
      ...noiseOv.filter((_, j) => noiseOvChecked[j]).map(o => o.v)
    ])].map(kwEsc).filter(Boolean)
    const accts = [...new Set(pickedJ.flatMap(n => n.accounts || []))]
    let q = kw.trim()
    if (terms.length) q = (/[|&!~]/.test(q) ? "(" + q + ")" : q) + "!" + (terms.length > 1 ? "(" + terms.join("|") + ")" : terms[0])
    setKw(q)
    const newAccts = [...new Set([...exclAccts, ...accts])]
    setExclAccts(newAccts)
    const note = newAccts.length ? "另外會排除帳號：" + newAccts.join("、") : ""
    setExclAcctNote(note)
    setShowNoiseOut(false)
    checkKw(q, newAccts)
  }

  /* ── 語法檢查 ── */
  async function checkKw(q = kw, accts = exclAccts) {
    const k = q.trim().replace(/\s*\n\s*/g, "")
    if (!k) return
    const le = localCheck(k)
    if (le) { setKwMsg({ text: le, ok: false }); return }
    setKwMsg({ text: "檢查中…", ok: true })
    try {
      const r = await apiCall("keyword", {
        ...(accts.length ? { author_filter: accts.map(a => "!" + a).join(",") } : {}),
        keyword: k,
        start_date: sd.replace(/-/g, ""), end_date: ed.replace(/-/g, ""),
        search_type: searchType
      }) as { results?: { total?: number; query_valid?: boolean; reason?: string } }
      const x = r.results || {}
      if (x.query_valid === false) setKwMsg({ text: "語法錯誤：" + (x.reason || ""), ok: false })
      else setKwMsg({ text: `語法正確，期間內命中 ${fmt(x.total)} 則`, ok: true })
    } catch (e) { setKwMsg({ text: String((e as Error).message), ok: false }) }
  }

  /* ── NL 轉布林 ── */
  async function runTranslate(fixData?: { q: string; err: string }) {
    if (!trDesc.trim()) return
    setTrLoading(true); setTrResult(null)
    try {
      let r = await aiCall("translate", { desc: trDesc, ...(fixData ? { fix: fixData } : {}) }) as { query?: string; explain?: string[] }
      let q = String(r.query || "").trim()
      let err = localCheck(q), chkTotal: number | undefined

      // auto-fix once if syntax error
      if (err) {
        const r2 = await aiCall("translate", { desc: trDesc, fix: { q, err } }) as { query?: string; explain?: string[] }
        q = String(r2.query || "").trim(); r = r2
        err = localCheck(q)
      }

      if (!err) {
        try {
          const ckr = await apiCall("keyword", { keyword: q, start_date: sd.replace(/-/g, ""), end_date: ed.replace(/-/g, ""), search_type: searchType }) as { results?: { total?: number; query_valid?: boolean; reason?: string } }
          if (ckr.results?.query_valid === false) err = ckr.results.reason || "語法錯誤"
          else chkTotal = ckr.results?.total
        } catch {}
      }

      setTrResult({ q, explain: r.explain || [], err, total: chkTotal })
    } catch (e) { setTrResult({ q: "", explain: [], err: (e as Error).message }) }
    setTrLoading(false)
  }

  /* ── 套用 NL 結果 ── */
  function applyTr() {
    if (!trResult?.q) return
    setKw(trResult.q)
    setExclAccts([]); setExclAcctNote("")
  }

  /* ── 產生報告 ── */
  async function generate() {
    const k = kw.trim().replace(/\s*\n\s*/g, "")
    if (!k || !brand) return
    const le = localCheck(k)
    if (le) { setKwMsg({ text: le, ok: false }); return }
    setRunning(true); setSteps([]); setSlides([]); setOvwarn([]); setOvChecked([]); setReportHeader("")

    const base: Record<string, unknown> = { keyword: k, start_date: sd.replace(/-/g, ""), end_date: ed.replace(/-/g, ""), search_type: searchType }
    if (exclAccts.length) base.author_filter = exclAccts.map(a => "!" + a).join(",")

    const CN = ["", "一", "二", "三", "四", "五", "六", "七", "八", "九", "十", "十一", "十二"]
    const a = +sd.slice(5, 7), b = +ed.slice(5, 7)
    const period = a === b ? CN[a] + "月" : CN[a] + "-" + CN[b] + "月"

    try {
      // 1 keyword_check
      let st = addStep("1. 語法驗證")
      const ckr = await apiCall("keyword_check", { keywords: [k] }) as { results?: { query_valid?: boolean; reason?: string } }
      if (ckr.results?.query_valid === false) { st("err", ckr.results.reason || "語法錯誤"); setRunning(false); return }
      st("ok")

      // 2 volume_trend
      st = addStep("2. 抓取討論趨勢")
      const vtr = await apiCall("volume_trend", base) as { results?: { date?: string[]; series?: { key: string; g: number[] }[]; total?: number } }
      const vt = { date: vtr.results?.date || [], series: vtr.results?.series || [{ key: "total", g: [] }], total: vtr.results?.total || 0 }
      st("ok", fmt(vt.total) + " 則")

      // F1: period truncation warning
      const gotFirst = vt.date[0]
      if (gotFirst && gotFirst > sd) {
        setSteps(prev => [...prev, { text: `⚠️ KEYDATA 只回傳 ${gotFirst} 起的資料，報告內容以實際回傳區間為準。`, status: "ok" }])
      }

      // 3 volume_distribution
      st = addStep("3. 抓取聲量分佈")
      const vdr = await apiCall("volume_distribution", base) as { results?: { series?: { key: string; t: number }[] } }
      const vd = { series: vdr.results?.series || [] }
      st("ok")

      // 4 data_source_ranking
      st = addStep("4. 抓取平台排名")
      const dsrr = await apiCall("data_source_ranking", { ...base, search_type: "SM,BBS", top_k: 15 }) as { results?: { by_type?: { key: string; sources: { name: string; count: number }[] }[] } }
      const dsr = { results: { by_type: dsrr.results?.by_type || [] } }
      st("ok")

      // 5 textlist
      st = addStep("5. 抓取貼文列表")
      let allPosts: Post[] = []
      for (let pg = 1; pg <= 6; pg++) {
        const r = await apiCall("textlist", { ...base, post_type: "post", page: pg }) as { results?: Post[]; meta?: { total_pages?: number } }
        allPosts = allPosts.concat(r.results || [])
        if ((r.meta?.total_pages || 1) <= pg) break
      }
      // G3: dedupe + skip 0 engagement
      const byPlatC: Record<string, Post[]> = {}, byPlatL: Record<string, Post[]> = {}
      allPosts.forEach(p => {
        const pl = String(p.media || "other")
        ;(byPlatC[pl] = byPlatC[pl] || []).push(p)
        ;(byPlatL[pl] = byPlatL[pl] || []).push(p)
      })
      const topC = Object.values(byPlatC).map(ps => ps.sort((a, bx) => (bx.engagement?.comments || 0) - (a.engagement?.comments || 0))[0]).filter(p => (p?.engagement?.comments || 0) > 0).sort((a, bx) => (bx.engagement?.comments || 0) - (a.engagement?.comments || 0)).slice(0, 8)
      const topL = Object.values(byPlatL).map(ps => ps.sort((a, bx) => (bx.engagement?.likes || 0) - (a.engagement?.likes || 0))[0]).filter(p => (p?.engagement?.likes || 0) > 0).sort((a, bx) => (bx.engagement?.likes || 0) - (a.engagement?.likes || 0)).slice(0, 8)
      st("ok", allPosts.length + " 篇")

      // ovwarn: only check brand terms (G4)
      const brandTerms = posTerms(k).filter(t => t.length >= 2 && (t === brand || brand.includes(t) || t.includes(brand)))
      const termsForOv = brandTerms.length ? brandTerms : posTerms(k).slice(0, 1)
      const ovr = overlaps(allPosts, termsForOv)

      // 6 spread_trend - G5: use prototype's dayInterval formula, top 10 channels
      st = addStep("6. 抓取傳播趨勢")
      const dint = vt.date.length <= 10 ? 1 : vt.date.length <= 45 ? 10 : 30
      const spr = await apiCall("spread_trend", { ...base, day_interval: dint, top_k: 25, sort: "total" }) as { results?: { periods?: string[]; channels?: { source: string; name: string; g: number[] }[]; max_value?: number } }
      // Sort channels by total volume, keep top 10
      const allChans = spr.results?.channels || []
      const sortedChans = allChans.sort((a, bx) => bx.g.reduce((s, v) => s + v, 0) - a.g.reduce((s, v) => s + v, 0)).slice(0, 10)
      const sp = { periods: spr.results?.periods || [], channels: sortedChans, max_value: spr.results?.max_value || 1 }
      st("ok")

      // 7 opinion_leader - G1: use results.leaders
      st = addStep("7. 抓取關鍵領袖")
      const olr = await apiCall("opinion_leader", { ...base, top_k: 50 }) as { results?: { leaders?: { rank?: number; source: string; name: string; channel_type?: string; likes: number; replies: number; posts: number }[] } }
      const ol = olr.results?.leaders || []
      st("ok")

      // 8 hot_keyword
      st = addStep("8. 抓取熱門關鍵字")
      const hkr = await apiCall("hot_keyword", { ...base, top_k: 60, match_frontend: true }) as { results?: { items?: { name: string; font_size?: number; value?: number }[] } }
      const hk = hkr.results?.items || []
      st("ok")

      // 9 sentiment (no author_filter)
      st = addStep("9. 抓取好感度")
      const ser = await apiCall("sentiment", { keyword: k, start_date: String(base.start_date), end_date: String(base.end_date), search_type: searchType }) as { results?: { date?: string[]; series?: { key: string; g: number[]; t: number; pc: number }[] } }
      const se = { date: ser.results?.date || [], series: ser.results?.series || [] }
      st("ok")

      // 10 interaction_power - G2: use results.topics[0]
      st = addStep("10. 抓取互動力")
      const ipr = await apiCall("interaction_power", base) as { results?: { topics?: ReportData["ip"][] } }
      const ip = (ipr.results?.topics?.[0] || {}) as ReportData["ip"]
      st("ok")

      // find peaks
      const rawPeaks = findPeaks(vt.date, vt.series[0]?.g || [])
      const peaks: { i: number; label: string; url?: string }[] = rawPeaks.map(p => ({ i: p.i, label: vt.date[p.i]?.slice(5).replace("-", "/") + "\n高峰" }))

      // fetch peak day articles for AI annotate
      st = addStep("11. 高峰日文章")
      const pkWithPosts: { i: number; date: string; v: number; posts: Post[] }[] = []
      for (const p of rawPeaks) {
        const d = vt.date[p.i]
        const hasLink = (x: Post) => /^https:\/\//.test(x.link || "")
        let dayPosts = allPosts.filter(x => (x.published_at || "").slice(0, 10) === d && hasLink(x))
        if (dayPosts.length < 2) {
          try {
            // 不限主文：很多高峰日只有回文或分享，限主文會抓到 0 篇
            const day = d.replace(/-/g, "")
            const r2 = await apiCall("textlist", { ...base, start_date: day, end_date: day, page: 1 }) as { results?: Post[] }
            dayPosts = dayPosts.concat((r2.results || []).filter(hasLink))
          } catch {}
        }
        const eng = (x: Post) => (x.engagement?.comments || 0) + (x.engagement?.likes || 0)
        dayPosts = [...new Map(dayPosts.map(x => [x.link, x])).values()].sort((x, y) => eng(y) - eng(x)).slice(0, 5)
        pkWithPosts.push({ i: p.i, date: d, v: vt.series[0]?.g?.[p.i] || 0, posts: dayPosts })
        const hit = dayPosts.find(x => /^https:\/\//.test(x.link || ""))
        const pk = peaks.find(q => q.i === p.i)
        if (pk && hit) pk.url = hit.link
      }
      st("ok", pkWithPosts.length + " 個高峰，" + peaks.filter(q => q.url).length + " 個有文章連結")

      // AI annotate - auto during generate (C)
      st = addStep("12. AI 標註高峰與貼文類型")
      const uniq = [...new Map([...topC, ...topL].map(p => [p.link, p])).values()]
      try {
        const aiRes = await aiCall("annotate", {
          brand,
          peaks: pkWithPosts.map(p => ({ date: p.date, volume: p.v, posts: p.posts.map(x => ({ title: String(x.title || "").slice(0, 90), source: x.category || x.media })) })),
          posts: uniq.map((x, id) => ({ id, title: String(x.title || "").slice(0, 120), source: x.category || x.media }))
        }) as { peaks?: { date: string; label: string; post?: number }[]; types?: { id: number; label: string }[] }

        ;(aiRes.peaks || []).forEach(o => {
          const p = peaks.find(q => vt.date[q.i] === o.date)
          if (p) {
            p.label = String(o.label || "").replace(/\\n/g, "\n")
            const pw = pkWithPosts.find(q => q.i === p.i)?.posts[o.post ?? -1]
            if (pw && /^https:\/\//.test(pw.link || "")) p.url = pw.link
          }
        })
        ;(aiRes.types || []).forEach(o => {
          const p = uniq[o.id]
          if (p) p._type = String(o.label || "").replace(/\\n/g, "\n")
        })
        st("ok")
      } catch (x) {
        const msg = (x as Error).message || "未完成"
        st("err", msg.includes("not_granted") ? "未允許，標註請自行填寫" : msg)
      }

      // build slides
      st = addStep("產生投影片")
      const D: ReportData = { brand, period, vt, vd, dsr, topC, topL, sp, ol, hk, se, ip, peaks }
      const S = build(D)
      setSlides(S)
      st("ok")

      // F2: report header
      let hdr = `本份報告查詢關鍵字：${k}（${sd} ～ ${ed}）`
      if (exclAccts.length) hdr += `　排除帳號：${exclAccts.join("、")}`
      setReportHeader(hdr)

      // B4: ovwarn
      if (ovr.length) {
        setOvwarn(ovr.slice(0, 12))
        setOvChecked(ovr.slice(0, 12).map(() => true))
      }

      setRanOnce(true)
    } catch (e) {
      const msg = String((e as Error).message)
      const hint = msg.includes("登入") ? " → 請重新整理頁面" : msg.includes("頻繁") ? " → 請等 30 秒後重試" : msg.includes("連線") ? " → 請確認網路後重試" : ""
      addStep("失敗：" + msg + hint, "err")
    }
    setRunning(false)
  }

  /* ── 套用 ovwarn 並重新產生 ── */
  function applyOvwarnAndRegenerate() {
    const terms = ovwarn.filter((_, i) => ovChecked[i]).map(o => kwEsc(o.v)).filter(Boolean)
    if (!terms.length) return
    const q = kw.trim()
    setKw((/[|&!~]/.test(q) ? "(" + q + ")" : q) + "!" + (terms.length > 1 ? "(" + terms.join("|") + ")" : terms[0]))
    setTimeout(() => generate(), 100)
  }

  /* ── 下載 PPT ── helpers ── */
  function hexCol(c: string): string {
    const m = c.match(/\d+(\.\d+)?/g)
    if (!m) return "000000"
    return m.slice(0, 3).map(v => (Math.round(+v) | 0).toString(16).padStart(2, "0")).join("").toUpperCase()
  }

  async function rasterEl(el: Element): Promise<string> {
    const hel = el as HTMLElement
    if (hel.tagName === "IMG") {
      const img = hel as HTMLImageElement
      try {
        const res = await fetch(img.src)
        const blob = await res.blob()
        return await new Promise<string>((ok, no) => {
          const fr = new FileReader()
          fr.onload = () => ok(fr.result as string)
          fr.onerror = no
          fr.readAsDataURL(blob)
        })
      } catch { return img.src }
    }
    const svg = hel.tagName.toLowerCase() === "svg" ? hel : hel.querySelector("svg")
    if (!svg) return ""
    const w = parseFloat(hel.style.width) || +(svg.getAttribute("width") ?? 0)
    const h = parseFloat(hel.style.height) || +(svg.getAttribute("height") ?? 0)
    const str = new XMLSerializer().serializeToString(svg)
    const src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(str)
    const img = new Image()
    img.src = src
    await img.decode()
    const cv = document.createElement("canvas")
    cv.width = w * 2; cv.height = h * 2
    const ctx = cv.getContext("2d")!
    if (hel.classList.contains("chartbox")) {
      ctx.fillStyle = "#ffffff"
      ctx.fillRect(0, 0, cv.width, cv.height)
    }
    ctx.scale(2, 2)
    ctx.drawImage(img, 0, 0, w, h)
    return cv.toDataURL("image/png")
  }

  function safeUrlPPT(u: string | null): string {
    return /^https:\/\//.test(u ?? "") ? (u ?? "") : ""
  }

  /* ── 下載 PPT ── */
  async function downloadPPT() {
    const slEls = deckRef.current?.querySelectorAll<HTMLElement>(".slide")
    if (!slEls?.length) return
    // @ts-expect-error pptxgenjs loaded from CDN
    const P = new window.PptxGenJS()
    P.layout = "LAYOUT_16x9"
    const I = (v: number) => v / 160
    const PT = (v: number) => v * 0.45
    for (const sl of Array.from(slEls)) {
      const s = P.addSlide()
      s.background = { color: hexCol(getComputedStyle(sl).backgroundColor) }
      for (const child of Array.from(sl.children)) {
        const el = child as HTMLElement
        const k = el.dataset?.k
        const isPk = el.classList.contains("pk")
        // SVG 元素沒有 offset*，一律以 inline style（1600×900 基準）為準
        const px = (v: string, fallback: number) => v ? parseFloat(v) : fallback
        const wpx = px(el.style.width, el.offsetWidth)
        const x = I(px(el.style.left, el.offsetLeft) - (isPk ? wpx / 2 : 0))
        const y = I(px(el.style.top, el.offsetTop))
        const w = I(wpx)
        const h = I(px(el.style.height, el.offsetHeight))
        const cs = getComputedStyle(el)
        // 直屬 svg 不匯出（圖表包在 .chartbox 裡）
        if (el.tagName.toLowerCase() === "svg") continue
        if (k === "img") {
          const data = await rasterEl(el)
          if (data) s.addImage({ data, x, y, w, h })
        } else if (k === "rect") {
          s.addShape("rect", { x, y, w, h, fill: { color: hexCol(cs.backgroundColor) }, ...(el.classList.contains("pkline") ? {} : { line: { color: hexCol(cs.backgroundColor) } }) })
        } else if (k === "text") {
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          const runs: { text: string; options: any }[] = []
          el.childNodes.forEach(n => {
            const t = n.textContent || ""
            if (!t) return
            if (n.nodeType === 1 && (n as Element).classList?.contains("ph")) return
            const color = n.nodeType === 1 ? hexCol(getComputedStyle(n as Element).color) : hexCol(cs.color)
            runs.push({ text: t, options: { color } })
          })
          const pkUrl = safeUrlPPT(el.dataset.href ?? null)
          if (pkUrl) runs.forEach(r => { r.options.hyperlink = { url: pkUrl } })
          if (!runs.length) runs.push({ text: " ", options: {} })
          const center = el.dataset.center === "1" // 章節頁：整張投影片上下左右置中
          // 沒指定寬度的文字框是照網頁字型量的，PowerPoint 字型略寬，放寬一點避免多折一行
          const fit = !el.style.width && cs.textAlign !== "center" && cs.textAlign !== "right" ? w * 1.2 + 0.1 : w
          s.addText(runs, {
            x, y, w: Math.max(fit, 0.5), h: Math.max(h, 0.3),
            fontFace: "Microsoft JhengHei",
            fontSize: PT(parseFloat(cs.fontSize)),
            bold: +cs.fontWeight >= 600,
            align: cs.textAlign === "center" ? "center" : cs.textAlign === "right" ? "right" : "left",
            valign: center ? "middle" : "top",
            underline: cs.textDecorationLine.includes("underline") ? { style: "sng" } : undefined,
            margin: 0,
            lineSpacingMultiple: center ? 1 : 1.15,
          })
        } else if (k === "table") {
          const fs = PT(parseFloat(cs.fontSize))
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          const rows = Array.from((el as HTMLTableElement).rows).map((r, ri) =>
            Array.from(r.cells).map(c => {
              const a = c.querySelector("a")
              // eslint-disable-next-line @typescript-eslint/no-explicit-any
              const o: Record<string, any> = {
                bold: true, align: "center", valign: "middle",
                fontFace: "Microsoft JhengHei", fontSize: fs,
                border: { type: "solid", pt: 1.5, color: "000000" },
                fill: { color: ri === 0 ? "459592" : "FFFFFF" },
                color: ri === 0 ? "FFFFFF" : "000000",
              }
              if (c.colSpan > 1) o.colspan = c.colSpan
              const href = a?.getAttribute("href") ?? null
              if (href && safeUrlPPT(href)) o.hyperlink = { url: href }
              return { text: (c.innerText || "").trim(), options: o }
            })
          )
          s.addTable(rows, {
            x, y, w,
            colW: Array.from(el.querySelectorAll<HTMLElement>("col")).map(c => I(parseFloat(c.style.width))),
            rowH: Array.from((el as HTMLTableElement).rows).map(r => I(r.offsetHeight)),
          })
        }
      }
    }
    const na = +sd.slice(5, 7), nb = +ed.slice(5, 7)
    const CN = ["", "一", "二", "三", "四", "五", "六", "七", "八", "九", "十", "十一", "十二"]
    const per = na === nb ? CN[na] + "月" : CN[na] + "-" + CN[nb] + "月"
    await P.writeFile({ fileName: `${brand}_${per}_聲量分析報告.pptx` })
  }

  const cbStyle: React.CSSProperties = { width: 22, height: 22, flex: "none", accentColor: "#459592", cursor: "pointer" }
  const rowStyle: React.CSSProperties = { display: "flex", flexDirection: "row" as const, alignItems: "center", gap: 8, fontWeight: 500, cursor: "pointer", minHeight: 40 }

  return (
    <div className="min-h-screen" style={{ background: "#eef1f4" }}>
      <script src="https://cdn.jsdelivr.net/npm/pptxgenjs@3.12.0/dist/pptxgen.bundle.js" async />

      <header style={{ background: "#459592", color: "#fff", padding: "20px 32px 28px" }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <div>
            <h1 style={{ margin: 0, fontSize: "clamp(22px,3vw,36px)", fontWeight: 900, lineHeight: 1.1 }}>KEYPO 聲量分析報告產生器</h1>
            <p style={{ margin: "4px 0 0", opacity: 0.9, fontSize: 14 }}>填好品牌和期間，按「產生報告」即可產生 24 頁 TRACKER 版型投影片</p>
          </div>
          {isAdmin && <a href="/admin" style={{ color: "#fff", fontSize: 14, fontWeight: 700, marginLeft: "auto", marginRight: 16 }}>帳號管理</a>}
          <a href="/api/auth/signout" style={{ color: "#fff", fontSize: 14, opacity: 0.8, textDecoration: "none" }}>登出</a>
        </div>
      </header>

      <main style={{ padding: "0 max(4vw,16px) 40px" }}>
        <Guide />
        <StepCard n={1} title="輸入品牌名稱">
          {/* 品牌 */}
          <label style={labelStyle}>
            品牌顯示名稱 <small style={{ color: "#5d676d", fontWeight: 500 }}>放在封面與標題</small>
            <input style={inputStyle} value={brand} onChange={e => setBrand(e.target.value)} placeholder="品牌名稱" required />
          </label>

        </StepCard>

        <StepCard n={2} title="設定關鍵字" hint="三種方式選一種就好">
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" as const, marginBottom: 12 }}>
            {([["A", "A｜我已經有語法"], ["B", "B｜從官網找"], ["C", "C｜用白話敘述"]] as const).map(([m, label]) => (
              <button key={m} type="button" aria-pressed={method === m} onClick={() => setMethod(m)}
                style={{ ...chipBtn, minHeight: 44, flex: "1 1 180px", ...(method === m ? { background: "#459592", color: "#fff", border: "1.5px solid #459592" } : {}) }}>{label}</button>
            ))}
          </div>
          {method === "A" && <p style={hintStyle}>直接把語法貼到下面的關鍵字欄位。</p>}
          {method === "B" && (
            <div>
            <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" as const, marginBottom: 8 }}>
              <input
                style={{ ...inputStyle, flex: 1, minWidth: 200, fontSize: 14 }}
                placeholder="輸入品牌官網網址，例如 https://example.com"
                value={siteUrl}
                onChange={e => setSiteUrl(e.target.value)}
                onKeyDown={e => { if (e.key === "Enter") fetchSite() }}
              />
              <button style={{ ...btnAlt, minHeight: 44, whiteSpace: "nowrap" as const }} type="button" onClick={fetchSite} disabled={siteLoading}>
                {siteLoading ? "載入中…" : "抓取官網"}
              </button>
            </div>
            {siteErr && <div style={{ color: "#c0392b", fontSize: 13, marginBottom: 8 }}>{siteErr}</div>}
            <textarea
              style={{ ...inputStyle, width: "100%", fontSize: 13, resize: "vertical", minHeight: 72 }}
              rows={3}
              placeholder="官網抓下來的文字會出現在這裡（也可以直接貼上官網內容）"
              value={siteText}
              onChange={e => setSiteText(e.target.value)}
            />
            <div style={{ marginTop: 8, display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" as const }}>
              <button style={btnAlt} type="button" onClick={runFinder} disabled={finderLoading}>
                {finderLoading ? "查詢中…" : "找出關鍵字"}
              </button>
              {finderMsg.text && <span style={{ fontSize: 13, fontWeight: 700, color: finderMsg.ok ? "#459592" : "#c0392b" }}>{finderMsg.text}</span>}
            </div>

            {/* Finder Result */}
            {finderResult && (
              <div style={{ marginTop: 12 }}>
                {(["brand", "product", "exclude"] as const).map(grpKey => {
                  const titles = { brand: "品牌字（以 | 合併為主體）", product: "產品／服務字", exclude: "建議排除字（!）" }
                  const items = finderResult[grpKey]
                  const checked = grpKey === "brand" ? brandChecked : grpKey === "product" ? productChecked : excludeChecked
                  const setChecked = grpKey === "brand" ? setBrandChecked : grpKey === "product" ? setProductChecked : setExcludeChecked
                  const extraVal = grpKey === "brand" ? brandExtra : grpKey === "product" ? productExtra : excludeExtra
                  const setExtraVal = grpKey === "brand" ? setBrandExtra : grpKey === "product" ? setProductExtra : setExcludeExtra
                  const extras = grpKey === "brand" ? extraBrands : grpKey === "product" ? extraProducts : extraExcludes
                  const setExtras = grpKey === "brand" ? setExtraBrands : grpKey === "product" ? setExtraProducts : setExtraExcludes
                  return (
                    <div key={grpKey} style={{ marginBottom: 10, border: "1px solid #e5e9ed", borderRadius: 8, padding: "10px 12px" }}>
                      <div style={{ fontWeight: 800, fontSize: 13, marginBottom: 8 }}>{titles[grpKey]}</div>
                      <div style={{ display: "flex", flexWrap: "wrap" as const, gap: 6 }}>
                        {items.map(item => (
                          <label key={item.w} title={item.why} style={rowStyle}>
                            <input type="checkbox" style={cbStyle}
                              checked={checked.includes(item.w)}
                              onChange={e => setChecked(prev => e.target.checked ? [...prev, item.w] : prev.filter(x => x !== item.w))}
                            />
                            <span style={{ fontSize: 14 }}>{item.w}</span>
                            <small style={{ color: "#888", fontSize: 12 }}>{item.source}</small>
                          </label>
                        ))}
                        {extras.map(w => (
                          <label key={w} style={rowStyle}>
                            <input type="checkbox" style={cbStyle}
                              checked={checked.includes(w)}
                              onChange={e => { setChecked(prev => e.target.checked ? [...prev, w] : prev.filter(x => x !== w)); if (!e.target.checked) setExtras(prev => prev.filter(x => x !== w)) }}
                            />
                            <span style={{ fontSize: 14 }}>{w}</span>
                            <small style={{ color: "#888", fontSize: 12 }}>自訂</small>
                          </label>
                        ))}
                      </div>
                      <div style={{ marginTop: 8, display: "flex", gap: 6 }}>
                        <input style={{ ...inputStyle, fontSize: 13, flex: 1 }} placeholder={`自行加入${titles[grpKey].slice(0, 4)}`}
                          value={extraVal} onChange={e => setExtraVal(e.target.value)}
                          onKeyDown={e => { if (e.key === "Enter" && extraVal.trim()) { const w = extraVal.trim(); setExtras(prev => [...prev, w]); setChecked(prev => [...prev, w]); setExtraVal("") } }}
                        />
                        <button style={{ ...btnAlt, minHeight: 36, fontSize: 13 }} type="button" onClick={() => { if (!extraVal.trim()) return; const w = extraVal.trim(); setExtras(prev => [...prev, w]); setChecked(prev => [...prev, w]); setExtraVal("") }}>加入</button>
                      </div>
                    </div>
                  )
                })}
                <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" as const }}>
                  <label style={rowStyle}>
                    <span style={{ fontWeight: 700, fontSize: 13 }}>產品字用法：</span>
                    <select style={{ ...inputStyle, fontSize: 13, minHeight: 36 }} value={productMode} onChange={e => setProductMode(e.target.value as "and" | "or")}>
                      <option value="and">需與品牌同時出現（&）</option>
                      <option value="or">單獨提到也算（|）</option>
                    </select>
                  </label>
                  <button style={btnMain} type="button" onClick={buildBoolSyntax}>組成布林語法</button>
                </div>
              </div>
            )}
                      </div>
          )}
          {method === "C" && (
            <div>
                <div style={{ marginTop: 8 }}>
                  <div style={{ display: "flex", gap: 8, alignItems: "flex-start" }}>
                    <textarea
                      style={{ ...inputStyle, flex: 1, fontSize: 14, minHeight: 44, resize: "vertical" }}
                      rows={2} placeholder="例如：髮基因洗髮精，包含品牌英文名 UraniQ"
                      value={trDesc} onChange={e => setTrDesc(e.target.value)}
                    />
                    <button style={{ ...btnAlt, minHeight: 44, whiteSpace: "nowrap" as const }} type="button" onClick={() => runTranslate()} disabled={trLoading}>
                      {trLoading ? "轉譯中…" : "轉換"}
                    </button>
                  </div>
                  {trResult && (
                    <div style={{ marginTop: 10, background: "#eef1f4", borderRadius: 10, padding: "12px 14px", fontSize: 14 }}>
                      <div style={{ fontWeight: 700, fontSize: 14, marginBottom: 6 }}>建議的布林語法</div>
                      <code style={{ display: "block", background: "#fff", padding: "6px 10px", borderRadius: 6, fontFamily: "monospace", marginBottom: 6, wordBreak: "break-all" }}>{trResult.q}</code>
                      {trResult.err ? (
                        <span style={{ color: "#c0392b", fontWeight: 700 }}>語法仍有問題：{trResult.err}，請手動調整</span>
                      ) : trResult.total != null ? (
                        <span style={{ color: "#459592", fontWeight: 700 }}>語法正確，期間內命中 {fmt(trResult.total)} 則</span>
                      ) : null}
                      {trResult.explain.length > 0 && (
                        <ul style={{ margin: "8px 0 8px 16px", padding: 0 }}>
                          {trResult.explain.map((t, i) => <li key={i} style={{ marginBottom: 3 }}>{t}</li>)}
                        </ul>
                      )}
                      <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
                        <button style={btnMain} type="button" onClick={applyTr}>套用到關鍵字</button>
                        <button style={btnAlt} type="button" onClick={() => { setTrDesc(trDesc + "\n（請換一種寫法，涵蓋更多同義詞或更精準的排除）"); runTranslate() }}>換個寫法</button>
                      </div>
                    </div>
                  )}
                </div>
            </div>
          )}
          <div style={{ marginTop: 16, borderTop: "1px solid #e5e9ed", paddingTop: 14 }}>
            <label style={labelStyle}>
              KEYPO 查詢關鍵字（三種方式的結果都在這一欄）
              <small style={{ color: "#5d676d", fontWeight: 500 }}>報告所有數據都用這組關鍵字查詢</small>
            </label>
            <textarea
              ref={kwRef}
              style={{ ...inputStyle, width: "100%", fontFamily: "ui-monospace,Menlo,monospace", resize: "vertical", marginTop: 5 }}
              rows={3} value={kw}
              onChange={e => handleKwChange(e.target.value)}
              spellCheck={false}
            />
            {/* operator chips */}
            <div style={{ display: "flex", flexWrap: "wrap" as const, gap: 6, margin: "8px 0" }}>
              {["| 或", "& 且", "! 排除", "~3 鄰近", "? 一字", "* 0-5字"].map(sym => (
                <button key={sym} type="button" style={chipBtn} onClick={() => setKw(prev => prev + sym.split(" ")[0])}>{sym}</button>
              ))}
              {/* E: ( ) 群組 wraps selection */}
              <button type="button" style={chipBtn} onClick={() => {
                const el = kwRef.current
                if (!el) return
                const start = el.selectionStart ?? 0, end = el.selectionEnd ?? 0
                if (start !== end) {
                  const sel = kw.slice(start, end)
                  setKw(kw.slice(0, start) + "(" + sel + ")" + kw.slice(end))
                } else {
                  setKw(prev => prev + "()")
                }
              }}>( ) 群組</button>
            </div>

            {/* E: collapsible rules */}
            <details style={{ marginBottom: 8, border: "1px solid #d5dbe0", borderRadius: 8, padding: "6px 10px" }}>
              <summary style={{ fontWeight: 700, fontSize: 13, cursor: "pointer", color: "#459592" }}>語法規則（KEYPO 5.0）</summary>
              <table style={{ width: "100%", borderCollapse: "collapse" as const, fontSize: 13, marginTop: 8 }}>
                <tbody>
                  {[
                    ["| & ! ()", "OR、AND、NOT、群組優先"],
                    ["(A B ~N)", "A 與 B 相距 N 字詞內（預設 20）"],
                    ["? 與 *", "? 剛好 1 字；* 為 0～5 字；不能放開頭或結尾；不能混用"],
                    ["\\符號", "要查符號本身時在前面加 \\，例如 H\\&M"],
                    ["大小寫", "英文不分大小寫；全形半形視為不同字元"],
                    ["排除多詞", "!(A|B|C) 或 !A!B!C；不可寫 !(A!B!C)"],
                    ["建議結構", "(品牌|簡稱)!(雜訊)"],
                  ].map(([rule, desc]) => (
                    <tr key={rule} style={{ borderBottom: "1px solid #eef1f4" }}>
                      <td style={{ padding: "5px 8px", fontFamily: "monospace", fontWeight: 700, whiteSpace: "nowrap", color: "#459592" }}>{rule}</td>
                      <td style={{ padding: "5px 8px", color: "#555" }}>{desc}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </details>

          </div>
        </StepCard>

        <StepCard n={3} title="檢查語法與命中數">
          <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" as const }}>
            <button style={btnAlt} type="button" onClick={() => checkKw()}>檢查語法與命中數</button>
            {kwMsg.text && <span style={{ fontSize: 14, fontWeight: 700, color: kwMsg.ok ? "#459592" : "#c0392b" }}>{kwMsg.text}</span>}
          </div>
          <span style={hintStyle}>依步驟 5 的期間計算：{sd} ～ {ed}</span>
        </StepCard>

        <StepCard n={4} title="雜訊檢查" hint="勾選跟品牌無關的項目，按排除">
          <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" as const }}>
            <button style={btnAlt} type="button" onClick={runNoise} disabled={noiseLoading}>
              {noiseLoading ? "檢查中…" : "雜訊檢查"}
            </button>
            {noiseMsg.text && <span style={{ fontSize: 14, fontWeight: 700, color: noiseMsg.ok ? "#459592" : "#c0392b" }}>{noiseMsg.text}</span>}
          </div>
          <span style={hintStyle}>依步驟 5 的期間計算：{sd} ～ {ed}</span>
          {exclAcctNote && <div style={{ marginTop: 6, fontSize: 13, color: "#5d676d", fontWeight: 500 }}>{exclAcctNote}</div>}
            {/* B: Noise result */}
            {showNoiseOut && (
              <div style={{ marginTop: 10, background: "#fafafa", border: "1.5px solid #d5dbe0", borderRadius: 10, padding: "14px 16px" }}>
                <div style={{ fontWeight: 800, fontSize: 14, marginBottom: 10 }}>
                  抽查 {noiseArts.length} 篇主文：約 {noiseArts.length - new Set([...noiseAI.flatMap(n => n.ids), ...noiseOv.filter((_, j) => noiseOvChecked[j]).flatMap(o => o.ids)]).size} 篇與品牌相關
                </div>
                {noiseOv.length > 0 && (
                  <div style={{ marginBottom: 10 }}>
                    <div style={{ fontWeight: 700, fontSize: 13, marginBottom: 6, color: "#555" }}>程式比對：包住關鍵字的詞</div>
                    {noiseOv.slice(0, 12).map((o, j) => (
                      <div key={j} style={{ marginBottom: 4 }}>
                        <label style={rowStyle}>
                          <input type="checkbox" style={cbStyle} checked={noiseOvChecked[j] || false} onChange={e => setNoiseOvChecked(prev => { const a = [...prev]; a[j] = e.target.checked; return a })} />
                          <span style={{ fontFamily: "monospace", fontWeight: 700 }}>{o.v}</span>
                          <small style={{ color: "#888" }}>{o.ids.length} 篇</small>
                        </label>
                        <div style={{ marginLeft: 32, fontSize: 12, color: "#666" }}>
                          {o.ids.slice(0, 3).map(i => {
                            const art = noiseArts[i]; if (!art) return null
                            const link = /^https:\/\//.test(art.link || "") ? art.link : null
                            const title = String(art.title || "").slice(0, 60)
                            return link ? <a key={i} href={link} target="_blank" rel="noopener" style={{ display: "block", color: "#459592" }}>{title}</a> : <span key={i} style={{ display: "block" }}>{title}</span>
                          })}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
                {noiseAI.map((n, j) => (
                  <div key={j} style={{ marginBottom: 10, border: "1px solid #e5e9ed", borderRadius: 8, padding: "8px 10px" }}>
                    <label style={rowStyle}>
                      <input type="checkbox" style={cbStyle} checked={noiseJChecked[j] || false} onChange={e => setNoiseJChecked(prev => { const a = [...prev]; a[j] = e.target.checked; return a })} />
                      <span style={{ fontWeight: 800 }}>{n.label}</span>
                      <small style={{ color: "#666", fontWeight: 400 }}>排除：{[...(n.terms || []), ...(n.accounts || []).map(a => "帳號 " + a)].join("、")}</small>
                    </label>
                    <div style={{ marginLeft: 32, fontSize: 13, color: "#555", marginBottom: 4 }}>{n.reason}</div>
                    <div style={{ marginLeft: 32, fontSize: 12, color: "#666" }}>
                      {(n.ids || []).slice(0, 3).map(i => {
                        const art = noiseArts[i]; if (!art) return null
                        const link = /^https:\/\//.test(art.link || "") ? art.link : null
                        const title = String(art.title || "").slice(0, 60)
                        return link ? <a key={i} href={link} target="_blank" rel="noopener" style={{ display: "block", color: "#459592" }}>{title}</a> : <span key={i} style={{ display: "block" }}>{title}</span>
                      })}
                    </div>
                  </div>
                ))}
                {noiseNote && <div style={{ fontSize: 13, color: "#555", margin: "8px 0" }}>{noiseNote}</div>}
                {(noiseAI.length > 0 || noiseOv.length > 0) && (
                  <button style={btnMain} type="button" onClick={applyNoise}>套用勾選的排除</button>
                )}
              </div>
            )}
        </StepCard>

        <StepCard n={5} title="選期間與資料來源">
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(200px,1fr))", gap: "14px 18px" }}>
          {/* 日期 */}
          <label style={labelStyle}>
            開始日期
            <input type="date" style={inputStyle} value={sd} onChange={e => setSd(e.target.value)} required />
          </label>
          <label style={labelStyle}>
            結束日期
            <input type="date" style={inputStyle} value={ed} onChange={e => setEd(e.target.value)} required />
          </label>

          </div>
          {/* F3: 資料來源 checkboxes 22×22 */}
          <div style={{ marginTop: 14 }}>
            <div style={{ fontWeight: 700, fontSize: 14, marginBottom: 6 }}>資料來源</div>
            <div style={{ display: "flex", flexWrap: "wrap" as const, gap: "8px 16px" }}>
              {(["NEWS", "SM", "BBS", "BLOG"] as const).map(s => (
                <label key={s} style={rowStyle}>
                  <input type="checkbox" checked={srcs[s]} onChange={e => setSrcs(prev => ({ ...prev, [s]: e.target.checked }))} style={cbStyle} />
                  {({ NEWS: "新聞", SM: "社群", BBS: "討論區", BLOG: "部落格" })[s]}
                </label>
              ))}
            </div>
          </div>

        </StepCard>

        <StepCard n={6} title="產生報告">
          <button style={btnMain} type="button" onClick={generate} disabled={running}>
            {running ? "產生中…" : "產生報告"}
          </button>
        {/* progress */}
        {steps.length > 0 && (
          <div style={{ marginTop: 16, display: "grid", gap: 4, fontSize: 14 }}>
            {steps.map((s, i) => (
              <div key={i} style={{ color: s.status === "err" ? "#c0392b" : s.status === "ok" ? "#459592" : "#d9a400" }}>
                {s.status === "run" ? "◐ " : s.status === "ok" ? "● " : "✕ "}{s.text}
              </div>
            ))}
          </div>
        )}

        {/* F2: report header */}
        {reportHeader && (
          <div style={{ marginTop: 12, padding: "10px 16px", background: "#fff", borderRadius: 8, fontSize: 13, color: "#5d676d", fontWeight: 500, border: "1px solid #d5dbe0" }}>
            {reportHeader}
          </div>
        )}

        {/* B4: ovwarn */}
        {ovwarn.length > 0 && (
          <div style={{ marginTop: 12, background: "#fffbe6", border: "1.5px solid #FFD60A", borderRadius: 10, padding: "14px 16px" }}>
            <div style={{ fontWeight: 800, fontSize: 14, marginBottom: 8 }}>⚠️ 關鍵字可能抓到雜訊：主文裡有這些「包住關鍵字」的詞，意思可能和品牌無關</div>
            <div style={{ display: "flex", flexWrap: "wrap" as const, gap: 8, marginBottom: 10 }}>
              {ovwarn.map((o, j) => (
                <label key={j} style={rowStyle}>
                  <input type="checkbox" style={cbStyle} checked={ovChecked[j] || false} onChange={e => setOvChecked(prev => { const a = [...prev]; a[j] = e.target.checked; return a })} />
                  <span style={{ fontFamily: "monospace", fontWeight: 700 }}>{o.v}</span>
                  <small style={{ color: "#888" }}>{o.ids.length} 篇</small>
                </label>
              ))}
            </div>
            <button style={btnMain} type="button" onClick={applyOvwarnAndRegenerate}>排除勾選的詞並重新產生</button>
          </div>
        )}

        </StepCard>

        <StepCard n={7} title="檢查與修改" hint={slides.length ? "直接點投影片上的文字就能改" : "產生報告後，投影片會出現在下方"} />

        {/* deck */}
        {slides.length > 0 && (
          <div ref={deckRef} style={{ display: "grid", gap: 22, paddingTop: 24 }} onClick={e => { const t = (e.target as HTMLElement).closest<HTMLElement>(".pk[data-href]"); if (t && (e.metaKey || e.ctrlKey)) window.open(t.dataset.href, "_blank", "noopener") }}>
            <style>{`
              .frame{position:relative;width:100%;aspect-ratio:16/9;overflow:hidden;border-radius:8px;box-shadow:0 6px 24px rgba(0,0,0,.14)}
              .slide{position:absolute;left:0;top:0;width:1600px;height:900px;transform-origin:0 0;overflow:hidden;font-family:"Noto Sans TC","Microsoft JhengHei",sans-serif;color:#000;background:#F3F5F9}
              .slide>*{position:absolute}
              [contenteditable]{cursor:text;border-radius:4px}
              [contenteditable]:hover{box-shadow:0 0 0 2px rgba(69,149,146,.45)}
              .ph{color:#9aa}
              table.t{border-collapse:collapse;table-layout:fixed;background:#fff}
              table.t th{background:#459592;color:#fff;font-weight:900;border:3px solid #000;padding:6px}
              table.t td{white-space:pre-line;border:3px solid #000;text-align:center;font-weight:700;padding:6px;word-break:break-all}
              table.t a{color:#000}
              .chartbox{background:#fff;box-shadow:0 3px 10px rgba(0,0,0,.22)}
              .pklink{width:36px;height:36px;border-radius:50%;background:#459592;color:#fff;font-size:24px;font-weight:900;line-height:36px;text-align:center;text-decoration:none}
              .pk{color:#0000EE;text-decoration:underline;font-weight:900;font-size:24px;line-height:1.25;text-align:center;white-space:pre-line;transform:translateX(-50%)}
            `}</style>
            {slides.map((s, i) => (
              <div key={i}>
                <div style={{ fontSize: 13, color: "#5d676d", marginBottom: -14 }}>第 {i + 1} 頁</div>
                <div className="frame">
                  <div className="slide" style={{ background: s.bg }} dangerouslySetInnerHTML={{ __html: s.html }} />
                </div>
              </div>
            ))}
          </div>
        )}

        <StepCard n={8} title="下載簡報" sticky={slides.length > 0}>
          <button style={{ ...btnAlt, opacity: ranOnce ? 1 : 0.4, cursor: ranOnce ? "pointer" : "not-allowed" }} type="button" onClick={downloadPPT} disabled={!ranOnce}>
            下載 PPT
          </button>
        </StepCard>
      </main>
    </div>
  )
}

function StepCard({ n, title, hint, sticky, children }: { n: number; title: string; hint?: string; sticky?: boolean; children?: React.ReactNode }) {
  return (
    <section style={{ background: "#fff", borderRadius: 14, padding: "16px 20px", marginTop: 14, boxShadow: "0 4px 18px rgba(0,0,0,.08)", ...(sticky ? { position: "sticky" as const, bottom: 8, zIndex: 10, border: "2px solid #459592" } : {}) }}>
      <h2 style={{ display: "flex", alignItems: "center", flexWrap: "wrap" as const, gap: 10, margin: children ? "0 0 12px" : 0, fontSize: 18, fontWeight: 900 }}>
        <span style={{ background: "#459592", color: "#fff", borderRadius: 20, padding: "2px 12px", fontSize: 14, whiteSpace: "nowrap" as const }}>步驟 {n}</span>
        {title}
        {hint && <span style={hintStyle}>{hint}</span>}
      </h2>
      {children}
    </section>
  )
}

const hintStyle: React.CSSProperties = { display: "block", fontSize: 13, fontWeight: 500, color: "#5d676d", margin: "4px 0 0" }
const labelStyle: React.CSSProperties = { display: "flex", flexDirection: "column", gap: 5, fontWeight: 700, fontSize: 14 }
const inputStyle: React.CSSProperties = { font: "inherit", fontSize: 16, padding: "10px 12px", border: "1.5px solid #d5dbe0", borderRadius: 9, background: "#eef1f4", color: "#15191c", minHeight: 44 }
const btnMain: React.CSSProperties = { font: "inherit", fontWeight: 700, minHeight: 46, padding: "0 22px", borderRadius: 10, border: 0, cursor: "pointer", background: "#459592", color: "#fff" }
const btnAlt: React.CSSProperties = { ...btnMain, background: "#111", color: "#FFD60A" }
const chipBtn: React.CSSProperties = { font: "inherit", fontWeight: 700, minHeight: 36, padding: "0 12px", fontSize: 14, borderRadius: 10, border: "1.5px solid #d5dbe0", cursor: "pointer", background: "#eef1f4", color: "#15191c" }

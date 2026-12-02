"use client"
import { useState, useEffect, useRef, useCallback } from "react"
import { build, findPeaks, posTerms, overlaps, type SlideData, type ReportData } from "@/lib/slides"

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

/* helpers */
function fmt(n: unknown) { return Number(n || 0).toLocaleString("zh-TW") }
function localCheck(k: string) {
  if (/[｜＆！（）～？＊]/.test(k)) return "含全形符號，請改用半形"
  let d = 0
  for (const ch of k) { if (ch === "(") d++; if (ch === ")") d--; if (d < 0) return "括號不對稱" }
  if (d) return "括號不對稱"
  if (/^[|&!]|[|&]$/.test(k.trim())) return "運算符號不可放在開頭或結尾"
  if (/!\([^)]*![^)]*\)/.test(k)) return "排除多個詞請寫 !(A|B)，不是 !(A!B)"
  return ""
}

type StepStatus = { text: string; status: "run" | "ok" | "err" }
type Post = {
  media?: string; category?: string; author?: string; link?: string
  engagement?: { comments?: number; likes?: number }; title?: string; content?: string
  _type?: string; post_type?: string
}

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
    if (r.status === 429) throw new Error("KEYDATA 請求過於頻繁，請稍後再試（" + msg + "）")
    if (r.status === 502) throw new Error("KEYDATA 資料來源暫時無法連線，請稍後重試（" + msg + "）")
    throw new Error(code ? `[${code}] ${msg}` : msg)
  }
  return data
}

export default function HomePage() {
  const [brand, setBrand] = useState("上野烤肉飯")
  const [kw, setKw] = useState("上野烤肉飯")
  const [sd, setSd] = useState("2026-11-01")
  const [ed, setEd] = useState("2026-11-30")
  const [srcs, setSrcs] = useState({ NEWS: true, SM: true, BBS: true, BLOG: true })
  const [kwMsg, setKwMsg] = useState({ text: "", ok: true })
  const [steps, setSteps] = useState<StepStatus[]>([])
  const [slides, setSlides] = useState<SlideData[]>([])
  const [running, setRunning] = useState(false)
  const [ranOnce, setRanOnce] = useState(false)
  const deckRef = useRef<HTMLDivElement>(null)

  // /api/site state
  const [siteUrl, setSiteUrl] = useState("")
  const [showSite, setShowSite] = useState(false)
  const [siteLoading, setSiteLoading] = useState(false)
  const [siteData, setSiteData] = useState<{ title: string; desc: string; headings: string[]; kwMeta: string } | null>(null)
  const [siteErr, setSiteErr] = useState("")

  // AI 功能 state
  const [nlText, setNlText] = useState("")
  const [showNL, setShowNL] = useState(false)
  const [nlLoading, setNlLoading] = useState(false)
  const [storedPosts, setStoredPosts] = useState<Post[]>([])
  const [storedOverlaps, setStoredOverlaps] = useState<{ v: string }[]>([])
  const [storedPeaks, setStoredPeaks] = useState<{ i: number; label: string }[]>([])
  const [noiseResult, setNoiseResult] = useState<{ term: string; noise: boolean; reason: string }[]>([])
  const [annotations, setAnnotations] = useState<{ label: string; reason: string }[]>([])
  const [aiRunning, setAiRunning] = useState<string | null>(null)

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

  // insert placeholder removal on focus
  useEffect(() => {
    deckRef.current?.querySelectorAll<HTMLElement>(".ph").forEach(p => {
      p.parentElement?.addEventListener("focus", e => {
        const ph = (e.target as HTMLElement).querySelector(".ph")
        if (ph) ph.remove()
      }, { once: true })
    })
  }, [slides])

  const searchType = Object.entries(srcs).filter(([, v]) => v).map(([k]) => k).join(",") || "NEWS,SM,BBS,BLOG"

  async function analyzeSite() {
    if (!siteUrl.trim()) return
    setSiteLoading(true); setSiteData(null); setSiteErr("")
    try {
      const r = await fetch("/api/site", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: siteUrl }),
      })
      const data = await r.json()
      if (!r.ok) { setSiteErr(data?.error?.message || "無法載入網站"); setSiteLoading(false); return }
      setSiteData(data)
      // Auto-fill brand name from title if brand is still default
      if (data.title) {
        const shortTitle = data.title.split(/[｜|–—|-]/)[0].trim()
        if (shortTitle && !brand) setBrand(shortTitle)
      }
    } catch (e) { setSiteErr(String((e as Error).message)) }
    setSiteLoading(false)
  }

  async function translateKw() {
    if (!nlText.trim()) return
    setNlLoading(true)
    try {
      const r = await aiCall("translate", { text: nlText }) as { keyword: string }
      setKw(r.keyword)
      setShowNL(false)
      setNlText("")
      setKwMsg({ text: "已轉換，請確認語法後再產生報告", ok: true })
    } catch (e) {
      setKwMsg({ text: String((e as Error).message), ok: false })
    }
    setNlLoading(false)
  }

  async function analyzeNoise() {
    if (!storedOverlaps.length || !storedPosts.length) return
    setAiRunning("noise")
    try {
      const r = await aiCall("noise", {
        terms: storedOverlaps.map(o => o.v),
        keyword: kw,
        posts: storedPosts.slice(0, 30),
      }) as { items: { term: string; noise: boolean; reason: string }[] }
      setNoiseResult(r.items || [])
    } catch (e) {
      setNoiseResult([{ term: "錯誤", noise: false, reason: String((e as Error).message) }])
    }
    setAiRunning(null)
  }

  async function annotatePeaks() {
    if (!storedPeaks.length) return
    setAiRunning("annotate")
    try {
      const r = await aiCall("annotate", { peaks: storedPeaks, brand }) as { annotations: { label: string; reason: string }[] }
      setAnnotations(r.annotations || [])
    } catch (e) {
      setAnnotations([{ label: "錯誤", reason: String((e as Error).message) }])
    }
    setAiRunning(null)
  }

  const addStep = useCallback((text: string, status: StepStatus["status"] = "run") => {
    setSteps(prev => [...prev, { text, status }])
    return (s: "ok" | "err", m?: string) => setSteps(prev => prev.map((p, i) => i === prev.length - 1 ? { text: m ? text + "：" + m : text, status: s } : p))
  }, [])

  async function checkKw() {
    const k = kw.trim().replace(/\s*\n\s*/g, "")
    if (!k) return
    const le = localCheck(k)
    if (le) { setKwMsg({ text: le, ok: false }); return }
    setKwMsg({ text: "檢查中…", ok: true })
    try {
      const r = await apiCall("keyword", { keyword: k, start_date: sd.replace(/-/g, ""), end_date: ed.replace(/-/g, ""), search_type: searchType }) as { results?: { total?: number; query_valid?: boolean; reason?: string } }
      const x = r.results || {}
      if (x.query_valid === false) setKwMsg({ text: "語法錯誤：" + (x.reason || ""), ok: false })
      else setKwMsg({ text: `語法正確，期間內命中 ${fmt(x.total)} 則`, ok: true })
    } catch (e) { setKwMsg({ text: String((e as Error).message), ok: false }) }
  }

  async function generate() {
    const k = kw.trim().replace(/\s*\n\s*/g, "")
    if (!k || !brand) return
    const le = localCheck(k)
    if (le) { setKwMsg({ text: le, ok: false }); return }
    setRunning(true); setSteps([]); setSlides([])
    const base = { keyword: k, start_date: sd.replace(/-/g, ""), end_date: ed.replace(/-/g, ""), search_type: searchType }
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

      // 5 textlist (posts for topC, topL)
      st = addStep("5. 抓取貼文列表")
      let allPosts: Post[] = []
      for (let pg = 1; pg <= 6; pg++) {
        const r = await apiCall("textlist", { ...base, post_type: "post", page: pg }) as { results?: Post[]; meta?: { total_pages?: number } }
        allPosts = allPosts.concat(r.results || [])
        if ((r.meta?.total_pages || 1) <= pg) break
      }
      // dedupe by platform for topC / topL
      const byPlat: Record<string, Post[]> = {}
      allPosts.forEach(p => { const pl = String(p.media || "other"); (byPlat[pl] = byPlat[pl] || []).push(p) })
      const topC = Object.values(byPlat).map(ps => ps.sort((a, b) => (b.engagement?.comments || 0) - (a.engagement?.comments || 0))[0]).filter(Boolean).sort((a, b) => (b.engagement?.comments || 0) - (a.engagement?.comments || 0)).slice(0, 8)
      const topL = Object.values(byPlat).map(ps => ps.sort((a, b) => (b.engagement?.likes || 0) - (a.engagement?.likes || 0))[0]).filter(Boolean).sort((a, b) => (b.engagement?.likes || 0) - (a.engagement?.likes || 0)).slice(0, 8)
      st("ok", allPosts.length + " 篇")

      // 6 spread_trend
      st = addStep("6. 抓取傳播趨勢")
      const days = Math.ceil((new Date(ed).getTime() - new Date(sd).getTime()) / 86400000)
      const dayInterval = days <= 10 ? 1 : days <= 45 ? 7 : 30
      const spr = await apiCall("spread_trend", { ...base, day_interval: dayInterval, top_k: 25, sort: "total" }) as { results?: { periods?: string[]; channels?: { source: string; name: string; g: number[] }[]; max_value?: number } }
      const sp = { periods: spr.results?.periods || [], channels: spr.results?.channels || [], max_value: spr.results?.max_value || 1 }
      st("ok")

      // 7 opinion_leader
      st = addStep("7. 抓取關鍵領袖")
      const olr = await apiCall("opinion_leader", { ...base, top_k: 20 }) as { results?: { items?: { source: string; name: string; posts: number; replies: number; likes: number }[] } }
      const ol = olr.results?.items || []
      st("ok")

      // 8 hot_keyword
      st = addStep("8. 抓取熱門關鍵字")
      const hkr = await apiCall("hot_keyword", { ...base, top_k: 60 }) as { results?: { items?: { name: string; font_size?: number; value?: number }[] } }
      const hk = hkr.results?.items || []
      st("ok")

      // 9 sentiment
      st = addStep("9. 抓取好感度")
      const ser = await apiCall("sentiment", { keyword: k, start_date: base.start_date, end_date: base.end_date, search_type: searchType }) as { results?: { date?: string[]; series?: { key: string; g: number[]; t: number; pc: number }[] } }
      const se = { date: ser.results?.date || [], series: ser.results?.series || [] }
      st("ok")

      // 10 interaction_power
      st = addStep("10. 抓取互動力")
      const ipr = await apiCall("interaction_power", base) as { results?: unknown }
      const ip = (ipr.results || {}) as ReportData["ip"]
      st("ok")

      // find peaks
      const peaks = findPeaks(vt.date, vt.series[0]?.g || []).map(p => ({ i: p.i, label: p.date }))

      // build slides
      st = addStep("產生投影片")
      const D: ReportData = { brand, period, vt, vd, dsr, topC, topL, sp, ol, hk, se, ip, peaks }
      const S = build(D)
      setSlides(S)
      st("ok")

      // store for AI features
      const ov = overlaps(allPosts, posTerms(k))
      setStoredPosts(allPosts)
      setStoredOverlaps(ov)
      setStoredPeaks(peaks)
      setNoiseResult([])
      setAnnotations([])

      if (ov.length) {
        addStep(`⚠️ 發現 ${ov.length} 個可能雜訊詞（${ov.slice(0, 3).map(o => o.v).join("、")}…）可用下方「AI 分析雜訊」確認`, "ok")
      }

      setRanOnce(true)
    } catch (e) {
      const msg = String((e as Error).message)
      const hint = msg.includes("登入") ? " → 請重新整理頁面" :
        msg.includes("頻繁") ? " → 請等 30 秒後重試" :
        msg.includes("連線") ? " → 請確認網路後重試" : ""
      addStep("失敗：" + msg + hint, "err")
    }
    setRunning(false)
  }

  async function downloadPPT() {
    const slides = deckRef.current?.querySelectorAll<HTMLElement>(".slide")
    if (!slides?.length) return
    // @ts-expect-error pptxgenjs loaded from CDN
    const pptx = new window.PptxGenJS()
    pptx.defineLayout({ name: "WIDESCREEN", width: 13.33, height: 7.5 })
    pptx.layout = "WIDESCREEN"
    for (const sl of Array.from(slides)) {
      const slide = pptx.addSlide()
      const bgCol = (sl.style.background || sl.style.backgroundColor || "#F3F5F9").replace("#", "")
      slide.background = { color: bgCol || "F3F5F9" }
      sl.querySelectorAll<HTMLElement>("[data-k='text']").forEach(el => {
        const st = el.style, left = parseFloat(st.left || "0") / 1600 * 13.33, top = parseFloat(st.top || "0") / 900 * 7.5
        const w = parseFloat(st.width || "400") / 1600 * 13.33 || 4, h = parseFloat(st.height || "100") / 900 * 7.5 || 1
        const txt = el.innerText || el.textContent || ""
        if (!txt.trim()) return
        const color = (st.color || "#000000").replace(/[^0-9a-fA-F]/g, "").slice(0, 6).padEnd(6, "0")
        const fsize = Math.round(parseFloat(st.fontSize || "24") * 0.75)
        slide.addText(txt, { x: left, y: top, w, h, fontSize: fsize, color: color || "000000", fontFace: "Microsoft JhengHei", bold: true, wrap: true })
      })
    }
    const a = +sd.slice(5, 7), b = +ed.slice(5, 7)
    const CN = ["", "一", "二", "三", "四", "五", "六", "七", "八", "九", "十", "十一", "十二"]
    const period = a === b ? CN[a] + "月" : CN[a] + "-" + CN[b] + "月"
    await pptx.writeFile({ fileName: `${brand}_${period}_聲量分析報告.pptx` })
  }

  return (
    <div className="min-h-screen" style={{ background: "#eef1f4" }}>
      {/* pptxgenjs */}
      <script src="https://cdn.jsdelivr.net/npm/pptxgenjs@3.12.0/dist/pptxgen.bundle.js" async />

      {/* header */}
      <header style={{ background: "#459592", color: "#fff", padding: "20px 32px 28px" }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <div>
            <h1 style={{ margin: 0, fontSize: "clamp(22px,3vw,36px)", fontWeight: 900, lineHeight: 1.1 }}>KEYPO 聲量分析報告產生器</h1>
            <p style={{ margin: "4px 0 0", opacity: 0.9, fontSize: 14 }}>填好品牌和期間，按「產生報告」即可產生 24 頁 TRACKER 版型投影片</p>
          </div>
          <a href="/api/auth/signout" style={{ color: "#fff", fontSize: 14, opacity: 0.8, textDecoration: "none" }}>登出</a>
        </div>
      </header>

      <main style={{ padding: "0 max(4vw,16px) 40px" }}>
        {/* form card */}
        <div style={{ background: "#fff", borderRadius: 14, padding: 20, marginTop: -6, boxShadow: "0 4px 18px rgba(0,0,0,.08)", display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(200px,1fr))", gap: "14px 18px" }}>

          {/* 品牌 */}
          <label style={labelStyle}>
            品牌顯示名稱 <small style={{ color: "#5d676d", fontWeight: 500 }}>放在封面與標題</small>
            <input style={inputStyle} value={brand} onChange={e => setBrand(e.target.value)} placeholder="品牌名稱" required />
          </label>

          {/* 網站分析 */}
          <div style={{ gridColumn: "1/-1" }}>
            <button style={{ ...chipBtn, background: "#2d2d2d", color: "#FFD60A", borderColor: "#2d2d2d" }} type="button" onClick={() => { setShowSite(v => !v); setSiteData(null); setSiteErr("") }}>
              🌐 從品牌官網取得資訊
            </button>
            {showSite && (
              <div style={{ marginTop: 10 }}>
                <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                  <input
                    style={{ ...inputStyle, flex: 1, fontSize: 14 }}
                    placeholder="輸入品牌官網網址，例如 https://example.com"
                    value={siteUrl}
                    onChange={e => setSiteUrl(e.target.value)}
                    onKeyDown={e => { if (e.key === "Enter") analyzeSite() }}
                  />
                  <button style={{ ...btnAlt, minHeight: 44, whiteSpace: "nowrap" as const }} type="button" onClick={analyzeSite} disabled={siteLoading}>
                    {siteLoading ? "載入中…" : "分析"}
                  </button>
                </div>
                {siteErr && <div style={{ color: "#c0392b", fontSize: 13, marginTop: 6 }}>{siteErr}</div>}
                {siteData && (
                  <div style={{ marginTop: 10, background: "#eef1f4", borderRadius: 10, padding: "12px 14px", fontSize: 14 }}>
                    <div><strong>標題：</strong>{siteData.title}</div>
                    {siteData.desc && <div style={{ marginTop: 4 }}><strong>描述：</strong>{siteData.desc}</div>}
                    {siteData.kwMeta && <div style={{ marginTop: 4 }}><strong>關鍵字 meta：</strong>{siteData.kwMeta}</div>}
                    {siteData.headings.length > 0 && <div style={{ marginTop: 4 }}><strong>標題文字：</strong>{siteData.headings.join("、")}</div>}
                    <div style={{ marginTop: 10, display: "flex", gap: 8, flexWrap: "wrap" as const }}>
                      {siteData.title && (
                        <button style={chipBtn} type="button" onClick={() => { setBrand(siteData.title.split(/[｜|–—|-]/)[0].trim()); }}>
                          設為品牌名稱：{siteData.title.split(/[｜|–—|-]/)[0].trim()}
                        </button>
                      )}
                      {siteData.kwMeta && (
                        <button style={chipBtn} type="button" onClick={() => setKw(siteData.kwMeta!.split(",").slice(0, 3).join("|"))}>
                          套用關鍵字 meta
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* 關鍵字 */}
          <div style={{ gridColumn: "1/-1" }}>
            <label style={labelStyle}>
              KEYPO 查詢關鍵字（布林語法）
              <small style={{ color: "#5d676d", fontWeight: 500 }}>報告所有數據都用這組關鍵字查詢</small>
            </label>
            <textarea
              style={{ ...inputStyle, width: "100%", fontFamily: "ui-monospace,Menlo,monospace", resize: "vertical", marginTop: 5 }}
              rows={3} value={kw} onChange={e => { setKw(e.target.value); const e2 = localCheck(e.target.value.trim()); setKwMsg({ text: e2, ok: !e2 }) }}
              spellCheck={false}
            />
            <div style={{ display: "flex", flexWrap: "wrap" as const, gap: 6, margin: "8px 0" }}>
              {["| 或", "& 且", "! 排除", "( ) 群組", " ~3 鄰近", "? 一字", "* 0-5字"].map(sym => (
                <button key={sym} type="button" style={chipBtn} onClick={() => {
                  const v = sym.trim()
                  setKw(prev => prev + (v === "( ) 群組" ? "()" : v))
                }}>{sym}</button>
              ))}
            </div>
            {/* AI 自然語言轉換 */}
            <div style={{ marginBottom: 6 }}>
              <button style={{ ...chipBtn, background: "#2d2d2d", color: "#FFD60A", borderColor: "#2d2d2d" }} type="button" onClick={() => setShowNL(v => !v)}>
                ✨ 自然語言轉換
              </button>
              {showNL && (
                <div style={{ marginTop: 8, display: "flex", gap: 8, alignItems: "flex-start" }}>
                  <textarea
                    style={{ ...inputStyle, flex: 1, fontSize: 14, minHeight: 44, resize: "vertical" }}
                    rows={2}
                    placeholder="輸入品牌描述，例如：髮基因洗髮精，包含品牌英文名 UraniQ"
                    value={nlText}
                    onChange={e => setNlText(e.target.value)}
                  />
                  <button style={{ ...btnAlt, minHeight: 44, whiteSpace: "nowrap" as const }} type="button" onClick={translateKw} disabled={nlLoading}>
                    {nlLoading ? "轉換中…" : "轉換"}
                  </button>
                </div>
              )}
            </div>
            <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" as const }}>
              <button style={btnAlt} type="button" onClick={checkKw}>檢查語法與命中數</button>
              {kwMsg.text && <span style={{ fontSize: 14, fontWeight: 700, color: kwMsg.ok ? "#459592" : "#c0392b" }}>{kwMsg.text}</span>}
            </div>
          </div>

          {/* 日期 */}
          <label style={labelStyle}>
            開始日期
            <input type="date" style={inputStyle} value={sd} onChange={e => setSd(e.target.value)} required />
          </label>
          <label style={labelStyle}>
            結束日期
            <input type="date" style={inputStyle} value={ed} onChange={e => setEd(e.target.value)} required />
          </label>

          {/* 資料來源 */}
          <div style={{ gridColumn: "1/-1" }}>
            <div style={{ fontWeight: 700, fontSize: 14, marginBottom: 6 }}>資料來源</div>
            <div style={{ display: "flex", flexWrap: "wrap" as const, gap: "8px 16px" }}>
              {(["NEWS", "SM", "BBS", "BLOG"] as const).map(s => (
                <label key={s} style={{ display: "flex", flexDirection: "row" as const, alignItems: "center", gap: 8, fontWeight: 500, cursor: "pointer" }}>
                  <input type="checkbox" checked={srcs[s]} onChange={e => setSrcs(prev => ({ ...prev, [s]: e.target.checked }))} style={{ width: 20, height: 20 }} />
                  {({ NEWS: "新聞", SM: "社群", BBS: "討論區", BLOG: "部落格" })[s]}
                </label>
              ))}
            </div>
          </div>

          {/* 操作 */}
          <div style={{ gridColumn: "1/-1", display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" as const }}>
            <button style={btnMain} type="button" onClick={generate} disabled={running}>
              {running ? "產生中…" : "產生報告"}
            </button>
            <button style={{ ...btnAlt, opacity: ranOnce ? 1 : 0.4, cursor: ranOnce ? "pointer" : "not-allowed" }} type="button" onClick={downloadPPT} disabled={!ranOnce}>
              下載 PPT
            </button>
          </div>
        </div>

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

        {/* AI 功能區 */}
        {ranOnce && (
          <div style={{ marginTop: 16, background: "#fff", borderRadius: 12, padding: "16px 20px", boxShadow: "0 4px 18px rgba(0,0,0,.08)" }}>
            <div style={{ fontWeight: 800, fontSize: 15, marginBottom: 12 }}>✨ AI 輔助分析</div>
            <div style={{ display: "flex", gap: 10, flexWrap: "wrap" as const, marginBottom: 12 }}>
              {storedOverlaps.length > 0 && (
                <button style={btnAlt} type="button" onClick={analyzeNoise} disabled={aiRunning === "noise"}>
                  {aiRunning === "noise" ? "分析中…" : `AI 分析雜訊（${storedOverlaps.length} 個詞）`}
                </button>
              )}
              {storedPeaks.length > 0 && (
                <button style={{ ...btnAlt, background: "#459592" }} type="button" onClick={annotatePeaks} disabled={aiRunning === "annotate"}>
                  {aiRunning === "annotate" ? "標注中…" : `AI 標注峰值（${storedPeaks.length} 個）`}
                </button>
              )}
            </div>

            {/* 雜訊結果 */}
            {noiseResult.length > 0 && (
              <div style={{ marginBottom: 12 }}>
                <div style={{ fontWeight: 700, fontSize: 14, marginBottom: 6 }}>雜訊分析結果</div>
                <div style={{ display: "flex", flexWrap: "wrap" as const, gap: 8 }}>
                  {noiseResult.map((item, i) => (
                    <div key={i} style={{ padding: "6px 12px", borderRadius: 8, background: item.noise ? "#ffeaea" : "#eafaf1", border: `1.5px solid ${item.noise ? "#c0392b" : "#27ae60"}`, fontSize: 13 }}>
                      <span style={{ fontWeight: 800, color: item.noise ? "#c0392b" : "#27ae60" }}>{item.noise ? "✕ 雜訊" : "✓ 有效"}</span>
                      {" "}「{item.term}」— {item.reason}
                      {item.noise && (
                        <button
                          style={{ marginLeft: 8, fontSize: 12, background: "#c0392b", color: "#fff", border: 0, borderRadius: 5, padding: "2px 7px", cursor: "pointer" }}
                          onClick={() => setKw(prev => prev.includes("!(" + item.term) ? prev : prev + "!(" + item.term + ")")}
                        >加入排除</button>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* 峰值標注結果 */}
            {annotations.length > 0 && (
              <div>
                <div style={{ fontWeight: 700, fontSize: 14, marginBottom: 6 }}>峰值原因推測</div>
                <div style={{ display: "grid", gap: 6 }}>
                  {annotations.map((a, i) => (
                    <div key={i} style={{ padding: "6px 12px", borderRadius: 8, background: "#f0f8f8", border: "1.5px solid #459592", fontSize: 13 }}>
                      <span style={{ fontWeight: 700, color: "#459592" }}>{a.label}</span>　{a.reason}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {/* deck */}
        {slides.length > 0 && (
          <div ref={deckRef} style={{ display: "grid", gap: 22, paddingTop: 24 }}>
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
              .pk{color:#0000EE;text-decoration:underline;font-weight:900;font-size:24px;line-height:1.25;text-align:center;white-space:pre-line;transform:translateX(-50%)}
            `}</style>
            {slides.map((s, i) => (
              <div key={i}>
                <div style={{ fontSize: 13, color: "#5d676d", marginBottom: -14 }}>第 {i + 1} 頁</div>
                <div className="frame">
                  <div
                    className="slide"
                    style={{ background: s.bg }}
                    dangerouslySetInnerHTML={{ __html: s.html }}
                  />
                </div>
              </div>
            ))}
          </div>
        )}
      </main>
    </div>
  )
}

/* styles */
const labelStyle: React.CSSProperties = { display: "flex", flexDirection: "column", gap: 5, fontWeight: 700, fontSize: 14 }
const inputStyle: React.CSSProperties = { font: "inherit", fontSize: 16, padding: "10px 12px", border: "1.5px solid #d5dbe0", borderRadius: 9, background: "#eef1f4", color: "#15191c", minHeight: 44 }
const btnMain: React.CSSProperties = { font: "inherit", fontWeight: 700, minHeight: 46, padding: "0 22px", borderRadius: 10, border: 0, cursor: "pointer", background: "#459592", color: "#fff" }
const btnAlt: React.CSSProperties = { ...btnMain, background: "#111", color: "#FFD60A" }
const chipBtn: React.CSSProperties = { font: "inherit", fontWeight: 700, minHeight: 36, padding: "0 12px", fontSize: 14, borderRadius: 10, border: "1.5px solid #d5dbe0", cursor: "pointer", background: "#eef1f4", color: "#15191c" }

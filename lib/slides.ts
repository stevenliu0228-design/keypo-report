/* 投影片資料型別 */
export interface SlideData {
  bg: string
  html: string
}

/* 報告所需資料 */
export interface ReportData {
  brand: string
  period: string
  vt: { date: string[]; series: { key: string; g: number[] }[]; total: number }
  vd: { series: { key: string; t: number }[] }
  dsr: { results: { by_type: { key: string; sources: { name: string; count: number }[] }[] } }
  topC: Post[]
  topL: Post[]
  sp: { periods: string[]; channels: SpChannel[]; max_value: number }
  ol: Leader[]
  hk: { name: string; font_size?: number; value?: number }[]
  se: { date: string[]; series: { key: string; g: number[]; t: number; pc: number }[] }
  ip: InteractionPower
  peaks: { i: number; label: string; url?: string }[]
}

interface Post {
  media?: string
  category?: string
  author?: string
  link?: string
  engagement?: { comments?: number; likes?: number }
  _type?: string
}

interface SpChannel {
  source: string
  name: string
  g: number[]
}

interface Leader {
  source: string
  name: string
  posts: number
  replies: number
  likes: number
}

interface InteractionPower {
  previous?: { interval?: string; posts?: number; comments?: number; likes?: number; shares?: number }
  current?: { interval?: string; posts?: number; comments?: number; likes?: number; shares?: number }
  diff?: { posts?: number; comments?: number; likes?: number; shares?: number }
  engagement_change_pc?: number
}

/* helpers */
const esc = (s: unknown) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;")
const fmt = (n: unknown) => Number(n || 0).toLocaleString("zh-TW")

const PLAT: Record<string, string> = { FACEBOOK: "FB", YOUTUBE: "YT", THREADS: "Threads", TIKTOK: "TIKTOK", INSTAGRAM: "IG" }
const plat = (m: unknown) => PLAT[String(m ?? "").toUpperCase()] || String(m ?? "").replace("論壇", "")
const nameOf = (p: Post) => p.author || p.category || ""
const safeUrl = (u: unknown) => /^https:\/\//.test(String(u ?? "")) ? String(u) : ""

function niceMax(v: number) {
  if (v <= 0) return 10
  const p = 10 ** Math.floor(Math.log10(v)), n = v / p
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * p
}

function mix(a: string, b: string, t: number) {
  const p = (h: string) => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16))
  const A = p(a), B = p(b)
  return "#" + A.map((v, i) => Math.round(v + (B[i] - v) * Math.max(0, Math.min(1, t)))).map(v => v.toString(16).padStart(2, "0")).join("")
}

/* SVG charts */
function lineSVG(W: number, H: number, dates: string[], series: { color: string; g: number[] }[], legend?: { color: string; text: string }[]) {
  const L = 70, R = 30, T = legend ? 90 : 40, B = 110, w = W - L - R, h = H - T - B
  const mx = niceMax(Math.max(1, ...series.flatMap(s => s.g)))
  const n = dates.length
  const x = (i: number) => L + (n < 2 ? w / 2 : i * w / (n - 1))
  const y = (v: number) => T + h - v / mx * h
  let s = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="Noto Sans TC,Microsoft JhengHei,sans-serif"><rect width="${W}" height="${H}" fill="#fff"/>`
  for (let k = 0; k <= 4; k++) {
    const v = mx * k / 4, yy = y(v)
    s += `<line x1="${L}" x2="${W - R}" y1="${yy}" y2="${yy}" stroke="#e6e6e6"/><text x="${L - 12}" y="${yy + 6}" text-anchor="end" font-size="17" fill="#555">${fmt(Math.round(v))}</text>`
  }
  const every = Math.max(1, Math.ceil(n / 31))
  dates.forEach((d, i) => {
    if (i % every) return
    const xx = x(i)
    s += `<text transform="translate(${xx + 6},${T + h + 16}) rotate(-45)" text-anchor="end" font-size="15" fill="#555">${esc(d.replace(/-/g, "/"))}</text>`
  })
  series.forEach(se => {
    s += `<polyline fill="none" stroke="${se.color}" stroke-width="3" points="${se.g.map((v, i) => x(i) + "," + y(v)).join(" ")}"/>` +
      se.g.map((v, i) => `<circle cx="${x(i)}" cy="${y(v)}" r="4.5" fill="${se.color}"/>`).join("")
  })
  if (legend) {
    let lx = W / 2 - legend.length * 150
    legend.forEach((l, i) => {
      const xx = lx + i * 300
      s += `<rect x="${xx}" y="28" width="26" height="26" fill="${l.color}"/><text x="${xx + 36}" y="49" font-size="21" fill="#333">${esc(l.text)}</text>`
    })
  }
  s += "</svg>"
  return { svg: s, pos: (i: number, v: number): [number, number] => [x(i), y(v)] }
}

function heatSVG(W: number, H: number, periods: string[], chans: SpChannel[], maxv: number) {
  const L = 290, T = 210, R = 20
  const cw = Math.min(110, (W - L - R) / Math.max(1, chans.length))
  const ch = Math.min(56, (H - T - 20) / Math.max(1, periods.length))
  const col = (r: number) => r <= 0 ? "#F3FFFB" : r < .33 ? mix("#DCFFF7", "#65C98D", r / .33) : r < .35 ? "#FFC01F" : r < .66 ? mix("#FFC01F", "#E74C42", (r - .35) / .31) : mix("#E74C42", "#A82E26", (r - .66) / .34)
  let s = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="Noto Sans TC,Microsoft JhengHei,sans-serif"><rect width="${W}" height="${H}" fill="#fff"/>`
  const ps = [...periods].reverse(), pi = periods.map((_, i) => periods.length - 1 - i)
  chans.forEach((c, j) => {
    const xx = L + j * cw + cw / 2
    let nm = c.source + " - " + c.name
    if (nm.length > 16) nm = nm.slice(0, 15) + "…"
    s += `<text transform="translate(${xx},${T - 10}) rotate(-50)" font-size="14" fill="#555">${esc(nm)}</text>`
  })
  ps.forEach((p, r) => {
    const yy = T + r * ch, oi = pi[r]
    s += `<text x="${L - 12}" y="${yy + ch / 2 + 5}" text-anchor="end" font-size="15" fill="#555">${esc(p)}</text>`
    chans.forEach((c, j) => {
      s += `<rect x="${L + j * cw}" y="${yy}" width="${cw}" height="${ch}" fill="${col((c.g[oi] || 0) / maxv)}" stroke="#EFEFEF"/>`
    })
  })
  return s + "</svg>"
}

// 量文字實際寬度（瀏覽器用 canvas；沒有 canvas 時中日韓字元算 1.0、其他算 0.6）
function textMeasurer() {
  const cv = typeof document !== "undefined" ? document.createElement("canvas").getContext("2d") : null
  return (w: string, fs: number, weight = 700) => {
    if (cv) { cv.font = `${weight} ${fs}px "Noto Sans TC","Microsoft JhengHei",sans-serif`; return cv.measureText(w).width }
    return [...w].reduce((s, ch) => s + (/[\u3000-\u9fff\uff00-\uffef]/.test(ch) ? 1 : 0.6), 0) * fs
  }
}

/* 關鍵領袖：只看被回文數＋按讚數，合計高的排前面 */
export function rankLeaders(rows: Leader[]): Leader[] {
  const sum = (r: Leader) => (r.replies || 0) + (r.likes || 0)
  return rows.filter(r => sum(r) > 0).sort((a, b) => sum(b) - sum(a))
}

function leaderSVG(W: number, H: number, rows: Leader[]) {
  const L = 280, T = 60, R = 60
  const bh = Math.min(30, (H - T - 50) / Math.max(1, rows.length) - 6)
  const mx = niceMax(Math.max(1, ...rows.map(r => r.replies + r.likes)))
  const w = W - L - R, xs = (v: number) => v / mx * w
  const measure = textMeasurer()
  let s = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="Noto Sans TC,Microsoft JhengHei,sans-serif"><rect width="${W}" height="${H}" fill="#fff"/>`
  ;([["被回文數", "#87BDA3"], ["按讚次數", "#E5994E"]] as [string, string][]).forEach(([t, c], i) => {
    s += `<rect x="${20 + i * 130}" y="18" width="18" height="18" fill="${c}"/><text x="${44 + i * 130}" y="33" font-size="15" fill="#333">${t}</text>`
  })
  for (let k = 0; k <= 5; k++) {
    const xx = L + w * k / 5
    s += `<line x1="${xx}" x2="${xx}" y1="${T}" y2="${H - 40}" stroke="#eee"/><text x="${xx}" y="${H - 16}" text-anchor="middle" font-size="13" fill="#555">${fmt(mx * k / 5)}</text>`
  }
  rows.forEach((r, i) => {
    const yy = T + i * (bh + 6)
    let nm = `${plat(r.source)}-${r.name}`
    if (measure(nm, 14, 400) > L - 20) {
      const chars = [...nm]
      while (chars.length && measure(chars.join("") + "…", 14, 400) > L - 20) chars.pop()
      nm = chars.join("") + "…"
    }
    s += `<text x="${L - 10}" y="${yy + bh / 2 + 5}" text-anchor="end" font-size="14" fill="#333">${esc(nm)}</text>`
    let x0 = L
    ;([[r.replies, "#87BDA3"], [r.likes, "#E5994E"]] as [number, string][]).forEach(([v, c]) => {
      const ww = xs(v)
      s += `<rect x="${x0}" y="${yy}" width="${ww}" height="${bh}" fill="${c}"/>`
      x0 += ww
    })
    s += `<text x="${x0 + 6}" y="${yy + bh / 2 + 5}" font-size="13" fill="#333">${fmt(r.replies + r.likes)}</text>`
  })
  return s + "</svg>"
}

function cloudSVG(W: number, H: number, items: { name: string; font_size?: number; value?: number }[]) {
  const C = ["#36aa7f", "#436fa5", "#afcc84", "#c6b291", "#8dc2e8", "#61707d", "#718291", "#8397a8", "#98aaba", "#b5c1cc"]
  const list = items.slice(0, 45)
  const mf = Math.max(1, ...list.map(i => i.value || i.font_size || 1))
  const measure = textMeasurer()

  // 依指定縮放比例排版；回傳排好的字，以及前 30 名是否全部放得下
  const layout = (scale: number) => {
    const placed: { x: number; y: number; w: number; h: number }[] = []
    let texts = "", allTop = true
    list.forEach((it, k) => {
      const fs = Math.round((16 + 72 * Math.sqrt((it.value || it.font_size || 1) / mf)) * scale)
      let word = String(it.name)
      if (word.length > 15) word = word.slice(0, 14) + "…"
      const tw = measure(word, fs), th = fs * 1.05, gap = Math.max(4, fs * 0.12)
      for (let a = 0; a < 2400; a++) {
        const t = a * .17, x = W / 2 + t * Math.cos(t) * 1.7 * (W / H) - tw / 2, y = H / 2 + t * Math.sin(t) * 1.7 - th / 2
        if (x < 8 || y < 8 || x + tw > W - 8 || y + th > H - 8) continue
        const box = { x: x - gap, y: y - gap, w: tw + gap * 2, h: th + gap * 2 }
        if (placed.some(p => box.x < p.x + p.w && box.x + box.w > p.x && box.y < p.y + p.h && box.y + box.h > p.y)) continue
        placed.push(box)
        // textLength 鎖定寬度，網頁與 PPT 轉圖時不會因字型差異而疊字
        texts += `<text x="${x}" y="${y + fs * .88}" font-size="${fs}" font-weight="700" textLength="${tw}" lengthAdjust="spacingAndGlyphs" fill="${k < 10 ? C[k] : "#A0A7BC"}">${esc(word)}</text>`
        return
      }
      if (k < 30) allTop = false
    })
    return { texts, allTop }
  }

  let scale = 1, out = layout(scale)
  for (let n = 0; n < 4 && !out.allTop; n++) { scale *= 0.9; out = layout(scale) }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="Noto Sans TC,Microsoft JhengHei,sans-serif"><rect width="${W}" height="${H}" fill="#fff"/>${out.texts}</svg>`
}

/* layout helpers */
const LOGO_T = "/logo_teal.png"
const LOGO_W = "/logo_white.png"
const logo = (white: boolean, x = 1295, y = 30, w = 275) => `<img data-k="img" src="${white ? LOGO_W : LOGO_T}" alt="TRACKER 翠克數位行銷" style="left:${x}px;top:${y}px;width:${w}px;height:${Math.round(w * 88 / 364)}px">`
const ttl = (t: string, x = 140, y = 28, size = 72) => `<div data-k="text" style="left:${x}px;top:${y}px;font-size:${size}px;font-weight:900;line-height:1.2;white-space:nowrap">${esc(t)}</div>`
const note = (t: string, x: number, y: number, size = 24, extra = "") => `<div data-k="text" contenteditable style="left:${x}px;top:${y}px;font-size:${size}px;font-weight:900;${extra}">${esc(t)}</div>`

function section(t: string): SlideData {
  return { bg: "#000000", html: `${logo(true)}<div data-k="text" data-center="1" style="left:0;top:0;width:1600px;height:900px;display:flex;align-items:center;justify-content:center;text-align:center;color:#FFD60A;font-size:92px;font-weight:900">${esc(t)}</div>` }
}

function tableHTML(x: number, y: number, w: number, cols: [string, number][], rows: (string | { t: string; span?: number; url?: string })[][], fs = 26, rowH = 0) {
  return `<table data-k="table" class="t" style="left:${x}px;top:${y}px;width:${w}px;font-size:${fs}px"><colgroup>${cols.map(c => `<col style="width:${c[1]}px">`).join("")}</colgroup><thead><tr>${cols.map(c => `<th style="height:${Math.max(60, rowH)}px">${esc(c[0])}</th>`).join("")}</tr></thead><tbody>${rows.map(r => `<tr>${r.map(c => {
    if (c && typeof c === "object" && "span" in c) return `<td colspan="${c.span}" contenteditable style="height:${rowH || 70}px">${esc(c.t)}</td>`
    if (c && typeof c === "object" && "url" in c) return `<td style="height:${rowH || 70}px"><a href="${esc(c.url as string)}" target="_blank" rel="noopener">${esc(c.t)}</a></td>`
    return `<td contenteditable style="height:${rowH || 70}px">${esc(c as string)}</td>`
  }).join("")}</tr>`).join("")}</tbody></table>`
}

/* 高峰標註：文字放在資料點附近，用一條線指到那一天 */
type Pt = [number, number]
type Box = { x0: number; y0: number; x1: number; y1: number }
interface Chart { left: number; top: number; w: number; h: number; lines: Pt[][] } // lines 為圖表內座標
interface Peak { x: number; y: number; label: string; url?: string } // x、y 為圖表內座標

const LINE_COLOR = "#3E6A85"

// 兩個方框重疊的面積
const overlap = (a: Box, b: Box) => Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0)) * Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0))

// 線段有多少比例穿過方框
function crossing(p: Pt, q: Pt, box: Box) {
  let n = 0
  for (let k = 0; k <= 40; k++) {
    const x = p[0] + (q[0] - p[0]) * k / 40, y = p[1] + (q[1] - p[1]) * k / 40
    if (x > box.x0 && x < box.x1 && y > box.y0 && y < box.y1) n++
  }
  return n / 41
}

export function peakMarks(c: Chart, peaks: Peak[]) {
  const measure = textMeasurer()
  // 依指定順序一個一個放；回傳畫面內容與整體扣分
  const place = (order: Peak[]) => {
  const used: Box[] = [] // 已放好的文字與指向線
  let lines = "", labels = "", total = 0

  order.forEach(p => {
    const widths = p.label.split("\n").map(t => measure(t, 24, 900))
    const tw = Math.min(220, Math.max(24, ...widths))
    const th = Math.max(64, widths.reduce((n, w) => n + Math.max(1, Math.ceil(w / 220)), 0) * 30)
    const link = p.url ? 42 : 0 // ↗ 按鈕佔的寬度
    const X = c.left + p.x, Y = c.top + p.y
    const minTop = c.top + 70, maxBottom = c.top + c.h - 110
    const curve = c.lines.map(l => l.map(([x, y]): Pt => [c.left + x, c.top + y]))

    let best: { cost: number; lx: number; top: number; segs: [Pt, Pt][]; box: Box; linkLeft: boolean } | null = null
    for (const dx of [0, -20, 20, -40, 40, -60, 60, -80, 80, -130, 130, -175, 175, -230, 230, -300, 300]) {
      for (let top = minTop; top <= maxBottom - th; top += 6) {
        const lx = X + dx, bottom = top + th
        // ↗ 預設放文字右側，右邊放不下才放左側
        const linkLeft = link > 0 && lx + tw / 2 + 4 + link > c.left + c.w - 4
        const box = { x0: lx - tw / 2 - 4 - (linkLeft ? link : 0), y0: top - 2, x1: lx + tw / 2 + 4 + (linkLeft ? 0 : link), y1: bottom + 2 }
        if (box.x0 < c.left + 68 || box.x1 > c.left + c.w - 4) continue // 左側留給 Y 軸數字
        const side = Math.sign(X - lx)
        // 文字只偏一點時，點仍在文字寬度內，維持一條直線
        const straight = Math.abs(dx) <= tw / 2 - 8
        let segs: [Pt, Pt][]
        if (straight && bottom <= Y - 18) {
          segs = [[[X, bottom + 4], [X, Y - 6]]]
        } else if (straight && top >= Y + 24) {
          segs = [[[X, Y + 6], [X, top - 4]]]
        } else if (bottom <= Y - 18) {
          // 文字在點的上方：垂直往下；有左右位移時接一段水平線（L 形）
          segs = [[[lx, bottom + 4], [lx, Y]], [[lx, Y], [X - side * 6, Y]]]
        } else if (dx && top < Y - 4 && bottom > Y + 4) {
          // 文字在點的左右兩側：水平線
          segs = [[[lx + side * (tw / 2 + 4 + (link && (side > 0) !== linkLeft ? link : 0)), Y], [X - side * 6, Y]]]
          if ((segs[0][1][0] - segs[0][0][0]) * side < 12) continue
        } else if (top >= Y + 24) {
          // 上方、左右都放不下時，放在點的下方
          segs = [[[X - side * 6, Y], [lx, Y]], [[lx, Y], [lx, top - 4]]]
        } else continue

        // 壓到折線、資料點、其他標註或指向線都要扣分
        let hit = 0
        for (const l of curve) {
          for (let k = 0; k < l.length; k++) {
            if (k) hit += crossing(l[k - 1], l[k], box) * 4000
            hit += overlap(box, { x0: l[k][0] - 7, y0: l[k][1] - 7, x1: l[k][0] + 7, y1: l[k][1] + 7 }) * 10
          }
        }
        for (const u of used) {
          hit += overlap(box, u) * 10
          segs.forEach(([a, b]) => { hit += crossing(a, b, u) * 4000 })
        }
        const gap = top >= Y ? top - Y : Y - bottom
        const cost = hit * 100 + (straight ? Math.abs(dx) * 0.5 : 150 + Math.abs(dx) * 2) + Math.abs(gap - 60) + (top >= Y + 24 ? 400 : 0)
        if (!best || cost < best.cost) best = { cost, lx, top, segs, box, linkLeft }
      }
    }
    if (!best) best = { cost: 1e9, lx: X, top: minTop, segs: [], box: { x0: X - tw / 2, y0: minTop, x1: X + tw / 2, y1: minTop + th }, linkLeft: false }
    total += best.cost

    const { lx, top, segs, box, linkLeft } = best
    used.push(box)
    segs.forEach(([a, b]) => {
      const w = Math.abs(b[0] - a[0]), h = Math.abs(b[1] - a[1])
      const seg = { x0: Math.min(a[0], b[0]) - 1, y0: Math.min(a[1], b[1]) - 1, x1: Math.max(a[0], b[0]) + 1, y1: Math.max(a[1], b[1]) + 1 }
      if (Math.max(w, h) < 12) return
      used.push(seg)
      lines += `<div data-k="rect" class="pkline" style="left:${seg.x0}px;top:${seg.y0}px;width:${seg.x1 - seg.x0}px;height:${seg.y1 - seg.y0}px;background:${LINE_COLOR}"></div>`
    })
    labels += `<div data-k="text" class="pk" contenteditable${p.url ? ` data-href="${esc(p.url)}"` : ""} style="left:${lx}px;top:${top}px;width:220px">${esc(p.label)}</div>`
    // 網頁專用：沒有 data-k，PPT 匯出會略過
    if (p.url) labels += `<a class="pklink" href="${esc(p.url)}" target="_blank" rel="noopener" title="開啟文章" style="left:${linkLeft ? lx - tw / 2 - 42 : lx + tw / 2 + 6}px;top:${top + th / 2 - 18}px">↗</a>`
  })
  // 線先放，才會在文字下層
  return { html: lines + labels, total }
  }

  // 試三種擺放順序（高的先、左到右、右到左），取扣分最少的
  const byX = [...peaks].sort((a, b) => a.x - b.x)
  return [[...byX].sort((a, b) => a.y - b.y), byX, [...byX].reverse()].map(place).sort((a, b) => a.total - b.total)[0].html
}

export function build(D: ReportData): SlideData[] {
  const S: SlideData[] = []
  const smp = `＊以內容有提到『${D.brand}』為取樣`
  const smpP = `＊以主文提到『${D.brand}』為取樣`

  // 1 封面
  S.push({ bg: "#459592", html: `${logo(true)}<div data-k="rect" style="left:430px;top:90px;width:22px;height:720px;background:#F3F5F9"></div><div data-k="text" contenteditable style="left:520px;top:170px;width:1060px;color:#F3F5F9;font-size:116px;font-weight:900;line-height:1.42;white-space:pre-line">${esc(D.brand + "\n" + D.period + "\n聲量分析報告")}</div>` })

  // 2 大綱
  S.push({ bg: "#F3F5F9", html: `${logo(false)}<div data-k="text" style="left:245px;top:340px;color:#459592;font-size:84px;font-weight:900">簡報大綱</div><div data-k="rect" style="left:826px;top:90px;width:18px;height:720px;background:#231f20"></div><div data-k="text" contenteditable style="left:1050px;top:240px;color:#459592;font-size:48px;font-weight:900;line-height:1.65;white-space:pre-line">${esc(["討論文來源區分", "聲量趨勢", "熱門關鍵字雲", "好感度調查", "互動力比較", "規劃分析建議", "續約口碑方案"].map(t => "• " + t).join("\n"))}</div>` })

  // 3 章節
  S.push(section("文章成效統計"))

  // 4 期間討論篇數
  const v = D.vt
  const lc = lineSVG(1115, 565, v.date, [{ color: "#5FBAFF", g: v.series[0]?.g || [] }], [{ color: "#5FBAFF", text: `${D.brand} ${fmt(v.total)} 筆(100.0%)` }])
  const vg = v.series[0]?.g || []
  const pks = peakMarks(
    { left: 220, top: 135, w: 1115, h: 565, lines: [vg.map((n, i) => lc.pos(i, n))] },
    D.peaks.map(p => { const [x, y] = lc.pos(p.i, vg[p.i] || 0); return { x, y, label: p.label, url: p.url } })
  )
  S.push({ bg: "#F3F5F9", html: `${ttl("期間討論篇數")}${logo(false)}<div data-k="img" class="chartbox" style="left:220px;top:135px;width:1115px;height:565px">${lc.svg}</div>${pks}${note(smp, 220, 850, 22)}<div data-k="text" style="left:920px;top:790px;font-size:62px;font-weight:900">總討論則數</div><div data-k="text" contenteditable style="left:1265px;top:762px;font-size:96px;font-weight:900;color:#FFD60A;border-bottom:5px solid #FFD60A;line-height:1.1">${fmt(v.total)}則</div>` })

  // 5 聲量分佈趨勢
  const dl: Record<string, string> = { news: "新聞類", sm: "社群類", bbs: "討論區", blog: "部落格", places: "地點評論" }
  const drows = D.vd.series.filter(s => dl[s.key] && (s.t > 0 || ["news", "sm", "bbs"].includes(s.key))).map(s => [dl[s.key], fmt(s.t)])
  S.push({ bg: "#F3F5F9", html: `${ttl("聲量分佈趨勢")}${logo(false)}${tableHTML(165, 195, 1290, [["平台", 645], ["討論數", 645]], drows, 28, 120)}${note(smp, 1140, 845, 22)}` })

  // 6 聲量分佈細分
  const prow = D.dsr.results.by_type.filter(b => ["sm", "bbs"].includes(b.key)).flatMap(b => b.sources).sort((a, b) => b.count - a.count).slice(0, 8).map(s => [plat(s.name), fmt(s.count)])
  S.push({ bg: "#F3F5F9", html: `${ttl("聲量分佈細分")}<div data-k="text" style="left:610px;top:88px;font-size:22px;font-weight:900">${esc(smp)}</div>${logo(false)}${tableHTML(185, 190, 1250, [["社群/討論區平台", 625], ["討論數", 625]], prow, 24, Math.min(90, Math.floor(620 / Math.max(1, prow.length + 1))))}` })

  // 7 各平台最多回文數
  const tops = (arr: Post[], metric: "comments" | "likes", head: string, y: number) => {
    const rows = arr.map(p => [plat(p.media), nameOf(p), { t: p.link || "", url: safeUrl(p.link) }, fmt(p.engagement?.[metric]), p._type || ""])
    return tableHTML(15, y, 1570, [["平台", 160], ["名稱", 400], ["貼文連結", 745], [head, 120], ["類型", 145]], rows, 17, Math.floor((880 - y) / Math.max(1, rows.length + 1)))
  }
  S.push({ bg: "#F3F5F9", html: `${ttl("各平台最多回文數細分", 40)}<div data-k="text" style="left:800px;top:88px;font-size:22px;font-weight:900">${esc(smpP)}</div>${logo(false)}${tops(D.topC, "comments", "回文數", 150)}` })

  // 8 各平台最多讚
  S.push({ bg: "#F3F5F9", html: `${ttl("各平台最多讚/愛心細分", 55, 48)}<div data-k="text" style="left:850px;top:118px;font-size:22px;font-weight:900">${esc(smpP)}</div>${logo(false)}${tops(D.topL, "likes", "讚數", 170)}` })

  // 9 章節
  S.push(section("聲量趨勢"))

  // 10 聲量傳播趨勢
  const top5 = (a: { source: string; name: string }[]) => a.slice(0, 5).map(c => `${plat(c.source)}-${c.name}`).join("、")
  S.push({ bg: "#F3F5F9", html: `${ttl("聲量傳播趨勢")}${logo(false)}${note("＊以『討論筆數』為劃分標準", 1075, 205, 24)}<div data-k="img" class="chartbox" style="left:236px;top:300px;width:1090px;height:380px">${heatSVG(1090, 380, D.sp.periods, D.sp.channels, D.sp.max_value || 1)}</div><div data-k="text" contenteditable style="left:236px;top:735px;width:1150px;font-size:30px;font-weight:900;color:#FF0000;line-height:1.4"><span style="color:#000">＊討論度前五名：</span>${esc(top5(D.sp.channels))}</div>` })

  // 11 關鍵領袖
  const leaders = rankLeaders(D.ol)
  S.push({ bg: "#F3F5F9", html: `${ttl("關鍵領袖")}${logo(false)}<div data-k="img" class="chartbox" style="left:475px;top:80px;width:650px;height:665px">${leaderSVG(650, 665, leaders.slice(0, 10))}</div><div data-k="text" contenteditable style="left:540px;top:780px;width:1000px;font-size:28px;font-weight:900;color:#FF0000;line-height:1.4"><span style="color:#000">＊討論度前五名：</span>${esc(top5(leaders))}</div>${note("＊以『討論數』＋『按讚數』為劃分標準", 175, 862, 22)}` })

  // 12 章節
  S.push(section("熱門關鍵字"))

  // 13 關鍵字雲
  S.push({ bg: "#F3F5F9", html: `${ttl("熱門關鍵字雲", 205)}${logo(false)}<div data-k="img" class="chartbox" style="left:240px;top:168px;width:1110px;height:588px">${cloudSVG(1110, 588, D.hk)}</div><div data-k="text" contenteditable style="left:675px;top:815px;width:880px;font-size:30px;font-weight:900;color:#FF0000"><span style="color:#000">*討論度前六名：</span>${esc(D.hk.slice(0, 6).map(i => i.name).join("、"))}</div>` })

  // 14 章節
  S.push(section("網路好感度"))

  // 15 網路好感度
  const se = D.se
  const ser = (k: string) => se.series.find(s => s.key === k) || { g: se.date.map(() => 0), t: 0, pc: 0 }
  const sc: [string, string, string][] = [["positive", "正面", "#FE7966"], ["neutral", "中立", "#4CD2AA"], ["negative", "負面", "#3FA4CF"]]
  const sl = lineSVG(1138, 548, se.date, sc.map(([k, , c]) => ({ color: c, g: ser(k).g })), sc.map(([k, l, c]) => ({ color: c, text: `${l} ${fmt(ser(k).t)} 筆(${(+ser(k).pc).toFixed(2)}%)` })))
  const spk = peakMarks(
    { left: 255, top: 262, w: 1138, h: 548, lines: sc.map(([k]) => ser(k).g.map((n, i) => sl.pos(i, n))) },
    D.peaks.flatMap(p => {
      const i = se.date.indexOf(v.date[p.i])
      if (i < 0) return []
      const [x, y] = sl.pos(i, Math.max(...sc.map(([k]) => ser(k).g[i] || 0)))
      return [{ x, y, label: p.label, url: p.url }]
    })
  )
  S.push({ bg: "#F3F5F9", html: `${ttl("網路好感度偵測", 55)}${logo(false)}<div data-k="img" class="chartbox" style="left:255px;top:262px;width:1138px;height:548px">${sl.svg}</div>${spk}` })

  // 16 章節
  S.push(section("互動力比較"))

  // 17 互動力比較
  const ip = D.ip
  const dif = (n?: number) => n == null ? "" : (n >= 0 ? "▲ " : "▼ ") + fmt(Math.abs(n))
  S.push({ bg: "#F3F5F9", html: `${ttl("互動力比較", 125)}${logo(false)}${tableHTML(260, 330, 1080, [["期間", 290], ["文章數", 150], ["留言數", 150], ["按讚數", 160], ["被分享數", 160], ["互動力差距", 170]], [["前期 " + (ip.previous?.interval || ""), fmt(ip.previous?.posts), fmt(ip.previous?.comments), fmt(ip.previous?.likes), fmt(ip.previous?.shares), ""], ["本期 " + (ip.current?.interval || ""), fmt(ip.current?.posts) + "\n" + dif(ip.diff?.posts), fmt(ip.current?.comments) + "\n" + dif(ip.diff?.comments), fmt(ip.current?.likes) + "\n" + dif(ip.diff?.likes), fmt(ip.current?.shares) + "\n" + dif(ip.diff?.shares), (ip.engagement_change_pc != null && ip.engagement_change_pc >= 0 ? "▲ " : "▼ ") + Math.abs(+(ip.engagement_change_pc || 0)).toFixed(2) + "%"]], 20, 90)}<div data-k="text" style="left:260px;top:280px;font-size:26px;font-weight:900">${esc(D.brand)}</div>${note("＊互動力差距是利用文章數、留言數、按讚數、被分享數的前後期成長率加權計算產生，單位為『加權百分比』", 380, 820, 20, "width:1180px;text-align:right")}` })

  // 18 章節
  S.push(section("規劃分析建議"))

  // 19–20 規劃分析建議
  const planP = (a: string, b: string): SlideData => ({ bg: "#459592", html: `${logo(true)}<div data-k="text" style="left:55px;top:30px;color:#fff;font-size:64px;font-weight:900">規劃分析建議</div><div data-k="text" style="left:60px;top:125px;font-size:46px;font-weight:900">-${a}</div><div data-k="text" contenteditable style="left:70px;top:200px;width:1460px;height:270px;font-size:24px;font-weight:700;line-height:1.6"><span class="ph">（點此輸入內容）</span></div><div data-k="text" style="left:60px;top:490px;font-size:46px;font-weight:900">-${b}</div><div data-k="text" contenteditable style="left:70px;top:565px;width:1460px;height:300px;font-size:24px;font-weight:700;line-height:1.6"><span class="ph">（點此輸入內容）</span></div>` })
  S.push(planP("針對文章分析建議", "針對聲量分析建議"))
  S.push(planP("針對關鍵字＆好感度建議", "針對互動力建議"))

  // 21 後續切角規劃
  S.push({ bg: "#F3F5F9", html: `${ttl("後續切角規劃", 80, 20)}${logo(false)}${tableHTML(232, 170, 1070, [["類型", 255], ["平台", 405], ["切角/標題", 410]], Array.from({ length: 6 }, () => ["", "", ""]), 24, 100)}` })

  // 22 章節
  S.push(section("建議執行報價"))

  // 23 建議執行報價
  S.push({ bg: "#F3F5F9", html: `${ttl("建議執行報價", 70, 20)}${logo(false)}${tableHTML(72, 142, 1505, [["項目", 305], ["內容", 685], ["數量(一季)", 515]], [["", "", ""], ["", "", ""], ["", "", ""], [{ span: 2, t: "費用合計（未稅）" }, ""], [{ span: 2, t: "續約優惠（未稅）" }, ""], [{ span: 2, t: "優惠含稅總計" }, ""]], 26, 100)}` })

  // 24 謝謝閱覽
  S.push({ bg: "#000000", html: `<div data-k="text" style="left:0;top:300px;width:1600px;text-align:center;color:#FFD60A;font-size:96px;font-weight:900">謝謝閱覽</div><div data-k="text" style="left:0;top:470px;width:1600px;text-align:center;color:#fff;font-size:36px;font-weight:900">如果有任何問題，都可以跟我們聯繫</div>${logo(true, 665, 555, 270)}` })

  return S
}

/* 找高峰（聲量前5高、彼此間隔≥4天、且>max(5,中位數×1.8) */
export function findPeaks(dates: string[], values: number[]): { i: number; date: string }[] {
  if (!values.length) return []
  const sorted = [...values].sort((a, b) => a - b)
  const med = sorted[Math.floor(sorted.length / 2)]
  const threshold = Math.max(5, med * 1.8)
  const candidates = values.map((v, i) => ({ i, v })).filter(c => c.v > threshold).sort((a, b) => b.v - a.v)
  const peaks: { i: number; date: string }[] = []
  for (const c of candidates) {
    if (peaks.length >= 5) break
    if (peaks.every(p => Math.abs(p.i - c.i) >= 4)) peaks.push({ i: c.i, date: dates[c.i] })
  }
  return peaks
}

/* posTerms / overlaps for noise check */
export function posTerms(q: string): string[] {
  return q.replace(/!\([^()]*\)/g, " ").replace(/![^|&()~!\s]+/g, " ").split(/[|&()~\s!]+/).map(t => t.replace(/\\/g, "").trim()).filter(t => t && !/^\d+$/.test(t) && !/[?*]/.test(t))
}

export function overlaps(arts: { title?: string; content?: string }[], terms: string[]): { v: string; ids: number[] }[] {
  const han = /\p{Script=Han}/u
  const stop = /[的是用了在跟和與及或也都很買噴擦有沒到個款支罐瓶選愛推喜歡家牌試過入送找問團購說以給把讓對於含包為等從向]/
  const map: Record<string, { v: string; ids: number[] }> = {}
  arts.forEach((a, i) => {
    const tx = String((a.title || "") + " " + (a.content || ""))
    const seen = new Set<string>()
    terms.forEach(t => {
      let k = tx.indexOf(t)
      while (k >= 0) {
        const pre = tx[k - 1] || ""
        if (han.test(pre) && !stop.test(pre)) {
          const v = pre + t
          if (!seen.has(v)) { seen.add(v); (map[v] = map[v] || { v, ids: [] }).ids.push(i) }
        }
        k = tx.indexOf(t, k + 1)
      }
    })
  })
  return Object.values(map).sort((x, y) => y.ids.length - x.ids.length)
}

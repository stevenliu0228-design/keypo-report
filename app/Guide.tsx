// 網頁最上方的操作說明（預設展開，點標題可收合）
const B = ({ children }: { children: React.ReactNode }) => (
  <span style={{ display: "inline-block", background: "#111", color: "#FFD60A", borderRadius: 6, padding: "0 7px", fontWeight: 700, fontSize: 13, lineHeight: "22px" }}>{children}</span>
)
const F = ({ children }: { children: React.ReactNode }) => <strong style={{ color: "#2f6f6d" }}>「{children}」</strong>

const h: React.CSSProperties = { fontWeight: 900, fontSize: 15, marginTop: 14 }
const ul: React.CSSProperties = { margin: "4px 0 0", paddingLeft: 22, listStyle: "disc" }

export default function Guide() {
  return (
    <details style={{ background: "#fff", borderRadius: 14, padding: "14px 20px", margin: "16px 0 22px", boxShadow: "0 4px 18px rgba(0,0,0,.08)", fontSize: 14, lineHeight: 1.9, color: "#15191c" }}>
      <summary style={{ fontWeight: 900, fontSize: 18, cursor: "pointer", color: "#459592" }}>📖 操作步驟（第一次使用請先看，點這裡展開）</summary>

      <div style={h}>步驟 1：輸入品牌名稱</div>
      <ul style={ul}>
        <li>在<F>品牌顯示名稱</F>輸入品牌，例如：髮基因。這個名稱會出現在封面與標題。</li>
      </ul>

      <div style={h}>步驟 2：設定關鍵字（三種方式「選一種」就好）</div>
      <ul style={ul}>
        <li><strong>方式 A｜原本就有設定好的語法：</strong>按 <B>A｜我已經有語法</B> → 貼到<F>KEYPO 查詢關鍵字</F>欄位。</li>
        <li><strong>方式 B｜從官網找：</strong>按 <B>B｜從官網找</B> → 在<F>輸入品牌官網網址</F>欄貼上網址 → 按 <B>抓取官網</B> → 按 <B>找出關鍵字</B> → 勾選要用的詞 → 按 <B>組成布林語法</B>。抓不到官網時，把官網內容直接貼到下方文字框。</li>
        <li><strong>方式 C｜用白話敘述：</strong>按 <B>C｜用白話敘述</B> → 輸入想查什麼，例如「髮基因洗髮精，包含品牌英文名 UraniQ」→ 按 <B>轉換</B> → 按 <B>套用到關鍵字</B>。</li>
      </ul>

      <div style={h}>步驟 3：檢查語法與命中數</div>
      <ul style={ul}>
        <li>按 <B>檢查語法與命中數</B>，確認顯示「語法正確」，而且命中數量合理。</li>
      </ul>

      <div style={h}>步驟 4：雜訊檢查</div>
      <ul style={ul}>
        <li>按 <B>雜訊檢查</B> → 勾選跟品牌無關的項目 → 按 <B>套用勾選的排除</B>。</li>
      </ul>

      <div style={h}>步驟 5：選期間與資料來源</div>
      <ul style={ul}>
        <li>填<F>開始日期</F>和<F>結束日期</F>，期間可任意選擇。</li>
        <li>在<F>資料來源</F>勾選新聞、社群、討論區、部落格。</li>
      </ul>

      <div style={h}>步驟 6：產生報告</div>
      <ul style={ul}>
        <li>按 <B>產生報告</B>，等進度跑完。期間不要重新整理或關閉網頁。</li>
        <li>出現黃色「關鍵字可能抓到雜訊」框時：勾選無關的詞 → 按 <B>排除勾選的詞並重新產生</B>。</li>
      </ul>

      <div style={h}>步驟 7：檢查與修改</div>
      <ul style={ul}>
        <li>往下看 24 頁投影片，要改文字或表格，直接點該處輸入。</li>
        <li>高峰標註旁的綠色 ↗ 可開啟原文，請確認標註內容與文章相符。</li>
        <li>空白的標註或說明請自行填寫。</li>
      </ul>

      <div style={h}>步驟 8：下載簡報</div>
      <ul style={ul}>
        <li>按 <B>下載 PPT</B>。</li>
      </ul>

      <div style={{ marginTop: 14, padding: "8px 12px", background: "#fffbe6", border: "1.5px solid #FFD60A", borderRadius: 8, fontWeight: 700 }}>
        ⚠️ 網頁只會記住品牌、關鍵字、期間和資料來源。重新整理或重新產生後，投影片上手動改的內容會消失，改完請馬上下載 PPT。
      </div>
    </details>
  )
}

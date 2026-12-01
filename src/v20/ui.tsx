// V2.0 共享 UI 基础件：视觉令牌全部复用 index.css 现有语义变量，兼容「清爽 / 科技」双皮肤。
import React, { useEffect, useRef } from "react"

/* 子路径资源（Vite base = /chengyun-ai/v2.0/，严禁硬编码根路径） */
export function assetUrl(p: string): string {
  if (!p) return p
  if (/^(https?:|data:)/.test(p)) return p
  const base = (import.meta.env.BASE_URL ?? "/").replace(/\/$/, "")
  return p.startsWith("/") ? `${base}${p}` : `${base}/${p}`
}
export function fmtTime(ts: number): string {
  const d = new Date(ts)
  const p = (n: number) => String(n).padStart(2, "0")
  return `${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`
}
export function fmtClock(ts: number): string {
  const d = new Date(ts)
  const p = (n: number) => String(n).padStart(2, "0")
  return `${p(d.getHours())}:${p(d.getMinutes())}`
}

/* ───────── 按钮 ───────── */
type BtnVariant = "primary" | "ghost" | "danger" | "warn" | "ok" | "soft"
export function Btn({ v = "ghost", sm, disabled, title, style, onClick, children }: {
  v?: BtnVariant; sm?: boolean; disabled?: boolean; title?: string
  style?: React.CSSProperties; onClick?: (e: React.MouseEvent) => void; children: React.ReactNode
}) {
  const base: React.CSSProperties = {
    display: "inline-flex", alignItems: "center", gap: 4, whiteSpace: "nowrap",
    padding: sm ? "4px 10px" : "7px 14px", borderRadius: 8, cursor: disabled ? "not-allowed" : "pointer",
    fontSize: sm ? 12 : 13, fontWeight: 600, lineHeight: 1.4, transition: "all .15s", userSelect: "none",
  }
  const skins: Record<BtnVariant, React.CSSProperties> = {
    primary: { background: "var(--primary)", color: "var(--primary-foreground)", border: "1px solid transparent" },
    ghost: { background: "transparent", color: "var(--primary)", border: "1px solid var(--border-strong)" },
    soft: { background: "var(--primary-light)", color: "var(--primary)", border: "1px solid transparent" },
    danger: { background: "transparent", color: "var(--status-invalid)", border: "1px solid var(--status-invalid)" },
    warn: { background: "transparent", color: "var(--status-warning)", border: "1px solid var(--status-warning)" },
    ok: { background: "transparent", color: "var(--status-closed)", border: "1px solid var(--status-closed)" },
  }
  return (
    <button
      title={title}
      disabled={disabled}
      onClick={e => { if (!disabled) onClick?.(e) }}
      style={{ ...base, ...skins[v], opacity: disabled ? 0.45 : 1, ...style }}
    >{children}</button>
  )
}

/* ───────── 标签 ───────── */
export function Tag({ c, children, style }: { c?: string; children: React.ReactNode; style?: React.CSSProperties }) {
  const color = c ?? "var(--muted-foreground)"
  return (
    <span style={{
      display: "inline-flex", alignItems: "center", padding: "1px 8px", borderRadius: 999,
      fontSize: 11, fontWeight: 600, color, background: `color-mix(in srgb, ${color} 12%, transparent)`,
      border: `1px solid color-mix(in srgb, ${color} 32%, transparent)`, whiteSpace: "nowrap", ...style,
    }}>{children}</span>
  )
}

export const statusColor = (s: string): string => {
  if (s === "PENDING_ACCEPT" || s.startsWith("ACCEPT")) return "var(--status-pending-case)"
  if (s === "PENDING_DISPOSE" || s.startsWith("DISPOSE")) return "var(--status-pending-handle)"
  if (s === "PENDING_VERIFY" || s.startsWith("VERIFY")) return "var(--status-pending-inspect)"
  if (s === "CLOSED" || s === "LOCAL_CLOSED") return "var(--status-closed)"
  if (s === "VOIDED") return "var(--status-aborted)"
  if (s === "INVALID" || s === "SPECIAL_NO_ISSUE") return "var(--status-invalid)"
  return "var(--muted-foreground)"
}

/* ───────── 卡片 / 分区标题 ───────── */
export function Card({ style, onClick, children }: { style?: React.CSSProperties; onClick?: () => void; children: React.ReactNode }) {
  return (
    <div onClick={onClick} style={{
      background: "var(--card)", border: "1px solid var(--border)", borderRadius: "var(--radius)",
      boxShadow: "var(--shadow-sm)", padding: 14, ...style,
    }}>{children}</div>
  )
}
export function SectionTitle({ children, extra, style }: { children: React.ReactNode; extra?: React.ReactNode; style?: React.CSSProperties }) {
  return (
    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", margin: "2px 0 10px", ...style }}>
      <div style={{ fontSize: 14, fontWeight: 700, color: "var(--foreground)" }}>{children}</div>
      {extra}
    </div>
  )
}

/* ───────── 弹窗 / 抽屉 ───────── */
export function Modal({ w = 640, onClose, title, children, footer }: {
  w?: number; onClose: () => void; title: React.ReactNode; children: React.ReactNode; footer?: React.ReactNode
}) {
  useEffect(() => {
    const h = (e: KeyboardEvent) => { if (e.key === "Escape") onClose() }
    window.addEventListener("keydown", h)
    return () => window.removeEventListener("keydown", h)
  }, [onClose])
  return (
    <div onMouseDown={e => { if (e.target === e.currentTarget) onClose() }} style={{
      position: "fixed", inset: 0, zIndex: 900, display: "flex", alignItems: "center", justifyContent: "center",
      background: "rgba(10,22,40,0.45)", backdropFilter: "blur(3px)", padding: 24,
    }}>
      <div style={{
        width: `min(${w}px, 92vw)`, maxHeight: "86vh", display: "flex", flexDirection: "column",
        background: "var(--card-solid)", borderRadius: "var(--radius-lg)", boxShadow: "var(--shadow-lg)", overflow: "hidden",
      }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "14px 18px", borderBottom: "1px solid var(--border)" }}>
          <div style={{ fontSize: 15, fontWeight: 700 }}>{title}</div>
          <div onClick={onClose} style={{ cursor: "pointer", fontSize: 18, color: "var(--muted-foreground)", lineHeight: 1 }}>×</div>
        </div>
        <div style={{ flex: 1, overflow: "auto", padding: 18 }}>{children}</div>
        {footer && <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", padding: "12px 18px", borderTop: "1px solid var(--border)" }}>{footer}</div>}
      </div>
    </div>
  )
}
export function Drawer({ w = 560, onClose, title, children, footer }: {
  w?: number; onClose: () => void; title: React.ReactNode; children: React.ReactNode; footer?: React.ReactNode
}) {
  return (
    <div onMouseDown={e => { if (e.target === e.currentTarget) onClose() }} style={{
      position: "fixed", inset: 0, zIndex: 900, display: "flex", justifyContent: "flex-end",
      background: "rgba(10,22,40,0.35)", backdropFilter: "blur(2px)",
    }}>
      <div style={{
        width: `min(${w}px, 94vw)`, height: "100%", display: "flex", flexDirection: "column",
        background: "var(--card-solid)", boxShadow: "var(--shadow-lg)",
      }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "14px 18px", borderBottom: "1px solid var(--border)" }}>
          <div style={{ fontSize: 15, fontWeight: 700 }}>{title}</div>
          <div onClick={onClose} style={{ cursor: "pointer", fontSize: 18, color: "var(--muted-foreground)", lineHeight: 1 }}>×</div>
        </div>
        <div style={{ flex: 1, overflow: "auto", padding: 18 }}>{children}</div>
        {footer && <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", padding: "12px 18px", borderTop: "1px solid var(--border)" }}>{footer}</div>}
      </div>
    </div>
  )
}

/* ───────── 表单 ───────── */
export function Field({ label, required, err, hint, children, w }: {
  label: string; required?: boolean; err?: string; hint?: string; children: React.ReactNode; w?: number
}) {
  return (
    <label style={{ display: "flex", flexDirection: "column", gap: 5, width: w }}>
      <span style={{ fontSize: 12, fontWeight: 600, color: "var(--muted-foreground)" }}>
        {label}{required && <b style={{ color: "var(--status-invalid)" }}> *</b>}
      </span>
      {children}
      {err
        ? <span style={{ fontSize: 11, color: "var(--status-invalid)" }}>{err}</span>
        : hint ? <span style={{ fontSize: 11, color: "var(--muted-foreground)" }}>{hint}</span> : null}
    </label>
  )
}
export const inputStyle = (err?: boolean): React.CSSProperties => ({
  height: 34, padding: "0 10px", borderRadius: 8, fontSize: 13, outline: "none", width: "100%",
  border: `1px solid ${err ? "var(--status-invalid)" : "var(--border-strong)"}`,
  background: "var(--card-solid)", color: "var(--foreground)",
  boxShadow: err ? "0 0 0 2px color-mix(in srgb, var(--status-invalid) 18%, transparent)" : "none",
})
export function TextInput(p: React.InputHTMLAttributes<HTMLInputElement> & { err?: boolean }) {
  const { err, ...rest } = p
  return <input {...rest} style={{ ...inputStyle(err), ...p.style }} />
}
export function TextArea(p: React.TextareaHTMLAttributes<HTMLTextAreaElement> & { err?: boolean }) {
  const { err, ...rest } = p
  return <textarea {...rest} style={{ ...inputStyle(err), height: "auto", minHeight: 64, padding: "8px 10px", resize: "vertical", ...p.style }} />
}
export function Select(p: React.SelectHTMLAttributes<HTMLSelectElement> & { err?: boolean }) {
  const { err, ...rest } = p
  return <select {...rest} style={{ ...inputStyle(err), cursor: "pointer", ...p.style }} />
}
export function SearchBox({ value, onChange, placeholder = "搜索…" }: { value: string; onChange: (v: string) => void; placeholder?: string }) {
  return <TextInput value={value} onChange={e => onChange(e.target.value)} placeholder={placeholder} style={{ width: 200 }} />
}

/* ───────── 表格 ───────── */
export function Table({ cols, children, empty }: {
  cols: { k: string; label: string; w?: number | string }[]; children: React.ReactNode; empty?: string
}) {
  const ref = useRef<HTMLTableSectionElement>(null)
  const isEmpty = React.Children.count(children) === 0
  return (
    <div style={{ overflowX: "auto", border: "1px solid var(--border)", borderRadius: 10, background: "var(--card)" }}>
      <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
        <thead>
          <tr>
            {cols.map(c => (
              <th key={c.k} style={{
                textAlign: "left", padding: "9px 12px", fontSize: 12, color: "var(--muted-foreground)",
                fontWeight: 600, borderBottom: "1px solid var(--border)", whiteSpace: "nowrap", width: c.w, background: "var(--background-soft)",
              }}>{c.label}</th>
            ))}
          </tr>
        </thead>
        <tbody ref={ref}>{children}</tbody>
      </table>
      {isEmpty && <div style={{ padding: 28, textAlign: "center", color: "var(--muted-foreground)", fontSize: 13 }}>{empty ?? "暂无数据"}</div>}
    </div>
  )
}
export function Td({ children, style, onClick, colSpan }: { children?: React.ReactNode; style?: React.CSSProperties; onClick?: React.MouseEventHandler; colSpan?: number }) {
  return <td colSpan={colSpan} onClick={onClick} style={{ padding: "9px 12px", borderBottom: "1px solid var(--border)", verticalAlign: "middle", ...style }}>{children}</td>
}

/* ───────── 图片缩略图 ───────── */
export function ImgThumb({ src, w = 64, h = 48, onClick, title }: { src: string; w?: number; h?: number; onClick?: () => void; title?: string }) {
  return (
    <img
      src={assetUrl(src)} alt={title ?? ""} title={title}
      onClick={onClick}
      style={{
        width: w, height: h, objectFit: "cover", borderRadius: 6, border: "1px solid var(--border)",
        cursor: onClick ? "zoom-in" : "default", background: "var(--background-soft)", display: "block",
      }}
      onError={e => { (e.target as HTMLImageElement).style.visibility = "hidden" }}
    />
  )
}
/** 大图预览 */
export function ImgViewer({ src, onClose }: { src: string | null; onClose: () => void }) {
  if (!src) return null
  return (
    <div onClick={onClose} style={{ position: "fixed", inset: 0, zIndex: 999, background: "rgba(8,16,30,0.72)", display: "flex", alignItems: "center", justifyContent: "center", cursor: "zoom-out" }}>
      <img src={assetUrl(src)} alt="" style={{ maxWidth: "86vw", maxHeight: "86vh", borderRadius: 10, boxShadow: "var(--shadow-lg)" }} />
    </div>
  )
}

/* ───────── 页头（模块内页） ───────── */
export function PageHead({ title, right, tabs, tab, onTab }: {
  title: React.ReactNode; right?: React.ReactNode
  tabs?: { k: string; label: string }[]; tab?: string; onTab?: (k: string) => void
}) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10, marginBottom: 12 }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
        <div style={{ fontSize: 18, fontWeight: 800, color: "var(--foreground)" }}>{title}</div>
        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>{right}</div>
      </div>
      {tabs && (
        <div style={{ display: "flex", gap: 18, borderBottom: "1px solid var(--border)" }}>
          {tabs.map(x => {
            const active = tab === x.k
            return (
              <div key={x.k} onClick={() => onTab?.(x.k)} style={{
                padding: "8px 2px", fontSize: 13, cursor: "pointer", userSelect: "none",
                fontWeight: active ? 600 : 400,
                color: active ? "var(--primary)" : "var(--muted-foreground)",
                borderBottom: active ? "2px solid var(--primary)" : "2px solid transparent",
                marginBottom: -1,
              }}>{x.label}</div>
            )
          })}
        </div>
      )}
    </div>
  )
}

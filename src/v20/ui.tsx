// V2.0 共享 UI 基础件：视觉令牌全部复用 index.css 现有语义变量，完美兼容「清爽 / 科技」双皮肤。
import React, { useEffect, useRef } from "react"

/* 子路径资源（Vite base = /chengyun-ai/v2.0/，幂等防重复拼接） */
export function assetUrl(p: string): string {
  if (!p) return p
  if (/^(https?:|data:|blob:)/.test(p)) return p
  // 兼容旧缓存中的黑边样图路径，自动映射为满画幅实景图
  const clean = p.replace(/trash-after[23]\.png/g, "trash-after.png")
  const base = (import.meta.env.BASE_URL ?? "/").replace(/\/$/, "")
  if (base && (clean === base || clean.startsWith(`${base}/`))) return clean
  return clean.startsWith("/") ? `${base}${clean}` : `${base}/${clean}`
}

/** 优雅的双皮肤自适应占位 SVG（杜绝图片异常时出现纯黑块或 alt 文字外溢） */
export const FALLBACK_SCENE_SVG =
  "data:image/svg+xml;utf8," +
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="200" viewBox="0 0 320 200">` +
      `<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">` +
      `<stop offset="0%" stop-color="#1e3a5f" stop-opacity="0.22"/>` +
      `<stop offset="100%" stop-color="#326dff" stop-opacity="0.12"/>` +
      `</linearGradient></defs>` +
      `<rect width="320" height="200" fill="url(#g)"/>` +
      `<g fill="none" stroke="#6e8197" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" opacity="0.65" transform="translate(136,76)">` +
      `<rect x="4" y="8" width="40" height="30" rx="5"/>` +
      `<circle cx="24" cy="23" r="7"/>` +
      `<path d="M16 8l3-4h10l3 4"/>` +
      `</g></svg>`
  )

export function handleImgError(e: React.SyntheticEvent<HTMLImageElement>) {
  const el = e.currentTarget
  if (el.dataset.fallbackApplied === "1") return
  el.dataset.fallbackApplied = "1"
  el.src = FALLBACK_SCENE_SVG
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
    display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 5, whiteSpace: "nowrap",
    padding: sm ? "4px 10px" : "7px 14px", borderRadius: 8, cursor: disabled ? "not-allowed" : "pointer",
    fontSize: sm ? 12 : 13, fontWeight: 600, lineHeight: 1.4, transition: "all .15s", userSelect: "none",
  }
  const skins: Record<BtnVariant, React.CSSProperties> = {
    primary: {
      background: "var(--primary)", color: "var(--primary-foreground)",
      border: "1px solid var(--primary)", boxShadow: "0 2px 8px rgba(50,109,255,0.22)",
    },
    ghost: { background: "var(--control-bg)", color: "var(--foreground)", border: "1px solid var(--border-strong)" },
    soft: { background: "var(--primary-light)", color: "var(--primary)", border: "1px solid rgba(50,109,255,0.22)" },
    danger: {
      background: "rgba(228,94,88,0.08)", color: "var(--status-invalid)",
      border: "1px solid rgba(228,94,88,0.36)",
    },
    warn: {
      background: "rgba(255,122,66,0.08)", color: "var(--status-warning)",
      border: "1px solid rgba(255,122,66,0.36)",
    },
    ok: {
      background: "rgba(53,185,133,0.08)", color: "var(--status-closed)",
      border: "1px solid rgba(53,185,133,0.36)",
    },
  }
  return (
    <button
      type="button"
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
      border: `1px solid color-mix(in srgb, ${color} 30%, transparent)`, whiteSpace: "nowrap", ...style,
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
      background: "var(--card)", backdropFilter: "blur(14px)", WebkitBackdropFilter: "blur(14px)",
      border: "1px solid var(--border)", borderRadius: "var(--radius)",
      boxShadow: "var(--shadow)", padding: 14, ...style,
    }}>{children}</div>
  )
}
export function SectionTitle({ children, extra, style }: { children: React.ReactNode; extra?: React.ReactNode; style?: React.CSSProperties }) {
  return (
    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, margin: "2px 0 10px", ...style }}>
      <div style={{ fontSize: 14, fontWeight: 700, color: "var(--foreground)" }}>{children}</div>
      {extra}
    </div>
  )
}

/* ───────── 弹窗 / 抽屉（使用 --panel-solid 兼容科技深色皮肤） ───────── */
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
      background: "rgba(10,22,40,0.48)", backdropFilter: "blur(4px)", padding: 24,
    }}>
      <div style={{
        width: `min(${w}px, 92vw)`, maxHeight: "86vh", display: "flex", flexDirection: "column",
        background: "var(--panel-solid)", color: "var(--foreground)", border: "1px solid var(--border)",
        borderRadius: "var(--radius-lg)", boxShadow: "var(--shadow-lg)", overflow: "hidden",
      }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "14px 18px", borderBottom: "1px solid var(--border)" }}>
          <div style={{ fontSize: 15, fontWeight: 700 }}>{title}</div>
          <button type="button" onClick={onClose} style={{ border: "none", background: "transparent", cursor: "pointer", fontSize: 18, color: "var(--muted-foreground)", lineHeight: 1 }}>×</button>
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
  useEffect(() => {
    const h = (e: KeyboardEvent) => { if (e.key === "Escape") onClose() }
    window.addEventListener("keydown", h)
    return () => window.removeEventListener("keydown", h)
  }, [onClose])
  return (
    <div onMouseDown={e => { if (e.target === e.currentTarget) onClose() }} style={{
      position: "fixed", inset: 0, zIndex: 900, display: "flex", justifyContent: "flex-end",
      background: "rgba(10,22,40,0.42)", backdropFilter: "blur(3px)",
    }}>
      <div style={{
        width: `min(${w}px, 94vw)`, height: "100%", display: "flex", flexDirection: "column",
        background: "var(--panel-solid)", color: "var(--foreground)", borderLeft: "1px solid var(--border)",
        boxShadow: "var(--shadow-lg)",
      }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "14px 18px", borderBottom: "1px solid var(--border)" }}>
          <div style={{ fontSize: 15, fontWeight: 700 }}>{title}</div>
          <button type="button" onClick={onClose} style={{ border: "none", background: "transparent", cursor: "pointer", fontSize: 18, color: "var(--muted-foreground)", lineHeight: 1 }}>×</button>
        </div>
        <div style={{ flex: 1, overflow: "auto", padding: 18 }}>{children}</div>
        {footer && <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", padding: "12px 18px", borderTop: "1px solid var(--border)" }}>{footer}</div>}
      </div>
    </div>
  )
}

/* ───────── 表单（双皮肤自适应，消除原生 select 丑陋系统箭头与深色反白） ───────── */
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
  height: 34, padding: "0 11px", borderRadius: 8, fontSize: 12.5, outline: "none", width: "100%", boxSizing: "border-box",
  border: `1px solid ${err ? "var(--status-invalid)" : "var(--border-strong)"}`,
  background: "var(--control-bg)", color: "var(--foreground)",
  boxShadow: err ? "0 0 0 2px color-mix(in srgb, var(--status-invalid) 18%, transparent)" : "inset 0 1px 0 var(--inset-hi)",
})
export function TextInput(p: React.InputHTMLAttributes<HTMLInputElement> & { err?: boolean }) {
  const { err, ...rest } = p
  return <input {...rest} style={{ ...inputStyle(err), ...p.style }} />
}
export function TextArea(p: React.TextareaHTMLAttributes<HTMLTextAreaElement> & { err?: boolean }) {
  const { err, ...rest } = p
  return <textarea {...rest} style={{ ...inputStyle(err), height: "auto", minHeight: 64, padding: "8px 11px", resize: "vertical", ...p.style }} />
}
export interface SelectOption {
  value: string
  label: string
  disabled?: boolean
}

export function Select(
  p: Omit<React.SelectHTMLAttributes<HTMLSelectElement>, "onChange"> & {
    err?: boolean
    options?: SelectOption[]
    onChange?: ((v: string) => void) | React.ChangeEventHandler<HTMLSelectElement>
  },
) {
  const { err, style, children, options, onChange, ...rest } = p
  const widthStyle = style?.width ?? "100%"
  return (
    <div style={{ position: "relative", display: "inline-flex", alignItems: "center", width: widthStyle, flex: style?.flex, minWidth: style?.minWidth, flexShrink: style?.flexShrink }}>
      <select
        {...rest}
        onChange={e => {
          if (!onChange) return
          if (options) {
            ;(onChange as (v: string) => void)(e.target.value)
          } else {
            ;(onChange as React.ChangeEventHandler<HTMLSelectElement>)(e)
          }
        }}
        style={{
          ...inputStyle(err),
          ...style,
          width: "100%",
          paddingRight: 28,
          appearance: "none",
          WebkitAppearance: "none",
          MozAppearance: "none",
          cursor: rest.disabled ? "not-allowed" : "pointer",
        }}
      >
        {options
          ? options.map(o => (
              <option key={o.value} value={o.value} disabled={o.disabled}>
                {o.label}
              </option>
            ))
          : children}
      </select>
      <svg
        width="12"
        height="12"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
        style={{ position: "absolute", right: 9, pointerEvents: "none", color: "var(--muted-foreground)", opacity: 0.75 }}
      >
        <path d="M6 9l6 6 6-6" />
      </svg>
    </div>
  )
}
export function SearchBox({ value, onChange, placeholder = "搜索…", style }: {
  value: string; onChange: (v: string) => void; placeholder?: string; style?: React.CSSProperties
}) {
  return (
    <div style={{ position: "relative", display: "inline-flex", alignItems: "center", width: 220, ...style }}>
      <svg
        width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2"
        style={{ position: "absolute", left: 10, pointerEvents: "none", color: "var(--muted-foreground)", opacity: 0.75 }}
      >
        <circle cx="11" cy="11" r="7" />
        <path d="M20 20l-3.5-3.5" />
      </svg>
      <TextInput value={value} onChange={e => onChange(e.target.value)} placeholder={placeholder} style={{ width: "100%", paddingLeft: 30 }} />
    </div>
  )
}

/* ───────── 表格 ───────── */
export function Table({ cols, children, empty }: {
  cols: { k: string; label: string; w?: number | string }[]; children: React.ReactNode; empty?: string
}) {
  const ref = useRef<HTMLTableSectionElement>(null)
  const isEmpty = React.Children.count(children) === 0
  return (
    <div style={{ overflowX: "auto", border: "1px solid var(--border)", borderRadius: 12, background: "var(--card)", boxShadow: "var(--shadow-sm)" }}>
      <table style={{ width: "100%", borderCollapse: "collapse", tableLayout: "fixed", fontSize: 12.5 }}>
        <thead>
          <tr>
            {cols.map(c => (
              <th key={c.k} style={{
                textAlign: "left", padding: "10px 12px", fontSize: 11.5, color: "var(--muted-foreground)",
                fontWeight: 700, borderBottom: "1px solid var(--border)", whiteSpace: "nowrap", width: c.w, background: "var(--card-2)",
              }}>{c.label}</th>
            ))}
          </tr>
        </thead>
        <tbody ref={ref}>{children}</tbody>
      </table>
      {isEmpty && <div style={{ padding: 28, textAlign: "center", color: "var(--muted-foreground)", fontSize: 12.5 }}>{empty ?? "暂无数据"}</div>}
    </div>
  )
}
export function Td({ children, style, onClick, colSpan }: { children?: React.ReactNode; style?: React.CSSProperties; onClick?: React.MouseEventHandler; colSpan?: number }) {
  return (
    <td
      colSpan={colSpan}
      onClick={onClick}
      style={{
        padding: "10px 12px", borderBottom: "1px solid var(--border)", verticalAlign: "middle",
        overflow: "hidden", textOverflow: "ellipsis", ...style,
      }}
    >
      {children}
    </td>
  )
}

/* ───────── 图片缩略图 & 通用安全场景图 ───────── */
export function SceneImg({ src, alt = "", style, onClick, title }: {
  src?: string; alt?: string; style?: React.CSSProperties; onClick?: () => void; title?: string
}) {
  const resolved = src ? assetUrl(src) : FALLBACK_SCENE_SVG
  return (
    <img
      src={resolved}
      alt={alt}
      title={title}
      draggable={false}
      onClick={onClick}
      onError={handleImgError}
      style={{
        objectFit: "cover",
        background: "var(--card-2)",
        display: "block",
        ...style,
      }}
    />
  )
}

export function ImgThumb({ src, w = 64, h = 48, onClick, title }: { src: string; w?: number; h?: number; onClick?: () => void; title?: string }) {
  return (
    <SceneImg
      src={src}
      alt=""
      title={title}
      onClick={onClick}
      style={{
        width: w, height: h, borderRadius: 6, border: "1px solid var(--border)",
        cursor: onClick ? "zoom-in" : "default", flexShrink: 0,
      }}
    />
  )
}
/** 大图预览 */
export function ImgViewer({ src, onClose }: { src: string | null; onClose: () => void }) {
  if (!src) return null
  return (
    <div onClick={onClose} style={{ position: "fixed", inset: 0, zIndex: 999, background: "rgba(8,16,30,0.75)", backdropFilter: "blur(4px)", display: "flex", alignItems: "center", justifyContent: "center", cursor: "zoom-out" }}>
      <SceneImg src={src} alt="" style={{ maxWidth: "86vw", maxHeight: "86vh", borderRadius: 12, boxShadow: "var(--shadow-lg)" }} />
    </div>
  )
}

/* ───────── 页头（模块内页） ───────── */
export function PageHead({ title, right, tabs, tab, onTab }: {
  title: React.ReactNode; right?: React.ReactNode
  tabs?: { k: string; label: string }[]; tab?: string; onTab?: (k: string) => void
}) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10, marginBottom: 8, flexShrink: 0 }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
        <div style={{ fontSize: 17, fontWeight: 800, color: "var(--foreground)", letterSpacing: "0.01em" }}>{title}</div>
        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>{right}</div>
      </div>
      {tabs && (
        <div style={{ display: "flex", gap: 6, borderBottom: "1px solid var(--border)" }}>
          {tabs.map(x => {
            const active = tab === x.k
            return (
              <button
                type="button"
                key={x.k}
                onClick={() => onTab?.(x.k)}
                style={{
                  padding: "8px 14px", fontSize: 13, cursor: "pointer", userSelect: "none",
                  border: "none", borderRadius: "8px 8px 0 0",
                  background: active ? "var(--primary-light)" : "transparent",
                  fontWeight: active ? 700 : 500,
                  color: active ? "var(--primary)" : "var(--muted-foreground)",
                  borderBottom: active ? "2.5px solid var(--primary)" : "2.5px solid transparent",
                  marginBottom: -1,
                }}
              >{x.label}</button>
            )
          })}
        </div>
      )}
    </div>
  )
}

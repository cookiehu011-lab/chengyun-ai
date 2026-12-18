// V1.3 原生叶子组件（自 src/App.tsx 原封提取，V2.0 复用，视觉一像素不降级）
import React, { useState } from "react"
import { assetUrl, FALLBACK_SCENE_SVG, handleImgError } from "./ui"

// 类型层补丁：App.tsx 原生样式使用 WebkitUserDrag（-webkit-user-drag），csstype 未收录，
// 此处做声明合并以通过类型检查；仅类型层，不影响任何运行时行为。
declare module "react" {
  interface CSSProperties {
    WebkitUserDrag?: string
  }
}

// 皮肤令牌：值全部指向 index.css 的语义变量（清爽=:root 默认，科技=html[data-skin="tech"] 覆盖）
export const T = {
  bg: "var(--background)",
  bgSoft: "var(--background-soft)",
  bgPanel: "var(--background-panel)",
  card: "var(--card)",
  cardSolid: "#FFFFFF", // 仅用于主色/渐变底上的文字与图标（双皮肤恒白）
  panelSolid: "var(--panel-solid)", // 实底面板（科技皮肤下转深色）
  card2: "var(--card-2)",
  border: "var(--border)",
  borderStrong: "var(--border-strong)",
  shadow: "var(--shadow)",
  shadowMd: "var(--shadow-md)",
  shadowLg: "var(--shadow-lg)",
  glow: "var(--shadow-glow)",
  glowStrong: "var(--shadow-glow-strong)",
  text: "var(--foreground)",
  textSub: "var(--text-sub)",
  textMuted: "var(--muted-foreground)",
  primary: "var(--primary)",
  accent: "var(--accent)",
  green: "var(--green)",
  red: "var(--red)",
  amber: "var(--amber)",
  purple: "var(--purple)",
  orange: "var(--amber)",
  cyan: "var(--accent)",
  mono: 'var(--font-mono, -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", "Noto Sans SC", Arial, sans-serif)',
  primaryRGB: "50,109,255",
  accentRGB: "18,125,139",
  greenRGB: "22,134,95",
  redRGB: "214,61,74",
  amberRGB: "185,106,22",
  orangeRGB: "185,106,22",
  purpleRGB: "117,104,216",
  textRGB: "31,41,55",
  mutedRGB: "102,117,138",
  sidebarBg: "var(--sidebar-bg)",
  sidebarBg2: "var(--sidebar-bg2)",
  sidebarBorder: "var(--sidebar-border)",
  sidebarText: "var(--sidebar-text)",
  sidebarMuted: "var(--sidebar-muted)",
  sidebarActiveText: "var(--sidebar-active-text)",
  sidebarActiveBg: "var(--sidebar-active-bg)",
  glassBg: "var(--glass-bg)",
  glassBorder: "var(--glass-border)",
  glassShadow: "var(--glass-shadow)",
}

// CSS 变量色值无法直接追加透明度后缀（var(--x)AA 是非法 CSS 会被整条丢弃），
// 统一通过 RGB 三元组生成合法 rgba
export const RGB_OF: Record<string, string> = {
  [T.primary]: T.primaryRGB,
  [T.accent]: T.accentRGB,
  [T.green]: T.greenRGB,
  [T.red]: T.redRGB,
  [T.amber]: T.amberRGB,
  [T.purple]: T.purpleRGB,
  [T.orange]: T.orangeRGB,
  [T.cyan]: T.accentRGB,
  [T.text]: T.textRGB,
  [T.textMuted]: T.mutedRGB,
}
export function withAlpha(color: string, alpha: number): string {
  return `rgba(${RGB_OF[color] ?? T.mutedRGB},${alpha})`
}

export function eventImage(
  type: string,
  state: string = "during",
) {
  const t = type.toLowerCase()
  let prefix = "work"
  if (t.includes("施工") || t.includes("建筑")) prefix = "work"
  else if (t.includes("单车")) prefix = "bike"
  else if (
    t.includes("生活垃圾") ||
    t.includes("暴露垃圾") ||
    t.includes("垃圾") ||
    t.includes("杂物")
  )
    prefix = "trash"
  else if (
    t.includes("弃物") ||
    t.includes("堆物") ||
    t.includes("废弃家具") ||
    t.includes("家具")
  )
    prefix = "furniture"
  else if (
    t.includes("占道经营") ||
    t.includes("游摊") ||
    t.includes("小贩") ||
    t.includes("无照经营") ||
    t.includes("户外广告") ||
    t.includes("店外经营") ||
    t.includes("占道")
  )
    prefix = "stall"
  else if (t.includes("非机动车") || t.includes("机动车")) prefix = "nonmotor"
  return assetUrl(`/event-images/${prefix}-${state}.png`)
}

export function Card({
  children,
  style,
  glass = true,
}: {
  children: React.ReactNode
  style?: React.CSSProperties
  glass?: boolean
}) {
  return (
    <div
      style={{
        backgroundColor: glass ? T.glassBg : T.panelSolid,
        backdropFilter: glass ? "blur(16px)" : undefined,
        WebkitBackdropFilter: glass ? "blur(16px)" : undefined,
        border: `1px solid ${glass ? T.glassBorder : T.border}`,
        borderRadius: 14,
        boxShadow: glass ? T.glassShadow : T.shadow,
        transition: "transform 0.25s ease, box-shadow 0.25s ease",
        ...style,
      }}
    >
      {children}
    </div>
  )
}

export function SectionLabel({
  children,
  style,
}: {
  children: React.ReactNode
  style?: React.CSSProperties
}) {
  return (
    <div
      style={{
        fontSize: 11,
        color: T.textMuted,
        fontWeight: 600,
        letterSpacing: "0.06em",
        marginBottom: 8,
        ...style,
      }}
    >
      {children}
    </div>
  )
}

export function ImageGallery({ urls, compact }: { urls: string[]; compact?: boolean }) {
  const [active, setActive] = useState(0)
  const safeUrls = (urls ?? []).map((u) => (u ? assetUrl(u) : FALLBACK_SCENE_SVG))
  if (safeUrls.length === 0)
    return (
      <div
        style={{
          aspectRatio: "16/9",
          maxWidth: compact ? undefined : 880,
          width: "100%",
          height: compact ? "100%" : undefined,
          backgroundColor: T.card2,
          borderRadius: compact ? 6 : 8,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          color: T.textMuted,
          fontSize: 12,
        }}
      >
        暂无图片
      </div>
    )
  const curIdx = Math.min(active, safeUrls.length - 1)
  return (
    <div style={{ maxWidth: compact ? undefined : 880, width: "100%", height: compact ? "100%" : undefined }}>
      <div
        style={{
          borderRadius: compact ? 6 : 8,
          overflow: "hidden",
          backgroundColor: T.card2,
          border: compact ? undefined : `1px solid ${T.border}`,
          position: "relative",
          width: "100%",
          height: compact ? "100%" : undefined,
        }}
      >
        <img
          src={safeUrls[curIdx]}
          alt=""
          onError={handleImgError}
          style={{
            width: "100%",
            height: compact ? "100%" : undefined,
            aspectRatio: compact ? undefined : "16/9",
            maxHeight: compact ? undefined : 360,
            objectFit: "cover",
            display: "block",
          }}
        />
        {!compact && safeUrls.length > 1 && (
          <>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation()
                setActive((i) => (i - 1 + safeUrls.length) % safeUrls.length)
              }}
              style={{
                position: "absolute",
                left: 8,
                top: "50%",
                transform: "translateY(-50%)",
                width: 28,
                height: 28,
                borderRadius: "50%",
                backgroundColor: "rgba(15,23,42,0.55)",
                border: "none",
                color: T.cardSolid,
                cursor: "pointer",
                fontSize: 14,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              ‹
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation()
                setActive((i) => (i + 1) % safeUrls.length)
              }}
              style={{
                position: "absolute",
                right: 8,
                top: "50%",
                transform: "translateY(-50%)",
                width: 28,
                height: 28,
                borderRadius: "50%",
                backgroundColor: "rgba(15,23,42,0.55)",
                border: "none",
                color: T.cardSolid,
                cursor: "pointer",
                fontSize: 14,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              ›
            </button>
            <div
              style={{
                position: "absolute",
                bottom: 8,
                right: 10,
                fontSize: 10,
                backgroundColor: "rgba(15,23,42,0.6)",
                color: T.cardSolid,
                padding: "2px 7px",
                borderRadius: 10,
              }}
            >
              {curIdx + 1} / {safeUrls.length}
            </div>
          </>
        )}
      </div>
      {!compact && safeUrls.length > 1 && (
        <div style={{ display: "flex", gap: 6, marginTop: 8 }}>
          {safeUrls.map((u, i) => (
            <div
              key={i}
              onClick={() => setActive(i)}
              style={{
                width: 56,
                height: 36,
                borderRadius: 5,
                overflow: "hidden",
                cursor: "pointer",
                border: `2px solid ${i === curIdx ? T.primary : T.border}`,
                backgroundColor: T.card2,
                flexShrink: 0,
              }}
            >
              <img
                src={u}
                alt=""
                onError={handleImgError}
                style={{
                  width: "100%",
                  height: "100%",
                  objectFit: "cover",
                  display: "block",
                }}
              />
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

/** Agent 建议（按事件传入建议与依据；正式决定由人确认） */
export function AgentJudgment({
  title = "Agent 分析 / 建议",
  suggestion,
  basis,
}: {
  title?: string
  /** 按事件给出的一句话建议 */
  suggestion: string
  /** 建议依据，逐条展示；warn 条目用琥珀色提醒 */
  basis: { text: string; warn?: boolean }[]
}) {
  const [exp, setExp] = useState(false)
  return (
    <div
      style={{
        border: `1px solid ${T.border}`,
        borderRadius: 8,
        backgroundColor: T.card2,
        marginBottom: 12,
      }}
    >
      <div
        style={{
          padding: "9px 12px",
          display: "flex",
          alignItems: "center",
          gap: 8,
        }}
      >
        <span
          style={{ fontSize: 12, fontWeight: 600, color: T.text, flex: 1 }}
        >
          {title}
          <span
            style={{
              fontSize: 10,
              fontWeight: 500,
              color: T.textMuted,
              marginLeft: 8,
            }}
          >
            仅供你参考，正式决定由你确认
          </span>
        </span>
        <button
          onClick={() => setExp(!exp)}
          style={{
            fontSize: 10,
            color: T.textMuted,
            border: "none",
            background: "none",
            cursor: "pointer",
          }}
        >
          {exp ? "收起" : "展开"}
        </button>
      </div>
      <div style={{ padding: "0 12px 10px" }}>
        <div style={{ fontSize: 12, fontWeight: 500, color: T.green }}>
          {!exp && suggestion}
        </div>
        {exp && (
          <div style={{ fontSize: 11, color: T.text, lineHeight: 1.7 }}>
            <div style={{ fontWeight: 500, color: T.green, marginBottom: 4 }}>
              {suggestion}
            </div>
            {basis.map((b, i) => (
              <span key={i}>
                {i > 0 && <br />}
                <span style={b.warn ? { color: T.amber } : undefined}>
                  · {b.text}
                </span>
              </span>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}

/** 人员提交（网格员处置提交）——按时间序排列，最后一条为最新；多次提交全部保留、不互相覆盖 */
export type SubmitRec = { by: string; time: string; note: string; imgs: number }
/** 人员提交（督察员外场回传）——现场反馈只是现场说法，不是核查结论 */
export type FieldReturnRec = {
  by: string
  time: string
  feedback: "已恢复" | "未恢复"
  note: string
  imgs: number
}

// ─── 人员提交卡 — 待核查详情与事件档案详情共用同一套卡结构：网格员处置 / 督察员回传分卡列出，禁止互相覆盖或合成一条（12号提示词 §1/§5） ───
export function SubmissionCards({
  gridSubmits,
  fieldReturns,
  onPick,
}: {
  gridSubmits?: SubmitRec[]
  fieldReturns?: FieldReturnRec[]
  /** 点击「材料张数」切证据组（网格员 → 处置；督察员 → 督查）；档案只读时不传 */
  onPick?: (group: "after" | "field") => void
}) {
  const cardWrap: React.CSSProperties = {
    border: `1px solid ${T.border}`,
    borderRadius: 8,
    padding: "10px 12px",
    backgroundColor: T.card2,
    display: "flex",
    flexDirection: "column",
    gap: 6,
  }
  const headStyle: React.CSSProperties = { display: "flex", alignItems: "center", gap: 8 }
  const rowStyle: React.CSSProperties = {
    display: "flex",
    alignItems: "flex-start",
    gap: 8,
    fontSize: 12,
    lineHeight: 1.5,
    color: T.text,
  }
  const labStyle: React.CSSProperties = {
    fontSize: 11,
    color: T.textMuted,
    width: 60,
    flexShrink: 0,
    paddingTop: 1,
  }
  const chipThis = (
    <span
      style={{
        fontSize: 9,
        padding: "1px 6px",
        borderRadius: 3,
        backgroundColor: "rgba(22,125,255,0.1)",
        color: T.primary,
        fontWeight: 700,
        flexShrink: 0,
      }}
    >
      本次
    </span>
  )
  // 材料张数：可点时切到对应角标那一组证据；0 张或档案（只读）为纯文本
  const matBtn = (imgs: number, group: "after" | "field", color: string) =>
    imgs > 0 && onPick ? (
      <span
        role="button"
        tabIndex={0}
        onClick={() => onPick(group)}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault()
            onPick(group)
          }
        }}
        style={{
          color,
          fontWeight: 700,
          cursor: "pointer",
          textDecoration: "underline dotted",
          textUnderlineOffset: 3,
        }}
        title="点击查看这一组证据"
      >
        {imgs} 张
      </span>
    ) : (
      <span style={{ color: imgs > 0 ? T.text : T.textMuted }}>{imgs} 张</span>
    )
  const gs = gridSubmits ?? []
  const fr = fieldReturns ?? []
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10, maxWidth: 790 }}>
      {/* 网格员处置提交：按时间列出，多次提交全部保留，最新一条标「本次」 */}
      {gs.map((g, i) => (
        <div key={`grid-${i}`} style={{ ...cardWrap, borderLeft: `3px solid ${T.green}` }}>
          <div style={headStyle}>
            <span style={{ fontSize: 12, fontWeight: 700, color: T.text }}>网格员处置</span>
            {gs.length > 1 && i === gs.length - 1 && chipThis}
            <span style={{ marginLeft: "auto", fontSize: 10, color: T.textMuted }}>
              第 {i + 1} / {gs.length} 次提交
            </span>
          </div>
          <div style={rowStyle}>
            <span style={labStyle}>提交人</span>
            <span>{g.by}</span>
          </div>
          <div style={rowStyle}>
            <span style={labStyle}>角色</span>
            <span
              style={{
                fontSize: 10,
                padding: "1px 8px",
                borderRadius: 3,
                backgroundColor: "rgba(53,185,133,0.12)",
                color: T.green,
                fontWeight: 700,
              }}
            >
              网格员
            </span>
          </div>
          <div style={rowStyle}>
            <span style={labStyle}>提交时间</span>
            <span>{g.time}</span>
          </div>
          <div style={rowStyle}>
            <span style={labStyle}>处置说明</span>
            <span>{g.note}</span>
          </div>
          <div style={rowStyle}>
            <span style={labStyle}>材料张数</span>
            <span>{matBtn(g.imgs, "after", T.green)}</span>
          </div>
        </div>
      ))}
      {/* 督察员外场回传：只与网格员卡并列展示；现场反馈只是现场说法，不是核查结论 */}
      {fr.length > 0 ? (
        fr.map((f, i) => (
          <div key={`field-${i}`} style={{ ...cardWrap, borderLeft: `3px solid ${T.purple}` }}>
            <div style={headStyle}>
              <span style={{ fontSize: 12, fontWeight: 700, color: T.text }}>督察员回传</span>
              {fr.length > 1 && i === fr.length - 1 && chipThis}
              <span style={{ marginLeft: "auto", fontSize: 10, color: T.textMuted }}>
                第 {i + 1} / {fr.length} 次回传
              </span>
            </div>
            <div style={rowStyle}>
              <span style={labStyle}>提交人</span>
              <span>{f.by}</span>
            </div>
            <div style={rowStyle}>
              <span style={labStyle}>角色</span>
              <span
                style={{
                  fontSize: 10,
                  padding: "1px 8px",
                  borderRadius: 3,
                  backgroundColor: "rgba(163,87,244,0.12)",
                  color: T.purple,
                  fontWeight: 700,
                }}
              >
                督察员
              </span>
            </div>
            <div style={rowStyle}>
              <span style={labStyle}>回传时间</span>
              <span>{f.time}</span>
            </div>
            <div style={rowStyle}>
              <span style={labStyle}>现场反馈</span>
              <span
                style={{
                  display: "inline-flex",
                  alignItems: "flex-start",
                  gap: 6,
                  flexWrap: "wrap",
                }}
              >
                <span
                  style={{
                    fontSize: 10,
                    padding: "1px 8px",
                    borderRadius: 3,
                    fontWeight: 700,
                    flexShrink: 0,
                    backgroundColor:
                      f.feedback === "已恢复" ? "rgba(53,185,133,0.12)" : "rgba(255,122,66,0.12)",
                    color: f.feedback === "已恢复" ? T.green : T.amber,
                  }}
                >
                  {f.feedback}
                </span>
                <span>{f.note}</span>
              </span>
            </div>
            <div style={rowStyle}>
              <span style={labStyle}>材料张数</span>
              <span>{matBtn(f.imgs, "field", T.purple)}</span>
            </div>
            <div
              style={{
                fontSize: 10,
                color: T.textMuted,
                paddingTop: 2,
                borderTop: `1px dashed ${T.border}`,
              }}
            >
              现场反馈，不是核查结论
            </div>
          </div>
        ))
      ) : (
        <div style={{ fontSize: 11, color: T.textMuted, padding: "2px 2px 0" }}>
          尚未派出督查
        </div>
      )}
    </div>
  )
}

/** 证据对照档位：处置后（网格员提交）/ 核查（督察员回传）——两页只这两档，不设相机档 */
export type EvidenceTab = "after" | "field"

/**
 * 证据对照壳（待核查 / 事件档案同一套，12号提示词 §2）：
 * 左列只放发生时刻图；右列一次只显示一档（处置后 / 核查），用胶囊分段开关，
 * 胶片条只含当前档、单行不折行；有回传时默认核查最新一张。
 */
export function EvidenceCompare({
  occurringUrls,
  occurringBadge,
  gridUrls,
  fieldUrls,
  gridBadge,
  fieldBadge,
  tab,
  onTab,
  idx,
  onIdx,
  onOpen,
}: {
  occurringUrls: string[]
  occurringBadge: string
  gridUrls: string[]
  fieldUrls: string[]
  gridBadge: string
  fieldBadge: string
  tab: EvidenceTab
  onTab: (t: EvidenceTab) => void
  idx: number
  onIdx: (i: number) => void
  /** 待核查可点开放大对照；档案只读不传 */
  onOpen?: (mode: "side" | "overlay") => void
}) {
  const [leftIdx, setLeftIdx] = useState(0)
  const groups: { key: EvidenceTab; label: string; urls: string[]; badge: string; empty: string }[] = [
    { key: "after", label: "处置后", urls: gridUrls, badge: gridBadge, empty: "该事件无处置后图" },
    ...(fieldUrls.length
      ? [{ key: "field" as EvidenceTab, label: "核查", urls: fieldUrls, badge: fieldBadge, empty: "暂无核查图" }]
      : []),
  ]
  const g = groups.find((x) => x.key === tab) ?? groups[0]
  const curUrl = g.urls[Math.min(idx, Math.max(0, g.urls.length - 1))]
  const leftUrl = occurringUrls[Math.min(leftIdx, Math.max(0, occurringUrls.length - 1))]
  // 无处置后、无核查时（如无效 / 无需立案）：只显示发生时刻，不预留空的对照主图
  const single = gridUrls.length === 0 && fieldUrls.length === 0
  const badgeStyle: React.CSSProperties = {
    position: "absolute",
    top: 6,
    left: 6,
    fontSize: 9,
    backgroundColor: "rgba(15,23,42,0.65)",
    color: "#fff",
    padding: "2px 7px",
    borderRadius: 3,
    fontWeight: 600,
    backdropFilter: "blur(4px)",
    WebkitBackdropFilter: "blur(4px)",
  }
  const imgBox = (clickable: boolean): React.CSSProperties => ({
    borderRadius: 8,
    overflow: "hidden",
    position: "relative",
    cursor: clickable ? "pointer" : "default",
    transition: "transform 0.18s ease",
  })
  const film = (urls: string[], active: number, onPick: (i: number) => void) => (
    <div
      style={{
        display: "flex",
        gap: 8,
        flexWrap: "nowrap",
        overflowX: "auto",
        paddingBottom: 2,
      }}
    >
      {urls.map((u, i) => (
        <div
          key={i}
          role="button"
          tabIndex={0}
          onClick={() => onPick(i)}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault()
              onPick(i)
            }
          }}
          style={{
            position: "relative",
            width: 72,
            height: 48,
            borderRadius: 6,
            overflow: "hidden",
            cursor: "pointer",
            flexShrink: 0,
            border: `2px solid ${i === active ? T.primary : T.border}`,
            backgroundColor: T.card2,
            transition: "border-color 0.2s ease",
          }}
        >
          <img
            src={assetUrl(u)}
            alt=""
            onError={handleImgError}
            draggable={false}
            style={{
              width: "100%",
              height: "100%",
              objectFit: "cover",
              display: "block",
              WebkitUserDrag: "none",
            }}
          />
        </div>
      ))}
    </div>
  )
  return (
    <div style={{ maxWidth: 790 }}>
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 10,
          marginBottom: 8,
        }}
      >
        <SectionLabel style={{ marginBottom: 0 }}>证据对照</SectionLabel>
        {/* 胶囊分段开关：只有处置后 / 核查两档；无回传时只出现「处置后」，无对照源时整排不出现 */}
        {!single && (
        <div
          role="group"
          aria-label="证据档位"
          style={{
            display: "inline-flex",
            padding: 2,
            borderRadius: 999,
            backgroundColor: T.card2,
            border: `1px solid ${T.border}`,
            gap: 2,
          }}
        >
          {groups.map((x) => {
            const active = x.key === g.key
            return (
              <button
                key={x.key}
                type="button"
                onClick={() => {
                  onTab(x.key)
                  onIdx(x.key === "field" ? Math.max(0, x.urls.length - 1) : 0)
                }}
                style={{
                  border: "none",
                  cursor: "pointer",
                  borderRadius: 999,
                  padding: "3px 12px",
                  fontSize: 11,
                  fontWeight: 700,
                  lineHeight: 1.5,
                  color: active ? "#fff" : T.textSub,
                  backgroundColor: active ? T.primary : "transparent",
                  transition: "background-color 0.18s ease, color 0.18s ease",
                }}
              >
                {x.label}
                {x.urls.length > 0 ? ` ${x.urls.length}` : ""}
              </button>
            )
          })}
        </div>
        )}
      </div>
      <div
        style={{
          display: "grid",
          gridTemplateColumns: single ? "1fr" : "1fr 1fr",
          gap: 10,
          maxWidth: single ? 390 : undefined,
        }}
      >
        {/* 左：只放发生时刻图，点击进同机位叠图 */}
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <div style={{ fontSize: 10, color: T.textMuted, fontWeight: 700, letterSpacing: "0.04em" }}>
            发生时刻
          </div>
          <div
            role={onOpen ? "button" : undefined}
            tabIndex={onOpen ? 0 : undefined}
            onClick={() => onOpen?.("overlay")}
            onKeyDown={(e) => {
              if (!onOpen) return
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault()
                onOpen("overlay")
              }
            }}
            onMouseEnter={(e) => {
              if (onOpen) e.currentTarget.style.transform = "scale(1.03)"
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.transform = "scale(1)"
            }}
            style={imgBox(!!onOpen)}
          >
            {leftUrl ? (
              <img src={assetUrl(leftUrl)} alt="发生时刻" onError={handleImgError} style={{ width: "100%", height: 220, objectFit: "cover", display: "block", backgroundColor: T.card2 }} />
            ) : (
              <div style={{ height: 220, display: "flex", alignItems: "center", justifyContent: "center", backgroundColor: T.card2, color: T.textMuted, fontSize: 11 }}>
                无发生时刻图
              </div>
            )}
            {leftUrl && <div style={badgeStyle}>{occurringBadge}</div>}
          </div>
          {occurringUrls.length > 1 && film(occurringUrls, leftIdx, setLeftIdx)}
        </div>
        {/* 右：一次只显示一档；胶片条只含当前档（无对照源时不渲染） */}
        {!single && (
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <div style={{ fontSize: 10, color: T.textMuted, fontWeight: 700, letterSpacing: "0.04em" }}>
            对照
          </div>
          <div
            role={onOpen ? "button" : undefined}
            tabIndex={onOpen ? 0 : undefined}
            onClick={() => onOpen?.("side")}
            onKeyDown={(e) => {
              if (!onOpen) return
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault()
                onOpen("side")
              }
            }}
            onMouseEnter={(e) => {
              if (onOpen) e.currentTarget.style.transform = "scale(1.03)"
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.transform = "scale(1)"
            }}
            style={imgBox(!!onOpen)}
          >
            {curUrl ? (
              <img src={assetUrl(curUrl)} alt={g.label} onError={handleImgError} style={{ width: "100%", height: 220, objectFit: "cover", display: "block", backgroundColor: T.card2 }} />
            ) : (
              <div style={{ height: 220, display: "flex", alignItems: "center", justifyContent: "center", backgroundColor: T.card2, color: T.textMuted, fontSize: 11 }}>
                {g.empty}
              </div>
            )}
            {curUrl && <div style={badgeStyle}>{g.badge}</div>}
          </div>
          {g.urls.length > 1 && film(g.urls, Math.min(idx, g.urls.length - 1), onIdx)}
        </div>
        )}
      </div>
    </div>
  )
}

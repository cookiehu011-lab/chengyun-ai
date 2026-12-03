// 多租户自适应位置地图组件 + 详情页顶栏队列进度/认领倒计时套件
// - 东城租户（hasGridMap === true）：展示街道与责任网格多边形边界高亮（如「永外-01网格」）
// - 九华山 / 江宁 / 新开租户（hasGridMap === false）：自动兼容通用道路/片区电子点位地图（绝不出现网格字样）
import { useState } from "react"
import type { CaseRec, TenantState } from "../types"
import { T, withAlpha } from "../native"
import { claimRemainingMs, fmtCountdown } from "./shared"

export function DetailQueueStrip({
  t,
  c,
  queueIds,
  onSelectCase,
  onRelease,
}: {
  t: TenantState
  c: CaseRec
  queueIds?: string[]
  onSelectCase?: (id: string) => void
  onRelease?: () => void
}) {
  const idx = queueIds ? queueIds.indexOf(c.id) : -1
  const total = queueIds?.length ?? 0
  const remMs = claimRemainingMs(t, c)

  return (
    <div style={{ display: "inline-flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
      {remMs !== null && (
        <span
          style={{
            display: "inline-flex", alignItems: "center", gap: 6, fontSize: 11, fontWeight: 700,
            padding: "3px 9px", borderRadius: 6,
            color: remMs < 5 * 60_000 ? T.red : T.primary,
            backgroundColor: withAlpha(remMs < 5 * 60_000 ? T.red : T.primary, 0.09),
            border: `1px solid ${withAlpha(remMs < 5 * 60_000 ? T.red : T.primary, 0.28)}`,
            fontFamily: T.mono,
          }}
        >
          ⏱ 认领保护 {fmtCountdown(remMs)}
        </span>
      )}
      {remMs !== null && onRelease && (
        <button
          type="button"
          onClick={onRelease}
          style={{
            fontSize: 11, fontWeight: 600, padding: "3px 9px", borderRadius: 6, cursor: "pointer",
            color: T.textSub, backgroundColor: "transparent", border: `1px solid ${T.border}`,
          }}
        >
          释放回池
        </button>
      )}
      {c.isReflow && (
        <span
          style={{
            fontSize: 10.5, fontWeight: 700, padding: "2px 8px", borderRadius: 6,
            color: T.purple, backgroundColor: withAlpha(T.purple, 0.10), border: `1px solid ${withAlpha(T.purple, 0.28)}`,
          }}
        >
          ↩ {c.reflowLabel || "回流直达"} · 免回收
        </span>
      )}
      {total > 0 && idx >= 0 && (
        <div
          style={{
            display: "inline-flex", alignItems: "center", gap: 4, padding: "2px 6px",
            borderRadius: 7, backgroundColor: T.card2, border: `1px solid ${T.border}`,
          }}
        >
          <button
            type="button"
            disabled={idx <= 0}
            onClick={() => idx > 0 && queueIds && onSelectCase?.(queueIds[idx - 1])}
            style={{
              border: "none", background: "transparent", fontSize: 12, fontWeight: 700,
              color: idx > 0 ? T.primary : T.textMuted, cursor: idx > 0 ? "pointer" : "not-allowed",
              opacity: idx > 0 ? 1 : 0.4, padding: "1px 5px",
            }}
          >‹</button>
          <span style={{ fontSize: 11, fontFamily: T.mono, fontWeight: 700, color: T.textSub }}>
            第 {idx + 1} / {total} 件
          </span>
          <button
            type="button"
            disabled={idx >= total - 1}
            onClick={() => idx < total - 1 && queueIds && onSelectCase?.(queueIds[idx + 1])}
            style={{
              border: "none", background: "transparent", fontSize: 12, fontWeight: 700,
              color: idx < total - 1 ? T.primary : T.textMuted, cursor: idx < total - 1 ? "pointer" : "not-allowed",
              opacity: idx < total - 1 ? 1 : 0.4, padding: "1px 5px",
            }}
          >›</button>
        </div>
      )}
    </div>
  )
}

interface GridCell {
  code: string
  street: string
  d: string
  cx: number
  cy: number
}

const DC_GRIDS: GridCell[] = [
  { code: "永外-01网格", street: "永外街道", d: "M 42 54 L 228 46 L 236 154 L 52 162 Z", cx: 140, cy: 105 },
  { code: "永外-02网格", street: "永外街道", d: "M 228 46 L 418 42 L 424 150 L 236 154 Z", cx: 325, cy: 98 },
  { code: "永外-03网格", street: "永外街道", d: "M 52 162 L 236 154 L 244 256 L 62 260 Z", cx: 148, cy: 208 },
  { code: "东花市-01网格", street: "东花市街道", d: "M 418 42 L 606 48 L 600 152 L 424 150 Z", cx: 512, cy: 97 },
  { code: "东花市-02网格", street: "东花市街道", d: "M 424 150 L 600 152 L 594 256 L 430 254 Z", cx: 512, cy: 202 },
  { code: "永外-04网格", street: "永外街道", d: "M 236 154 L 424 150 L 430 254 L 244 256 Z", cx: 332, cy: 203 },
]

export default function CaseLocationMap({
  tenant,
  c,
  locationText,
  selectedOrgName,
  height = 286,
}: {
  tenant: TenantState
  c: CaseRec
  locationText?: string
  selectedOrgName?: string
  height?: number
}) {
  const hasGrid = !!tenant.meta.hasGridMap
  const loc = locationText || c.locationDesc
  const activeGridCode = hasGrid
    ? (c.gridName || (c.spatialUnit.includes("东花市") ? "东花市-01网格" : "永外-01网格"))
    : ""
  const [hoverGrid, setHoverGrid] = useState<string | null>(null)

  // 根据案件 ID 稳定散列落点偏移，确保不同案件落点有区分
  const seedNum = c.id.split("").reduce((acc, ch) => acc + ch.charCodeAt(0), 0)
  const matchedGrid = DC_GRIDS.find(g => g.code === activeGridCode) ?? DC_GRIDS[0]
  const pinX = hasGrid ? matchedGrid.cx + ((seedNum % 36) - 18) : 310 + ((seedNum % 90) - 45)
  const pinY = hasGrid ? matchedGrid.cy + (((seedNum >> 2) % 28) - 14) : 148 + (((seedNum >> 2) % 50) - 25)

  const isScenic = tenant.meta.template === "scenic"

  return (
    <div
      style={{
        borderRadius: 10, overflow: "hidden", border: `1px solid ${T.border}`,
        backgroundColor: "#EEF3FA", position: "relative", height,
        display: "flex", flexDirection: "column",
      }}
    >
      {/* 地图顶栏信息浮层 */}
      <div
        style={{
          position: "absolute", top: 10, left: 10, right: 10, zIndex: 3,
          display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, flexWrap: "wrap",
          pointerEvents: "none",
        }}
      >
        <div
          style={{
            display: "inline-flex", alignItems: "center", gap: 7, padding: "5px 11px",
            borderRadius: 8, backgroundColor: "rgba(255,255,255,0.92)", backdropFilter: "blur(8px)",
            border: `1px solid ${withAlpha(T.primary, 0.25)}`, boxShadow: "0 4px 12px rgba(15,23,42,0.08)",
          }}
        >
          <span style={{ width: 7, height: 7, borderRadius: "50%", backgroundColor: T.primary }} />
          <span style={{ fontSize: 11.5, fontWeight: 800, color: T.text }}>
            {hasGrid
              ? `责任网格地图 · ${c.spatialUnit} / ${activeGridCode}`
              : `${isScenic ? "景区片区电子地图" : "道路点位电子地图"} · ${c.spatialUnit}`}
          </span>
        </div>
        {selectedOrgName && (
          <div
            style={{
              padding: "4px 10px", borderRadius: 8, backgroundColor: "rgba(255,255,255,0.92)",
              border: `1px solid ${withAlpha(T.green, 0.30)}`, fontSize: 11, fontWeight: 700, color: T.green,
              boxShadow: "0 4px 12px rgba(15,23,42,0.06)",
            }}
          >
            拟派承办：{selectedOrgName}
          </div>
        )}
      </div>

      {/* 矢量地图画布 */}
      <svg
        viewBox="0 0 648 296"
        preserveAspectRatio="xMidYMid slice"
        style={{ width: "100%", height: "100%", display: "block" }}
      >
        <defs>
          <pattern id="mapMinorGrid" width="24" height="24" patternUnits="userSpaceOnUse">
            <path d="M 24 0 L 0 0 0 24" fill="none" stroke="rgba(100,116,139,0.08)" strokeWidth="1" />
          </pattern>
          <radialGradient id="fovGrad" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="rgba(50,109,255,0.34)" />
            <stop offset="100%" stopColor="rgba(50,109,255,0.02)" />
          </radialGradient>
        </defs>

        {/* 底色与经纬细网 */}
        <rect width="648" height="296" fill={isScenic ? "#EAF4EE" : "#EDF2F9"} />
        <rect width="648" height="296" fill="url(#mapMinorGrid)" />

        {/* 水系 / 绿地基底 */}
        {isScenic ? (
          <>
            <path d="M 0 36 Q 180 80 340 48 T 648 76 L 648 0 L 0 0 Z" fill="#D5EBDD" opacity="0.7" />
            <path d="M 80 296 Q 240 210 430 248 T 648 205 L 648 296 Z" fill="#D5EBDD" opacity="0.65" />
            <path d="M 110 0 Q 210 140 165 296" fill="none" stroke="#BAE0F5" strokeWidth="12" strokeLinecap="round" />
          </>
        ) : (
          <>
            <rect x="64" y="64" width="142" height="74" rx="8" fill="#E2ECE7" opacity="0.7" />
            <rect x="442" y="166" width="136" height="72" rx="8" fill="#E2ECE7" opacity="0.65" />
            <path d="M 0 274 Q 240 262 460 276 T 648 268" fill="none" stroke="#BBDDF2" strokeWidth="14" />
          </>
        )}

        {/* 主次干道网络 */}
        <g stroke="#FFFFFF" strokeLinecap="round">
          <path d="M 0 152 L 648 148" strokeWidth="11" />
          <path d="M 234 0 L 246 296" strokeWidth="10" />
          <path d="M 422 0 L 432 296" strokeWidth="9" />
          <path d="M 38 48 L 616 44" strokeWidth="6" opacity="0.85" />
          <path d="M 46 256 L 610 254" strokeWidth="6" opacity="0.85" />
          {isScenic && (
            <path d="M 78 232 Q 210 170 318 148 T 566 84" fill="none" stroke="#FDE68A" strokeWidth="5" strokeDasharray="6 4" />
          )}
        </g>

        {/* 道路名标注 */}
        <g fill="#64748B" fontSize="10" fontWeight="600" style={{ userSelect: "none" }}>
          {hasGrid ? (
            <>
              <text x="115" y="145">沙子口路 / 安乐林路</text>
              <text x="468" y="143">东花市大街</text>
              <text x="250" y="34">永定门外大街</text>
            </>
          ) : isScenic ? (
            <>
              <text x="118" y="142">九华街主游道</text>
              <text x="448" y="142">天台索道连接线</text>
              <text x="252" y="34">化城广场北路</text>
            </>
          ) : (
            <>
              <text x="112" y="143">双龙大道主干道</text>
              <text x="454" y="143">金箔路 / 东山北路</text>
              <text x="252" y="34">天元东路</text>
            </>
          )}
        </g>

        {/* 东城专属：责任网格多边形涂层 vs 非网格租户：通用片区电子围栏 */}
        {hasGrid ? (
          <g>
            {DC_GRIDS.map(g => {
              const isCurrent = g.code === activeGridCode
              const isHov = hoverGrid === g.code
              return (
                <g
                  key={g.code}
                  onMouseEnter={() => setHoverGrid(g.code)}
                  onMouseLeave={() => setHoverGrid(null)}
                  style={{ cursor: "pointer" }}
                >
                  <path
                    d={g.d}
                    fill={
                      isCurrent
                        ? "rgba(50,109,255,0.18)"
                        : isHov
                          ? "rgba(50,109,255,0.08)"
                          : "rgba(50,109,255,0.02)"
                    }
                    stroke={isCurrent ? "#326DFF" : "rgba(50,109,255,0.34)"}
                    strokeWidth={isCurrent ? 2.2 : 1.1}
                    strokeDasharray={isCurrent ? "none" : "5 3"}
                  />
                  <rect
                    x={g.cx - 40}
                    y={g.cy - 26}
                    width="80"
                    height="18"
                    rx="4"
                    fill={isCurrent ? "#326DFF" : "rgba(255,255,255,0.82)"}
                  />
                  <text
                    x={g.cx}
                    y={g.cy - 14}
                    textAnchor="middle"
                    fontSize="9.5"
                    fontWeight="700"
                    fill={isCurrent ? "#FFFFFF" : "#334155"}
                  >
                    {g.code}
                  </text>
                </g>
              )
            })}
          </g>
        ) : (
          /* 通用片区柔和范围圈（不含任何网格概念） */
          <g>
            <ellipse
              cx={pinX}
              cy={pinY}
              rx="105"
              ry="62"
              fill="rgba(50,109,255,0.10)"
              stroke="rgba(50,109,255,0.42)"
              strokeWidth="1.5"
              strokeDasharray="6 4"
            />
          </g>
        )}

        {/* 相机视域扇区（若有绑定相机） */}
        {c.camera && (
          <g>
            <path
              d={`M ${pinX - 38} ${pinY + 26} L ${pinX - 6} ${pinY - 24} L ${pinX + 34} ${pinY + 8} Z`}
              fill="url(#fovGrad)"
              stroke="rgba(50,109,255,0.45)"
              strokeWidth="1"
            />
            <circle cx={pinX - 38} cy={pinY + 26} r="6" fill="#326DFF" stroke="#fff" strokeWidth="1.8" />
          </g>
        )}

        {/* 事件落点脉冲光圈 + 坐标针 */}
        <g>
          <circle cx={pinX} cy={pinY} r="20" fill="rgba(228,94,88,0.18)" />
          <circle cx={pinX} cy={pinY} r="11" fill="rgba(228,94,88,0.32)" />
          <circle cx={pinX} cy={pinY} r="6.5" fill="#E45E58" stroke="#FFFFFF" strokeWidth="2.2" />
        </g>

        {/* 事件位置气泡卡 */}
        <g transform={`translate(${Math.min(Math.max(pinX - 105, 16), 420)}, ${Math.max(pinY + 14, 52)})`}>
          <rect width="212" height="38" rx="7" fill="rgba(15,23,42,0.86)" />
          <text x="10" y="15" fontSize="10.5" fontWeight="700" fill="#FFFFFF">
            📍 {c.type.minor}（{c.level}）
          </text>
          <text x="10" y="29" fontSize="9.5" fill="#CBD5E1">
            {loc.length > 20 ? `${loc.slice(0, 20)}…` : loc}
          </text>
        </g>
      </svg>

      {/* 底部状态说明条 */}
      <div
        style={{
          position: "absolute", bottom: 8, left: 10, right: 10, zIndex: 3,
          display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8,
          padding: "4px 10px", borderRadius: 7, backgroundColor: "rgba(255,255,255,0.90)",
          border: `1px solid ${T.border}`, fontSize: 10.5, color: T.textSub,
        }}
      >
        <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
          详细地址：<b style={{ color: T.text }}>{loc}</b>
          {c.camera ? ` · 抓拍设备：${c.camera}` : ` · 上报源：${c.source}`}
        </span>
        <span style={{ fontFamily: T.mono, color: T.textMuted, flexShrink: 0 }}>
          {hasGrid ? "网格图层已开启" : "标准电子地图模式"}
        </span>
      </div>
    </div>
  )
}

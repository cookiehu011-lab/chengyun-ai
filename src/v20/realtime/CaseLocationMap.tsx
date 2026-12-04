// 多租户自适应位置地图组件 + 详情页顶栏队列进度/认领倒计时套件 + 临期 ≤60s 办理中顺延守护横幅
import { useState } from "react"
import { spatialTierOf, type CaseRec, type TenantState } from "../types"
import { T, withAlpha } from "../native"
import { claimRemainingMs, fmtCountdown } from "./shared"

export function DetailQueueStrip({
  t,
  c,
  queueIds,
  onSelectCase,
  onRelease,
  onSimulateNearExpiry,
}: {
  t: TenantState
  c: CaseRec
  queueIds?: string[]
  onSelectCase?: (id: string) => void
  onRelease?: () => void
  onSimulateNearExpiry?: () => void
}) {
  const idx = queueIds ? queueIds.indexOf(c.id) : -1
  const total = queueIds?.length ?? 0
  const remMs = claimRemainingMs(t, c)
  const isCritical = remMs !== null && remMs <= 60_000
  const isWarn = remMs !== null && remMs <= 5 * 60_000

  return (
    <div style={{ display: "inline-flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
      <style>{`
        @keyframes urgentClaimPulse {
          0%, 100% { box-shadow: 0 0 0 0 rgba(228,94,88,0.45); transform: scale(1); }
          50% { box-shadow: 0 0 0 6px rgba(228,94,88,0.06); transform: scale(1.02); }
        }
      `}</style>
      {remMs !== null && (
        <span
          style={{
            display: "inline-flex", alignItems: "center", gap: 6, fontSize: 11, fontWeight: 800,
            padding: "3px 10px", borderRadius: 6,
            color: isCritical ? "#fff" : isWarn ? T.red : T.primary,
            backgroundColor: isCritical ? T.red : withAlpha(isWarn ? T.red : T.primary, 0.09),
            border: `1px solid ${isCritical ? T.red : withAlpha(isWarn ? T.red : T.primary, 0.28)}`,
            fontFamily: T.mono,
            animation: isCritical ? "urgentClaimPulse 1.15s ease-in-out infinite" : "none",
          }}
        >
          {isCritical ? `⚠️ 即将收回 ${fmtCountdown(remMs)}` : `⏱ 认领保护 ${fmtCountdown(remMs)}`}
        </span>
      )}
      {remMs !== null && remMs > 60_000 && onSimulateNearExpiry && (
        <button
          type="button"
          onClick={onSimulateNearExpiry}
          title="演示辅助：将本案拨至剩余 52 秒，体验临期提醒与顺延守护"
          style={{
            fontSize: 10.5, fontWeight: 700, padding: "3px 8px", borderRadius: 6, cursor: "pointer",
            color: T.amber, backgroundColor: withAlpha(T.amber, 0.08), border: `1px solid ${withAlpha(T.amber, 0.32)}`,
          }}
        >
          模拟剩50s
        </button>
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

/** 详情页办理中临期（≤60秒）防抢夺顺延守护横幅 */
export function NearExpiryGuardianBanner({
  t,
  c,
  onExtend,
  onRelease,
}: {
  t: TenantState
  c: CaseRec
  onExtend: () => void
  onRelease?: () => void
}) {
  const remMs = claimRemainingMs(t, c)
  if (remMs === null || remMs > 60_000) return null
  const secs = Math.max(1, Math.ceil(remMs / 1000))

  return (
    <div
      style={{
        padding: "8px 16px",
        background: `linear-gradient(90deg, ${withAlpha(T.red, 0.14)} 0%, ${withAlpha(T.amber, 0.12)} 100%)`,
        borderBottom: `1px solid ${withAlpha(T.red, 0.35)}`,
        display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexShrink: 0, flexWrap: "wrap",
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12, fontWeight: 700, color: T.red }}>
        <span>⏳</span>
        <span>
          距 Agent 超时自动回收仅剩 <b style={{ fontFamily: T.mono, fontSize: 13 }}>{secs}</b> 秒！检测到您正在详情页办理本案，是否顺延保护时间？
        </span>
      </div>
      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
        <button
          type="button"
          onClick={onExtend}
          style={{
            padding: "5px 14px", borderRadius: 7, border: "none", cursor: "pointer",
            backgroundColor: T.primary, color: "#fff", fontSize: 12, fontWeight: 800,
            boxShadow: `0 3px 10px ${withAlpha(T.primary, 0.30)}`,
          }}
        >
          + 顺延保护时间（+15分钟）
        </button>
        {onRelease && (
          <button
            type="button"
            onClick={onRelease}
            style={{
              padding: "5px 11px", borderRadius: 7, cursor: "pointer",
              border: `1px solid ${withAlpha(T.red, 0.38)}`, backgroundColor: "#fff",
              color: T.red, fontSize: 11.5, fontWeight: 700,
            }}
          >
            暂不处理，释放回池
          </button>
        )}
      </div>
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
  const tier = spatialTierOf(tenant.meta)
  const hasGrid = tier === "grid"
  const hasSubArea = tier !== "flat"
  const unitTerm = tenant.meta.unitTerm ?? (tenant.meta.template === "scenic" ? "片区" : "街道")
  const loc = locationText || c.locationDesc
  const activeGridCode = hasGrid
    ? (c.gridName || (c.spatialUnit.includes("东花市") ? "东花市-01网格" : "永外-01网格"))
    : ""
  const [hoverGrid, setHoverGrid] = useState<string | null>(null)

  if (c.hasCoords === false) {
    return (
      <div
        style={{
          borderRadius: 10, border: `1px dashed ${T.border}`, backgroundColor: T.card2, height,
          display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 8, padding: 20, textAlign: "center",
        }}
      >
        <div style={{ fontSize: 24 }}>📍</div>
        <div style={{ fontSize: 13, fontWeight: 700, color: T.text }}>该上报无经纬度坐标（纯文字地址登记）</div>
        <div style={{ fontSize: 11.5, color: T.textMuted, maxWidth: 420, lineHeight: 1.6 }}>
          当前事件为「{c.source}」，未关联采集相机且未携带 GPS 坐标，不生成虚拟地图落点。请依据文字地址「{loc}」核定派发。
        </div>
      </div>
    )
  }

  const seedNum = c.id.split("").reduce((acc, ch) => acc + ch.charCodeAt(0), 0)
  const matchedGrid = DC_GRIDS.find(g => g.code === activeGridCode) ?? DC_GRIDS[0]
  const pinX = hasGrid ? matchedGrid.cx + ((seedNum % 36) - 18) : 312 + ((seedNum % 96) - 48)
  const pinY = hasGrid ? matchedGrid.cy + (((seedNum >> 2) % 28) - 14) : 148 + (((seedNum >> 2) % 52) - 26)
  const fakeLng = (116.392 + (seedNum % 80) * 0.0004).toFixed(5)
  const fakeLat = (39.872 + ((seedNum >> 2) % 60) * 0.0003).toFixed(5)

  // 提取同租户下其他具备相机坐标的在途案件（仅纯坐标点，无朝向扇形）
  const nearbyCameraCases = tenant.cases
    .filter(x => x.id !== c.id && !x.mergedInto && x.status !== "ENDED" && x.hasCoords !== false && !!x.camera)
    .slice(0, 3)

  const isScenic = tenant.meta.template === "scenic"

  return (
    <div
      style={{
        borderRadius: 10, overflow: "hidden", border: `1px solid ${T.border}`,
        backgroundColor: "#EEF3FA", position: "relative", height,
        display: "flex", flexDirection: "column",
      }}
    >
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
              : hasSubArea
                ? `相机坐标地图 · 绑定${unitTerm}：${c.spatialUnit}`
                : `相机坐标地图 · 全景区直管（无片区/网格划分）`}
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

      <svg
        viewBox="0 0 648 296"
        preserveAspectRatio="xMidYMid slice"
        style={{ width: "100%", height: "100%", display: "block" }}
      >
        <defs>
          <pattern id="mapMinorGrid" width="24" height="24" patternUnits="userSpaceOnUse">
            <path d="M 24 0 L 0 0 0 24" fill="none" stroke="rgba(100,116,139,0.08)" strokeWidth="1" />
          </pattern>
        </defs>

        <rect width="648" height="296" fill={isScenic ? "#EAF4EE" : "#EDF2F9"} />
        <rect width="648" height="296" fill="url(#mapMinorGrid)" />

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

        {hasGrid && (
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
        )}

        {/* 相邻在途相机坐标点（纯经纬度点标记，无视域扇形，辅助判断相邻相机同案） */}
        {!hasGrid && nearbyCameraCases.map((nb, idx) => {
          const nx = Math.min(580, Math.max(68, pinX + (idx === 0 ? -118 : idx === 1 ? 126 : 74)))
          const ny = Math.min(238, Math.max(64, pinY + (idx === 0 ? -44 : idx === 1 ? -32 : 52)))
          return (
            <g key={nb.id}>
              <circle cx={nx} cy={ny} r="6" fill="#326DFF" stroke="#FFFFFF" strokeWidth="2" />
              <rect x={nx - 58} y={ny - 24} width="116" height="16" rx="4" fill="rgba(255,255,255,0.9)" />
              <text x={nx} y={ny - 13} textAnchor="middle" fontSize="8.8" fontWeight="600" fill="#334155">
                📹 {nb.camera?.replace(" 相机", "")}
              </text>
            </g>
          )
        })}

        {/* 当前事件相机/GPS 经纬度落点（纯坐标点，无朝向扇形） */}
        <g>
          <circle cx={pinX} cy={pinY} r="20" fill="rgba(228,94,88,0.18)" />
          <circle cx={pinX} cy={pinY} r="11" fill="rgba(228,94,88,0.32)" />
          <circle cx={pinX} cy={pinY} r="6.5" fill="#E45E58" stroke="#FFFFFF" strokeWidth="2.2" />
        </g>

        <g transform={`translate(${Math.min(Math.max(pinX - 112, 16), 408)}, ${Math.max(pinY + 14, 52)})`}>
          <rect width="224" height="40" rx="7" fill="rgba(15,23,42,0.88)" />
          <text x="10" y="15" fontSize="10.5" fontWeight="700" fill="#FFFFFF">
            📍 {c.camera || `${c.source}坐标点`}
          </text>
          <text x="10" y="29" fontSize="9.2" fill="#CBD5E1">
            {`${fakeLng}, ${fakeLat} · ${loc.length > 13 ? `${loc.slice(0, 13)}…` : loc}`}
          </text>
        </g>
      </svg>

      <div
        style={{
          position: "absolute", bottom: 8, left: 10, right: 10, zIndex: 3,
          display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8,
          padding: "4px 10px", borderRadius: 7, backgroundColor: "rgba(255,255,255,0.90)",
          border: `1px solid ${T.border}`, fontSize: 10.5, color: T.textSub,
        }}
      >
        <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
          位置描述：<b style={{ color: T.text }}>{loc}</b>
          {c.camera ? ` · 采集相机：${c.camera}` : ` · 上报源：${c.source}`}
        </span>
        <span style={{ fontFamily: T.mono, color: T.textMuted, flexShrink: 0 }}>
          {hasGrid ? "责任网格矢量图层" : "纯相机经纬度点模式（无网格图层）"}
        </span>
      </div>
    </div>
  )
}

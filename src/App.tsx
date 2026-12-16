import { useState, useContext, createContext, useEffect, useReducer, useRef, useMemo, type CSSProperties } from "react"
import { assetUrl } from "./assetUrl"
import DongchengHeatmapMap, { MapErrorBoundary } from "./components/DongchengHeatmapMap?v=cr37"
import AIConclusion from "./components/AIConclusion?v=cr8"
import EventCarousel from "./components/EventCarousel?v=cr51"
import AIStatisticsV2 from "./modules/AIStatisticsV2"
import GovernanceConfigNative from "./modules/gc/GovernanceConfigNative"
import { GcProvider, useGc } from "./modules/gc/store"
import { V20Provider, useV20, agentPool, isOrgWide, can as v20Can, caseVisibleTo as v20Visible } from "./v20/store"
import { resolveAccountRole } from "./v20/matching"
import { spatialTierOf } from "./v20/types"
import V20GovernanceApp from "./v20/mobile/GovernanceAppSimulator"
import V20Config from "./v20/config"
import V20Realtime from "./v20/realtime"
import { V20Dashboard, V20Archive, V20Stats, V20Workbench } from "./v20/modules4"
import GlobalAiCopilot from "./v20/GlobalAiCopilot"
import { IdentityPicker } from "./modules/gc/IdentityPicker"
import { loadIdentity, resolveIdentity, saveIdentity, type IdentityState } from "./modules/gc/identity"
import {
  DAYS,
  DAY_HEAT,
  PLAY_DAYS,
  PLAY_HEAT,
  PREDICT_INDEX,
  TOMORROW_LABEL,
  TOP_GRIDS,
  GRIDS,
  gridById,
  streetById,
  streetByName,
  type HeatMetric,
} from "./data/dongchengMapData?v=fc1"
import { RuleChip } from "./data/dashboardRules"
import { RT_RULES } from "./data/realtimeRules"

// ─── shared light-theme tokens (modules only; sidebar uses its own dark vars) ─

// 皮肤令牌：值全部指向 index.css 的语义变量（清爽=:root 默认，科技=html[data-skin="tech"] 覆盖）
const T = {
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
  mono: "JetBrains Mono, monospace",
  primaryRGB: "50,109,255",
  accentRGB: "36,214,210",
  greenRGB: "53,185,133",
  redRGB: "228,94,88",
  amberRGB: "255,122,66",
  orangeRGB: "255,122,66",
  purpleRGB: "117,104,216",
  textRGB: "22,45,77",
  mutedRGB: "110,129,151",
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
const RGB_OF: Record<string, string> = {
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
function withAlpha(color: string, alpha: number): string {
  return `rgba(${RGB_OF[color] ?? T.mutedRGB},${alpha})`
}

function eventImage(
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

export type ModuleId =
  | "dashboard"
  | "realtime"
  | "archive"
  | "statistics"
  | "workbench"
  | "config"
  // 自定义菜单项（菜单管理创建的占位模块）：保留内置 6 项的自动补全，同时放行任意字符串 id
  | (string & {})

// V1.3：AI 统计直接进入四类收敛版，不再保留七类切换与 ?v=2 入口。
// 原型版本标识：随评审版本更新，展示在顶栏右侧（见 TopNav）
const APP_VERSION = "V2.0（兼容架构预览 Demo）"

function Card({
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

function SectionLabel({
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

// ─── GovernanceDashboard ──────────────────────────────────────────────────────

// ─── 核心指标紧凑条（嵌入 AI 态势卡右侧，与结论融合为一行） ────────────────────
// 设计原则：少而硬的 5 个指标 + 语义色 delta + 地图联动下钻；细分隔线分区，不做卡片堆砌
// 口径与生命周期脉冲一致：在办 211（38+94+67+12）+ 今日闭环 71 = 282
const useCountUp = (target: number, decimals = 0, duration = 700) => {
  const [val, setVal] = useState(0)
  useEffect(() => {
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
      setVal(target)
      return
    }
    let raf = 0
    const t0 = performance.now()
    const tick = (t: number) => {
      const p = Math.min(1, (t - t0) / duration)
      setVal(target * (1 - Math.pow(1 - p, 3)))
      if (p < 1) raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [target, duration])
  return val.toFixed(decimals)
}

function HeatSparkline({ data }: { data: number[] }) {
  const w = 56
  const h = 18
  const max = Math.max(...data)
  const step = w / (data.length - 1)
  const pts = data
    .map(
      (v, i) =>
        `${(i * step).toFixed(1)},${(h - 2 - (v / max) * (h - 5)).toFixed(1)}`,
    )
    .join(" ")
  const lx = (data.length - 1) * step
  const ly = h - 2 - (data[data.length - 1] / max) * (h - 5)
  return (
    <svg width={w} height={h} style={{ display: "block", flexShrink: 0 }}>
      <polyline
        points={pts}
        fill="none"
        stroke="var(--primary)"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
        opacity="0.8"
      />
      <circle cx={lx} cy={ly} r="2" fill="var(--primary)" />
    </svg>
  )
}

function KpiCell({
  label,
  value,
  unit,
  delta,
  deltaColor,
  valueColor,
  trailing,
  onClick,
  active,
  title,
  plain,
  ruleId,
}: {
  label: string
  value: string
  unit?: string
  delta?: string
  deltaColor?: string
  valueColor?: string
  trailing?: React.ReactNode
  onClick?: () => void
  active?: boolean
  title?: string
  /** 文本值（中文短语等）：不用等宽大数字样式 */
  plain?: boolean
  /** 注释按钮：悬停展开该指标公式，移开即收起 */
  ruleId?: string
}) {
  const inner = (
    <>
      <div style={{ display: "flex", alignItems: "center", gap: 5 }}>
        <span
          style={{
            fontSize: 10,
            fontWeight: 600,
            color: active ? "var(--ai-deep)" : T.textMuted,
            letterSpacing: "0.04em",
            whiteSpace: "nowrap",
          }}
        >
          {label}
        </span>
        {ruleId && <RuleChip id={ruleId} />}
        {delta && (
          <span
            style={{
              fontSize: 9.5,
              fontWeight: 700,
              color: deltaColor,
              fontFamily: T.mono,
            }}
          >
            {delta}
          </span>
        )}
      </div>
      <div style={{ display: "flex", alignItems: "center", gap: 6, marginTop: 1 }}>
        <div style={{ display: "flex", alignItems: "baseline", gap: 3 }}>
          <span
            style={
              plain
                ? {
                    fontSize: 13,
                    fontWeight: 800,
                    color: valueColor ?? T.text,
                    lineHeight: 1.3,
                    whiteSpace: "nowrap",
                  }
                : {
                    fontSize: 16,
                    fontWeight: 800,
                    fontFamily: T.mono,
                    color: valueColor ?? T.text,
                    lineHeight: 1.25,
                  }
            }
          >
            {value}
          </span>
          {unit && (
            <span style={{ fontSize: 10, color: T.textMuted }}>{unit}</span>
          )}
        </div>
        {trailing}
      </div>
    </>
  )
  const boxStyle: React.CSSProperties = {
    padding: "3px 9px",
    borderRadius: 8,
    textAlign: "left",
    transition: "background-color 0.15s ease",
    background: active ? "var(--row-bg)" : "transparent",
  }
  if (!onClick) {
    return (
      <div style={boxStyle} title={title}>
        {inner}
      </div>
    )
  }
  return (
    <button
      type="button"
      onClick={onClick}
      title={title}
      style={{
        ...boxStyle,
        border: "none",
        cursor: "pointer",
      }}
      onMouseEnter={(e) => {
        if (!active) e.currentTarget.style.background = "var(--row-bg)"
      }}
      onMouseLeave={(e) => {
        if (!active) e.currentTarget.style.background = "transparent"
      }}
    >
      {inner}
    </button>
  )
}

function KpiStrip({
  predict,
  activeDistrict,
}: {
  predict?: boolean
  activeDistrict: string | null
}) {
    const v20Ctx = useV20()
    const tier = spatialTierOf(v20Ctx.t?.meta)
    const unitTerm = v20Ctx.t?.meta.unitTerm ?? "街道"
    const isScenicTpl = v20Ctx.t?.meta.template === "scenic"
    const isScoped = Boolean(activeDistrict)
    const targetTotal = tier === "flat" ? 64 : tier === "subarea" ? (isScoped ? 32 : 138) : (isScoped ? 46 : 282)
    // hooks 一律顶部无条件调用（预测/实况两种渲染分支的 hook 数量必须一致）
    const confidence = useCountUp(isScoped ? 85 : 82)
    const total = useCountUp(targetTotal)
    // ── 预测模式：对齐测试环境 emcc-qa 顶栏三项核心预测指标 ──
    if (predict) {
      const predTotal =
        tier === "flat"
          ? "86"
          : tier === "subarea"
            ? (activeDistrict ? "76" : "216")
            : (activeDistrict ? "63" : "473")
      const scopeText =
        tier === "flat"
          ? "全山核心区 · 24路相机"
          : tier === "subarea"
            ? (activeDistrict ? `${activeDistrict} · 绑定相机` : `3个授权${unitTerm}，3个可预测`)
            : (activeDistrict ? `${activeDistrict} · 全辖区` : `14个授权${unitTerm}，14个可预测`)
      const cells = [
        <KpiCell
          key="pred-day"
          label="预测日"
          value={`${TOMORROW_LABEL} · 明日`}
          plain
          title="明日小时级与全天事件发生预测"
        />,
        <KpiCell
          key="pred-scope"
          label="授权范围"
          value={scopeText}
          plain
          title="当前租户纳入 AI 预测模型的授权范围"
        />,
        <KpiCell
          key="pred-total"
          label="预计新增 · 全部类型"
          value={predTotal}
          unit="件"
          valueColor="#10B981"
          title="模型预测明日 00:00–24:00 全口径新增事件数"
        />,
      ]
      return (
        <div style={{ display: "flex", alignItems: "center" }}>
          {cells.map((c, i) => (
            <div
              key={i}
              style={{
                borderLeft: i === 0 ? "none" : "1px solid var(--row-border)",
                display: "flex",
                alignItems: "center",
              }}
            >
              {c}
            </div>
          ))}
        </div>
      )
    }
  const yesterdayDemo = DAY_HEAT[12] ?? 0
  // 严格按当前租户（东城 / 江宁 / 九华山）及钻取范围联动计算，确保 AI 自主发现 <= 今日接入
  const kpiPreset =
    tier === "flat"
      ? {
          aiCount: 60,
          aiDelta: "▲2.8%",
          inDelta: "▲6%",
          rate: "96.4",
          rateDelta: "▲1.6pt",
          duration: "2.6",
          durDelta: "▼22分",
          timeout: "1",
          timeoutDelta: "持平",
          sparkScale: 0.23,
        }
      : tier === "subarea"
        ? isScoped
          ? {
              aiCount: 29,
              aiDelta: "▲1.8%",
              inDelta: "▲5%",
              rate: "95.2",
              rateDelta: "▲1.4pt",
              duration: "3.4",
              durDelta: "▼15分",
              timeout: "1",
              timeoutDelta: "持平",
              sparkScale: 0.12,
            }
          : {
              aiCount: 127,
              aiDelta: "▲2.4%",
              inDelta: "▲9%",
              rate: "93.5",
              rateDelta: "▲1.3pt",
              duration: "4.1",
              durDelta: "▼16分",
              timeout: "3",
              timeoutDelta: "▲1",
              sparkScale: 0.49,
            }
        : isScoped
          ? {
              aiCount: 42,
              aiDelta: "▲2.1%",
              inDelta: "▲8%",
              rate: "94.1",
              rateDelta: "▲1.2pt",
              duration: "3.8",
              durDelta: "▼18分",
              timeout: "1",
              timeoutDelta: "持平",
              sparkScale: 0.16,
            }
          : {
              aiCount: 261,
              aiDelta: "▲2.1%",
              inDelta: "▲12%",
              rate: "92.3",
              rateDelta: "▲1.2pt",
              duration: "4.6",
              durDelta: "▼18分",
              timeout: "7",
              timeoutDelta: "▲2",
              sparkScale: 1,
            }
  const aiCount = Math.min(kpiPreset.aiCount, targetTotal)
  const aiShare = `${((aiCount / Math.max(1, targetTotal)) * 100).toFixed(1)}%`
  const sparkData =
    kpiPreset.sparkScale === 1
      ? DAY_HEAT
      : DAY_HEAT.map((n) => Math.max(2, Math.round(n * kpiPreset.sparkScale)))
  const cells = [
    <KpiCell
      key="total"
      label="今日接入"
      value={isScoped ? String(targetTotal) : total}
      unit="件"
      delta={yesterdayDemo > 0 ? kpiPreset.inDelta : "—"}
      deltaColor={T.amber}
      title="今天新发现了多少件"
      trailing={<HeatSparkline data={sparkData} />}
      ruleId="kpi_in"
    />,
    <KpiCell
      key="ai"
      label="AI 自主发现"
      value={`${aiCount} 件 · 占 ${aiShare}`}
      plain
      delta={kpiPreset.aiDelta}
      deltaColor={T.green}
      title="相机自己识别出来的件数，不含人工上报"
      ruleId="kpi_ai"
    />,
    <KpiCell
      key="rate"
      label="按期办结率"
      value={kpiPreset.rate}
      unit="%"
      delta={kpiPreset.rateDelta}
      deltaColor={T.green}
      title="按时办完的比例"
      ruleId="kpi_rate"
    />,
    <KpiCell
      key="duration"
      label="平均处置时长"
      value={kpiPreset.duration}
      unit="小时"
      delta={kpiPreset.durDelta}
      deltaColor={T.green}
      title="派发出去到办完，平均用了多久"
      ruleId="kpi_duration"
    />,
    <KpiCell
      key="timeout"
      label="超时预警"
      value={kpiPreset.timeout}
      unit="件"
      valueColor={T.red}
      delta={kpiPreset.timeoutDelta}
      deltaColor={T.amber}
      title="接近或超过时限、还没办完的件数。只提醒，不改状态"
      ruleId="kpi_timeout"
    />,
  ]
  return (
    <div style={{ display: "flex", alignItems: "center" }}>
      {cells.map((c, i) => (
        <div
          key={i}
          style={{
            borderLeft: i === 0 ? "none" : "1px solid var(--row-border)",
            display: "flex",
            alignItems: "center",
          }}
        >
          {c}
        </div>
      ))}
    </div>
  )
}

// 生命周期脉冲五格（口径见 DASH_RULES.pulse）：此刻各状态的识别事件件数。
// 本期没有时限：不标临近超时 / 超时 / 待外场，待核查格只显示该状态件数。
const lifecycleData = [
  { label: "待立案", count: 38, color: T.primary },
  { label: "待处置", count: 94, color: T.amber },
  { label: "待核查", count: 67, color: T.purple },
  { label: "待作废审核", count: 12, color: T.orange },
  { label: "已结案(今)", count: 71, color: T.green },
]

// 按当前租户空间档位与辖区钻取口径生成 5 项脉冲数据，合计严格等于顶部「今日接入」
function buildLifecycleData(tier: "grid" | "subarea" | "flat", isScoped: boolean) {
  const counts =
    tier === "flat"
      ? [8, 21, 14, 2, 19] // 九华山：合计 64
      : tier === "subarea"
        ? isScoped
          ? [4, 11, 7, 1, 9] // 江宁单街道：合计 32
          : [19, 46, 32, 6, 35] // 江宁全区：合计 138
        : isScoped
          ? [6, 15, 11, 2, 12] // 东城单街道：合计 46
          : [38, 94, 67, 12, 71] // 东城全区：合计 282
  return lifecycleData.map((item, idx) => ({
    ...item,
    count: counts[idx],
  }))
}
const aiAttentionEvents = [
  {
    id: "DC-2026-08201",
    type: "违规占道施工",
    level: "严重",
    location: "朝阳门南小街12号东侧",
    street: "朝阳门街道",
    gridId: "C02",
    gridName: "朝阳门南小街网格",
    date: "8/18",
    time: "08:23",
    status: "待核查",
    imgUrl: eventImage("违规占道施工", "during"),
    desc: "施工方封闭整条人行道，致使行人借道机动车道，已持续4小时",
  },
  {
    id: "DC-2026-08185",
    type: "大型垃圾堆积",
    level: "严重",
    location: "东直门内大街69号楼后巷",
    street: "东直门街道",
    gridId: "D01",
    gridName: "东直门内大街网格",
    date: "8/18",
    time: "07:51",
    status: "待处置",
    imgUrl: eventImage("大型垃圾堆积", "during"),
    desc: "装修废料堆满整条小巷，已超时36小时，网格责任人首次处置被退回",
  },
  {
    id: "DC-2026-08162",
    type: "无证户外广告",
    level: "一般",
    location: "建国门内大街22号楼裙房顶部",
    street: "建国门街道",
    gridId: "J01",
    gridName: "建国门内大街网格",
    date: "8/18",
    time: "22:10",
    status: "待立案",
    imgUrl: eventImage("无证户外广告", "during"),
    desc: "AI识别到3块超规格广告牌，夜间灯光对周边居民造成影响",
  },
  {
    id: "DC-2026-08144",
    type: "共享单车违规堆放",
    level: "较重",
    location: "东直门内大街地铁口西侧",
    street: "东直门街道",
    gridId: "D02",
    gridName: "东直门北大街网格",
    date: "8/18",
    time: "06:40",
    status: "待处置",
    imgUrl: eventImage("共享单车违规堆放", "during"),
    desc: "早高峰前地铁站周边共享单车淤积，影响行人通行",
  },
  {
    id: "DC-2026-08130",
    type: "店外经营占道",
    level: "一般",
    location: "北新桥三条21号临街门市",
    street: "北新桥街道",
    gridId: "B01",
    gridName: "北新桥三条网格",
    date: "8/18",
    time: "19:15",
    status: "待立案",
    imgUrl: eventImage("店外经营占道", "during"),
    desc: "商户将桌椅摆至人行道，占用盲道约6米",
  },
  {
    id: "DC-2026-08112",
    type: "违规停放机动车",
    level: "一般",
    location: "朝阳门外大街工体西路路口",
    street: "朝阳门街道",
    gridId: "C03",
    gridName: "朝外大街网格",
    date: "8/17",
    time: "21:05",
    status: "已结案",
    imgUrl: eventImage("违规停放机动车", "during"),
    desc: "多辆机动车占用消防通道停放，已联系车主驶离",
  },
  {
    id: "DC-2026-08098",
    type: "违规施工扬尘",
    level: "严重",
    location: "建国门外大街16号在建项目",
    street: "建国门街道",
    gridId: "J02",
    gridName: "建外大街网格",
    date: "8/16",
    time: "14:30",
    status: "待核查",
    imgUrl: eventImage("违规施工扬尘", "during"),
    desc: "工地未采取降尘措施，周边道路能见度下降",
  },
  {
    id: "DC-2026-08076",
    type: "乱堆杂物（误报）",
    level: "一般",
    location: "北新桥三条胡同深处",
    street: "北新桥街道",
    gridId: "B02",
    gridName: "北新桥五条网格",
    date: "8/15",
    time: "11:20",
    status: "无效",
    imgUrl: eventImage("乱堆杂物（误报）", "during"),
    desc: "AI识别为乱堆杂物，人工复核为居民临时堆放，已劝离",
  },
  {
    id: "DC-2026-08055",
    type: "无证户外广告",
    level: "较重",
    location: "东四南大街158号楼顶",
    street: "东四街道",
    gridId: "S01",
    gridName: "东四南大街网格",
    date: "8/14",
    time: "16:45",
    status: "待立案",
    imgUrl: eventImage("无证户外广告", "during"),
    desc: "楼顶新增大型灯箱广告，超出审批尺寸约30%",
  },
  {
    id: "DC-2026-08034",
    type: "共享单车违规停放",
    level: "一般",
    location: "交道口东大街公交站北侧",
    street: "交道口街道",
    gridId: "K01",
    gridName: "交道口东大街网格",
    date: "8/13",
    time: "08:10",
    status: "已结案",
    imgUrl: eventImage("共享单车违规停放", "during"),
    desc: "公交站周边共享单车停放超出电子围栏，已调度清理",
  },
  {
    id: "DC-2026-08021",
    type: "大型垃圾堆积",
    level: "严重",
    location: "龙潭路12号院门口",
    street: "龙潭街道",
    gridId: "L01",
    gridName: "龙潭路网格",
    date: "8/12",
    time: "09:50",
    status: "待处置",
    imgUrl: eventImage("大型垃圾堆积", "during"),
    desc: "装修垃圾占道堆放超过48小时，多次催办未清理",
  },
  {
    id: "DC-2026-08009",
    type: "店外经营占道",
    level: "较重",
    location: "崇文门外大街西花市口",
    street: "崇文门外街道",
    gridId: "W01",
    gridName: "崇外大街网格",
    date: "8/11",
    time: "18:30",
    status: "待处置",
    imgUrl: eventImage("店外经营占道", "during"),
    desc: "晚市期间多家商户出店经营，人行道通行宽度不足1米",
  },

  // 朝阳门街道（高热街道）补充数据
  {
    id: "DC-2026-08211",
    type: "施工围挡占道",
    level: "严重",
    location: "朝阳门内大街地铁F口",
    street: "朝阳门街道",
    gridId: "C07",
    gridName: "朝阳门内大街网格",
    date: "8/18",
    time: "09:15",
    status: "待核查",
    imgUrl: eventImage("施工围挡占道", "during"),
    desc: "地铁口施工围挡占压人行道约40米，早高峰行人被迫绕行非机动车道",
  },
  {
    id: "DC-2026-08212",
    type: "共享单车淤积",
    level: "较重",
    location: "朝外大街银河SOHO北侧",
    street: "朝阳门街道",
    gridId: "C03",
    gridName: "朝外大街网格",
    date: "8/18",
    time: "08:40",
    status: "待处置",
    imgUrl: eventImage("共享单车淤积", "during"),
    desc: "写字楼集中出入口单车停放超量，堵塞盲道与消防通道",
  },
  {
    id: "DC-2026-08213",
    type: "无证户外广告",
    level: "一般",
    location: "朝阳门南小街18号楼体",
    street: "朝阳门街道",
    gridId: "C02",
    gridName: "朝阳门南小街网格",
    date: "8/18",
    time: "14:20",
    status: "待立案",
    imgUrl: eventImage("无证户外广告", "during"),
    desc: "楼体侧墙新增一块约6㎡广告布，未见审批标识",
  },
  {
    id: "DC-2026-08214",
    type: "店外经营",
    level: "一般",
    location: "朝外大街东大桥路口",
    street: "朝阳门街道",
    gridId: "C03",
    gridName: "朝外大街网格",
    date: "8/18",
    time: "19:00",
    status: "待立案",
    imgUrl: eventImage("店外经营", "during"),
    desc: "夜间餐饮商户桌椅占道，影响行人正常通行",
  },
  {
    id: "DC-2026-08115",
    type: "违规占道施工",
    level: "严重",
    location: "朝阳门南小街20号门前",
    street: "朝阳门街道",
    gridId: "C02",
    gridName: "朝阳门南小街网格",
    date: "8/17",
    time: "10:30",
    status: "已结案",
    imgUrl: eventImage("违规占道施工", "during"),
    desc: "燃气抢修未设明显警示标志，已督促补办手续并恢复路面",
  },
  {
    id: "DC-2026-08116",
    type: "机动车乱停放",
    level: "较重",
    location: "朝阳门内大街81号院门口",
    street: "朝阳门街道",
    gridId: "C07",
    gridName: "朝阳门内大街网格",
    date: "8/17",
    time: "20:15",
    status: "待处置",
    imgUrl: eventImage("机动车乱停放", "during"),
    desc: "院门口消防通道被机动车占用，居民多次反映",
  },

  // 东直门街道（高热街道）补充数据
  {
    id: "DC-2026-08221",
    type: "大型垃圾堆积",
    level: "严重",
    location: "东直门南小街43号旁",
    street: "东直门街道",
    gridId: "D02",
    gridName: "东直门南小街网格",
    date: "8/18",
    time: "06:55",
    status: "待处置",
    imgUrl: eventImage("大型垃圾堆积", "during"),
    desc: "装修垃圾与生活垃圾混堆，散发异味，影响周边居民",
  },
  {
    id: "DC-2026-08222",
    type: "占道经营",
    level: "较重",
    location: "东直门内大街簋街西口",
    street: "东直门街道",
    gridId: "D01",
    gridName: "东直门内大街网格",
    date: "8/18",
    time: "21:40",
    status: "待立案",
    imgUrl: eventImage("占道经营", "during"),
    desc: "夜间餐饮时段商户占用人行道摆桌，行人需绕行机动车道",
  },
  {
    id: "DC-2026-08223",
    type: "共享单车违规停放",
    level: "一般",
    location: "东直门交通枢纽北口",
    street: "东直门街道",
    gridId: "D01",
    gridName: "东直门内大街网格",
    date: "8/18",
    time: "07:30",
    status: "已结案",
    imgUrl: eventImage("共享单车违规停放", "during"),
    desc: "枢纽换乘高峰单车淤积，已调度清运并加固电子围栏",
  },
  {
    id: "DC-2026-08224",
    type: "暴露垃圾",
    level: "一般",
    location: "东直门外大街48号楼下",
    street: "东直门街道",
    gridId: "D01",
    gridName: "东直门内大街网格",
    date: "8/18",
    time: "15:10",
    status: "待处置",
    imgUrl: eventImage("暴露垃圾", "during"),
    desc: "垃圾桶满溢未及时清运，垃圾散落路面",
  },
  {
    id: "DC-2026-08125",
    type: "无证户外广告",
    level: "较重",
    location: "东直门内大街135号楼顶",
    street: "东直门街道",
    gridId: "D01",
    gridName: "东直门内大街网格",
    date: "8/17",
    time: "16:00",
    status: "待立案",
    imgUrl: eventImage("无证户外广告", "during"),
    desc: "楼顶新增LED灯箱，亮度超标且未办理审批",
  },

  // 建国门街道（高热街道）补充数据
  {
    id: "DC-2026-08231",
    type: "违规施工扬尘",
    level: "严重",
    location: "建国门内大街18号在建楼宇",
    street: "建国门街道",
    gridId: "J01",
    gridName: "建国门内大街网格",
    date: "8/18",
    time: "11:00",
    status: "待核查",
    imgUrl: eventImage("违规施工扬尘", "during"),
    desc: "拆迁作业未洒水降尘，周边道路能见度明显下降",
  },
  {
    id: "DC-2026-08232",
    type: "机动车乱停放",
    level: "较重",
    location: "建国门外大街赛特购物中心西侧",
    street: "建国门街道",
    gridId: "J02",
    gridName: "建内大街南网格",
    date: "8/18",
    time: "17:45",
    status: "待处置",
    imgUrl: eventImage("机动车乱停放", "during"),
    desc: "商圈晚高峰非机动车道被机动车占用，长度约80米",
  },
  {
    id: "DC-2026-08233",
    type: "店外经营占道",
    level: "一般",
    location: "建国门内大街金宝街北口",
    street: "建国门街道",
    gridId: "J01",
    gridName: "建国门内大街网格",
    date: "8/18",
    time: "12:30",
    status: "待立案",
    imgUrl: eventImage("店外经营占道", "during"),
    desc: "午餐时段便利店货物堆放在人行道，影响通行",
  },
  {
    id: "DC-2026-08234",
    type: "共享单车淤积",
    level: "一般",
    location: "建国门地铁站A口",
    street: "建国门街道",
    gridId: "J01",
    gridName: "建国门内大街网格",
    date: "8/18",
    time: "08:20",
    status: "已结案",
    imgUrl: eventImage("共享单车淤积", "during"),
    desc: "地铁口早高峰单车停放超量，已调度至周边空闲点位",
  },
  {
    id: "DC-2026-08135",
    type: "无证户外广告",
    level: "较重",
    location: "建国门外大街22号国际饭店裙楼",
    street: "建国门街道",
    gridId: "J02",
    gridName: "建内大街南网格",
    date: "8/17",
    time: "09:50",
    status: "待立案",
    imgUrl: eventImage("无证户外广告", "during"),
    desc: "裙楼顶部新增一块约20㎡广告牌，超出原审批尺寸",
  },

  // 东四街道补充数据
  {
    id: "DC-2026-08241",
    type: "无证户外广告",
    level: "严重",
    location: "东四南大街220号楼顶",
    street: "东四街道",
    gridId: "E01",
    gridName: "东四十条网格",
    date: "8/18",
    time: "13:20",
    status: "待核查",
    imgUrl: eventImage("无证户外广告", "during"),
    desc: "楼顶广告牌钢架锈蚀严重，存在脱落风险",
  },
  {
    id: "DC-2026-08242",
    type: "占道经营",
    level: "较重",
    location: "东四北大街张自忠路口",
    street: "东四街道",
    gridId: "E02",
    gridName: "朝阳门北小街网格",
    date: "8/18",
    time: "18:50",
    status: "待处置",
    imgUrl: eventImage("占道经营", "during"),
    desc: "晚市流动摊贩占用人行道经营，阻碍通行",
  },
  {
    id: "DC-2026-08243",
    type: "共享单车违规停放",
    level: "一般",
    location: "东四地铁站C口",
    street: "东四街道",
    gridId: "E01",
    gridName: "东四十条网格",
    date: "8/18",
    time: "08:00",
    status: "已结案",
    imgUrl: eventImage("共享单车违规停放", "during"),
    desc: "地铁口单车停放超出电子围栏，已联系运维清运",
  },

  // 北新桥街道补充数据
  {
    id: "DC-2026-08251",
    type: "共享单车占道",
    level: "严重",
    location: "北新桥三条胡同口",
    street: "北新桥街道",
    gridId: "B03",
    gridName: "北新桥三条网格",
    date: "8/18",
    time: "07:15",
    status: "待处置",
    imgUrl: eventImage("共享单车占道", "during"),
    desc: "胡同口共享单车大量淤积，影响机动车与行人交汇",
  },
  {
    id: "DC-2026-08252",
    type: "施工占道",
    level: "较重",
    location: "北新桥头条13号门前",
    street: "北新桥街道",
    gridId: "B05",
    gridName: "北新桥头条网格",
    date: "8/18",
    time: "10:00",
    status: "待核查",
    imgUrl: eventImage("施工占道", "during"),
    desc: "电力抢修围挡占压人行道，未设置行人导行标识",
  },
  {
    id: "DC-2026-08253",
    type: "暴露垃圾",
    level: "一般",
    location: "民安街26号院墙外",
    street: "北新桥街道",
    gridId: "B08",
    gridName: "民安街网格",
    date: "8/18",
    time: "14:40",
    status: "待处置",
    imgUrl: eventImage("暴露垃圾", "during"),
    desc: "建筑垃圾临时堆放超过24小时，未覆盖防尘网",
  },

  // 东花市街道补充数据
  {
    id: "DC-2026-08261",
    type: "施工占道",
    level: "较重",
    location: "东花市大街北里西区段",
    street: "东花市街道",
    gridId: "H01",
    gridName: "东花市大街网格",
    date: "8/18",
    time: "09:30",
    status: "待核查",
    imgUrl: eventImage("施工占道", "during"),
    desc: "道路翻新施工围挡未设反光条，夜间存在安全隐患",
  },
  {
    id: "DC-2026-08262",
    type: "店外经营",
    level: "一般",
    location: "东花市南里市场东侧",
    street: "东花市街道",
    gridId: "H01",
    gridName: "东花市大街网格",
    date: "8/18",
    time: "17:20",
    status: "待立案",
    imgUrl: eventImage("店外经营", "during"),
    desc: "市场周边商户将货物摆至人行道，通行宽度不足1.5米",
  },

  // 安定门、崇文门外等补充数据
  {
    id: "DC-2026-08271",
    type: "施工占道",
    level: "较重",
    location: "安定门内大街路口",
    street: "安定门街道",
    gridId: "AD01",
    gridName: "安定门内大街网格",
    date: "8/18",
    time: "11:30",
    status: "待核查",
    imgUrl: eventImage("施工占道", "during"),
    desc: "道路养护作业占用半幅非机动车道，未设明显警示",
  },
  {
    id: "DC-2026-08272",
    type: "暴露垃圾",
    level: "一般",
    location: "崇文门外大街新世界百货南侧",
    street: "崇文门外街道",
    gridId: "CW01",
    gridName: "崇外大街网格",
    date: "8/18",
    time: "16:10",
    status: "待处置",
    imgUrl: eventImage("暴露垃圾", "during"),
    desc: "商圈周边垃圾桶满溢，地面散落餐盒与包装袋",
  },

  // 8/11 历史数据补充（北新桥等高热街道）
  {
    id: "DC-2026-08101",
    type: "共享单车占道",
    level: "严重",
    location: "北新桥三条胡同口",
    street: "北新桥街道",
    gridId: "B03",
    gridName: "北新桥三条网格",
    date: "8/11",
    time: "08:00",
    status: "待处置",
    imgUrl: eventImage("共享单车占道", "during"),
    desc: "早高峰共享单车大量淤积，机动车与行人交汇困难",
  },
  {
    id: "DC-2026-08102",
    type: "施工占道",
    level: "较重",
    location: "北新桥头条7号门前",
    street: "北新桥街道",
    gridId: "B05",
    gridName: "北新桥头条网格",
    date: "8/11",
    time: "10:20",
    status: "待核查",
    imgUrl: eventImage("施工占道", "during"),
    desc: "电力管线抢修围挡占压人行道，未设导行标识",
  },
  {
    id: "DC-2026-08103",
    type: "占道经营",
    level: "较重",
    location: "民安街早市段",
    street: "北新桥街道",
    gridId: "B08",
    gridName: "民安街网格",
    date: "8/11",
    time: "07:30",
    status: "待立案",
    imgUrl: eventImage("占道经营", "during"),
    desc: "早市摊贩占用人行道经营，影响周边居民出行",
  },
  {
    id: "DC-2026-08104",
    type: "暴露垃圾",
    level: "一般",
    location: "北新桥二条26号院外",
    street: "北新桥街道",
    gridId: "B03",
    gridName: "北新桥三条网格",
    date: "8/11",
    time: "14:00",
    status: "待处置",
    imgUrl: eventImage("暴露垃圾", "during"),
    desc: "建筑垃圾临时堆放未覆盖，风大时扬尘明显",
  },
  {
    id: "DC-2026-08105",
    type: "机动车乱停放",
    level: "一般",
    location: "雍和宫大街西侧",
    street: "北新桥街道",
    gridId: "B05",
    gridName: "北新桥头条网格",
    date: "8/11",
    time: "19:40",
    status: "待处置",
    imgUrl: eventImage("机动车乱停放", "during"),
    desc: "晚间旅游车辆占用非机动车道停放，长度约60米",
  },

  // 8/11 其他高热街道历史数据
  {
    id: "DC-2026-08106",
    type: "违规占道施工",
    level: "严重",
    location: "朝阳门南小街31号门前",
    street: "朝阳门街道",
    gridId: "C02",
    gridName: "朝阳门南小街网格",
    date: "8/11",
    time: "09:10",
    status: "待核查",
    imgUrl: eventImage("违规占道施工", "during"),
    desc: "道路翻新施工未办理占道许可，占压半幅人行道",
  },
  {
    id: "DC-2026-08107",
    type: "大型垃圾堆积",
    level: "较重",
    location: "东直门内大街185号楼后",
    street: "东直门街道",
    gridId: "D01",
    gridName: "东直门内大街网格",
    date: "8/11",
    time: "11:00",
    status: "待处置",
    imgUrl: eventImage("大型垃圾堆积", "during"),
    desc: "餐饮商户厨余垃圾与装修废料混堆，散发异味",
  },
  {
    id: "DC-2026-08108",
    type: "无证户外广告",
    level: "较重",
    location: "建国门外大街18号写字楼顶",
    street: "建国门街道",
    gridId: "J02",
    gridName: "建内大街南网格",
    date: "8/11",
    time: "15:30",
    status: "待立案",
    imgUrl: eventImage("无证户外广告", "during"),
    desc: "楼顶新增大型广告牌，超出原审批尺寸约15㎡",
  },
  {
    id: "DC-2026-08109",
    type: "店外经营占道",
    level: "一般",
    location: "东四南大街90号商铺",
    street: "东四街道",
    gridId: "E01",
    gridName: "东四十条网格",
    date: "8/11",
    time: "18:00",
    status: "待立案",
    imgUrl: eventImage("店外经营占道", "during"),
    desc: "晚市时段商户将货架摆至人行道，通行受阻",
  },
  {
    id: "DC-2026-08110",
    type: "施工占道",
    level: "较重",
    location: "东花市大街北里东区段",
    street: "东花市街道",
    gridId: "H01",
    gridName: "东花市大街网格",
    date: "8/11",
    time: "08:45",
    status: "待核查",
    imgUrl: eventImage("施工占道", "during"),
    desc: "供热管网改造围挡占压非机动车道，早高峰通行缓慢",
  },
]

// ─── 历史回放补全 ────────────────────────────────────────────────────────
// 热力回放覆盖 8/05–8/19，但人工整理事件集中在 8/11 之后；
// 8/05–8/10 按确定性规则从基础事件池派生归档事件（已结案/无效），
// 保证回放推进时「AI 实时研判事件」逐日联动、不再出现空档
const REPLAY_BACKFILL_DATES = ["8/05", "8/06", "8/07", "8/08", "8/09", "8/10"]
const REPLAY_BACKFILL_TIMES = ["07:40", "09:20", "14:05", "18:30"]
const historyReplayEvents = REPLAY_BACKFILL_DATES.flatMap((date, di) =>
  Array.from({ length: 4 }, (_, k) => {
    const src =
      aiAttentionEvents[(di * 11 + k * 9 + 3) % aiAttentionEvents.length]
    return {
      ...src,
      id: `DC-2026-H${di}${k}`,
      date,
      time: REPLAY_BACKFILL_TIMES[(di + k) % REPLAY_BACKFILL_TIMES.length],
      status: k % 3 === 1 ? "无效" : "已结案",
    }
  }),
)
const replayableAttentionEvents = [
  ...aiAttentionEvents,
  ...historyReplayEvents,
]
const districtPolygons = [
  {
    name: "和平里街道",
    pts: "48,6 228,6 228,68 48,68",
    cx: 138,
    cy: 37,
    color: T.primary,
    events: 15,
  },
  {
    name: "东直门街道",
    pts: "228,6 274,6 274,150 228,150",
    cx: 251,
    cy: 78,
    color: "#E45E58",
    events: 38,
  },
  {
    name: "安定门街道",
    pts: "48,68 148,68 148,128 48,128",
    cx: 98,
    cy: 98,
    color: "#35B985",
    events: 22,
  },
  {
    name: "北新桥街道",
    pts: "148,68 228,68 228,150 148,150",
    cx: 188,
    cy: 109,
    color: "#FF7A42",
    events: 24,
  },
  {
    name: "交道口街道",
    pts: "48,128 110,128 110,178 48,178",
    cx: 79,
    cy: 153,
    color: "#7568D8",
    events: 18,
  },
  {
    name: "景山街道",
    pts: "18,178 110,178 110,272 18,272",
    cx: 64,
    cy: 225,
    color: "#24D6D2",
    events: 11,
  },
  {
    name: "东四街道",
    pts: "110,128 228,128 228,238 110,238",
    cx: 169,
    cy: 183,
    color: "#326DFF",
    events: 31,
  },
  {
    name: "朝阳门街道",
    pts: "228,150 274,150 274,238 228,238",
    cx: 251,
    cy: 194,
    color: "#E45E58",
    events: 47,
  },
  {
    name: "东华门街道",
    pts: "18,272 122,272 122,335 18,335",
    cx: 70,
    cy: 303,
    color: "#7568D8",
    events: 19,
  },
  {
    name: "建国门街道",
    pts: "122,238 274,238 274,310 122,310",
    cx: 198,
    cy: 274,
    color: "#326DFF",
    events: 29,
  },
  {
    name: "前门街道",
    pts: "18,335 108,335 108,402 18,402",
    cx: 63,
    cy: 368,
    color: "#24D6D2",
    events: 16,
  },
  {
    name: "崇文门外街道",
    pts: "108,310 192,310 192,382 108,382",
    cx: 150,
    cy: 346,
    color: "#FF7A42",
    events: 22,
  },
  {
    name: "东花市街道",
    pts: "192,310 274,310 274,382 192,382",
    cx: 233,
    cy: 346,
    color: "#7568D8",
    events: 25,
  },
  {
    name: "体育馆路街道",
    pts: "70,382 192,382 192,450 70,450",
    cx: 131,
    cy: 416,
    color: "#35B985",
    events: 14,
  },
  {
    name: "龙潭街道",
    pts: "192,382 274,382 274,450 192,450",
    cx: 233,
    cy: 416,
    color: "#FF7A42",
    events: 18,
  },
  {
    name: "天坛街道",
    pts: "18,402 70,402 70,450 18,450",
    cx: 44,
    cy: 426,
    color: "#326DFF",
    events: 12,
  },
  {
    name: "永定门外街道",
    pts: "18,450 274,450 274,490 18,490",
    cx: 146,
    cy: 470,
    color: "#35B985",
    events: 8,
  },
]

const levelOrder: Record<string, number> = { 严重: 3, 较重: 2, 一般: 1 }

// ─── 明日事件预测（AI 走势外推，仅预测视图） ──────────────────────────────
// 配色刻意走青色系 + 虚线描边，与历史/今日实况（蓝/红系、实线、照片卡）明确区分
// 全域五段：预测高发网格 / 类型 / 时段 / 24h 数量趋势 / 预置兵力建议
// 街道四段：该街道预测高发网格 / 类型 / 时段 / 该街道24h趋势（无兵力建议）
const FORECAST_TYPE_NAMES = [
  "占道经营",
  "共享单车乱停",
  "店外经营",
  "无证户外广告",
  "其他类型",
]
const FORECAST_SUGGESTIONS = [
  "早高峰在朝阳门南小街、东直门内大街网格预置巡查力量",
  "共享单车清运前置至 07:30，覆盖三处高发点位",
  "两处施工占道建议提前完成预审与围挡核验",
]
const FORECAST_PEAKS = [
  { label: "早高峰", range: "08:00–10:00" },
  { label: "晚高峰", range: "17:00–19:00" },
]

// 确定性 24 小时预测曲线：早晚双峰 + 午间小峰 + 种子抖动（同一街道每次刷新一致）
const seedHash = (s: string) => {
  let h = 7
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0
  return h
}
const hourlyForecast = (seedKey: string, scale: number) => {
  const seed = seedHash(seedKey)
  return Array.from({ length: 24 }, (_, h) => {
    const morning = Math.exp(-((h - 9) ** 2) / (2 * 1.8 ** 2))
    const evening = Math.exp(-((h - 18) ** 2) / (2 * 2.1 ** 2))
    const noon = 0.35 * Math.exp(-((h - 13) ** 2) / (2 * 1.6 ** 2))
    const jitter = ((seed >>> (h % 11)) % 5) / 10 - 0.2
    return Math.max(
      1,
      Math.round(
        (2 + 16 * morning + 12 * evening + 4.5 * noon) * scale * (1 + jitter),
      ),
    )
  })
}
const isPeakHour = (h: number) => (h >= 8 && h <= 10) || (h >= 17 && h <= 19)

// 预测面板小节：顶部细分隔线 + 编号标题（无框，靠留白分区）
function ForecastSection({
  no,
  title,
  first,
  children,
}: {
  no: string
  title: string
  first?: boolean
  children: React.ReactNode
}) {
  return (
    <div
      style={{
        paddingTop: first ? 0 : 12,
        marginTop: 2,
        borderTop: first ? "none" : "1px solid var(--row-border)",
      }}
    >
      <div style={{ display: "flex", alignItems: "baseline", gap: 7 }}>
        <span
          style={{
            fontSize: 10,
            fontWeight: 800,
            fontFamily: T.mono,
            color: "var(--ai-deep)",
          }}
        >
          {no}
        </span>
        <span
          style={{
            fontSize: 12,
            fontWeight: 700,
            color: T.text,
            letterSpacing: "0.02em",
          }}
        >
          {title}
        </span>
      </div>
      <div style={{ marginTop: 9 }}>{children}</div>
    </div>
  )
}

// 24 小时标准预测小时分布（对齐 emcc-qa：早高峰 07:00-08:00 峰值 44 件，全天合计约 473 件；景区 10:00-11:00 峰值）
const CITY_HOURLY_24 = [
  6, 4, 3, 3, 5, 12, 26, 44, 38, 31, 27, 24,
  21, 19, 22, 25, 29, 35, 32, 24, 19, 14, 9, 5,
]
const SCENIC_HOURLY_24 = [
  1, 1, 0, 0, 1, 2, 4, 6, 9, 12, 14, 11,
  7, 6, 5, 4, 2, 1, 0, 0, 0, 0, 0, 0,
]

function rankBadgeStyle(idx: number): CSSProperties {
  const bg =
    idx === 0
      ? "#EF4444"
      : idx === 1
        ? "#F59E0B"
        : idx === 2
          ? "#3B82F6"
          : "var(--card-2)"
  return {
    width: 17,
    height: 17,
    borderRadius: 4,
    flexShrink: 0,
    backgroundColor: bg,
    color: idx < 3 ? "#FFFFFF" : T.textMuted,
    border: idx >= 3 ? `1px solid ${T.border}` : "none",
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    fontSize: 10,
    fontWeight: 800,
    fontFamily: T.mono,
  }
}

function TomorrowForecast({
  activeDistrict,
  onSelectDistrict,
}: {
  activeDistrict: string | null
  onSelectDistrict?: (d: string | null) => void
}) {
  const v20Ctx = useV20()
  const tier = spatialTierOf(v20Ctx.t?.meta)
  const unitTerm = v20Ctx.t?.meta.unitTerm ?? "街道"
  const [planOpen, setPlanOpen] = useState(false)
  const [adviceDraft, setAdviceDraft] = useState("")
  const [openAppOnSend, setOpenAppOnSend] = useState(true)
  const latestDir = v20Ctx.t?.aiDirectives?.[0]

  const overview =
    tier === "flat"
      ? {
          total: 86,
          deltaText: "较近4周均值 -12件",
          peakRange: "10:00–11:00",
          peakCount: 14,
          topTargetLabel: "首要高发点位",
          topTarget: "祇园寺入口-01",
          topShare: "28%",
        }
      : tier === "subarea"
        ? activeDistrict
          ? {
              total: 76,
              deltaText: "较近4周均值 -11件",
              peakRange: "07:00–08:00",
              peakCount: 12,
              topTargetLabel: "首要高发点位",
              topTarget: "双龙大道-北-08",
              topShare: "36%",
            }
          : {
              total: 216,
              deltaText: "较近4周均值 -38件",
              peakRange: "07:00–08:00",
              peakCount: 24,
              topTargetLabel: `首要高发${unitTerm}`,
              topTarget: "秣陵街道",
              topShare: "44%",
            }
        : activeDistrict
          ? {
              total: 63,
              deltaText: "较近4周均值 -19件",
              peakRange: "07:00–08:00",
              peakCount: 9,
              topTargetLabel: "首要高发网格",
              topTarget: `${activeDistrict.replace("街道", "")}-01网格`,
              topShare: "38%",
            }
          : {
              total: 473,
              deltaText: "较近4周均值 -187件",
              peakRange: "07:00–08:00",
              peakCount: 44,
              topTargetLabel: "首要高发",
              topTarget: "安定门街道",
              topShare: "47%",
            }

  const areaTitle =
    tier === "flat"
      ? "重点相机预测"
      : activeDistrict
        ? tier === "grid"
          ? "重点网格预测"
          : "重点相机预测"
        : `重点${unitTerm}预测`

  const areaRows: Array<{ name: string; count: number; clickable?: boolean }> =
    tier === "flat"
      ? [
          { name: "祇园寺入口-01", count: 24 },
          { name: "化城广场东侧-02", count: 19 },
          { name: "百岁宫索道下站-03", count: 16 },
          { name: "肉身宝殿北石阶-05", count: 14 },
          { name: "天台栈道转折点-04", count: 13 },
        ]
      : tier === "subarea"
        ? activeDistrict
          ? [
              { name: "双龙大道-北-08", count: 27 },
              { name: "胜太路商业街-05", count: 21 },
              { name: "金箔路-南-03", count: 16 },
              { name: "东山北路点位-01", count: 12 },
            ]
          : [
              { name: "秣陵街道", count: 96, clickable: true },
              { name: "东山街道", count: 76, clickable: true },
              { name: "麒麟街道", count: 44, clickable: true },
            ]
        : activeDistrict
          ? [
              { name: `${activeDistrict.replace("街道", "")}-01网格`, count: 24 },
              { name: `${activeDistrict.replace("街道", "")}-02网格`, count: 18 },
              { name: `${activeDistrict.replace("街道", "")}-03网格`, count: 12 },
              { name: `${activeDistrict.replace("街道", "")}-04网格`, count: 9 },
            ]
          : [
              { name: "安定门街道", count: 223, clickable: true },
              { name: "体育馆路街道", count: 63, clickable: true },
              { name: "北新桥街道", count: 38, clickable: true },
              { name: "龙潭街道", count: 33, clickable: true },
              { name: "朝阳门街道", count: 31, clickable: true },
            ]
  const maxArea = Math.max(1, ...areaRows.map((r) => r.count))

  const issueRows =
    tier === "flat"
      ? [
          { name: "垃圾满溢", count: 31 },
          { name: "店外经营", count: 21 },
          { name: "枯枝落叶堆积", count: 15 },
          { name: "栈道护栏破损", count: 11 },
          { name: "违规占道摆摊", count: 8 },
        ]
      : activeDistrict
        ? [
            { name: "生活垃圾", count: Math.round(overview.total * 0.36) },
            { name: "垃圾满溢", count: Math.round(overview.total * 0.16) },
            { name: "沿街晾挂", count: Math.round(overview.total * 0.13) },
            { name: "乱堆物堆料", count: Math.round(overview.total * 0.11) },
            { name: "建筑垃圾", count: Math.round(overview.total * 0.08) },
          ]
        : tier === "subarea"
          ? [
              { name: "生活垃圾", count: 78 },
              { name: "垃圾满溢", count: 39 },
              { name: "店外经营", count: 31 },
              { name: "非机动车乱停", count: 26 },
              { name: "建筑垃圾", count: 16 },
            ]
          : [
              { name: "生活垃圾", count: 171 },
              { name: "垃圾满溢", count: 65 },
              { name: "沿街晾挂", count: 58 },
              { name: "乱堆物堆料", count: 52 },
              { name: "建筑垃圾", count: 28 },
            ]
  const maxIssue = Math.max(1, ...issueRows.map((r) => r.count))
  const restIssueSum = Math.max(0, overview.total - issueRows.reduce((s, x) => s + x.count, 0))

  const targetAreas = areaRows.slice(0, 3).map((r) => r.name)
  const issueSummary = issueRows.slice(0, 3).map((r) => `${r.name}（${r.count}件）`).join("、")
  const scopeLabel = activeDistrict || v20Ctx.t?.meta.rootArea || "全域"
  const directiveTitle = `${scopeLabel} ${TOMORROW_LABEL} 高峰预置巡查行动单`

  const buildDefaultAdvice = () => {
    if (tier === "flat") {
      return `预计明日 ${overview.peakRange} 为游览高峰（预计 ${overview.peakCount} 件，全天 ${overview.total} 件），重点集中在 ${targetAreas.join("、")} 等高频相机点位。建议环卫保洁部与旅游秩序部提前 30 分钟前置驻点巡查，重点防范${issueRows[0]?.name ?? "垃圾满溢"}与${issueRows[1]?.name ?? "店外经营"}，确保景区主游道洁净畅通。`
    }
    if (tier === "subarea") {
      return `预计明日 ${overview.peakRange} 出现早高峰（预计 ${overview.peakCount} 件，全天 ${overview.total} 件），高发集中在 ${targetAreas.join("、")}。建议属地${unitTerm}提前 30 分钟加密前端相机周边清运与市容巡查频次，重点压降${issueRows[0]?.name ?? "生活垃圾"}与${issueRows[1]?.name ?? "垃圾满溢"}，缩短首响处置时长。`
    }
    return `预计明日 ${overview.peakRange} 迎来早高峰（预计 ${overview.peakCount} 件，全天 ${overview.total} 件），热点集中在 ${targetAreas.join("、")}。建议属地提前 30 分钟调度网格巡查与环卫清运专班前置布防，重点压缩${issueRows[0]?.name ?? "生活垃圾"}、${issueRows[1]?.name ?? "垃圾满溢"}及沿街秩序类问题积压。`
  }

  const openPlanModal = () => {
    setAdviceDraft(buildDefaultAdvice())
    setPlanOpen(true)
  }

  const handleDispatchDirective = () => {
    v20Ctx.act.sendAiDirective({
      title: directiveTitle,
      peakRange: overview.peakRange,
      targetAreas,
      issueSummary,
      advice: adviceDraft.trim() || buildDefaultAdvice(),
    })
    setPlanOpen(false)
    if (openAppOnSend) {
      v20Ctx.act.toggleApp(true)
    }
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8, overflowY: "auto", minHeight: 0, paddingRight: 1 }}>
      <Card style={{ padding: "11px 13px", flexShrink: 0 }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 8 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
            <span style={{
              width: 8, height: 8, borderRadius: "50%", backgroundColor: "#10B981",
              boxShadow: "0 0 10px rgba(16,185,129,0.55)",
            }} />
            <span style={{ fontSize: 13, fontWeight: 800, color: T.text }}>明日预测总览</span>
          </div>
          <span style={{ fontSize: 11, color: T.textMuted, fontWeight: 600 }}>{TOMORROW_LABEL}</span>
        </div>

        <div style={{ display: "flex", alignItems: "baseline", gap: 6, flexWrap: "wrap", marginBottom: 10 }}>
          <span style={{ fontSize: 26, fontWeight: 800, fontFamily: T.mono, color: "#10B981", lineHeight: 1 }}>
            {overview.total}
          </span>
          <span style={{ fontSize: 11.5, color: T.textMuted, fontWeight: 600 }}>件</span>
          <span style={{
            fontSize: 10.5, fontWeight: 700, color: T.primary,
            backgroundColor: "rgba(50,109,255,0.10)", borderRadius: 6, padding: "2px 7px",
          }}>
            {overview.deltaText}
          </span>
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
          <div style={{ backgroundColor: "var(--row-bg)", borderRadius: 8, padding: "7px 9px" }}>
            <div style={{ fontSize: 10, color: T.textMuted, fontWeight: 600 }}>峰值时段</div>
            <div style={{ fontSize: 12.5, fontWeight: 800, color: T.text, fontFamily: T.mono, marginTop: 2 }}>
              {overview.peakRange}
            </div>
            <div style={{ fontSize: 10.5, color: T.textMuted, marginTop: 1 }}>{overview.peakCount} 件</div>
          </div>
          <div style={{ backgroundColor: "var(--row-bg)", borderRadius: 8, padding: "7px 9px", minWidth: 0 }}>
            <div style={{ fontSize: 10, color: T.textMuted, fontWeight: 600 }}>{overview.topTargetLabel}</div>
            <div style={{
              fontSize: 12.5, fontWeight: 800, color: T.text, marginTop: 2,
              whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis",
            }}>
              {overview.topTarget}
            </div>
            <div style={{ fontSize: 10.5, color: T.textMuted, marginTop: 1 }}>{overview.topShare}</div>
          </div>
        </div>

        {/* 预测 → 主动行动闭环入口 */}
        <div style={{ marginTop: 10, display: "flex", flexDirection: "column", gap: 6 }}>
          <button
            type="button"
            onClick={openPlanModal}
            style={{
              width: "100%",
              padding: "8px 10px",
              borderRadius: 9,
              border: "1px solid rgba(165,180,252,0.45)",
              background: "linear-gradient(135deg, #326DFF 0%, #6366F1 58%, #7C3AED 100%)",
              color: "#FFFFFF",
              fontSize: 11.5,
              fontWeight: 800,
              cursor: "pointer",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              gap: 5,
              boxShadow: "0 6px 16px rgba(50,109,255,0.28)",
            }}
          >
            <span>✦</span>
            <span>AI 生成明日预置巡查方案</span>
          </button>

          {latestDir && (
            <div
              onClick={() => v20Ctx.act.toggleApp(true)}
              title="点击打开右侧治理 App 查看指令签收状态"
              style={{
                padding: "5px 8px",
                borderRadius: 8,
                cursor: "pointer",
                backgroundColor: latestDir.ackedAt ? "rgba(16,185,129,0.11)" : "rgba(99,102,241,0.10)",
                border: `1px solid ${latestDir.ackedAt ? "rgba(16,185,129,0.34)" : "rgba(99,102,241,0.30)"}`,
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 6,
                fontSize: 10.5,
                fontWeight: 700,
                color: latestDir.ackedAt ? "#059669" : T.primary,
              }}
            >
              <span style={{ whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", minWidth: 0 }}>
                {latestDir.ackedAt
                  ? `✓ 已下发 · ${latestDir.ackedBy}已签收`
                  : "✓ 已下发 · 待签收"}
              </span>
              <span style={{ flexShrink: 0, fontSize: 10, whiteSpace: "nowrap" }}>App ›</span>
            </div>
          )}
        </div>
      </Card>

      <Card style={{ padding: "11px 13px", flexShrink: 0 }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 9 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
            <span style={{
              width: 8, height: 8, borderRadius: "50%", backgroundColor: "#10B981",
              boxShadow: "0 0 10px rgba(16,185,129,0.55)",
            }} />
            <span style={{ fontSize: 13, fontWeight: 800, color: T.text }}>{areaTitle}</span>
          </div>
          {activeDistrict && onSelectDistrict && (
            <button
              type="button"
              onClick={() => onSelectDistrict(null)}
              style={{
                border: "none", background: "transparent", color: T.primary,
                fontSize: 10.5, fontWeight: 700, cursor: "pointer", padding: 0,
              }}
            >
              返回全域
            </button>
          )}
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          {areaRows.map((row, idx) => {
            const pct = Math.max(8, Math.round((row.count / maxArea) * 100))
            return (
              <div
                key={row.name}
                onClick={() => {
                  if (row.clickable && onSelectDistrict) {
                    onSelectDistrict(activeDistrict === row.name ? null : row.name)
                  }
                }}
                style={{ cursor: row.clickable ? "pointer" : "default" }}
              >
                <div style={{ display: "flex", alignItems: "center", gap: 7, marginBottom: 4 }}>
                  <span style={rankBadgeStyle(idx)}>{idx + 1}</span>
                  <span style={{
                    flex: 1, fontSize: 12, fontWeight: 600, color: T.text,
                    whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis",
                  }}>
                    {row.name}
                  </span>
                  <span style={{ fontSize: 12, fontWeight: 800, fontFamily: T.mono, color: T.text }}>
                    {row.count}
                  </span>
                </div>
                <div style={{ height: 4, borderRadius: 3, backgroundColor: "var(--row-bg)", overflow: "hidden", marginLeft: 24 }}>
                  <div style={{
                    width: `${pct}%`, height: "100%", borderRadius: 3,
                    background: "linear-gradient(90deg, #10B981, #34D399)",
                  }} />
                </div>
              </div>
            )
          })}
        </div>
      </Card>

      <Card style={{ padding: "11px 13px", flexShrink: 0 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 9 }}>
          <span style={{
            width: 8, height: 8, borderRadius: "50%", backgroundColor: "#10B981",
            boxShadow: "0 0 10px rgba(16,185,129,0.55)",
          }} />
          <span style={{ fontSize: 13, fontWeight: 800, color: T.text }}>主要问题预测</span>
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          {issueRows.map((row, idx) => {
            const pct = Math.max(8, Math.round((row.count / maxIssue) * 100))
            return (
              <div key={row.name}>
                <div style={{ display: "flex", alignItems: "center", gap: 7, marginBottom: 4 }}>
                  <span style={rankBadgeStyle(idx)}>{idx + 1}</span>
                  <span style={{
                    flex: 1, fontSize: 12, fontWeight: 600, color: T.text,
                    whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis",
                  }}>
                    {row.name}
                  </span>
                  <span style={{ fontSize: 12, fontWeight: 800, fontFamily: T.mono, color: T.text }}>
                    {row.count}
                  </span>
                </div>
                <div style={{ height: 4, borderRadius: 3, backgroundColor: "var(--row-bg)", overflow: "hidden", marginLeft: 24 }}>
                  <div style={{
                    width: `${pct}%`, height: "100%", borderRadius: 3,
                    background: "linear-gradient(90deg, #10B981, #34D399)",
                  }} />
                </div>
              </div>
            )
          })}
        </div>
        {restIssueSum > 0 && (
          <div style={{ fontSize: 10.5, color: T.textMuted, marginTop: 9, fontWeight: 500 }}>
            其余 10 类预计合计 {restIssueSum} 件
          </div>
        )}
      </Card>

      {/* 居中玻璃态弹窗：✦ AI 明日高峰预置巡查行动单 */}
      {planOpen && (
        <div
          onClick={() => setPlanOpen(false)}
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 96,
            backgroundColor: "rgba(10,22,40,0.48)",
            backdropFilter: "blur(5px)",
            WebkitBackdropFilter: "blur(5px)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: 16,
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              width: 520,
              maxWidth: "100%",
              borderRadius: 16,
              background: "var(--glass-bg-strong, var(--panel-solid, #FFFFFF))",
              backdropFilter: "blur(20px)",
              WebkitBackdropFilter: "blur(20px)",
              border: "1px solid rgba(99,102,241,0.34)",
              boxShadow: "0 24px 64px rgba(15,23,42,0.28)",
              overflow: "hidden",
            }}
          >
            <div
              style={{
                padding: "14px 18px 12px",
                background: "linear-gradient(135deg, rgba(50,109,255,0.12) 0%, rgba(124,58,237,0.12) 100%)",
                borderBottom: `1px solid ${T.border}`,
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 10,
              }}
            >
              <div>
                <div style={{ fontSize: 15, fontWeight: 800, color: T.text, display: "flex", alignItems: "center", gap: 6 }}>
                  <span style={{ color: T.primary }}>✦</span>
                  <span>AI 明日高峰预置巡查行动单</span>
                </div>
                <div style={{ fontSize: 11, color: T.textMuted, marginTop: 2 }}>
                  {directiveTitle} · 智能预测驱动前置布防
                </div>
              </div>
              <button
                type="button"
                onClick={() => setPlanOpen(false)}
                style={{
                  border: "none",
                  background: "transparent",
                  color: T.textMuted,
                  fontSize: 18,
                  cursor: "pointer",
                  lineHeight: 1,
                }}
              >
                ×
              </button>
            </div>

            <div style={{ padding: "14px 18px 16px", display: "flex", flexDirection: "column", gap: 12 }}>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                <div style={{ padding: "9px 11px", borderRadius: 10, backgroundColor: "var(--row-bg)", border: `1px solid ${T.border}` }}>
                  <div style={{ fontSize: 10.5, color: T.textMuted, fontWeight: 600 }}>预测峰值时段</div>
                  <div style={{ fontSize: 14, fontWeight: 800, color: T.primary, fontFamily: T.mono, marginTop: 2 }}>
                    {overview.peakRange}
                  </div>
                  <div style={{ fontSize: 10.5, color: T.textMuted, marginTop: 2 }}>
                    峰值预计 {overview.peakCount} 件 · 全天 {overview.total} 件
                  </div>
                </div>
                <div style={{ padding: "9px 11px", borderRadius: 10, backgroundColor: "var(--row-bg)", border: `1px solid ${T.border}` }}>
                  <div style={{ fontSize: 10.5, color: T.textMuted, fontWeight: 600 }}>
                    {tier === "flat" ? "重点布防相机点位" : tier === "subarea" ? `重点布防${unitTerm}/相机` : "重点布防街道/网格"}
                  </div>
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 4, marginTop: 5 }}>
                    {targetAreas.map((a) => (
                      <span
                        key={a}
                        style={{
                          fontSize: 10.5,
                          fontWeight: 700,
                          padding: "2px 7px",
                          borderRadius: 6,
                          backgroundColor: "rgba(50,109,255,0.10)",
                          color: T.primary,
                          border: "1px solid rgba(50,109,255,0.22)",
                        }}
                      >
                        {a}
                      </span>
                    ))}
                  </div>
                </div>
              </div>

              <div style={{ padding: "8px 11px", borderRadius: 10, backgroundColor: "var(--row-bg)", border: `1px solid ${T.border}` }}>
                <div style={{ fontSize: 10.5, color: T.textMuted, fontWeight: 600, marginBottom: 3 }}>主发预测问题</div>
                <div style={{ fontSize: 12, fontWeight: 700, color: T.text }}>{issueSummary}</div>
              </div>

              <div>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 5 }}>
                  <span style={{ fontSize: 11.5, fontWeight: 700, color: T.text }}>AI 预置调度建议（支持编辑微调）</span>
                  <span style={{ fontSize: 10.5, color: T.textMuted }}>下发后负责人 App 首页与预警中心置顶提醒</span>
                </div>
                <textarea
                  value={adviceDraft}
                  onChange={(e) => setAdviceDraft(e.target.value)}
                  rows={4}
                  style={{
                    width: "100%",
                    boxSizing: "border-box",
                    borderRadius: 10,
                    border: `1px solid ${T.borderStrong}`,
                    backgroundColor: "var(--card)",
                    color: T.text,
                    padding: "9px 11px",
                    fontSize: 12,
                    lineHeight: 1.6,
                    resize: "vertical",
                    outline: "none",
                    fontFamily: "inherit",
                  }}
                />
              </div>

              <label
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 7,
                  fontSize: 11.5,
                  color: T.textSub,
                  cursor: "pointer",
                  userSelect: "none",
                }}
              >
                <input
                  type="checkbox"
                  checked={openAppOnSend}
                  onChange={(e) => setOpenAppOnSend(e.target.checked)}
                />
                <span>下发后立即打开右侧「治理 App」演示负责人实时查收与签收</span>
              </label>

              <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 2 }}>
                <button
                  type="button"
                  onClick={() => setPlanOpen(false)}
                  style={{
                    padding: "8px 14px",
                    borderRadius: 9,
                    border: `1px solid ${T.border}`,
                    backgroundColor: "transparent",
                    color: T.textSub,
                    fontSize: 12,
                    fontWeight: 600,
                    cursor: "pointer",
                  }}
                >
                  取消
                </button>
                <button
                  type="button"
                  onClick={handleDispatchDirective}
                  style={{
                    padding: "8px 16px",
                    borderRadius: 9,
                    border: "none",
                    background: "linear-gradient(135deg, #326DFF 0%, #6366F1 58%, #7C3AED 100%)",
                    color: "#FFFFFF",
                    fontSize: 12.5,
                    fontWeight: 800,
                    cursor: "pointer",
                    boxShadow: "0 8px 20px rgba(50,109,255,0.32)",
                  }}
                >
                  ⚡ 一键下发预警指令至负责人 App
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

function AttentionPanel({
  activeDistrict,
  dayIndex,
  metric,
  onSelectEvent,
}: {
  activeDistrict: string | null
  dayIndex: number
  metric: HeatMetric
  onSelectEvent: (street: string, gridId: string) => void
}) {
  const isCurrent = dayIndex === DAYS.length - 1
  const isPredict = dayIndex >= PREDICT_INDEX
  const selectedDate = isPredict ? TOMORROW_LABEL : DAYS[dayIndex]

  // 明日预测视图：发生数量口径下展示 AI 预测面板（区别于历史/今日实况）
  if (metric === "severe" && isPredict) {
    return <TomorrowForecast activeDistrict={activeDistrict} />
  }

  if (metric !== "severe") {
    return (
      <>
        <div style={{ padding: "10px 12px 0" }}>
          <div
            style={{
              border: `1px solid ${T.border}`,
              background: T.panelSolid,
              borderRadius: 10,
              padding: 10,
              borderLeft: `3px solid ${T.accent}`,
            }}
          >
            <div
              style={{
                fontSize: 11,
                fontWeight: 800,
                color: T.accent,
                letterSpacing: "0.06em",
                marginBottom: 4,
              }}
            >
              {isPredict ? "AI 预测研判" : "AI 实时研判"}
            </div>
            <div
              style={{
                fontSize: 13,
                fontWeight: 750,
                color: T.text,
                lineHeight: 1.45,
              }}
            >
              {isPredict
                ? "明日复发热点预计仍在朝阳门南小街与东直门，建议提前布防。"
                : "相机正在扫过东城，高热落在朝阳门、东直门。"}
            </div>
            <div style={{ fontSize: 11, color: T.textMuted, marginTop: 4 }}>
              点街道看网格；点网格看这块地的节律，不是工单列表。
            </div>
          </div>
        </div>
        <div style={{ flex: 1, overflowY: "auto", padding: 10 }}>
          {aiAttentionEvents.slice(0, 6).map((evt) => (
            <EventCard
              key={evt.id}
              evt={evt}
              onClick={() => onSelectEvent(evt.street, evt.gridId)}
            />
          ))}
        </div>
      </>
    )
  }

  let filtered = aiAttentionEvents.filter((e) => e.date === selectedDate)
  if (activeDistrict) {
    filtered = filtered.filter((e) => e.street === activeDistrict)
  }

  // Sort by severity, then by time
  const sorted = filtered
    .sort((a, b) => {
      const levelDiff = (levelOrder[b.level] || 0) - (levelOrder[a.level] || 0)
      if (levelDiff !== 0) return levelDiff
      return a.time.localeCompare(b.time)
    })
    .slice(0, 6)

  // Compute top grids for selected street
  const topGrids = activeDistrict
    ? Object.values(
        filtered.reduce<Record<string, {
          name: string
          count: number
          gridId: string
        }>>((acc, e) => {
          if (!acc[e.gridId])
            acc[e.gridId] = { name: e.gridName, count: 0, gridId: e.gridId }
          acc[e.gridId].count += 1
          return acc
        }, {}),
      )
        .sort((a, b) => b.count - a.count)
        .slice(0, 3)
    : []

  // Compute top streets for district-wide view
  const topStreets = !activeDistrict
    ? Object.values(
        filtered.reduce<Record<string, { name: string count: number }>>(
          (acc, e) => {
            if (!acc[e.street]) acc[e.street] = { name: e.street, count: 0 }
            acc[e.street].count += 1
            return acc
          },
          {},
        ),
      )
        .sort((a, b) => b.count - a.count)
        .slice(0, 5)
    : []

  const titleLine = activeDistrict
    ? `${activeDistrict}${isCurrent ? " · 当前" : ` · ${selectedDate}`}`
    : isCurrent
      ? "东城区 · 当前"
      : `东城区 · ${selectedDate}`

  const subtitleLine = activeDistrict
    ? `中/较重/严重事件，共 ${sorted.length} 条`
    : `高热街道与中/较重/严重事件，共 ${sorted.length} 条`

  const hotTags = activeDistrict ? topGrids : topStreets

  return (
    <>
      <div style={{ padding: "10px 12px 0" }}>
        <div
          style={{
            border: `1px solid ${T.border}`,
            background: T.panelSolid,
            borderRadius: 10,
            padding: 10,
            borderLeft: `3px solid ${T.red}`,
          }}
        >
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: 6,
              marginBottom: 4,
            }}
          >
            <span
              style={{
                width: 6,
                height: 6,
                borderRadius: "50%",
                backgroundColor: T.red,
              }}
            />
            <span
              style={{
                fontSize: 11,
                fontWeight: 800,
                color: T.red,
                letterSpacing: "0.06em",
              }}
            >
              发生数量口径 · AI 实时研判
            </span>
          </div>
          <div
            style={{
              fontSize: 13,
              fontWeight: 750,
              color: T.text,
              lineHeight: 1.45,
            }}
          >
            {titleLine}
          </div>
          {hotTags.length > 0 && (
            <div
              style={{
                display: "flex",
                flexWrap: "wrap",
                gap: 6,
                marginTop: 8,
              }}
            >
              {hotTags.map((tag: any) => (
                <span
                  key={(tag as any).gridId || (tag as any).name}
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 4,
                    padding: "3px 8px",
                    borderRadius: 4,
                    backgroundColor: "rgba(228,94,88,0.08)",
                    border: `1px solid rgba(228,94,88,0.18)`,
                    color: T.text,
                    fontSize: 11,
                  }}
                >
                  <span
                    style={{
                      width: 5,
                      height: 5,
                      borderRadius: "50%",
                      backgroundColor: T.red,
                    }}
                  />
                  {activeDistrict
                    ? (tag as any).name
                    : (tag as any).name.replace("街道", "")}
                </span>
              ))}
            </div>
          )}
          <div style={{ fontSize: 11, color: T.textMuted, marginTop: 6 }}>
            {subtitleLine}
          </div>
        </div>
      </div>
      <div style={{ flex: 1, overflowY: "auto", padding: 10 }}>
        {sorted.length === 0 ? (
          <div
            style={{
              padding: 24,
              textAlign: "center",
              color: T.textMuted,
              fontSize: 12,
              border: `1px dashed ${T.border}`,
              borderRadius: 8,
              backgroundColor: T.panelSolid,
            }}
          >
            该范围/日期下暂无事件
          </div>
        ) : (
          sorted.map((evt) => (
            <EventCard
              key={evt.id}
              evt={evt}
              onClick={() => onSelectEvent(evt.street, evt.gridId)}
            />
          ))
        )}
      </div>
    </>
  )
}

function EventCard({
  evt,
  onClick,
}: {
  evt: typeof aiAttentionEvents[number]
  onClick: () => void
}) {
  return (
    <div
      onClick={onClick}
      style={{
        marginBottom: 10,
        borderRadius: 8,
        border: `1px solid ${T.border}`,
        overflow: "hidden",
        backgroundColor: T.card,
        cursor: "pointer",
        boxShadow: T.shadow,
      }}
    >
      <div style={{ height: 108, position: "relative", overflow: "hidden" }}>
        <img
          src={evt.imgUrl}
          alt={evt.type}
          style={{
            width: "100%",
            height: "100%",
            objectFit: "cover",
            display: "block",
          }}
        />
        <div
          style={{
            position: "absolute",
            inset: 0,
            background:
              "linear-gradient(to top,rgba(0,0,0,0.5) 0%,transparent 50%)",
          }}
        />
        <div
          style={{
            position: "absolute",
            bottom: 8,
            left: 8,
            right: 8,
            display: "flex",
            justifyContent: "space-between",
            alignItems: "flex-end",
          }}
        >
          <span
            style={{
              backgroundColor:
                evt.level === "严重"
                  ? T.red
                  : evt.level === "较重"
                    ? T.amber
                    : T.primary,
              color: T.cardSolid,
              fontSize: 10,
              fontWeight: 600,
              padding: "2px 6px",
              borderRadius: 3,
            }}
          >
            {evt.level}
          </span>
          <span style={{ fontSize: 10, color: "var(--glass-bg-strong)" }}>
            {evt.time}
          </span>
        </div>
      </div>
      <div style={{ padding: "9px 10px 8px" }}>
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            marginBottom: 3,
          }}
        >
          <span style={{ fontSize: 12, fontWeight: 600, color: T.text }}>
            {evt.type}
          </span>
          <span
            style={{
              fontSize: 10,
              color: T.purple,
              backgroundColor: "rgba(117,104,216,0.08)",
              padding: "1px 6px",
              borderRadius: 3,
              border: "1px solid rgba(117,104,216,0.18)",
            }}
          >
            {evt.status}
          </span>
        </div>
        <div style={{ fontSize: 11, color: T.textMuted, marginBottom: 4 }}>
          {evt.location}
        </div>
        <p
          style={{ fontSize: 11, color: T.textSub, lineHeight: 1.5, margin: 0 }}
        >
          {evt.desc}
        </p>
        <div
          style={{
            marginTop: 5,
            fontSize: 10,
            color: T.textMuted,
            fontFamily: T.mono,
          }}
        >
          #{evt.id}
        </div>
      </div>
    </div>
  )
}

function CameraCoordHeatmapCanvas({
  tier,
  isScenic,
  unitTerm,
  subAreas,
  activeDistrict,
  activeCameraId,
  onSelectDistrict,
  onSelectCamera,
}: {
  tier: "subarea" | "flat"
  isScenic: boolean
  unitTerm: string
  subAreas: string[]
  activeDistrict: string | null
  activeCameraId: string | null
  onSelectDistrict: (d: string | null) => void
  onSelectCamera: (id: string | null) => void
}) {
  const cams = isScenic || tier === "flat"
    ? [
        { id: "cam-j1", name: "祇园寺入口-01 相机", sub: "环卫保洁部", loc: "祇园寺山门广场东侧", count: 19, x: 252, y: 158, coord: "117.8042, 30.4815" },
        { id: "cam-j2", name: "化城广场东侧-02 相机", sub: "环卫保洁部", loc: "化城广场观景平台", count: 15, x: 356, y: 124, coord: "117.8086, 30.4839" },
        { id: "cam-j3", name: "百岁宫索道下站-03 相机", sub: "旅游秩序部", loc: "百岁宫索道下站步道口", count: 12, x: 468, y: 176, coord: "117.8131, 30.4792" },
        { id: "cam-j4", name: "天台栈道转折点-04 相机", sub: "工程设施部", loc: "天台栈道观音峰段", count: 9, x: 562, y: 98, coord: "117.8210, 30.4688" },
        { id: "cam-j5", name: "肉身宝殿北石阶-05 相机", sub: "旅游秩序部", loc: "肉身宝殿北侧石阶", count: 7, x: 186, y: 214, coord: "117.8018, 30.4774" },
      ]
    : [
        { id: "cam-n1", name: "双龙大道-北-08 相机", sub: "秣陵街道", loc: "双龙大道 1599 号西门", count: 24, x: 248, y: 188, coord: "118.8214, 31.9326" },
        { id: "cam-n2", name: "金箔路-南-03 相机", sub: "东山街道", loc: "东山街道金箔路 26 号", count: 19, x: 432, y: 122, coord: "118.8435, 31.9531" },
        { id: "cam-n3", name: "胜太路商业街-05 相机", sub: "秣陵街道", loc: "胜太路地铁口南侧", count: 15, x: 298, y: 134, coord: "118.8260, 31.9442" },
        { id: "cam-n4", name: "东山北路点位-01 相机", sub: "东山街道", loc: "东山北路地铁口通道", count: 12, x: 478, y: 168, coord: "118.8488, 31.9480" },
        { id: "cam-n5", name: "麒麟科创园口-06 相机", sub: "麒麟街道", loc: "麒麟街道智汇路北口", count: 9, x: 566, y: 92, coord: "118.9022, 32.0114" },
      ]

  const visibleCams = tier === "subarea" && activeDistrict
    ? cams.filter(c => c.sub === activeDistrict)
    : cams
  const selectedCam = cams.find(c => c.id === activeCameraId) ?? null

  return (
    <div style={{ position: "relative", width: "100%", height: "100%", overflow: "hidden", backgroundColor: isScenic ? "#E8F2EC" : "#EBF1F8" }}>
      {/* 若启用一级行政街道（档位2），右上角提供轻量街道筛选胶囊；无片区景区（档位3）彻底隐藏地理分区胶囊 */}
      {tier === "subarea" && subAreas.length > 0 && (
        <div
          style={{
            position: "absolute", top: 14, right: 56, zIndex: 15,
            display: "inline-flex", alignItems: "center", gap: 5, padding: "4px 8px", borderRadius: 999,
            backgroundColor: "var(--glass-bg-strong)", border: "1px solid var(--glass-border)", backdropFilter: "blur(10px)",
          }}
        >
          <span style={{ fontSize: 10.5, color: T.textMuted, fontWeight: 600 }}>绑定{unitTerm}：</span>
          <button
            type="button"
            onClick={() => onSelectDistrict(null)}
            style={{
              padding: "2px 8px", borderRadius: 999, border: "none", fontSize: 11, fontWeight: 700, cursor: "pointer",
              backgroundColor: !activeDistrict ? T.primary : "transparent",
              color: !activeDistrict ? "#fff" : T.textSub,
            }}
          >
            全部
          </button>
          {subAreas.map(sa => (
            <button
              key={sa}
              type="button"
              onClick={() => onSelectDistrict(activeDistrict === sa ? null : sa)}
              style={{
                padding: "2px 8px", borderRadius: 999, border: "none", fontSize: 11, fontWeight: 700, cursor: "pointer",
                backgroundColor: activeDistrict === sa ? T.primary : "transparent",
                color: activeDistrict === sa ? "#fff" : T.textSub,
              }}
            >
              {sa}
            </button>
          ))}
        </div>
      )}

      <svg viewBox="0 0 800 500" preserveAspectRatio="xMidYMid slice" style={{ width: "100%", height: "100%", display: "block" }}>
        <defs>
          <pattern id="stdTileGrid" width="36" height="36" patternUnits="userSpaceOnUse">
            <path d="M 36 0 L 0 0 0 36" fill="none" stroke="rgba(100,116,139,0.09)" strokeWidth="1" />
          </pattern>
          <radialGradient id="kdeHotRed" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="rgba(239,68,68,0.52)" />
            <stop offset="45%" stopColor="rgba(245,158,11,0.28)" />
            <stop offset="100%" stopColor="rgba(59,130,246,0)" />
          </radialGradient>
          <radialGradient id="kdeHotAmber" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="rgba(245,158,11,0.44)" />
            <stop offset="55%" stopColor="rgba(50,109,255,0.18)" />
            <stop offset="100%" stopColor="rgba(50,109,255,0)" />
          </radialGradient>
        </defs>

        <rect width="800" height="500" fill={isScenic ? "#E5F0EA" : "#EBF1F8"} />
        <rect width="800" height="500" fill="url(#stdTileGrid)" />

        {/* 标准电子地图地形水系与路网瓦片示意（无任何网格多边形、无相机朝向扇形） */}
        {isScenic ? (
          <>
            <path d="M 0 90 Q 220 150 440 86 T 800 130 L 800 0 L 0 0 Z" fill="#CFE6D8" opacity="0.72" />
            <path d="M 60 500 Q 300 350 540 410 T 800 340 L 800 500 Z" fill="#CFE6D8" opacity="0.68" />
            <path d="M 140 0 Q 250 230 190 500" fill="none" stroke="#B7DFF5" strokeWidth="16" />
            <path d="M 90 360 Q 260 220 420 150 T 680 96" fill="none" stroke="#FFFFFF" strokeWidth="9" strokeLinecap="round" />
            <path d="M 180 120 Q 350 165 530 220 T 730 290" fill="none" stroke="#FFFFFF" strokeWidth="7" strokeLinecap="round" opacity="0.85" />
          </>
        ) : (
          <>
            <path d="M 0 410 Q 300 385 560 415 T 800 395" fill="none" stroke="#B8DCF2" strokeWidth="18" />
            <g stroke="#FFFFFF" strokeLinecap="round">
              <path d="M 0 215 L 800 205" strokeWidth="13" />
              <path d="M 275 0 L 292 500" strokeWidth="12" />
              <path d="M 510 0 L 525 500" strokeWidth="11" />
              <path d="M 40 105 L 760 95" strokeWidth="7" opacity="0.85" />
              <path d="M 50 325 L 750 320" strokeWidth="7" opacity="0.85" />
            </g>
          </>
        )}

        {/* 纯相机经纬度核密度热力云（由相机坐标与告警频次直接生成，不依赖网格边界） */}
        {visibleCams.map((cm, idx) => {
          const r = 56 + cm.count * 2.8
          return (
            <circle
              key={`heat-${cm.id}`}
              cx={cm.x}
              cy={cm.y}
              r={r}
              fill={idx < 2 ? "url(#kdeHotRed)" : "url(#kdeHotAmber)"}
            />
          )
        })}

        {/* 采集相机真实坐标点 Pin 针 */}
        {visibleCams.map((cm, idx) => {
          const isSel = activeCameraId === cm.id
          return (
            <g
              key={cm.id}
              onClick={() => onSelectCamera(isSel ? null : cm.id)}
              style={{ cursor: "pointer" }}
            >
              {isSel && <circle cx={cm.x} cy={cm.y} r="24" fill="rgba(50,109,255,0.22)" stroke="#326DFF" strokeWidth="1.8" />}
              <circle
                cx={cm.x}
                cy={cm.y}
                r={isSel ? 11 : 8.5}
                fill={idx === 0 ? "#EF4444" : idx === 1 ? "#F59E0B" : "#326DFF"}
                stroke="#FFFFFF"
                strokeWidth="2.4"
              />
              <rect
                x={cm.x - 68}
                y={cm.y - 31}
                width="136"
                height="19"
                rx="5"
                fill={isSel ? "#1E293B" : "rgba(255,255,255,0.92)"}
                stroke={isSel ? "#326DFF" : "rgba(148,163,184,0.45)"}
              />
              <text
                x={cm.x}
                y={cm.y - 18}
                textAnchor="middle"
                fontSize="10"
                fontWeight="700"
                fill={isSel ? "#FFFFFF" : "#1E293B"}
              >
                📹 {cm.name.replace(" 相机", "")} ({cm.count})
              </text>
            </g>
          )
        })}
      </svg>

      {selectedCam && (
        <div
          style={{
            position: "absolute", right: 16, bottom: 72, zIndex: 18, width: 268,
            padding: "10px 12px", borderRadius: 10, backgroundColor: "var(--glass-bg-strong)",
            border: `1px solid ${T.primary}`, boxShadow: "0 8px 24px rgba(15,23,42,0.14)",
            backdropFilter: "blur(12px)",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 4 }}>
            <span style={{ fontSize: 12, fontWeight: 800, color: T.primary }}>📹 {selectedCam.name}</span>
            <button type="button" onClick={() => onSelectCamera(null)} style={{ border: "none", background: "transparent", cursor: "pointer", color: T.textMuted, fontSize: 12 }}>✕</button>
          </div>
          <div style={{ fontSize: 11, color: T.text, lineHeight: 1.6 }}>
            <div>安装位置：{selectedCam.loc}</div>
            <div>经纬度点：<span style={{ fontFamily: T.mono }}>{selectedCam.coord}</span></div>
            <div>{tier === "flat" ? `归属承接：${selectedCam.sub}` : `绑定${unitTerm}：${selectedCam.sub}`} · 累计告警 <b>{selectedCam.count}</b> 起</div>
          </div>
        </div>
      )}
    </div>
  )
}

function GovernanceDashboard({
  presentationMode,
  setPresentationMode,
  lockedDistrict,
}: {
  presentationMode: boolean
  setPresentationMode: (v: boolean) => void
  lockedDistrict?: string | null
}) {
  const v20Ctx = useV20()
  const curTenant = v20Ctx.t
  const tier = spatialTierOf(curTenant?.meta)
  const unitTerm = curTenant?.meta.unitTerm ?? "街道"
  const isScenicTenant = curTenant?.meta.template === "scenic"
  const tenantSubAreas = useMemo(
    () => (curTenant ? curTenant.orgs.filter(o => o.type === "街道" || o.type === "游览片区").map(o => o.name) : []),
    [curTenant],
  )
  const [activeLifecycle, setActiveLifecycle] = useState<string | null>(null)
  const [activeDistrict, setActiveDistrict] = useState<string | null>(tier === "flat" ? null : (lockedDistrict ?? null))
  const [hoveredDistrict, setHoveredDistrict] = useState<string | null>(null)
  const [activeGridId, setActiveGridId] = useState<string | null>(null)
  useEffect(() => {
    setActiveDistrict(tier === "flat" ? null : (lockedDistrict ?? null))
    setActiveGridId(null)
  }, [lockedDistrict, tier, curTenant?.meta.id])
  const [dayIndex, setDayIndex] = useState(13)
  const [playing, setPlaying] = useState(false)
  const [forecastHour, setForecastHour] = useState<number>(tier === "flat" ? 10 : 7)
  const [forecastPlaying, setForecastPlaying] = useState(false)
  const [mapFullscreen, setMapFullscreen] = useState(false)
  // 本期只有「发生数量」一个口径（复发入口按规则移除，见 DASH_RULES.heat）
  const metric: HeatMetric = "severe"
  // 地图当前热力样式（由 DongchengHeatmapMap 上报，驱动图例渐变联动）
  const [mapHeatMode, setMapHeatMode] = useState<"classic" | "gaussian">(
    "classic",
  )

  useEffect(() => {
    setForecastHour(tier === "flat" ? 10 : 7)
    setForecastPlaying(false)
  }, [tier, curTenant?.meta.id])

  useEffect(() => {
    if (!playing) return
    // 回放轴含明日预测槽：历史14日 → 今日 → 明日预测
    const t = setInterval(() => setDayIndex((d) => (d + 1) % PLAY_DAYS.length), 520)
    return () => clearInterval(t)
  }, [playing])

  useEffect(() => {
    if (!forecastPlaying || dayIndex < PREDICT_INDEX) return
    const t = setInterval(() => setForecastHour((h) => (h + 1) % 24), 850)
    return () => clearInterval(t)
  }, [forecastPlaying, dayIndex])

  const hourlyCurve = useMemo(() => {
    if (tier === "flat") return SCENIC_HOURLY_24
    const scale = tier === "subarea" ? (activeDistrict ? 0.27 : 0.55) : (activeDistrict ? 0.21 : 1)
    return CITY_HOURLY_24.map((n) => Math.max(1, Math.round(n * scale)))
  }, [tier, activeDistrict])
  const peakForecastVal = Math.max(...hourlyCurve)
  const peakForecastHour = hourlyCurve.indexOf(peakForecastVal)

  // 实况新事件接入（演示）：仅实况视图生效，每 18s 注入一条新事件到轮播，
  // 卡片红光脉冲 + NEW 徽标持续 6s；进入预测视图自动清空
  const [liveFeed, setLiveFeed] = useState<
    (typeof aiAttentionEvents)[number][]
  >([])
  const [arrivingId, setArrivingId] = useState<string | null>(null)
  const liveSeqRef = useRef(0)
  const isLiveView = dayIndex < PREDICT_INDEX
  useEffect(() => {
    if (!isLiveView) return
    const injectLiveEvent = () => {
      const pool = aiAttentionEvents
        .filter((e) => e.date === DAYS[13])
        .slice(0, 6)
      if (pool.length === 0) return
      const tpl = pool[liveSeqRef.current % pool.length]
      liveSeqRef.current += 1
      const ev = {
        ...tpl,
        id: `LIVE-${Date.now()}`,
        time: "刚刚",
        status: "待处置",
      }
      setLiveFeed((prev) => [ev, ...prev].slice(0, 6))
      setArrivingId(ev.id)
      window.setTimeout(() => {
        setArrivingId((cur) => (cur === ev.id ? null : cur))
      }, 6000)
    }
    // 演示/验证钩子：控制台可手动触发一次新事件接入
    ;(window as unknown as { __liveInject?: () => void }).__liveInject =
      injectLiveEvent
    const t = setInterval(injectLiveEvent, 18000)
    return () => {
      clearInterval(t)
      delete (window as unknown as { __liveInject?: () => void }).__liveInject
      setLiveFeed([])
      setArrivingId(null)
    }
  }, [isLiveView])

  const street = streetByName(activeDistrict)
  const grid = gridById(activeGridId)

  const selectedDate =
    dayIndex >= PREDICT_INDEX ? TOMORROW_LABEL : DAYS[dayIndex]
  // 回放联动：用补全后的历史事件池按回放日期过滤，
  // 使「AI 实时研判事件」随热力回放时间轴逐日切换
  const selectedDateEvents = replayableAttentionEvents.filter(
    (e) => e.date === selectedDate,
  )
  const rawDistrictEvents = activeDistrict
    ? selectedDateEvents.filter((e) => e.street === activeDistrict)
    : selectedDateEvents
  const districtEvents =
    activeDistrict && rawDistrictEvents.length === 0
      ? selectedDateEvents.slice(0, 4).map((e, idx) => ({
          ...e,
          street: activeDistrict,
          location: `${activeDistrict}·${idx === 0 ? "主干道北口" : idx === 1 ? "重点街巷东侧" : "社区中心广场"}`,
        }))
      : rawDistrictEvents

  const lifecycleToEventStatus = (label: string): string[] => {
    switch (label) {
      case "已结案(今)":
        return ["已结案"]
      case "待作废审核":
        return ["待作废审核"]
      default:
        return [label]
    }
  }

  const baseCarouselEvents = districtEvents
    .filter((e) =>
      activeLifecycle
        ? lifecycleToEventStatus(activeLifecycle).includes(e.status)
        : true,
    )
    .sort((a, b) => {
      const levelDiff = (levelOrder[b.level] || 0) - (levelOrder[a.level] || 0)
      if (levelDiff !== 0) return levelDiff
      return a.time.localeCompare(b.time)
    })
    .slice(0, 6)
  // 新接入事件置顶轮播（按当前范围/口径过滤），随后是既有事件
  const liveVisible = isLiveView
    ? liveFeed.filter(
        (e) =>
          (!activeDistrict || e.street === activeDistrict) &&
          (!activeLifecycle ||
            lifecycleToEventStatus(activeLifecycle).includes(e.status)),
      )
    : []
  const carouselEvents = tier === "grid"
    ? [...liveVisible, ...baseCarouselEvents].slice(0, 8)
    : (curTenant?.cases ?? [])
        .filter(c => !c.mergedInto && (!activeDistrict || c.spatialUnit === activeDistrict))
        .slice(0, 6)
        .map(c => ({
          id: c.id,
          type: c.type.minor,
          level: c.level,
          location: c.locationDesc,
          street: tier === "flat" ? (c.camera || c.source) : c.spatialUnit,
          gridId: c.camera || c.id,
          gridName: c.camera || "",
          date: DAYS[13],
          time: "实时在途",
          status: c.status === "PENDING_ACCEPT" ? "待立案" : c.status === "PENDING_DISPOSE" ? "待处置" : c.status === "PENDING_VERIFY" ? "待核查" : "已结案",
          imgUrl: assetUrl(c.sources[0]?.imgs[0] || "/event-images/trash-during.png"),
          desc: tier === "flat"
            ? `${c.locationDesc}${c.camera ? `（${c.camera}）` : ""} · 拟由职能部门闭环处置`
            : `${c.spatialUnit} · ${c.locationDesc}${c.camera ? `（${c.camera}）` : ""}`,
        }))

  // 脉冲五格与 TOP 5（有网格排高发网格，无网格/无片区排高频告警相机！）
  const scopedLifecycle = useMemo(
    () => buildLifecycleData(tier, Boolean(activeDistrict)),
    [tier, activeDistrict],
  )
  const maxPulseCount = Math.max(10, ...scopedLifecycle.map((x) => x.count))
  const filteredTopGrids: Array<{ grid: string; name: string; streetId: string; subLabel?: string; count: number; trend: string }> =
    tier === "grid"
      ? (lockedDistrict
          ? TOP_GRIDS.slice(0, 5).map((g, idx) => {
              const stem = lockedDistrict.replace(/(街道|片区)$/, "")
              return {
                grid: `${stem}-0${idx + 1}`,
                name: `${stem}-0${idx + 1}网格`,
                streetId: g.streetId,
                count: Math.max(2, Math.round(g.events * (0.48 - idx * 0.06))),
                trend: g.trend,
              }
            })
          : TOP_GRIDS.slice(0, 5).map(g => ({
              grid: g.grid,
              name: g.name,
              streetId: g.streetId,
              count: g.count,
              trend: g.trend,
            })))
      : tier === "flat" || isScenicTenant
        ? [
            { grid: "cam-j1", name: "祇园寺入口-01 相机", streetId: "", subLabel: "环卫保洁部", count: 19, trend: "+4" },
            { grid: "cam-j2", name: "化城广场东侧-02 相机", streetId: "", subLabel: "环卫保洁部", count: 15, trend: "+2" },
            { grid: "cam-j3", name: "百岁宫索道下站-03 相机", streetId: "", subLabel: "旅游秩序部", count: 12, trend: "+3" },
            { grid: "cam-j4", name: "天台栈道转折点-04 相机", streetId: "", subLabel: "工程设施部", count: 9, trend: "0" },
            { grid: "cam-j5", name: "肉身宝殿北石阶-05 相机", streetId: "", subLabel: "旅游秩序部", count: 7, trend: "-1" },
          ]
        : [
            { grid: "cam-n1", name: "双龙大道-北-08 相机", streetId: "秣陵街道", subLabel: "秣陵街道", count: 24, trend: "+5" },
            { grid: "cam-n2", name: "金箔路-南-03 相机", streetId: "东山街道", subLabel: "东山街道", count: 19, trend: "+2" },
            { grid: "cam-n3", name: "胜太路商业街-05 相机", streetId: "秣陵街道", subLabel: "秣陵街道", count: 15, trend: "+3" },
            { grid: "cam-n4", name: "东山北路点位-01 相机", streetId: "东山街道", subLabel: "东山街道", count: 12, trend: "-1" },
            { grid: "cam-n5", name: "麒麟科创园口-06 相机", streetId: "麒麟街道", subLabel: "麒麟街道", count: 9, trend: "0" },
          ].filter(r => !activeDistrict || r.streetId === activeDistrict)

  const nonGridConclusion = useMemo(() => {
    const isPredict = dayIndex >= PREDICT_INDEX
    if (isPredict) {
      if (tier === "flat") {
        return {
          title: "全景区明日预测",
          body: `预计 ${TOMORROW_LABEL} 新增 86 件，近 4 个可比周期平均 98 件，预计少 12 件。祇园寺入口-01（24 件）、化城广场东侧-02（19 件）、百岁宫索道下站-03（16 件）；预计以垃圾满溢（31 件）、店外经营（21 件）为主。`,
          meta: `统计条件：时间粒度 日 | 周期 ${TOMORROW_LABEL}（预测） | 全山核心区 · 24路相机`,
        }
      }
      if (tier === "subarea") {
        return {
          title: activeDistrict ? `${activeDistrict}明日预测` : "全域明日预测",
          body: activeDistrict
            ? `预计 ${TOMORROW_LABEL} ${activeDistrict}新增 76 件，近 4 个可比周期平均 87 件，预计少 11 件。重点关注双龙大道-北-08（27 件）、胜太路商业街-05（21 件）；预计以生活垃圾、垃圾满溢为主。`
            : `预计 ${TOMORROW_LABEL} 新增 216 件，近 4 个可比周期平均 254 件，预计少 38 件。秣陵街道（96 件）、东山街道（76 件）、麒麟街道（44 件）；预计以生活垃圾（78 件）、垃圾满溢（39 件）为主。`,
          meta: `统计条件：时间粒度 日 | 周期 ${TOMORROW_LABEL}（预测） | 区域 3个授权${unitTerm}，3个可预测`,
        }
      }
      return {
        title: activeDistrict ? `${activeDistrict}明日预测` : "全域明日预测",
        body: activeDistrict
          ? `预计 ${TOMORROW_LABEL} ${activeDistrict}新增 63 件，近 4 个可比周期平均 82 件，预计少 19 件；预计以生活垃圾、垃圾满溢为主。`
          : `预计 ${TOMORROW_LABEL} 新增 473 件，近 4 个可比周六平均 660 件，预计少 187 件。安定门（223 件）、体育馆路（63 件）、北新桥（38 件）；预计以生活垃圾（171 件）、垃圾满溢（65 件）为主。`,
        meta: `统计条件：时间粒度 日 | 周期 ${TOMORROW_LABEL}（预测） | 区域 14个授权街道，14个可预测`,
      }
    }
    if (tier === "grid") return null
    if (tier === "flat") {
      return {
        title: "全景区实时态势诊断",
        body: `当前全景区AI识别问题 64 件；前端高频告警集中于祇园寺入口-01（19起）、化城广场东侧-02（15起）等相机点位，主要承接负荷为环卫保洁部与旅游秩序部。`,
        meta: "统计条件：全景区直管模式 | 采集相机经纬度热力",
      }
    }
    return {
      title: activeDistrict ? `${activeDistrict}事件态势诊断` : "全域事件态势诊断",
      body: `${activeDistrict || curTenant?.meta.rootArea || "全区"}今日发现问题 ${activeDistrict ? 32 : 138} 件；问题以垃圾满溢、店外经营为主，${activeDistrict ? "高频告警集中在辖区主干道相机点位" : `热点集中在秣陵${unitTerm}、东山${unitTerm}及双龙大道-北-08等采集相机`}。`,
      meta: `统计条件：最小空间粒度至${unitTerm} + 采集相机热力`,
    }
  }, [tier, dayIndex, activeDistrict, curTenant?.meta.rootArea, unitTerm])

  const goAll = () => {
    setActiveDistrict(lockedDistrict ?? null)
    setActiveGridId(null)
    setPlaying(false)
    setDayIndex(13)
  }

  return (
    <div
      style={{
        height: "100%",
        display: "flex",
        flexDirection: "column",
        background: "transparent",
        overflow: "hidden",
        position: "relative",
      }}
    >
      <div
        style={{
          padding: "6px 16px 8px",
          flexShrink: 0,
        }}
      >
        <AIConclusion
          activeDistrict={activeDistrict}
          metric={metric}
          dayIndex={dayIndex}
          events={aiAttentionEvents}
          overrideConclusion={nonGridConclusion}
          presentationMode={presentationMode}
          setPresentationMode={setPresentationMode}
          ruleChipNode={
            <RuleChip id="page" label="本页口径" />
          }
          kpiSlot={
            <div
              style={{
                display: "flex",
                flexDirection: "column",
                alignItems: "stretch",
                gap: 6,
                minWidth: 0,
              }}
            >
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 6,
                }}
              >
                <KpiStrip
                  predict={dayIndex >= PREDICT_INDEX}
                  activeDistrict={activeDistrict}
                />
                {dayIndex < PREDICT_INDEX && <RuleChip id="kpi" />}
              </div>
            </div>
          }
        />
      </div>
      <div
        style={{
          flex: 1,
          display: "grid",
          gridTemplateColumns: mapFullscreen ? "1fr" : "268px 1fr",
          gridTemplateRows: "1fr",
          gap: mapFullscreen ? 0 : 12,
          padding: mapFullscreen ? "0 0 12px" : "0 16px 12px",
          overflow: "hidden",
          minHeight: 0,
          transition:
            "grid-template-columns 0.25s ease, gap 0.25s ease, padding 0.25s ease",
        }}
      >
        {!mapFullscreen &&
          (dayIndex >= PREDICT_INDEX ? (
            /* 明日预测视图：左列渲染对齐测试环境的三段预测卡片（总览 + 重点街道/相机 + 主要问题） */
            <TomorrowForecast
              activeDistrict={activeDistrict}
              onSelectDistrict={(d) => {
                setActiveDistrict(d)
                setActiveGridId(null)
              }}
            />
          ) : (
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              gap: 8,
              overflowY: "auto",
              overflowX: "hidden",
              minHeight: 0,
              paddingRight: 2,
            }}
          >
            <Card
              style={{
                padding: "9px 12px",
                flexShrink: 0,
                display: "flex",
                flexDirection: "column",
              }}
            >
              <div
                style={{
                  padding: "0 0 8px",
                  borderBottom: `1px solid ${T.border}`,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  marginBottom: 8,
                }}
              >
                <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                  <span
                    style={{
                      width: 7,
                      height: 7,
                      borderRadius: "50%",
                      backgroundColor: T.red,
                      boxShadow: `0 0 10px ${T.red}`,
                    }}
                  />
                  <span
                    style={{
                      fontSize: 13,
                      fontWeight: 800,
                      color: T.text,
                      letterSpacing: "0.02em",
                    }}
                  >
                    生命周期脉冲
                  </span>
                  <RuleChip id="pulse" />
                </div>
              </div>
              <div
                style={{
                  display: "flex",
                  flexDirection: "column",
                  flex: 1,
                  minHeight: 0,
                  gap: 4,
                }}
              >
                {scopedLifecycle.map((item) => {
                  const isActive = activeLifecycle === item.label
                  const pct = Math.min(100, Math.round((item.count / maxPulseCount) * 100))
                  return (
                    <button
                      key={item.label}
                      onClick={() =>
                        setActiveLifecycle(isActive ? null : item.label)
                      }
                      style={{
                        background: isActive
                          ? withAlpha(item.color, 0.07)
                          : "var(--row-bg)",
                        border: `1px solid ${
                          isActive ? withAlpha(item.color, 0.25) : "transparent"
                        }`,
                        borderRadius: 8,
                        padding: "5px 8px",
                        cursor: "pointer",
                        textAlign: "left",
                        flexShrink: 0,
                        transition: "all 0.2s ease",
                        boxShadow: isActive
                          ? `inset 0 1px 0 rgba(255,255,255,0.5), 0 4px 12px ${withAlpha(item.color, 0.09)}`
                          : "none",
                      }}
                      onMouseEnter={(e) => {
                        if (!isActive) {
                          e.currentTarget.style.background = "var(--control-bg-hover)"
                          e.currentTarget.style.boxShadow = "0 4px 12px rgba(22,45,77,0.06)"
                        }
                      }}
                      onMouseLeave={(e) => {
                        if (!isActive) {
                          e.currentTarget.style.background = "var(--row-bg)"
                          e.currentTarget.style.boxShadow = "none"
                        }
                      }}
                    >
                      <div
                        style={{
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "space-between",
                          marginBottom: 3,
                        }}
                      >
                        <span
                          style={{
                            fontSize: 11,
                            fontWeight: 600,
                            color: isActive ? item.color : T.text,
                          }}
                        >
                          {item.label}
                        </span>
                        <div
                          style={{
                            display: "flex",
                            alignItems: "center",
                            gap: 6,
                          }}
                        >
                          <span
                            style={{
                              fontSize: 13,
                              fontWeight: 700,
                              color: item.color,
                              fontFamily: T.mono,
                            }}
                          >
                            {item.count}
                          </span>
                        </div>
                      </div>
                      <div
                        style={{
                          height: 4,
                          backgroundColor: T.border,
                          borderRadius: 3,
                          overflow: "hidden",
                        }}
                      >
                        <div
                          style={{
                            width: `${pct}%`,
                            height: "100%",
                            background: `linear-gradient(90deg, ${item.color}, ${withAlpha(item.color, 0.87)})`,
                            borderRadius: 3,
                            boxShadow: `0 0 8px ${withAlpha(item.color, 0.32)}`,
                          }}
                        />
                      </div>
                    </button>
                  )
                })}
              </div>
            </Card>
            <Card
              style={{
                padding: "10px 10px",
                flexShrink: 0,
                display: "flex",
                flexDirection: "column",
              }}
            >
              <div
                style={{
                  padding: "0 0 8px",
                  borderBottom: `1px solid ${T.border}`,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  marginBottom: 8,
                }}
              >
                <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                  <span
                    style={{
                      width: 7,
                      height: 7,
                      borderRadius: "50%",
                      backgroundColor: T.amber,
                      boxShadow: `0 0 10px ${T.amber}`,
                    }}
                  />
                  <span
                    style={{
                      fontSize: 13,
                      fontWeight: 800,
                      color: T.text,
                      letterSpacing: "0.02em",
                    }}
                  >
                    {tier === "grid" ? "高发网格 TOP 5" : "高频告警相机 TOP 5"}
                  </span>
                  <RuleChip id="top5" />
                </div>
              </div>
              {filteredTopGrids.length > 0 ? (
                <div
                  style={{
                    display: "flex",
                    flexDirection: "column",
                    gap: 6,
                  }}
                >
                  {filteredTopGrids.map((row, i) => {
                    const on = activeGridId === row.grid
                    return (
                      <button
                        key={row.name}
                        type="button"
                        onClick={() => {
                          if (tier === "grid") {
                            setActiveDistrict(streetById(row.streetId)?.name ?? null)
                            setActiveGridId(row.grid)
                          } else {
                            if (tier === "subarea" && row.streetId) setActiveDistrict(row.streetId)
                            setActiveGridId(activeGridId === row.grid ? null : row.grid)
                          }
                        }}
                        style={{
                          width: "100%",
                          display: "flex",
                          alignItems: "center",
                          gap: 6,
                          padding: "7px 6px",
                          border: `1px solid ${
                            on ? "rgba(91,141,255,0.30)" : "transparent"
                          }`,
                          borderRadius: 8,
                          background: on
                            ? "rgba(50,109,255,0.10)"
                            : "var(--row-bg)",
                          cursor: "pointer",
                          textAlign: "left",
                          transition: "all 0.2s ease",
                          boxShadow: on
                            ? "inset 0 1px 0 rgba(255,255,255,0.5), 0 4px 12px rgba(50,109,255,0.12)"
                            : "none",
                        }}
                        onMouseEnter={(e) => {
                          if (!on) {
                            e.currentTarget.style.background = "var(--control-bg-hover)"
                            e.currentTarget.style.boxShadow = "0 4px 12px rgba(22,45,77,0.06)"
                          }
                        }}
                        onMouseLeave={(e) => {
                          if (!on) {
                            e.currentTarget.style.background = "var(--row-bg)"
                            e.currentTarget.style.boxShadow = "none"
                          }
                        }}
                      >
                        <span
                          style={{
                            width: 18,
                            height: 18,
                            borderRadius: 5,
                            flexShrink: 0,
                            background:
                              i === 0
                                ? `linear-gradient(135deg, ${T.red}, ${T.amber})`
                                : i === 1
                                  ? `linear-gradient(135deg, ${T.amber}, #FFC107)`
                                  : T.card2,
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "center",
                            fontSize: 10,
                            fontWeight: 800,
                            color: i < 2 ? T.cardSolid : T.textMuted,
                            border: i >= 2 ? `1px solid ${T.border}` : "none",
                            boxShadow:
                              i < 2 ? "0 2px 8px rgba(22,45,77,0.12)" : "none",
                          }}
                        >
                          {i + 1}
                        </span>
                        <span style={{ flex: 1, minWidth: 0 }} title={row.name}>
                          <span
                            style={{
                              display: "block",
                              fontSize: 11.5,
                              color: T.text,
                              fontWeight: 600,
                              whiteSpace: "nowrap",
                              overflow: "hidden",
                              textOverflow: "ellipsis",
                            }}
                          >
                            {row.name}
                          </span>
                          {row.subLabel && (
                            <span style={{ display: "block", fontSize: 10, color: T.textMuted, marginTop: 1 }}>
                              {row.subLabel}
                            </span>
                          )}
                        </span>
                        <span
                          style={{
                            fontSize: 13.5,
                            fontWeight: 700,
                            color: T.text,
                            fontFamily: T.mono,
                            flexShrink: 0,
                            minWidth: 20,
                            textAlign: "right",
                          }}
                        >
                          {row.count}
                        </span>
                        <span
                          style={{
                            fontSize: 11,
                            fontWeight: 600,
                            flexShrink: 0,
                            minWidth: 18,
                            textAlign: "right",
                            color: row.trend.startsWith("+")
                              ? T.red
                              : row.trend === "0"
                                ? T.textMuted
                                : T.green,
                          }}
                        >
                          {row.trend}
                        </span>
                      </button>
                    )
                  })}
                </div>
              ) : (
                <div
                  style={{
                    padding: "16px 4px",
                    textAlign: "center",
                    fontSize: 12,
                    color: T.textMuted,
                  }}
                >
                  {tier === "grid" ? "该街道暂无高发网格数据" : "当前范围内暂无高频告警相机数据"}
                </div>
              )}
            </Card>
            <div style={{ flexShrink: 0 }}>
              <EventCarousel
                events={carouselEvents}
                arrivingId={arrivingId}
                onSelect={(street, gridId) => {
                  setActiveDistrict(street)
                  setActiveGridId(gridId)
                }}
                headerExtra={<RuleChip id="strip" />}
              />
            </div>
          </div>
          ))}
        <Card
          style={{
            position: "relative",
            overflow: "hidden",
            padding: 0,
            background: T.bg,
          }}
        >
          {/* Map header overlay：宽度按内容自适应，不通栏铺满 */}
          <div
            style={{
              position: "absolute",
              top: 12,
              left: 12,
              zIndex: 14,
              width: "fit-content",
              maxWidth: "calc(100% - 340px)",
              padding: "7px 12px",
              display: "flex",
              alignItems: "center",
              gap: 10,
              justifyContent: "space-between",
              background: "var(--glass-bg-strong)",
              backdropFilter: "blur(12px)",
              WebkitBackdropFilter: "blur(12px)",
              border: "1px solid var(--glass-border)",
              borderRadius: 12,
              boxShadow: "0 8px 24px rgba(22,45,77,0.08)",
              pointerEvents: "none",
            }}
          >
            <div style={{ display: "flex", flexDirection: "column", gap: 3, minWidth: 0 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "nowrap" }}>
                <div
                  className="pulse-dot"
                  style={{
                    width: 6,
                    height: 6,
                    borderRadius: "50%",
                    backgroundColor: T.primary,
                    flexShrink: 0,
                  }}
                />
                <span
                  style={{
                    fontSize: 11,
                    color: T.text,
                    fontWeight: 600,
                    letterSpacing: "0.05em",
                    whiteSpace: "nowrap",
                  }}
                >
                  识别中 · 扫描圈 = AI 当前关注
                </span>
                {/* 地图块算法口径（见 DASH_RULES.heat）：与主标题同行内联，避免孤立折行或被筛选条遮挡 */}
                <span style={{ display: "inline-flex", alignItems: "center", pointerEvents: "auto", flexShrink: 0 }}>
                  <RuleChip id="heat" />
                </span>
              </div>
              <div
                style={{
                  fontSize: 11,
                  color: T.textMuted,
                  pointerEvents: "auto",
                  whiteSpace: "nowrap",
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                }}
              >
                <button
                  type="button"
                  onClick={goAll}
                  style={{
                    background: "none",
                    border: "none",
                    color: activeDistrict ? T.primary : T.text,
                    fontWeight: 700,
                    cursor: "pointer",
                    padding: 0,
                    fontSize: 11,
                  }}
                >
                  {curTenant?.meta.rootArea || "东城区"}
                </button>
                {tier === "grid" ? (
                  <>
                    {street && (
                      <>
                        <span style={{ margin: "0 4px", color: T.textMuted }}>/</span>
                        <button
                          type="button"
                          onClick={() => setActiveGridId(null)}
                          style={{
                            background: "none",
                            border: "none",
                            color: activeGridId ? T.primary : T.text,
                            fontWeight: 700,
                            cursor: "pointer",
                            padding: 0,
                            fontSize: 11,
                          }}
                        >
                          {street.name.replace("街道", "")}
                        </button>
                      </>
                    )}
                    {grid && (
                      <>
                        <span style={{ margin: "0 4px", color: T.textMuted }}>/</span>
                        <span style={{ fontWeight: 800 }}>{grid.name}</span>
                      </>
                    )}
                    {!street && (
                      <span style={{ marginLeft: 6, color: T.textMuted }}>
                        · 17街道 + 责任网格热力
                      </span>
                    )}
                  </>
                ) : tier === "subarea" ? (
                  <>
                    {activeDistrict && (
                      <>
                        <span style={{ margin: "0 4px", color: T.textMuted }}>/</span>
                        <span style={{ fontWeight: 700, color: T.text }}>{activeDistrict}</span>
                      </>
                    )}
                    <span style={{ marginLeft: 6, color: T.textMuted }}>
                      · 相机绑定{unitTerm} + 纯相机坐标热力（无网格图层）
                    </span>
                  </>
                ) : (
                  <span style={{ marginLeft: 6, color: T.textMuted }}>
                    · 全景区直管 · 纯相机经纬度热力（未划分片区与网格）
                  </span>
                )}
              </div>
            </div>
            <div style={{ display: "flex", gap: 6, pointerEvents: "auto" }}>
              {activeDistrict && (
                <button
                  type="button"
                  onClick={goAll}
                  style={{
                    fontSize: 10,
                    color: T.primary,
                    backgroundColor: "rgba(50,109,255,0.12)",
                    padding: "2px 10px",
                    borderRadius: 10,
                    border: "1px solid rgba(50,109,255,0.35)",
                    cursor: "pointer",
                  }}
                >
                  回到全域
                </button>
              )}
            </div>
          </div>

          {/* Map fullscreen toggle */}
          <button
            onClick={() => setMapFullscreen(!mapFullscreen)}
            style={{
              position: "absolute",
              top: "12px",
              right: "12px",
              zIndex: 20,
              width: 34,
              height: 34,
              fontSize: 11,
              fontWeight: 600,
              color: T.primary,
              border: "1px solid rgba(50,109,255,0.25)",
              backgroundColor: "var(--glass-bg-strong)",
              borderRadius: 8,
              cursor: "pointer",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              pointerEvents: "auto",
              backdropFilter: "blur(10px)",
              WebkitBackdropFilter: "blur(10px)",
              boxShadow: "0 4px 14px rgba(22,45,77,0.08)",
              transition: "all 0.2s ease",
            }}
            title={mapFullscreen ? "退出全屏" : "地图全屏"}
          >
            {mapFullscreen ? (
              <svg
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
              >
                <path d="M8 3v3a2 2 0 0 1-2 2H3m18 0h-3a2 2 0 0 1-2-2V3m0 18v-3a2 2 0 0 1 2-2h3M3 16h3a2 2 0 0 1 2 2v3" />
              </svg>
            ) : (
              <svg
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
              >
                <path d="M8 3H5a2 2 0 0 0-2 2v3m18 0V5a2 2 0 0 0-2-2h-3m0 18h3a2 2 0 0 0 2-2v-3M3 16v3a2 2 0 0 0 2 2h3" />
              </svg>
            )}
          </button>

          {/* 统一全租户真实 MapLibre WebGL 底图 + 高斯3D热力峰/经典热力云（东城 / 九华山景区 / 江宁一致呈现） */}
          <MapErrorBoundary>
            <DongchengHeatmapMap
              activeDistrict={activeDistrict}
              hoveredDistrict={hoveredDistrict}
              activeGridId={activeGridId}
              metric={metric}
              dayIndex={dayIndex}
              lifecycle={activeLifecycle}
              tenantId={curTenant?.meta.id ?? "dc"}
              tier={tier}
              subAreas={tenantSubAreas}
              unitTerm={unitTerm}
              forecastHour={dayIndex >= PREDICT_INDEX ? forecastHour : null}
              onDistrictClick={(name) => {
                setActiveDistrict(name)
                setActiveGridId(null)
              }}
              onDistrictHover={setHoveredDistrict}
              onGridClick={setActiveGridId}
            />
          </MapErrorBoundary>

          {/* 底部时间轴浮层：预测态切换为 24 小时级（00:00–23:00）直方回放器（对齐测试环境 emcc-qa），实况态为近 14 日 + 明日预测入口 */}
          <div
            style={{
              position: "absolute",
              left: 12,
              right: 12,
              bottom: 12,
              zIndex: 20,
              display: "flex",
              flexDirection: "column",
              gap: 8,
              pointerEvents: "none",
            }}
          >
            {hoveredDistrict &&
              tier === "grid" &&
              (() => {
                const d = streetByName(hoveredDistrict)
                if (!d) return null
                return (
                  <div
                    style={{
                      alignSelf: "center",
                      backgroundColor: "var(--glass-bg-strong)",
                      border: "1px solid rgba(50,109,255,0.35)",
                      borderRadius: 6,
                      padding: "6px 14px",
                      whiteSpace: "nowrap",
                      boxShadow: "0 4px 12px rgba(22,45,77,0.12)",
                    }}
                  >
                    <span style={{ fontSize: 12, color: T.text, fontWeight: 600 }}>{d.name}</span>
                    <span style={{ fontSize: 11, color: T.textMuted, margin: "0 6px" }}>·</span>
                    <span style={{ fontSize: 13, color: T.red, fontWeight: 700, fontFamily: T.mono }}>{d.events}</span>
                    <span style={{ fontSize: 10, color: T.textMuted, marginLeft: 3 }}>件待处置</span>
                  </div>
                )
              })()}

            {dayIndex >= PREDICT_INDEX ? (
              /* ── 明日 24 小时级预测直方回放浮窗（对齐测试环境 图5） ── */
              <div
                style={{
                  pointerEvents: "auto",
                  alignSelf: "center",
                  width: "min(680px, 100%)",
                  display: "flex",
                  flexDirection: "column",
                  gap: 10,
                  background: "var(--glass-bg-strong)",
                  backdropFilter: "blur(14px)",
                  WebkitBackdropFilter: "blur(14px)",
                  border: "1px solid var(--glass-border)",
                  borderRadius: 14,
                  padding: "10px 14px 10px",
                  boxShadow: "0 10px 30px rgba(22,45,77,0.12)",
                }}
              >
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                  <button
                    type="button"
                    onClick={() => {
                      setForecastPlaying(false)
                      setDayIndex(13)
                    }}
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 4,
                      padding: "4px 10px",
                      borderRadius: 999,
                      border: "1px solid rgba(16,185,129,0.32)",
                      backgroundColor: "rgba(16,185,129,0.10)",
                      color: "#059669",
                      fontSize: 11,
                      fontWeight: 700,
                      cursor: "pointer",
                    }}
                  >
                    ‹ 返回近14日
                  </button>
                  <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                    <span style={{ fontSize: 12, fontWeight: 800, fontFamily: T.mono, color: T.text }}>
                      {String(forecastHour).padStart(2, "0")}:00–{String((forecastHour + 1) % 24).padStart(2, "0")}:00
                    </span>
                    {forecastHour === peakForecastHour && (
                      <span
                        style={{
                          padding: "1px 7px",
                          borderRadius: 999,
                          backgroundColor: "rgba(16,185,129,0.14)",
                          color: "#059669",
                          fontSize: 10.5,
                          fontWeight: 800,
                        }}
                      >
                        峰值
                      </span>
                    )}
                  </div>
                </div>

                <div style={{ display: "flex", alignItems: "flex-end", gap: 10, paddingTop: 18 }}>
                  <button
                    type="button"
                    onClick={() => setForecastPlaying((p) => !p)}
                    title={forecastPlaying ? "暂停小时回放" : "播放明日24小时热力推演"}
                    style={{
                      width: 28,
                      height: 28,
                      borderRadius: "50%",
                      border: "1px solid rgba(16,185,129,0.38)",
                      backgroundColor: forecastPlaying ? "rgba(16,185,129,0.16)" : T.panelSolid,
                      color: "#059669",
                      cursor: "pointer",
                      flexShrink: 0,
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      fontSize: 10,
                      marginBottom: 14,
                    }}
                  >
                    {forecastPlaying ? "❚❚" : "▶"}
                  </button>

                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ display: "flex", alignItems: "flex-end", gap: 4, height: 34 }}>
                      {hourlyCurve.map((val, h) => {
                        const isSel = h === forecastHour
                        const barH = Math.max(5, Math.round((val / peakForecastVal) * 32))
                        return (
                          <button
                            key={h}
                            type="button"
                            onClick={() => {
                              setForecastPlaying(false)
                              setForecastHour(h)
                            }}
                            style={{
                              flex: 1,
                              height: "100%",
                              padding: 0,
                              border: "none",
                              background: "none",
                              cursor: "pointer",
                              display: "flex",
                              alignItems: "flex-end",
                              justifyContent: "center",
                              position: "relative",
                            }}
                            title={`${String(h).padStart(2, "0")}:00–${String((h + 1) % 24).padStart(2, "0")}:00 预计 ${val} 件`}
                          >
                            {isSel && (
                              <span
                                style={{
                                  position: "absolute",
                                  bottom: barH + 7,
                                  left: "50%",
                                  transform: "translateX(-50%)",
                                  backgroundColor: "#0F172A",
                                  color: "#FFFFFF",
                                  fontSize: 10.5,
                                  fontWeight: 800,
                                  padding: "2px 8px",
                                  borderRadius: 999,
                                  whiteSpace: "nowrap",
                                  boxShadow: "0 4px 10px rgba(15,23,42,0.28)",
                                  pointerEvents: "none",
                                  zIndex: 5,
                                }}
                              >
                                {h === peakForecastHour ? `峰值 ${val} 件` : `${val} 件`}
                              </span>
                            )}
                            <i
                              style={{
                                display: "block",
                                width: isSel ? 7 : 5,
                                height: barH,
                                borderRadius: 4,
                                background: isSel
                                  ? "linear-gradient(180deg, #10B981, #059669)"
                                  : "rgba(16,185,129,0.26)",
                                boxShadow: isSel ? "0 0 10px rgba(16,185,129,0.48)" : "none",
                                transition: "all 0.18s ease",
                              }}
                            />
                          </button>
                        )
                      })}
                    </div>
                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        marginTop: 4,
                        fontSize: 9.5,
                        fontFamily: T.mono,
                        color: T.textMuted,
                      }}
                    >
                      {["00:00", "02:00", "04:00", "06:00", "08:00", "10:00", "12:00", "14:00", "16:00", "18:00", "20:00", "22:00"].map((lbl) => (
                        <span key={lbl}>{lbl}</span>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            ) : (
              /* ── 近 14 日回放 + 一键进入明日小时级预测 ── */
              <div
                style={{
                  pointerEvents: "auto",
                  display: "flex",
                  flexDirection: "column",
                  gap: 6,
                  background: "var(--glass-bg-strong)",
                  backdropFilter: "blur(12px)",
                  WebkitBackdropFilter: "blur(12px)",
                  border: `1px solid var(--glass-border)`,
                  borderRadius: 10,
                  padding: "8px 10px",
                  boxShadow: "0 6px 22px rgba(22,45,77,0.08)",
                }}
              >
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                    <span style={{ fontSize: 11, color: T.text, fontWeight: 700 }}>热力回放与预测</span>
                    <RuleChip id="replay" />
                  </div>
                  <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                    <button
                      type="button"
                      onClick={() => {
                        setPlaying(false)
                        setDayIndex(PREDICT_INDEX)
                      }}
                      style={{
                        height: 22,
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 4,
                        padding: "0 10px",
                        borderRadius: 999,
                        fontSize: 10.5,
                        fontWeight: 700,
                        cursor: "pointer",
                        border: "1px solid rgba(16,185,129,0.40)",
                        background: "rgba(16,185,129,0.12)",
                        color: "#059669",
                      }}
                    >
                      ✦ 明日小时级预测 ›
                    </button>
                    <span
                      style={{
                        height: 20,
                        display: "inline-flex",
                        alignItems: "center",
                        padding: "0 9px",
                        borderRadius: 10,
                        fontSize: 10,
                        fontWeight: 600,
                        border: `1px solid ${T.borderStrong}`,
                        background: "rgba(50,109,255,0.12)",
                        color: T.primary,
                      }}
                    >
                      发生数量
                    </span>
                  </div>
                </div>
                <div style={{ display: "flex", alignItems: "flex-end", gap: 8 }}>
                  <button
                    type="button"
                    onClick={() => setPlaying((p) => !p)}
                    style={{
                      width: 26,
                      height: 26,
                      borderRadius: 6,
                      border: `1px solid ${T.borderStrong}`,
                      background: playing ? "rgba(50,109,255,0.12)" : T.panelSolid,
                      color: T.primary,
                      cursor: "pointer",
                      flexShrink: 0,
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      fontSize: 10,
                    }}
                    aria-label="回放14日热力与明日预测"
                  >
                    {playing ? "❚❚" : "▶"}
                  </button>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        gap: 8,
                        whiteSpace: "nowrap",
                        marginBottom: 3,
                        fontSize: 10,
                        color: T.textMuted,
                        fontWeight: 700,
                      }}
                    >
                      <span>历史14日 / 今日 / 明日预测</span>
                      <span>
                        {PLAY_DAYS[dayIndex]}
                        {dayIndex === 13 ? " · 今日" : " · 历史窗"} · 发生数量
                      </span>
                    </div>
                    <div style={{ display: "flex", alignItems: "flex-end", gap: 3, height: 24 }}>
                      {PLAY_HEAT.map((v, i) => (
                        <button
                          key={PLAY_DAYS[i]}
                          type="button"
                          onClick={() => {
                            setPlaying(false)
                            setDayIndex(i)
                          }}
                          style={{
                            flex: 1,
                            height: "100%",
                            padding: "0 2px",
                            border: "none",
                            background: "none",
                            cursor: "pointer",
                            display: "flex",
                            alignItems: "flex-end",
                            justifyContent: "center",
                            marginLeft: i === PREDICT_INDEX ? 6 : 0,
                            position: "relative",
                          }}
                          title={i === PREDICT_INDEX ? `${TOMORROW_LABEL} · 明日预测` : PLAY_DAYS[i]}
                        >
                          <i
                            style={{
                              pointerEvents: "none",
                              display: "block",
                              width: "100%",
                              maxWidth: 8,
                              height: `${6 + v * 18}px`,
                              borderRadius: 3,
                              background:
                                i === PREDICT_INDEX
                                  ? "repeating-linear-gradient(135deg,rgba(16,185,129,0.68) 0 3px,rgba(16,185,129,0.25) 3px 6px)"
                                  : i === dayIndex
                                    ? T.primary
                                    : "rgba(50,109,255,0.28)",
                              outline: i === PREDICT_INDEX ? "1px dashed rgba(16,185,129,0.85)" : "none",
                              outlineOffset: 1,
                              transition: "background-color 0.2s",
                            }}
                          />
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>
        </Card>
      </div>
    </div>
  )
}

// ─── RealtimeGovernance ───────────────────────────────────────────────────────

type RtView = "overview" | "case-decision" | "inspect-decision" | "void-decision" | "agent-pool"
type RtSituationType = "normal" | "warning" | "info" | "readonly"
interface BatchEvent {
  id: string
  type: string
  location: string
  level: "严重" | "较重" | "一般"
  time: string
  camera: string
  agentStatus: string
  imgUrls: string[]
  hasRisk?: boolean
  overtime?: boolean
  suggestedGrid?: string
  situation: { text: string; type: RtSituationType }
  aiReview?: {
    conclusion: "正常结案" | "建议退回" | "证据不足，建议外场核查" | "待人工判断"
    basis: string
  }
  /** 网格员处置提交（按时间序，最后一条为最新） */
  gridSubmits?: SubmitRec[]
  /** 督察员外场回传（有值 = 已从待督查回传，进入第二次待核查） */
  fieldReturns?: FieldReturnRec[]
  /** 办理时间线（待核查详情底部只读展示） */
  tl?: InspectTlStep[]
}

/** 人员提交（网格员处置提交）——按时间序排列，最后一条为最新；多次提交全部保留、不互相覆盖 */
type SubmitRec = { by: string; time: string; note: string; imgs: number }
/** 人员提交（督察员外场回传）——现场反馈只是现场说法，不是核查结论 */
type FieldReturnRec = {
  by: string
  time: string
  feedback: "已恢复" | "未恢复"
  note: string
  imgs: number
}
/** 待核查办理时间线步骤（只读）：环节 / 时间 / 角色 / 图张数 */
type InspectTlStep = { step: string; time: string; actor: string; imgs: number; current?: boolean }

const pendingCaseEvents: BatchEvent[] = [
  {
    id: "DC-2026-20555",
    type: "占道经营",
    level: "一般",
    location: "东华门街道-网格A11",
    time: "08-18 14:26",
    camera: "CAM-CYM-047",
    agentStatus: "已完成查重、空间匹配",
    suggestedGrid: "朝阳门南小街网格",
    imgUrls: [eventImage("占道经营", "during")],
    situation: { text: "待确认是否立案", type: "info" },
  },
  {
    id: "DC-2026-20558",
    type: "施工占道",
    level: "一般",
    location: "安定门街道-网格A07",
    time: "08-18 13:10",
    camera: "CAM-DZM-023",
    agentStatus: "已完成查重",
    suggestedGrid: "东直门街道网格",
    hasRisk: true,
    imgUrls: [eventImage("施工占道", "during")],
    situation: { text: "未能匹配网格", type: "warning" },
  },
  {
    id: "DC-2026-20560",
    type: "共享单车占道",
    level: "较重",
    location: "北新桥街道-网格B03",
    time: "08-18 11:05",
    camera: "CAM-JGM-011",
    agentStatus: "置信度较低，需确认位置",
    suggestedGrid: "建国门街道网格",
    hasRisk: true,
    imgUrls: [eventImage("共享单车占道", "during")],
    situation: { text: "待确认是否立案", type: "info" },
  },
  {
    id: "DC-2026-20559",
    type: "疑似堆物",
    level: "一般",
    location: "东直门街道-网格F02",
    time: "08-18 12:40",
    camera: "CAM-DST-019",
    agentStatus: "已完成查重、空间匹配",
    suggestedGrid: "东四街道网格",
    imgUrls: [eventImage("疑似堆物", "during")],
    situation: { text: "已消散", type: "readonly" },
  },
]
const pendingInspectEvents: BatchEvent[] = [
  {
    id: "DC-2026-20562",
    type: "违规施工扬尘",
    level: "严重",
    location: "朝阳门外大街工地",
    time: "08-18 07:30",
    camera: "CAM-CYM-031",
    agentStatus: "处置后图已获取，建议结案",
    suggestedGrid: "朝阳门南小街网格",
    overtime: true,
    imgUrls: [eventImage("违规施工扬尘", "during")],
    situation: { text: "正常立案", type: "normal" },
    aiReview: {
      conclusion: "正常结案",
      basis: "对照发生时刻图与网格员提交处置图：施工围挡已拆除、裸土已覆盖、洒水设备到位，扬尘迹象消除",
    },
    gridSubmits: [
      { by: "李建国", time: "2026-08-18 08:30", note: "已联系相关方，现场违规情况已清除，采集处置后图2张", imgs: 2 },
    ],
    tl: [
      { step: "发现", time: "08-18 07:30", actor: "AI相机", imgs: 1 },
      { step: "立案", time: "08-18 07:52", actor: "立案审核", imgs: 0 },
      { step: "待处置", time: "08-18 07:55", actor: "网格员 李建国", imgs: 0 },
      { step: "网格员提交", time: "08-18 08:30", actor: "网格员 李建国", imgs: 2 },
      { step: "待核查", time: "08-18 08:31", actor: "核查审核", imgs: 0, current: true },
    ],
  },
  {
    id: "DC-2026-20563",
    type: "乱堆垃圾",
    level: "较重",
    location: "东直门内二条胡同入口",
    time: "08-17 16:20",
    camera: "CAM-DZM-008",
    agentStatus: "处置后图质量不足，建议外场核查",
    suggestedGrid: "东直门街道网格",
    hasRisk: true,
    imgUrls: [eventImage("乱堆垃圾", "during")],
    situation: { text: "未能匹配网格", type: "warning" },
    aiReview: {
      conclusion: "建议退回",
      basis: "处置后图拍摄角度偏移较大，无法确认原堆放点位已清理，需重新上传同机位照片",
    },
    gridSubmits: [
      { by: "王强", time: "2026-08-17 18:20", note: "垃圾已清运，现场已清扫干净", imgs: 2 },
    ],
    tl: [
      { step: "发现", time: "08-17 16:20", actor: "AI相机", imgs: 1 },
      { step: "立案", time: "08-17 16:45", actor: "立案审核", imgs: 0 },
      { step: "待处置", time: "08-17 16:50", actor: "网格员 王强", imgs: 0 },
      { step: "网格员提交", time: "08-17 18:20", actor: "网格员 王强", imgs: 2 },
      { step: "待核查", time: "08-17 18:25", actor: "核查审核", imgs: 0, current: true },
    ],
  },
  {
    id: "DC-2026-20564",
    type: "无照经营",
    level: "一般",
    location: "建国门南大街路口东南角",
    time: "08-17 11:45",
    camera: "CAM-JGM-044",
    agentStatus: "发现图与处置后图对比明显，建议结案",
    suggestedGrid: "建国门街道网格",
    imgUrls: [eventImage("无照经营", "during")],
    situation: { text: "正常立案", type: "normal" },
    aiReview: {
      conclusion: "待人工判断",
      basis: "处置后图显示摊位已撤离，但画面右下角出现新的疑似占道物品，需人工确认是否属于同一事件",
    },
    gridSubmits: [
      { by: "刘洋", time: "2026-08-17 14:05", note: "摊位已撤离，现场恢复通行", imgs: 2 },
    ],
    tl: [
      { step: "发现", time: "08-17 11:45", actor: "AI相机", imgs: 1 },
      { step: "立案", time: "08-17 12:10", actor: "立案审核", imgs: 0 },
      { step: "待处置", time: "08-17 12:15", actor: "网格员 刘洋", imgs: 0 },
      { step: "网格员提交", time: "08-17 14:05", actor: "网格员 刘洋", imgs: 2 },
      { step: "待核查", time: "08-17 14:10", actor: "核查审核", imgs: 0, current: true },
    ],
  },
  {
    id: "DC-2026-20568",
    type: "暴露垃圾",
    level: "一般",
    location: "安定门街道-网格A07",
    time: "08-17 10:05",
    camera: "CAM-ADM-008",
    agentStatus: "处置后影像未回传，建议外场核查",
    suggestedGrid: "安定门街道网格",
    imgUrls: [eventImage("暴露垃圾", "during")],
    situation: { text: "正常立案", type: "normal" },
    aiReview: {
      conclusion: "证据不足，建议外场核查",
      basis: "处置后影像未回传，仅凭系统记录无法确认现场已清理，建议派监督员外场核查取证",
    },
    gridSubmits: [
      { by: "赵磊", time: "2026-08-17 12:10", note: "现场已清理完毕；处置图上传失败，已申请补传", imgs: 0 },
    ],
    tl: [
      { step: "发现", time: "08-17 10:05", actor: "AI相机", imgs: 1 },
      { step: "立案", time: "08-17 10:30", actor: "立案审核", imgs: 0 },
      { step: "待处置", time: "08-17 10:35", actor: "网格员 赵磊", imgs: 0 },
      { step: "网格员提交", time: "08-17 12:10", actor: "网格员 赵磊", imgs: 0 },
      { step: "待核查", time: "08-17 12:15", actor: "核查审核", imgs: 0, current: true },
    ],
  },
  {
    id: "DC-2026-20579",
    type: "占道经营",
    level: "较重",
    location: "东四南大街12号临街商铺",
    time: "08-18 09:12",
    camera: "CAM-DST-012",
    agentStatus: "外场督查已回传：现场反馈未恢复，建议人工复核",
    suggestedGrid: "东四街道网格",
    imgUrls: [eventImage("占道经营", "during")],
    situation: { text: "外场已回传，待复核", type: "info" },
    aiReview: {
      conclusion: "建议退回",
      basis: "对照三方证据：发生时刻图显示占道摊位；网格员提交处置图（08-18 16:05）显示现场已清空；督察员回传（08-19 15:47）同机位照片显示仍有残留垃圾，其现场反馈为「未恢复」。建议退回处置并要求补齐同机位处置证据，是否退回由核查人决定",
    },
    gridSubmits: [
      { by: "李建国", time: "2026-08-18 16:05", note: "占道摊位已劝离，物品已清运，路面恢复整洁，采集处置后图2张", imgs: 2 },
    ],
    fieldReturns: [
      {
        by: "孙倩",
        time: "2026-08-19 15:47",
        feedback: "未恢复",
        note: "现场仍有残留垃圾约两平方米未清运，与网格员处置说明不符，已同机位拍照回传",
        imgs: 2,
      },
    ],
    tl: [
      { step: "发现", time: "08-18 09:12", actor: "AI相机", imgs: 1 },
      { step: "立案", time: "08-18 09:35", actor: "立案审核", imgs: 0 },
      { step: "待处置", time: "08-18 09:40", actor: "网格员 李建国", imgs: 0 },
      { step: "网格员提交", time: "08-18 16:05", actor: "网格员 李建国", imgs: 2 },
      { step: "待核查", time: "08-18 16:10", actor: "核查审核", imgs: 0 },
      { step: "待督查", time: "08-18 17:02", actor: "核查审核 发起外场督查", imgs: 0 },
      { step: "督察员回传", time: "08-19 15:47", actor: "督察员 孙倩", imgs: 2 },
      { step: "待核查", time: "08-19 15:48", actor: "核查审核", imgs: 0, current: true },
    ],
  },
]

// Grid map data for the interactive picker
const gridMapData = [
  { id: "CYM-001", name: "朝阳门南小街网格", x: 62, y: 32, events: 23 },
  { id: "DZM-001", name: "东直门街道网格", x: 75, y: 20, events: 19 },
  { id: "JGM-001", name: "建国门街道网格", x: 60, y: 52, events: 16 },
  { id: "BXQ-001", name: "北新桥街道网格", x: 44, y: 26, events: 14 },
  { id: "DST-001", name: "东四街道网格", x: 40, y: 46, events: 11 },
  { id: "LT-001", name: "龙潭街道网格", x: 54, y: 68, events: 9 },
  { id: "CW-001", name: "崇外街道网格", x: 70, y: 64, events: 7 },
  { id: "JS-001", name: "景山街道网格", x: 28, y: 36, events: 6 },
  { id: "JDK-001", name: "交道口街道网格", x: 38, y: 18, events: 8 },
]

function ImageGallery({ urls, compact }: { urls: string[] compact?: boolean }) {
  const [active, setActive] = useState(0)
  const safeUrls = urls ?? []
  if (safeUrls.length === 0)
    return (
      <div
        style={{
          aspectRatio: "16/9",
          maxWidth: 880,
          backgroundColor: T.card2,
          borderRadius: 8,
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
  return (
    <div style={{ maxWidth: 880 }}>
      <div
        style={{
          borderRadius: 8,
          overflow: "hidden",
          backgroundColor: "#000",
          position: "relative",
        }}
      >
        <img
          src={safeUrls[active]}
          alt=""
          style={{
            width: "100%",
            aspectRatio: "16/9",
            objectFit: "cover",
            display: "block",
          }}
        />
        {safeUrls.length > 1 && (
          <>
            <button
              onClick={() =>
                setActive((i) => (i - 1 + safeUrls.length) % safeUrls.length)
              }
              style={{
                position: "absolute",
                left: 8,
                top: "50%",
                transform: "translateY(-50%)",
                width: 28,
                height: 28,
                borderRadius: "50%",
                backgroundColor: "rgba(0,0,0,0.5)",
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
              onClick={() => setActive((i) => (i + 1) % safeUrls.length)}
              style={{
                position: "absolute",
                right: 8,
                top: "50%",
                transform: "translateY(-50%)",
                width: 28,
                height: 28,
                borderRadius: "50%",
                backgroundColor: "rgba(0,0,0,0.5)",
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
                backgroundColor: "rgba(0,0,0,0.5)",
                color: T.cardSolid,
                padding: "2px 7px",
                borderRadius: 10,
              }}
            >
              {active + 1} / {safeUrls.length}
            </div>
          </>
        )}
      </div>
      {safeUrls.length > 1 && (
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
                border: `2px solid ${i === active ? T.primary : "transparent"}`,
                flexShrink: 0,
              }}
            >
              <img
                src={u}
                alt=""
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

function GridMap({
  suggested,
  selected,
  onSelect,
}: {
  suggested: string
  selected: string
  onSelect: (name: string) => void
}) {
  return (
    <div
      style={{
        border: `1px solid ${T.border}`,
        borderRadius: 8,
        overflow: "hidden",
      }}
    >
      <div
        style={{
          padding: "8px 12px",
          backgroundColor: T.card2,
          borderBottom: `1px solid ${T.border}`,
          display: "flex",
          alignItems: "center",
          gap: 8,
        }}
      >
        <svg
          width="12"
          height="12"
          viewBox="0 0 24 24"
          fill="none"
          stroke={T.primary}
          strokeWidth="2"
        >
          <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0118 0z" />
          <circle cx="12" cy="10" r="3" />
        </svg>
        <span style={{ fontSize: 11, fontWeight: 600, color: T.text }}>
          选择所属网格
        </span>
        {suggested && (
          <span style={{ fontSize: 10, color: T.accent, marginLeft: "auto" }}>
            AI推荐: {suggested}
          </span>
        )}
      </div>
      <div
        style={{
          position: "relative",
          height: 180,
          background: "var(--grad-page)",
        }}
      >
        <svg
          style={{
            position: "absolute",
            inset: 0,
            width: "100%",
            height: "100%",
            opacity: 0.12,
          }}
        >
          <defs>
            <pattern
              id="gmap"
              width="30"
              height="30"
              patternUnits="userSpaceOnUse"
            >
              <path
                d="M 30 0 L 0 0 0 30"
                fill="none"
                stroke="#2C68F5"
                strokeWidth="0.6"
              />
            </pattern>
          </defs>
          <rect width="100%" height="100%" fill="url(#gmap)" />
        </svg>
        {gridMapData.map((g) => {
          const isSel = selected === g.name
          const isSug = suggested === g.name
          return (
            <button
              key={g.id}
              onClick={() => onSelect(g.name)}
              style={{
                position: "absolute",
                left: `${g.x}%`,
                top: `${g.y}%`,
                transform: "translate(-50%,-50%)",
                background: "none",
                border: "none",
                cursor: "pointer",
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                gap: 2,
                padding: 0,
              }}
            >
              <div
                style={{
                  width: isSel ? 14 : 10,
                  height: isSel ? 14 : 10,
                  borderRadius: "50%",
                  backgroundColor: isSel
                    ? T.primary
                    : isSug
                      ? T.accent
                      : "rgba(110,129,151,0.5)",
                  border: isSel
                    ? `2px solid ${T.primary}`
                    : isSug
                      ? `2px solid ${T.accent}`
                      : "1.5px solid rgba(110,129,151,0.6)",
                  boxShadow: isSel ? `0 0 0 3px rgba(50,109,255,0.2)` : "none",
                  transition: "all 0.15s",
                }}
              />
              {(isSel || isSug) && (
                <div
                  style={{
                    fontSize: 9,
                    color: isSel ? T.primary : T.accent,
                    backgroundColor: "var(--glass-bg-strong)",
                    padding: "1px 4px",
                    borderRadius: 3,
                    whiteSpace: "nowrap",
                    fontWeight: 600,
                    boxShadow: "0 1px 3px rgba(0,0,0,0.1)",
                  }}
                >
                  {g.name.replace("网格", "")}
                </div>
              )}
            </button>
          )
        })}
      </div>
      <div
        style={{
          padding: "6px 10px",
          borderTop: `1px solid ${T.border}`,
          fontSize: 11,
          color: selected ? T.primary : T.textMuted,
          fontWeight: selected ? 500 : 400,
        }}
      >
        {selected || "点击地图选择网格"}
      </div>
    </div>
  )
}
const pendingVoidEvents: BatchEvent[] = [
  {
    id: "DC-2026-20565",
    type: "违规停放机动车",
    level: "一般",
    location: "朝阳门南小街3号楼前",
    time: "08-18 08:20",
    camera: "CAM-CYM-047",
    agentStatus:
      "网格员申请作废：责任主体判定错误 · 车主出示场内停车证，停放合规，无法按原定责处置",
    suggestedGrid: "北新桥街道网格",
    imgUrls: [eventImage("违规停放机动车", "during")],
    situation: { text: "正常作废审核", type: "normal" },
  },
  {
    id: "DC-2026-20566",
    type: "店外经营占道",
    level: "一般",
    location: "东四十条甲22号",
    time: "08-18 08:05",
    camera: "CAM-DST-031",
    agentStatus:
      "网格员申请作废：重复立案（已有主事件） · 同点位同批货物已由在办事件处置",
    suggestedGrid: "东四街道网格",
    imgUrls: [eventImage("店外经营占道", "during")],
    situation: { text: "正常作废审核", type: "normal" },
  },
  {
    id: "DC-2026-20567",
    type: "无证户外广告",
    level: "较重",
    location: "建国门外大街16号",
    time: "08-18 07:48",
    camera: "CAM-JGM-023",
    agentStatus:
      "网格员申请作废：责任主体判定错误 · 点位已取得临时宣传设施设置审批，非无证设置",
    suggestedGrid: "景山街道网格",
    hasRisk: true,
    imgUrls: [eventImage("无证户外广告", "during")],
    situation: { text: "正常作废审核", type: "normal" },
  },
]

// ─── Agent 处理池：六态对齐业务流程（Agent 监控全量事件，按业务状态分组）──────
// 状态与事件处理业务一一对应：等待立案→等待处置反馈→等待核查→等待外场核查→等待作废审核→持续监控
// 池内件数为演示数据（标注示例口径），不计入页签待办数，也不是人工待办
type PoolStateId =
  | "case"
  | "feedback"
  | "verify"
  | "inspection"
  | "void"
  | "watching"

interface PoolStateMeta {
  id: PoolStateId
  label: string
  count: number
  color: string
  rgb: string
  hint: string
  firstScreen: string
  // Agent 在该态承担的流程劳动（人不再自己推进流程）
  agentAction: string
  // 该态尚未完成、且只能由人承担的终局决定（AI 不替代最终责任）
  humanDecision: string
  riskNote?: string
}

const agentPoolStats: PoolStateMeta[] = [
  {
    id: "case",
    label: "等待立案",
    count: 38,
    color: T.primary,
    rgb: T.primaryRGB,
    hint: "AI 已完成识别与预审，等立案审核员确认立案（对应「待立案」队列）",
    firstScreen: "当前卡点、缺什么条件、候选责任网格与角色",
    agentAction: "查重比对、类型与描述预填、空间与责任候选匹配、生成立案草案",
    humanDecision: "是否立案、责任主体是否采纳 Agent 候选",
  },
  {
    id: "feedback",
    label: "等待处置反馈",
    count: 94,
    color: T.amber,
    rgb: T.amberRGB,
    hint: "已派给网格责任人，等待现场处置结果回传",
    firstScreen: "当前责任人、已等待多久、时限风险、下一触发条件",
    agentAction: "派单衔接、时限监测：人确认后由工作流执行正式派发与计时；Agent 衔接推进并解释时限风险，不自行派单、不另起计时。按客户配置提醒点提醒并标识超时（不改变事件状态）、归集外部反馈",
    humanDecision: "处置结果是否成立，是否发起外场核查",
    riskNote: "已超时 11 件 · 临近超时 2 件",
  },
  {
    id: "verify",
    label: "等待核查",
    count: 67,
    color: T.purple,
    rgb: T.purpleRGB,
    hint: "处置已完成，AI 复核中，等核查岗确认结论（对应「待核查」队列）",
    firstScreen: "AI 复核结论、处置前后对照、需人工确认的疑点",
    agentAction: "处置前后影像对照、生成核查结论草案、标记疑点",
    humanDecision: "核查结论是否成立：结案、退回重处或转外场核查",
  },
  {
    id: "inspection",
    label: "等待外场核查",
    count: 5,
    color: T.orange,
    rgb: T.orangeRGB,
    hint: "证据不足或需现场确认，已派监督员外场核查，等待反馈",
    firstScreen: "监督员、辖区匹配、已等待多久、需要的证据",
    agentAction: "整理外场核查要求、监督员回传后自动比对复核",
    humanDecision: "外场证据是否充分，是否确认闭环",
  },
  {
    id: "void",
    label: "等待作废审核",
    count: 9,
    color: T.red,
    rgb: T.redRGB,
    hint: "网格责任人现场反馈无法处置，已提交作废申请，等作废审核岗确认（对应「待作废审核」队列）",
    firstScreen: "作废申请原因、现场证据、申请人与其申请时间",
    agentAction: "归集申请理由与现场证据、生成作废审核清单",
    humanDecision: "是否同意作废：作废后流程终止并归档",
  },
  {
    id: "watching",
    label: "持续监控",
    count: 348,
    color: T.green,
    rgb: T.greenRGB,
    hint: "事件已终态，或进入规则要求的持续观察",
    firstScreen: "观察对象、监控规则、何种条件会形成后续动作",
    agentAction: "识别疑似复发，生成复发候选并回到全量识别审核",
    humanDecision: "复发候选是否成立，由全量识别审核决定",
  },
]

// 人机分工：Agent 拿走流程劳动，人保留治理责任判断（处理池只读呈现这条分界）
const AGENT_LABOR = [
  "查重与合并判断",
  "类型、描述预填",
  "空间与责任候选匹配",
  "证据包整理与前后对照",
  "时限监测与按配置提醒",
  "衔接外部反馈与外场",
  "持续监控与复发识别",
]

const HUMAN_HOLDS = [
  "是否立案",
  "责任主体确认",
  "是否派发",
  "是否外场核查",
  "责任确认与结案",
  "是否结束观察 / 争议接管",
]

// 本态 Agent 已备齐的交付物：人只在准备好的材料上做决定
const poolPrepared = (id: PoolStateId): string[] =>
  id === "case"
    ? [
        "查重结论",
        "类型与描述预填",
        "空间与责任候选",
        "证据包（发生中）",
        "风险提示",
        "可审查立案草案",
      ]
    : id === "feedback"
      ? ["派单与责任人记录", "发生中影像", "时限与催办规则", "下一触发条件"]
      : id === "verify"
        ? ["处置后影像", "AI 复核结论", "处置前后对照要点", "核查结论草案"]
        : id === "inspection"
          ? ["外场核查要求", "监督员回传影像", "证据充分性比对结论"]
          : id === "void"
            ? ["查重命中记录", "作废理由与证据", "申请人信息", "作废审核清单"]
            : ["结案留痕", "复发识别规则订阅", "观察期运行记录"]

interface PoolTrailStep {
  t: string
  actor: string
  text: string
}

interface PoolEvent {
  id: string
  state: PoolStateId
  type: string
  level: "严重" | "较重" | "一般"
  location: string
  grid: string
  time: string
  waitedH: number
  deadlineH: number
  risk: "overtime" | "near" | null
  blocker: string
  owner: string
  ownerRole: string
  nextTrigger: string
  needEvidence?: string
  monitorTarget?: string
  monitorRule?: string
  evidence: { during: string; after?: string }
  trail: PoolTrailStep[]
}

type PoolSeed = Omit<
  PoolEvent,
  "id" | "state" | "risk" | "evidence" | "trail"
>

const poolSeeds: Record<PoolStateId, PoolSeed[]> = {
  case: [
    {
      type: "违规户外广告",
      level: "一般",
      location: "建国门内大街8号",
      grid: "建国门街道-网格E02",
      time: "08-18 15:42",
      waitedH: 1.3,
      deadlineH: 8,
      blocker: "空间匹配命中两个相邻网格，责任主体待确认",
      owner: "待立案确认",
      ownerRole: "候选：街道值守岗 / 城管执法队",
      nextTrigger: "责任主体确认后，由工作流直接派发给责任人",
    },
    {
      type: "暴露垃圾",
      level: "一般",
      location: "东直门内大街212号",
      grid: "东直门街道-网格F05",
      time: "08-18 14:08",
      waitedH: 2.9,
      deadlineH: 8,
      blocker: "查重结果待人工确认（疑似与 DC-2026-20588 相近）",
      owner: "待立案确认",
      ownerRole: "候选：网格责任人",
      nextTrigger: "确认非重复上报后进入派发",
    },
    {
      type: "共享单车占道",
      level: "较重",
      location: "朝阳门南小街地铁口",
      grid: "朝阳门街道-网格C03",
      time: "08-18 12:35",
      waitedH: 4.4,
      deadlineH: 8,
      blocker: "处置力量排班未覆盖该点位，待立案人确认责任后派发",
      owner: "待立案确认",
      ownerRole: "候选：共享单车运维 / 街道值守岗",
      nextTrigger: "立案人确认责任后，由工作流直接派发给责任人",
    },
    {
      type: "店外经营占道",
      level: "一般",
      location: "和平里西街12号",
      grid: "和平里街道-网格H01",
      time: "08-18 11:20",
      waitedH: 5.7,
      deadlineH: 8,
      blocker: "事件等级为一般，立案确认后统一派发",
      owner: "待立案确认",
      ownerRole: "候选：城管执法队",
      nextTrigger: "立案确认后由工作流派发",
    },
    {
      type: "施工围挡破损",
      level: "严重",
      location: "北新桥三条18号",
      grid: "北新桥街道-网格B06",
      time: "08-18 09:15",
      waitedH: 7.8,
      deadlineH: 8,
      blocker: "严重等级已置顶，但施工方责任人信息缺失",
      owner: "待立案确认",
      ownerRole: "候选：施工方 / 住建专责",
      nextTrigger: "补齐责任人信息后即时派发",
    },
    {
      type: "道路遗撒",
      level: "一般",
      location: "安定门外大街46号",
      grid: "安定门街道-网格A04",
      time: "08-17 22:40",
      waitedH: 18.3,
      deadlineH: 8,
      blocker: "夜间事件，责任主体信息需次日核验",
      owner: "待立案确认",
      ownerRole: "候选：环卫作业队",
      nextTrigger: "转日核验后派发",
    },
  ],
  verify: [
    {
      type: "乱堆垃圾",
      level: "较重",
      location: "东直门内二条胡同入口",
      grid: "东直门街道-网格F03",
      time: "08-18 09:40",
      waitedH: 2.1,
      deadlineH: 12,
      blocker: "处置后图已回传，AI 复核置信度 0.68，整改效果待人工确认",
      owner: "待核查确认",
      ownerRole: "核查岗：立案审核 / 监督员",
      nextTrigger: "确认核查结论后结案；证据不足转外场核查",
    },
    {
      type: "占道经营",
      level: "一般",
      location: "东华门大街35号",
      grid: "东华门街道-网格A11",
      time: "08-18 10:15",
      waitedH: 1.4,
      deadlineH: 12,
      blocker: "处置后图与发生中图同机位比对通过，AI 判定整改完成，待人工复核",
      owner: "待核查确认",
      ownerRole: "核查岗：立案审核",
      nextTrigger: "核查人确认结案后归档，留存对照记录",
    },
    {
      type: "共享单车占道",
      level: "一般",
      location: "北新桥路口东北角",
      grid: "北新桥街道-网格B03",
      time: "08-18 08:50",
      waitedH: 3.2,
      deadlineH: 12,
      blocker: "清运已完成，AI 比对发现残留车辆，疑点待人工确认",
      owner: "待核查确认",
      ownerRole: "核查岗：监督员",
      nextTrigger: "确认残留即退回重处；无残留则结案",
    },
    {
      type: "无证户外广告",
      level: "较重",
      location: "建国门外大街16号",
      grid: "建国门街道-网格E04",
      time: "08-18 07:25",
      waitedH: 4.6,
      deadlineH: 12,
      blocker: "拆除后影像已回传，AI 无法确认是否拆除彻底，需人工判断",
      owner: "待核查确认",
      ownerRole: "核查岗：立案审核 / 监督员",
      nextTrigger: "人工判定后结案或转外场核查",
    },
  ],
  feedback: [
    {
      type: "违规施工扬尘",
      level: "严重",
      location: "朝阳门外大街工地",
      grid: "朝阳门街道-网格C07",
      time: "08-18 07:30",
      waitedH: 9.5,
      deadlineH: 24,
      blocker: "责任人已到场处置，处置后图尚未回传",
      owner: "张伟",
      ownerRole: "朝阳门街道网格责任人",
      nextTrigger: "处置后图回传后进入核查；超时按客户配置提醒点提醒",
    },
    {
      type: "乱堆垃圾",
      level: "较重",
      location: "东直门内二条胡同入口",
      grid: "东直门街道-网格F03",
      time: "08-18 08:12",
      waitedH: 8.8,
      deadlineH: 24,
      blocker: "首次处置被核查退回，等待重新处置",
      owner: "李建",
      ownerRole: "东直门街道网格责任人",
      nextTrigger: "重新上传处置后图后进入核查",
    },
    {
      type: "占道经营",
      level: "一般",
      location: "东华门大街35号",
      grid: "东华门街道-网格A11",
      time: "08-17 16:20",
      waitedH: 24.6,
      deadlineH: 24,
      blocker: "已处置，但处置说明缺整改依据，责任未闭环",
      owner: "王磊",
      ownerRole: "东华门街道网格责任人",
      nextTrigger: "补充整改说明；已超时，按客户配置提醒点提醒",
    },
    {
      type: "共享单车占道",
      level: "较重",
      location: "北新桥路口东北角",
      grid: "北新桥街道-网格B03",
      time: "08-17 19:05",
      waitedH: 21.9,
      deadlineH: 24,
      blocker: "运维方已清运，责任人尚未确认闭环",
      owner: "赵鹏",
      ownerRole: "北新桥街道网格责任人",
      nextTrigger: "责任人确认后进入核查",
    },
    {
      type: "装修废料堆放",
      level: "较重",
      location: "安定门内大街77号巷内",
      grid: "安定门街道-网格A07",
      time: "08-17 06:40",
      waitedH: 34.3,
      deadlineH: 24,
      blocker: "责任人两次未接单，已超时 10.3 小时",
      owner: "陈昊",
      ownerRole: "安定门街道网格责任人",
      nextTrigger: "超时按客户配置提醒点提醒并标识超时，必要时改派",
    },
    {
      type: "无证户外广告",
      level: "一般",
      location: "建国门外大街16号",
      grid: "建国门街道-网格E04",
      time: "08-17 21:30",
      waitedH: 19.5,
      deadlineH: 24,
      blocker: "已联系广告产权方，等待拆除排期",
      owner: "孙倩",
      ownerRole: "建国门街道网格责任人",
      nextTrigger: "拆除完成后上传处置后图",
    },
    {
      type: "违规停放机动车",
      level: "一般",
      location: "和平里北街3号",
      grid: "和平里街道-网格H05",
      time: "08-17 11:15",
      waitedH: 29.8,
      deadlineH: 24,
      blocker: "车主未联系上，现场处置停滞",
      owner: "周涛",
      ownerRole: "和平里街道网格责任人",
      nextTrigger: "超时按客户配置提醒点提醒并标识超时，转交交管协同处置",
    },
    {
      type: "暴露垃圾",
      level: "一般",
      location: "交道口南大街甲2号",
      grid: "交道口街道-网格D02",
      time: "08-18 13:05",
      waitedH: 3.9,
      deadlineH: 24,
      blocker: "责任人已到场，现场处置中",
      owner: "刘洋",
      ownerRole: "交道口街道网格责任人",
      nextTrigger: "处置完成后回传处置后图",
    },
  ],
  inspection: [
    {
      type: "违规施工扬尘",
      level: "严重",
      location: "朝阳门外大街工地",
      grid: "朝阳门街道-网格C07",
      time: "08-17 07:30",
      waitedH: 33.5,
      deadlineH: 24,
      blocker: "处置后图拍摄角度偏移，无法确认整改效果",
      owner: "赵磊",
      ownerRole: "朝阳门街道监督员（外场）",
      nextTrigger: "监督员回传同机位照片后由 Agent 复核",
      needEvidence: "需同机位处置后图 1 张，含围挡整体与裸土区域",
    },
    {
      type: "乱堆垃圾",
      level: "较重",
      location: "东直门内二条胡同入口",
      grid: "东直门街道-网格F03",
      time: "08-17 16:20",
      waitedH: 24.6,
      deadlineH: 24,
      blocker: "处置后有新堆放迹象，需实地确认是否为同一事件",
      owner: "孙立",
      ownerRole: "东直门街道监督员（外场）",
      nextTrigger: "核查结论回传后决定结案或新建事件",
      needEvidence: "需清理后全景与近景各 1 张",
    },
    {
      type: "共享单车占道",
      level: "一般",
      location: "朝阳门南小街地铁口",
      grid: "朝阳门街道-网格C03",
      time: "08-18 06:50",
      waitedH: 10.2,
      deadlineH: 24,
      blocker: "需确认清运范围是否覆盖人行道盲道",
      owner: "周敏",
      ownerRole: "朝阳门街道监督员（外场）",
      nextTrigger: "监督员反馈后由 Agent 复核结案",
      needEvidence: "需人行道与盲道同框照片",
    },
    {
      type: "施工围挡破损",
      level: "较重",
      location: "北新桥三条18号",
      grid: "北新桥街道-网格B06",
      time: "08-18 09:05",
      waitedH: 7.9,
      deadlineH: 24,
      blocker: "围挡已更换，需确认是否与备案样式一致",
      owner: "郑凯",
      ownerRole: "北新桥街道监督员（外场）",
      nextTrigger: "核查结论回传后结案",
      needEvidence: "需围挡整体照与破损点位近景",
    },
    {
      type: "店外经营占道",
      level: "一般",
      location: "东四北大街128号",
      grid: "东四街道-网格G02",
      time: "08-17 18:40",
      waitedH: 22.3,
      deadlineH: 24,
      blocker: "需确认店外摆放是否已全部收回店内",
      owner: "吴楠",
      ownerRole: "东四街道监督员（外场）",
      nextTrigger: "监督员反馈后由 Agent 复核结案",
      needEvidence: "需店门前完整范围照片",
    },
    {
      type: "道路遗撒",
      level: "一般",
      location: "安定门外大街46号",
      grid: "安定门街道-网格A04",
      time: "08-17 20:10",
      waitedH: 20.8,
      deadlineH: 24,
      blocker: "需确认路面遗撒是否清扫干净，含边沟",
      owner: "何静",
      ownerRole: "安定门街道监督员（外场）",
      nextTrigger: "监督员回传后由核查人确认结论",
      needEvidence: "需路面全景与边沟近景",
    },
    {
      type: "废弃家具堆放",
      level: "一般",
      location: "景山前街9号",
      grid: "景山街道-网格J01",
      time: "08-18 10:30",
      waitedH: 6.5,
      deadlineH: 24,
      blocker: "需确认家具已清运离场、地面无残留",
      owner: "马超",
      ownerRole: "景山街道监督员（外场）",
      nextTrigger: "监督员回传后由核查人确认结论",
      needEvidence: "需清运后地面照片",
    },
  ],
  void: [
    {
      type: "违规停放机动车",
      level: "一般",
      location: "朝阳门南小街3号楼前",
      grid: "朝阳门街道-网格C04",
      time: "08-18 09:05",
      waitedH: 1.8,
      deadlineH: 12,
      blocker:
        "责任人现场反馈无法处置：该地块产权方不在本辖区，责任主体判定错误",
      owner: "李建国",
      ownerRole: "网格责任人 · 已提交作废申请",
      nextTrigger: "作废审核批准后流程终止并归档；驳回则回到待处置继续派发",
    },
    {
      type: "店外经营占道",
      level: "一般",
      location: "东四十条甲22号",
      grid: "东四街道-网格D05",
      time: "08-18 08:20",
      waitedH: 2.9,
      deadlineH: 12,
      blocker:
        "责任人现场反馈无法处置：同点位同批货物已由在办事件处置（重复立案（已有主事件））",
      owner: "李建国",
      ownerRole: "网格责任人 · 已提交作废申请",
      nextTrigger: "作废审核批准后流程终止并归档；驳回则回到待处置继续派发",
    },
  ],
  watching: [
    {
      type: "占道经营",
      level: "一般",
      location: "东四北大街128号",
      grid: "东四街道-网格G02",
      time: "08-15 10:20",
      waitedH: 74,
      deadlineH: 0,
      blocker: "监控中：同一店铺每周三、周五出摊",
      owner: "—",
      ownerRole: "无人工责任主体（Agent 自动监控）",
      nextTrigger: "规则命中后生成候选，进入全量识别重新审核",
      monitorTarget: "东四北大街128号店外经营点位",
      monitorRule: "同点位 7 日内再次识别到店外经营即触发回访",
    },
    {
      type: "乱堆垃圾",
      level: "一般",
      location: "交道口南大街甲2号",
      grid: "交道口街道-网格D02",
      time: "08-15 08:05",
      waitedH: 77,
      deadlineH: 0,
      blocker: "监控中：楼道口堆物清零后每周复发",
      owner: "—",
      ownerRole: "无人工责任主体（Agent 自动监控）",
      nextTrigger: "3 日内复发即生成候选，进入全量识别重新审核",
      monitorTarget: "交道口南大街甲2号楼道口",
      monitorRule: "同点位 3 日内再次识别到堆物即触发回访",
    },
    {
      type: "共享单车占道",
      level: "一般",
      location: "朝阳门南小街地铁口",
      grid: "朝阳门街道-网格C03",
      time: "08-14 18:30",
      waitedH: 90,
      deadlineH: 0,
      blocker: "监控中：早晚高峰潮汐性堆积",
      owner: "—",
      ownerRole: "无人工责任主体（Agent 自动监控）",
      nextTrigger: "早高峰命中即通知运维清运",
      monitorTarget: "朝阳门南小街地铁口 A 口外",
      monitorRule: "工作日 8:00-9:00 识别到堆积即触发回访",
    },
    {
      type: "违规户外广告",
      level: "一般",
      location: "建国门内大街8号",
      grid: "建国门街道-网格E02",
      time: "08-16 09:40",
      waitedH: 55,
      deadlineH: 0,
      blocker: "监控中：已拆除点位是否存在重挂",
      owner: "—",
      ownerRole: "无人工责任主体（Agent 自动监控）",
      nextTrigger: "识别到同类广告即生成候选，进入全量识别重新审核",
      monitorTarget: "建国门内大街8号外墙",
      monitorRule: "同点位出现同类户外广告即触发回访",
    },
    {
      type: "施工围挡破损",
      level: "较重",
      location: "北新桥三条18号",
      grid: "北新桥街道-网格B06",
      time: "08-16 14:15",
      waitedH: 47,
      deadlineH: 0,
      blocker: "监控中：围挡整改后是否再次破损",
      owner: "—",
      ownerRole: "无人工责任主体（Agent 自动监控）",
      nextTrigger: "再次破损即生成候选，进入全量识别重新审核",
      monitorTarget: "北新桥三条18号施工围挡",
      monitorRule: "识别到围挡再次破损即触发派发",
    },
    {
      type: "暴露垃圾",
      level: "一般",
      location: "东直门内大街212号",
      grid: "东直门街道-网格F05",
      time: "08-15 21:10",
      waitedH: 68,
      deadlineH: 0,
      blocker: "监控中：夜间固定投放点位",
      owner: "—",
      ownerRole: "无人工责任主体（Agent 自动监控）",
      nextTrigger: "连续命中即转定点值守",
      monitorTarget: "东直门内大街212号门前",
      monitorRule: "连续 2 日出现暴露垃圾即触发回访",
    },
    {
      type: "道路遗撒",
      level: "较重",
      location: "安定门东大街58号",
      grid: "安定门街道-网格B07",
      time: "08-18 07:45",
      waitedH: 3.6,
      deadlineH: 0,
      blocker: "疑似复发，已生成候选，等待全量识别重新审核",
      owner: "—",
      ownerRole: "承接人：全量识别审核",
      nextTrigger: "全量识别重新审核：判定成立则新立案，不成立则维持观察",
      monitorTarget: "安定门东大街58号路面",
      monitorRule: "与已结案事件同点位同类再次识别即生成候选",
    },
  ],
}

const poolTrails: Record<
  PoolStateId,
  { dh: number; actor: string; text: string }[]
> = {
  case: [
    { dh: 0, actor: "Agent", text: "完成查重、空间匹配与取证，生成立案草案并推荐责任候选" },
    { dh: 0.3, actor: "Agent", text: "识别到定责疑点，标记待人工确认后立案" },
    { dh: 1, actor: "系统", text: "等待立案审核确认，超时按规则提醒立案审核岗" },
  ],
  feedback: [
    { dh: 0, actor: "系统", text: "立案人确认责任后，工作流将任务派发至网格责任人，附发生中图与定位" },
    { dh: 0.4, actor: "网格责任人", text: "已接收任务并到场，现场处置中" },
    { dh: 1.2, actor: "Agent", text: "等待处置后图回传，按客户配置提醒点提醒" },
  ],
  verify: [
    { dh: 0, actor: "网格责任人", text: "提交处置反馈，上传处置后图" },
    { dh: 0.3, actor: "Agent", text: "AI 复核生成核查结论草案，标记需人工确认的疑点" },
    { dh: 1, actor: "系统", text: "等待核查结论确认，超时按规则提醒核查岗" },
  ],
  inspection: [
    { dh: 0, actor: "网格责任人", text: "提交处置反馈，上传处置后图" },
    { dh: 0.5, actor: "Agent", text: "复核比对发现证据不足，建议外场核查" },
    { dh: 1.5, actor: "Agent", text: "已派发监督员外场核查，等待回传同机位照片" },
  ],
  void: [
    { dh: 0, actor: "网格责任人", text: "现场反馈无法处置，提交作废申请" },
    { dh: 0.2, actor: "系统", text: "作废申请转入待作废审核，附现场证据与申请原因" },
    { dh: 1, actor: "系统", text: "等待作废审核确认，超时按规则提醒作废审核岗" },
  ],
  watching: [
    { dh: 0, actor: "Agent", text: "事件已结案，按规则进入持续观察" },
    { dh: 6, actor: "系统", text: "已订阅同点位复发识别规则，命中将生成候选并进入全量识别重新审核" },
    { dh: 30, actor: "Agent", text: "观察期内未命中复发条件，继续监控" },
  ],
}

// 处理池为按需追溯视图：列表默认加载最近更新的事件，可用搜索与筛选定位
const POOL_LIST_LIMIT = 6

// 池内六态 → 对应的人工办理队列（处理池只做去向指引，写操作一律在待办队列）
// 等待处置反馈 / 等待外场核查：还在等现场反馈，未到人工处理环节，不展示办理去向
const POOL_DISPATCH: Record<
  PoolStateId,
  { tab: "case" | "inspect" | "void"; label: string } | null
> = {
  // 等待立案：立案与定责在「待立案」队列完成
  case: { tab: "case", label: "去办理" },
  feedback: null,
  // 等待核查：结论确认在「待核查」队列完成
  verify: { tab: "inspect", label: "去办理" },
  inspection: null,
  // 等待作废审核：作废确认在「待作废审核」队列完成
  void: { tab: "void", label: "去办理" },
  // 持续监控：本态无人工办理入口，由 Agent 盯复发
  watching: null,
}

// 无办理去向时的展示文案：等反馈的态说明 Agent 在盯，观察态说明无人工入口
const poolHoldLabel = (id: PoolStateId) =>
  id === "watching" ? "无人工入口" : "Agent 盯反馈中"

// Agent 依据已完成的流程劳动给出的建议动作（只作草案，采纳与否由人决定）
const poolSuggestion = (e: PoolEvent): string => {
  if (e.state === "case")
    return `建议确认立案并采纳候选责任方（${e.ownerRole}）；立案人确认责任后，由工作流直接派发给责任人`
  if (e.state === "feedback")
    return "暂无需人工处理：Agent 盯处置反馈与时限，按客户配置提醒点提醒并标识超时；不改变事件状态"
  if (e.state === "verify")
    return "建议核对处置前后影像与 AI 复核疑点；确认即结案，证据不足转外场核查"
  if (e.state === "inspection")
    return "暂无需人工处理：Agent 盯监督员外场进度，证据回传后自动比对并转入待核查"
  if (e.state === "void")
    return "建议核对申请依据与材料；是否批准作废由有权审核人决定。"
  return "建议维持观察；命中复发条件会生成候选并进入全量识别重新审核"
}

const poolDayShift = (ts: string, hours: number) => {
  const [d, hm] = ts.split(" ")
  const [mm, dd] = d.split("-").map(Number)
  const [h, mi] = hm.split(":").map(Number)
  const base = 17
  const mins =
    (dd - base) * 1440 + h * 60 + mi + Math.round(hours * 60)
  const day = base + Math.floor(mins / 1440)
  const rest = ((mins % 1440) + 1440) % 1440
  return `${String(mm).padStart(2, "0")}-${String(day).padStart(2, "0")} ${String(
    Math.floor(rest / 60),
  ).padStart(2, "0")}:${String(rest % 60).padStart(2, "0")}`
}

const poolTimeKey = (ts: string) => {
  const [d, hm] = ts.split(" ")
  const [mm, dd] = d.split("-").map(Number)
  const [h, mi] = hm.split(":").map(Number)
  return mm * 1000000 + dd * 10000 + h * 100 + mi
}

const POOL_ID_BASE: Record<PoolStateId, number> = {
  case: 20600,
  feedback: 20640,
  verify: 20680,
  inspection: 20700,
  void: 20710,
  watching: 20760,
}

function buildPoolEvents(): PoolEvent[] {
  const out: PoolEvent[] = []
  agentPoolStats.forEach((st) => {
    poolSeeds[st.id].forEach((s, i) => {
      // 时限从派发成功开始计算：等待立案（立案阶段）与持续监控没有时限，不标已超时/临近超时
      const noDeadline = st.id === "watching" || st.id === "case"
      const overtime = !noDeadline && s.deadlineH > 0 && s.waitedH >= s.deadlineH
      out.push({
        ...s,
        id: `DC-2026-${POOL_ID_BASE[st.id] + i}`,
        state: st.id,
        risk:
          noDeadline
            ? null
            : overtime
              ? "overtime"
              : s.waitedH >= s.deadlineH * 0.8
                ? "near"
                : null,
        evidence: {
          during: eventImage(s.type, "during"),
          after: st.id === "case" ? undefined : eventImage(s.type, "after"),
        },
        trail: poolTrails[st.id].map((step) => ({
          t: poolDayShift(s.time, step.dh),
          actor: step.actor,
          text: step.text,
        })),
      })
    })
  })
  return out
}

/** Agent 建议（按事件传入建议与依据；正式决定由人确认） */
function AgentJudgment({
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

function CaseDecisionPage({
  event,
  onBack,
}: {
  event: BatchEvent
  onBack: () => void
}) {
  // 「当前情况」驱动详情动作（MD《AI实时治理》§3）：
  // 自然消散 → Agent 给出前后对比，立案人确认后结案归档；
  // 未能匹配网格 → 派发不可用，改点/定网格后可用。
  // 重复上报不再在这里处理：查重命中主事件的回全量识别判无效（NL-02，关联主事件编号）。
  const [submitted, setSubmitted] = useState<
    null | "dispatch" | "dissipate" | "noCase"
  >(null)
  const [selectedGrid, setSelectedGrid] = useState(event.suggestedGrid || "")
  const [editLevel, setEditLevel] = useState(event.level)
  const [editLocation, setEditLocation] = useState(event.location)
  const [dissipateReason, setDissipateReason] = useState("")
  const [noCaseOpen, setNoCaseOpen] = useState(false)
  const [noCaseReason, setNoCaseReason] = useState("")
  const sitType = event.situation.type
  const sitText = event.situation.text
  const isDissipateSit = sitType === "readonly"
  const isNoGridSit = sitText === "未能匹配网格"
  const gridMoved = selectedGrid !== (event.suggestedGrid || "")
  if (submitted)
    return (
      <div
        style={{
          flex: 1,
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          gap: 16,
          backgroundColor: T.bg,
        }}
      >
        <div
          style={{
            width: 52,
            height: 52,
            borderRadius: "50%",
            backgroundColor: "rgba(53,185,133,0.1)",
            border: `2px solid ${T.green}`,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <svg
            width="24"
            height="24"
            viewBox="0 0 24 24"
            fill="none"
            stroke={T.green}
            strokeWidth="2.5"
          >
            <polyline points="20 6 9 17 4 12" />
          </svg>
        </div>
        <div style={{ textAlign: "center" }}>
          <div
            style={{
              fontSize: 15,
              fontWeight: 600,
              color: T.green,
              marginBottom: 6,
            }}
          >
            {submitted === "dissipate"
              ? "已记录自然消散结案"
              : submitted === "noCase"
                ? "已记录无需立案"
                : "已确认立案并派发"}
          </div>
          <div style={{ fontSize: 12, color: T.textMuted }}>
            {submitted === "dissipate"
              ? `已记录自然消散结案，事件已归档。`
              : submitted === "noCase"
                ? `已记录无需立案，事件归档至事件档案（状态：无需立案）。不派发、不计处置时限。`
                : `立案信息和责任已确认，工作流已派发给责任人（${selectedGrid} · 责任人：李建国）。`}
          </div>
        </div>
        <button
          onClick={onBack}
          style={{
            padding: "8px 24px",
            backgroundColor: T.primary,
            color: T.cardSolid,
            border: "none",
            borderRadius: 6,
            cursor: "pointer",
            fontSize: 13,
            fontWeight: 500,
          }}
        >
          返回工作列表
        </button>
      </div>
    )
  return (
    <div
      style={{
        flex: 1,
        display: "flex",
        flexDirection: "column",
        overflow: "hidden",
        backgroundColor: T.bg,
      }}
    >
      <div
        style={{
          padding: "10px 16px",
          borderBottom: `1px solid ${T.border}`,
          backgroundColor: T.card,
          display: "flex",
          alignItems: "center",
          gap: 12,
          flexShrink: 0,
          boxShadow: T.shadow,
        }}
      >
        <button
          onClick={onBack}
          style={{
            background: "none",
            border: "none",
            cursor: "pointer",
            color: T.textMuted,
            fontSize: 12,
          }}
        >
          ← 返回
        </button>
        <span style={{ fontFamily: T.mono, fontSize: 12, color: T.primary }}>
          #{event.id}
        </span>
        <span style={{ fontSize: 12, color: T.text, fontWeight: 500 }}>
          {event.type}
        </span>
        <span
          style={{
            fontSize: 10,
            padding: "2px 7px",
            borderRadius: 4,
            backgroundColor:
              event.level === "严重"
                ? "rgba(228,94,88,0.08)"
                : event.level === "较重"
                  ? "rgba(255,122,66,0.08)"
                  : "rgba(50,109,255,0.08)",
            color:
              event.level === "严重"
                ? T.red
                : event.level === "较重"
                  ? T.amber
                  : T.primary,
          }}
        >
          {event.level}
        </span>
        <span style={{ marginLeft: "auto", fontSize: 11, color: T.textMuted }}>
          待立案 · 第 2 / 10 件
        </span>
      </div>
      <div
        style={{
          flex: 1,
          display: "grid",
          gridTemplateColumns: "1fr 340px",
          maxWidth: 1180,
          margin: "0 auto",
          width: "100%",
          overflow: "hidden",
          gap: 12,
          padding: 12,
          minHeight: 0,
        }}
      >
        <div
          style={{
            overflow: "auto",
            display: "flex",
            flexDirection: "column",
            gap: 12,
          }}
        >
          <Card style={{ padding: 12 }}>
            <SectionLabel>发现事实与标准</SectionLabel>
            <ImageGallery urls={event.imgUrls} compact />
            <div
              style={{
                marginTop: 10,
                padding: "8px 10px",
                border: `1px dashed ${T.border}`,
                borderRadius: 7,
                fontSize: 11,
                color: T.textMuted,
                lineHeight: 1.7,
              }}
            >
              立案标准（示例）：{event.type} · 现场状态清晰、位置与责任可确认。
              <br />
              证据要求（示例）：发现前 / 发生中影像，可定位坐标。
            </div>
          </Card>
          <Card style={{ padding: 14 }}>
            <AgentJudgment
              suggestion={
                isDissipateSit
                  ? "建议按自然消散结案"
                  : `建议立案并派发至${event.suggestedGrid || "候选网格"}`
              }
              basis={
                isDissipateSit
                  ? [
                      {
                        text: "前后画面已对比：现场违规状态已消散（Agent 判定置信度 0.91）",
                      },
                      { text: "未发现同点位新发同类事件，无同位置存续事件" },
                      { text: "已排除光线 / 遮挡导致的误判消散" },
                    ]
                  : [
                      {
                        text: "相机帧清晰识别到3辆机动车违停，置信度 94%",
                      },
                      {
                        text: `事件点坐标已匹配至${event.suggestedGrid || "候选网格"}（精度 ±5m）`,
                      },
                      { text: "查重结果：无同位置存续事件" },
                      {
                        text: "相机视角较远，车牌不可读，需人工判断",
                        warn: true,
                      },
                    ]
              }
            />
          </Card>
          <Card style={{ padding: 14 }}>
            <SectionLabel>由你确认立案信息与责任</SectionLabel>
            <GridMap
              suggested={event.suggestedGrid || ""}
              selected={selectedGrid}
              onSelect={setSelectedGrid}
            />
            {/* 问题类型 — 只读 */}
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: 12,
                padding: "9px 0",
                borderBottom: `1px solid ${T.border}`,
              }}
            >
              <span
                style={{
                  fontSize: 11,
                  color: T.textMuted,
                  width: 80,
                  flexShrink: 0,
                }}
              >
                问题类型
              </span>
              <span style={{ flex: 1, fontSize: 12, color: T.text }}>
                {event.type}
              </span>
              <span
                style={{
                  fontSize: 10,
                  padding: "1px 6px",
                  borderRadius: 3,
                  backgroundColor: "rgba(50,109,255,0.07)",
                  color: T.primary,
                }}
              >
                建议值 · 待确认
              </span>
            </div>
            {/* 事件等级 — 可编辑下拉 */}
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: 12,
                padding: "9px 0",
                borderBottom: `1px solid ${T.border}`,
              }}
            >
              <span
                style={{
                  fontSize: 11,
                  color: T.textMuted,
                  width: 80,
                  flexShrink: 0,
                }}
              >
                事件等级
              </span>
              <select
                value={editLevel}
                onChange={(e) =>
                  setEditLevel(e.target.value as typeof editLevel)
                }
                style={{
                  flex: 1,
                  padding: "4px 8px",
                  border: `1px solid ${
                    editLevel !== event.level ? T.amber : T.border
                  }`,
                  borderRadius: 5,
                  fontSize: 12,
                  color: T.text,
                  backgroundColor: T.card,
                  cursor: "pointer",
                  outline: "none",
                }}
              >
                <option value="严重">严重</option>
                <option value="较重">较重</option>
                <option value="一般">一般</option>
              </select>
              <span
                style={{
                  fontSize: 10,
                  padding: "1px 6px",
                  borderRadius: 3,
                  backgroundColor:
                    editLevel !== event.level
                      ? "rgba(255,122,66,0.08)"
                      : "rgba(50,109,255,0.07)",
                  color: editLevel !== event.level ? T.amber : T.primary,
                }}
              >
                {editLevel !== event.level ? "已修改" : "建议值 · 待确认"}
              </span>
            </div>
            {/* 位置描述 — 可编辑输入 */}
            <div
              style={{
                display: "flex",
                alignItems: "flex-start",
                gap: 12,
                padding: "9px 0",
                borderBottom: `1px solid ${T.border}`,
              }}
            >
              <span
                style={{
                  fontSize: 11,
                  color: T.textMuted,
                  width: 80,
                  flexShrink: 0,
                  paddingTop: 4,
                }}
              >
                位置描述
              </span>
              <input
                value={editLocation}
                onChange={(e) => setEditLocation(e.target.value)}
                style={{
                  flex: 1,
                  padding: "4px 8px",
                  border: `1px solid ${
                    editLocation !== event.location ? T.amber : T.border
                  }`,
                  borderRadius: 5,
                  fontSize: 12,
                  color: T.text,
                  backgroundColor: T.card,
                  outline: "none",
                }}
              />
              <span
                style={{
                  fontSize: 10,
                  padding: "1px 6px",
                  borderRadius: 3,
                  backgroundColor:
                    editLocation !== event.location
                      ? "rgba(255,122,66,0.08)"
                      : "rgba(50,109,255,0.07)",
                  color: editLocation !== event.location ? T.amber : T.primary,
                  flexShrink: 0,
                  marginTop: 4,
                }}
              >
                {editLocation !== event.location ? "已修改" : "建议值 · 待确认"}
              </span>
            </div>
            {/* 所属网格 — 由地图联动 */}
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: 12,
                padding: "9px 0",
                borderBottom: `1px solid ${T.border}`,
              }}
            >
              <span
                style={{
                  fontSize: 11,
                  color: T.textMuted,
                  width: 80,
                  flexShrink: 0,
                }}
              >
                所属网格
              </span>
              <span
                style={{
                  flex: 1,
                  fontSize: 12,
                  color: selectedGrid ? T.text : T.textMuted,
                }}
              >
                {selectedGrid || "请在上方地图选择"}
              </span>
              <span
                style={{
                  fontSize: 10,
                  padding: "1px 6px",
                  borderRadius: 3,
                  backgroundColor:
                    selectedGrid !== event.suggestedGrid
                      ? "rgba(255,122,66,0.08)"
                      : "rgba(50,109,255,0.07)",
                  color:
                    selectedGrid !== event.suggestedGrid ? T.amber : T.primary,
                }}
              >
                {selectedGrid !== event.suggestedGrid
                  ? "已手动修改"
                  : "建议值 · 待确认"}
              </span>
            </div>
            {/* 网格责任人 */}
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: 12,
                padding: "9px 0",
              }}
            >
              <span
                style={{
                  fontSize: 11,
                  color: T.textMuted,
                  width: 80,
                  flexShrink: 0,
                }}
              >
                网格责任人
              </span>
              <span style={{ flex: 1, fontSize: 12, color: T.text }}>
                李建国
              </span>
              <span
                style={{
                  fontSize: 10,
                  padding: "1px 6px",
                  borderRadius: 3,
                  backgroundColor: "rgba(255,122,66,0.08)",
                  color: T.amber,
                }}
              >
                待确认
              </span>
            </div>
          </Card>
        </div>
        <Card
          style={{
            display: "flex",
            flexDirection: "column",
            overflow: "auto",
            padding: 16,
          }}
        >
          {isDissipateSit ? (
            <div
              style={{
                padding: 12,
                border: `1px solid ${T.border}`,
                borderRadius: 8,
                backgroundColor: T.card2,
                marginBottom: 12,
              }}
            >
              <div
                style={{
                  fontSize: 12,
                  fontWeight: 700,
                  color: T.text,
                  marginBottom: 5,
                }}
              >
                现场画面已消散
              </div>
              <div style={{ display: "flex", gap: 8, marginBottom: 8 }}>
                {[
                  { label: `发现时 · ${event.time}`, src: eventImage(event.type, "during") },
                  { label: "当前 · 已消散", src: eventImage(event.type, "after") },
                ].map((im) => (
                  <div key={im.label} style={{ flex: 1, minWidth: 0 }}>
                    <img
                      src={im.src}
                      alt={im.label}
                      style={{
                        width: "100%",
                        height: 88,
                        objectFit: "cover",
                        borderRadius: 6,
                        border: `1px solid ${T.border}`,
                        display: "block",
                      }}
                    />
                    <div style={{ fontSize: 10, color: T.textMuted, marginTop: 4, textAlign: "center" }}>
                      {im.label}
                    </div>
                  </div>
                ))}
              </div>
              <div style={{ fontSize: 11, color: T.textMuted, lineHeight: 1.6, marginBottom: 8 }}>
                前后画面已对比：现场违规状态已自然消散。是否按自然消散结案由你确认，确认后事件归档至事件档案。
              </div>
              <textarea
                value={dissipateReason}
                onChange={(e) => setDissipateReason(e.target.value)}
                placeholder="请填写结案理由（必填）…"
                rows={2}
                style={{
                  width: "100%",
                  boxSizing: "border-box",
                  padding: "8px 10px",
                  backgroundColor: T.card,
                  border: `1px solid ${T.border}`,
                  borderRadius: 6,
                  color: T.text,
                  fontSize: 12,
                  resize: "none",
                  fontFamily: "inherit",
                  outline: "none",
                  marginBottom: 8,
                }}
              />
              <button
                onClick={() => setSubmitted("dissipate")}
                disabled={!dissipateReason.trim()}
                style={{
                  width: "100%",
                  padding: 10,
                  backgroundColor: dissipateReason.trim() ? T.green : T.border,
                  color: T.cardSolid,
                  border: "none",
                  borderRadius: 6,
                  cursor: dissipateReason.trim() ? "pointer" : "not-allowed",
                  fontSize: 13,
                  fontWeight: 600,
                }}
              >
                确认自然消散并结案
              </button>
            </div>
          ) : (
            <div
              style={{
                padding: 12,
                border: `1px solid ${T.border}`,
                borderRadius: 8,
                backgroundColor: T.card2,
                marginBottom: 12,
              }}
            >
              <div
                style={{
                  fontSize: 12,
                  fontWeight: 500,
                  color: T.text,
                  marginBottom: 5,
                }}
              >
                这是否属于需要立案的城市治理事件？
              </div>
              <div style={{ fontSize: 11, color: T.textMuted, lineHeight: 1.6 }}>
                若是，请确认字段后立案并派发。
              </div>
            </div>
          )}
          {!isDissipateSit && !noCaseOpen && (
            <textarea
              style={{
                width: "100%",
                padding: "8px 10px",
                backgroundColor: T.card2,
                border: `1px solid ${T.border}`,
                borderRadius: 6,
                color: T.text,
                fontSize: 12,
                resize: "none",
                height: 70,
                fontFamily: "inherit",
                marginBottom: 12,
                boxSizing: "border-box",
              }}
              placeholder="添加说明或备注..."
            />
          )}
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              gap: 8,
              marginTop: "auto",
            }}
          >
            {isDissipateSit ? (
              <button
                onClick={() => setSubmitted("dispatch")}
                disabled={!selectedGrid}
                style={{
                  width: "100%",
                  padding: 11,
                  backgroundColor: selectedGrid ? T.primary : T.border,
                  color: T.cardSolid,
                  border: "none",
                  borderRadius: 6,
                  cursor: selectedGrid ? "pointer" : "not-allowed",
                  fontSize: 13,
                  fontWeight: 600,
                }}
              >
                不认可，继续立案派发
              </button>
            ) : noCaseOpen ? (
              <>
                <textarea
                  value={noCaseReason}
                  onChange={(e) => setNoCaseReason(e.target.value)}
                  placeholder="请填写无需立案理由（必填）…"
                  rows={3}
                  autoFocus
                  style={{
                    width: "100%",
                    boxSizing: "border-box",
                    padding: "8px 10px",
                    backgroundColor: T.card,
                    border: `1px solid ${T.border}`,
                    borderRadius: 6,
                    color: T.text,
                    fontSize: 12,
                    resize: "none",
                    fontFamily: "inherit",
                    outline: "none",
                  }}
                />
                <button
                  onClick={() => noCaseReason.trim() && setSubmitted("noCase")}
                  disabled={!noCaseReason.trim()}
                  style={{
                    width: "100%",
                    padding: 11,
                    backgroundColor: noCaseReason.trim() ? T.amber : T.border,
                    color: T.cardSolid,
                    border: "none",
                    borderRadius: 6,
                    cursor: noCaseReason.trim() ? "pointer" : "not-allowed",
                    fontSize: 13,
                    fontWeight: 600,
                  }}
                >
                  确认无需立案
                </button>
                <button
                  onClick={() => {
                    setNoCaseOpen(false)
                    setNoCaseReason("")
                  }}
                  style={{
                    width: "100%",
                    padding: 10,
                    backgroundColor: "transparent",
                    color: T.textMuted,
                    border: `1px solid ${T.border}`,
                    borderRadius: 6,
                    cursor: "pointer",
                    fontSize: 13,
                  }}
                >
                  取消
                </button>
              </>
            ) : (
              <>
                {isNoGridSit && !gridMoved && (
                  <div
                    style={{
                      fontSize: 11,
                      color: T.amber,
                      lineHeight: 1.6,
                      padding: "0 2px",
                    }}
                  >
                    未能匹配网格：坐标未落入辖区网格（或落在网格边界上）。请先在左侧地图改点或定网格，再派发。
                  </div>
                )}
                <button
                  onClick={() => setSubmitted("dispatch")}
                  disabled={!selectedGrid || (isNoGridSit && !gridMoved)}
                  style={{
                    width: "100%",
                    padding: 11,
                    backgroundColor:
                      selectedGrid && !(isNoGridSit && !gridMoved)
                        ? T.primary
                        : T.border,
                    color: T.cardSolid,
                    border: "none",
                    borderRadius: 6,
                    cursor:
                      selectedGrid && !(isNoGridSit && !gridMoved)
                        ? "pointer"
                        : "not-allowed",
                    fontSize: 13,
                    fontWeight: 600,
                  }}
                >
                  确认立案并派发
                </button>
                <button
                  onClick={() => setNoCaseOpen(true)}
                  style={{
                    width: "100%",
                    padding: 10,
                    backgroundColor: "transparent",
                    color: T.amber,
                    border: "1px solid rgba(255,122,66,0.35)",
                    borderRadius: 6,
                    cursor: "pointer",
                    fontSize: 13,
                  }}
                >
                  无需立案
                </button>
              </>
            )}
          </div>
        </Card>
      </div>
    </div>
  )
}

// AI 识别框在各类型事件图片中的大致位置（百分比）
const AI_BOX_MAP: Record<string, { x: number; y: number; w: number; h: number }> = {
  work: { x: 20, y: 36, w: 54, h: 38 },
  bike: { x: 48, y: 30, w: 40, h: 42 },
  trash: { x: 20, y: 44, w: 42, h: 34 },
  furniture: { x: 16, y: 40, w: 38, h: 34 },
  stall: { x: 24, y: 46, w: 48, h: 36 },
  nonmotor: { x: 26, y: 44, w: 44, h: 32 },
}

function eventPrefixOf(type: string) {
  const t = type.toLowerCase()
  if (t.includes("施工") || t.includes("建筑")) return "work"
  if (t.includes("单车")) return "bike"
  if (t.includes("垃圾") || t.includes("杂物")) return "trash"
  if (t.includes("弃物") || t.includes("堆物") || t.includes("家具")) return "furniture"
  if (
    t.includes("占道") ||
    t.includes("游摊") ||
    t.includes("小贩") ||
    t.includes("无照") ||
    t.includes("广告") ||
    t.includes("店外")
  )
    return "stall"
  if (t.includes("机动车")) return "nonmotor"
  return "work"
}

// 对照放大层 — 不跳页、不打断审核流程的浮层组件
function CompareLayer({
  mode,
  leftUrl,
  rightUrls = [],
  rightLabels = [],
  rightTitle,
  initialRightIdx = 0,
  overlayBottomUrl,
  overlayTopUrl,
  aiBox,
  onClose,
}: {
  mode: "side" | "overlay"
  leftUrl?: string
  rightUrls?: string[]
  rightLabels?: string[]
  /** 对照源当前档位名（处置后 / 核查），用于浮层标题 */
  rightTitle?: string
  initialRightIdx?: number
  overlayBottomUrl?: string
  overlayTopUrl?: string
  aiBox?: { x: number; y: number; w: number; h: number }
  onClose: () => void
}) {
  // Esc 关闭
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose()
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [onClose])

  // 右侧图片索引（关闭后再打开保持上次位置，per spec 4.2）
  const [rightIdx, setRightIdx] = useState(initialRightIdx)
  // 左右独立缩放
  const [zoomL, setZoomL] = useState(1)
  const [zoomR, setZoomR] = useState(1)
  // 叠图分割线位置
  const [divider, setDivider] = useState(50)
  const overlayRef = useRef<HTMLDivElement>(null)
  const draggingRef = useRef(false)

  const selectRight = (i: number) => {
    setRightIdx(i)
    setZoomR(1)
  }

  const updateDividerFromEvent = (e: React.PointerEvent) => {
    if (!overlayRef.current) return
    const rect = overlayRef.current.getBoundingClientRect()
    const pct = ((e.clientX - rect.left) / rect.width) * 100
    setDivider(Math.max(8, Math.min(92, pct)))
  }

  const onPointerDown = (e: React.PointerEvent) => {
    draggingRef.current = true
    try {
      e.currentTarget.setPointerCapture(e.pointerId)
    } catch {
      // 忽略
    }
    // 点击立即跳转到该位置
    updateDividerFromEvent(e)
  }
  const onPointerMove = (e: React.PointerEvent) => {
    if (!draggingRef.current) return
    updateDividerFromEvent(e)
  }
  const onPointerUp = (e: React.PointerEvent) => {
    draggingRef.current = false
    try {
      e.currentTarget.releasePointerCapture(e.pointerId)
    } catch {
      // 忽略
    }
  }

  const zoomBtnStyle: React.CSSProperties = {
    width: 26,
    height: 26,
    borderRadius: 6,
    border: "none",
    backgroundColor: "rgba(0,0,0,0.55)",
    color: "#fff",
    cursor: "pointer",
    fontSize: 15,
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    lineHeight: 1,
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 10000,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: "rgba(15,23,42,0.48)",
        backdropFilter: "blur(4px)",
        WebkitBackdropFilter: "blur(4px)",
      }}
    >
      <div
        style={{
          backgroundColor: "var(--panel-solid)",
          borderRadius: 16,
          maxWidth: 1180,
          maxHeight: "94vh",
          width: "92vw",
          display: "flex",
          flexDirection: "column",
          overflow: "hidden",
          border: "1px solid var(--glass-border)",
          boxShadow: "var(--shadow-lg)",
        }}
      >
        {/* 标题栏 */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            padding: "14px 20px",
            borderBottom: `1px solid ${T.border}`,
            flexShrink: 0,
          }}
        >
          <div>
            <div style={{ fontSize: 14, fontWeight: 700, color: T.text }}>
              {`对照放大层 · 发生中 vs ${rightTitle || "处置后"}`}
            </div>
            <div style={{ fontSize: 11, color: T.textMuted, marginTop: 2, lineHeight: 1.5 }}>
              {mode === "overlay"
                ? "同机位才能叠图。左右拖动分割线：左侧看发生中，右侧看现在；虚线框为识别框映射到最新帧同一位置。"
                : "左右并排，各自放大。对照源为现场拍摄，视角不同，不能叠图；胶片条只切换右侧。"}
            </div>
          </div>
          <button
            onClick={onClose}
            aria-label="关闭"
            style={{
              width: 30,
              height: 30,
              borderRadius: 8,
              border: "none",
              backgroundColor: T.card2,
              color: T.textMuted,
              cursor: "pointer",
              fontSize: 16,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              flexShrink: 0,
            }}
          >
            ✕
          </button>
        </div>

        {/* 内容区 */}
        <div style={{ flex: 1, overflow: "auto", padding: 16 }}>
          {mode === "overlay" ? (
            // 模式二：同机位叠图
            <div
              style={{
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                gap: 12,
              }}
            >
              <div
                ref={overlayRef}
                onPointerDown={onPointerDown}
                onPointerMove={onPointerMove}
                onPointerUp={onPointerUp}
                style={{
                  position: "relative",
                  width: "100%",
                  maxWidth: 980,
                  aspectRatio: "16 / 10",
                  maxHeight: "72vh",
                  borderRadius: 8,
                  overflow: "hidden",
                  cursor: "ew-resize",
                  userSelect: "none",
                  touchAction: "none",
                  backgroundColor: "#000",
                }}
              >
                {/* 底层：当前档位（处置后 / 核查） */}
                {overlayBottomUrl && (
                  <img
                    src={overlayBottomUrl}
                    alt="对照源"
                    draggable={false}
                    style={{
                      position: "absolute",
                      inset: 0,
                      width: "100%",
                      height: "100%",
                      objectFit: "cover",
                      WebkitUserDrag: "none",
                    }}
                  />
                )}
                {/* 上层：发生中（被裁切，只显示分割线左侧） */}
                {overlayTopUrl && (
                  <img
                    src={overlayTopUrl}
                    alt="发生中"
                    draggable={false}
                    style={{
                      position: "absolute",
                      inset: 0,
                      width: "100%",
                      height: "100%",
                      objectFit: "cover",
                      clipPath: `inset(0 ${100 - divider}% 0 0)`,
                      WebkitUserDrag: "none",
                    }}
                  />
                )}
                {/* AI 识别框映射（虚线框） */}
                {aiBox && (
                  <div
                    style={{
                      position: "absolute",
                      left: `${aiBox.x}%`,
                      top: `${aiBox.y}%`,
                      width: `${aiBox.w}%`,
                      height: `${aiBox.h}%`,
                      border: `2px dashed rgba(228,94,88,0.85)`,
                      borderRadius: 4,
                      pointerEvents: "none",
                      boxShadow: "0 0 0 1px rgba(228,94,88,0.15)",
                    }}
                  />
                )}
                {/* 分割线 */}
                <div
                  style={{
                    position: "absolute",
                    top: 0,
                    bottom: 0,
                    left: `${divider}%`,
                    width: 2,
                    backgroundColor: "#fff",
                    boxShadow: "0 0 6px rgba(0,0,0,0.35)",
                    pointerEvents: "none",
                  }}
                />
                {/* 拖拽热区条 — 增大可拖拽范围 */}
                <div
                  style={{
                    position: "absolute",
                    top: 0,
                    bottom: 0,
                    left: `calc(${divider}% - 18px)`,
                    width: 36,
                    cursor: "ew-resize",
                    pointerEvents: "none",
                  }}
                />
                {/* 拖拽手柄 */}
                <div
                  style={{
                    position: "absolute",
                    top: "50%",
                    left: `${divider}%`,
                    transform: "translate(-50%, -50%)",
                    width: 40,
                    height: 40,
                    borderRadius: "50%",
                    backgroundColor: "#fff",
                    boxShadow: "0 2px 12px rgba(0,0,0,0.3)",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    pointerEvents: "none",
                    fontSize: 18,
                    color: T.primary,
                    fontWeight: 700,
                    transition: "transform 0.15s ease, box-shadow 0.15s ease",
                  }}
                >
                  ⇄
                </div>
              </div>
              <div style={{ fontSize: 11, color: T.textMuted, display: "flex", alignItems: "center", gap: 6 }}>
                <span>分割线位置 {Math.round(divider)}%</span>
                <span style={{ color: T.textMuted, opacity: 0.6 }}>·</span>
                <span>在图片上左右拖动对比</span>
              </div>
            </div>
          ) : (
            // 模式一：并排对照
            <div
              style={{
                display: "flex",
                gap: 20,
                alignItems: "flex-start",
                justifyContent: "center",
              }}
            >
              {/* 左图：发生中（固定不可切换） */}
              <div
                style={{
                  display: "flex",
                  flexDirection: "column",
                  gap: 8,
                  flex: 1,
                  maxWidth: 460,
                }}
              >
                <div
                  style={{
                    fontSize: 12,
                    fontWeight: 700,
                    color: T.textMuted,
                    letterSpacing: "0.02em",
                  }}
                >
                  发生中
                </div>
                <div
                  style={{
                    position: "relative",
                    borderRadius: 8,
                    overflow: "hidden",
                    height: 420,
                    backgroundColor: "#000",
                  }}
                >
                  <img
                    src={leftUrl}
                    alt="发生中"
                    draggable={false}
                    style={{
                      width: "100%",
                      height: "100%",
                      objectFit: "cover",
                      transform: `scale(${zoomL})`,
                      WebkitUserDrag: "none",
                      transformOrigin: "center center",
                    }}
                  />
                  <div
                    style={{
                      position: "absolute",
                      top: 8,
                      right: 8,
                      display: "flex",
                      gap: 4,
                    }}
                  >
                    <button
                      aria-label="缩小左图"
                      onClick={() => setZoomL((z) => Math.max(1, z - 0.25))}
                      style={zoomBtnStyle}
                    >
                      −
                    </button>
                    <button
                      aria-label="放大左图"
                      onClick={() => setZoomL((z) => Math.min(3, z + 0.25))}
                      style={zoomBtnStyle}
                    >
                      +
                    </button>
                  </div>
                </div>
                <div
                  style={{
                    fontSize: 11,
                    color: T.textMuted,
                    textAlign: "center",
                  }}
                >
                  {Math.round(zoomL * 100)}%
                </div>
              </div>

              {/* 右图：处置后/附件（可切换） */}
              <div
                style={{
                  display: "flex",
                  flexDirection: "column",
                  gap: 8,
                  flex: 1,
                  maxWidth: 560,
                }}
              >
                <div
                  style={{
                    fontSize: 12,
                    fontWeight: 700,
                    color: T.green,
                    letterSpacing: "0.02em",
                  }}
                >
                  {rightLabels[rightIdx] || "处置后"}
                </div>
                {rightUrls.length > 0 ? (
                  <>
                    <div
                      style={{
                        position: "relative",
                        borderRadius: 8,
                        overflow: "hidden",
                        height: 420,
                        backgroundColor: "#000",
                      }}
                    >
                      <img
                        src={rightUrls[rightIdx]}
                        alt={rightLabels[rightIdx] || "处置后"}
                        draggable={false}
                        style={{
                          width: "100%",
                          height: "100%",
                          objectFit: "cover",
                          transform: `scale(${zoomR})`,
                          transformOrigin: "center center",
                          WebkitUserDrag: "none",
                        }}
                      />
                      <div
                        style={{
                          position: "absolute",
                          top: 8,
                          right: 8,
                          display: "flex",
                          gap: 4,
                        }}
                      >
                        <button
                          aria-label="缩小右图"
                          onClick={() => setZoomR((z) => Math.max(1, z - 0.25))}
                          style={zoomBtnStyle}
                        >
                          −
                        </button>
                        <button
                          aria-label="放大右图"
                          onClick={() => setZoomR((z) => Math.min(3, z + 0.25))}
                          style={zoomBtnStyle}
                        >
                          +
                        </button>
                      </div>
                    </div>
                    <div
                      style={{
                        fontSize: 11,
                        color: T.textMuted,
                        textAlign: "center",
                      }}
                    >
                      {Math.round(zoomR * 100)}%
                    </div>
                    {/* 胶片条 */}
                    {rightUrls.length > 1 && (
                      <div
                        style={{
                          display: "flex",
                          gap: 8,
                          justifyContent: "center",
                        }}
                      >
                        {rightUrls.map((u, i) => (
                          <div
                            key={i}
                            onClick={() => selectRight(i)}
                            style={{
                              width: 72,
                              height: 48,
                              borderRadius: 8,
                              overflow: "hidden",
                              cursor: "pointer",
                              border: `2px solid ${
                                i === rightIdx ? T.primary : "transparent"
                              }`,
                              backgroundColor: "#000",
                              flexShrink: 0,
                              transition: "border-color 0.2s ease",
                            }}
                          >
                            <img
                              src={u}
                              alt={rightLabels[i] || `附件 ${i}`}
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
                    )}
                  </>
                ) : (
                  // 空状态
                  <div
                    style={{
                      height: 420,
                      borderRadius: 8,
                      backgroundColor: T.card2,
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      color: T.textMuted,
                      fontSize: 13,
                    }}
                  >
                    未回传处置照片
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

// ─── 人员提交卡 — 待核查详情与事件档案详情共用同一套卡结构：网格员处置 / 督察员回传分卡列出，禁止互相覆盖或合成一条（12号提示词 §1/§5） ───
function SubmissionCards({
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
type EvidenceTab = "after" | "field"

function shortStamp(t?: string) {
  return t ? t.slice(5, 16) : ""
}

/**
 * 证据对照壳（待核查 / 事件档案同一套，12号提示词 §2）：
 * 左列只放发生时刻图；右列一次只显示一档（处置后 / 核查），用胶囊分段开关，
 * 胶片条只含当前档、单行不折行；有回传时默认核查最新一张。
 */
function EvidenceCompare({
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
            border: `2px solid ${i === active ? T.primary : "transparent"}`,
            backgroundColor: "#000",
            transition: "border-color 0.2s ease",
          }}
        >
          <img
            src={u}
            alt=""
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
              <img src={leftUrl} alt="发生时刻" style={{ width: "100%", height: 220, objectFit: "cover", display: "block" }} />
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
              <img src={curUrl} alt={g.label} style={{ width: "100%", height: 220, objectFit: "cover", display: "block" }} />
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

function InspectDecisionPage({
  event,
  onBack,
  hasFieldReturnStep = false,
  supervisorMissing = false,
}: {
  event: BatchEvent
  onBack: () => void
  /** 当前账号步骤含处置 / 外场核查回传 → 不能「确认完成并结案」（MD《AI实时治理》§4） */
  hasFieldReturnStep?: boolean
  /** 该网格协同监督为空或负责类型不含 → 「发送监督员核查」不可用 */
  supervisorMissing?: boolean
}) {
  const [submitted, setSubmitted] = useState<
    null | "close" | "return" | "field"
  >(null)
  const [note, setNote] = useState("")
  const [returnSel, setReturnSel] = useState("")
  const [returnOther, setReturnOther] = useState("")
  const [cmpMode, setCmpMode] = useState<"side" | "overlay" | null>(null)
  // 退回原因固定选项；选「其他」必须手填具体原因
  const returnReady =
    returnSel !== "" &&
    (returnSel !== "其他" || returnOther.trim() !== "") &&
    note.trim() !== ""
  const prefix = eventPrefixOf(event.type)
  const occurringUrl = eventImage(event.type, "during")
  const latestUrl = eventImage(event.type, "after")
  const aiBox = AI_BOX_MAP[prefix]
  // 网格员处置图池 / 督察员督查图池：按各次提交的张数从池中取图（演示数据）
  const gridPool = [
    eventImage(event.type, "after2"),
    eventImage(event.type, "after3"),
    eventImage(event.type, "after"),
    eventImage(event.type, "before"),
  ]
  const fieldPool = [eventImage(event.type, "before"), eventImage(event.type, "during")]
  const gridImgs = gridPool.slice(
    0,
    (event.gridSubmits ?? []).reduce((s, g) => s + g.imgs, 0),
  )
  const fieldImgs = fieldPool.slice(
    0,
    (event.fieldReturns ?? []).reduce((s, f) => s + f.imgs, 0),
  )
  // 证据对照右栏：只有「处置后 / 核查」两档（12号提示词 §2），有回传默认核查最新一张
  const gridStamp = shortStamp(
    (event.gridSubmits ?? [])[Math.max(0, (event.gridSubmits?.length ?? 0) - 1)]?.time,
  )
  const fieldStamp = shortStamp(
    (event.fieldReturns ?? [])[Math.max(0, (event.fieldReturns?.length ?? 0) - 1)]?.time,
  )
  const gridBadge = `网格员 · ${gridStamp || "已提交"}`
  const fieldBadge = `督察员 · ${fieldStamp || "已回传"}`
  const [rightTab, setRightTab] = useState<EvidenceTab>(fieldImgs.length ? "field" : "after")
  const [rightIdx, setRightIdx] = useState(fieldImgs.length ? fieldImgs.length - 1 : 0)
  const rightUrls = rightTab === "field" ? fieldImgs : gridImgs
  const rightLabels = rightUrls.map(
    (_, i) => `${rightTab === "field" ? "督察员" : "网格员"} · 第${i + 1}张`,
  )
  if (submitted)
    return (
      <div
        style={{
          flex: 1,
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          gap: 12,
          backgroundColor: T.bg,
        }}
      >
        <div
          style={{
            width: 52,
            height: 52,
            borderRadius: "50%",
            backgroundColor:
              submitted === "close"
                ? "rgba(53,185,133,0.1)"
                : submitted === "return"
                  ? "rgba(255,122,66,0.1)"
                  : "rgba(117,104,216,0.1)",
            border: `2px solid ${
              submitted === "close"
                ? T.green
                : submitted === "return"
                  ? T.amber
                  : T.purple
            }`,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <svg
            width="24"
            height="24"
            viewBox="0 0 24 24"
            fill="none"
            stroke={
              submitted === "close"
                ? T.green
                : submitted === "return"
                  ? T.amber
                  : T.purple
            }
            strokeWidth="2.5"
          >
            <polyline points="20 6 9 17 4 12" />
          </svg>
        </div>
        <div style={{ textAlign: "center" }}>
          <div
            style={{
              fontSize: 15,
              fontWeight: 600,
              color:
                submitted === "close"
                  ? T.green
                  : submitted === "return"
                    ? T.amber
                    : T.purple,
              marginBottom: 6,
            }}
          >
            {submitted === "close"
              ? "已确认完成并结案"
              : submitted === "return"
                ? "已退回处置"
                : "已创建外场督查任务"}
          </div>
          <div style={{ fontSize: 12, color: T.textMuted }}>
            {submitted === "close"
              ? `事件 ${event.id} 已归入事件档案`
              : submitted === "return"
                ? `事件 ${event.id} 已退回责任人重新处置，处置时限继续计算。`
                : "已创建关联外场督查任务，核查时限已暂停。"}
          </div>
        </div>
        <button
          onClick={onBack}
          style={{
            padding: "8px 24px",
            backgroundColor: T.primary,
            color: T.cardSolid,
            border: "none",
            borderRadius: 6,
            cursor: "pointer",
            fontSize: 13,
            fontWeight: 500,
          }}
        >
          返回工作列表
        </button>
      </div>
    )
  return (
    <div
      style={{
        flex: 1,
        display: "flex",
        flexDirection: "column",
        overflow: "hidden",
        backgroundColor: T.bg,
      }}
    >
      <div
        style={{
          padding: "10px 16px",
          borderBottom: `1px solid ${T.border}`,
          backgroundColor: T.card,
          display: "flex",
          alignItems: "center",
          gap: 12,
          flexShrink: 0,
          boxShadow: T.shadow,
        }}
      >
        <button
          onClick={onBack}
          style={{
            background: "none",
            border: "none",
            cursor: "pointer",
            color: T.textMuted,
            fontSize: 12,
          }}
        >
          ← 返回
        </button>
        <span style={{ fontFamily: T.mono, fontSize: 12, color: T.primary }}>
          #{event.id}
        </span>
        <span style={{ fontSize: 12, color: T.text, fontWeight: 500 }}>
          {event.type}
        </span>
        <span style={{ marginLeft: "auto", fontSize: 11, color: T.textMuted }}>
          待核查 · 第 1 / 10 件
        </span>
      </div>
      <div
        style={{
          flex: 1,
          display: "grid",
          gridTemplateColumns: "1fr 320px",
          maxWidth: 1180,
          margin: "0 auto",
          width: "100%",
          overflow: "hidden",
          gap: 12,
          padding: 12,
          minHeight: 0,
        }}
      >
        <div
          style={{
            overflow: "auto",
            display: "flex",
            flexDirection: "column",
            gap: 12,
          }}
        >
          {/* 证据对照 — 待核查 / 事件档案同一套壳：左发生时刻，右处置后 / 核查两档（12号提示词 §2） */}
          <Card style={{ padding: 12 }}>
            <EvidenceCompare
              occurringUrls={[occurringUrl]}
              occurringBadge={`发生中 · ${event.time}`}
              gridUrls={gridImgs}
              fieldUrls={fieldImgs}
              gridBadge={gridBadge}
              fieldBadge={fieldBadge}
              tab={rightTab}
              onTab={(t) => setRightTab(t)}
              idx={rightIdx}
              onIdx={setRightIdx}
              onOpen={(m) => setCmpMode(m)}
            />
          </Card>

          {/* 人员提交 — 网格员处置与督察员回传分卡展示，禁止互相覆盖或合成一条（12号提示词 §1） */}
          <Card style={{ padding: 14 }}>
            <SectionLabel>人员提交</SectionLabel>
            <SubmissionCards
              gridSubmits={event.gridSubmits}
              fieldReturns={event.fieldReturns}
              onPick={(grp) => {
                if (grp === "after" && gridImgs.length > 0) {
                  setRightTab("after")
                  setRightIdx(0)
                }
                if (grp === "field" && fieldImgs.length > 0) {
                  setRightTab("field")
                  setRightIdx(fieldImgs.length - 1)
                }
              }}
            />
          </Card>
          {/* 事件信息 */}
          <Card style={{ padding: 14 }}>
            <SectionLabel>事件信息</SectionLabel>
            {[
              { label: "事件编号", value: event.id },
              { label: "问题类型", value: event.type },
              { label: "事件等级", value: event.level },
              { label: "位置描述", value: event.location },
              { label: "所属网格", value: event.suggestedGrid || "—" },
              { label: "发现时间", value: event.time },
              { label: "采集相机", value: event.camera },
            ].map((f) => (
              <div
                key={f.label}
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 12,
                  padding: "8px 0",
                  borderBottom: `1px solid ${T.border}`,
                }}
              >
                <span
                  style={{
                    fontSize: 11,
                    color: T.textMuted,
                    width: 76,
                    flexShrink: 0,
                  }}
                >
                  {f.label}
                </span>
                <span style={{ fontSize: 12, color: T.text }}>{f.value}</span>
              </div>
            ))}
          </Card>
        </div>
        <Card
          style={{
            display: "flex",
            flexDirection: "column",
            overflow: "auto",
            padding: 16,
          }}
        >
          {/* AI 复审结论 */}
          {event.aiReview && (
            <div
              style={{
                marginBottom: 16,
                padding: 14,
                borderRadius: 10,
                backgroundColor:
                  event.aiReview.conclusion === "正常结案"
                    ? "rgba(53,185,133,0.06)"
                    : event.aiReview.conclusion === "建议退回"
                      ? "rgba(228,94,88,0.06)"
                      : "rgba(232,155,58,0.06)",
                border: `1px solid ${
                  event.aiReview.conclusion === "正常结案"
                    ? "rgba(53,185,133,0.20)"
                    : event.aiReview.conclusion === "建议退回"
                      ? "rgba(228,94,88,0.20)"
                      : "rgba(232,155,58,0.20)"
                }`,
              }}
            >
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 8,
                  marginBottom: 10,
                }}
              >
                <div
                  style={{
                    width: 28,
                    height: 28,
                    borderRadius: 8,
                    backgroundColor:
                      event.aiReview.conclusion === "正常结案"
                        ? "rgba(53,185,133,0.12)"
                        : event.aiReview.conclusion === "建议退回"
                          ? "rgba(228,94,88,0.12)"
                          : "rgba(232,155,58,0.12)",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    flexShrink: 0,
                  }}
                >
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none">
                    <path
                      d="M12 2L13.5 5.5L17 6L14.5 9L15 13L12 11L9 13L9.5 9L7 6L10.5 5.5L12 2Z"
                      fill={
                        event.aiReview.conclusion === "正常结案"
                          ? T.green
                          : event.aiReview.conclusion === "建议退回"
                            ? "#E45A52"
                            : "#E89B3A"
                      }
                    />
                    <path
                      d="M5 14L7 18M19 14L17 18M12 14V19"
                      stroke={
                        event.aiReview.conclusion === "正常结案"
                          ? T.green
                          : event.aiReview.conclusion === "建议退回"
                            ? "#E45A52"
                            : "#E89B3A"
                      }
                      strokeWidth="2"
                      strokeLinecap="round"
                    />
                  </svg>
                </div>
                <div>
                  <div
                    style={{
                      fontSize: 10,
                      color: T.textMuted,
                      fontWeight: 600,
                      letterSpacing: "0.04em",
                    }}
                  >
                    Agent 证据对照 · AI 复核
                  </div>
                  <div
                    style={{
                      fontSize: 14,
                      fontWeight: 700,
                      color:
                        event.aiReview.conclusion === "正常结案"
                          ? T.green
                          : event.aiReview.conclusion === "建议退回"
                            ? "#E45A52"
                            : "#E89B3A",
                    }}
                  >
                    {event.aiReview.conclusion}
                  </div>
                </div>
              </div>
              <div
                style={{
                  fontSize: 12,
                  color: T.text,
                  lineHeight: 1.6,
                  padding: "8px 10px",
                  backgroundColor: "rgba(255,255,255,0.60)",
                  borderRadius: 6,
                  border: `1px solid ${T.border}`,
                }}
              >
                <span
                  style={{
                    fontSize: 10,
                    color: T.textMuted,
                    fontWeight: 600,
                    letterSpacing: "0.03em",
                  }}
                >
                  依据
                </span>
                <div style={{ marginTop: 4 }}>{event.aiReview.basis}</div>
              </div>
            </div>
          )}
          <AgentJudgment
            title="Agent 核查建议（仅供核查人参考）"
            suggestion={
              event.aiReview?.conclusion === "正常结案"
                ? "建议结案"
                : event.aiReview?.conclusion === "建议退回"
                  ? "建议退回"
                  : event.aiReview?.conclusion === "证据不足，建议外场核查"
                    ? "证据不足，建议外场核查"
                    : "无法判断"
            }
            basis={
              event.aiReview
                ? [{ text: event.aiReview.basis }]
                : [
                    {
                      text: "处置前后影像已归集，暂无法形成复核结论，需核查人结合现场情况判断",
                    },
                  ]
            }
          />
          <SectionLabel>核查人决定</SectionLabel>
          <div
            style={{
              border: `1px solid ${T.border}`,
              borderRadius: 8,
              backgroundColor: T.card2,
              padding: "8px 11px",
              marginBottom: 10,
              display: "flex",
              flexDirection: "column",
              gap: 5,
              fontSize: 11,
              color: T.textMuted,
            }}
          >
            <div>
              工作流信息：处置责任人{" "}
              {event.gridSubmits?.[event.gridSubmits.length - 1]?.by ?? "李建国"} · 派发快照网格{" "}
              {event.suggestedGrid || "—"}
            </div>
            <div>
              {event.fieldReturns?.length
                ? `外场督查已回传 · 第 ${event.fieldReturns.length + 1} 次待核查 · 核查时限内（示例数据）`
                : "已退回 1 次 · 核查时限内（示例数据）"}
            </div>
          </div>
          <select
            value={returnSel}
            onChange={(e) => setReturnSel(e.target.value)}
            style={{
              width: "100%",
              padding: "7px 9px",
              borderRadius: 7,
              border: `1px solid ${T.border}`,
              backgroundColor: T.card2,
              color: T.text,
              fontSize: 12,
              outline: "none",
              marginBottom: 8,
            }}
          >
            <option value="">退回原因（退回时必选）</option>
            {[
              "处置结果与现场不符",
              "证据图不清晰",
              "处置未闭环（问题仍存在）",
              "其他",
            ].map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </select>
          {returnSel === "其他" && (
            <input
              value={returnOther}
              onChange={(e) => setReturnOther(e.target.value)}
              placeholder="请填写具体退回原因（必填）"
              style={{
                width: "100%",
                boxSizing: "border-box",
                padding: "7px 9px",
                borderRadius: 7,
                border: `1px solid ${T.border}`,
                backgroundColor: T.card2,
                color: T.text,
                fontSize: 12,
                outline: "none",
                marginBottom: 8,
              }}
            />
          )}
          <textarea
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="核查说明（确认结案选填；退回 / 发起外场核查必填）…"
            rows={3}
            style={{
              width: "100%",
              boxSizing: "border-box",
              padding: "8px 10px",
              backgroundColor: T.card2,
              border: `1px solid ${T.border}`,
              borderRadius: 6,
              color: T.text,
              fontSize: 12,
              resize: "none",
              fontFamily: "inherit",
              outline: "none",
              marginBottom: 10,
            }}
          />
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              gap: 8,
              marginTop: "auto",
            }}
          >
            <button
              onClick={() => setSubmitted("close")}
              disabled={hasFieldReturnStep}
              title={
                hasFieldReturnStep
                  ? "含处置或外场核查回传步骤的账号不能结案（MD《AI实时治理》§4）"
                  : undefined
              }
              style={{
                width: "100%",
                padding: 11,
                backgroundColor: hasFieldReturnStep ? T.border : T.green,
                color: T.cardSolid,
                border: "none",
                borderRadius: 6,
                cursor: hasFieldReturnStep ? "not-allowed" : "pointer",
                fontSize: 13,
                fontWeight: 600,
              }}
            >
              确认完成并结案
            </button>
            <button
              onClick={() => returnReady && setSubmitted("return")}
              disabled={!returnReady}
              style={{
                width: "100%",
                padding: 10,
                backgroundColor: "transparent",
                color: returnReady ? T.amber : T.textMuted,
                border: `1px solid ${returnReady ? "rgba(255,122,66,0.35)" : T.border}`,
                borderRadius: 6,
                cursor: returnReady ? "pointer" : "not-allowed",
                fontSize: 13,
              }}
            >
              未完成，退回处置
            </button>
            <button
              onClick={() => note.trim() !== "" && setSubmitted("field")}
              disabled={note.trim() === "" || supervisorMissing}
              title={
                supervisorMissing
                  ? "该网格协同监督为空或其负责类型不含这件，暂不可派（MD《AI实时治理》§4）"
                  : undefined
              }
              style={{
                width: "100%",
                padding: 10,
                backgroundColor: "transparent",
                color:
                  note.trim() !== "" && !supervisorMissing ? T.purple : T.textMuted,
                border: `1px solid ${
                  note.trim() !== "" && !supervisorMissing
                    ? "rgba(117,104,216,0.35)"
                    : T.border
                }`,
                borderRadius: 6,
                cursor: note.trim() !== "" && !supervisorMissing ? "pointer" : "not-allowed",
                fontSize: 13,
              }}
            >
              证据不足，发起外场督查
            </button>
          </div>
        </Card>
      </div>
      {cmpMode && (
        <CompareLayer
          mode={cmpMode}
          leftUrl={occurringUrl}
          rightUrls={rightUrls}
          rightLabels={rightLabels}
          rightTitle={rightTab === "field" ? "核查" : "处置后"}
          initialRightIdx={rightIdx}
          overlayBottomUrl={
            rightUrls[Math.min(rightIdx, Math.max(0, rightUrls.length - 1))] ?? latestUrl
          }
          overlayTopUrl={occurringUrl}
          aiBox={aiBox}
          onClose={() => setCmpMode(null)}
        />
      )}
    </div>
  )
}

function VoidDecisionPage({
  event,
  onBack,
}: {
  event: BatchEvent
  onBack: () => void
}) {
  const [submitted, setSubmitted] = useState<
    null | "approve" | "reject"
  >(null)
  const [voidNote, setVoidNote] = useState("")
  if (submitted)
    return (
      <div
        style={{
          flex: 1,
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          gap: 16,
          backgroundColor: T.bg,
        }}
      >
        <div
          style={{
            width: 52,
            height: 52,
            borderRadius: "50%",
            backgroundColor:
              submitted === "approve"
                ? "rgba(53,185,133,0.1)"
                : submitted === "reject"
                  ? "rgba(50,109,255,0.1)"
                  : "rgba(255,122,66,0.1)",
            border: `2px solid ${
              submitted === "approve"
                ? T.green
                : submitted === "reject"
                  ? T.primary
                  : T.amber
            }`,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <svg
            width="24"
            height="24"
            viewBox="0 0 24 24"
            fill="none"
            stroke={submitted === "approve" ? T.green : T.primary}
            strokeWidth="2.5"
          >
            <polyline points="20 6 9 17 4 12" />
          </svg>
        </div>
        <div style={{ textAlign: "center" }}>
          <div
            style={{
              fontSize: 15,
              fontWeight: 600,
              color: submitted === "approve" ? T.green : T.primary,
              marginBottom: 6,
            }}
          >
            {submitted === "approve" ? "已批准作废" : "已驳回申请"}
          </div>
          <div style={{ fontSize: 12, color: T.textMuted }}>
            {submitted === "approve"
              ? `事件 ${event.id} 已作废（终态），已归档至事件档案。`
              : `事件 ${event.id} 已驳回申请并继续处置，处置时限恢复计算。`}
          </div>
        </div>
        <button
          onClick={onBack}
          style={{
            padding: "8px 24px",
            backgroundColor: T.primary,
            color: T.cardSolid,
            border: "none",
            borderRadius: 6,
            cursor: "pointer",
            fontSize: 13,
            fontWeight: 500,
          }}
        >
          返回工作列表
        </button>
      </div>
    )
  return (
    <div
      style={{
        flex: 1,
        display: "flex",
        flexDirection: "column",
        overflow: "hidden",
        backgroundColor: T.bg,
      }}
    >
      <div
        style={{
          padding: "10px 16px",
          borderBottom: `1px solid ${T.border}`,
          backgroundColor: T.card,
          display: "flex",
          alignItems: "center",
          gap: 12,
          flexShrink: 0,
          boxShadow: T.shadow,
        }}
      >
        <button
          onClick={onBack}
          style={{
            background: "none",
            border: "none",
            cursor: "pointer",
            color: T.textMuted,
            fontSize: 12,
          }}
        >
          ← 返回
        </button>
        <span style={{ fontFamily: T.mono, fontSize: 12, color: T.orange }}>
          #{event.id}
        </span>
        <span style={{ fontSize: 12, color: T.text, fontWeight: 500 }}>
          {event.type}
        </span>
        <span
          style={{
            fontSize: 10,
            padding: "2px 7px",
            borderRadius: 4,
            backgroundColor: "rgba(255,122,66,0.08)",
            color: T.orange,
          }}
        >
          待作废审核
        </span>
        <span style={{ marginLeft: "auto", fontSize: 11, color: T.textMuted }}>
          作废审核 · 第 1 / 3 件
        </span>
      </div>
      <div
        style={{
          flex: 1,
          display: "grid",
          gridTemplateColumns: "1fr 320px",
          maxWidth: 1180,
          margin: "0 auto",
          width: "100%",
          overflow: "hidden",
          gap: 12,
          padding: 12,
          minHeight: 0,
        }}
      >
        <div
          style={{
            overflow: "auto",
            display: "flex",
            flexDirection: "column",
            gap: 12,
          }}
        >
          {/* 现场图片（ImageGallery 非 compact：16:9 自适应 + 880 封宽） */}
          <Card style={{ padding: 12 }}>
            <div
              style={{
                fontSize: 11,
                fontWeight: 600,
                color: T.textMuted,
                marginBottom: 8,
              }}
            >
              现场图片（{event.imgUrls.length} 张）
            </div>
            <ImageGallery urls={event.imgUrls} />
          </Card>
          <Card style={{ padding: 14 }}>
            <SectionLabel>事件信息</SectionLabel>
            {[
              { label: "事件编号", value: event.id },
              { label: "问题类型", value: event.type },
              { label: "事件等级", value: event.level },
              { label: "位置描述", value: event.location },
              { label: "所属网格", value: event.suggestedGrid || "—" },
              { label: "发现时间", value: event.time },
            ].map((f) => (
              <div
                key={f.label}
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 12,
                  padding: "8px 0",
                  borderBottom: `1px solid ${T.border}`,
                }}
              >
                <span
                  style={{
                    fontSize: 11,
                    color: T.textMuted,
                    width: 76,
                    flexShrink: 0,
                  }}
                >
                  {f.label}
                </span>
                <span style={{ fontSize: 12, color: T.text }}>{f.value}</span>
              </div>
            ))}
          </Card>
          <Card style={{ padding: 14 }}>
            <SectionLabel>网格员作废申请</SectionLabel>
            <div
              style={{
                padding: "10px 12px",
                backgroundColor: "rgba(255,122,66,0.04)",
                border: "1px solid rgba(255,122,66,0.18)",
                borderRadius: 7,
              }}
            >
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 8,
                  marginBottom: 6,
                }}
              >
                <div
                  style={{
                    width: 22,
                    height: 22,
                    borderRadius: "50%",
                    background: `linear-gradient(135deg,${T.primary},${T.accent})`,
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    fontSize: 10,
                    fontWeight: 700,
                    color: T.cardSolid,
                    flexShrink: 0,
                  }}
                >
                  李
                </div>
                <span style={{ fontSize: 12, fontWeight: 500, color: T.text }}>
                  李建国
                </span>
                <span style={{ fontSize: 10, color: T.textMuted }}>
                  · 网格员 · {event.time}
                </span>
              </div>
              <div style={{ fontSize: 12, color: T.text, lineHeight: 1.6 }}>
                {event.agentStatus.replace("网格员申请作废：", "")}
              </div>
            </div>
          </Card>
        </div>
        <Card
          style={{
            display: "flex",
            flexDirection: "column",
            overflow: "auto",
            padding: 16,
          }}
        >
          <div
            style={{
              padding: 12,
              border: `1px solid rgba(255,122,66,0.2)`,
              borderRadius: 8,
              backgroundColor: "rgba(255,122,66,0.04)",
              marginBottom: 14,
            }}
          >
            <div
              style={{
                fontSize: 12,
                fontWeight: 500,
                color: T.orange,
                marginBottom: 5,
              }}
            >
              作废审核 · 处置时限已暂停
            </div>
            <div style={{ fontSize: 11, color: T.textMuted, lineHeight: 1.6, marginBottom: 6 }}>
              若批准，事件进入已作废（终态）。若驳回，事件回到待处置，主责仍是派发快照上的责任人。
            </div>
            <div style={{ fontSize: 11, color: T.text, lineHeight: 1.6 }}>
              Agent 建议：建议核对申请依据与材料；是否批准作废由有权审核人决定。
            </div>
          </div>
          <textarea
            value={voidNote}
            onChange={(e) => setVoidNote(e.target.value)}
            placeholder="审核意见（必填，请说明理由）..."
            rows={3}
            style={{
              width: "100%",
              padding: "8px 10px",
              backgroundColor: T.card2,
              border: `1px solid ${T.border}`,
              borderRadius: 6,
              color: T.text,
              fontSize: 12,
              resize: "none",
              height: 80,
              fontFamily: "inherit",
              marginBottom: 12,
              boxSizing: "border-box",
            }}
          />
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              gap: 8,
              marginTop: "auto",
            }}
          >
            <button
              onClick={() => voidNote.trim() !== "" && setSubmitted("approve")}
              disabled={voidNote.trim() === ""}
              style={{
                width: "100%",
                padding: 11,
                backgroundColor: voidNote.trim() !== "" ? T.orange : T.border,
                color: T.cardSolid,
                border: "none",
                borderRadius: 6,
                cursor: voidNote.trim() !== "" ? "pointer" : "not-allowed",
                fontSize: 13,
                fontWeight: 600,
              }}
            >
              批准作废
            </button>
            <button
              onClick={() => voidNote.trim() !== "" && setSubmitted("reject")}
              disabled={voidNote.trim() === ""}
              style={{
                width: "100%",
                padding: 10,
                backgroundColor: "transparent",
                color: voidNote.trim() !== "" ? T.primary : T.textMuted,
                border: `1px solid ${voidNote.trim() !== "" ? "rgba(22,119,255,0.35)" : T.border}`,
                borderRadius: 6,
                cursor: voidNote.trim() !== "" ? "pointer" : "not-allowed",
                fontSize: 13,
              }}
            >
              驳回申请并继续处置
            </button>
          </div>
        </Card>
      </div>
    </div>
  )
}

// ─── 全量识别（立案前的相机识别全量清单） ─────────────────────────────────────

type RecognitionStatus = "发生中" | "已消散"

interface RecognitionEvent extends BatchEvent {
  status: RecognitionStatus
  /** 事件描述（AI 识别的详细描述） */
  description: string
}

const REC_STATUS_META: Record<
  RecognitionStatus,
  { color: string; bg: string; border: string }
> = {
  发生中: {
    color: "var(--red)",
    bg: "rgba(228,94,88,0.10)",
    border: "rgba(228,94,88,0.30)",
  },
  已消散: {
    color: "var(--green)",
    bg: "rgba(53,185,133,0.10)",
    border: "rgba(53,185,133,0.30)",
  },
}

const REC_TYPE_OPTIONS = [
  "占道经营",
  "施工占道",
  "共享单车占道",
  "店外经营占道",
  "无证户外广告",
  "乱堆垃圾",
  "违规停放机动车",
  "无照经营",
]

const recognitionEvents: RecognitionEvent[] = [
  {
    id: "DC-2026-20401",
    type: "占道经营",
    level: "一般",
    location: "朝阳门街道-南小街网格",
    time: "08-18 09:12",
    camera: "CAM-CYM-047",
    agentStatus: "已完成查重、空间匹配",
    suggestedGrid: "朝阳门南小街网格",
    imgUrls: [eventImage("占道经营", "during")],
    situation: { text: "正常立案", type: "normal" },
    status: "待立案",
  },
  {
    id: "DC-2026-20402",
    type: "乱堆垃圾",
    level: "一般",
    location: "东华门街道-网格A11",
    time: "08-18 10:05",
    camera: "CAM-DHM-012",
    agentStatus: "已完成查重、空间匹配、取证",
    suggestedGrid: "东华门街道网格",
    imgUrls: [eventImage("乱堆垃圾", "during")],
    situation: { text: "正常立案", type: "normal" },
    status: "待立案",
  },
  {
    id: "DC-2026-20403",
    type: "共享单车占道",
    level: "较重",
    location: "建国门街道-网格C02",
    time: "08-18 11:40",
    camera: "CAM-JGM-021",
    agentStatus: "已完成查重、空间匹配",
    suggestedGrid: "建国门街道网格",
    imgUrls: [eventImage("共享单车占道", "during")],
    situation: { text: "已进入处置流程", type: "info" },
    status: "已立案",
  },
  {
    id: "DC-2026-20404",
    type: "店外经营占道",
    level: "一般",
    location: "安定门街道-网格A07",
    time: "08-18 13:26",
    camera: "CAM-ADM-008",
    agentStatus: "已完成查重、空间匹配",
    suggestedGrid: "安定门街道网格",
    imgUrls: [eventImage("店外经营占道", "during")],
    situation: { text: "正常立案", type: "normal" },
    status: "待立案",
  },
  {
    id: "DC-2026-20405",
    type: "无证户外广告",
    level: "一般",
    location: "北新桥街道-网格B03",
    time: "08-18 14:52",
    camera: "CAM-BXQ-015",
    agentStatus: "已完成查重（命中主事件 DC-2026-20416）",
    suggestedGrid: "北新桥街道网格",
    imgUrls: [eventImage("无证户外广告", "during")],
    situation: { text: "查重命中主事件", type: "warning" },
    status: "重复过滤",
  },
  {
    id: "DC-2026-20406",
    type: "违规停放机动车",
    level: "一般",
    location: "东直门街道-网格F02",
    time: "08-18 15:31",
    camera: "CAM-DZM-033",
    agentStatus: "置信度 0.68，待人工复核",
    suggestedGrid: "东直门街道网格",
    hasRisk: true,
    imgUrls: [eventImage("违规停放机动车", "during")],
    situation: { text: "AI置信度较低，需人工确认", type: "info" },
    status: "待人工复核",
  },
  {
    // 重复上报演示件（原待立案）：在全量识别判无效，原因选「重复上报（已存在主事件）NL-02」并关联主事件编号
    id: "DC-2026-20561",
    type: "占道经营",
    level: "一般",
    location: "东华门街道-网格A11",
    time: "08-18 16:08",
    camera: "CAM-BXQ-006",
    agentStatus: "已完成查重（命中主事件 DC-2026-20555）",
    suggestedGrid: "北新桥街道网格",
    imgUrls: [eventImage("占道经营", "during")],
    situation: { text: "查重命中主事件", type: "warning" },
    status: "待立案",
  },
  {
    id: "DC-2026-20419",
    type: "共享单车占道",
    level: "一般",
    location: "景山街道-五四大街",
    time: "08-18 08:31",
    camera: "CAM-JSJ-002",
    agentStatus: "已完成查重、空间匹配",
    suggestedGrid: "景山街道网格",
    imgUrls: [eventImage("共享单车占道", "during")],
    situation: { text: "正常立案", type: "normal" },
    status: "待立案",
  },
  {
    id: "DC-2026-20407",
    type: "占道经营",
    level: "一般",
    location: "朝阳门街道-朝外市场街",
    time: "08-17 08:44",
    camera: "CAM-CYM-052",
    agentStatus: "已完成查重、空间匹配",
    suggestedGrid: "朝阳门南小街网格",
    imgUrls: [eventImage("占道经营", "during")],
    situation: { text: "已进入处置流程", type: "info" },
    status: "已立案",
  },
  {
    id: "DC-2026-20408",
    type: "乱堆垃圾",
    level: "较重",
    location: "东四街道-网格D05",
    time: "08-17 10:17",
    camera: "CAM-DSJ-002",
    agentStatus: "已完成查重、空间匹配",
    suggestedGrid: "东四街道网格",
    imgUrls: [eventImage("乱堆垃圾", "during")],
    situation: { text: "正常立案", type: "normal" },
    status: "待立案",
  },
  {
    id: "DC-2026-20409",
    type: "无照经营",
    level: "一般",
    location: "景山街道-五四大街",
    time: "08-17 11:58",
    camera: "CAM-JSJ-007",
    agentStatus: "已完成查重、空间匹配",
    suggestedGrid: "景山街道网格",
    imgUrls: [eventImage("无照经营", "during")],
    situation: { text: "正常立案", type: "normal" },
    status: "待立案",
  },
  {
    id: "DC-2026-20410",
    type: "施工占道",
    level: "较重",
    location: "建国门街道-网格C02",
    time: "08-17 13:22",
    camera: "CAM-JGM-021",
    agentStatus: "已完成查重、空间匹配、取证",
    suggestedGrid: "建国门街道网格",
    hasRisk: true,
    imgUrls: [eventImage("施工占道", "during")],
    situation: { text: "已进入处置流程", type: "info" },
    status: "已立案",
  },
  {
    id: "DC-2026-20411",
    type: "共享单车占道",
    level: "一般",
    location: "安定门街道-网格A07",
    time: "08-17 15:09",
    camera: "CAM-ADM-011",
    agentStatus: "已完成查重、空间匹配",
    suggestedGrid: "安定门街道网格",
    imgUrls: [eventImage("共享单车占道", "during")],
    situation: { text: "正常立案", type: "normal" },
    status: "待立案",
  },
  {
    id: "DC-2026-20412",
    type: "店外经营占道",
    level: "一般",
    location: "东华门街道-金鱼胡同",
    time: "08-17 16:45",
    camera: "CAM-DHM-019",
    agentStatus: "已完成查重（命中主事件 DC-2026-20555）",
    suggestedGrid: "东华门街道网格",
    imgUrls: [eventImage("店外经营占道", "during")],
    situation: { text: "查重命中主事件", type: "warning" },
    status: "重复过滤",
  },
  {
    id: "DC-2026-20413",
    type: "违规停放机动车",
    level: "较重",
    location: "朝阳门街道-南小街网格",
    time: "08-16 09:03",
    camera: "CAM-CYM-047",
    agentStatus: "已完成查重、空间匹配",
    suggestedGrid: "朝阳门南小街网格",
    imgUrls: [eventImage("违规停放机动车", "during")],
    situation: { text: "正常立案", type: "normal" },
    status: "待立案",
  },
  {
    id: "DC-2026-20414",
    type: "乱堆垃圾",
    level: "一般",
    location: "北新桥街道-网格B03",
    time: "08-16 10:38",
    camera: "CAM-BXQ-006",
    agentStatus: "已完成查重、空间匹配",
    suggestedGrid: "北新桥街道网格",
    imgUrls: [eventImage("乱堆垃圾", "during")],
    situation: { text: "正常立案", type: "normal" },
    status: "待立案",
  },
  {
    id: "DC-2026-20415",
    type: "占道经营",
    level: "一般",
    location: "东直门街道-网格F02",
    time: "08-16 12:14",
    camera: "CAM-DZM-008",
    agentStatus: "已完成查重、空间匹配",
    suggestedGrid: "东直门街道网格",
    imgUrls: [eventImage("占道经营", "during")],
    situation: { text: "已进入处置流程", type: "info" },
    status: "已立案",
  },
  {
    id: "DC-2026-20416",
    type: "无证户外广告",
    level: "一般",
    location: "东四街道-网格D05",
    time: "08-16 14:27",
    camera: "CAM-DSJ-004",
    agentStatus: "已完成查重、空间匹配",
    suggestedGrid: "东四街道网格",
    imgUrls: [eventImage("无证户外广告", "during")],
    situation: { text: "正常立案", type: "normal" },
    status: "待立案",
  },
  {
    id: "DC-2026-20417",
    type: "施工占道",
    level: "一般",
    location: "朝阳门街道-朝外市场街",
    time: "08-16 15:52",
    camera: "CAM-CYM-031",
    agentStatus: "置信度 0.71，待人工复核",
    suggestedGrid: "朝阳门南小街网格",
    hasRisk: true,
    imgUrls: [eventImage("施工占道", "during")],
    situation: { text: "AI置信度较低，需人工确认", type: "info" },
    status: "待人工复核",
  },
  {
    id: "DC-2026-20418",
    type: "无照经营",
    level: "一般",
    location: "安定门街道-网格A07",
    time: "08-16 17:16",
    camera: "CAM-ADM-008",
    agentStatus: "已完成查重（命中主事件 DC-2026-20404）",
    suggestedGrid: "安定门街道网格",
    imgUrls: [eventImage("无照经营", "during")],
    situation: { text: "查重命中主事件", type: "warning" },
    status: "重复过滤",
  },
  {
    id: "DC-2026-20420",
    type: "店外经营占道",
    level: "较重",
    location: "建国门街道-西裱褙胡同",
    time: "08-16 11:26",
    camera: "CAM-JGM-037",
    agentStatus: "已完成查重、空间匹配、取证",
    suggestedGrid: "建国门街道网格",
    imgUrls: [eventImage("店外经营占道", "during")],
    situation: { text: "已进入处置流程", type: "info" },
    status: "已立案",
  },
  {
    id: "DC-2026-20421",
    type: "占道经营",
    level: "一般",
    location: "东华门街道-网格A11",
    time: "08-15 09:41",
    camera: "CAM-DHM-012",
    agentStatus: "已完成查重、空间匹配",
    suggestedGrid: "东华门街道网格",
    imgUrls: [eventImage("占道经营", "during")],
    situation: { text: "已进入处置流程", type: "info" },
    status: "已立案",
  },
  {
    id: "DC-2026-20422",
    type: "乱堆垃圾",
    level: "一般",
    location: "景山街道-五四大街",
    time: "08-15 14:03",
    camera: "CAM-JSJ-002",
    agentStatus: "已完成查重、空间匹配",
    suggestedGrid: "景山街道网格",
    imgUrls: [eventImage("乱堆垃圾", "during")],
    situation: { text: "正常立案", type: "normal" },
    status: "待立案",
  },
  {
    id: "DC-2026-20423",
    type: "无照经营",
    level: "一般",
    location: "北新桥街道-网格B03",
    time: "08-14 10:22",
    camera: "CAM-BXQ-006",
    agentStatus: "已完成查重、空间匹配",
    suggestedGrid: "北新桥街道网格",
    imgUrls: [eventImage("无照经营", "during")],
    situation: { text: "已进入处置流程", type: "info" },
    status: "已立案",
  },
  {
    id: "DC-2026-20424",
    type: "共享单车占道",
    level: "一般",
    location: "东四街道-网格D05",
    time: "08-13 16:37",
    camera: "CAM-DSJ-002",
    agentStatus: "已完成查重（命中主事件 DC-2026-20408）",
    suggestedGrid: "东四街道网格",
    imgUrls: [eventImage("共享单车占道", "during")],
    situation: { text: "查重命中主事件", type: "warning" },
    status: "重复过滤",
  },
]

// 批量补齐事件描述 + 归一化状态为「发生中 / 已消散」
{
  const descMap: Record<string, string> = {
    占道经营: "AI 识别到人行道区域有流动摊贩占道经营，摊位占据约 2/3 人行通道，影响行人正常通行。识别置信度 0.92。",
    乱堆垃圾: "AI 识别到街角存在暴露垃圾堆，包含塑料袋、纸箱与餐厨废弃物，堆放面积约 2.5 ㎡，存在异味与市容影响。识别置信度 0.88。",
    共享单车占道: "AI 识别到共享单车无序停放占据盲道与人行道，约 12 辆车堆积，阻碍行人通行。识别置信度 0.95。",
    店外经营占道: "AI 识别到沿街商铺将商品摆出门店外墙经营，占用公共人行空间约 1.8 米宽。识别置信度 0.87。",
    无证户外广告: "AI 识别到建筑物外墙上存在未审批的户外广告喷绘，面积约 6 ㎡，存在视觉污染。识别置信度 0.81。",
    违规停放机动车: "AI 识别到机动车在禁停区域停放，车辆占用非机动车道，影响通行安全。识别置信度 0.76。",
    无照经营: "AI 识别到流动摊贩无营业执照从事经营活动，摊位位于人行横道附近。识别置信度 0.83。",
    施工占道: "AI 识别到道路施工未按审批范围作业，超出围挡占用机动车道约 1.5 米，存在交通隐患。识别置信度 0.90。",
  }
  recognitionEvents.forEach((evt, i) => {
    ;(evt as RecognitionEvent & { description: string }).description =
      descMap[evt.type] ?? `AI 识别到${evt.type}事件，具体情况需现场核实。`
    // 前 16 件 = 发生中，后 8 件 = 已消散
    ;(evt as RecognitionEvent & { status: RecognitionStatus }).status =
      i < 16 ? "发生中" : "已消散"
  })
}

// ─── 全量识别 · 人工审核与详情 ────────────────────────────────────────────────
// 审核结果只有「有效 / 无效」两项；判无效必须手填原因。
// 审核记录按事件编号累积，最新一条决定该事件当前的审核结果；无记录 = 待审核。
// （演示环境：审核记录保存在会话内，刷新后回到种子状态）

type ReviewResult = "有效" | "无效"

// 无效原因（固定选项；选「其他」需手填）
const NL_REASONS = [
  { code: "NL-01", text: "不属于事件范围" },
  { code: "NL-02", text: "重复上报（已存在主事件）" },
  { code: "NL-03", text: "证据不足以成立" },
  { code: "NL-99", text: "其他" },
]

interface ReviewRecord {
  result: ReviewResult
  by: string
  at: string
  reason?: string
}

const reviewLogs: Record<string, ReviewRecord[]> = {
  "DC-2026-20403": [{ result: "有效", by: "赵敏", at: "08-18 11:55" }],
  "DC-2026-20405": [
    {
      result: "无效",
      by: "张晓琳",
      at: "08-18 15:02",
      reason: "重复上报（已存在主事件）NL-02 · 主事件 DC-2026-20416",
    },
  ],
  "DC-2026-20410": [{ result: "有效", by: "赵敏", at: "08-17 13:40" }],
}

function latestReview(id: string): ReviewRecord | undefined {
  const log = reviewLogs[id]
  return log && log.length > 0 ? log[log.length - 1] : undefined
}

function ReviewChip({ id }: { id: string }) {
  const rev = latestReview(id)
  const meta = rev
    ? rev.result === "有效"
      ? { color: T.green, bg: "rgba(53,185,133,0.10)", border: "rgba(53,185,133,0.32)" }
      : { color: T.red, bg: "rgba(228,94,88,0.10)", border: "rgba(228,94,88,0.32)" }
    : { color: T.textMuted, bg: "transparent", border: T.border }
  return (
    <span
      title={rev ? `${rev.result} · 审核人 ${rev.by} · ${rev.at}${rev.reason ? ` · ${rev.reason}` : ""}` : "待审核"}
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: 4,
        fontSize: 11,
        padding: "3px 9px",
        borderRadius: 5,
        color: meta.color,
        backgroundColor: meta.bg,
        border: `1px solid ${meta.border}`,
        fontWeight: 600,
        whiteSpace: "nowrap",
      }}
    >
      <span style={{ width: 5, height: 5, borderRadius: "50%", backgroundColor: meta.color }} />
      {rev ? rev.result : "待审核"}
    </span>
  )
}

/** 多选下拉（checkbox 面板）：selected 为空 = 全部 */
function MultiDropdown({
  label,
  options,
  selected,
  onToggle,
  width = 158,
}: {
  label: string
  options: string[]
  selected: string[]
  onToggle: (opt: string) => void
  width?: number
}) {
  const [open, setOpen] = useState(false)
  const text =
    selected.length === 0
      ? `${label}：全部`
      : selected.length <= 2
        ? `${label}：${selected.join("、")}`
        : `${label}：已选 ${selected.length} 项`
  return (
    <div style={{ position: "relative" }}>
      <button
        onClick={() => setOpen((v) => !v)}
        style={{
          height: 30,
          padding: "0 10px",
          borderRadius: 7,
          border: `1px solid ${open ? T.primary : T.border}`,
          backgroundColor: open ? "rgba(50,109,255,0.06)" : "transparent",
          color: T.text,
          fontSize: 12,
          outline: "none",
          cursor: "pointer",
          display: "flex",
          alignItems: "center",
          gap: 8,
          width,
        }}
      >
        <span
          style={{
            flex: 1,
            textAlign: "left",
            overflow: "hidden",
            textOverflow: "ellipsis",
            whiteSpace: "nowrap",
          }}
        >
          {text}
        </span>
        <span style={{ fontSize: 9, color: T.textMuted, flexShrink: 0 }}>▾</span>
      </button>
      {open && (
        <>
          <div style={{ position: "fixed", inset: 0, zIndex: 60 }} onClick={() => setOpen(false)} />
          <div
            style={{
              position: "absolute",
              top: 36,
              left: 0,
              zIndex: 61,
              minWidth: width,
              border: `1px solid ${T.border}`,
              borderRadius: 9,
              backgroundColor: "var(--panel-solid, var(--card))",
              boxShadow: T.shadowLg,
              padding: 6,
              maxHeight: 264,
              overflowY: "auto",
            }}
          >
            {options.map((opt) => {
              const on = opt === "全部" ? selected.length === 0 : selected.includes(opt)
              return (
                <div
                  key={opt}
                  onClick={() => onToggle(opt)}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 8,
                    padding: "6px 8px",
                    borderRadius: 6,
                    cursor: "pointer",
                    fontSize: 12,
                    color: T.text,
                  }}
                  onMouseEnter={(e) => {
                    e.currentTarget.style.backgroundColor = "var(--control-bg-hover)"
                  }}
                  onMouseLeave={(e) => {
                    e.currentTarget.style.backgroundColor = "transparent"
                  }}
                >
                  <span
                    style={{
                      width: 14,
                      height: 14,
                      borderRadius: 4,
                      border: `1px solid ${on ? T.primary : T.borderStrong}`,
                      backgroundColor: on ? T.primary : "transparent",
                      color: T.cardSolid,
                      fontSize: 10,
                      lineHeight: "12px",
                      textAlign: "center",
                      flexShrink: 0,
                    }}
                  >
                    {on ? "✓" : ""}
                  </span>
                  {opt}
                </div>
              )
            })}
          </div>
        </>
      )}
    </div>
  )
}

function ReviewModal({
  evt,
  onClose,
  onSubmit,
}: {
  evt: RecognitionEvent
  onClose: () => void
  onSubmit: (result: ReviewResult, reason: string) => void
}) {
  const [result, setResult] = useState<ReviewResult>("有效")
  const [reasonSel, setReasonSel] = useState("")
  const [masterId, setMasterId] = useState("")
  const [otherReason, setOtherReason] = useState("")
  const [err, setErr] = useState("")
  // 无效原因（固定选项）；NL-02 需关联主事件编号；NL-99 其他需手填
  const reasonText =
    reasonSel === "NL-02"
      ? `重复上报（已存在主事件）NL-02${masterId.trim() ? ` · 主事件 ${masterId.trim()}` : ""}`
      : reasonSel === "NL-01"
        ? "不属于事件范围 NL-01"
        : reasonSel === "NL-03"
          ? "证据不足以成立 NL-03"
          : reasonSel === "NL-99"
            ? `其他${otherReason.trim() ? `：${otherReason.trim()}` : ""}`
            : ""
  return (
    <div
      onClick={onClose}
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 92,
        backgroundColor: "rgba(10,22,40,0.45)",
        backdropFilter: "blur(3px)",
        WebkitBackdropFilter: "blur(3px)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: 440,
          maxHeight: "84vh",
          overflow: "auto",
          borderRadius: 14,
          border: `1px solid ${T.border}`,
          backgroundColor: "var(--panel-solid, var(--card))",
          boxShadow: T.shadowLg,
          padding: "18px 20px 16px",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", marginBottom: 12 }}>
          <span style={{ fontSize: 15, fontWeight: 800, color: T.text }}>事件审核</span>
          <button
            onClick={onClose}
            style={{
              marginLeft: "auto",
              border: "none",
              background: "none",
              color: T.textMuted,
              fontSize: 16,
              cursor: "pointer",
              lineHeight: 1,
            }}
          >
            ×
          </button>
        </div>

        <div
          style={{
            display: "flex",
            gap: 12,
            padding: 10,
            borderRadius: 10,
            border: `1px solid ${T.border}`,
            backgroundColor: "var(--card-2)",
            marginBottom: 14,
          }}
        >
          <img
            src={evt.imgUrls[0]}
            alt={evt.type}
            style={{ width: 88, height: 60, borderRadius: 6, objectFit: "cover", flexShrink: 0 }}
          />
          <div style={{ display: "flex", flexDirection: "column", gap: 3, minWidth: 0 }}>
            <span style={{ fontFamily: T.mono, fontSize: 12, fontWeight: 800, color: T.text }}>{evt.id}</span>
            <span style={{ fontSize: 12, color: T.text, fontWeight: 600 }}>{evt.type}</span>
            <span style={{ fontSize: 11, color: T.textMuted }}>
              {evt.location} · {evt.time}
            </span>
          </div>
        </div>

        <div style={{ fontSize: 12, fontWeight: 700, color: T.text, marginBottom: 8 }}>审核结果</div>
        <div style={{ display: "flex", gap: 8, marginBottom: 14 }}>
          {(["有效", "无效"] as ReviewResult[]).map((r) => {
            const on = result === r
            const c = r === "有效" ? T.green : T.red
            return (
              <button
                key={r}
                onClick={() => {
                  setResult(r)
                  setErr("")
                }}
                style={{
                  flex: 1,
                  padding: "9px 0",
                  borderRadius: 9,
                  cursor: "pointer",
                  fontSize: 13,
                  fontWeight: 700,
                  color: on ? T.cardSolid : c,
                  backgroundColor: on ? c : "transparent",
                  border: `1px solid ${on ? c : T.border}`,
                  transition: "all 0.15s ease",
                }}
              >
                {r === "有效" ? "✓ " : "✕ "}
                {r}
              </button>
            )
          })}
        </div>

        {result === "无效" && (
          <div style={{ marginBottom: 14 }}>
            <div style={{ fontSize: 12, fontWeight: 700, color: T.text, marginBottom: 8 }}>
              无效原因<span style={{ color: T.red }}>（必选）</span>
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: 6, marginBottom: reasonSel === "NL-02" ? 8 : 0 }}>
              {NL_REASONS.map((r) => {
                const on = reasonSel === r.code
                return (
                  <button
                    key={r.code}
                    type="button"
                    onClick={() => {
                      setReasonSel(r.code)
                      setErr("")
                    }}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: 8,
                      padding: "8px 10px",
                      borderRadius: 8,
                      cursor: "pointer",
                      textAlign: "left",
                      fontSize: 12,
                      color: on ? T.primary : T.text,
                      border: `1px solid ${on ? "rgba(50,109,255,0.45)" : T.border}`,
                      backgroundColor: on ? "rgba(50,109,255,0.06)" : "transparent",
                    }}
                  >
                    <span
                      style={{
                        width: 14,
                        height: 14,
                        borderRadius: "50%",
                        border: `1px solid ${on ? T.primary : T.borderStrong}`,
                        backgroundColor: on ? T.primary : "transparent",
                        flexShrink: 0,
                      }}
                    />
                    {r.text} {r.code}
                  </button>
                )
              })}
            </div>
            {reasonSel === "NL-02" && (
              <input
                value={masterId}
                onChange={(e) => {
                  setMasterId(e.target.value)
                  setErr("")
                }}
                placeholder="关联主事件编号（必填），如 DC-2026-20555"
                style={{
                  width: "100%",
                  padding: "8px 10px",
                  borderRadius: 8,
                  border: `1px solid ${err && !masterId.trim() ? T.red : T.border}`,
                  backgroundColor: "transparent",
                  color: T.text,
                  fontSize: 12,
                  outline: "none",
                  fontFamily: T.mono,
                  boxSizing: "border-box",
                }}
              />
            )}
            {reasonSel === "NL-99" && (
              <input
                value={otherReason}
                onChange={(e) => {
                  setOtherReason(e.target.value)
                  setErr("")
                }}
                placeholder="请填写具体原因（必填）"
                style={{
                  width: "100%",
                  padding: "8px 10px",
                  borderRadius: 8,
                  border: `1px solid ${err && !otherReason.trim() ? T.red : T.border}`,
                  backgroundColor: "transparent",
                  color: T.text,
                  fontSize: 12,
                  outline: "none",
                  boxSizing: "border-box",
                }}
              />
            )}
          </div>
        )}

        <div style={{ fontSize: 11, color: T.textMuted, lineHeight: 1.7, marginBottom: 6 }}>
          审核保存后立即生效：结果回显在列表与事件详情；判「无效」的事件不进入立案与派发。
        </div>
        {err && <div style={{ fontSize: 11, color: T.red, marginBottom: 6 }}>{err}</div>}

        <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 10 }}>
          <button
            onClick={onClose}
            style={{
              padding: "8px 16px",
              borderRadius: 8,
              border: `1px solid ${T.border}`,
              backgroundColor: "transparent",
              color: T.textSub,
              fontSize: 12,
              cursor: "pointer",
            }}
          >
            取消
          </button>
          <button
            onClick={() => {
              if (result === "无效") {
                if (!reasonSel) {
                  setErr("判「无效」必须选择无效原因")
                  return
                }
                if (reasonSel === "NL-02" && !masterId.trim()) {
                  setErr("重复上报（NL-02）必须填写关联主事件编号")
                  return
                }
                if (reasonSel === "NL-99" && !otherReason.trim()) {
                  setErr("选择「其他」必须填写具体原因")
                  return
                }
              }
              onSubmit(result, result === "无效" ? reasonText : "")
            }}
            style={{
              padding: "8px 18px",
              borderRadius: 8,
              border: "none",
              background: `linear-gradient(135deg, ${T.primary} 0%, #5A8BFF 100%)`,
              color: "#fff",
              fontSize: 12,
              fontWeight: 700,
              cursor: "pointer",
              boxShadow: "0 4px 12px rgba(50,109,255,0.25)",
            }}
          >
            提交审核
          </button>
        </div>
      </div>
    </div>
  )
}

function RecDetailDrawer({
  evt,
  onClose,
  onViewImg,
  onSubmitReview,
}: {
  evt: RecognitionEvent
  onClose: () => void
  onViewImg: (img: string) => void
  onSubmitReview: (result: ReviewResult, reason?: string) => void
}) {
  const log = [...(reviewLogs[evt.id] ?? [])].reverse()
  const latest = latestReview(evt.id)

  // 三阶段图片
  const imgBefore = eventImage(evt.type, "before")
  const imgDuring = eventImage(evt.type, "during")
  const imgAfter = eventImage(evt.type, "after")
  const afterLabel = evt.status === "已消散" ? "已消散" : "当前"

  const [imgTab, setImgTab] = useState<"before" | "during" | "after">("during")
  const tabs: { key: "before" | "during" | "after"; label: string; src: string }[] = [
    { key: "before", label: "发生前", src: imgBefore },
    { key: "during", label: "发生中", src: imgDuring },
    { key: "after", label: afterLabel, src: imgAfter },
  ]
  const currentImg = tabs.find((t) => t.key === imgTab)!.src

  // 底部审核面板状态（无效原因固定选项；NL-02 需关联主事件编号；NL-99 其他需手填）
  const [reviewResult, setReviewResult] = useState<ReviewResult | null>(null)
  const [reasonSel, setReasonSel] = useState("")
  const [masterId, setMasterId] = useState("")
  const [otherReason, setOtherReason] = useState("")
  const [submitting, setSubmitting] = useState(false)
  const reviewReason =
    reasonSel === "NL-02"
      ? `重复上报（已存在主事件）NL-02${masterId.trim() ? ` · 主事件 ${masterId.trim()}` : ""}`
      : reasonSel === "NL-01"
        ? "不属于事件范围 NL-01"
        : reasonSel === "NL-03"
          ? "证据不足以成立 NL-03"
          : reasonSel === "NL-99"
            ? `其他${otherReason.trim() ? `：${otherReason.trim()}` : ""}`
            : ""
  const reasonReady =
    reviewResult === "无效"
      ? !!reasonSel &&
        (reasonSel !== "NL-02" || !!masterId.trim()) &&
        (reasonSel !== "NL-99" || !!otherReason.trim())
      : true

  function handleSubmit() {
    if (!reviewResult) return
    if (reviewResult === "无效" && !reasonReady) return
    setSubmitting(true)
    setTimeout(() => {
      onSubmitReview(reviewResult, reviewResult === "无效" ? reviewReason : undefined)
      setSubmitting(false)
      setReviewResult(null)
      setReasonSel("")
      setMasterId("")
      setOtherReason("")
    }, 200)
  }

  const info: [string, string][] = [
    ["事件编号", evt.id],
    ["事件类型", evt.type],
    ["事件等级", evt.level],
    ["发生位置", evt.location],
    ["发生时间", evt.time],
    ["识别相机", evt.camera],
    ["AI 处理状态", evt.agentStatus],
  ]

  return (
    <div
      onClick={onClose}
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 91,
        backgroundColor: "rgba(10,22,40,0.45)",
        backdropFilter: "blur(3px)",
        WebkitBackdropFilter: "blur(3px)",
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          position: "absolute",
          top: 0,
          right: 0,
          height: "100%",
          width: 480,
          maxWidth: "94vw",
          backgroundColor: "var(--panel-solid, var(--card))",
          borderLeft: `1px solid ${T.border}`,
          boxShadow: T.shadowLg,
          display: "flex",
          flexDirection: "column",
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 10,
            padding: "14px 20px",
            borderBottom: `1px solid ${T.border}`,
            flexShrink: 0,
          }}
        >
          <span style={{ fontSize: 15, fontWeight: 800, color: T.text }}>事件详情</span>
          <ReviewChip id={evt.id} />
          <button
            onClick={onClose}
            style={{
              marginLeft: "auto",
              border: "none",
              background: "none",
              color: T.textMuted,
              fontSize: 18,
              cursor: "pointer",
              lineHeight: 1,
              width: 28,
              height: 28,
              borderRadius: 6,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
            }}
            onMouseEnter={(e) => {
              e.currentTarget.style.backgroundColor = "var(--hover-bg, rgba(50,109,255,0.06))"
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.backgroundColor = "transparent"
            }}
          >
            ×
          </button>
        </div>

        <div style={{ flex: 1, overflowY: "auto" }}>
          {/* ── 图片区（顶部，tab 切换 + 点击放大 + 发生中有识别框） ── */}
          <div style={{ padding: "14px 20px 0" }}>
            <div
              style={{
                position: "relative",
                width: "100%",
                maxHeight: 340,
                aspectRatio: "16 / 10",
                borderRadius: 10,
                overflow: "hidden",
                border: `1px solid ${T.border}`,
                backgroundColor: "#000",
                cursor: "zoom-in",
              }}
              onClick={() => onViewImg(currentImg)}
              title="点击查看大图"
            >
              <img
                src={currentImg}
                alt={`${evt.type} ${tabs.find((t) => t.key === imgTab)?.label}`}
                style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }}
              />
              {/* 发生中阶段的识别框 */}
              {imgTab === "during" && (
                <div
                  style={{
                    position: "absolute",
                    left: "22%",
                    top: "35%",
                    width: "58%",
                    height: "48%",
                    border: `2px solid ${T.red}`,
                    borderRadius: 4,
                    boxShadow: `0 0 0 1px rgba(0,0,0,0.15), inset 0 0 0 1px rgba(255,255,255,0.25)`,
                    pointerEvents: "none",
                  }}
                >
                  <div
                    style={{
                      position: "absolute",
                      top: -1,
                      left: -1,
                      transform: "translateY(-100%)",
                      backgroundColor: T.red,
                      color: "#fff",
                      fontSize: 10,
                      fontWeight: 700,
                      padding: "2px 8px",
                      borderRadius: "4px 4px 0 0",
                      letterSpacing: 0.3,
                    }}
                  >
                    {evt.type}
                  </div>
                  {/* 四角装饰 */}
                  {[
                    { left: -1, top: -1, borderTop: "3px solid #fff", borderLeft: "3px solid #fff" },
                    { right: -1, top: -1, borderTop: "3px solid #fff", borderRight: "3px solid #fff" },
                    { left: -1, bottom: -1, borderBottom: "3px solid #fff", borderLeft: "3px solid #fff" },
                    { right: -1, bottom: -1, borderBottom: "3px solid #fff", borderRight: "3px solid #fff" },
                  ].map((s, i) => (
                    <div
                      key={i}
                      style={{
                        position: "absolute",
                        width: 12,
                        height: 12,
                        ...s,
                      }}
                    />
                  ))}
                </div>
              )}
              {/* 时间角标 */}
              <div
                style={{
                  position: "absolute",
                  left: 12,
                  bottom: 12,
                  backgroundColor: "rgba(0,0,0,0.55)",
                  color: "#fff",
                  fontSize: 11,
                  padding: "3px 10px",
                  borderRadius: 6,
                  backdropFilter: "blur(4px)",
                }}
              >
                {evt.camera} · {evt.time}
              </div>
            </div>

            {/* tab 切换 */}
            <div
              style={{
                display: "flex",
                gap: 8,
                marginTop: 10,
              }}
            >
              {tabs.map((t) => {
                const active = imgTab === t.key
                return (
                  <button
                    key={t.key}
                    onClick={() => setImgTab(t.key)}
                    style={{
                      flex: 1,
                      padding: "8px 0",
                      border: `1px solid ${active ? T.primary : T.border}`,
                      borderRadius: 8,
                      backgroundColor: active ? "rgba(50,109,255,0.08)" : "transparent",
                      color: active ? T.primary : T.textSub,
                      fontSize: 12,
                      fontWeight: active ? 700 : 500,
                      cursor: "pointer",
                      transition: "all 0.15s",
                    }}
                  >
                    {t.label}
                  </button>
                )
              })}
            </div>
          </div>

          {/* ── 事件基本信息 ── */}
          <div style={{ padding: "18px 20px 0" }}>
            <div
              style={{
                fontSize: 13,
                fontWeight: 700,
                color: T.text,
                marginBottom: 10,
                display: "flex",
                alignItems: "center",
                gap: 8,
              }}
            >
              <span
                style={{
                  width: 3,
                  height: 14,
                  borderRadius: 2,
                  background: `linear-gradient(180deg, ${T.primary} 0%, #7EA8FF 100%)`,
                }}
              />
              事件基本信息
            </div>
            <div
              style={{
                border: `1px solid ${T.border}`,
                borderRadius: 10,
                backgroundColor: "var(--card-2)",
                padding: "2px 14px",
              }}
            >
              {info.map(([k, v], idx) => (
                <div
                  key={k}
                  style={{
                    display: "flex",
                    gap: 12,
                    padding: "9px 0",
                    borderBottom: idx < info.length - 1 ? `1px dashed ${T.border}` : "none",
                    fontSize: 12,
                    alignItems: "baseline",
                  }}
                >
                  <span style={{ width: 84, flexShrink: 0, color: T.textMuted }}>{k}</span>
                  <span style={{ color: T.text, fontWeight: 500, lineHeight: 1.55, flex: 1 }}>
                    {v}
                  </span>
                </div>
              ))}
            </div>
          </div>

          {/* ── 事件描述 ── */}
          <div style={{ padding: "18px 20px 0" }}>
            <div
              style={{
                fontSize: 13,
                fontWeight: 700,
                color: T.text,
                marginBottom: 10,
                display: "flex",
                alignItems: "center",
                gap: 8,
              }}
            >
              <span
                style={{
                  width: 3,
                  height: 14,
                  borderRadius: 2,
                  background: `linear-gradient(180deg, #FF7A42 0%, #FFB37A 100%)`,
                }}
              />
              事件描述
            </div>
            <div
              style={{
                border: `1px solid ${T.border}`,
                borderRadius: 10,
                backgroundColor: "var(--card-2)",
                padding: "12px 14px",
                fontSize: 12,
                lineHeight: 1.7,
                color: T.text,
              }}
            >
              {evt.description}
            </div>
          </div>

          {/* ── 事件审核信息 ── */}
          <div style={{ padding: "18px 20px 24px" }}>
            <div
              style={{
                fontSize: 13,
                fontWeight: 700,
                color: T.text,
                marginBottom: 10,
                display: "flex",
                alignItems: "center",
                gap: 8,
              }}
            >
              <span
                style={{
                  width: 3,
                  height: 14,
                  borderRadius: 2,
                  background: `linear-gradient(180deg, ${T.green} 0%, #67E0A3 100%)`,
                }}
              />
              事件审核信息
              {log.length > 0 && (
                <span style={{ fontSize: 11, color: T.textMuted, fontWeight: 400, marginLeft: "auto" }}>
                  共 {log.length} 条记录
                </span>
              )}
            </div>

            {/* 最新审核结果摘要卡 */}
            {latest ? (
              <div
                style={{
                  border: `1px solid ${latest.result === "有效" ? "rgba(53,185,133,0.30)" : "rgba(228,94,88,0.30)"}`,
                  borderRadius: 10,
                  padding: "12px 14px",
                  marginBottom: 10,
                  background:
                    latest.result === "有效"
                      ? "linear-gradient(135deg, rgba(53,185,133,0.08) 0%, rgba(53,185,133,0.02) 100%)"
                      : "linear-gradient(135deg, rgba(228,94,88,0.08) 0%, rgba(228,94,88,0.02) 100%)",
                }}
              >
                <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                  <span
                    style={{
                      fontSize: 12,
                      fontWeight: 700,
                      color: latest.result === "有效" ? T.green : T.red,
                      backgroundColor:
                        latest.result === "有效" ? "rgba(53,185,133,0.14)" : "rgba(228,94,88,0.14)",
                      border: `1px solid ${latest.result === "有效" ? "rgba(53,185,133,0.35)" : "rgba(228,94,88,0.35)"}`,
                      padding: "3px 10px",
                      borderRadius: 6,
                    }}
                  >
                    {latest.result}
                  </span>
                  <span style={{ fontSize: 11, color: T.textMuted, marginLeft: "auto" }}>
                    审核人 {latest.by}
                  </span>
                </div>
                {latest.reason && (
                  <div style={{ fontSize: 12, color: T.text, marginTop: 9, lineHeight: 1.6 }}>
                    <span style={{ color: T.textMuted }}>
                      {latest.result === "无效" ? "无效原因：" : "确认理由："}
                    </span>
                    {latest.reason}
                  </div>
                )}
                <div style={{ fontSize: 11, color: T.textMuted, marginTop: 8, fontFamily: T.mono }}>
                  审核时间：{latest.at}
                </div>
              </div>
            ) : (
              <div
                style={{
                  padding: "22px 0",
                  textAlign: "center",
                  fontSize: 12,
                  color: T.textMuted,
                  border: `1px dashed ${T.border}`,
                  borderRadius: 10,
                  marginBottom: 10,
                  backgroundColor: "var(--card-2)",
                }}
              >
                待审核 —— 点击下方「去审核」提交审核结果
              </div>
            )}

            {/* 历史审核记录 */}
            {log.length > 1 && (
              <>
                <div style={{ fontSize: 11, color: T.textMuted, marginBottom: 6, marginTop: 4 }}>
                  历史记录
                </div>
                {log.slice(1).map((r, idx) => {
                  const c = r.result === "有效" ? T.green : T.red
                  const no = (reviewLogs[evt.id]?.length ?? 0) - idx - 1
                  return (
                    <div
                      key={idx}
                      style={{
                        border: `1px solid ${T.border}`,
                        borderRadius: 8,
                        padding: "8px 12px",
                        marginBottom: 6,
                        backgroundColor: "var(--card-2)",
                        opacity: 0.75,
                      }}
                    >
                      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                        <span style={{ fontFamily: T.mono, fontSize: 10, color: T.textMuted }}>#{no}</span>
                        <span
                          style={{
                            fontSize: 10,
                            fontWeight: 700,
                            color: c,
                            backgroundColor:
                              r.result === "有效" ? "rgba(53,185,133,0.10)" : "rgba(228,94,88,0.10)",
                            border: `1px solid ${r.result === "有效" ? "rgba(53,185,133,0.30)" : "rgba(228,94,88,0.30)"}`,
                            padding: "1px 7px",
                            borderRadius: 4,
                          }}
                        >
                          {r.result}
                        </span>
                        <span
                          style={{ fontSize: 10, color: T.textMuted, marginLeft: "auto", fontFamily: T.mono }}
                        >
                          {r.by} · {r.at}
                        </span>
                      </div>
                      {r.reason && (
                        <div style={{ fontSize: 11, color: T.textSub, marginTop: 5, lineHeight: 1.55 }}>
                          原因：{r.reason}
                        </div>
                      )}
                    </div>
                  )
                })}
              </>
            )}
          </div>
        </div>

        <div
          style={{
            padding: "14px 20px 18px",
            borderTop: `1px solid ${T.border}`,
            flexShrink: 0,
            backgroundColor: "var(--panel-solid, var(--card))",
          }}
        >
          <div style={{ fontSize: 12, fontWeight: 700, color: T.text, marginBottom: 10 }}>
            审核操作
          </div>
          <div style={{ display: "flex", gap: 10, marginBottom: 10 }}>
            <button
              onClick={() => setReviewResult("有效")}
              style={{
                flex: 1,
                padding: "9px 0",
                borderRadius: 8,
                border: `1px solid ${reviewResult === "有效" ? "rgba(53,185,133,0.50)" : T.border}`,
                backgroundColor:
                  reviewResult === "有效" ? "rgba(53,185,133,0.10)" : "var(--card-2)",
                color: reviewResult === "有效" ? T.green : T.text,
                fontSize: 12,
                fontWeight: reviewResult === "有效" ? 700 : 500,
                cursor: "pointer",
                transition: "all 0.15s",
              }}
            >
              ✓ 有效
            </button>
            <button
              onClick={() => setReviewResult("无效")}
              style={{
                flex: 1,
                padding: "9px 0",
                borderRadius: 8,
                border: `1px solid ${reviewResult === "无效" ? "rgba(228,94,88,0.50)" : T.border}`,
                backgroundColor:
                  reviewResult === "无效" ? "rgba(228,94,88,0.10)" : "var(--card-2)",
                color: reviewResult === "无效" ? T.red : T.text,
                fontSize: 12,
                fontWeight: reviewResult === "无效" ? 700 : 500,
                cursor: "pointer",
                transition: "all 0.15s",
              }}
            >
              ✕ 无效
            </button>
          </div>
          {reviewResult === "无效" && (
            <>
              <div style={{ fontSize: 11, fontWeight: 700, color: T.text, marginBottom: 6 }}>
                无效原因（必选）
              </div>
              <div style={{ display: "flex", flexDirection: "column", gap: 6, marginBottom: reasonSel === "NL-02" ? 8 : 10 }}>
                {NL_REASONS.map((r) => {
                  const on = reasonSel === r.code
                  return (
                    <button
                      key={r.code}
                      type="button"
                      onClick={() => setReasonSel(r.code)}
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: 8,
                        padding: "8px 10px",
                        borderRadius: 8,
                        cursor: "pointer",
                        textAlign: "left",
                        fontSize: 12,
                        color: on ? T.primary : T.text,
                        border: `1px solid ${on ? "rgba(50,109,255,0.45)" : T.border}`,
                        backgroundColor: on ? "rgba(50,109,255,0.06)" : "var(--card-2)",
                      }}
                    >
                      <span
                        style={{
                          width: 14,
                          height: 14,
                          borderRadius: "50%",
                          border: `1px solid ${on ? T.primary : T.borderStrong}`,
                          backgroundColor: on ? T.primary : "transparent",
                          flexShrink: 0,
                        }}
                      />
                      {r.text} {r.code}
                    </button>
                  )
                })}
              </div>
              {reasonSel === "NL-02" && (
                <input
                  value={masterId}
                  onChange={(e) => setMasterId(e.target.value)}
                  placeholder="关联主事件编号（必填），如 DC-2026-20555"
                  style={{
                    width: "100%",
                    boxSizing: "border-box",
                    padding: "8px 12px",
                    borderRadius: 8,
                    border: `1px solid ${T.border}`,
                    backgroundColor: "var(--card-2)",
                    color: T.text,
                    fontSize: 12,
                    outline: "none",
                    fontFamily: T.mono,
                    marginBottom: 10,
                  }}
                />
              )}
              {reasonSel === "NL-99" && (
                <input
                  value={otherReason}
                  onChange={(e) => setOtherReason(e.target.value)}
                  placeholder="请填写具体原因（必填）"
                  style={{
                    width: "100%",
                    boxSizing: "border-box",
                    padding: "8px 12px",
                    borderRadius: 8,
                    border: `1px solid ${T.border}`,
                    backgroundColor: "var(--card-2)",
                    color: T.text,
                    fontSize: 12,
                    outline: "none",
                    marginBottom: 10,
                  }}
                />
              )}
            </>
          )}
          {reviewResult === "有效" && (
            <textarea
              onChange={() => { /* 确认理由选填，演示环境不做持久化 */ }}
              placeholder="确认理由（选填，可留空）"
              rows={2}
              style={{
                width: "100%",
                boxSizing: "border-box",
                padding: "8px 12px",
                borderRadius: 8,
                border: `1px solid ${T.border}`,
                backgroundColor: "var(--card-2)",
                color: T.text,
                fontSize: 12,
                lineHeight: 1.5,
                resize: "none",
                outline: "none",
                marginBottom: 10,
                fontFamily: "inherit",
              }}
            />
          )}
          <div style={{ display: "flex", gap: 8 }}>
            <button
              onClick={onClose}
              style={{
                padding: "8px 18px",
                borderRadius: 8,
                border: `1px solid ${T.border}`,
                backgroundColor: "transparent",
                color: T.textSub,
                fontSize: 12,
                cursor: "pointer",
              }}
            >
              关闭
            </button>
            <button
              onClick={handleSubmit}
              disabled={!reviewResult || !reasonReady || submitting}
              style={{
                flex: 1,
                padding: "8px 20px",
                borderRadius: 8,
                border: "none",
                background:
                  reviewResult && reasonReady
                    ? `linear-gradient(135deg, ${T.primary} 0%, #5A8BFF 100%)`
                    : "#B8C4D6",
                color: "#fff",
                fontSize: 12,
                fontWeight: 700,
                cursor:
                  reviewResult && reasonReady && !submitting
                    ? "pointer"
                    : "not-allowed",
                opacity: submitting ? 0.7 : 1,
                boxShadow:
                  reviewResult && reasonReady
                    ? "0 4px 12px rgba(50,109,255,0.25)"
                    : "none",
              }}
            >
              {submitting ? "提交中…" : "提交审核"}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}

function RecognitionInbox({
  onView,
  onFilteredCount,
}: {
  onView: (img: string) => void
  /** 页签数字 = 当前筛选下的识别条数（MD《AI实时治理》§1）：筛选结果上报给页签栏 */
  onFilteredCount?: (n: number) => void
}) {
  const [query, setQuery] = useState("")
  const [typeSel, setTypeSel] = useState<string[]>([])
  const [reviewSel, setReviewSel] = useState<string[]>([])
  const [range, setRange] = useState("all")
  const [detailEvt, setDetailEvt] = useState<RecognitionEvent | null>(null)
  const [toast, setToast] = useState("")
  const [, tick] = useReducer((n: number) => n + 1, 0)

  useEffect(() => {
    if (!toast) return
    const t = window.setTimeout(() => setToast(""), 2600)
    return () => window.clearTimeout(t)
  }, [toast])

  const filtered = recognitionEvents
    .filter((e) => (typeSel.length === 0 ? true : typeSel.includes(e.type)))
    .filter((e) => {
      if (reviewSel.length === 0) return true
      const r = latestReview(e.id)
      return reviewSel.includes(r ? r.result : "待审核")
    })
    .filter((e) => {
      if (range === "all") return true
      const d = e.time.slice(0, 5)
      if (range === "today") return d === "08-18"
      if (range === "3d") return d >= "08-16"
      return d >= "08-12"
    })
    .filter((e) => {
      const q = query.trim().toLowerCase()
      if (!q) return true
      return (
        e.location.toLowerCase().includes(q) ||
        e.camera.toLowerCase().includes(q) ||
        e.id.toLowerCase().includes(q)
      )
    })

  const hasFilter =
    query.trim() !== "" || typeSel.length > 0 || reviewSel.length > 0 || range !== "all"
  const REC_COLS = "72px 114px 104px 1.1fr 100px 92px 96px 132px"

  function toggleTypeSel(t: string) {
    setTypeSel((prev) => (prev.includes(t) ? prev.filter((x) => x !== t) : [...prev, t]))
  }
  // 审核结果多选：「全部」独占，勾选任一具体项即取消「全部」
  function toggleReviewSel(o: string) {
    if (o === "全部") {
      setReviewSel([])
      return
    }
    setReviewSel((prev) => (prev.includes(o) ? prev.filter((x) => x !== o) : [...prev, o]))
  }
  function submitReview(eventId: string, result: ReviewResult, reason?: string) {
    const existing = reviewLogs[eventId]
    // 并发场景演示：该线索在提交时已被其他审核人处理 → 展示已生效结果，不再追加记录
    if (existing && existing.length > 0) {
      setToast("该线索已被审核，以下为已生效结果。")
      return
    }
    const log = reviewLogs[eventId] ?? (reviewLogs[eventId] = [])
    const now = new Date()
    const p = (n: number) => String(n).padStart(2, "0")
    log.push({
      result,
      by: "张晓琳",
      at: `${p(now.getMonth() + 1)}-${p(now.getDate())} ${p(now.getHours())}:${p(now.getMinutes())}`,
      ...(reason ? { reason } : {}),
    })
    tick()
    setToast(
      result === "有效"
        ? "已确认有效，已进入待立案。"
        : "已记录无效结论，事件已归档至事件档案。",
    )
  }

  const controlStyle: React.CSSProperties = {
    height: 30,
    padding: "0 10px",
    borderRadius: 7,
    border: `1px solid ${T.border}`,
    backgroundColor: "transparent",
    color: T.text,
    fontSize: 12,
    outline: "none",
  }

  useEffect(() => {
    onFilteredCount?.(filtered.length)
  }, [filtered.length, onFilteredCount])

  return (
    <div
      style={{
        flex: 1,
        display: "flex",
        flexDirection: "column",
        minHeight: 0,
      }}
    >
      <div
        style={{
          padding: "10px 16px",
          borderBottom: `1px solid ${T.border}`,
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 12,
          flexWrap: "wrap",
          flexShrink: 0,
        }}
      >
        <span style={{ fontSize: 12, color: T.text }}>
          当前相机识别共 {recognitionEvents.length} 条，筛选命中{" "}
          <span
            style={{
              fontFamily: T.mono,
              fontWeight: 800,
              color: T.primary,
            }}
          >
            {filtered.length}
          </span>{" "}
          条。
        </span>
        <span style={{ fontSize: 11, color: T.textMuted, display: "inline-flex", alignItems: "center", gap: 8 }}>
          全量线索由有权限审核人直接审核，不进入领取。审核通过后进入待立案；判无效后归档至事件档案。
          {/* 全量识别规则（RT_RULES.recognition）：悬停浮出 */}
          <RuleChip rules={RT_RULES} id="recognition" label="规则" />
        </span>
      </div>

      <div
        style={{
          padding: "10px 16px",
          borderBottom: `1px solid ${T.border}`,
          display: "flex",
          alignItems: "center",
          gap: 8,
          flexWrap: "wrap",
          flexShrink: 0,
        }}
      >
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="模糊检索：位置 / 相机 / 事件编号"
          style={{ ...controlStyle, width: 240 }}
        />
        <MultiDropdown
          label="审核结果"
          options={["全部", "有效", "无效", "待审核"]}
          selected={reviewSel}
          onToggle={toggleReviewSel}
          width={150}
        />
        <MultiDropdown
          label="事件类型"
          options={["全部", ...REC_TYPE_OPTIONS]}
          selected={typeSel}
          onToggle={toggleTypeSel}
          width={150}
        />
        <select
          value={range}
          onChange={(e) => setRange(e.target.value)}
          style={{ ...controlStyle, minWidth: 110 }}
        >
          <option value="all">全部时间</option>
          <option value="today">今日</option>
          <option value="3d">近3日</option>
          <option value="7d">近7日</option>
        </select>
        {hasFilter && (
          <button
            onClick={() => {
              setQuery("")
              setTypeSel([])
              setReviewSel([])
              setRange("all")
            }}
            style={{
              height: 30,
              padding: "0 12px",
              borderRadius: 7,
              border: "none",
              backgroundColor: T.card2,
              color: T.textMuted,
              fontSize: 12,
              cursor: "pointer",
            }}
          >
            重置
          </button>
        )}
      </div>

      <div style={{ flex: 1, overflow: "auto", padding: 12 }}>
        <div
          style={{
            border: `1px solid ${T.border}`,
            borderRadius: 12,
            overflow: "hidden",
            backgroundColor: "var(--row-bg)",
            backdropFilter: "blur(8px)",
            WebkitBackdropFilter: "blur(8px)",
            boxShadow: "0 8px 24px rgba(22,45,77,0.06)",
          }}
        >
          <div
            style={{
              display: "grid",
              gridTemplateColumns: REC_COLS,
              padding: "12px 16px",
              backgroundColor: "var(--card-2)",
              borderBottom: `1px solid ${T.border}`,
              fontSize: 12,
              color: T.textMuted,
              fontWeight: 700,
              letterSpacing: "0.02em",
            }}
          >
            <span>相机缩略图</span>
            <span>事件编号</span>
            <span>事件类型</span>
            <span>发生位置</span>
            <span>审核结果</span>
            <span>事件状态</span>
            <span>发生时间</span>
            <span style={{ textAlign: "center" }}>操作</span>
          </div>
          {filtered.length === 0 ? (
            <div
              style={{
                padding: "48px 0",
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                justifyContent: "center",
                gap: 8,
                color: T.textMuted,
                fontSize: 12,
              }}
            >
              <span>未命中检索条件的事件</span>
              {hasFilter && (
                <button
                  onClick={() => {
                    setQuery("")
                    setTypeSel([])
                    setReviewSel([])
                    setRange("all")
                  }}
                  style={{
                    fontSize: 12,
                    color: T.primary,
                    border: "none",
                    backgroundColor: "transparent",
                    cursor: "pointer",
                    fontWeight: 700,
                  }}
                >
                  清除筛选条件
                </button>
              )}
            </div>
          ) : (
            filtered.map((evt) => {
              const meta = REC_STATUS_META[evt.status]
              return (
                <div
                  key={evt.id}
                  style={{
                    display: "grid",
                    gridTemplateColumns: REC_COLS,
                    alignItems: "center",
                    padding: "10px 16px",
                    borderBottom: `1px solid ${T.border}`,
                    transition: "all 0.2s ease",
                    backgroundColor: "transparent",
                  }}
                  onMouseEnter={(e) => {
                    e.currentTarget.style.backgroundColor =
                      "var(--control-bg-hover)"
                  }}
                  onMouseLeave={(e) => {
                    e.currentTarget.style.backgroundColor = "transparent"
                  }}
                >
                  <button
                    onClick={() => onView(evt.imgUrls[0])}
                    title={`相机 ${evt.camera}`}
                    style={{
                      width: 56,
                      height: 38,
                      borderRadius: 6,
                      overflow: "hidden",
                      flexShrink: 0,
                      border: "none",
                      padding: 0,
                      cursor: "pointer",
                      background: "transparent",
                      display: "block",
                      boxShadow: "0 2px 8px rgba(22,45,77,0.08)",
                      transition: "transform 0.2s ease",
                    }}
                    onMouseEnter={(e) => {
                      e.currentTarget.style.transform = "scale(1.05)"
                    }}
                    onMouseLeave={(e) => {
                      e.currentTarget.style.transform = "scale(1)"
                    }}
                  >
                    <img
                      src={evt.imgUrls[0]}
                      alt={evt.type}
                      style={{
                        width: "100%",
                        height: "100%",
                        objectFit: "cover",
                      }}
                    />
                  </button>
                  <span
                    style={{
                      fontFamily: T.mono,
                      fontSize: 12,
                      color: T.text,
                      fontWeight: 700,
                    }}
                  >
                    {evt.id}
                  </span>
                  <span
                    style={{ fontSize: 12, color: T.text, fontWeight: 600 }}
                  >
                    {evt.type}
                  </span>
                  <span style={{ fontSize: 12, color: T.textMuted }}>
                    {evt.location}
                  </span>
                  <div>
                    <ReviewChip id={evt.id} />
                  </div>
                  <div>
                    <span
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 4,
                        fontSize: 11,
                        padding: "3px 9px",
                        borderRadius: 5,
                        color: meta.color,
                        backgroundColor: meta.bg,
                        border: `1px solid ${meta.border}`,
                        fontWeight: 600,
                        whiteSpace: "nowrap",
                        boxShadow: "inset 0 1px 0 rgba(255,255,255,0.4)",
                      }}
                    >
                      <span
                        style={{
                          width: 5,
                          height: 5,
                          borderRadius: "50%",
                          backgroundColor: meta.color,
                        }}
                      />
                      {evt.status}
                    </span>
                  </div>
                  <span
                    style={{
                      fontSize: 12,
                      color: T.textMuted,
                      fontFamily: T.mono,
                      fontWeight: 500,
                    }}
                  >
                    {evt.time}
                  </span>
                  <div
                    style={{
                      display: "flex",
                      gap: 6,
                      justifyContent: "center",
                      alignItems: "center",
                    }}
                  >
                    <button
                      onClick={() => setDetailEvt(evt)}
                      style={{
                        fontSize: 12,
                        fontWeight: 600,
                        color: T.textMuted,
                        border: `1px solid ${T.border}`,
                        backgroundColor: "transparent",
                        borderRadius: 6,
                        padding: "4px 12px",
                        cursor: "pointer",
                        transition: "all 0.2s ease",
                      }}
                      onMouseEnter={(e) => {
                        e.currentTarget.style.color = T.text
                        e.currentTarget.style.borderColor = T.borderStrong
                      }}
                      onMouseLeave={(e) => {
                        e.currentTarget.style.color = T.textMuted
                        e.currentTarget.style.borderColor = T.border
                      }}
                    >
                      详情
                    </button>
                    {/* 已审核为「有效 / 无效」的行不再重复审核：只保留「详情」 */}
                    {!latestReview(evt.id) && (
                      <button
                        onClick={() => setDetailEvt(evt)}
                        style={{
                          fontSize: 12,
                          fontWeight: 600,
                          color: T.primary,
                          border: "1px solid rgba(50,109,255,0.40)",
                          backgroundColor: "rgba(50,109,255,0.06)",
                          borderRadius: 6,
                          padding: "4px 12px",
                          cursor: "pointer",
                          transition: "all 0.2s ease",
                        }}
                        onMouseEnter={(e) => {
                          e.currentTarget.style.backgroundColor =
                            "rgba(50,109,255,0.14)"
                        }}
                        onMouseLeave={(e) => {
                          e.currentTarget.style.backgroundColor =
                            "rgba(50,109,255,0.06)"
                        }}
                      >
                        审核
                      </button>
                    )}
                  </div>
                </div>
              )
            })
          )}
        </div>
        <div
          style={{
            paddingTop: 10,
            fontSize: 11,
            color: T.textMuted,
            textAlign: "center",
          }}
        >
          已加载全部 {recognitionEvents.length} 条相机识别记录
        </div>
      </div>

      {detailEvt && (
        <RecDetailDrawer
          evt={detailEvt}
          onClose={() => setDetailEvt(null)}
          onViewImg={onView}
          onSubmitReview={(result, reason) => {
            submitReview(detailEvt.id, result, reason)
          }}
        />
      )}
      {toast && (
        <div
          style={{
            position: "fixed",
            left: "50%",
            bottom: 48,
            transform: "translateX(-50%)",
            zIndex: 95,
            padding: "9px 18px",
            borderRadius: 9,
            backgroundColor: "rgba(15,32,54,0.92)",
            color: "#fff",
            fontSize: 12,
            fontWeight: 600,
            boxShadow: "0 8px 24px rgba(10,22,40,0.25)",
            whiteSpace: "nowrap",
          }}
        >
          {toast}
        </div>
      )}
    </div>
  )
}

function RealtimeGovernance({ identity }: { identity: IdentityState }) {
  // 治理配置全局状态：待办领取的「单次最多领取件数 / 状态」驱动各页签的领取待办
  const { state: gcState } = useGc()
  // 当前身份 → 台账角色步骤：页签可见性（没有对应步骤的页签不出现）与按钮门禁
  const identityView = resolveIdentity(gcState, identity)
  const roleSteps: string[] =
    identityView.ledger?.roles.find((r) => r.id === identityView.roleKey)
      ?.steps ?? []
  // 步骤 → 页签：全量识别=事件有效审核，待立案=立案派发，待核查=核查审核，待作废审核=作废深化
  const stepOfTab: Record<"recognition" | "case" | "inspect" | "void", string> =
    {
      recognition: "事件有效审核",
      case: "立案派发",
      inspect: "核查审核",
      void: "作废深化",
    }
  // SeeTime 身份与「步骤盖不住任何页签」的账号（如只看/改配置）放开全部页签
  const matchedSteps = (Object.values(stepOfTab) as string[]).filter((s) =>
    roleSteps.includes(s),
  )
  const tabAllowed = (tab: "recognition" | "case" | "inspect" | "void") =>
    identityView.persona.kind === "seetime" ||
    matchedSteps.length === 0 ||
    roleSteps.includes(stepOfTab[tab])
  // 待核查按钮门禁：含处置或外场核查回传步骤的账号不能「确认完成并结案」
  const hasFieldReturnStep =
    roleSteps.includes("处置") || roleSteps.includes("外场核查回传")
  // 「发送监督员核查」门禁：事件所属网格在网格责任表中协同监督为空 → 不可派
  function supervisorMissingFor(evt: BatchEvent): boolean {
    const rows = gcState.rows["space"] ?? []
    const hit = rows.find((r) => {
      const street = (r.values[1] ?? "").trim()
      return (
        street !== "" &&
        (evt.location.includes(street) ||
          (evt.suggestedGrid ?? "").includes(street))
      )
    })
    if (!hit) return false
    const sup = (hit.values[4] ?? "").trim()
    return sup === "" || sup.includes("—")
  }
  const [view, setView] = useState<RtView>("overview")
  const [selectedEvent, setSelectedEvent] = useState<BatchEvent | null>(null)
  // 默认落在待立案（MD《AI实时治理》§1）；该步骤不在当前账号步骤内时，
  // 依次回退到第一个「步骤覆盖」的页签（没有对应步骤的页签不出现）
  const firstAllowedTab = (): "recognition" | "case" | "inspect" | "void" =>
    tabAllowed("case")
      ? "case"
      : tabAllowed("inspect")
        ? "inspect"
        : tabAllowed("void")
          ? "void"
          : "recognition"
  const [activeTab, setActiveTab] = useState<
    "recognition" | "case" | "inspect" | "void"
  >(firstAllowedTab)
  // 切换身份/角色后，当前页签可能不再被步骤覆盖 → 回落到第一个可见页签
  const identitySig = `${identity.personaId}|${identity.cid}|${identity.roleKey}`
  useEffect(() => {
    setActiveTab((cur) => (tabAllowed(cur) ? cur : firstAllowedTab()))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [identitySig])
  const [previewImage, setPreviewImage] = useState<string | null>(null)
  const [extraCaseEvents, setExtraCaseEvents] = useState<BatchEvent[]>([])
  const [extraInspectEvents, setExtraInspectEvents] = useState<BatchEvent[]>(
    [],
  )
  const [extraVoidEvents, setExtraVoidEvents] = useState<BatchEvent[]>([])
  const [isDealing, setIsDealing] = useState(false)
  // 领取待办：数量选择对话框（批次待领取 N 件 × 单次上限）
  const [claimOpen, setClaimOpen] = useState(false)
  const [claimCount, setClaimCount] = useState(1) // 保留变量名，实际领取数由治理配置决定
  const [lastClaimCount, setLastClaimCount] = useState(0)
  const [toast, setToast] = useState("")
  useEffect(() => {
    if (!toast) return
    const t = window.setTimeout(() => setToast(""), 2600)
    return () => window.clearTimeout(t)
  }, [toast])
  // Agent 处理池：监控与追溯视图（不是人工待办），按五态展示事件明细
  const [poolStateId, setPoolStateId] = useState<PoolStateId>("case")
  const [poolEvent, setPoolEvent] = useState<PoolEvent | null>(null)
  const [poolQuery, setPoolQuery] = useState("")
  const [poolTypeFilter, setPoolTypeFilter] = useState("all")
  const [poolRiskOnly, setPoolRiskOnly] = useState(false)
  const [poolVisible, setPoolVisible] = useState(POOL_LIST_LIMIT)

  // 处理池详情按 Escape 返回列表
  useEffect(() => {
    if (view !== "agent-pool") return
    const handler = (e: KeyboardEvent) => {
      if (e.key === "Escape" && poolEvent) {
        e.preventDefault()
        setPoolEvent(null)
      }
    }
    document.addEventListener("keydown", handler)
    return () => document.removeEventListener("keydown", handler)
  }, [view, poolEvent])

  const baseEvents =
    activeTab === "case"
      ? pendingCaseEvents
      : activeTab === "inspect"
        ? pendingInspectEvents
        : pendingVoidEvents
  const extraEvents =
    activeTab === "case"
      ? extraCaseEvents
      : activeTab === "inspect"
        ? extraInspectEvents
        : extraVoidEvents
  const events = [...baseEvents, ...extraEvents]

  // 页签数字 = 当前这批里还要人决定的件数；自然消散件计入待立案（点「办理」可确认按自然消散结案）
  const caseDecisionCount = useMemo(
    () => [...pendingCaseEvents, ...extraCaseEvents].length,
    [extraCaseEvents],
  )
  const inspectCount = pendingInspectEvents.length + extraInspectEvents.length
  const voidCount = pendingVoidEvents.length + extraVoidEvents.length
  // 顶上「待你决定」= 待立案 + 待核查 + 待作废审核里待这个账号决定的件数
  // （不含全量识别，不含 Agent 处理池；步骤盖不住的页签对该账号不存在，不计入）
  const todoDecisionCount =
    (tabAllowed("case") ? caseDecisionCount : 0) +
    (tabAllowed("inspect") ? inspectCount : 0) +
    (tabAllowed("void") ? voidCount : 0)
  // 全量识别页签数字 = 当前筛选下的识别条数（RecognitionInbox 上报）
  const [recFilteredCount, setRecFilteredCount] = useState(
    recognitionEvents.length,
  )

  function generateBatchEvents(
    type: "case" | "inspect" | "void",
    count: number,
    startIdx: number,
  ): BatchEvent[] {
    const types = [
      "占道经营",
      "施工占道",
      "共享单车占道",
      "店外经营占道",
      "无证户外广告",
      "乱堆垃圾",
      "违规停放机动车",
      "无照经营",
    ]
    const grids = [
      "东华门街道-网格A11",
      "安定门街道-网格A07",
      "北新桥街道-网格B03",
      "东直门街道-网格F02",
      "朝阳门南小街网格",
      "建国门内大街网格",
    ]
    const situations: Record<
      "case" | "inspect" | "void",
      { text: string; type: RtSituationType }
    > = {
      case: { text: "正常立案", type: "normal" },
      inspect: { text: "正常立案", type: "normal" },
      // 附件 §5：待作废审核「当前情况」只有一句「正常作废审核」
      void: { text: "正常作废审核", type: "normal" },
    }
    const inspectReviews = [
      { conclusion: "正常结案" as const, basis: "处置后图与发生中图同机位对比，原违规情况已消除" },
      { conclusion: "建议退回" as const, basis: "处置后图清晰度不足，无法确认整改效果" },
      { conclusion: "待人工判断" as const, basis: "AI置信度 0.72，存在边缘 case，需人工复核" },
    ]
    return Array.from({ length: count }, (_, i) => {
      const idx = startIdx + i
      const t = types[idx % types.length]
      return {
        id: `DC-2026-${30000 + idx}`,
        type: t,
        level: idx % 5 === 0 ? "较重" : "一般",
        location: grids[idx % grids.length],
        time: `08-18 ${String(8 + (idx % 10)).padStart(2, "0")}:${String((idx * 7) % 60).padStart(2, "0")}`,
        camera: `CAM-${String.fromCharCode(65 + (idx % 26))}${String(idx).padStart(3, "0")}`,
        agentStatus: "Agent 分析完成 · 待人工确认",
        suggestedGrid: grids[idx % grids.length],
        imgUrls: [eventImage(t, "during")],
        situation: situations[type],
        aiReview: type === "inspect" ? inspectReviews[idx % inspectReviews.length] : undefined,
      }
    })
  }

  // 治理配置 → 待办领取 → 领取批次：「每次领取件数」即「领取待办」单次上限
  //（未配置正整数 = 确认领取不可用）；批次行「停用」= 关闭该页签的领取入口（与配置语义一致）
  type RtTab = "recognition" | "case" | "inspect" | "void"
  const batchKeyOf = (tab: RtTab) =>
    tab === "case" ? "待立案" : tab === "inspect" ? "待核查" : "待作废审核"
  function claimBatchInfo(tab: RtTab) {
    const rows = gcState.rows["dc-batch"] ?? []
    const key = batchKeyOf(tab)
    const row =
      rows.find((r) => (r.values[0] || "").includes(key)) ?? rows[0]
    const raw = (row?.values[2] ?? "").toString().trim()
    const parsed = parseInt(raw, 10)
    const maxPerClaim =
      raw !== "" && Number.isFinite(parsed) ? Math.max(1, parsed) : null
    return {
      maxPerClaim,
      enabled: row ? row.status !== "停用" : true,
      batchName: row?.values[0] || `${key}批次`,
    }
  }

  // 领取待办：演示用「当前可领取件数」（各页签固定一批示例量）
  const claimAvailableOf = (tab: RtTab) =>
    tab === "case" ? 12 : tab === "inspect" ? 8 : 6

  function handleClaimConfirm() {
    if (isDealing) return
    const batch = claimBatchInfo(activeTab)
    if (!batch.enabled || !batch.maxPerClaim) return
    const available = claimAvailableOf(activeTab)
    const count = Math.min(batch.maxPerClaim, available)
    if (count < 1) return
    setLastClaimCount(count)
    setIsDealing(true)
    setClaimOpen(false)
    setTimeout(() => {
      const startIdx =
        activeTab === "case"
          ? pendingCaseEvents.length + extraCaseEvents.length
          : activeTab === "inspect"
            ? pendingInspectEvents.length + extraInspectEvents.length
            : pendingVoidEvents.length + extraVoidEvents.length
      const newEvents = generateBatchEvents(
        activeTab as "case" | "inspect" | "void",
        count,
        startIdx,
      )
      if (activeTab === "case") {
        setExtraCaseEvents((prev) => [...prev, ...newEvents])
      } else if (activeTab === "inspect") {
        setExtraInspectEvents((prev) => [...prev, ...newEvents])
      } else {
        setExtraVoidEvents((prev) => [...prev, ...newEvents])
      }
      setIsDealing(false)
      setToast(`已领取 ${count} 件，已加入本页待办。`)
    }, 700)
  }

  // 影像灯箱：各视图共用。处理池视图为提前 return，必须一并挂载，否则缩略图点击无响应
  const previewOverlay = previewImage ? (
    <div
      onClick={() => setPreviewImage(null)}
      style={{
        position: "fixed",
        inset: 0,
        backgroundColor: "rgba(22,45,77,0.75)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        zIndex: 9999,
        padding: 40,
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          position: "relative",
          maxWidth: "80vw",
          maxHeight: "80vh",
          borderRadius: 8,
          overflow: "hidden",
          backgroundColor: "#000",
        }}
      >
        <button
          onClick={() => setPreviewImage(null)}
          aria-label="关闭预览"
          style={{
            position: "absolute",
            top: 8,
            right: 8,
            width: 28,
            height: 28,
            borderRadius: "50%",
            border: "none",
            backgroundColor: "rgba(0,0,0,0.5)",
            color: "#fff",
            cursor: "pointer",
            fontSize: 16,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            zIndex: 2,
          }}
        >
          ×
        </button>
        <img
          src={previewImage}
          alt="预览"
          style={{
            maxWidth: "80vw",
            maxHeight: "80vh",
            objectFit: "contain",
            display: "block",
          }}
        />
      </div>
    </div>
  ) : null

  if (view === "case-decision" && selectedEvent)
    return (
      <CaseDecisionPage
        event={selectedEvent}
        onBack={() => setView("overview")}
      />
    )
  if (view === "inspect-decision" && selectedEvent)
    return (
      <InspectDecisionPage
        key={selectedEvent.id}
        event={selectedEvent}
        onBack={() => setView("overview")}
        hasFieldReturnStep={hasFieldReturnStep}
        supervisorMissing={supervisorMissingFor(selectedEvent)}
      />
    )
  if (view === "void-decision" && selectedEvent)
    return (
      <VoidDecisionPage
        event={selectedEvent}
        onBack={() => setView("overview")}
      />
    )

  if (view === "agent-pool") {
    const poolAll = buildPoolEvents()
    // 存续合计 = 各在办分组件数之和；持续监控为终态观察，不计入存续
    const poolTotal = agentPoolStats.filter((s) => s.id !== "watching").reduce((sum, s) => sum + s.count, 0)
    const activePool = poolEvent
      ? agentPoolStats.find((s) => s.id === poolEvent.state) || null
      : poolStateId
        ? agentPoolStats.find((s) => s.id === poolStateId) || null
        : null
    const stateEvents = activePool
      ? poolAll.filter((e) => e.state === activePool.id)
      : []
    const poolTypes = Array.from(new Set(stateEvents.map((e) => e.type)))
    const q = poolQuery.trim().toLowerCase()
    const matched = stateEvents
      .filter((e) => (poolTypeFilter === "all" ? true : e.type === poolTypeFilter))
      .filter((e) => (poolRiskOnly ? e.risk !== null : true))
      .filter((e) =>
        q === ""
          ? true
          : e.id.toLowerCase().includes(q) ||
            e.type.toLowerCase().includes(q) ||
            e.location.toLowerCase().includes(q) ||
            e.grid.toLowerCase().includes(q) ||
            e.blocker.toLowerCase().includes(q) ||
            e.owner.toLowerCase().includes(q),
      )
      .sort((a, b) => b.waitedH - a.waitedH)
    const poolShown = matched.slice(0, poolVisible)
    const POOL_COLS =
      activePool?.id === "void"
        ? "64px 112px 104px 1.4fr 78px 118px 1.6fr 150px"
        : "64px 112px 104px 1.4fr 78px 80px 1.6fr 150px"
    const riskMeta = (r: PoolEvent["risk"]) =>
      r === "overtime"
        ? {
            label: "已超时",
            color: "var(--red)",
            bg: "rgba(228,94,88,0.10)",
            border: "rgba(228,94,88,0.28)",
          }
        : r === "near"
          ? {
              label: "临近超时",
              color: "var(--amber)",
              bg: "rgba(255,122,66,0.10)",
              border: "rgba(255,122,66,0.28)",
            }
          : {
              label:
                activePool?.id === "watching" || activePool?.id === "case"
                  ? "无时限"
                  : activePool?.id === "void"
                    ? "处置时限已暂停"
                    : "时限内",
              color: "var(--muted-foreground)",
              bg: "transparent",
              border: T.border,
            }
    const waitedText = (h: number) =>
      h >= 1 ? `${h.toFixed(1)} 小时` : `${Math.round(h * 60)} 分钟`
    // 点击任一状态卡：进入该态事件明细
    const goList = (id: PoolStateId) => {
      setPoolStateId(id)
      setPoolEvent(null)
      setPoolQuery("")
      setPoolTypeFilter("all")
      setPoolRiskOnly(false)
      setPoolVisible(POOL_LIST_LIMIT)
    }
    // 详情内连续追溯：在当前筛选结果中切换上一条 / 下一条
    const detailIndex = poolEvent
      ? matched.findIndex((e) => e.id === poolEvent.id)
      : -1
    const goSibling = (dir: number) => {
      if (detailIndex < 0) return
      const next = matched[detailIndex + dir]
      if (next) setPoolEvent(next)
    }
    const detailFields = poolEvent
      ? poolEvent.state === "case"
        ? [
            { k: "已等待多久", v: waitedText(poolEvent.waitedH) },
            { k: "当前卡点", v: poolEvent.blocker },
            { k: "缺什么条件", v: `责任主体未定：${poolEvent.ownerRole}` },
            { k: "候选责任方", v: poolEvent.owner },
            { k: "下一触发条件", v: poolEvent.nextTrigger },
          ]
        : poolEvent.state === "feedback"
          ? [
              { k: "当前卡点", v: poolEvent.blocker },
              {
                k: "当前责任人",
                v: `${poolEvent.owner} · ${poolEvent.ownerRole}`,
              },
              { k: "已等待多久", v: waitedText(poolEvent.waitedH) },
              {
                k: "时限风险",
                v: `${riskMeta(poolEvent.risk).label} · 时限 ${poolEvent.deadlineH} 小时`,
              },
              { k: "下一触发条件", v: poolEvent.nextTrigger },
            ]
          : poolEvent.state === "inspection"
            ? [
                { k: "当前卡点", v: poolEvent.blocker },
                {
                  k: "监督员",
                  v: `${poolEvent.owner} · ${poolEvent.ownerRole}`,
                },
                { k: "辖区匹配", v: poolEvent.grid },
                { k: "已等待多久", v: waitedText(poolEvent.waitedH) },
                {
                  k: "需要的证据",
                  v: poolEvent.needEvidence || "需同机位处置后图 1 张",
                },
              ]
            : poolEvent.state === "void"
              ? [
                  {
                    k: "申请人",
                    v: `${poolEvent.owner} · ${poolEvent.ownerRole}`,
                  },
                  { k: "申请原因", v: poolEvent.blocker },
                  { k: "已等待多久", v: waitedText(poolEvent.waitedH) },
                  { k: "下一触发条件", v: poolEvent.nextTrigger },
                ]
              : [
                {
                  k: "观察对象",
                  v: poolEvent.monitorTarget || poolEvent.grid,
                },
                {
                  k: "监控规则",
                  v: poolEvent.monitorRule || "命中复发识别条件即创建新事件",
                },
                { k: "后续动作条件", v: poolEvent.nextTrigger },
                { k: "已观察时长", v: waitedText(poolEvent.waitedH) },
              ]
      : []

    return (
      <div
        style={{
          flex: 1,
          display: "flex",
          flexDirection: "column",
          overflow: "hidden",
          backgroundColor: T.bg,
        }}
      >
        <div
          style={{
            padding: "10px 16px",
            borderBottom: `1px solid ${T.border}`,
            backgroundColor: T.card,
            display: "flex",
            alignItems: "center",
            gap: 12,
            flexShrink: 0,
            boxShadow: T.shadow,
          }}
        >
          <button
            onClick={() => setView("overview")}
            style={{
              background: "none",
              border: "none",
              cursor: "pointer",
              color: T.textMuted,
              fontSize: 12,
            }}
          >
            ← 返回
          </button>
          <span style={{ fontWeight: 600, fontSize: 14, color: T.text }}>
            Agent 处理池
          </span>
          <span style={{ fontSize: 11, color: T.textMuted }}>
            · 监控与追溯视图 · 不是人工待办
          </span>
          <span
            style={{
              marginLeft: "auto",
              fontSize: 11,
              color: T.textMuted,
              fontFamily: T.mono,
            }}
          >
            存续事件合计 {poolTotal} 件
          </span>
        </div>
        <div
          style={{
            flex: 1,
            display: "grid",
            gridTemplateColumns: "300px 1fr",
            overflow: "hidden",
            gap: 12,
            padding: 12,
            minHeight: 0,
          }}
        >
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              gap: 8,
              overflow: "auto",
              paddingRight: 2,
            }}
          >
            <div
              style={{
                fontSize: 11,
                color: T.textMuted,
                fontWeight: 600,
                letterSpacing: "0.02em",
                padding: "2px 2px 0",
                flexShrink: 0,
              }}
            >
              Agent 工作分布 · 点击任一状态查看该态明细
            </div>
            {agentPoolStats.map((pool) => {
              const active = poolStateId === pool.id
              return (
                <div
                  key={pool.id}
                  onClick={() => goList(pool.id)}
                  role="button"
                  tabIndex={0}
                  aria-label={`${pool.label}，存续 ${pool.count} 件，查看该态事件明细`}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault()
                      goList(pool.id)
                    }
                  }}
                  onFocus={(e) => {
                    e.currentTarget.style.outline = `2px solid rgba(${pool.rgb},0.55)`
                    e.currentTarget.style.outlineOffset = "2px"
                  }}
                  onBlur={(e) => {
                    e.currentTarget.style.outline = "none"
                  }}
                  style={{
                    position: "relative",
                    flexShrink: 0,
                    padding: "13px 16px 12px",
                    borderRadius: 14,
                    cursor: "pointer",
                    backgroundColor: active
                      ? `rgba(${pool.rgb},0.07)`
                      : T.glassBg,
                    border: `1px solid ${
                      active ? `rgba(${pool.rgb},0.45)` : T.glassBorder
                    }`,
                    boxShadow: active
                      ? `0 10px 26px rgba(${pool.rgb},0.16), inset 0 1px 0 rgba(255,255,255,0.5)`
                      : T.glassShadow,
                    backdropFilter: "blur(16px)",
                    WebkitBackdropFilter: "blur(16px)",
                    transition: "all 0.22s ease",
                    overflow: "hidden",
                  }}
                  onMouseEnter={(e) => {
                    e.currentTarget.style.transform = "translateY(-2px)"
                    e.currentTarget.style.boxShadow = `0 12px 28px rgba(${pool.rgb},0.16), inset 0 1px 0 rgba(255,255,255,0.5)`
                  }}
                  onMouseLeave={(e) => {
                    e.currentTarget.style.transform = "translateY(0)"
                    e.currentTarget.style.boxShadow = active
                      ? `0 10px 26px rgba(${pool.rgb},0.16), inset 0 1px 0 rgba(255,255,255,0.5)`
                      : T.glassShadow
                  }}
                >
                  <span
                    style={{
                      position: "absolute",
                      left: 0,
                      top: 12,
                      bottom: 12,
                      width: 3,
                      borderRadius: 3,
                      backgroundColor: pool.color,
                      opacity: active ? 1 : 0.3,
                      boxShadow: active ? `0 0 10px ${pool.color}` : "none",
                      transition: "all 0.22s ease",
                    }}
                  />
                  <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                    <span
                      style={{
                        fontSize: 12.5,
                        fontWeight: 700,
                        color: active ? pool.color : T.text,
                        transition: "color 0.22s ease",
                      }}
                    >
                      {pool.label}
                    </span>
                    <span
                      style={{
                        marginLeft: "auto",
                        fontFamily: T.mono,
                        fontSize: 20,
                        fontWeight: 800,
                        color: pool.color,
                        lineHeight: 1,
                      }}
                    >
                      {pool.count}
                    </span>
                  </div>
                  <div
                    style={{
                      fontSize: 10.5,
                      color: T.textMuted,
                      lineHeight: 1.55,
                      marginTop: 6,
                    }}
                  >
                    {pool.hint}
                  </div>
                  {pool.riskNote && (
                    <div
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 5,
                        marginTop: 6,
                        padding: "2px 8px 2px 6px",
                        borderRadius: 6,
                        fontSize: 10.5,
                        color: "var(--red)",
                        backgroundColor: "rgba(228,94,88,0.08)",
                        border: "1px solid rgba(228,94,88,0.22)",
                        fontFamily: T.mono,
                        alignSelf: "flex-start",
                      }}
                    >
                      <span
                        style={{
                          width: 5,
                          height: 5,
                          borderRadius: "50%",
                          backgroundColor: "var(--red)",
                          flexShrink: 0,
                        }}
                      />
                      {pool.riskNote}
                    </div>
                  )}
                  <div
                    style={{
                      marginTop: 7,
                      paddingTop: 7,
                      borderTop: `1px dashed ${T.border}`,
                      display: "grid",
                      gridTemplateColumns: "46px 1fr",
                      rowGap: 4,
                      columnGap: 7,
                      alignItems: "baseline",
                    }}
                  >
                    <span
                      style={{
                        fontFamily: T.mono,
                        fontSize: 9,
                        fontWeight: 800,
                        letterSpacing: "0.06em",
                        color: T.accent,
                      }}
                    >
                      AGENT
                    </span>
                    <span
                      style={{
                        fontSize: 10,
                        color: T.textMuted,
                        lineHeight: 1.55,
                      }}
                    >
                      {pool.agentAction}
                    </span>
                    <span
                      style={{
                        fontFamily: T.mono,
                        fontSize: 9,
                        fontWeight: 800,
                        letterSpacing: "0.06em",
                        color: T.primary,
                      }}
                    >
                      人
                    </span>
                    <span
                      style={{
                        fontSize: 10.5,
                        color: T.text,
                        fontWeight: 600,
                        lineHeight: 1.55,
                      }}
                    >
                      {pool.humanDecision}
                    </span>
                  </div>
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "flex-end",
                      gap: 4,
                      marginTop: 7,
                      fontSize: 10,
                      fontWeight: 600,
                      color: active ? pool.color : T.textMuted,
                      transition: "color 0.22s ease",
                    }}
                  >
                    {active ? "正在查看该态明细" : "查看明细"}
                    <span style={{ fontSize: 12, lineHeight: 1 }}>›</span>
                  </div>
                </div>
              )
            })}
            <div
              style={{
                fontSize: 10.5,
                color: T.textMuted,
                lineHeight: 1.65,
                padding: "2px 2px 6px",
                flexShrink: 0,
              }}
            >
              标 <span style={{ color: T.accent, fontWeight: 700 }}>AGENT</span> 的行为 Agent 正在承担的流程劳动，标{" "}
              <span style={{ color: T.primary, fontWeight: 700 }}>人</span> 的一行是留给你承担的治理判断。
              <span style={{ fontWeight: 800, color: T.text }}> 原则：AI 不替代最终责任。</span>
              右侧默认只展示需你决定的事件；点击左列任一状态或“完整追溯”，可按六态查看全部 Agent 监控事件。
            </div>
          </div>
          {poolEvent ? (
            <Card
              style={{
                display: "flex",
                flexDirection: "column",
                overflow: "hidden",
              }}
            >
              <div
                style={{
                  padding: "10px 14px",
                  borderBottom: `1px solid ${T.border}`,
                  display: "flex",
                  alignItems: "center",
                  gap: 10,
                  flexShrink: 0,
                }}
              >
                <button
                  onClick={() => setPoolEvent(null)}
                  style={{
                    fontSize: 12,
                    color: activePool?.color || T.primary,
                    border: `1px solid ${activePool?.color || T.primary}`,
                    backgroundColor: "transparent",
                    padding: "4px 10px",
                    borderRadius: 7,
                    cursor: "pointer",
                    fontWeight: 600,
                  }}
                >
                  ← 返回
                </button>
                <span
                  style={{
                    fontFamily: T.mono,
                    fontSize: 12.5,
                    fontWeight: 700,
                    color: T.text,
                  }}
                >
                  {poolEvent.id}
                </span>
                <span style={{ fontSize: 12, fontWeight: 600, color: T.text }}>
                  {poolEvent.type}
                </span>
                <span
                  style={{
                    fontSize: 10.5,
                    padding: "2px 7px",
                    borderRadius: 5,
                    color: T.textMuted,
                    border: `1px solid ${T.border}`,
                    backgroundColor: T.card2,
                  }}
                >
                  {poolEvent.level}
                </span>
                <span
                  style={{
                    fontSize: 10.5,
                    padding: "2px 8px",
                    borderRadius: 5,
                    fontWeight: 700,
                    color: poolEvent.state === "watching" ? T.green : activePool?.color,
                    backgroundColor: activePool ? `rgba(${activePool.rgb},0.10)` : T.card2,
                    border: `1px solid ${
                      activePool ? `rgba(${activePool.rgb},0.30)` : T.border
                    }`,
                  }}
                >
                  {activePool?.label}
                </span>
                <span
                  style={{ marginLeft: "auto", fontSize: 10.5, color: T.textMuted }}
                >
                  只读运行详情 · 办理在待办队列
                </span>
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 6,
                    paddingLeft: 10,
                    borderLeft: `1px solid ${T.border}`,
                  }}
                >
                  <span
                    style={{
                      fontFamily: T.mono,
                      fontSize: 11,
                      color: T.textMuted,
                      whiteSpace: "nowrap",
                    }}
                  >
                    {detailIndex < 0
                      ? "—"
                      : `第 ${detailIndex + 1} / 共 ${matched.length} 条`}
                  </span>
                  {[
                    { dir: -1, label: "‹ 上一条", disabled: detailIndex <= 0 },
                    {
                      dir: 1,
                      label: "下一条 ›",
                      disabled: detailIndex < 0 || detailIndex >= matched.length - 1,
                    },
                  ].map((nav) => (
                    <button
                      key={nav.dir}
                      onClick={() => goSibling(nav.dir)}
                      disabled={nav.disabled}
                      title={
                        nav.disabled
                          ? "已到当前筛选结果的边界"
                          : `${nav.label.replace(/[‹›\s]/g, "")}（按已等待时长倒序）`
                      }
                      style={{
                        fontSize: 11.5,
                        padding: "4px 9px",
                        borderRadius: 7,
                        cursor: nav.disabled ? "not-allowed" : "pointer",
                        opacity: nav.disabled ? 0.35 : 1,
                        border: `1px solid ${
                          nav.disabled ? T.border : activePool?.color || T.primary
                        }`,
                        backgroundColor: "transparent",
                        color: nav.disabled
                          ? T.textMuted
                          : activePool?.color || T.primary,
                        fontWeight: 600,
                        whiteSpace: "nowrap",
                      }}
                    >
                      {nav.label}
                    </button>
                  ))}
                </div>
              </div>
              <div
                style={{
                  flex: 1,
                  overflow: "auto",
                  padding: 14,
                  display: "flex",
                  flexDirection: "column",
                  gap: 14,
                }}
              >
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(3, 1fr)",
                    gap: 8,
                  }}
                >
                  {[
                    { k: "位置", v: poolEvent.location },
                    { k: "所属网格", v: poolEvent.grid },
                    { k: "发生时间", v: poolEvent.time },
                  ].map((f) => (
                    <div
                      key={f.k}
                      style={{
                        padding: "8px 10px",
                        borderRadius: 9,
                        backgroundColor: T.card2,
                        border: `1px solid ${T.border}`,
                      }}
                    >
                      <div style={{ fontSize: 10, color: T.textMuted }}>
                        {f.k}
                      </div>
                      <div
                        style={{
                          fontSize: 12,
                          color: T.text,
                          marginTop: 3,
                          fontWeight: 600,
                        }}
                      >
                        {f.v}
                      </div>
                    </div>
                  ))}
                </div>
                <div>
                  <div
                    style={{
                      fontSize: 11,
                      fontWeight: 700,
                      color: T.textMuted,
                    }}
                  >
                    首屏关键信息
                  </div>
                  <div
                    style={{
                      fontSize: 10.5,
                      color: T.textMuted,
                      marginTop: 3,
                      marginBottom: 8,
                    }}
                  >
                    {activePool?.firstScreen}
                  </div>
                  <div
                    style={{
                      border: `1px solid ${T.border}`,
                      borderRadius: 10,
                      overflow: "hidden",
                      backgroundColor: "var(--row-bg)",
                    }}
                  >
                    {detailFields.map((f, i) => (
                      <div
                        key={f.k}
                        style={{
                          display: "grid",
                          gridTemplateColumns: "96px 1fr",
                          gap: 10,
                          padding: "9px 12px",
                          borderTop: i === 0 ? "none" : `1px solid ${T.border}`,
                        }}
                      >
                        <span
                          style={{
                            fontSize: 11,
                            color: T.textMuted,
                            fontWeight: 600,
                          }}
                        >
                          {f.k}
                        </span>
                        <span
                          style={{ fontSize: 12, color: T.text, lineHeight: 1.6 }}
                        >
                          {f.v}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "1fr 1fr",
                    gap: 8,
                    alignItems: "start",
                  }}
                >
                  <div
                    style={{
                      padding: "10px 12px",
                      borderRadius: 10,
                      border: `1px solid rgba(${T.accentRGB},0.30)`,
                      backgroundColor: `rgba(${T.accentRGB},0.06)`,
                    }}
                  >
                    <div
                      style={{
                        fontSize: 10.5,
                        fontWeight: 800,
                        color: T.accent,
                        letterSpacing: "0.02em",
                      }}
                    >
                      Agent 已备齐
                    </div>
                    <div
                      style={{
                        display: "flex",
                        flexWrap: "wrap",
                        gap: 5,
                        marginTop: 8,
                      }}
                    >
                      {poolPrepared(poolEvent.state).map((p) => (
                        <span
                          key={p}
                          style={{
                            fontSize: 10,
                            color: T.text,
                            padding: "2px 7px",
                            borderRadius: 5,
                            backgroundColor: "var(--row-bg)",
                            border: `1px solid ${T.border}`,
                          }}
                        >
                          {p}
                        </span>
                      ))}
                    </div>
                  </div>
                  <div
                    style={{
                      padding: "10px 12px",
                      borderRadius: 10,
                      border: `1px solid rgba(${T.primaryRGB},0.30)`,
                      backgroundColor: `rgba(${T.primaryRGB},0.06)`,
                      display: "flex",
                      flexDirection: "column",
                    }}
                  >
                    <div
                      style={{
                        fontSize: 10.5,
                        fontWeight: 800,
                        color: T.primary,
                        letterSpacing: "0.02em",
                      }}
                    >
                      由你决定
                    </div>
                    <div
                      style={{
                        fontSize: 11.5,
                        color: T.text,
                        fontWeight: 600,
                        lineHeight: 1.6,
                        marginTop: 8,
                      }}
                    >
                      {agentPoolStats.find((s) => s.id === poolEvent.state)
                        ?.humanDecision}
                    </div>
                    <div
                      style={{
                        marginTop: 9,
                        padding: "8px 10px",
                        borderRadius: 8,
                        border: `1px dashed rgba(${T.accentRGB},0.38)`,
                        backgroundColor: `rgba(${T.accentRGB},0.05)`,
                      }}
                    >
                      <div
                        style={{
                          fontFamily: T.mono,
                          fontSize: 9,
                          fontWeight: 800,
                          letterSpacing: "0.06em",
                          color: T.accent,
                        }}
                      >
                        AGENT 建议动作
                      </div>
                      <div
                        style={{
                          fontSize: 10.5,
                          color: T.text,
                          lineHeight: 1.55,
                          marginTop: 4,
                        }}
                      >
                        {poolSuggestion(poolEvent)}
                      </div>
                    </div>
                    {POOL_DISPATCH[poolEvent.state] ? (
                      <button
                        onClick={() => {
                          const d = POOL_DISPATCH[poolEvent.state]
                          if (!d) return
                          setPoolEvent(null)
                          setActiveTab(d.tab)
                          setView("overview")
                        }}
                        style={{
                          marginTop: 9,
                          fontSize: 11.5,
                          fontWeight: 700,
                          color: "#fff",
                          backgroundColor: T.primary,
                          border: "none",
                          borderRadius: 8,
                          padding: "7px 10px",
                          cursor: "pointer",
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "center",
                          gap: 5,
                          transition: "all 0.2s ease",
                        }}
                        onMouseEnter={(e) => {
                          e.currentTarget.style.opacity = "0.88"
                          e.currentTarget.style.boxShadow = `0 6px 16px rgba(${T.primaryRGB},0.30)`
                        }}
                        onMouseLeave={(e) => {
                          e.currentTarget.style.opacity = "1"
                          e.currentTarget.style.boxShadow = "none"
                        }}
                      >
                        {POOL_DISPATCH[poolEvent.state]?.label}
                        <span style={{ fontFamily: T.mono, fontSize: 12 }}>›</span>
                      </button>
                    ) : (
                      <div
                        style={{
                          marginTop: 9,
                          fontSize: 10,
                          color: T.textMuted,
                          lineHeight: 1.55,
                          padding: "7px 9px",
                          borderRadius: 8,
                          backgroundColor: T.card2,
                          border: `1px solid ${T.border}`,
                        }}
                      >
                        本态无人工办理入口：命中复发条件即生成候选，进入全量识别重新审核。
                      </div>
                    )}
                    <div
                      style={{
                        fontSize: 10,
                        color: T.textMuted,
                        lineHeight: 1.6,
                        marginTop: 9,
                        paddingTop: 8,
                        borderTop: `1px dashed ${T.border}`,
                      }}
                    >
                      AI 不替代最终责任：写操作只在待办队列完成，本页只做证据与去向指引。
                    </div>
                  </div>
                </div>
                <div>
                  <div
                    style={{
                      fontSize: 11,
                      fontWeight: 700,
                      color: T.textMuted,
                      marginBottom: 8,
                    }}
                  >
                    接力轨迹
                  </div>
                  {poolEvent.trail.map((step, i) => {
                    const last = i === poolEvent.trail.length - 1
                    const actorColor =
                      step.actor === "Agent"
                        ? T.accent
                        : step.actor === "系统"
                          ? T.purple
                          : T.primary
                    return (
                      <div
                        key={`${step.t}-${i}`}
                        style={{
                          display: "grid",
                          gridTemplateColumns: "12px 1fr",
                          gap: 10,
                        }}
                      >
                        <div
                          style={{
                            display: "flex",
                            flexDirection: "column",
                            alignItems: "center",
                          }}
                        >
                          <span
                            style={{
                              width: 9,
                              height: 9,
                              borderRadius: "50%",
                              marginTop: 4,
                              backgroundColor: last ? actorColor : "transparent",
                              border: `1.5px solid ${
                                last ? actorColor : T.borderStrong
                              }`,
                              boxShadow: last ? `0 0 8px ${actorColor}` : "none",
                              flexShrink: 0,
                            }}
                          />
                          {!last && (
                            <span
                              style={{
                                width: 1,
                                flex: 1,
                                backgroundColor: T.border,
                                minHeight: 16,
                              }}
                            />
                          )}
                        </div>
                        <div style={{ paddingBottom: last ? 0 : 12 }}>
                          <div
                            style={{
                              display: "flex",
                              alignItems: "center",
                              gap: 8,
                            }}
                          >
                            <span
                              style={{
                                fontSize: 11,
                                fontFamily: T.mono,
                                color: T.textMuted,
                              }}
                            >
                              {step.t}
                            </span>
                            <span
                              style={{
                                fontSize: 10.5,
                                fontWeight: 700,
                                color: actorColor,
                              }}
                            >
                              {step.actor}
                            </span>
                            {last && (
                              <span style={{ fontSize: 10, color: T.textMuted }}>
                                · 当前停在此处
                              </span>
                            )}
                          </div>
                          <div
                            style={{
                              fontSize: 12,
                              color: T.text,
                              marginTop: 3,
                              lineHeight: 1.6,
                            }}
                          >
                            {step.text}
                          </div>
                        </div>
                      </div>
                    )
                  })}
                </div>
                <div>
                  <div
                    style={{
                      fontSize: 11,
                      fontWeight: 700,
                      color: T.textMuted,
                      marginBottom: 8,
                    }}
                  >
                    证据影像
                  </div>
                  <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
                    {[
                      { label: "发生中", src: poolEvent.evidence.during },
                      ...(poolEvent.evidence.after
                        ? [{ label: "处置后", src: poolEvent.evidence.after }]
                        : []),
                    ].map((img) => (
                      <div key={img.label} style={{ width: 186 }}>
                        <button
                          onClick={() => setPreviewImage(img.src)}
                          style={{
                            width: "100%",
                            height: 106,
                            borderRadius: 9,
                            overflow: "hidden",
                            border: `1px solid ${T.border}`,
                            padding: 0,
                            cursor: "pointer",
                            background: "transparent",
                            display: "block",
                            boxShadow: "0 4px 14px rgba(22,45,77,0.08)",
                            transition: "transform 0.2s ease",
                          }}
                          onMouseEnter={(e) => {
                            e.currentTarget.style.transform = "scale(1.02)"
                          }}
                          onMouseLeave={(e) => {
                            e.currentTarget.style.transform = "scale(1)"
                          }}
                        >
                          <img
                            src={img.src}
                            alt={img.label}
                            style={{
                              width: "100%",
                              height: "100%",
                              objectFit: "cover",
                            }}
                          />
                        </button>
                        <div
                          style={{
                            fontSize: 10.5,
                            color: T.textMuted,
                            marginTop: 5,
                            textAlign: "center",
                          }}
                        >
                          {img.label}
                        </div>
                      </div>
                    ))}
                    {!poolEvent.evidence.after && (
                      <div
                        style={{
                          width: 186,
                          height: 106,
                          borderRadius: 9,
                          border: `1px dashed ${T.borderStrong}`,
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "center",
                          fontSize: 10.5,
                          color: T.textMuted,
                          textAlign: "center",
                          padding: 12,
                          lineHeight: 1.6,
                        }}
                      >
                        处置尚未发生
                        <br />
                        暂无处置后影像
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </Card>
          ) : (
            <Card
              style={{
                display: "flex",
                flexDirection: "column",
                overflow: "hidden",
                alignSelf: "start",
                maxHeight: "100%",
              }}
            >
              <div
                style={{
                  padding: "10px 14px",
                  borderBottom: `1px solid ${T.border}`,
                  display: "flex",
                  alignItems: "center",
                  gap: 9,
                  flexShrink: 0,
                  flexWrap: "wrap",
                }}
              >
                <>
                  <span
                    style={{
                      width: 3,
                      height: 16,
                      borderRadius: 3,
                      backgroundColor: activePool.color,
                      boxShadow: `0 0 8px ${activePool.color}`,
                    }}
                  />
                  <span
                    style={{ fontSize: 13, fontWeight: 700, color: T.text }}
                  >
                    {activePool.label}
                  </span>
                  <span
                    style={{
                      fontFamily: T.mono,
                      fontSize: 13,
                      fontWeight: 800,
                      color: activePool.color,
                    }}
                  >
                    {activePool.count}
                  </span>
                  <span style={{ fontSize: 10.5, color: T.textMuted }}>
                    {activePool.hint}
                  </span>
                </>
                <span style={{ marginLeft: "auto" }} />
                <span
                  style={{
                    fontSize: 10.5,
                    color: T.textMuted,
                    whiteSpace: "nowrap",
                  }}
                >
                  按已等待时长排序
                </span>
              </div>
              <div
                style={{
                  padding: "8px 14px",
                  borderBottom: `1px solid ${T.border}`,
                  display: "flex",
                  alignItems: "center",
                  gap: 8,
                  flexShrink: 0,
                  flexWrap: "wrap",
                }}
              >
                <input
                  value={poolQuery}
                  onChange={(e) => setPoolQuery(e.target.value)}
                  placeholder="搜索编号 / 类型 / 位置 / 卡点 / 责任人"
                  style={{
                    flex: "1 1 220px",
                    minWidth: 170,
                    padding: "5px 9px",
                    border: `1px solid ${T.border}`,
                    borderRadius: 6,
                    fontSize: 12,
                    color: T.text,
                    backgroundColor: T.card,
                    outline: "none",
                  }}
                />
                <select
                  value={poolTypeFilter}
                  onChange={(e) => setPoolTypeFilter(e.target.value)}
                  style={{
                    padding: "5px 8px",
                    border: `1px solid ${T.border}`,
                    borderRadius: 6,
                    fontSize: 12,
                    color: T.text,
                    backgroundColor: T.card,
                    cursor: "pointer",
                    outline: "none",
                  }}
                >
                  <option value="all">全部事件类型</option>
                  {poolTypes.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
                {/* 等待立案：立案阶段没有时限（时限从派发成功开始计算），不提供时限风险筛选 */}
                {activePool?.id !== "case" && (
                  <button
                    onClick={() => setPoolRiskOnly(!poolRiskOnly)}
                    style={{
                      fontSize: 11.5,
                      padding: "5px 10px",
                      borderRadius: 6,
                      cursor: "pointer",
                      fontWeight: 600,
                      color: poolRiskOnly ? "var(--red)" : T.textMuted,
                      border: `1px solid ${
                        poolRiskOnly ? "rgba(228,94,88,0.35)" : T.border
                      }`,
                      backgroundColor: poolRiskOnly
                        ? "rgba(228,94,88,0.08)"
                        : "transparent",
                      transition: "all 0.2s ease",
                    }}
                  >
                    仅看时限风险
                  </button>
                )}
                {(poolQuery !== "" ||
                  poolTypeFilter !== "all" ||
                  poolRiskOnly) && (
                  <button
                    onClick={() => {
                      setPoolQuery("")
                      setPoolTypeFilter("all")
                      setPoolRiskOnly(false)
                    }}
                    style={{
                      fontSize: 11.5,
                      padding: "5px 10px",
                      borderRadius: 6,
                      cursor: "pointer",
                      border: `1px solid ${T.border}`,
                      backgroundColor: "transparent",
                      color: T.textMuted,
                    }}
                  >
                    重置
                  </button>
                )}
              </div>
              <div
                style={{
                  flex: "0 1 auto",
                  minHeight: 0,
                  overflow: "auto",
                  padding: 12,
                }}
              >
                {poolShown.length === 0 ? (
                  <div
                    style={{
                      display: "flex",
                      flexDirection: "column",
                      alignItems: "center",
                      justifyContent: "center",
                      height: 220,
                      gap: 8,
                      color: T.textMuted,
                    }}
                  >
                    <div
                      style={{ fontSize: 13, fontWeight: 600, color: T.text }}
                    >
                      没有匹配的事件
                    </div>
                    <div style={{ fontSize: 11 }}>
                      当前条件下无结果，可放宽事件类型或时限风险条件
                    </div>
                  </div>
                ) : (
                  <div
                    style={{
                      border: `1px solid ${T.border}`,
                      borderRadius: 12,
                      overflow: "hidden",
                      backgroundColor: "var(--row-bg)",
                      backdropFilter: "blur(8px)",
                      WebkitBackdropFilter: "blur(8px)",
                      boxShadow: "0 8px 24px rgba(22,45,77,0.06)",
                    }}
                  >
                    <div
                      style={{
                        display: "grid",
                        gridTemplateColumns: POOL_COLS,
                        padding: "11px 16px",
                        backgroundColor: "var(--card-2)",
                        borderBottom: `1px solid ${T.border}`,
                        fontSize: 12,
                        color: T.textMuted,
                        fontWeight: 700,
                        letterSpacing: "0.02em",
                      }}
                    >
                      <span>缩略图</span>
                      <span>事件编号</span>
                      <span>类型</span>
                      <span>位置</span>
                      <span>已等待</span>
                      <span>时限风险</span>
                      <span>当前卡点</span>
                      <span style={{ textAlign: "center" }}>办理去向</span>
                    </div>
                    {poolShown.map((evt) => {
                      const r = riskMeta(evt.risk)
                      return (
                        <div
                          key={evt.id}
                          style={{
                            display: "grid",
                            gridTemplateColumns: POOL_COLS,
                            alignItems: "center",
                            padding: "10px 16px",
                            borderBottom: `1px solid ${T.border}`,
                            transition: "all 0.2s ease",
                            backgroundColor: "transparent",
                          }}
                          onMouseEnter={(e) => {
                            e.currentTarget.style.backgroundColor =
                              "var(--control-bg-hover)"
                            e.currentTarget.style.boxShadow = `inset 0 0 0 1px rgba(${activePool.rgb},0.14)`
                          }}
                          onMouseLeave={(e) => {
                            e.currentTarget.style.backgroundColor = "transparent"
                            e.currentTarget.style.boxShadow = "none"
                          }}
                        >
                          <button
                            onClick={(e) => {
                              e.stopPropagation()
                              setPreviewImage(evt.evidence.during)
                            }}
                            style={{
                              width: 48,
                              height: 36,
                              borderRadius: 6,
                              overflow: "hidden",
                              flexShrink: 0,
                              border: "none",
                              padding: 0,
                              cursor: "pointer",
                              background: "transparent",
                              display: "block",
                              boxShadow: "0 2px 8px rgba(22,45,77,0.08)",
                              transition: "transform 0.2s ease",
                            }}
                            onMouseEnter={(e) => {
                              e.currentTarget.style.transform = "scale(1.05)"
                            }}
                            onMouseLeave={(e) => {
                              e.currentTarget.style.transform = "scale(1)"
                            }}
                          >
                            <img
                              src={evt.evidence.during}
                              alt={evt.type}
                              style={{
                                width: "100%",
                                height: "100%",
                                objectFit: "cover",
                              }}
                            />
                          </button>
                          <span
                            style={{
                              fontFamily: T.mono,
                              fontSize: 12,
                              color: T.text,
                              fontWeight: 700,
                            }}
                          >
                            {evt.id}
                          </span>
                          <span
                            style={{
                              fontSize: 12,
                              color: T.text,
                              fontWeight: 600,
                            }}
                          >
                            {evt.type}
                          </span>
                          <span
                            style={{
                              fontSize: 12,
                              color: T.textMuted,
                              overflow: "hidden",
                              textOverflow: "ellipsis",
                              whiteSpace: "nowrap",
                            }}
                            title={evt.location}
                          >
                            {evt.location}
                          </span>
                          <span
                            style={{
                              fontSize: 12,
                              color: evt.risk === "overtime" ? "var(--red)" : T.text,
                              fontFamily: T.mono,
                              fontWeight: 600,
                            }}
                          >
                            {waitedText(evt.waitedH)}
                          </span>
                          <span
                            style={{
                              display: "inline-flex",
                              alignItems: "center",
                              gap: 4,
                              fontSize: 11,
                              padding: "3px 9px",
                              borderRadius: 5,
                              color: r.color,
                              backgroundColor: r.bg,
                              border: `1px solid ${r.border}`,
                              fontWeight: 600,
                              justifySelf: "start",
                              whiteSpace: "nowrap",
                            }}
                          >
                            <span
                              style={{
                                width: 5,
                                height: 5,
                                borderRadius: "50%",
                                backgroundColor: r.color,
                                flexShrink: 0,
                              }}
                            />
                            {r.label}
                          </span>
                          <span
                            style={{
                              fontSize: 11.5,
                              color: T.textSub,
                              overflow: "hidden",
                              textOverflow: "ellipsis",
                              whiteSpace: "nowrap",
                            }}
                            title={evt.blocker}
                          >
                            {evt.blocker}
                          </span>
                          <div style={{ textAlign: "center" }}>
                            {POOL_DISPATCH[evt.state] ? (
                              <button
                                onClick={() => {
                                  const d = POOL_DISPATCH[evt.state]!
                                  setActiveTab(d.tab)
                                  setView("overview")
                                }}
                                style={{
                                  fontSize: 10.5,
                                  fontWeight: 700,
                                  color: "#fff",
                                  backgroundColor: T.primary,
                                  border: "none",
                                  borderRadius: 7,
                                  padding: "4px 8px",
                                  cursor: "pointer",
                                  whiteSpace: "nowrap",
                                }}
                              >
                                {POOL_DISPATCH[evt.state]!.label}
                              </button>
                            ) : (
                              <span
                                style={{
                                  fontSize: 10,
                                  color: T.textMuted,
                                }}
                              >
                                {poolHoldLabel(evt.state)}
                              </span>
                            )}
                          </div>
                        </div>
                      )
                    })}
                  </div>
                )}
              </div>
              <div
                style={{
                  padding: "8px 14px",
                  borderTop: `1px solid ${T.border}`,
                  flexShrink: 0,
                  fontSize: 10.5,
                  color: T.textMuted,
                  display: "flex",
                  alignItems: "center",
                  gap: 14,
                  flexWrap: "wrap",
                }}
              >
                <span>匹配 {matched.length} 件</span>
                <span>
                  已展示 {poolShown.length} / {matched.length} 件
                </span>
                <span>该态存续总量 {activePool.count} 件</span>
                <span
                  style={{
                    paddingLeft: 12,
                    borderLeft: `1px solid ${T.border}`,
                  }}
                >
                  列表为按需追溯样本，与六态总量口径不同；件数不计入人工待办
                </span>
                {poolVisible < matched.length ? (
                  <button
                    onClick={() =>
                      setPoolVisible(poolVisible + POOL_LIST_LIMIT)
                    }
                    style={{
                      marginLeft: "auto",
                      fontSize: 11.5,
                      padding: "5px 12px",
                      borderRadius: 7,
                      cursor: "pointer",
                      fontWeight: 600,
                      color: activePool.color,
                      border: `1px solid ${activePool.color}`,
                      backgroundColor: "transparent",
                      whiteSpace: "nowrap",
                    }}
                  >
                    加载更多（还有 {matched.length - poolVisible} 件）
                  </button>
                ) : (
                  <span style={{ marginLeft: "auto" }}>
                    {matched.length > POOL_LIST_LIMIT
                      ? "已显示全部匹配事件"
                      : ""}
                  </span>
                )}
              </div>
            </Card>
          )}
          {previewOverlay}
        </div>
      </div>
    )
  }

  const tabMeta = {
    recognition: {
      label: "全量识别",
      color: T.accent,
      rgb: T.accentRGB,
      desc: "相机识别全量事件",
    },
    case: { label: "待立案", color: T.primary, rgb: T.primaryRGB, desc: "待立案当前批次还有" },
    inspect: { label: "待核查", color: T.purple, rgb: T.purpleRGB, desc: "待核查当前批次还有" },
    void: { label: "待作废审核", color: T.orange, rgb: T.orangeRGB, desc: "待作废审核当前批次还有" },
  }
  const activeMeta = tabMeta[activeTab]

  // 领取待办对话框：显示「批次待领取 N 件」与单次上限（治理配置 · 待办领取）
  const claimDialogOverlay = claimOpen
    ? (() => {
        const batch = claimBatchInfo(activeTab)
        const available = claimAvailableOf(activeTab)
        const cap = batch.maxPerClaim ?? available
        return (
          <div
            onClick={() => setClaimOpen(false)}
            style={{
              position: "fixed",
              inset: 0,
              backgroundColor: "rgba(22,45,77,0.45)",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              zIndex: 9999,
            }}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              style={{
                width: 380,
                maxWidth: "calc(100vw - 48px)",
                borderRadius: 14,
                backgroundColor: "var(--panel-solid, var(--card))",
                boxShadow: "0 24px 64px rgba(22,45,77,0.30)",
                padding: "20px 22px 18px",
              }}
            >
              <div
                style={{
                  fontSize: 14,
                  fontWeight: 700,
                  color: T.text,
                  display: "flex",
                  alignItems: "center",
                  gap: 8,
                }}
              >
                领取待办
                <span style={{ fontSize: 11, fontWeight: 500, color: T.textMuted }}>
                  {batch.batchName}
                </span>
              </div>
              <div style={{ marginTop: 14, display: "flex", flexDirection: "column", gap: 10 }}>
                <div style={{ fontSize: 12.5, color: T.text }}>
                  批次待领取{" "}
                  <span style={{ fontFamily: T.mono, fontWeight: 800, color: T.primary }}>
                    {available}
                  </span>{" "}
                  件
                </div>
                {batch.maxPerClaim ? (
                  <div style={{ fontSize: 12, color: T.textSub, lineHeight: 1.8 }}>
                    单次上限{" "}
                    <span style={{ fontFamily: T.mono, fontWeight: 800, color: T.primary }}>{batch.maxPerClaim}</span>{" "}
                    件 · 本次实际领取{" "}
                    <span style={{ fontFamily: T.mono, fontWeight: 800, color: T.primary }}>{Math.min(batch.maxPerClaim, available)}</span>{" "}
                    件。
                  </div>
                ) : (
                  <div style={{ fontSize: 12, color: "var(--amber)", lineHeight: 1.8 }}>
                    请先在治理配置 · 待办领取中设置每次领取件数。
                  </div>
                )}
              </div>
              <div style={{ display: "flex", gap: 10, marginTop: 18 }}>
                <button
                  onClick={() => setClaimOpen(false)}
                  style={{
                    flex: 1,
                    padding: "9px 0",
                    borderRadius: 8,
                    border: `1px solid ${T.border}`,
                    backgroundColor: "transparent",
                    color: T.textSub,
                    fontSize: 12.5,
                    cursor: "pointer",
                  }}
                >
                  取消
                </button>
                <button
                  onClick={handleClaimConfirm}
                  disabled={!batch.maxPerClaim}
                  style={{
                    flex: 2,
                    padding: "9px 0",
                    borderRadius: 8,
                    border: "none",
                    background: batch.maxPerClaim
                      ? `linear-gradient(135deg, rgba(${activeMeta.rgb},1) 0%, rgba(${activeMeta.rgb},0.8) 100%)`
                      : "var(--border)",
                    color: "#fff",
                    fontSize: 12.5,
                    fontWeight: 700,
                    cursor: batch.maxPerClaim ? "pointer" : "not-allowed",
                    boxShadow: batch.maxPerClaim ? `0 4px 14px rgba(${activeMeta.rgb},0.32)` : "none",
                    opacity: batch.maxPerClaim ? 1 : 0.6,
                  }}
                >
                  确认领取
                </button>
              </div>
            </div>
          </div>
        )
      })()
    : null

  const toastOverlay = toast ? (
    <div
      style={{
        position: "fixed",
        top: 70,
        left: "50%",
        transform: "translateX(-50%)",
        zIndex: 10000,
        backgroundColor: "rgba(22,45,77,0.92)",
        color: "#fff",
        fontSize: 12.5,
        padding: "9px 18px",
        borderRadius: 8,
        boxShadow: "0 8px 24px rgba(22,45,77,0.35)",
      }}
    >
      {toast}
    </div>
  ) : null

  const situationStyle = (type: RtSituationType) => {
    switch (type) {
      case "warning":
        return { color: "var(--red)", bg: "rgba(228,94,88,0.12)", border: "rgba(228,94,88,0.28)" }
      case "info":
        return { color: "var(--primary)", bg: "rgba(50,109,255,0.12)", border: "rgba(50,109,255,0.28)" }
      case "readonly":
        return { color: "var(--muted-foreground)", bg: "transparent", border: "transparent" }
      default:
        return { color: T.text, bg: "transparent", border: "transparent" }
    }
  }

  return (
    <div
      style={{
        height: "100%",
        display: "flex",
        flexDirection: "column",
        overflow: "hidden",
        backgroundColor: T.bg,
      }}
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          padding: "0 20px",
          height: 56,
          borderBottom: `1px solid ${T.border}`,
          backgroundColor: "var(--glass-bg-strong)",
          backdropFilter: "blur(16px)",
          WebkitBackdropFilter: "blur(16px)",
          flexShrink: 0,
          boxShadow: "0 8px 28px rgba(22,45,77,0.07)",
        }}
      >
        <div style={{ display: "flex", flexDirection: "column", justifyContent: "center" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <span style={{ fontWeight: 800, fontSize: 16, color: T.text, letterSpacing: "0.02em" }}>
              {activeTab === "recognition" ? "全量识别" : "我的待办"}
            </span>
            <RuleChip rules={RT_RULES} id="page" label="本页规则" />
          </div>
          <span style={{ fontSize: 11, color: T.textMuted, marginTop: 1 }}>
            {activeTab === "recognition"
              ? "相机实时识别全量事件 · 支持位置 / 事件类型 / 时间段检索"
              : "兼岗可办理 待立案、待核查、待作废审核"}
          </span>
        </div>
        <button
          onClick={() => setView("agent-pool")}
          title="Agent 处理池：监控与追溯视图，不是人工待办"
          style={{
            color: T.accent,
            border: "1px solid rgba(36,214,210,0.30)",
            backgroundColor: "rgba(36,214,210,0.08)",
            padding: "6px 14px",
            borderRadius: 9,
            cursor: "pointer",
            display: "flex",
            alignItems: "center",
            gap: 9,
            textAlign: "left",
            boxShadow: "inset 0 1px 0 rgba(255,255,255,0.45), 0 4px 14px rgba(36,214,210,0.10)",
            transition: "all 0.2s ease",
          }}
          onMouseEnter={(e) => {
            e.currentTarget.style.backgroundColor = "rgba(36,214,210,0.14)"
            e.currentTarget.style.boxShadow = "inset 0 1px 0 rgba(255,255,255,0.5), 0 6px 18px rgba(36,214,210,0.16)"
          }}
          onMouseLeave={(e) => {
            e.currentTarget.style.backgroundColor = "rgba(36,214,210,0.08)"
            e.currentTarget.style.boxShadow = "inset 0 1px 0 rgba(255,255,255,0.45), 0 4px 14px rgba(36,214,210,0.10)"
          }}
        >
          <span
            style={{
              width: 6,
              height: 6,
              borderRadius: "50%",
              backgroundColor: T.accent,
              display: "block",
              boxShadow: `0 0 8px ${T.accent}`,
              flexShrink: 0,
            }}
          />
          <span style={{ display: "flex", flexDirection: "column", gap: 2 }}>
            <span
              style={{
                display: "flex",
                alignItems: "baseline",
                gap: 5,
                fontSize: 12,
                fontWeight: 800,
                color: T.text,
                whiteSpace: "nowrap",
              }}
            >
              Agent 处理池
            </span>
            <span
              style={{
                fontFamily: T.mono,
                fontSize: 9.5,
                fontWeight: 600,
                color: T.textMuted,
                letterSpacing: "0.01em",
                whiteSpace: "nowrap",
              }}
            >
              监控与追溯视图 · 不是人工待办
            </span>
          </span>
          <span
            style={{
              fontSize: 13,
              fontWeight: 700,
              color: T.accent,
              lineHeight: 1,
            }}
          >
            ›
          </span>
        </button>
      </div>
      <div
        style={{
          flex: 1,
          display: "grid",
          gridTemplateColumns: "1fr",
          overflow: "hidden",
          gap: 12,
          padding: 12,
          minHeight: 0,
        }}
      >
        <Card
          style={{
            display: "flex",
            flexDirection: "column",
            overflow: "hidden",
          }}
        >
          <div
            style={{
              display: "flex",
              borderBottom: `1px solid ${T.border}`,
              flexShrink: 0,
              padding: "0 8px",
              gap: 4,
            }}
          >
            {([
              {
                id: "recognition" as const,
                label: "全量识别",
                count: recFilteredCount,
                color: T.accent,
                rgb: T.accentRGB,
              },
              {
                id: "case" as const,
                label: "待立案",
                count: caseDecisionCount,
                color: T.primary,
                rgb: T.primaryRGB,
              },
              {
                id: "inspect" as const,
                label: "待核查",
                count: inspectCount,
                color: T.purple,
                rgb: T.purpleRGB,
              },
              {
                id: "void" as const,
                label: "待作废审核",
                count: voidCount,
                color: T.orange,
                rgb: T.orangeRGB,
              },
            ] as const)
              .filter((tab) => tabAllowed(tab.id))
              .map((tab) => (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id)}
                style={{
                  padding: "11px 18px",
                  border: "none",
                  cursor: "pointer",
                  backgroundColor:
                    activeTab === tab.id
                      ? `rgba(${tab.rgb},0.06)`
                      : "transparent",
                  display: "flex",
                  alignItems: "center",
                  gap: 7,
                  borderBottom:
                    activeTab === tab.id
                      ? `2.5px solid ${tab.color}`
                      : "2.5px solid transparent",
                  color: activeTab === tab.id ? tab.color : T.textMuted,
                  fontSize: 13,
                  fontWeight: activeTab === tab.id ? 700 : 500,
                  borderRadius: "8px 8px 0 0",
                  transition: "all 0.2s ease",
                  boxShadow:
                    activeTab === tab.id
                      ? "inset 0 1px 0 rgba(255,255,255,0.5)"
                      : "none",
                }}
              >
                {tab.label}
                <span
                  style={{
                    fontSize: 11,
                    padding: "1px 7px",
                    borderRadius: 10,
                    backgroundColor:
                      activeTab === tab.id ? `rgba(${tab.rgb},0.08)` : T.card2,
                    color: activeTab === tab.id ? tab.color : T.textMuted,
                    fontWeight: activeTab === tab.id ? 700 : 500,
                    boxShadow:
                      activeTab === tab.id
                        ? `0 0 10px rgba(${tab.rgb},0.19)`
                        : "none",
                  }}
                >
                  {tab.count}
                </span>
              </button>
            ))}
            {/* 页签数字口径与页签顺序（RT_RULES.tabs）：悬停浮出 */}
            <div
              style={{
                marginLeft: "auto",
                display: "flex",
                alignItems: "center",
                paddingRight: 8,
              }}
            >
              <RuleChip rules={RT_RULES} id="tabs" label="规则" />
            </div>
          </div>

          {activeTab !== "recognition" && (
            <div
              style={{
                padding: "10px 16px",
                borderBottom: `1px solid ${T.border}`,
                display: "flex",
                alignItems: "center",
                flexShrink: 0,
                gap: 8,
              }}
            >
              <span style={{ fontSize: 12, color: T.text }}>
                {activeMeta.desc}{" "}
                {activeTab === "case" ? caseDecisionCount : events.length}{" "}
                件待审核。
              </span>
              <div
                style={{
                  marginLeft: "auto",
                  display: "flex",
                  alignItems: "center",
                }}
              >
                {/* 当前页签的规则（RT_RULES.case / inspect / void）：悬停浮出 */}
                <RuleChip rules={RT_RULES} id={activeTab} label="规则" />
              </div>
            </div>
          )}

          <div style={{ flex: 1, overflow: "auto", padding: 12 }}>
            {activeTab === "recognition" ? (
              <RecognitionInbox
                onView={(img) => setPreviewImage(img)}
                onFilteredCount={setRecFilteredCount}
              />
            ) : (
              <>
            {events.length === 0 ? (
              <div
                style={{
                  display: "flex",
                  flexDirection: "column",
                  alignItems: "center",
                  justifyContent: "center",
                  height: 200,
                  gap: 8,
                  color: T.textMuted,
                }}
              >
                <div style={{ fontSize: 11 }}>该批次暂无待审核事件</div>
              </div>
            ) : (
              <div
                style={{
                  border: `1px solid ${T.border}`,
                  borderRadius: 12,
                  overflow: "hidden",
                  backgroundColor: "var(--row-bg)",
                  backdropFilter: "blur(8px)",
                  WebkitBackdropFilter: "blur(8px)",
                  boxShadow: "0 8px 24px rgba(22,45,77,0.06)",
                }}
              >
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "72px 120px 1fr 1fr 120px 180px 80px",
                    padding: "12px 16px",
                    backgroundColor: "var(--card-2)",
                    borderBottom: `1px solid ${T.border}`,
                    fontSize: 12,
                    color: T.textMuted,
                    fontWeight: 700,
                    letterSpacing: "0.02em",
                  }}
                >
                  <span>缩略图</span>
                  <span>事件编号</span>
                  <span>类型</span>
                  <span>位置</span>
                  <span>发生时间</span>
                  <span>{activeTab === "inspect" ? "AI复审" : "当前情况"}</span>
                  <span style={{ textAlign: "center" }}>操作</span>
                </div>
                {events.map((evt) => {
                  const s = situationStyle(evt.situation.type)
                  // 自然消散件也计入待办：操作统一为「办理」，详情内确认「按自然消散结案」
                  const actionText = "办理"
                  return (
                    <div
                      key={evt.id}
                      style={{
                        display: "grid",
                        gridTemplateColumns: "72px 120px 1fr 1fr 120px 180px 80px",
                        alignItems: "center",
                        padding: "10px 16px",
                        borderBottom: `1px solid ${T.border}`,
                        transition: "all 0.2s ease",
                        backgroundColor: "transparent",
                      }}
                      onMouseEnter={(e) => {
                        e.currentTarget.style.backgroundColor = "var(--control-bg-hover)"
                        e.currentTarget.style.boxShadow = "inset 0 0 0 1px rgba(50,109,255,0.10)"
                      }}
                      onMouseLeave={(e) => {
                        e.currentTarget.style.backgroundColor = "transparent"
                        e.currentTarget.style.boxShadow = "none"
                      }}
                    >
                      <button
                        onClick={() => setPreviewImage(evt.imgUrls[0])}
                        style={{
                          width: 48,
                          height: 36,
                          borderRadius: 6,
                          overflow: "hidden",
                          flexShrink: 0,
                          border: "none",
                          padding: 0,
                          cursor: "pointer",
                          background: "transparent",
                          display: "block",
                          boxShadow: "0 2px 8px rgba(22,45,77,0.08)",
                          transition: "transform 0.2s ease",
                        }}
                        onMouseEnter={(e) => {
                          e.currentTarget.style.transform = "scale(1.05)"
                        }}
                        onMouseLeave={(e) => {
                          e.currentTarget.style.transform = "scale(1)"
                        }}
                      >
                        <img
                          src={evt.imgUrls[0]}
                          alt={evt.type}
                          style={{ width: "100%", height: "100%", objectFit: "cover" }}
                        />
                      </button>
                      <span
                        style={{
                          fontFamily: T.mono,
                          fontSize: 12,
                          color: T.text,
                          fontWeight: 700,
                        }}
                      >
                        {evt.id}
                      </span>
                      <span style={{ fontSize: 12, color: T.text, fontWeight: 600 }}>{evt.type}</span>
                      <span style={{ fontSize: 12, color: T.textMuted }}>{evt.location}</span>
                      <span
                        style={{
                          fontSize: 12,
                          color: T.textMuted,
                          fontFamily: T.mono,
                          fontWeight: 500,
                        }}
                      >
                        {evt.time}
                      </span>
                      <div>
                        {activeTab === "inspect" && evt.aiReview ? (
                          <span
                            style={{
                              display: "inline-flex",
                              alignItems: "center",
                              gap: 4,
                              fontSize: 11,
                              padding: "3px 9px",
                              borderRadius: 5,
                              fontWeight: 600,
                              boxShadow: "inset 0 1px 0 rgba(255,255,255,0.4)",
                              color:
                                evt.aiReview.conclusion === "正常结案"
                                  ? T.green
                                  : evt.aiReview.conclusion === "建议退回"
                                    ? "#E45A52"
                                    : "#E89B3A",
                              backgroundColor:
                                evt.aiReview.conclusion === "正常结案"
                                  ? "rgba(53,185,133,0.08)"
                                  : evt.aiReview.conclusion === "建议退回"
                                    ? "rgba(228,94,88,0.08)"
                                    : "rgba(232,155,58,0.08)",
                              border: `1px solid ${
                                evt.aiReview.conclusion === "正常结案"
                                  ? "rgba(53,185,133,0.25)"
                                  : evt.aiReview.conclusion === "建议退回"
                                    ? "rgba(228,94,88,0.25)"
                                    : "rgba(232,155,58,0.25)"
                              }`,
                            }}
                          >
                            <span
                              style={{
                                width: 5,
                                height: 5,
                                borderRadius: "50%",
                                backgroundColor:
                                  evt.aiReview.conclusion === "正常结案"
                                    ? T.green
                                    : evt.aiReview.conclusion === "建议退回"
                                      ? "#E45A52"
                                      : "#E89B3A",
                              }}
                            />
                            {evt.aiReview.conclusion}
                          </span>
                        ) : (
                          <span
                            style={{
                              display: "inline-flex",
                              alignItems: "center",
                              gap: 4,
                              fontSize: 11,
                              padding: "3px 9px",
                              borderRadius: 5,
                              color: s.color,
                              backgroundColor: s.bg,
                              border: `1px solid ${s.border}`,
                              fontWeight: 600,
                              boxShadow: "inset 0 1px 0 rgba(255,255,255,0.4)",
                            }}
                          >
                            <span
                              style={{
                                width: 5,
                                height: 5,
                                borderRadius: "50%",
                                backgroundColor: s.color,
                              }}
                            />
                            {evt.situation.text}
                          </span>
                        )}
                      </div>
                      <div style={{ textAlign: "center" }}>
                        <button
                          onClick={() => {
                            setSelectedEvent(evt)
                            setView(
                              activeTab === "case"
                                ? "case-decision"
                                : activeTab === "inspect"
                                  ? "inspect-decision"
                                  : "void-decision",
                            )
                          }}
                          style={{
                            fontSize: 12,
                            fontWeight: 700,
                            color: activeMeta.color,
                            border: `1px solid ${activeMeta.color}`,
                            backgroundColor: "transparent",
                            borderRadius: 6,
                            padding: "4px 14px",
                            cursor: "pointer",
                            transition: "all 0.2s ease",
                          }}
                          onMouseEnter={(e) => {
                            e.currentTarget.style.backgroundColor = activeMeta.color
                            e.currentTarget.style.color = "#fff"
                            e.currentTarget.style.boxShadow = `0 4px 14px rgba(${activeMeta.rgb},0.25)`
                          }}
                          onMouseLeave={(e) => {
                            e.currentTarget.style.backgroundColor = "transparent"
                            e.currentTarget.style.color = activeMeta.color
                            e.currentTarget.style.boxShadow = "none"
                          }}
                        >
                          {actionText}
                        </button>
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
              {(() => {
                const batch = claimBatchInfo(activeTab)
                const available = claimAvailableOf(activeTab)
                const cap = batch.maxPerClaim ?? available
                return (
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "center",
                      alignItems: "center",
                      gap: 12,
                      padding: "22px 0 8px",
                    }}
                  >
                    <button
                      onClick={() => {
                        if (!batch.enabled || isDealing) return
                        setClaimCount(Math.min(cap, available))
                        setClaimOpen(true)
                      }}
                      disabled={isDealing || !batch.enabled}
                      style={{
                        fontSize: 12,
                        fontWeight: 700,
                        color: isDealing || !batch.enabled ? T.textMuted : "#fff",
                        border: "none",
                        background: isDealing || !batch.enabled
                          ? T.card2
                          : activeMeta.color,
                        borderRadius: 10,
                        padding: "9px 28px",
                        cursor: isDealing || !batch.enabled ? "not-allowed" : "pointer",
                        display: "flex",
                        alignItems: "center",
                        gap: 6,
                        boxShadow: isDealing || !batch.enabled
                          ? "none"
                          : `0 4px 16px rgba(${activeMeta.rgb},0.32)`,
                        transition: "all 0.2s ease",
                      }}
                      onMouseEnter={(e) => {
                        if (!isDealing && batch.enabled) {
                          e.currentTarget.style.transform = "translateY(-1px)"
                          e.currentTarget.style.boxShadow = `0 6px 22px rgba(${activeMeta.rgb},0.4)`
                        }
                      }}
                      onMouseLeave={(e) => {
                        if (!isDealing && batch.enabled) {
                          e.currentTarget.style.transform = "translateY(0)"
                          e.currentTarget.style.boxShadow = `0 4px 16px rgba(${activeMeta.rgb},0.32)`
                        }
                      }}
                    >
                      {isDealing && (
                        <span
                          style={{
                            width: 12,
                            height: 12,
                            border: "2px solid rgba(255,255,255,0.35)",
                            borderTopColor: "#fff",
                            borderRadius: "50%",
                            animation: "deal-spin 0.8s linear infinite",
                          }}
                        />
                      )}
                      {isDealing
                        ? "领取中..."
                        : !batch.enabled
                          ? "领取待办（已停用）"
                          : "领取待办"}
                    </button>
                    <span
                      style={{
                        fontSize: 10.5,
                        color: batch.enabled ? T.textMuted : "var(--red)",
                      }}
                    >
                      {batch.enabled
                        ? batch.maxPerClaim
                          ? `来自治理配置 · 待办领取：单次最多领取 ${batch.maxPerClaim} 件`
                          : "请先在治理配置 · 待办领取中设置每次领取件数"
                        : "该批次已在治理配置中停用，领取入口已关闭"}
                    </span>
                    {/* 获取事件规则（RT_RULES.fetch）：悬停浮出 */}
                    <RuleChip rules={RT_RULES} id="fetch" label="规则" />
                  </div>
                )
              })()}
              </>
            )}
          </div>
        </Card>

        {isDealing && (
          <div style={{ position: "fixed", inset: 0, pointerEvents: "none", zIndex: 9998 }}>
            {Array.from({ length: Math.min(lastClaimCount, 12) }).map((_, i) => {
              const angle = -20 + i * 4
              const spreadX = -80 - i * 35
              const spreadY = 120 + i * 28
              return (
                <div
                  key={i}
                  className="deal-card"
                  style={{
                    top: "52px",
                    right: "16px",
                    ["--deal-x" as string]: `${spreadX}px`,
                    ["--deal-y" as string]: `${spreadY}px`,
                    ["--deal-rotate" as string]: `${angle}deg`,
                    animationDelay: `${i * 60}ms`,
                  }}
                />
              )
            })}
          </div>
        )}

        {claimDialogOverlay}
        {toastOverlay}
        {previewOverlay}
      </div>
    </div>
  )
}

// ─── EventArchive ─────────────────────────────────────────────────────────────

interface ArchiveEvent {
  id: string
  finalStatus: "已结案" | "已作废" | "无效" | "无需立案"
  type: string
  location: string
  happenTime: string
  endTime: string
  inspector: string
  duration: string
  hasRecurrence: boolean
  imgUrls: string[]
  /** 处置后图（网格员提交；缺省时回退为 1 张处置后图） */
  afterImgs?: string[]
  /** 督察员回传图（外场督查） */
  supImgs?: string[]
  /** 网格员处置提交（与待核查同一套卡结构；只读） */
  gridSubmits?: SubmitRec[]
  /** 督察员外场回传（现场反馈不是核查结论） */
  fieldReturns?: FieldReturnRec[]
  /**
   * 处理轨迹（只读）：按事件实际走过的节点写，没发生过的环节不编。
   * imgs 为该环节的材料张数，缺省按 0 张显示（0 张也保留该段）。
   */
  timeline?: {
    time: string
    title: string
    actor: string
    color: string
    desc: string
    imgs?: number
  }[]
}
const archiveEvents: ArchiveEvent[] = [
  {
    id: "DC-2026-08155",
    finalStatus: "已结案",
    type: "共享单车违规停放",
    location: "朝阳门南小街地铁口",
    happenTime: "2026-08-18 14:22",
    endTime: "2026-08-19 09:15",
    inspector: "张晓琳",
    duration: "18小时53分",
    hasRecurrence: false,
    imgUrls: [
      eventImage("共享单车违规停放", "after"),
      eventImage("共享单车违规停放", "during"),
    ],
    // 只经过网格员处置结案：仅网格员提交卡（12号提示词 §5）
    gridSubmits: [
      { by: "李建国", time: "2026-08-18 18:55", note: "现场已全部清理完毕，上传处置后图2张，申请核查", imgs: 2 },
    ],
    timeline: [
      { time: "14:22", title: "AI摄像头识别", actor: "系统", color: T.primary, imgs: 1,
        desc: "CAM-CYM-023 识别到地铁口西侧大量共享单车无序堆放，置信度 91%，触发自动上报" },
      { time: "14:23", title: "Agent自动处理", actor: "Agent", color: T.accent, imgs: 0,
        desc: "完成查重（无存续重复事件）、坐标匹配（朝阳门南小街网格 ±4m）、证据打包，预填立案字段，AI建议立案" },
      { time: "14:31", title: "人工立案审核", actor: "张晓琳", color: T.primary, imgs: 0,
        desc: "审核员确认立案，事件等级调整为「较重」，派发至朝阳门南小街网格，责任人：李建国" },
      { time: "14:45", title: "网格员接单", actor: "李建国（网格员）", color: T.purple, imgs: 0,
        desc: "接收任务并到场，反馈「已到达，正在联系共享单车运营方」" },
      { time: "16:10", title: "运营方介入", actor: "李建国（网格员）", color: T.purple, imgs: 2,
        desc: "运营方到场整理，网格员现场监督清场，上传处置中图2张" },
      { time: "18:55", title: "网格员提交处置", actor: "李建国（网格员）", color: T.purple, imgs: 2,
        desc: "上传处置后图2张并填写处置说明「现场已全部清理完毕」→ 进入待核查" },
      { time: "19:08", title: "AI核查对照", actor: "Agent", color: T.accent, imgs: 0,
        desc: "处置后图与发生时刻图对照，确认违规情况已消除，建议结案，置信度 96%；仍由核查人决定" },
      { time: "2026-08-19 09:15", title: "人工核查结案", actor: "张晓琳（核查人）", color: T.green, imgs: 0,
        desc: "核查人确认结案并归档（人工决定），总处置时长 18小时53分" },
    ],
  },
  {
    id: "DC-2026-20580",
    finalStatus: "已结案",
    type: "暴露垃圾",
    location: "安定门内大街17号临街商户前",
    happenTime: "2026-08-16 08:42",
    endTime: "2026-08-17 10:20",
    inspector: "张晓琳",
    duration: "25小时38分",
    hasRecurrence: false,
    imgUrls: [eventImage("暴露垃圾", "during")],
    afterImgs: [eventImage("暴露垃圾", "after2"), eventImage("暴露垃圾", "after3")],
    supImgs: [eventImage("暴露垃圾", "before"), eventImage("暴露垃圾", "during")],
    // 网格员处置提交 + 督察员外场回传：两份记录并存，不合成一条（12号提示词 §5）
    gridSubmits: [
      { by: "赵磊", time: "2026-08-16 14:30", note: "暴露垃圾已清运完毕并转运至垃圾楼，现场冲洗干净，采集处置后图2张", imgs: 2 },
    ],
    fieldReturns: [
      {
        by: "孙倩",
        time: "2026-08-17 08:55",
        feedback: "已恢复",
        note: "现场已清理，路面无残留，同机位拍照回传",
        imgs: 2,
      },
    ],
    timeline: [
      {
        time: "08:42",
        title: "AI摄像头识别",
        actor: "系统",
        color: T.primary,
        desc: "CAM-ADM-014 识别到临街商户前暴露垃圾堆积，置信度 93%，触发自动上报（图1张）",
        imgs: 1,
      },
      {
        time: "08:55",
        title: "人工立案审核",
        actor: "张晓琳",
        color: T.primary,
        desc: "确认立案，派发安定门街道网格，责任人：赵磊",
        imgs: 0,
      },
      {
        time: "14:30",
        title: "网格员提交处置",
        actor: "赵磊（网格员）",
        color: T.purple,
        desc: "上传处置后图2张并填写处置说明「已清运完毕，现场冲洗干净」→ 进入待核查",
        imgs: 2,
      },
      {
        time: "14:41",
        title: "AI核查对照",
        actor: "Agent",
        color: T.accent,
        desc: "处置后图与发生时刻图对照，建议结案；置信度不足阈值，转人工核查",
        imgs: 0,
      },
      {
        time: "16:02",
        title: "发起外场督查",
        actor: "张晓琳（核查人）",
        color: T.purple,
        desc: "证据角度存疑，派督察员外场督查，事件转入待督查",
        imgs: 0,
      },
      {
        time: "08:55",
        title: "督察员现场回传",
        actor: "孙倩（督察员）",
        color: T.purple,
        desc: "现场反馈「已恢复」，同机位回传督查图2张。注：现场反馈，不是核查结论",
        imgs: 2,
      },
      {
        time: "08:56",
        title: "回到待核查",
        actor: "系统",
        color: T.textMuted,
        desc: "事件第二次进入待核查，等待核查人决定",
        imgs: 0,
      },
      {
        time: "10:20",
        title: "人工核查结案",
        actor: "张晓琳（核查人）",
        color: T.green,
        desc: "核查人确认结案并归档（人工决定，与督察员现场反馈分开记录），总时长 25小时38分",
        imgs: 0,
      },
    ],
  },
  {
    id: "DC-2026-08147",
    finalStatus: "已结案",
    type: "无证户外广告",
    location: "东直门内大街32号楼南立面",
    happenTime: "2026-08-17 09:00",
    endTime: "2026-08-18 16:40",
    inspector: "陈明",
    duration: "31小时40分",
    hasRecurrence: true,
    imgUrls: [
      eventImage("无证户外广告", "after"),
      eventImage("无证户外广告", "during"),
    ],
    // 曾发生 1 次核查退回：同一角色（网格员）两次提交按时间列出，最新一条标「本次」（12号提示词 §1）
    gridSubmits: [
      { by: "王强", time: "2026-08-17 15:20", note: "违规广告牌已拆除一半，剩余部分当日未能完成", imgs: 1 },
      { by: "王强", time: "2026-08-18 14:10", note: "剩余违规广告全部拆除完毕，采集处置后图2张", imgs: 2 },
    ],
    timeline: [
      { time: "09:00", title: "AI摄像头识别", actor: "系统", color: T.primary, imgs: 1,
        desc: "CAM-DZM-008 识别到东直门内大街32号楼南立面新增无证广告牌，置信度 92%，触发自动上报" },
      { time: "09:03", title: "Agent自动处理", actor: "Agent", color: T.accent, imgs: 0,
        desc: "查重无存续重复事件，坐标匹配东直门内大街网格，证据打包，预填立案字段，AI建议立案" },
      { time: "09:14", title: "人工立案审核", actor: "陈明", color: T.primary, imgs: 0,
        desc: "审核员确认立案，事件等级「较重」，派发至东直门内大街网格，责任人：王强" },
      { time: "13:05", title: "网格员接单", actor: "王强（网格员）", color: T.purple, imgs: 0,
        desc: "到场核实，广告牌固定于楼体南立面，需联系商户配合拆除" },
      { time: "15:20", title: "网格员提交处置", actor: "王强（网格员）", color: T.purple, imgs: 1,
        desc: "第 1 次提交：广告牌已拆除一半，上传处置图1张，说明「剩余部分当日未能完成」→ 进入待核查" },
      { time: "15:32", title: "AI核查对照", actor: "Agent", color: T.accent, imgs: 0,
        desc: "处置图与发生时刻图对照，违规情况部分消除，置信度不足阈值，转人工核查" },
      { time: "16:45", title: "核查人退回处置", actor: "陈明（核查人）", color: T.red, imgs: 0,
        desc: "证据不足且问题未闭环（广告牌仍有一半未拆），退回继续处置，不计入退回上限" },
      { time: "2026-08-18 14:10", title: "网格员再次提交", actor: "王强（网格员）", color: T.purple, imgs: 2,
        desc: "第 2 次提交（本次）：剩余违规广告全部拆除完毕，上传处置后图2张 → 回到待核查" },
      { time: "2026-08-18 14:26", title: "AI核查对照", actor: "Agent", color: T.accent, imgs: 0,
        desc: "两次处置后图与发生时刻图对照，违规情况已消除，建议结案；仍由核查人决定" },
      { time: "2026-08-18 16:40", title: "人工核查结案", actor: "陈明（核查人）", color: T.green, imgs: 0,
        desc: "核查人确认结案并归档（人工决定，与核查退回分开记录），总处置时长 31小时40分" },
    ],
  },
  {
    id: "DC-2026-08138",
    finalStatus: "已作废",
    type: "违规施工",
    location: "建国门外大街16号在建项目",
    happenTime: "2026-08-16 07:30",
    endTime: "2026-08-17 11:00",
    inspector: "张晓琳",
    duration: "27小时30分",
    hasRecurrence: false,
    imgUrls: [eventImage("违规施工", "after")],
    // 已作废：只写实际走过的节点（发现 → 立案 → 待处置 → 作废申请 → 待作废审核 → 批准作废）
    timeline: [
      { time: "07:30", title: "AI摄像头识别", actor: "系统", color: T.primary, imgs: 1,
        desc: "CAM-JGM-006 识别到在建项目围挡外渣土未覆盖，置信度 89%，触发自动上报" },
      { time: "07:41", title: "人工立案审核", actor: "张晓琳", color: T.primary, imgs: 0,
        desc: "审核员确认立案，事件等级「一般」，派发至建国门外大街网格，责任人：李建国" },
      { time: "07:58", title: "待处置", actor: "网格员 李建国", color: T.purple, imgs: 0,
        desc: "任务派发至网格员，进入待处置" },
      { time: "2026-08-16 15:20", title: "网格员现场反馈无法处置", actor: "李建国（网格员）", color: T.purple, imgs: 1,
        desc: "到场核实：该地块产权方不在本辖区，责任主体判定有误，非本网格可处置范围，上传现场照片1张" },
      { time: "2026-08-16 15:35", title: "作废申请", actor: "李建国（网格员）", color: T.amber, imgs: 0,
        desc: "申请人按事件标准「作废申请原因」提交：ZF-01 责任主体判定错误；附现场证据与申请说明，申请作废" },
      { time: "2026-08-16 15:36", title: "待作废审核", actor: "系统", color: T.textMuted, imgs: 0,
        desc: "事件转入待作废审核，处置时限暂停，等待审核人处理" },
      { time: "2026-08-17 11:00", title: "批准作废", actor: "张晓琳（审核人）", color: T.textMuted, imgs: 0,
        desc: "审核人核对产权与责任边界，批准作废：原因 ZF-01 责任主体判定错误；流程终止并归档" },
    ],
  },
  {
    id: "DC-2026-08129",
    finalStatus: "无效",
    type: "乱堆杂物（误报）",
    location: "北新桥三条胡同深处",
    happenTime: "2026-08-15 21:18",
    endTime: "2026-08-15 21:45",
    inspector: "陈明",
    duration: "27分钟",
    hasRecurrence: false,
    imgUrls: [eventImage("乱堆杂物（误报）", "during")],
    // 无效：只写实际走过的节点（发现 → 判定无效），不编立案 / 处置 / 核查 / 督查
    timeline: [
      { time: "21:18", title: "AI摄像头识别", actor: "系统", color: T.primary, imgs: 1,
        desc: "CAM-BXQ-011 识别到胡同深处堆放杂物，置信度 74%（低于阈值，转人工复核），触发上报" },
      { time: "21:22", title: "全量识别审核", actor: "陈明", color: T.primary, imgs: 0,
        desc: "审核人查看发生时刻图与线索信息，进入无效判定" },
      { time: "2026-08-15 21:45", title: "判定无效", actor: "陈明（审核人）", color: T.red, imgs: 0,
        desc: "固定原因：不属于事件范围（NL-01）。该处为居民装修材料临时堆放并已向胡同管家报备，不构成违规；不立案、不派发、不计时，归档至事件档案" },
    ],
  },
  {
    id: "DC-2026-08121",
    finalStatus: "已结案",
    type: "店外经营占道",
    location: "东四十条甲22号临街餐馆",
    happenTime: "2026-08-15 12:10",
    endTime: "2026-08-15 17:55",
    inspector: "张晓琳",
    duration: "5小时45分",
    hasRecurrence: true,
    imgUrls: [
      eventImage("店外经营占道", "after"),
      eventImage("店外经营占道", "during"),
    ],
    // 只经过网格员处置结案：仅网格员提交卡
    gridSubmits: [
      { by: "周敏", time: "2026-08-15 16:40", note: "店外物品已归店入室，占道解除，采集处置后图2张", imgs: 2 },
    ],
    timeline: [
      { time: "12:10", title: "AI摄像头识别", actor: "系统", color: T.primary, imgs: 1,
        desc: "CAM-DSS-021 识别到餐馆门前桌椅货架外摆占道，置信度 90%，触发自动上报" },
      { time: "12:12", title: "Agent自动处理", actor: "Agent", color: T.accent, imgs: 0,
        desc: "查重无存续重复事件，坐标匹配东四十条网格，证据打包，预填立案字段，AI建议立案" },
      { time: "12:26", title: "人工立案审核", actor: "张晓琳", color: T.primary, imgs: 0,
        desc: "审核员确认立案，事件等级「一般」，派发至东四十条网格，责任人：周敏" },
      { time: "12:41", title: "网格员接单", actor: "周敏（网格员）", color: T.purple, imgs: 0,
        desc: "到场核实并告知商户，商户配合将店外桌椅货架收回店内" },
      { time: "16:40", title: "网格员提交处置", actor: "周敏（网格员）", color: T.purple, imgs: 2,
        desc: "店外物品已归店入室，上传处置后图2张并填写处置说明 → 进入待核查" },
      { time: "16:52", title: "AI核查对照", actor: "Agent", color: T.accent, imgs: 0,
        desc: "处置后图与发生时刻图对照，占道已解除，建议结案；仍由核查人决定" },
      { time: "17:55", title: "人工核查结案", actor: "张晓琳（核查人）", color: T.green, imgs: 0,
        desc: "核查人确认结案并归档（人工决定），总处置时长 5小时45分" },
    ],
  },
  {
    id: "DC-2026-08112",
    finalStatus: "无需立案",
    type: "店外经营占道",
    location: "东四南大街14号临街店面",
    happenTime: "2026-08-14 10:32",
    endTime: "2026-08-14 10:47",
    inspector: "王倩",
    duration: "15分钟",
    hasRecurrence: false,
    imgUrls: [eventImage("店外经营占道", "during")],
    // 无需立案：只写实际走过的节点（发现 → 审核有效 → 待立案 → 无需立案）
    timeline: [
      { time: "10:32", title: "AI摄像头识别", actor: "系统", color: T.primary, imgs: 1,
        desc: "CAM-DSN-017 识别到临街店面门前物品外摆，置信度 86%，触发自动上报" },
      { time: "10:35", title: "审核有效", actor: "王倩（审核人）", color: T.primary, imgs: 0,
        desc: "审核人确认线索有效，事件进入待立案" },
      { time: "10:36", title: "待立案", actor: "系统", color: T.textMuted, imgs: 0,
        desc: "事件进入待立案，等待立案人确认立案或无需立案" },
      { time: "2026-08-14 10:47", title: "无需立案", actor: "王倩（立案人）", color: T.amber, imgs: 0,
        desc: "立案人确认无需立案，理由：商户在门前划定的临时卸货区内作业，属合规经营；不派发、不计处置时限，归档至事件档案" },
    ],
  },
]
const stColor: Record<string, string> = {
  已结案: T.green,
  已作废: T.textMuted,
  无效: T.red,
  无需立案: T.amber,
}
const stBg: Record<string, string> = {
  已结案: "rgba(53,185,133,0.08)",
  已作废: "rgba(110,129,151,0.08)",
  无效: "rgba(228,94,88,0.08)",
  无需立案: "rgba(255,122,66,0.08)",
}

function EventArchive() {
  const [selected, setSelected] = useState<ArchiveEvent | null>(null)
  const [filterStatus, setFilterStatus] = useState("全部")
  const [searchQuery, setSearchQuery] = useState("")
  const [showAIQuery, setShowAIQuery] = useState(false)
  const [aiQuery, setAiQuery] = useState("")
  const [aiResult, setAiResult] = useState<string | null>(null)
  const [aiLoading, setAiLoading] = useState(false)
  const [dateFrom, setDateFrom] = useState("")
  const [dateTo, setDateTo] = useState("")
  // 证据对照（档案只读）：与待核查同一套壳，右栏只有处置后 / 核查两档
  const [evTab, setEvTab] = useState<EvidenceTab>("after")
  const [evIdx, setEvIdx] = useState(0)
  useEffect(() => {
    if (!selected) return
    const hasField = (selected.supImgs?.length ?? 0) > 0
    setEvTab(hasField ? "field" : "after")
    setEvIdx(hasField ? (selected.supImgs?.length ?? 0) - 1 : 0)
  }, [selected])

  const handleAiQuery = (q: string) => {
    setAiQuery(q)
    setAiLoading(true)
    setAiResult(null)
    setTimeout(() => {
      setAiLoading(false)
      if (q.includes("共享单车") || q.includes("北新桥"))
        setAiResult(
          "找到 2 件符合条件的已结案事件：DC-2026-08155（朝阳门南小街地铁口，处置时长 18h53m）、DC-2026-08147（东直门内大街，处置时长 31h40m）。其中 DC-2026-08147 曾发生1次核查退回。",
        )
      else if (q.includes("对比") || q.includes("平均"))
        setAiResult(
          "朝阳门街道近两周平均处置时长 19.2小时，东直门街道 24.6小时。东直门街道超时事件占比更高（37%），建议重点关注其处置链路。",
        )
      else if (q.includes("复发"))
        setAiResult(
          "共找到 2 件结案后出现复发关联的事件：DC-2026-08147（无证户外广告，2026-08-17）、DC-2026-08121（店外经营占道，2026-08-15）。两件均已生成复发专题观察记录。",
        )
      else setAiResult("根据您的查询条件，共找到 3 件符合条件的事件。")
    }, 900)
  }

  const filtered = archiveEvents.filter((e) => {
    if (filterStatus !== "全部" && e.finalStatus !== filterStatus) return false
    if (
      searchQuery &&
      !e.id.includes(searchQuery) &&
      !e.type.includes(searchQuery) &&
      !e.location.includes(searchQuery)
    )
      return false
    if (dateFrom && e.happenTime < dateFrom) return false
    if (dateTo && e.happenTime > dateTo + " 23:59") return false
    return true
  })

  const glassInput = (
    width?: number | string,
    pad?: string,
    fz?: number,
  ): React.CSSProperties => ({
    padding: pad ?? "6px 10px 6px 30px",
    backgroundColor: "var(--chip-bg)",
    border: `1px solid ${T.glassBorder}`,
    borderRadius: 8,
    color: T.text,
    fontSize: fz ?? 12,
    width: width ?? "auto",
    outline: "none",
    backdropFilter: "blur(6px)",
    WebkitBackdropFilter: "blur(6px)",
    boxShadow: "inset 0 1px 2px rgba(22,45,77,0.04)",
    transition: "all 0.2s ease",
  })

  const statusPill = (status: string): React.CSSProperties => ({
    display: "inline-flex",
    alignItems: "center",
    gap: 5,
    fontSize: 10,
    padding: "3px 8px",
    borderRadius: 10,
    backgroundColor: stBg[status],
    color: stColor[status],
    fontWeight: 600,
    whiteSpace: "nowrap",
    border: `1px solid ${stColor[status]}22`,
    boxShadow: "inset 0 1px 0 rgba(255,255,255,0.35)",
  })

  return (
    <div
      style={{
        height: "100%",
        display: "flex",
        flexDirection: "column",
        overflow: "hidden",
        backgroundColor: T.bg,
      }}
    >
      {/* Header */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          padding: "0 20px",
          height: 56,
          borderBottom: `1px solid ${T.border}`,
          backgroundColor: "var(--glass-bg-strong)",
          backdropFilter: "blur(16px)",
          WebkitBackdropFilter: "blur(16px)",
          flexShrink: 0,
          boxShadow: "0 8px 28px rgba(22,45,77,0.07)",
        }}
      >
        <div style={{ display: "flex", flexDirection: "column", justifyContent: "center" }}>
          <span style={{ fontWeight: 800, fontSize: 16, color: T.text, letterSpacing: "0.02em" }}>
            事件档案
          </span>
          <span style={{ fontSize: 11, color: T.textMuted, marginTop: 1 }}>
            历史事件归档与 AI 查档
          </span>
        </div>
        <button
          onClick={() => setShowAIQuery(!showAIQuery)}
          style={{
            fontSize: 12,
            color: "#fff",
            border: "none",
            background: showAIQuery
              ? `linear-gradient(135deg, #24D6D2 0%, #326DFF 100%)`
              : `linear-gradient(135deg, #326DFF 0%, #24D6D2 100%)`,
            padding: "6px 14px",
            borderRadius: 10,
            cursor: "pointer",
            fontWeight: 700,
            display: "flex",
            alignItems: "center",
            gap: 6,
            boxShadow: showAIQuery
              ? "inset 0 1px 0 rgba(255,255,255,0.35), 0 4px 16px rgba(36,214,210,0.35)"
              : "inset 0 1px 0 rgba(255,255,255,0.35), 0 4px 16px rgba(50,109,255,0.32)",
            transition: "all 0.2s ease",
          }}
          onMouseEnter={(e) => {
            e.currentTarget.style.transform = "translateY(-1px)"
            e.currentTarget.style.boxShadow = showAIQuery
              ? "inset 0 1px 0 rgba(255,255,255,0.4), 0 6px 22px rgba(36,214,210,0.45)"
              : "inset 0 1px 0 rgba(255,255,255,0.4), 0 6px 22px rgba(50,109,255,0.42)"
          }}
          onMouseLeave={(e) => {
            e.currentTarget.style.transform = "translateY(0)"
            e.currentTarget.style.boxShadow = showAIQuery
              ? "inset 0 1px 0 rgba(255,255,255,0.35), 0 4px 16px rgba(36,214,210,0.35)"
              : "inset 0 1px 0 rgba(255,255,255,0.35), 0 4px 16px rgba(50,109,255,0.32)"
          }}
        >
          <span
            style={{
              width: 6,
              height: 6,
              borderRadius: "50%",
              backgroundColor: "#fff",
              display: "block",
              boxShadow: "0 0 8px rgba(255,255,255,0.9)",
            }}
          />
          AI查档
        </button>
      </div>

      <div
        style={{
          flex: 1,
          display: "flex",
          overflow: "hidden",
          gap: 12,
          padding: 12,
          minHeight: 0,
        }}
      >
        {/* 左侧列表 */}
        <Card
          style={{
            flex: 1,
            display: "flex",
            flexDirection: "column",
            overflow: "hidden",
            minWidth: 0,
            position: "relative",
          }}
        >
          {/* 顶部渐变装饰线 */}
          <div
            style={{
              position: "absolute",
              top: 0,
              left: 14,
              right: 14,
              height: 2,
              borderRadius: "0 0 2px 2px",
              backgroundImage: `linear-gradient(90deg, ${T.primary} 0%, ${T.accent} 100%)`,
              opacity: 0.75,
            }}
          />
          {/* Filter bar */}
          <div
            style={{
              padding: "12px 14px",
              borderBottom: `1px solid ${T.border}`,
              display: "flex",
              alignItems: "center",
              gap: 10,
              flexShrink: 0,
              flexWrap: "wrap",
            }}
          >
            <div style={{ position: "relative" }}>
              <svg
                width="14"
                height="14"
                viewBox="0 0 24 24"
                fill="none"
                stroke={T.textMuted}
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                style={{
                  position: "absolute",
                  left: 10,
                  top: "50%",
                  transform: "translateY(-50%)",
                  pointerEvents: "none",
                }}
              >
                <circle cx="11" cy="11" r="8" />
                <path d="m21 21-4.3-4.3" />
              </svg>
              <input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="搜索ID、类型或位置..."
                style={glassInput(170)}
              />
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
              <input
                type="date"
                value={dateFrom}
                onChange={(e) => setDateFrom(e.target.value)}
                style={{
                  ...glassInput(126, "5px 8px", 11),
                  paddingLeft: 8,
                  color: dateFrom ? T.text : T.textMuted,
                }}
              />
              <span style={{ fontSize: 11, color: T.textMuted }}>—</span>
              <input
                type="date"
                value={dateTo}
                onChange={(e) => setDateTo(e.target.value)}
                style={{
                  ...glassInput(126, "5px 8px", 11),
                  paddingLeft: 8,
                  color: dateTo ? T.text : T.textMuted,
                }}
              />
              {(dateFrom || dateTo) && (
                <button
                  onClick={() => {
                    setDateFrom("")
                    setDateTo("")
                  }}
                  style={{
                    width: 22,
                    height: 22,
                    borderRadius: "50%",
                    fontSize: 13,
                    color: T.textMuted,
                    background: "var(--row-bg)",
                    border: `1px solid ${T.glassBorder}`,
                    cursor: "pointer",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    transition: "all 0.2s ease",
                  }}
                  onMouseEnter={(e) => {
                    e.currentTarget.style.backgroundColor = "rgba(228,94,88,0.1)"
                    e.currentTarget.style.color = T.red
                    e.currentTarget.style.borderColor = "rgba(228,94,88,0.25)"
                  }}
                  onMouseLeave={(e) => {
                    e.currentTarget.style.backgroundColor = "var(--row-bg)"
                    e.currentTarget.style.color = T.textMuted
                    e.currentTarget.style.borderColor = T.glassBorder
                  }}
                >
                  ×
                </button>
              )}
            </div>
            <div
              style={{
                display: "flex",
                gap: 0,
                backgroundColor: "var(--row-bg)",
                borderRadius: 10,
                padding: 3,
                border: `1px solid ${T.glassBorder}`,
                boxShadow: "inset 0 1px 2px rgba(22,45,77,0.04)",
              }}
            >
              {["全部", "已结案", "已作废", "无效", "无需立案"].map((s) => {
                const active = filterStatus === s
                return (
                  <button
                    key={s}
                    onClick={() => setFilterStatus(s)}
                    style={{
                      padding: "4px 10px",
                      borderRadius: 8,
                      fontSize: 11,
                      cursor: "pointer",
                      border: "none",
                      backgroundColor: active
                        ? "rgba(255,255,255,0.95)"
                        : "transparent",
                      color: active ? stColor[s] || T.primary : T.textMuted,
                      fontWeight: active ? 700 : 500,
                      boxShadow: active
                        ? `0 2px 8px ${stColor[s] || T.primary}25, inset 0 1px 0 rgba(255,255,255,0.8)`
                        : "none",
                      transition: "all 0.2s ease",
                      position: "relative",
                    }}
                    onMouseEnter={(e) => {
                      if (!active) e.currentTarget.style.color = stColor[s] || T.primary
                    }}
                    onMouseLeave={(e) => {
                      if (!active) e.currentTarget.style.color = T.textMuted
                    }}
                  >
                    {s}
                  </button>
                )
              })}
            </div>
            <span
              style={{
                marginLeft: "auto",
                fontSize: 11,
                color: T.text,
                whiteSpace: "nowrap",
                fontWeight: 700,
                padding: "3px 10px",
                borderRadius: 10,
                backgroundColor: "rgba(50,109,255,0.08)",
                border: `1px solid rgba(50,109,255,0.15)`,
              }}
            >
              {filtered.length} 件
            </span>
          </div>

          {/* 表头 */}
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "76px 120px 1fr 1fr 84px 64px 76px",
              gap: 10,
              padding: "10px 14px",
              borderBottom: `1px solid ${T.border}`,
              fontSize: 11,
              color: T.textMuted,
              fontWeight: 700,
              flexShrink: 0,
              backgroundColor: "var(--card-2)",
              backdropFilter: "blur(8px)",
              WebkitBackdropFilter: "blur(8px)",
              letterSpacing: "0.02em",
            }}
          >
            <span>缩略图</span>
            <span>事件编号</span>
            <span style={{ paddingLeft: 20 }}>问题类型</span>
            <span>事件位置</span>
            <span style={{ marginLeft: -20 }}>终态</span>
            <span>审核人</span>
            <span>总时长</span>
          </div>

          {/* Table rows */}
          <div style={{ flex: 1, overflowY: "auto" }}>
            {filtered.map((evt) => (
              <div
                key={evt.id}
                onClick={() =>
                  setSelected(selected?.id === evt.id ? null : evt)
                }
                style={{
                  display: "grid",
                  gridTemplateColumns: "76px 120px 1fr 1fr 84px 64px 76px",
                  gap: 10,
                  padding: "10px 14px",
                  borderBottom: `1px solid ${T.border}`,
                  borderLeft:
                    selected?.id === evt.id
                      ? `3px solid ${T.primary}`
                      : "3px solid transparent",
                  cursor: "pointer",
                  backgroundColor:
                    selected?.id === evt.id
                      ? "rgba(50,109,255,0.05)"
                      : "transparent",
                  alignItems: "center",
                  transition: "all 0.2s ease",
                }}
                onMouseEnter={(e) => {
                  if (selected?.id !== evt.id) {
                    e.currentTarget.style.backgroundColor = "var(--control-bg)"
                    e.currentTarget.style.boxShadow = "inset 0 0 0 1px rgba(50,109,255,0.08)"
                  }
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.backgroundColor =
                    selected?.id === evt.id ? "rgba(50,109,255,0.05)" : "transparent"
                  e.currentTarget.style.boxShadow = "none"
                }}
              >
                {/* 缩略图 */}
                <div
                  style={{
                    width: 72,
                    height: 48,
                    borderRadius: 8,
                    overflow: "hidden",
                    position: "relative",
                    flexShrink: 0,
                    boxShadow: "0 3px 10px rgba(22,45,77,0.1)",
                    transition: "transform 0.25s ease",
                  }}
                  onMouseEnter={(e) => {
                    e.currentTarget.style.transform = "scale(1.05)"
                  }}
                  onMouseLeave={(e) => {
                    e.currentTarget.style.transform = "scale(1)"
                  }}
                >
                  <img
                    src={evt.imgUrls[0]}
                    alt=""
                    style={{
                      width: "100%",
                      height: "100%",
                      objectFit: "cover",
                      display: "block",
                    }}
                  />
                  {evt.imgUrls.length > 1 && (
                    <div
                      style={{
                        position: "absolute",
                        bottom: 4,
                        right: 4,
                        fontSize: 9,
                        fontWeight: 700,
                        backgroundColor: "rgba(22,45,77,0.72)",
                        color: "#fff",
                        padding: "2px 5px",
                        borderRadius: 5,
                        boxShadow: "0 2px 6px rgba(0,0,0,0.18)",
                        backdropFilter: "blur(4px)",
                        WebkitBackdropFilter: "blur(4px)",
                      }}
                    >
                      +{evt.imgUrls.length - 1}
                    </div>
                  )}
                </div>
                {/* 事件编号 */}
                <div>
                  <div
                    style={{
                      fontFamily: T.mono,
                      fontSize: 11,
                      color: T.primary,
                      fontWeight: 700,
                    }}
                  >
                    {evt.id}
                  </div>
                  {evt.hasRecurrence && (
                    <span
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 3,
                        fontSize: 9,
                        padding: "1px 5px",
                        borderRadius: 8,
                        backgroundColor: "rgba(255,122,66,0.12)",
                        color: T.amber,
                        fontWeight: 700,
                        border: "1px solid rgba(255,122,66,0.2)",
                        marginTop: 2,
                      }}
                    >
                      <span
                        style={{
                          width: 4,
                          height: 4,
                          borderRadius: "50%",
                          backgroundColor: T.amber,
                        }}
                      />
                      复发
                    </span>
                  )}
                </div>
                {/* 问题类型 */}
                <span
                  style={{
                    fontSize: 12,
                    color: T.text,
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    whiteSpace: "nowrap",
                    paddingRight: 8,
                    paddingLeft: 20,
                    fontWeight: 600,
                  }}
                >
                  {evt.type}
                </span>
                {/* 事件位置 */}
                <span
                  style={{
                    fontSize: 11,
                    color: T.textSub,
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    whiteSpace: "nowrap",
                    paddingRight: 8,
                  }}
                >
                  {evt.location}
                </span>
                {/* 终态 */}
                <span
                  style={{
                    ...statusPill(evt.finalStatus),
                    justifySelf: "start",
                    marginLeft: -20,
                  }}
                >
                  <span
                    style={{
                      width: 5,
                      height: 5,
                      borderRadius: "50%",
                      backgroundColor: stColor[evt.finalStatus],
                    }}
                  />
                  {evt.finalStatus}
                </span>
                {/* 审核人 */}
                <span
                  style={{
                    fontSize: 11,
                    color: T.text,
                    fontWeight: 500,
                    justifySelf: "start",
                  }}
                >
                  {evt.inspector}
                </span>
                {/* 总时长 */}
                <span style={{ fontSize: 11, color: T.textMuted, fontFamily: T.mono }}>
                  {evt.duration}
                </span>
              </div>
            ))}
          </div>
        </Card>

        {/* 右侧详情 / AI查档 */}
        {showAIQuery ? (
          <Card
            style={{
              flex: 1,
              display: "flex",
              flexDirection: "column",
              overflow: "hidden",
              position: "relative",
            }}
          >
            <div
              style={{
                position: "absolute",
                top: 0,
                left: 14,
                right: 14,
                height: 2,
                borderRadius: "0 0 2px 2px",
                backgroundImage: `linear-gradient(90deg, ${T.accent} 0%, ${T.primary} 100%)`,
                opacity: 0.75,
              }}
            />
            <div
              style={{
                padding: "12px 16px",
                borderBottom: `1px solid ${T.border}`,
                display: "flex",
                alignItems: "center",
                gap: 8,
                flexShrink: 0,
              }}
            >
              <span
                style={{
                  width: 7,
                  height: 7,
                  borderRadius: "50%",
                  backgroundColor: T.accent,
                  boxShadow: `0 0 10px ${T.accent}`,
                }}
              />
              <span style={{ fontSize: 13, fontWeight: 800, color: T.text }}>
                AI查档
              </span>
              <span style={{ fontSize: 11, color: T.textMuted }}>
                自然语言查询历史事件
              </span>
              <button
                onClick={() => setShowAIQuery(false)}
                style={{
                  marginLeft: "auto",
                  width: 26,
                  height: 26,
                  borderRadius: "50%",
                  background: "var(--row-bg)",
                  border: `1px solid ${T.glassBorder}`,
                  cursor: "pointer",
                  color: T.textMuted,
                  fontSize: 16,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  transition: "all 0.2s ease",
                }}
                onMouseEnter={(e) => {
                  e.currentTarget.style.backgroundColor = "rgba(228,94,88,0.1)"
                  e.currentTarget.style.color = T.red
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.backgroundColor = "var(--row-bg)"
                  e.currentTarget.style.color = T.textMuted
                }}
              >
                ×
              </button>
            </div>
            <div style={{ flex: 1, overflow: "auto", padding: 14 }}>
              <div
                style={{
                  fontSize: 10,
                  color: T.textMuted,
                  fontWeight: 700,
                  marginBottom: 10,
                  letterSpacing: "0.06em",
                  textTransform: "uppercase",
                }}
              >
                常用查询
              </div>
              {[
                "查近30天北新桥街道、共享单车占道、核查退回过一次且处置时长超4小时的已结案事件",
                "对比朝阳门街道与东直门街道近两周同类事件的平均处置时长",
                "查所有结案后出现复发关联的事件，按时间排序",
              ].map((q) => (
                <button
                  key={q}
                  onClick={() => handleAiQuery(q)}
                  style={{
                    width: "100%",
                    textAlign: "left",
                    padding: "10px 12px",
                    marginBottom: 8,
                    border: `1px solid ${T.glassBorder}`,
                    borderRadius: 10,
                    backgroundColor: "var(--row-bg)",
                    fontSize: 12,
                    color: T.text,
                    cursor: "pointer",
                    lineHeight: 1.5,
                    boxShadow: "inset 0 1px 0 var(--glass-highlight), 0 2px 8px rgba(22,45,77,0.04)",
                    transition: "all 0.2s ease",
                  }}
                  onMouseEnter={(e) => {
                    e.currentTarget.style.backgroundColor = "var(--glass-bg-strong)"
                    e.currentTarget.style.borderColor = T.borderStrong
                    e.currentTarget.style.transform = "translateX(2px)"
                  }}
                  onMouseLeave={(e) => {
                    e.currentTarget.style.backgroundColor = "var(--row-bg)"
                    e.currentTarget.style.borderColor = T.glassBorder
                    e.currentTarget.style.transform = "translateX(0)"
                  }}
                >
                  <span style={{ color: T.accent, fontWeight: 700, marginRight: 6 }}>
                    ›
                  </span>
                  {q}
                </button>
              ))}
              {aiLoading && (
                <div
                  style={{
                    marginTop: 14,
                    padding: "12px 14px",
                    border: "1px solid rgba(36,214,210,0.25)",
                    borderRadius: 12,
                    backgroundColor: "rgba(36,214,210,0.06)",
                    display: "flex",
                    alignItems: "center",
                    gap: 10,
                  }}
                >
                  <span
                    style={{
                      width: 16,
                      height: 16,
                      border: `2px solid rgba(36,214,210,0.25)`,
                      borderTopColor: T.accent,
                      borderRadius: "50%",
                      animation: "deal-spin 0.8s linear infinite",
                      flexShrink: 0,
                    }}
                  />
                  <span style={{ fontSize: 12, color: T.textSub }}>
                    AI 正在检索历史档案，请稍候…
                  </span>
                </div>
              )}
              {!aiLoading && aiResult && (
                <div
                  style={{
                    marginTop: 14,
                    padding: "14px 16px",
                    border: "1px solid rgba(36,214,210,0.25)",
                    borderRadius: 12,
                    backgroundColor: "rgba(36,214,210,0.05)",
                    fontSize: 12,
                    color: T.text,
                    lineHeight: 1.75,
                    boxShadow: "inset 0 1px 0 rgba(255,255,255,0.5)",
                  }}
                >
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: 6,
                      marginBottom: 8,
                    }}
                  >
                    <span
                      style={{
                        width: 6,
                        height: 6,
                        borderRadius: "50%",
                        backgroundColor: T.accent,
                      }}
                    />
                    <span style={{ fontSize: 11, color: T.accent, fontWeight: 800 }}>
                      AI 查档结果
                    </span>
                  </div>
                  {aiResult}
                </div>
              )}
            </div>
            <div
              style={{
                padding: "12px 14px",
                borderTop: `1px solid ${T.border}`,
                display: "flex",
                gap: 8,
                flexShrink: 0,
                backgroundColor: "var(--row-bg)",
              }}
            >
              <input
                value={aiQuery}
                onChange={(e) => setAiQuery(e.target.value)}
                onKeyDown={(e) =>
                  e.key === "Enter" && aiQuery.trim() && handleAiQuery(aiQuery)
                }
                placeholder="输入查档条件，例如：近7天共享单车违规停放事件…"
                style={{
                  flex: 1,
                  padding: "8px 12px",
                  backgroundColor: "var(--chip-bg)",
                  border: `1px solid ${T.glassBorder}`,
                  borderRadius: 10,
                  color: T.text,
                  fontSize: 12,
                  outline: "none",
                  backdropFilter: "blur(6px)",
                  WebkitBackdropFilter: "blur(6px)",
                  boxShadow: "inset 0 1px 2px rgba(22,45,77,0.04)",
                }}
              />
              <button
                onClick={() => aiQuery.trim() && handleAiQuery(aiQuery)}
                style={{
                  padding: "8px 16px",
                  background: `linear-gradient(135deg, #326DFF 0%, #24D6D2 100%)`,
                  color: "#fff",
                  border: "none",
                  borderRadius: 10,
                  cursor: "pointer",
                  fontSize: 12,
                  fontWeight: 700,
                  display: "flex",
                  alignItems: "center",
                  gap: 5,
                  boxShadow: "inset 0 1px 0 rgba(255,255,255,0.35), 0 4px 14px rgba(50,109,255,0.28)",
                  transition: "all 0.2s ease",
                }}
                onMouseEnter={(e) => {
                  e.currentTarget.style.transform = "translateY(-1px)"
                  e.currentTarget.style.boxShadow = "inset 0 1px 0 rgba(255,255,255,0.4), 0 6px 18px rgba(50,109,255,0.38)"
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.transform = "translateY(0)"
                  e.currentTarget.style.boxShadow = "inset 0 1px 0 rgba(255,255,255,0.35), 0 4px 14px rgba(50,109,255,0.28)"
                }}
              >
                <svg
                  width="14"
                  height="14"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M22 2 11 13" />
                  <path d="M22 2 15 22 11 13 2 9 22 2Z" />
                </svg>
                发送
              </button>
            </div>
          </Card>
        ) : selected ? (
          <Card
            style={{
              flex: 1,
              overflow: "hidden",
              display: "flex",
              flexDirection: "column",
              position: "relative",
            }}
          >
            <div
              style={{
                position: "absolute",
                top: 0,
                left: 14,
                right: 14,
                height: 2,
                borderRadius: "0 0 2px 2px",
                backgroundImage: `linear-gradient(90deg, ${T.primary} 0%, ${T.accent} 100%)`,
                opacity: 0.75,
              }}
            />
            <div
              style={{
                padding: "12px 16px",
                borderBottom: `1px solid ${T.border}`,
                display: "flex",
                alignItems: "center",
                gap: 10,
                flexShrink: 0,
              }}
            >
              <span
                style={{
                  fontFamily: T.mono,
                  fontSize: 12,
                  color: T.primary,
                  fontWeight: 800,
                  padding: "3px 8px",
                  borderRadius: 6,
                  backgroundColor: "rgba(50,109,255,0.08)",
                  border: `1px solid rgba(50,109,255,0.15)`,
                }}
              >
                #{selected.id}
              </span>
              <span style={{ fontSize: 13, fontWeight: 700, color: T.text }}>
                {selected.type}
              </span>
              <span style={statusPill(selected.finalStatus)}>
                <span
                  style={{
                    width: 5,
                    height: 5,
                    borderRadius: "50%",
                    backgroundColor: stColor[selected.finalStatus],
                  }}
                />
                {selected.finalStatus}
              </span>
              <button
                onClick={() => setSelected(null)}
                style={{
                  marginLeft: "auto",
                  width: 26,
                  height: 26,
                  borderRadius: "50%",
                  background: "var(--row-bg)",
                  border: `1px solid ${T.glassBorder}`,
                  cursor: "pointer",
                  color: T.textMuted,
                  fontSize: 16,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  transition: "all 0.2s ease",
                }}
                onMouseEnter={(e) => {
                  e.currentTarget.style.backgroundColor = "rgba(228,94,88,0.1)"
                  e.currentTarget.style.color = T.red
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.backgroundColor = "var(--row-bg)"
                  e.currentTarget.style.color = T.textMuted
                }}
              >
                ×
              </button>
            </div>
            <div style={{ flex: 1, overflowY: "auto", padding: "14px 16px" }}>
              {/* 基本信息 */}
              <SectionLabel style={{ marginBottom: 10 }}>基础信息</SectionLabel>
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "1fr 1fr",
                  gap: 10,
                  marginBottom: 16,
                }}
              >
                {[
                  { label: "发生时间", value: selected.happenTime },
                  { label: "结束时间", value: selected.endTime },
                  { label: "总时长", value: selected.duration },
                  { label: "审核人", value: selected.inspector },
                  { label: "位置", value: selected.location },
                  {
                    label: "复发标记",
                    value: selected.hasRecurrence ? "是（3次同类）" : "否",
                  },
                ].map((f) => (
                  <div
                    key={f.label}
                    style={{
                      padding: "10px 12px",
                      backgroundColor: "var(--row-bg)",
                      borderRadius: 10,
                      border: `1px solid ${T.glassBorder}`,
                      boxShadow: "inset 0 1px 0 var(--glass-highlight), 0 2px 8px rgba(22,45,77,0.03)",
                    }}
                  >
                    <div
                      style={{
                        fontSize: 10,
                        color: T.textMuted,
                        marginBottom: 3,
                        fontWeight: 600,
                        letterSpacing: "0.03em",
                      }}
                    >
                      {f.label}
                    </div>
                    <div
                      style={{ fontSize: 12, color: T.text, fontWeight: 600, lineHeight: 1.4 }}
                    >
                      {f.value}
                    </div>
                  </div>
                ))}
              </div>

              {/* 证据对照 — 与待核查同一套壳（12号提示词 §2、§5）：左发生时刻，右处置后 / 核查，只读 */}
              <div style={{ marginBottom: 16 }}>
                <EvidenceCompare
                  occurringUrls={selected.imgUrls}
                  occurringBadge={`发生中 · ${selected.happenTime.slice(5, 16)}`}
                  gridUrls={
                    selected.finalStatus === "已结案"
                      ? selected.afterImgs ?? [
                          eventImage(selected.type, "after2"),
                          eventImage(selected.type, "after3"),
                          eventImage(selected.type, "after"),
                          eventImage(selected.type, "before"),
                        ].slice(
                          0,
                          (selected.gridSubmits ?? []).reduce((s, g) => s + g.imgs, 0) || 1,
                        )
                      : []
                  }
                  fieldUrls={selected.supImgs ?? []}
                  gridBadge={`网格员 · ${
                    shortStamp(
                      (selected.gridSubmits ?? [])[
                        Math.max(0, (selected.gridSubmits?.length ?? 0) - 1)
                      ]?.time,
                    ) || "已提交"
                  }`}
                  fieldBadge={`督察员 · ${
                    shortStamp(
                      (selected.fieldReturns ?? [])[
                        Math.max(0, (selected.fieldReturns?.length ?? 0) - 1)
                      ]?.time,
                    ) || "已回传"
                  }`}
                  tab={evTab}
                  onTab={setEvTab}
                  idx={evIdx}
                  onIdx={setEvIdx}
                />
              </div>

              {/* 人员提交 — 与待核查详情同一套卡结构（只读，不合成一条；12号提示词 §5） */}
              {selected.gridSubmits?.length ? (
                <>
                  <SectionLabel style={{ marginBottom: 10 }}>人员提交</SectionLabel>
                  <div style={{ marginBottom: 16 }}>
                    <SubmissionCards
                      gridSubmits={selected.gridSubmits}
                      fieldReturns={selected.fieldReturns}
                    />
                  </div>
                </>
              ) : null}

              {selected.hasRecurrence && (
                <div
                  style={{
                    marginBottom: 16,
                    padding: "10px 14px",
                    border: "1px solid rgba(255,122,66,0.22)",
                    borderRadius: 10,
                    backgroundColor: "rgba(255,122,66,0.05)",
                    fontSize: 12,
                    color: T.amber,
                    display: "flex",
                    alignItems: "center",
                    gap: 8,
                    boxShadow: "inset 0 1px 0 rgba(255,255,255,0.5)",
                  }}
                >
                  <span
                    style={{
                      width: 16,
                      height: 16,
                      borderRadius: "50%",
                      backgroundColor: "rgba(255,122,66,0.15)",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      fontSize: 10,
                      fontWeight: 800,
                    }}
                  >
                    !
                  </span>
                  该位置已出现 3 次同类事件，达到复发识别阈值候选条件。
                </div>
              )}

              {/* 处理轨迹 — 只读、不换图；按事件实际走过的节点写，无效 / 已作废 / 无需立案同样展示（每段写环节 / 时间 / 角色 / 图张数） */}
              {(selected.timeline?.length ?? 0) > 0 && (
                <>
                  <SectionLabel style={{ marginBottom: 10 }}>处理轨迹</SectionLabel>
                  <div style={{ position: "relative", paddingLeft: 22 }}>
                    <div
                      style={{
                        position: "absolute",
                        left: 8,
                        top: 8,
                        bottom: 8,
                        width: 2,
                        borderRadius: 1,
                        backgroundColor: T.border,
                      }}
                    />
                    {(selected.timeline ?? []).map((step, i) => (
                      <div
                        key={i}
                        style={{ position: "relative", marginBottom: 14 }}
                      >
                        <div
                          style={{
                            position: "absolute",
                            left: -22,
                            top: 4,
                            width: 12,
                            height: 12,
                            borderRadius: "50%",
                            backgroundColor: step.color,
                            border: `2px solid ${T.cardSolid}`,
                            boxShadow: `0 0 0 1px ${withAlpha(step.color, 0.5)}, 0 0 10px ${withAlpha(step.color, 0.32)}`,
                          }}
                        />
                        <div
                          style={{
                            padding: "10px 12px",
                            backgroundColor: "var(--control-bg)",
                            borderRadius: 10,
                            border: `1px solid ${T.glassBorder}`,
                            boxShadow: "inset 0 1px 0 var(--glass-highlight), 0 2px 8px rgba(22,45,77,0.03)",
                            backdropFilter: "blur(6px)",
                            WebkitBackdropFilter: "blur(6px)",
                          }}
                        >
                          <div
                            style={{
                              display: "flex",
                              alignItems: "center",
                              gap: 8,
                              marginBottom: 5,
                            }}
                          >
                            <span
                              style={{
                                fontSize: 12,
                                fontWeight: 700,
                                color: T.text,
                              }}
                            >
                              {step.title}
                            </span>
                            <span
                              style={{
                                fontSize: 10,
                                padding: "2px 7px",
                                borderRadius: 8,
                                backgroundColor: withAlpha(step.color, 0.08),
                                color: step.color,
                                fontWeight: 700,
                                border: `1px solid ${withAlpha(step.color, 0.15)}`,
                              }}
                            >
                              {step.actor}
                            </span>
                            <span
                              style={{
                                fontSize: 10,
                                color: (step.imgs ?? 0) > 0 ? T.text : T.textMuted,
                                fontWeight: (step.imgs ?? 0) > 0 ? 700 : 400,
                                fontFamily: T.mono,
                              }}
                            >
                              图 {step.imgs ?? 0} 张
                            </span>
                            <span
                              style={{
                                marginLeft: "auto",
                                fontSize: 11,
                                color: T.textMuted,
                                fontFamily: T.mono,
                                fontWeight: 600,
                              }}
                            >
                              {step.time}
                            </span>
                          </div>
                          <div
                            style={{
                              fontSize: 12,
                              color: T.textSub,
                              lineHeight: 1.6,
                            }}
                          >
                            {step.desc}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </>
              )}

              {/* 非结案：简单说明 */}
              {selected.finalStatus !== "已结案" && (
                <div
                  style={{
                    padding: "12px 14px",
                    border: `1px solid ${stColor[selected.finalStatus]}30`,
                    borderRadius: 10,
                    backgroundColor: stBg[selected.finalStatus],
                    fontSize: 12,
                    color: stColor[selected.finalStatus],
                    display: "flex",
                    alignItems: "center",
                    gap: 8,
                    boxShadow: "inset 0 1px 0 rgba(255,255,255,0.45)",
                  }}
                >
                  <span
                    style={{
                      width: 6,
                      height: 6,
                      borderRadius: "50%",
                      backgroundColor: stColor[selected.finalStatus],
                    }}
                  />
                  {selected.finalStatus === "已作废"
                    ? "该事件已作废（终态），已归档至事件档案。"
                    : selected.finalStatus === "无需立案"
                      ? "该事件经立案人确认无需立案，未派发、不计处置时限，已归档至事件档案。"
                      : "该事件经审核判定不属于治理事件范围，已标记为无效归档。"}
                </div>
              )}
            </div>
          </Card>
        ) : null}
      </div>
    </div>
  )
}

// ─── AIStatistics ─────────────────────────────────────────────────────────────

type StatCat = "overview" | "events" | "process" | "efficiency" | "quality" | "ai" | "topics"
const statCategories: { id: StatCat label: string }[] = [
  { id: "overview", label: "综合态势" },
  { id: "events", label: "事件发生" },
  { id: "process", label: "流程运行" },
  { id: "efficiency", label: "作业效能" },
  { id: "quality", label: "治理质量" },
  { id: "ai", label: "AI作用成效" },
  { id: "topics", label: "专题统计" },
]

function BarChart({
  data,
  color = T.primary,
  height = 80,
}: {
  data: { label: string value: number }[]
  color?: string
  height?: number
}) {
  const maxVal = Math.max(...data.map((d) => d.value))
  return (
    <div style={{ display: "flex", alignItems: "flex-end", gap: 6, height }}>
      {data.map((d) => (
        <div
          key={d.label}
          style={{
            flex: 1,
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            gap: 3,
            height: "100%",
            justifyContent: "flex-end",
          }}
        >
          <div style={{ fontSize: 10, color: T.textMuted, fontFamily: T.mono }}>
            {d.value}
          </div>
          <div
            style={{
              width: "100%",
              backgroundColor: color,
              borderRadius: "3px 3px 0 0",
              opacity: 0.8,
              height: Math.max(
                4,
                Math.round((d.value / maxVal) * (height - 28)),
              ),
            }}
          />
          <div
            style={{
              fontSize: 9,
              color: T.textMuted,
              textAlign: "center",
              lineHeight: 1.2,
              whiteSpace: "nowrap",
            }}
          >
            {d.label}
          </div>
        </div>
      ))}
    </div>
  )
}

function HBarChart({
  data,
  labelWidth = 100,
}: {
  data: { label: string value: number color?: string }[]
  labelWidth?: number
}) {
  const maxVal = Math.max(...data.map((d) => d.value), 1)
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      {data.map((d) => {
        const color = d.color || T.primary
        return (
          <div
            key={d.label}
            style={{ display: "flex", alignItems: "center", gap: 10 }}
          >
            <div
              style={{
                width: labelWidth,
                fontSize: 11,
                color: T.textSub,
                textAlign: "right",
                flexShrink: 0,
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap",
              }}
            >
              {d.label}
            </div>
            <div
              style={{
                flex: 1,
                height: 18,
                backgroundColor: "#F0F2F5",
                borderRadius: 9,
                overflow: "hidden",
              }}
            >
              <div
                style={{
                  width: `${Math.round((d.value / maxVal) * 100)}%`,
                  height: "100%",
                  backgroundImage: `linear-gradient(90deg, ${color} 0%, ${T.cyan} 100%)`,
                  borderRadius: 9,
                  boxShadow: `0 2px 8px ${withAlpha(color, 0.25)}`,
                }}
              />
            </div>
            <div
              style={{
                width: 28,
                fontSize: 12,
                fontWeight: 600,
                color: T.text,
                fontFamily: T.mono,
                textAlign: "right",
                flexShrink: 0,
              }}
            >
              {d.value}
            </div>
          </div>
        )
      })}
    </div>
  )
}

function DonutChart({
  segments,
  size = 100,
}: {
  segments: { label: string value: number color: string }[]
  size?: number
}) {
  const total = segments.reduce((s, d) => s + d.value, 0)
  let cumAngle = -90
  const r = 36
  const cx = size / 2
  const cy = size / 2
  const arcs = segments.map((seg) => {
    const angle = (seg.value / total) * 360
    const start = cumAngle
    cumAngle += angle
    const largeArc = angle > 180 ? 1 : 0
    const toRad = (a: number) => (a * Math.PI) / 180
    const x1 = cx + r * Math.cos(toRad(start))
    const y1 = cy + r * Math.sin(toRad(start))
    const x2 = cx + r * Math.cos(toRad(start + angle - 0.5))
    const y2 = cy + r * Math.sin(toRad(start + angle - 0.5))
    return {
      ...seg,
      d: `M ${cx} ${cy} L ${x1} ${y1} A ${r} ${r} 0 ${largeArc} 1 ${x2} ${y2} Z`,
      pct: Math.round((seg.value / total) * 100),
    }
  })
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
      <svg width={size} height={size} style={{ flexShrink: 0 }}>
        {arcs.map((a, i) => (
          <path key={i} d={a.d} fill={a.color} opacity={0.85} />
        ))}
        <circle cx={cx} cy={cy} r={22} fill={T.panelSolid} />
        <text
          x={cx}
          y={cy + 4}
          textAnchor="middle"
          fontSize={12}
          fontWeight={700}
          fill={T.text}
        >
          {total}
        </text>
      </svg>
      <div style={{ display: "flex", flexDirection: "column", gap: 5 }}>
        {arcs.map((a) => (
          <div
            key={a.label}
            style={{ display: "flex", alignItems: "center", gap: 6 }}
          >
            <div
              style={{
                width: 8,
                height: 8,
                borderRadius: 2,
                backgroundColor: a.color,
                flexShrink: 0,
              }}
            />
            <span style={{ fontSize: 11, color: T.textSub }}>{a.label}</span>
            <span
              style={{
                fontSize: 11,
                fontWeight: 600,
                color: T.text,
                marginLeft: "auto",
                paddingLeft: 8,
              }}
            >
              {a.pct}%
            </span>
          </div>
        ))}
      </div>
    </div>
  )
}

// ─── 统计数据 ─────────────────────────────────────────────────────────────────
const statData = {
  weeklyTrend: [
    { label: "08-14", discover: 3, close: 1 },
    { label: "08-15", discover: 2, close: 1 },
    { label: "08-16", discover: 3, close: 2 },
    { label: "08-17", discover: 3, close: 2 },
    { label: "08-18", discover: 5, close: 0 },
  ],
  stagesPending: [
    { label: "发现", value: 7 },
    { label: "立案", value: 1 },
    { label: "处置", value: 1 },
    { label: "核查", value: 5 },
    { label: "结案", value: 4 },
  ],
  severeByStreet: [
    { label: "朝阳门街道", value: 2 },
    { label: "安定门街道", value: 1 },
    { label: "北新桥街道", value: 1 },
    { label: "东四街道", value: 1 },
    { label: "和平里街道", value: 1 },
    { label: "建国门街道", value: 1 },
  ],
  sustainedTypes: [
    { label: "共享单车占道", value: 4, color: T.primary },
    { label: "施工占道", value: 4, color: T.accent },
    { label: "占道经营", value: 4, color: T.amber },
    { label: "暴露垃圾", value: 2, color: T.green },
    { label: "疑似堆物", value: 1, color: T.red },
  ],
  eventTypes: [
    { label: "共享单车占道", value: 5, color: T.primary },
    { label: "施工占道", value: 5, color: T.accent },
    { label: "占道经营", value: 4, color: T.amber },
    { label: "暴露垃圾", value: 2, color: T.green },
    { label: "疑似堆物", value: 2, color: T.red },
  ],
  eventByStreet: [
    { label: "北新桥街道", value: 4 },
    { label: "朝阳门街道", value: 4 },
    { label: "东华门街道", value: 4 },
    { label: "东四街道", value: 2 },
    { label: "安定门街道", value: 1 },
    { label: "东直门街道", value: 1 },
    { label: "和平里街道", value: 1 },
    { label: "建国门街道", value: 1 },
  ],
  hourly: [
    0, 0, 0, 0, 0, 0, 0, 0, 4, 3, 1, 1, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0,
  ],
  eventSources: [
    { label: "AI视频识别", value: 16, color: T.primary },
    { label: "人工上报", value: 1, color: T.green },
    { label: "重复识别", value: 1, color: T.amber },
  ],
  topCameras: [
    { rank: 1, name: "C-A11-03", value: 3 },
    { rank: 2, name: "C-C07-11", value: 3 },
    { rank: 3, name: "C-B03-02", value: 2 },
    { rank: 4, name: "C-E01-02", value: 2 },
    { rank: 5, name: "C-A02-08", value: 1 },
    { rank: 6, name: "C-A07-04", value: 1 },
  ],
  stagePending: [
    { label: "待立案", value: 7, color: T.primary },
    { label: "待处置/待反馈", value: 1, color: T.amber },
    { label: "待核查/外场", value: 3, color: T.purple },
    { label: "待作废审核", value: 2, color: T.orange },
  ],
  processPool: [
    { label: "等待立案", value: 1 },
    { label: "等待处置反馈", value: 1 },
    { label: "等待核查", value: 1 },
    { label: "等待外场核查", value: 1 },
    { label: "持续监控", value: 1 },
  ],
  timeoutDist: [
    { label: "未超时（示意）", value: 13, color: T.green },
    { label: "临近超时（示意）", value: 2, color: T.amber },
  ],
  returnAbort: [
    { label: "退回处置（待处置）", value: 1 },
    { label: "待作废审核", value: 2 },
    { label: "已作废", value: 1 },
    { label: "转责任纠正", value: 0 },
  ],
  gridPending: [
    { label: "A11 责任人", value: 3 },
    { label: "C07 责任人", value: 2 },
    { label: "E01 责任人", value: 2 },
    { label: "A07 责任人", value: 1 },
    { label: "B03 责任人", value: 1 },
    { label: "B05 责任人", value: 1 },
    { label: "B08 责任人", value: 1 },
    { label: "C02 责任人", value: 1 },
    { label: "D04 责任人", value: 1 },
    { label: "F02 责任人", value: 1 },
  ],
  durationBuckets: [
    { label: "<30m", value: 2 },
    { label: "30m~2h", value: 5 },
    { label: "2h~8h", value: 3 },
    { label: ">8h", value: 1 },
  ],
  passVsReturn: [
    { label: "一次核查通过", value: 5, color: T.primary },
    { label: "退回后再结", value: 2, color: T.amber },
    { label: "外场补证", value: 2, color: T.purple },
  ],
  gridSpeed: [
    { label: "A11 占道经营", value: 3 },
    { label: "B03 共享单车", value: 2 },
    { label: "C07 施工占道", value: 2 },
  ],
  aiByStage: [
    { label: "事件发现", value: 94, color: T.accent },
    { label: "信息补全", value: 91, color: T.primary },
    { label: "核查辅助", value: 88, color: T.purple },
    { label: "结案建议", value: 82, color: T.green },
  ],
  aiAccuracy: [
    { label: "乱堆垃圾", value: 93 },
    { label: "违规施工", value: 91 },
    { label: "无证广告", value: 89 },
    { label: "店外经营", value: 87 },
    { label: "违规停放", value: 78 },
    { label: "共享单车", value: 84 },
  ],
  aiWeekly: [
    { label: "8/14", value: 83 },
    { label: "8/15", value: 85 },
    { label: "8/16", value: 84 },
    { label: "8/17", value: 87 },
    { label: "8/18", value: 86 },
  ],
}

const agentBanners: Record<StatCat, string> = {
  overview:
    "存续 15 件、今日闭环 0 件、严重 7 件。发现多、闭环未跟上，先看严重件落在哪个街道。",
  events:
    "类型用构成看结构，空间用排序看热点，时段用柱状看峰谷，来源用构成看来路，用来改巡检、不办理单件。",
  process:
    "待立案和待核查是人工瓶颈。超时率为配置口径示意，退回/作废用当前状态计数，用来改规则而不是订盘。",
  efficiency:
    '效能必须在同类问题下比网格。当前样本少，时长和一次通过用示意比率占位，避免把"谁件多"当成"谁干得好"。',
  quality:
    "治理质量指标含复发率、反弹周期、群众投诉量，当前周期数据采集中，预计近30日后可用。",
  ai: 'AI本周在发现、补全、核查三环节均有实质参与，整体覆盖率 94%。"违规停放"分类准确率偏低（78%），建议核查规则版本与相机角度。',
  topics:
    "当前有 3 个活跃复发治理专题，其中朝阳门南小街共享单车已进入第 2 个观察期。",
}

function LineChart({
  data,
  height = 110,
}: {
  data: { label: string discover: number close: number }[]
  height?: number
}) {
  if (data.length < 2) return null
  const maxV = Math.max(...data.flatMap((d) => [d.discover, d.close]), 1)
  const VW = 500
  const padT = 12
  const padB = 24
  const padH = 10
  const px = (i: number) => padH + (i / (data.length - 1)) * (VW - padH * 2)
  const py = (v: number) => padT + (1 - v / maxV) * (height - padT - padB)

  const smoothPath = (vals: number[]) => {
    const pts = vals.map((v, i) => ({ x: px(i), y: py(v) }))
    if (pts.length < 2) return ""
    if (pts.length === 2)
      return `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)} L ${pts[1].x.toFixed(1)} ${pts[1].y.toFixed(1)}`
    let d = `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`
    for (let i = 0; i < pts.length - 1; i++) {
      const p0 = pts[i === 0 ? 0 : i - 1]
      const p1 = pts[i]
      const p2 = pts[i + 1]
      const p3 = pts[i + 2] || p2
      const cp1x = p1.x + (p2.x - p0.x) / 6
      const cp1y = p1.y + (p2.y - p0.y) / 6
      const cp2x = p2.x - (p3.x - p1.x) / 6
      const cp2y = p2.y - (p3.y - p1.y) / 6
      d += ` C ${cp1x.toFixed(1)} ${cp1y.toFixed(1)}, ${cp2x.toFixed(1)} ${cp2y.toFixed(1)}, ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`
    }
    return d
  }

  const dp = smoothPath(data.map((d) => d.discover))
  const cp = smoothPath(data.map((d) => d.close))

  return (
    <div>
      <div style={{ height, position: "relative" }}>
        <svg
          width="100%"
          height="100%"
          viewBox={`0 0 ${VW} ${height}`}
          preserveAspectRatio="none"
          style={{ display: "block", overflow: "visible" }}
        >
          {/* horizontal guide lines */}
          {[0.25, 0.5, 0.75, 1].map((f) => (
            <line
              key={f}
              x1={padH}
              y1={py(maxV * f)}
              x2={VW - padH}
              y2={py(maxV * f)}
              stroke={T.border}
              strokeWidth="1"
            />
          ))}
          <path
            d={dp}
            fill="none"
            stroke={T.primary}
            strokeWidth="3"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d={cp}
            fill="none"
            stroke={T.green}
            strokeWidth="3"
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeDasharray="10,8"
          />
          {data.map((d, i) => (
            <g key={i}>
              <circle
                cx={px(i).toFixed(1)}
                cy={py(d.discover).toFixed(1)}
                r="5"
                fill={T.card}
                stroke={T.primary}
                strokeWidth="2.5"
              />
              <circle
                cx={px(i).toFixed(1)}
                cy={py(d.close).toFixed(1)}
                r="5"
                fill={T.card}
                stroke={T.green}
                strokeWidth="2.5"
              />
              <text
                x={px(i).toFixed(1)}
                y={height - 6}
                textAnchor="middle"
                fontSize="11"
                fontWeight={500}
                fill={T.textMuted}
              >
                {d.label}
              </text>
            </g>
          ))}
        </svg>
      </div>
      <div
        style={{ display: "flex", gap: 16, marginTop: 8, alignItems: "center" }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 5 }}>
          <div
            style={{
              width: 16,
              height: 2,
              backgroundColor: T.primary,
              borderRadius: 1,
            }}
          />
          <span style={{ fontSize: 10, color: T.textMuted }}>发现</span>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 5 }}>
          <div
            style={{
              width: 16,
              height: 2,
              background: `repeating-linear-gradient(to right,${T.green} 0,${T.green} 4px,transparent 4px,transparent 7px)`,
            }}
          />
          <span style={{ fontSize: 10, color: T.textMuted }}>闭环</span>
        </div>
        <span style={{ fontSize: 10, color: T.textMuted, marginLeft: "auto" }}>
          核验 08-18 实算件
        </span>
      </div>
    </div>
  )
}

function ChartCard({
  title,
  hint,
  children,
  extra,
}: {
  title: string
  hint?: string
  children: React.ReactNode
  extra?: React.ReactNode
}) {
  const { queryingChart, onQuery } = useContext(ChartQueryCtx)
  const isQuerying = queryingChart === title
  return (
    <Card
      style={{
        padding: "14px 16px",
        outline: isQuerying ? `2px solid ${T.primary}` : "none",
        outlineOffset: -2,
      }}
    >
      <div
        style={{
          display: "flex",
          alignItems: "flex-start",
          justifyContent: "space-between",
          marginBottom: hint ? 2 : 12,
        }}
      >
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 12, fontWeight: 600, color: T.text }}>
            {title}
          </div>
          {hint && (
            <div
              style={{
                fontSize: 10,
                color: T.textMuted,
                marginTop: 2,
                marginBottom: 10,
              }}
            >
              {hint}
            </div>
          )}
        </div>
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 8,
            marginLeft: 12,
            flexShrink: 0,
          }}
        >
          {extra}
          {isQuerying ? (
            <span
              style={{
                fontSize: 10,
                color: T.primary,
                fontWeight: 600,
                display: "flex",
                alignItems: "center",
                gap: 4,
              }}
            >
              <span
                className="pulse-dot"
                style={{
                  width: 5,
                  height: 5,
                  borderRadius: "50%",
                  backgroundColor: T.primary,
                  display: "inline-block",
                }}
              />
              正在解读
            </span>
          ) : (
            <button
              onClick={() => onQuery(title)}
              style={{
                fontSize: 10,
                color: T.primary,
                border: "none",
                background: "none",
                cursor: "pointer",
                padding: 0,
                whiteSpace: "nowrap",
              }}
            >
              问这张图
            </button>
          )}
        </div>
      </div>
      {children}
    </Card>
  )
}

const StatDemoTag = () => (
  <span
    style={{
      fontSize: 10,
      color: T.primary,
      border: `1px solid rgba(22,119,255,0.2)`,
      borderRadius: 3,
      padding: "1px 6px",
      backgroundColor: "rgba(22,119,255,0.04)",
    }}
  >
    示意
  </span>
)

type GroupByLevel = "街道" | "网格" | "街巷"

// Data keyed by groupBy level — street-level uses named streets; grid/lane use synthetic labels
const groupByData: Record<GroupByLevel, {
  severeByStreet: { label: string value: number }[]
  eventByStreet: { label: string value: number }[]
}> = {
  街道: {
    severeByStreet: [
      { label: "朝阳门街道", value: 2 },
      { label: "安定门街道", value: 1 },
      { label: "北新桥街道", value: 1 },
      { label: "东四街道", value: 1 },
      { label: "和平里街道", value: 1 },
      { label: "建国门街道", value: 1 },
    ],
    eventByStreet: [
      { label: "北新桥街道", value: 4 },
      { label: "朝阳门街道", value: 4 },
      { label: "东华门街道", value: 4 },
      { label: "东四街道", value: 2 },
      { label: "安定门街道", value: 1 },
      { label: "东直门街道", value: 1 },
      { label: "和平里街道", value: 1 },
      { label: "建国门街道", value: 1 },
    ],
  },
  网格: {
    severeByStreet: [
      { label: "朝阳门-01网格", value: 2 },
      { label: "朝阳门-03网格", value: 1 },
      { label: "安定门-02网格", value: 1 },
      { label: "北新桥-04网格", value: 1 },
      { label: "东四-01网格", value: 1 },
      { label: "建国门-02网格", value: 1 },
    ],
    eventByStreet: [
      { label: "北新桥-04网格", value: 3 },
      { label: "朝阳门-01网格", value: 3 },
      { label: "东华门-02网格", value: 2 },
      { label: "朝阳门-03网格", value: 2 },
      { label: "东华门-01网格", value: 2 },
      { label: "东四-01网格", value: 2 },
      { label: "安定门-02网格", value: 1 },
      { label: "东直门-01网格", value: 1 },
    ],
  },
  街巷: {
    severeByStreet: [
      { label: "朝内大街", value: 2 },
      { label: "北新桥三条", value: 1 },
      { label: "东四北大街", value: 1 },
      { label: "安定门西大街", value: 1 },
      { label: "建国门内大街", value: 1 },
      { label: "东直门内大街", value: 1 },
    ],
    eventByStreet: [
      { label: "朝内大街", value: 4 },
      { label: "北新桥三条", value: 3 },
      { label: "王府井大街", value: 3 },
      { label: "东四北大街", value: 2 },
      { label: "安定门西大街", value: 2 },
      { label: "交道口南大街", value: 1 },
      { label: "东直门内大街", value: 1 },
      { label: "建国门内大街", value: 1 },
    ],
  },
}

// Available groupBy levels depend on the spatial filter selected
function getAvailableLevels(statSpace: string): GroupByLevel[] {
  if (statSpace === "东城全区") return ["街道", "网格", "街巷"]
  // A specific street is selected — can only drill down to grid or lane
  return ["网格", "街巷"]
}

function StatGroupSelect({
  value,
  onChange,
  available,
}: {
  value: GroupByLevel
  onChange: (v: GroupByLevel) => void
  available: GroupByLevel[]
}) {
  const labels: Record<GroupByLevel, string> = {
    街道: "按街道分组",
    网格: "按网格分组",
    街巷: "按街巷分组",
  }
  return (
    <select
      value={value}
      onChange={(e) => onChange(e.target.value as GroupByLevel)}
      style={{
        padding: "2px 8px",
        border: `1.5px solid ${T.primary}`,
        borderRadius: 4,
        fontSize: 10,
        color: T.primary,
        backgroundColor: "#EEF4FF",
        outline: "none",
        cursor: "pointer",
        fontWeight: 500,
      }}
    >
      {available.map((level) => (
        <option key={level} value={level}>
          {labels[level]}
        </option>
      ))}
    </select>
  )
}

// Chart query context — shared across all ChartCard instances without prop drilling
type ChartQueryCtxType = {
  queryingChart: string | null
  onQuery: (title: string) => void
}
const ChartQueryCtx = createContext<ChartQueryCtxType>({
  queryingChart: null,
  onQuery: () => {},
})

// Per-chart AI responses
const chartAnswers: Record<string, {
  conclusion: string
  evidence: string
  correlation: string
  followups: string[]
}> = {
  "发现 vs 闭环走势": {
    conclusion:
      "发现量持续上升但闭环未跟上，08-18 发现 5 件、闭环 0 件，当日积压明显。",
    evidence: "近5日发现量：3→2→3→3→5；闭环量：1→1→2→2→0。两条线差距在扩大。",
    correlation:
      "以上是趋势描述，不代表闭环能力下降，可能与当日事件复杂度相关。",
    followups: ["08-18 为什么闭环是 0？", "同期严重件有没有增加？"],
  },
  各阶段存量: {
    conclusion:
      "「发现」阶段积压最多（7件），「核查」阶段次之（5件），是当前主要瓶颈。",
    evidence: "发现 7，立案 1，处置 1，核查 5，结案 4。发现→立案转化堵塞明显。",
    correlation:
      "结案 4 件说明流程仍在流动，发现积压多可能是 AI 批量发现但人工复核未跟上。",
    followups: ["发现阶段的 7 件是什么类型？", "核查的 5 件超时了吗？"],
  },
  严重问题空间: {
    conclusion: "严重问题最集中的是朝阳门街道（2件），其余各街道均为 1 件。",
    evidence:
      "严重问题空间：朝阳门街道 2，安定门街道 1，北新桥街道 1，东四街道 1，和平里街道 1，建国门街道 1。",
    correlation: "以上是当前范围里的结构描述，不是因果结论。",
    followups: [
      "换成网格或街巷后高发点还在不在？",
      "朝阳门的 2 件是同类型吗？",
    ],
  },
  当前存续类型: {
    conclusion:
      "共享单车占道、施工占道、占道经营三类平均，各 4 件，是当前存续主力类型。",
    evidence:
      "共享单车占道 4，施工占道 4，占道经营 4，暴露垃圾 2，疑似堆物 1。",
    correlation: "三类平均不代表难度相同，占道经营处置时长通常更长。",
    followups: ["哪类处置时长最长？", "这些件分布在哪些街道？"],
  },
  类型结构: {
    conclusion:
      "共享单车占道与施工占道并列最多（各 5 件），两者合计占事件总量 55%。",
    evidence:
      "共享单车占道 5，施工占道 5，占道经营 4，暴露垃圾 2，疑似堆物 2。",
    correlation: "类型结构反映发现能力，不一定反映实际发生频率。",
    followups: ["这两类高发在哪个时段？", "来源主要是 AI 还是人工上报？"],
  },
  空间分布: {
    conclusion:
      "北新桥、朝阳门、东华门三个街道并列最高（各 4 件），东城北部是主要高发区。",
    evidence:
      "北新桥 4，朝阳门 4，东华门 4，东四 2，安定门 1，东直门 1，和平里 1，建国门 1。",
    correlation: "三街道高发可能与摄像头覆盖密度有关，建议对照相机分布图验证。",
    followups: [
      "切到网格维度高发点有没有更集中？",
      "三个街道事件类型是否相同？",
    ],
  },
  发生时段: {
    conclusion:
      "事件主要集中在 08 时（4件）和 09 时（3件），早高峰是明显高发窗口。",
    evidence: "08时 4件，09时 3件，10-11时各 1件，14时 1件，其余时段为 0。",
    correlation:
      "早高峰高发符合共享单车和占道经营的行为规律，建议加强该时段巡查。",
    followups: ["08时的 4 件是哪个街道？", "下午 14 时的 1 件是什么类型？"],
  },
}
const defaultChartAnswer = {
  conclusion: "当前图表数据在所选时间和空间范围内呈现正常分布。",
  evidence: "数据基于近7日、东城全区、全部类型的筛选条件汇总。",
  correlation:
    "以上为结构性描述，不代表趋势判断。如需趋势对比，可切换至近30日。",
  followups: ["切换到近30日看是否有变化？", "按街道/网格下钻看分布？"],
}

type StatTime = "today" | "7d" | "30d"

function AIStatistics({ skin }: { skin: "light" | "tech" }) {
  return <AIStatisticsModule skin={skin} />
}

type WbTab = "dialogs" | "files" | "tasks"
type WbDialogType = "qa" | "report"

interface WbDialog {
  id: string
  title: string
  time: string
  type: WbDialogType
  fileId?: string
}

interface WbFile {
  id: string
  name: string
  type: string
  version: string
  size: string
  created: string
  dialogId?: string
  scope?: string
}

interface WbSuggestion {
  kind: "writeIn" | "goQA" | "newReport"
  text: string
}

interface WbMsg {
  role: "user" | "ai" | "status"
  content: string
  suggestions?: WbSuggestion[]
  fileCard?: { fileId: string }
  /** 回复流程：思考 → 执行步骤 → 输出正文（参考 Trae 回复流程） */
  steps?: WbStep[]
  /** 静态演示块：列表 / 表格 / 详情卡 / 趋势 / 指标 / 确认卡等（渲染在正文之后，白卡内左对齐） */
  blocks?: WbBlock[]
}

interface WbStep {
  kind: "think" | "act"
  label: string
  done: boolean
  /** 思考完成后的摘要（点击条目可展开/收起） */
  detail?: string
  open?: boolean
}

// ─── 静态演示消息块（2026-10-15）：列表 / 表格 / 详情卡 / 趋势 / 指标 / 确认卡等 ───
// 2026-10-15 二轮：业务问答预制答案新增 缩略图列表 / 多图详情 / 饼图 / 曲线 / 排行条 / 示意地图 / 条件条
type WbBlock =
  | { kind: "tags"; items: string[] }
  | { kind: "list"; title: string; rows: { no: string; type: string; status: string; time: string }[]; more?: string }
  | { kind: "detail"; summary: string; fields: { k: string; v: string }[]; image: "photo" | "none" | "error"; caption?: string }
  | { kind: "table"; head: string[]; rows: string[][] }
  | { kind: "trend"; points: { d: string; n: number }[] }
  | { kind: "metrics"; items: { name: string; value: string; rule: string }[] }
  | { kind: "confirm"; fields: { k: string; v: string }[]; missing?: string }
  | { kind: "gensteps"; steps: string[] }
  | { kind: "note"; text: string; tone?: "plain" | "box" }
  | { kind: "files"; ids: string[] }
  | { kind: "actions"; items: string[] }
  | { kind: "condbar"; text: string }
  | {
      kind: "thumbList"
      title: string
      rows: { no: string; type: string; status: string; street: string; grid: string; time: string; thumbLabel: string }[]
      more?: string
    }
  | {
      kind: "detailMulti"
      no: string
      type: string
      status: string
      place: string
      fields: { k: string; v: string }[]
      images: { label: string; tone: number }[]
      process: string[]
    }
  | { kind: "pie"; items: { name: string; pct: number; n: number }[] }
  | { kind: "line"; points: { d: string; n: number }[] }
  | { kind: "bars"; items: { name: string; n: number }[] }
  | { kind: "mapStub"; text: string }

const WB_TYPE_META: Record<
  WbDialogType,
  { label: string; color: string; bg: string }
> = {
  qa: { label: "业务问答", color: "#326DFF", bg: "rgba(50,109,255,0.10)" },
  report: { label: "分析成稿", color: "#0D9488", bg: "rgba(36,214,210,0.14)" },
}

const initialWbDialogs: WbDialog[] = [
  { id: "d5", title: "东华门待核查有哪些", time: "09-02 10:12", type: "qa" },
  { id: "d6", title: "这件暂时没有图", time: "09-02 10:20", type: "qa" },
  { id: "d7", title: "东华门施工占道有多少", time: "09-02 10:26", type: "qa" },
  { id: "d8", title: "当前条件没有结果", time: "09-02 10:31", type: "qa" },
  { id: "d9", title: "近7日每天新发现怎么变", time: "09-02 10:36", type: "qa" },
  { id: "d10", title: "对比期是 0", time: "09-02 10:40", type: "qa" },
  { id: "d11", title: "施工占道集中在哪些街道", time: "09-02 10:45", type: "qa" },
  { id: "d12", title: "生成本月施工占道报告", time: "09-02 10:52", type: "report" },
  { id: "d13", title: "周报生成中（演示）", time: "09-02 11:00", type: "report" },
  { id: "d1", title: "第33周治理周报", time: "08-18 14:32", type: "report", fileId: "f1" },
  { id: "d2", title: "高发街道分布咨询", time: "08-18 11:05", type: "qa" },
  { id: "d3", title: "AI识别准确率分析", time: "08-17 16:48", type: "report", fileId: "f2" },
  { id: "d4", title: "超时事件催办咨询", time: "08-17 09:20", type: "qa" },
]

const initialWbFiles: WbFile[] = [
  { id: "f5", name: "2026年8月施工占道报告.docx", type: "DOCX", version: "v1", size: "0.6MB", created: "09-02", dialogId: "d12", scope: "08-01 ~ 08-31 · 全区" },
  { id: "f6", name: "2026年8月施工占道报告.pdf", type: "PDF", version: "v1", size: "1.1MB", created: "09-02", dialogId: "d12", scope: "08-01 ~ 08-31 · 全区" },
  { id: "f4", name: "2026年第33周治理周报.docx", type: "DOCX", version: "v1", size: "0.6MB", created: "08-18", dialogId: "d1", scope: "08-11 ~ 08-17 · 全区" },
  { id: "f1", name: "2026年第33周治理周报.pdf", type: "PDF", version: "v1", size: "1.2MB", created: "08-18", dialogId: "d1", scope: "08-11 ~ 08-17 · 全区" },
  { id: "f2", name: "AI识别准确率分析.xlsx", type: "Excel", version: "v2", size: "0.8MB", created: "08-17", dialogId: "d3", scope: "近30日 · 全区" },
  { id: "f3", name: "高发街道热力图.png", type: "图片", version: "v1", size: "2.4MB", created: "08-16", scope: "近30日 · 全区" },
]

const wbTasks = [
  {
    id: "t1",
    title: "每日 09:00 生成治理晨报",
    status: "运行中",
    schedule: "每天 09:00",
  },
  {
    id: "t2",
    title: "超时事件自动催办",
    status: "已触发",
    schedule: "每 2 小时",
  },
  {
    id: "t3",
    title: "每周一 08:00 输出周报",
    status: "运行中",
    schedule: "每周一 08:00",
  },
]

const initialWbConversations: Record<string, WbMsg[]> = {
  // ── d5 澄清 → 列表 + 查看更多 → 单件详情（带图位灰块） ──
  d5: [
    { role: "user", content: "东华门最近还有哪些待核查事件" },
    {
      role: "ai",
      content: "先确认一个口径：您想按发现时间筛选，还是看当前仍待核查的？已保留的条件：",
      blocks: [{ kind: "tags", items: ["区域 东华门", "状态 待核查"] }],
    },
    { role: "user", content: "近7天，按发现时间，并且现在仍待核查" },
    {
      role: "ai",
      content: "东华门、近7天（按发现时间）且当前仍待核查的事件如下。",
      blocks: [
        {
          kind: "list",
          title: "命中 6 件，先显示 5 件",
          rows: [
            { no: "DC-2026-07216", type: "暴露垃圾 · 待核查", status: "待核查", time: "09-01 15:42" },
            { no: "DC-2026-07233", type: "施工占道 · 待核查", status: "待核查", time: "09-01 11:05" },
            { no: "DC-2026-07231", type: "店外经营 · 待核查", status: "待核查", time: "08-31 17:20" },
            { no: "DC-2026-07224", type: "暴露垃圾 · 待核查", status: "待核查", time: "08-31 09:48" },
            { no: "DC-2026-07219", type: "非法小广告 · 待核查", status: "待核查", time: "08-30 14:31" },
          ],
          more: "查看更多",
        },
      ],
    },
    { role: "user", content: "看 DC-2026-07216 的详情" },
    {
      role: "ai",
      content: "DC-2026-07216 的详情如下。",
      blocks: [
        {
          kind: "detail",
          summary: "暴露垃圾 · 待核查",
          fields: [
            { k: "编号", v: "DC-2026-07216" },
            { k: "类型", v: "暴露垃圾" },
            { k: "状态", v: "待核查" },
            { k: "位置", v: "东华门街道 · 台基厂二条东口" },
            { k: "发现时间", v: "09-01 15:42" },
          ],
          image: "photo",
          caption: "采集时间 09-01 15:42 · 阶段 待核查（AI 识别抓拍）",
        },
      ],
    },
  ],
  // ── d6 同一套详情卡：无图 / 加载失败两种图位 ──
  d6: [
    { role: "user", content: "看 DC-2026-07233 的详情" },
    {
      role: "ai",
      content: "DC-2026-07233 的详情如下。",
      blocks: [
        {
          kind: "detail",
          summary: "施工占道 · 待核查",
          fields: [
            { k: "编号", v: "DC-2026-07233" },
            { k: "类型", v: "施工占道" },
            { k: "状态", v: "待核查" },
            { k: "位置", v: "东华门街道 · 东安门大街南侧行道" },
            { k: "发现时间", v: "09-01 11:05" },
          ],
          image: "none",
        },
      ],
    },
    { role: "user", content: "再看 DC-2026-07231" },
    {
      role: "ai",
      content: "DC-2026-07231 的详情如下。",
      blocks: [
        {
          kind: "detail",
          summary: "店外经营 · 待核查",
          fields: [
            { k: "编号", v: "DC-2026-07231" },
            { k: "类型", v: "店外经营" },
            { k: "状态", v: "待核查" },
            { k: "位置", v: "东华门街道 · 王府井西街北侧" },
            { k: "发现时间", v: "08-31 17:20" },
          ],
          image: "error",
          caption: "采集时间 08-31 17:20 · 阶段 待核查（网格巡查上报）",
        },
      ],
    },
  ],
  // ── d7 摘要 + 小表 + 条件/时间依据/来源（示例标注） ──
  d7: [
    { role: "user", content: "东华门最近施工占道有多少？" },
    {
      role: "ai",
      content: "东华门近30日施工占道共 14 件（示例）。",
      blocks: [
        {
          kind: "table",
          head: ["分组", "件数", "占比"],
          rows: [
            ["占道堆物", "6", "43%"],
            ["围挡占路", "5", "36%"],
            ["经营占道", "3", "21%"],
          ],
        },
        {
          kind: "note",
          text: "条件：区域=东华门，类型=施工占道（含占道堆物 / 围挡占路 / 经营占道）· 时间依据=发现时间，近30日 · 数据截至 09-02 10:26 · 来源=网格巡查 + AI 识别 + 市民上报（去重）。页面数字均为示例。",
        },
      ],
    },
  ],
  // ── d8 空结果：只说明没有事件，不做 0% 环、不自动扩大范围 ──
  d8: [
    { role: "user", content: "东华门近7日施工占道夜间时段有多少？" },
    {
      role: "ai",
      content: "东华门、近7日、施工占道，当前条件下没有事件。可以调整时间范围或时段后再查。",
    },
  ],
  // ── d9 按日趋势 ──
  d9: [
    { role: "user", content: "近7日每天新发现的事件怎么变？" },
    {
      role: "ai",
      content: "近7日新发现先升后降：08-27 达到峰值 21 件，随后连续 3 天回落（示例）。",
      blocks: [
        {
          kind: "trend",
          points: [
            { d: "08-27", n: 12 },
            { d: "08-28", n: 15 },
            { d: "08-29", n: 21 },
            { d: "08-30", n: 18 },
            { d: "08-31", n: 14 },
            { d: "09-01", n: 11 },
            { d: "09-02", n: 9 },
          ],
        },
        {
          kind: "note",
          text: "口径：按发现时间统计当日新发现 · 全区 · 全部事件类型 · 数据截至 09-02 10:36（示例）。",
        },
      ],
    },
  ],
  // ── d10 对比期为 0：只写差值，不写增幅百分比 ──
  d10: [
    { role: "user", content: "和上一个周期比呢？" },
    {
      role: "ai",
      content: "本期（近7日）新发现 100 件，对比期（前一个7日）0 件，差值 +100 件。对比期为 0，不计算增幅百分比（示例）。",
    },
  ],
  // ── d11 区域排行 + 定位说明 + 底图加载失败 ──
  d11: [
    { role: "user", content: "施工占道集中在哪些街道？" },
    {
      role: "ai",
      content: "近30日施工占道集中在东华门、北新桥、东四三个街道，合计 12 件（示例）。",
      blocks: [
        {
          kind: "table",
          head: ["街道", "件数"],
          rows: [
            ["东华门街道", "5"],
            ["北新桥街道", "4"],
            ["东四街道", "3"],
            ["其他街道", "4"],
          ],
        },
        { kind: "note", text: "8 件可以定位，2 件没有位置，未在地图落点。" },
        { kind: "note", text: "底图加载失败", tone: "box" },
      ],
    },
  ],
  // ── d12 报告生成：确认卡 → 生成中（只有步骤） → 完成（PDF + DOCX v1） ──
  d12: [
    { role: "user", content: "生成本月施工占道报告" },
    {
      role: "ai",
      content: "生成前先和您确认本次范围：",
      blocks: [
        {
          kind: "confirm",
          fields: [
            { k: "标题", v: "2026年8月施工占道报告" },
            { k: "报告类型", v: "专题报告" },
            { k: "城市 / 空间", v: "北京市 / 东城区（全区）" },
            { k: "实际日期", v: "08-01 ~ 08-31" },
            { k: "事件条件", v: "类型=施工占道（含占道堆物 / 围挡占路 / 经营占道）" },
            { k: "章节", v: "综合态势 · 事件发生 · 流程运行 · 治理建议" },
            { k: "模板名称和版本", v: "街乡治理专题模板 · v3" },
          ],
          missing: "8 月数据中 2 件无位置信息，将在正文标注「未定位」",
        },
        { kind: "actions", items: ["确认生成", "调整条件"] },
      ],
    },
    { role: "status", content: "正在生成《2026年8月施工占道报告》" },
    {
      role: "ai",
      content: "《2026年8月施工占道报告》已生成（v1）。正文为只读预览，不可在系统内修改；可下载 PDF 或 DOCX。",
      blocks: [{ kind: "files", ids: ["f6", "f5"] }],
    },
  ],
  // ── d13 生成中演示：只有生成中，不与已完成 PDF 同屏 ──
  d13: [
    { role: "user", content: "生成本周治理周报，包含综合态势、事件发生、流程运行三个部分。" },
    { role: "status", content: "正在生成《2026年第33周治理周报》" },
  ],
  // ── d1 周报完成态：PDF + DOCX 同版本 v1 + 追问演示 ──
  d1: [
    { role: "user", content: "生成本周治理周报，包含综合态势、事件发生、流程运行三个部分。" },
    {
      role: "ai",
      content:
        "《2026年第33周治理周报》已生成（v1）。\n\n主要发现：\n• 本周发现事件 312 件，较上周增加 12%（示例）\n• 闭环 265 件，闭环率 85%，处置时长降至 2.4h（示例）\n• 朝阳门、东直门街道为高发区域（示例）\n\n正文为只读预览，不可在系统内修改；也可在文件记录查看。",
      blocks: [{ kind: "files", ids: ["f1", "f4"] }],
    },
    { role: "user", content: "这个数怎么来的？" },
    {
      role: "ai",
      content: "2026年第33周治理周报 · v1 · 数据截至 2026-08-18 14:32\n\n以下为该版本保存的结果，不是刚才重新查的：",
      blocks: [
        {
          kind: "metrics",
          items: [
            { name: "发现事件", value: "312 件", rule: "口径：网格巡查 + AI 识别 + 市民上报去重后的有效事件" },
            { name: "闭环率", value: "85%", rule: "口径：闭环 265 件 ÷ 本周应闭环事件" },
            { name: "平均处置时长", value: "2.4h", rule: "口径：立案至结案的间隔中位数" },
          ],
        },
        { kind: "note", text: "数字均为示例。" },
      ],
    },
  ],
  d2: [
    { role: "ai", content: "您好，这里是业务问答。我会按当前口径直接给结论，通常几秒内回复。" },
    { role: "user", content: "本周哪类事件上升最快？按当前口径直接给结论。" },
    { role: "ai", content: "按当前口径，本周上升最快的是暴露垃圾类，环比 +18%。\n\n依据：近7日 · 全区 · 全部事件类型。" },
    { role: "user", content: "主要分布在哪些街道？" },
    { role: "ai", content: "朝阳门、东四、北新桥三条街道合计占 52%，其中朝阳门地铁站周边网格最集中。" },
  ],
  d3: [
    { role: "user", content: "分析近30日AI识别准确率变化。" },
    { role: "ai", content: "近30日AI识别准确率 91.2%，较上月 +1.8pct。误报主要集中在夜间低照度场景。", fileCard: { fileId: "f2" } },
  ],
  d4: [
    { role: "user", content: "超时事件怎么催办更有效？" },
    { role: "ai", content: "按当前口径，超时主要集中在待处置环节。建议对超 24h 事件自动催办，并优先推送至街道值守岗。" },
  ],
}

// 模块级演示状态：推荐问题轮换 / 已消费的建议 chip
let wbQaSeq = 0
const wbConsumed = new Set<string>()

/** 轻量规则标签：?（用户口径）/ 规则（给研发），悬停显示说明，不挡内容 */
function WbHint({ label = "?", text, down }: { label?: string; text: string; down?: boolean }) {
  const [open, setOpen] = useState(false)
  const round = label === "?"
  return (
    <span
      style={{ position: "relative", display: "inline-flex", marginLeft: 6, verticalAlign: "middle", flexShrink: 0, cursor: "help" }}
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
      onClick={() => setOpen(!open)}
    >
      <span
        style={{
          fontSize: 9,
          fontWeight: 600,
          color: T.textMuted,
          border: `1px solid ${T.border}`,
          backgroundColor: T.card2,
          borderRadius: round ? "50%" : 4,
          width: round ? 13 : undefined,
          height: round ? 13 : undefined,
          padding: round ? 0 : "1px 5px",
          display: "inline-flex",
          alignItems: "center",
          justifyContent: "center",
          cursor: "help",
          lineHeight: 1,
        }}
      >
        {label}
      </span>
      {open && (
        <span
          style={{
            position: "absolute",
            ...(down ? { top: "calc(100% + 6px)" } : { bottom: "calc(100% + 6px)" }),
            left: -8,
            zIndex: 60,
            width: 256,
            backgroundColor: "rgba(22,45,77,0.94)",
            color: "#fff",
            fontSize: 10.5,
            lineHeight: 1.7,
            padding: "8px 10px",
            borderRadius: 8,
            boxShadow: "0 6px 18px rgba(22,45,77,0.25)",
            whiteSpace: "normal",
            textAlign: "left",
          }}
        >
          {text}
        </span>
      )}
    </span>
  )
}

/** 多图事件详情（静态演示）：主图 + 缩略切换 + 左右切 + 过程证据折叠；无真实图，色块占位不串图 */
function DetailMultiView({ b }: { b: Extract<WbBlock, { kind: "detailMulti" }> }) {
  const [sel, setSel] = useState(0)
  const [open, setOpen] = useState(false)
  const img = b.images[sel] || b.images[0]
  return (
    <div style={{ border: `1px solid ${T.border}`, borderRadius: 8, padding: "9px 11px", backgroundColor: "var(--row-bg)" }}>
      <div style={{ fontSize: 11, fontWeight: 700, color: T.text, display: "flex", alignItems: "center", gap: 7 }}>
        <span style={{ fontFamily: T.mono, color: T.primary }}>{b.no}</span>
        <span>{b.type}</span>
        <span style={{ fontSize: 9.5, color: T.amber, fontWeight: 600 }}>{b.status}</span>
        <span style={{ fontSize: 10, color: T.textMuted, fontWeight: 400 }}>· {b.place}</span>
        <WbHint text="多图按 发现 / 处置前 / 核查 分阶段；主图可左右切；占位图已标明「占位图（无真实画面）」。" />
      </div>
      <div style={{ marginTop: 7, position: "relative" }}>
        <div
          style={{
            height: 132,
            borderRadius: 7,
            background: `linear-gradient(135deg, hsl(210,15%,${68 - img.tone * 8}%), hsl(210,12%,${56 - img.tone * 8}%))`,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            flexDirection: "column",
            gap: 3,
          }}
        >
          <span style={{ fontSize: 11, fontWeight: 700, color: "rgba(255,255,255,0.96)" }}>示意 · {img.label}</span>
          <span style={{ fontSize: 9, color: "rgba(255,255,255,0.8)" }}>占位图（无真实画面）</span>
        </div>
        {b.images.length > 1 && (
          <>
            <button
              onClick={() => setSel((sel - 1 + b.images.length) % b.images.length)}
              style={{ position: "absolute", left: 6, top: "50%", transform: "translateY(-50%)", width: 22, height: 22, borderRadius: "50%", border: "none", backgroundColor: "rgba(255,255,255,0.85)", color: T.text, cursor: "pointer", fontSize: 12, lineHeight: 1 }}
            >
              ‹
            </button>
            <button
              onClick={() => setSel((sel + 1) % b.images.length)}
              style={{ position: "absolute", right: 6, top: "50%", transform: "translateY(-50%)", width: 22, height: 22, borderRadius: "50%", border: "none", backgroundColor: "rgba(255,255,255,0.85)", color: T.text, cursor: "pointer", fontSize: 12, lineHeight: 1 }}
            >
              ›
            </button>
          </>
        )}
      </div>
      {b.images.length > 1 && (
        <div style={{ display: "flex", gap: 7, marginTop: 7 }}>
          {b.images.map((im, i) => (
            <button
              key={im.label}
              onClick={() => setSel(i)}
              style={{
                flex: 1,
                height: 34,
                borderRadius: 5,
                border: i === sel ? `2px solid ${T.primary}` : `1px solid ${T.border}`,
                background: `linear-gradient(135deg, hsl(210,14%,${72 - im.tone * 8}%), hsl(210,11%,${60 - im.tone * 8}%))`,
                color: "#fff",
                fontSize: 9,
                fontWeight: 700,
                cursor: "pointer",
                padding: 0,
              }}
            >
              {im.label}
            </button>
          ))}
        </div>
      )}
      <div style={{ display: "grid", gridTemplateColumns: "max-content 1fr", gap: "3px 10px", fontSize: 11, color: T.text, marginTop: 9 }}>
        {b.fields.map((f) => (
          <div key={f.k} style={{ display: "contents" }}>
            <span style={{ color: T.textMuted }}>{f.k}</span>
            <span>{f.v}</span>
          </div>
        ))}
      </div>
      <button
        onClick={() => setOpen(!open)}
        style={{ marginTop: 8, fontSize: 11, color: T.primary, background: "none", border: "none", cursor: "pointer", padding: 0, fontWeight: 600 }}
      >
        过程与证据 {open ? "▾" : "▸"}
      </button>
      {open && (
        <div
          style={{
            marginTop: 6,
            padding: "7px 10px",
            fontSize: 10.5,
            color: T.textSub,
            lineHeight: 1.7,
            backgroundColor: "var(--chip-bg)",
            borderLeft: "2px solid rgba(50,109,255,0.35)",
            borderRadius: 4,
          }}
        >
          {b.process.map((p, i) => (
            <div key={i}>{p}</div>
          ))}
        </div>
      )}
    </div>
  )
}

/** 静态演示块渲染：助手白卡内左对齐，沿用现有字号与边框，不引入新的深色 / 大屏风格 */
function WbBlockView({
  b,
  files,
  onPreview,
  onAction,
  onFollowUp,
}: {
  b: WbBlock
  files: WbFile[]
  onPreview: (id: string) => void
  onAction: (label: string) => void
  onFollowUp?: (id: string) => void
}) {
  const box: CSSProperties = {
    border: "none",
    borderRadius: 8,
    padding: "9px 11px",
    backgroundColor: "var(--row-bg)",
  }
  const headStyle: CSSProperties = {
    fontSize: 11,
    fontWeight: 700,
    color: T.text,
    marginBottom: 6,
  }
  if (b.kind === "tags")
    return (
      <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
        {b.items.map((t) => (
          <span
            key={t}
            style={{
              fontSize: 10.5,
              color: T.textSub,
              border: `1px solid ${T.border}`,
              backgroundColor: T.card2,
              padding: "2px 8px",
              borderRadius: 5,
            }}
          >
            {t}
          </span>
        ))}
      </div>
    )
  if (b.kind === "list")
    return (
      <div style={box}>
        <div style={headStyle}>{b.title}</div>
        <div style={{ display: "flex", flexDirection: "column" }}>
          {b.rows.map((r, i) => (
            <div
              key={r.no}
              style={{
                display: "flex",
                alignItems: "center",
                gap: 8,
                fontSize: 11,
                color: T.text,
                padding: "4px 0",
                borderTop: i === 0 ? "none" : `1px dashed ${T.border}`,
              }}
            >
              <span style={{ fontFamily: T.mono, color: T.primary, flexShrink: 0 }}>{r.no}</span>
              <span style={{ flex: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{r.type}</span>
              <span style={{ color: T.amber, flexShrink: 0 }}>{r.status}</span>
              <span style={{ color: T.textMuted, flexShrink: 0, fontFamily: T.mono }}>{r.time}</span>
            </div>
          ))}
        </div>
        {b.more && (
          <button
            onClick={() => onAction(b.more!)}
            style={{
              marginTop: 6,
              fontSize: 11,
              color: T.primary,
              background: "none",
              border: "none",
              cursor: "pointer",
              padding: 0,
            }}
          >
            {b.more}
          </button>
        )}
      </div>
    )
  if (b.kind === "detail")
    return (
      <div style={box}>
        <div style={{ ...headStyle, marginBottom: 4 }}>{b.summary}</div>
        <div style={{ display: "grid", gridTemplateColumns: "max-content 1fr", gap: "3px 10px", fontSize: 11, color: T.text }}>
          {b.fields.map((f) => (
            <div key={f.k} style={{ display: "contents" }}>
              <span style={{ color: T.textMuted }}>{f.k}</span>
              <span>{f.v}</span>
            </div>
          ))}
        </div>
        {b.image === "photo" ? (
          <div style={{ marginTop: 8, height: 120, borderRadius: 8, overflow: "hidden", border: `1px solid ${T.border}`, backgroundColor: T.card2 }}>
            <img src={eventImage(b.summary || "共享单车", "during")} alt="" style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }} />
          </div>
        ) : (
          <div
            style={{
              marginTop: 8,
              height: 64,
              borderRadius: 7,
              backgroundColor: "rgba(110,129,151,0.08)",
              border: `1px dashed ${T.border}`,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              fontSize: 11,
              color: T.textMuted,
            }}
          >
            {b.image === "none" ? "暂无现场抓拍图" : "影像暂不可用"}
          </div>
        )}
        {b.caption && (
          <div style={{ marginTop: 5, fontSize: 10, color: T.textMuted }}>{b.caption}</div>
        )}
      </div>
    )
  if (b.kind === "table")
    return (
      <div style={box}>
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 11 }}>
          <thead>
            <tr>
              {b.head.map((h) => (
                <th
                  key={h}
                  style={{
                    textAlign: "left",
                    fontWeight: 600,
                    color: T.textMuted,
                    padding: "3px 6px",
                    borderBottom: `1px solid ${T.border}`,
                    whiteSpace: "nowrap",
                  }}
                >
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {b.rows.map((r, i) => (
              <tr key={i}>
                {r.map((c, j) => (
                  <td
                    key={j}
                    style={{
                      padding: "4px 6px",
                      color: j === 0 ? T.text : T.textSub,
                      fontWeight: j === 0 ? 500 : 400,
                      borderBottom: i === b.rows.length - 1 ? "none" : `1px dashed ${T.border}`,
                      whiteSpace: "nowrap",
                    }}
                  >
                    {c}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    )
  if (b.kind === "trend") {
    const max = Math.max(...b.points.map((p) => p.n), 1)
    return (
      <div style={box}>
        <div style={{ display: "flex", alignItems: "flex-end", gap: 8, height: 86, padding: "0 2px" }}>
          {b.points.map((p) => (
            <div key={p.d} style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", gap: 3, height: "100%", justifyContent: "flex-end" }}>
              <span style={{ fontSize: 9.5, color: T.textSub, fontFamily: T.mono }}>{p.n}</span>
              <div
                style={{
                  width: "100%",
                  maxWidth: 26,
                  borderRadius: "3px 3px 0 0",
                  background: `linear-gradient(180deg, ${T.primary}, ${T.accent})`,
                  height: `${Math.max((p.n / max) * 62, 3)}px`,
                }}
              />
              <span style={{ fontSize: 9.5, color: T.textMuted }}>{p.d}</span>
            </div>
          ))}
        </div>
      </div>
    )
  }
  if (b.kind === "metrics")
    return (
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))", gap: 8 }}>
        {b.items.map((m) => (
          <div key={m.name} style={{ ...box, padding: "8px 10px" }}>
            <div style={{ fontSize: 10.5, color: T.textMuted }}>{m.name}</div>
            <div style={{ fontSize: 17, fontWeight: 700, color: T.text, margin: "2px 0 3px" }}>
              {m.value}
              <span style={{ fontSize: 9.5, color: T.textMuted, fontWeight: 400, marginLeft: 4 }}>示例</span>
            </div>
            <div style={{ fontSize: 10, color: T.textMuted, lineHeight: 1.5 }}>{m.rule}</div>
          </div>
        ))}
      </div>
    )
  if (b.kind === "confirm")
    return (
      <div style={box}>
        <div style={headStyle}>请确认生成范围</div>
        <div style={{ display: "grid", gridTemplateColumns: "max-content 1fr", gap: "4px 12px", fontSize: 11.5, color: T.text }}>
          {b.fields.map((f) => (
            <div key={f.k} style={{ display: "contents" }}>
              <span style={{ color: T.textMuted, whiteSpace: "nowrap" }}>{f.k}</span>
              <span>{f.v}</span>
            </div>
          ))}
        </div>
        {b.missing && (
          <div style={{ marginTop: 7, fontSize: 10.5, color: T.amber }}>
            缺失项：{b.missing}
          </div>
        )}
        <div style={{ marginTop: 8, paddingTop: 7, borderTop: `1px dashed ${T.border}`, fontSize: 10.5, color: T.textMuted }}>
          确认后才生成；正文不可在系统内改；同一版本同时提供 PDF 与 DOCX。
        </div>
      </div>
    )
  if (b.kind === "gensteps")
    return (
      <div style={box}>
        <div style={headStyle}>正在生成</div>
        {b.steps.map((s, i) => (
          <div key={i} style={{ display: "flex", gap: 7, fontSize: 11, color: T.textSub, padding: "2px 0" }}>
            <span style={{ color: T.green }}>✓</span>
            <span>{s}</span>
          </div>
        ))}
        <div style={{ display: "flex", gap: 7, fontSize: 11, color: T.primary, padding: "2px 0" }}>
          <span style={{ width: 10, height: 10, borderRadius: "50%", border: "2px solid rgba(50,109,255,0.25)", borderTopColor: T.primary, animation: "wb-spin 0.8s linear infinite", flexShrink: 0, marginTop: 2 }} />
          <span>正在渲染版式…</span>
        </div>
      </div>
    )
  if (b.kind === "note")
    return b.tone === "box" ? (
      <div
        style={{
          border: `1px dashed ${T.border}`,
          borderRadius: 8,
          padding: "16px 12px",
          backgroundColor: "rgba(110,129,151,0.06)",
          fontSize: 11,
          color: T.textMuted,
          textAlign: "center",
        }}
      >
        {b.text}
      </div>
    ) : (
      <div style={{ fontSize: 10.5, color: T.textMuted, lineHeight: 1.7 }}>{b.text}</div>
    )
  if (b.kind === "files")
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
        {b.ids.map((id) => {
          const f = files.find((x) => x.id === id)
          if (!f) return null
          return (
            <div
              key={id}
              role="button"
              tabIndex={0}
              onClick={() => onPreview(id)}
              onKeyDown={(e) => {
                if (e.key === "Enter") onPreview(id)
              }}
              title="点击预览文件"
              style={{
                display: "flex",
                alignItems: "center",
                gap: 8,
                padding: "7px 10px",
                backgroundColor: "var(--glass-bg-strong)",
                border: `1px solid ${T.border}`,
                borderRadius: 8,
                cursor: "pointer",
                maxWidth: 280,
              }}
            >
              <span
                style={{
                  width: 24,
                  height: 24,
                  borderRadius: 5,
                  background: f.type === "PDF" ? "linear-gradient(135deg,#E45E58,#FF9A7B)" : "linear-gradient(135deg,#326DFF,#24D6D2)",
                  color: "#fff",
                  fontSize: 8,
                  fontWeight: 800,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  flexShrink: 0,
                }}
              >
                {f.type}
              </span>
              <span style={{ flex: 1, minWidth: 0 }}>
                <span style={{ display: "block", fontSize: 11, color: T.text, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{f.name}</span>
                <span style={{ display: "block", fontSize: 9.5, color: T.textMuted }}>
                  {f.version} · {f.size}
                </span>
              </span>
              {onFollowUp && (
                <button
                  onClick={(e) => {
                    e.stopPropagation()
                    onFollowUp(f.id)
                  }}
                  title={`针对《${f.name}》追问`}
                  style={{
                    marginLeft: 2,
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 3,
                    fontSize: 10,
                    color: T.primary,
                    backgroundColor: "transparent",
                    border: "none",
                    padding: "3px 6px",
                    borderRadius: 5,
                    cursor: "pointer",
                    fontWeight: 500,
                    flexShrink: 0,
                    opacity: 0.85,
                  }}
                  onMouseEnter={(e) => {
                    ;(e.currentTarget as HTMLButtonElement).style.backgroundColor = "rgba(50,109,255,0.10)"
                  }}
                  onMouseLeave={(e) => {
                    ;(e.currentTarget as HTMLButtonElement).style.backgroundColor = "transparent"
                  }}
                >
                  <svg
                    width="11"
                    height="11"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z" />
                  </svg>
                  追问
                </button>
              )}
            </div>
          )
        })}
      </div>
    )
  if (b.kind === "condbar")
    return (
      <div
        style={{
          fontSize: 10.5,
          color: T.textSub,
          backgroundColor: "var(--chip-bg)",
          border: "none",
          borderRadius: 6,
          padding: "4px 9px",
          lineHeight: 1.6,
        }}
      >
        {b.text}
      </div>
    )
  if (b.kind === "thumbList")
    return (
      <div style={box}>
        <div style={{ ...headStyle, display: "flex", alignItems: "center" }}>
          {b.title}
          <WbHint text="每行须有缩略图（无图写「暂无图片」）；点行在本会话展详情，不跳办理；禁止串用其他事件图。" />
        </div>
        <div style={{ display: "flex", flexDirection: "column" }}>
          {b.rows.map((r, i) => (
            <div
              key={r.no}
              role="button"
              tabIndex={0}
              onClick={() => onAction("open-detail:" + r.no)}
              onKeyDown={(e) => {
                if (e.key === "Enter") onAction("open-detail:" + r.no)
              }}
              style={{
                display: "flex",
                alignItems: "center",
                gap: 9,
                padding: "6px 0",
                borderTop: i === 0 ? "none" : `1px dashed ${T.border}`,
                cursor: "pointer",
              }}
            >
              <span
                style={{
                  width: 40,
                  height: 30,
                  borderRadius: 5,
                  flexShrink: 0,
                  background: "linear-gradient(135deg, #A9BACA, #8497A8)",
                  display: "flex",
                  alignItems: "flex-end",
                  justifyContent: "flex-start",
                  padding: "1px 3px",
                }}
              >
                <span style={{ fontSize: 7.5, color: "rgba(255,255,255,0.95)", fontWeight: 600, lineHeight: 1.2 }}>{r.thumbLabel}</span>
              </span>
              <span style={{ flex: 1, minWidth: 0 }}>
                <span style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 11.5, color: T.text, fontWeight: 600 }}>
                  {r.type}
                  <span style={{ fontSize: 9.5, color: T.amber, fontWeight: 600 }}>{r.status}</span>
                </span>
                <span style={{ display: "block", fontSize: 10, color: T.textMuted, marginTop: 1 }}>
                  {r.street} · {r.grid}
                </span>
              </span>
              <span style={{ textAlign: "right", flexShrink: 0 }}>
                <span style={{ display: "block", fontSize: 10.5, color: T.textSub, fontFamily: T.mono }}>{r.time}</span>
                <span style={{ display: "block", fontSize: 9.5, color: T.textMuted, fontFamily: T.mono }}>{r.no}</span>
              </span>
            </div>
          ))}
        </div>
        {b.more && (
          <button
            onClick={() => onAction(b.more!)}
            style={{
              marginTop: 6,
              fontSize: 11,
              color: T.primary,
              background: "none",
              border: "none",
              cursor: "pointer",
              padding: 0,
            }}
          >
            {b.more}
          </button>
        )}
      </div>
    )
  if (b.kind === "detailMulti")
    return <DetailMultiView b={b} />
  if (b.kind === "pie") {
    const stops: string[] = []
    let acc = 0
    const palette = ["#2F6BDF", "#5A8BE8", "#8CA9E8", "#24B8C6", "#8497A8"]
    b.items.forEach((it, i) => {
      const start = acc
      acc += it.pct
      stops.push(`${palette[i % palette.length]} ${start}% ${acc}%`)
    })
    return (
      <div style={box}>
        <div style={{ ...headStyle, display: "flex", alignItems: "center", marginBottom: 8 }}>
          类型构成（示例）
          <WbHint label="规则" text="构成占比用饼图或环图 + 表；与 AI 统计同口径、同时点。" />
        </div>
        <div style={{ display: "flex", gap: 14, alignItems: "center", flexWrap: "wrap" }}>
        <div
          style={{
            width: 96,
            height: 96,
            borderRadius: "50%",
            flexShrink: 0,
            background: `conic-gradient(${stops.join(",")})`,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <div
            style={{
              width: 56,
              height: 56,
              borderRadius: "50%",
              backgroundColor: "var(--row-bg)",
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <span style={{ fontSize: 15, fontWeight: 800, color: T.text, fontFamily: T.mono, lineHeight: 1 }}>{b.items.reduce((s, x) => s + x.n, 0)}</span>
            <span style={{ fontSize: 8.5, color: T.textMuted }}>件（示例）</span>
          </div>
        </div>
        <div style={{ flex: 1, minWidth: 180 }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 11 }}>
            <thead>
              <tr>
                {["类型", "件数", "占比"].map((h) => (
                  <th key={h} style={{ textAlign: "left", fontWeight: 600, color: T.textMuted, padding: "2px 6px", borderBottom: `1px solid ${T.border}` }}>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {b.items.map((it, i) => (
                <tr key={it.name}>
                  <td style={{ padding: "3px 6px", color: T.text }}>
                    <span style={{ display: "inline-block", width: 8, height: 8, borderRadius: 2, backgroundColor: palette[i % palette.length], marginRight: 5 }} />
                    {it.name}
                  </td>
                  <td style={{ padding: "3px 6px", color: T.textSub, fontFamily: T.mono }}>{it.n}</td>
                  <td style={{ padding: "3px 6px", color: T.textSub, fontFamily: T.mono }}>{it.pct}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        </div>
      </div>
    )
  }
  if (b.kind === "line") {
    const W = 320
    const H = 92
    const max = Math.max(...b.points.map((p) => p.n)) + 2
    const pts = b.points.map((p, i) => {
      const x = 8 + (i * (W - 16)) / (b.points.length - 1)
      const y = H - 18 - (p.n / max) * (H - 30)
      return { x, y, ...p }
    })
    const path = pts.map((p) => `${p.x},${p.y}`).join(" ")
    return (
      <div style={box}>
        <div style={{ ...headStyle, display: "flex", alignItems: "center", marginBottom: 6 }}>
          按日变化（示例）
          <WbHint label="规则" text="随时间变化用曲线；图下带实际条件与数据截至时间。" />
        </div>
        <svg width="100%" viewBox={`0 0 ${W} ${H}`} style={{ display: "block" }}>
          <polygon points={`${pts[0].x},${H - 18} ${path} ${pts[pts.length - 1].x},${H - 18}`} fill="rgba(50,109,255,0.12)" />
          <polyline points={path} fill="none" stroke="#326DFF" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
          {pts.map((p) => (
            <g key={p.d}>
              <circle cx={p.x} cy={p.y} r="2.6" fill="#fff" stroke="#326DFF" strokeWidth="1.6" />
              <text x={p.x} y={p.y - 7} textAnchor="middle" fontSize="8.5" fill="#6E8197" fontFamily="monospace">{p.n}</text>
              <text x={p.x} y={H - 5} textAnchor="middle" fontSize="8.5" fill="#6E8197">{p.d}</text>
            </g>
          ))}
        </svg>
      </div>
    )
  }
  if (b.kind === "bars") {
    const max = Math.max(...b.items.map((x) => x.n), 1)
    return (
      <div style={box}>
        <div style={{ ...headStyle, display: "flex", alignItems: "center" }}>
          街道排行（件数）
          <WbHint label="规则" text="排行保留；底图失败或示意时写明；无位置不补落点并计数。" />
        </div>
        {b.items.map((x) => (
          <div key={x.name} style={{ display: "flex", alignItems: "center", gap: 8, padding: "3px 0", fontSize: 11 }}>
            <span style={{ width: 70, color: T.text, flexShrink: 0 }}>{x.name}</span>
            <span style={{ flex: 1, height: 12, borderRadius: 3, backgroundColor: "rgba(110,129,151,0.12)", overflow: "hidden" }}>
              <span style={{ display: "block", height: "100%", width: `${(x.n / max) * 100}%`, background: `linear-gradient(90deg, ${T.primary}, ${T.accent})`, borderRadius: 3 }} />
            </span>
            <span style={{ width: 18, textAlign: "right", color: T.textSub, fontFamily: T.mono, flexShrink: 0 }}>{x.n}</span>
          </div>
        ))}
      </div>
    )
  }
  if (b.kind === "mapStub")
    return (
      <div
        style={{
          height: 120,
          borderRadius: 8,
          border: `1px dashed ${T.border}`,
          backgroundColor: "rgba(110,129,151,0.08)",
          backgroundImage:
            "repeating-linear-gradient(0deg, rgba(110,129,151,0.10) 0 1px, transparent 1px 22px), repeating-linear-gradient(90deg, rgba(110,129,151,0.10) 0 1px, transparent 1px 22px)",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          fontSize: 11,
          color: T.textMuted,
        }}
      >
        {b.text}
      </div>
    )
  if (b.kind === "actions")
    return (
      <div style={{ display: "flex", gap: 8 }}>
        {b.items.map((label, i) => (
          <button
            key={label}
            onClick={() => onAction(label)}
            style={{
              fontSize: 11.5,
              fontWeight: 600,
              padding: "6px 14px",
              borderRadius: 7,
              cursor: "pointer",
              border: i === 0 ? "none" : `1px solid ${T.border}`,
              background: i === 0 ? `linear-gradient(135deg, ${T.primary} 0%, #5A8BFF 100%)` : T.card2,
              color: i === 0 ? "#fff" : T.textSub,
            }}
          >
            {label}
          </button>
        ))}
      </div>
    )
  return null
}

// ─── 业务问答推荐芯片与预制答案（2026-10-15 二轮：点击即提交，给结构化结果） ───
const QA_CHIPS: { key: string; q: string }[] = [
  { key: "list", q: "东华门现在还有哪些待核查事件？" },
  { key: "detail", q: "看看编号 E-20555 的事件详情" },
  { key: "pie", q: "近 7 日各类型事件占比多少？" },
  { key: "trend", q: "近 7 日每天新发现事件数怎么变？" },
  { key: "space", q: "近 7 日施工占道主要集中在哪些街道？" },
]
const QA_CHIP_REPORT = "把上述内容整理成治理周报"

type WbThumbRow = { no: string; type: string; status: string; street: string; grid: string; time: string; thumbLabel: string }
const WB_LIST_ROWS: WbThumbRow[] = [
  { no: "E-20555", type: "共享单车占道", status: "待核查", street: "东华门街道", grid: "东华门-02网格", time: "10-12 08:41", thumbLabel: "发现 10-12" },
  { no: "E-20551", type: "施工占道", status: "待核查", street: "东华门街道", grid: "东华门-04网格", time: "10-12 09:02", thumbLabel: "发现 10-12" },
  { no: "E-20548", type: "暴露垃圾", status: "待核查", street: "东华门街道", grid: "东华门-01网格", time: "10-11 16:20", thumbLabel: "发现 10-11" },
  { no: "E-20542", type: "店外经营", status: "待核查", street: "东华门街道", grid: "东华门-03网格", time: "10-11 10:15", thumbLabel: "发现 10-11" },
  { no: "E-20537", type: "非法小广告", status: "待核查", street: "东华门街道", grid: "东华门-02网格", time: "10-10 18:33", thumbLabel: "发现 10-10" },
]
const WB_LIST_MORE: WbThumbRow[] = [
  { no: "E-20530", type: "施工占道", status: "待核查", street: "东华门街道", grid: "东华门-05网格", time: "10-10 14:07", thumbLabel: "发现 10-10" },
  { no: "E-20524", type: "暴露垃圾", status: "待核查", street: "东华门街道", grid: "东华门-01网格", time: "10-09 19:26", thumbLabel: "发现 10-09" },
  { no: "E-20519", type: "共享单车占道", status: "待核查", street: "东华门街道", grid: "东华门-02网格", time: "10-09 08:52", thumbLabel: "发现 10-09" },
]
const WB_COND_DHD = "实际条件：东华门街道 · 状态=待核查 · 不限发现日 · 数据截至 2026-10-15 14:00 · 来源：网格巡查 + AI 识别（示例）"

function wbDetailBlocks(no: string): WbBlock[] {
  const row = [...WB_LIST_ROWS, ...WB_LIST_MORE].find((r) => r.no === no)
  const known = no === "E-20555"
  return [
    {
      kind: "detailMulti",
      no,
      type: row?.type || "共享单车占道",
      status: "待核查",
      place: row ? `${row.street} · ${row.grid}` : "东华门街道 · 东华门-02网格",
      fields: [
        { k: "发现时间", v: row?.time || "10-12 08:41" },
        { k: "来源", v: known ? "相机识别（示例）" : "网格巡查（示例）" },
        { k: "等级", v: "一般（示例）" },
        { k: "状态", v: "待核查" },
      ],
      images: [
        { label: "发现", tone: 0 },
        { label: "处置前", tone: 1 },
        { label: "核查", tone: 2 },
      ],
      process: [
        `10-12 08:41 ${known ? "相机识别命中，自动生成待核查工单" : "网格巡查上报，生成待核查工单"}`,
        "10-12 08:42 进入东华门街道核查队列，等待分派核查人",
        "（演示数据，仅展示环节流转，不在此办理）",
      ],
    },
  ]
}

function AIWorkbench() {
  const wbV20 = useV20()
  const wbTenant = wbV20.t
  const wbTier = spatialTierOf(wbTenant?.meta)
  const wbUnitTerm = wbTenant?.meta.unitTerm ?? "街道"
  const wbRootName = wbTenant?.meta.rootArea ?? "东城区"
  const wbOrgTitle = wbTenant?.meta.name ?? "东城区城运中心"
  const wbQaChips: { key: string; q: string }[] = useMemo(() => {
    if (wbTier === "flat") {
      return [
        { key: "list", q: "环卫保洁部现在还有哪些待核查事件？" },
        { key: "space", q: "近 7 日哪几路采集相机告警最频繁？" },
        { key: "pie", q: "近 7 日各类型事件占比多少？" },
        { key: "trend", q: "近 7 日每天新发现事件数怎么变？" },
      ]
    }
    if (wbTier === "subarea") {
      return [
        { key: "list", q: `东山${wbUnitTerm}现在还有哪些待核查事件？` },
        { key: "space", q: `近 7 日垃圾满溢集中在哪些${wbUnitTerm}与相机？` },
        { key: "pie", q: "近 7 日各类型事件占比多少？" },
        { key: "trend", q: "近 7 日每天新发现事件数怎么变？" },
      ]
    }
    return QA_CHIPS
  }, [wbTier, wbUnitTerm])

  const [activeTab, setActiveTab] = useState<WbTab>("dialogs")
  const [dialogs, setDialogs] = useState<WbDialog[]>(initialWbDialogs)
  const [files, setFiles] = useState<WbFile[]>(initialWbFiles)
  const [activeDialogId, setActiveDialogId] = useState(initialWbDialogs[0].id)
  const activeDialog = dialogs.find((d) => d.id === activeDialogId) || null
  const [conversations, setConversations] = useState<Record<string, WbMsg[]>>(
    initialWbConversations
  )
  const [chatInput, setChatInput] = useState("")
  const [showOpPreview, setShowOpPreview] = useState(false)
  // 静态演示交互反馈（查看更多 / 确认生成 / 调整条件等）
  const [wbToast, setWbToast] = useState("")
  // 消息变化后自动滚到底部，保证新回复完整可见
  const msgsBoxRef = useRef<HTMLDivElement>(null)
  const [wbRulesOpen, setWbRulesOpen] = useState(false)
  const activeConvNow = conversations[activeDialogId] || []
  useEffect(() => {
    const el = msgsBoxRef.current
    if (el) el.scrollTop = el.scrollHeight
  }, [activeDialogId, activeConvNow])

  // ── 推荐芯片：点击即提交，助手给完整结构化答案（静态演示） ──
  function answerPreset(dialogId: string, key: string) {
    const chip = wbQaChips.find((c) => c.key === key) || QA_CHIPS.find((c) => c.key === key)
    const q = chip ? chip.q : QA_CHIP_REPORT
    let msg: WbMsg
    if (key === "list")
      msg = wbTier === "flat"
        ? {
            role: "ai",
            content: "环卫保洁部当前待核查 2 件（全景区无片区划分，按职能部门与采集相机归集）：",
            blocks: [
              { kind: "condbar", text: `实际条件：${wbRootName}（全景区直管）· 承办部门=环卫保洁部 · 状态=待核查` },
              {
                kind: "bars",
                items: [
                  { name: "化城广场东侧-02 相机（垃圾满溢）", n: 1 },
                  { name: "祇园寺入口-01 相机（枯枝落叶）", n: 1 },
                ],
              },
              { kind: "note", text: "口径说明：当前景区未划分地理片区与责任网格，案件按职能承办部门与采集相机归集。" },
            ],
          }
        : wbTier === "subarea"
          ? {
              role: "ai",
              content: `东山${wbUnitTerm}当前待核查 3 件（相机绑定行政区划至${wbUnitTerm}，无网格图层）：`,
              blocks: [
                { kind: "condbar", text: `实际条件：东山${wbUnitTerm} · 状态=待核查 · 无网格图层` },
                {
                  kind: "bars",
                  items: [
                    { name: "金箔路-南-03 相机（垃圾满溢）", n: 2 },
                    { name: "东山北路点位-01 相机（消防通道）", n: 1 },
                  ],
                },
                { kind: "note", text: `口径说明：最小空间粒度至${wbUnitTerm} + 采集相机坐标点。` },
              ],
            }
          : {
              role: "ai",
              content: "东华门当前待核查 8 件（示例）；先展示 5 件。",
              blocks: [
                { kind: "condbar", text: WB_COND_DHD },
                {
                  kind: "thumbList",
                  title: "事件列表 · 按发现时间倒序",
                  rows: WB_LIST_ROWS,
                  more: "查看更多（还有 3 件）",
                },
                { kind: "note", text: "实际条件：东华门街道 · 状态=待核查 · 不限发现日 · 数据截至 2026-10-15 14:00 · 来源：网格巡查 + AI 识别（示例）。点击任一行可在本会话展开详情。" },
              ],
            }
    else if (key === "detail")
      msg = {
        role: "ai",
        content: "E-20555 的事件详情如下（示例）。",
        blocks: [
          ...wbDetailBlocks("E-20555"),
          { kind: "note", text: "实际条件：编号=E-20555 · 数据截至 2026-10-15 14:00 · 来源：相机识别 + 工单流水（示例）。" },
        ],
      }
    else if (key === "pie")
      msg = {
        role: "ai",
        content: "近7日全区新发现 48 件；类型构成如下（示例）。",
        blocks: [
          { kind: "condbar", text: "实际条件：近7日 · 全区 · 全部事件类型 · 按发现时间 · 数据截至 2026-10-15 14:00" },
          {
            kind: "pie",
            items: [
              { name: "共享单车占道", pct: 30, n: 14 },
              { name: "施工占道", pct: 25, n: 12 },
              { name: "占道经营", pct: 20, n: 10 },
              { name: "暴露垃圾", pct: 15, n: 7 },
              { name: "疑似堆物", pct: 10, n: 5 },
            ],
          },
          { kind: "note", text: "实际条件：近7日 · 全区 · 按发现时间 · 数据截至 2026-10-15 14:00 · 来源：相机识别等（去重）（示例）。" },
        ],
      }
    else if (key === "trend")
      msg = {
        role: "ai",
        content: "近7日日均新发现约 6.9 件；周末（10-10 / 10-11）低于工作日（示例）。",
        blocks: [
          { kind: "condbar", text: "实际条件：近7日 · 全区 · 全部事件类型 · 按发现时间归日 · 数据截至 2026-10-15 14:00" },
          {
            kind: "line",
            points: [
              { d: "10-09", n: 5 },
              { d: "10-10", n: 6 },
              { d: "10-11", n: 5 },
              { d: "10-12", n: 9 },
              { d: "10-13", n: 8 },
              { d: "10-14", n: 7 },
              { d: "10-15", n: 8 },
            ],
          },
          { kind: "note", text: "实际条件：近7日（10-09 ~ 10-15）· 全区 · 按发现时间归日 · 数据截至 2026-10-15 14:00 · 来源：相机识别等（去重）（示例）。" },
        ],
      }
    else if (key === "space")
      msg = wbTier === "flat"
        ? {
            role: "ai",
            content: "近 7 日全景区发现 62 件，未划分地理片区与网格；按前端采集相机告警频次 Top 5 如下：",
            blocks: [
              { kind: "condbar", text: `实际条件：近7日 · ${wbRootName}（全景区直管）· 按采集相机聚合` },
              {
                kind: "bars",
                items: [
                  { name: "祇园寺入口-01 相机", n: 19 },
                  { name: "化城广场东侧-02 相机", n: 15 },
                  { name: "百岁宫索道下站-03 相机", n: 12 },
                  { name: "天台栈道转折点-04 相机", n: 9 },
                  { name: "肉身宝殿北石阶-05 相机", n: 7 },
                ],
              },
              { kind: "note", text: "口径说明：当前景区无片区与网格图层，微观热点直接按采集相机统计，责任归口对应环卫保洁部、旅游秩序部与工程设施部。" },
            ],
          }
        : wbTier === "subarea"
          ? {
              role: "ai",
              content: `近 7 日垃圾满溢主要集中在秣陵${wbUnitTerm}、东山${wbUnitTerm}，高频相机为双龙大道-北-08、金箔路-南-03：`,
              blocks: [
                { kind: "condbar", text: `实际条件：近7日 · ${wbRootName} · 最小空间粒度至${wbUnitTerm}（无网格与街巷图层）` },
                {
                  kind: "bars",
                  items: [
                    { name: "秣陵街道（双龙大道-北-08等）", n: 18 },
                    { name: "东山街道（金箔路-南-03等）", n: 14 },
                    { name: "麒麟街道（麒麟科创园口-06等）", n: 8 },
                  ],
                },
                { kind: "note", text: `口径说明：相机绑定标准行政区划至${wbUnitTerm}，未接入责任网格与街巷图层。` },
              ],
            }
          : {
              role: "ai",
              content: "近7日施工占道 12 件，主要在朝阳门、东四、北新桥（示例）。",
              blocks: [
                { kind: "condbar", text: "实际条件：近7日 · 全区 · 类型=施工占道 · 按发现时间 · 数据截至 2026-10-15 14:00" },
                {
                  kind: "bars",
                  items: [
                    { name: "朝阳门街道", n: 4 },
                    { name: "东四街道", n: 3 },
                    { name: "北新桥街道", n: 2 },
                    { name: "安定门街道", n: 2 },
                    { name: "其他街道", n: 1 },
                  ],
                },
                { kind: "mapStub", text: "底图示意（非真实地图）· 12 件中 10 件已落点，2 件无位置未落点" },
                { kind: "note", text: "实际条件：近7日 · 全区 · 类型=施工占道 · 数据截至 2026-10-15 14:00 · 来源：相机识别 + 网格巡查（去重）（示例）。" },
              ],
            }
    else
      msg = {
        role: "ai",
        content: "生成前先确认本次范围：",
        blocks: [
          {
            kind: "confirm",
            fields: [
              { k: "标题", v: "治理周报 · 2026-10-15" },
              { k: "报告类型", v: "周报" },
              { k: "范围", v: "近7日 · 全区（含本会话问答口径）" },
              { k: "章节", v: "综合态势 · 事件发生 · 流程运行" },
              { k: "模板名称和版本", v: "街乡治理周报模板 · v2" },
            ],
          },
          { kind: "actions", items: ["确认生成"] },
          { kind: "note", text: "完成后只读预览，可下载 PDF 和 DOCX；正文不可在系统内改。" },
        ],
      }
    // 点击即提交：用户气泡 → 思考 → 执行步骤 → 输出完整答案（与手动提问同一流程）
    const specs: Record<string, { thinkDetail: string; acts: string[] }> = {
      list: {
        thinkDetail: "先明确口径：东华门街道、状态=待核查、不限发现日；按发现时间倒序取前 5 件，剩余留给「查看更多」。",
        acts: ["检索东华门待核查事件", "按发现时间倒序整理前 5 件"],
      },
      detail: {
        thinkDetail: "定位编号 E-20555 的工单与图片档案，核对发现时间、来源与当前状态。",
        acts: ["查询工单 E-20555", "关联抓拍图片与处理记录"],
      },
      pie: {
        thinkDetail: "口径：近7日 · 全区 · 按发现时间；按类型统计件数与占比，合计核对。",
        acts: ["检索近7日全区事件", "按类型统计件数与占比"],
      },
      trend: {
        thinkDetail: "口径：近7日 · 按发现时间归日；输出每日件数并观察工作日 / 周末差异。",
        acts: ["检索近7日每日新发现", "按发现时间归日并比对周末"],
      },
      space: {
        thinkDetail: "口径：近7日 · 类型=施工占道；按街道聚合排名，并核对各件是否有位置可落点。",
        acts: ["检索近7日施工占道", "按街道聚合排名并核对落点"],
      },
      report: {
        thinkDetail: "汇总本会话已确认的问答口径，套用街乡治理周报模板 v2，先与用户确认范围。",
        acts: ["汇总本会话口径", "按模板整理报告范围"],
      },
    }
    const s = specs[key] || specs.list
    setMsgs(dialogId, (prev) => [...prev, { role: "user", content: q }, { role: "status", content: "" }])
    runAgentFlow(dialogId, { thinkDetail: s.thinkDetail, acts: s.acts }, msg)
  }

  // ── 块内交互：行点详情 / 查看更多 / 确认生成（静态演示流） ──
  function handleBlockAction(dialogId: string, mi: number, action: string) {
    if (action.startsWith("open-detail:")) {
      const no = action.slice("open-detail:".length)
      setMsgs(dialogId, (prev) => [...prev, { role: "user", content: `看看编号 ${no} 的事件详情` }, { role: "ai", content: `${no} 的事件详情如下（示例）。`, blocks: wbDetailBlocks(no) }])
      return
    }
    if (action.startsWith("查看更多")) {
      setMsgs(dialogId, (prev) =>
        prev.map((m, idx) => {
          if (idx !== mi || !m.blocks) return m
          return {
            ...m,
            blocks: m.blocks.map((b) =>
              b.kind === "thumbList" && b.more
                ? { ...b, rows: [...b.rows, ...WB_LIST_MORE], more: undefined }
                : b
            ),
          }
        })
      )
      setWbToast("演示：已追加剩余 3 件（静态演示数据）")
      return
    }
    if (action === "确认生成") {
      const pdfId = "f-rp-" + Date.now()
      const docId = pdfId + "d"
      setMsgs(dialogId, (prev) => [...prev, { role: "status", content: "正在生成《治理周报 · 2026-10-15》" }])
      setTimeout(() => {
        setFiles((prev) => [
          { id: pdfId, name: "治理周报 · 2026-10-15.pdf", type: "PDF", version: "v1", size: "1.0MB", created: "10-15", dialogId, scope: "近7日 · 全区" },
          { id: docId, name: "治理周报 · 2026-10-15.docx", type: "DOCX", version: "v1", size: "0.5MB", created: "10-15", dialogId, scope: "近7日 · 全区" },
          ...prev,
        ])
        setMsgs(dialogId, (prev) => [
          ...prev.map((m) => (m.role === "status" && m.content.indexOf("正在生成《治理周报") === 0 ? { ...m, content: "《治理周报 · 2026-10-15》已生成（v1）" } : m)),
          {
            role: "ai",
            content: "《治理周报 · 2026-10-15》已生成（v1）。正文为只读预览，不可在系统内修改；可下载 PDF 或 DOCX，也可在文件记录查看。",
            blocks: [{ kind: "files", ids: [pdfId, docId] }],
          },
        ])
      }, 1500)
      return
    }
    setWbToast(`演示：「${action}」为静态演示交互`)
  }
  // 文件预览：对话右侧分栏打开（Trae 式三段面板）
  const [wbPreviewId, setWbPreviewId] = useState<string | null>(null)
  const [wbZoom, setWbZoom] = useState(1)
  const [wbWide, setWbWide] = useState(false)
  const [wbDlMenu, setWbDlMenu] = useState(false)
  const wbPreviewFile = files.find((f) => f.id === wbPreviewId) || null
  function openWbPreview(id: string) {
    setWbPreviewId(id)
    setWbZoom(1)
    setWbWide(false)
  }
  // 针对文件的追问：设置后输入框围绕该文件追问，右侧同步预览该文件；切换会话后自动清除
  const [wbFollowFileId, setWbFollowFileId] = useState<string | null>(null)
  const wbFollowFile = (wbFollowFileId && files.find((f) => f.id === wbFollowFileId)) || null
  function startWbFollowUp(fileId: string) {
    setWbFollowFileId(fileId)
    openWbPreview(fileId)
  }
  // 复杂模式开关：默认关闭（直接作答）；开启后深度思考 + 多步执行
  const [wbMode, setWbMode] = useState<"simple" | "complex">("simple")
  // 业务问答 → 整理为报告：确认页（标题 / 纳入轮次 / 意图）
  const [exportConfirm, setExportConfirm] = useState<{
    title: string
    questions: string[]
    checked: number[]
    useTemplate: boolean
  } | null>(null)
  // 文件生成进度（演示压缩为几秒）
  const [gen, setGen] = useState<{
    dialogId: string
    title: string
    fileId: string
    pct: number
    template: boolean
  } | null>(null)

  const activeConv = conversations[activeDialogId] || []
  const activeFile =
    (activeDialog?.fileId && files.find((f) => f.id === activeDialog.fileId)) ||
    null
  const qaQuestionCount = activeConv.filter((m) => m.role === "user").length

  // 切换会话后清除文件追问上下文（追问只属于发起它的那个会话）
  useEffect(() => {
    setWbFollowFileId(null)
  }, [activeDialogId])

  function setMsgs(dialogId: string, fn: (prev: WbMsg[]) => WbMsg[]) {
    setConversations((prev) => ({ ...prev, [dialogId]: fn(prev[dialogId] || []) }))
  }

  function replaceLastStatus(
    dialogId: string,
    msg: WbMsg
  ) {
    setMsgs(dialogId, (prev) => {
      const next = [...prev]
      const si = next.map((m) => m.role).lastIndexOf("status")
      if (si >= 0) next[si] = msg
      return next
    })
  }

  /** 回复流程（思考 → 执行 → 输出）：把最后一条 status 变为带步骤的 AI 消息，
   * 按节奏推进步骤，全部完成后用 final 消息替换。参考 Trae 回复的流程感。 */
  function runAgentFlow(
    dialogId: string,
    spec: { think?: string; thinkDetail?: string; acts: string[] },
    final: WbMsg
  ) {
    const thinkLabel = spec.think || "深度思考中…"
    // 初始：status → AI 空消息 + 思考进行中
    setMsgs(dialogId, (prev) => {
      const next = [...prev]
      const si = next.map((m) => m.role).lastIndexOf("status")
      const seed: WbMsg = {
        role: "ai",
        content: "",
        steps: [{ kind: "think", label: thinkLabel, done: false }],
      }
      if (si >= 0) next[si] = seed
      else next.push(seed)
      return next
    })
    let t = 900
    const markStep = (idx: number, patch: Partial<WbStep>) => {
      setMsgs(dialogId, (prev) => {
        const next = [...prev]
        const mi = next.map((m) => m.role === "ai" && m.steps && m.content === "").lastIndexOf(true)
        if (mi < 0) return next
        const msg = next[mi]
        if (!msg.steps || !msg.steps[idx]) return next
        const steps = msg.steps.map((s, i) => (i === idx ? { ...s, ...patch } : s))
        next[mi] = { ...msg, steps }
        return next
      })
    }
    const schedule = (fn: () => void) => {
      const delay = t
      t += 850 + Math.random() * 250
      setTimeout(fn, delay)
    }
    schedule(() => {
      // 思考完成 → 第一个执行步骤开始（完成标记按模式区分：深度思考 / 思考）
      markStep(0, {
        done: true,
        label: thinkLabel.includes("深度") ? "已深度思考" : "已思考",
        detail: spec.thinkDetail,
      })
      if (spec.acts.length) {
        setMsgs(dialogId, (prev) => {
          const next = [...prev]
          const mi = next.map((m) => m.role === "ai" && m.steps && m.content === "").lastIndexOf(true)
          if (mi < 0) return next
          const msg = next[mi]
          next[mi] = { ...msg, steps: [...(msg.steps || []), { kind: "act", label: spec.acts[0], done: false }] }
          return next
        })
      }
    })
    spec.acts.forEach((_, i) => {
      schedule(() => {
        markStep(i + 1, { done: true })
        if (i + 1 < spec.acts.length) {
          setMsgs(dialogId, (prev) => {
            const next = [...prev]
            const mi = next.map((m) => m.role === "ai" && m.steps && m.content === "").lastIndexOf(true)
            if (mi < 0) return next
            const msg = next[mi]
            next[mi] = { ...msg, steps: [...(msg.steps || []), { kind: "act", label: spec.acts[i + 1], done: false }] }
            return next
          })
        }
      })
    })
    // 全部完成后输出正文：步骤收起保留在回复顶部（参考 Trae 完成后的可展开痕迹）
    setTimeout(() => {
      setMsgs(dialogId, (prev) => {
        const next = [...prev]
        const mi = next.map((m) => m.role === "ai" && m.steps && m.content === "").lastIndexOf(true)
        if (mi >= 0) {
          const doneSteps = (next[mi].steps || []).map((s) => ({ ...s, done: true, open: false }))
          next[mi] = { ...final, steps: doneSteps.length ? doneSteps : final.steps }
        } else {
          const si = next.map((m) => m.role).lastIndexOf("status")
          if (si >= 0) next[si] = final
          else next.push(final)
        }
        return next
      })
    }, t + 250)
  }

  /** 切换思考摘要展开态 */
  function toggleStepOpen(dialogId: string, msgIndex: number, stepIndex: number) {
    setMsgs(dialogId, (prev) => {
      const next = [...prev]
      const msg = next[msgIndex]
      if (!msg?.steps || !msg.steps[stepIndex]) return next
      const steps = msg.steps.map((s, i) => (i === stepIndex ? { ...s, open: !s.open } : s))
      next[msgIndex] = { ...msg, steps }
      return next
    })
  }

  function bumpVersion(fileId: string): string {
    let nv = "v1"
    setFiles((prev) =>
      prev.map((f) => {
        if (f.id !== fileId) return f
        const num = parseInt((f.version || "v1").replace("v", ""), 10) + 1
        nv = `v${num}`
        return { ...f, version: nv, created: "08-31" }
      })
    )
    return nv
  }

  // 生成进度推进；到 100% 后回写结果消息
  useEffect(() => {
    if (!gen) return
    if (gen.pct >= 100) {
      const g = gen
      setGen(null)
      replaceLastStatus(g.dialogId, {
        role: "ai",
        content: g.template
          ? `《${g.title}》已生成，已按模板补全未问过的章节。文件已保存至文件记录，可继续围绕这份报告追问。`
          : `《${g.title}》已生成，内容边界等于所选问答轮次，未补查新数据。文件已保存至文件记录，可继续围绕这份报告追问。`,
        fileCard: { fileId: g.fileId },
      })
      return
    }
    const t = setTimeout(() => {
      setGen((cur) =>
        cur ? { ...cur, pct: Math.min(100, cur.pct + 7 + Math.random() * 9) } : cur
      )
    }, 260)
    return () => clearTimeout(t)
  }, [gen])

  const QA_ANSWERS = [
    "按当前口径查询完成。\n\n• 暴露垃圾类环比 +18%，为本周上升最快\n• 朝阳门、东四、北新桥合计占比 52%\n\n数据范围：近7日 · 全区 · 全部类型。",
    "按当前口径：闭环率 85%，平均处置时长 2.4h，较上周下降 0.3h。\n\n口径说明：闭环率 = 已结案 / (发现 - 无效)。",
    "已按当前口径统计：待立案 5 件、待处置 12 件、待核查 3 件。\n\n如需趋势对比，可继续追问环比变化。",
  ]

  function sendQA(dialogId: string, text: string) {
    setMsgs(dialogId, (prev) => [
      ...prev,
      { role: "user", content: text },
      { role: "status", content: "" },
    ])
    // 本期边界：对话不做改状态 / 派发类业务操作，统一说明
    const isOp = text.includes("派发") || text.includes("激活") || text.includes("改状态") || text.includes("操作")
    const askGridOrLane = wbTier !== "grid" && /网格|街巷|胡同/.test(text)
    const askSubAreaInFlat = wbTier === "flat" && /街道|片区|乡镇/.test(text)
    const ans = isOp
      ? "本期不能在对话里改事件状态或派发。"
      : (askGridOrLane || askSubAreaInFlat)
        ? wbTier === "flat"
          ? `当前空间（${wbRootName}）采用「全景区直管 + 职能部门分工」模式，未划分地理片区、责任网格与街巷。\n\n已为您自动切换为真实可用维度汇总：\n• 高频告警相机 Top 3：祇园寺入口-01 相机（19起）、化城广场东侧-02 相机（15起）、百岁宫索道下站-03 相机（12起）\n• 职能承办部门分布：环卫保洁部（48%）、旅游秩序部（32%）、工程设施部（20%）`
          : `当前空间（${wbRootName}）相机绑定行政区划最小粒度至「${wbUnitTerm}」，未接入责任网格与街巷图层。\n\n已为您按「${wbUnitTerm} + 高频告警相机」汇总：\n• 高发${wbUnitTerm}：秣陵${wbUnitTerm}（42%）、东山${wbUnitTerm}（36%）、麒麟${wbUnitTerm}（22%）\n• 高频告警相机：双龙大道-北-08 相机（24起）、金箔路-南-03 相机（19起）`
        : QA_ANSWERS[wbQaSeq++ % QA_ANSWERS.length]
    runAgentFlow(
      dialogId,
      isOp
        ? {
            think: "深度思考中…",
            thinkDetail: "识别到改状态 / 派发类意图；本期对话不执行业务操作，仅返回能力边界说明。",
            acts: ["识别业务操作意图", "按本期边界返回说明"],
          }
        : wbMode === "simple"
        ? {
            // 简单模式：跳过深度思考与多步执行，直接作答
            think: "思考中…",
            thinkDetail: "快速定位问题口径，直接检索并作答。",
            acts: ["生成回答"],
          }
        : {
            think: "深度思考中…",
            thinkDetail: "解析问题口径，定位需要的时间窗、空间范围与事件类型，规划查询与计算步骤。",
            acts: ["检索 近7日 · 全区 · 全部类型数据", "按当前口径计算并比对环比"],
          },
      {
        role: "ai",
        content: ans,
      }
    )
  }

  function deriveReportTitle(text: string): string {
    // 输入里带明确主题词（如「上周东城治理周报」「暴露垃圾专题报告」）时，
    // 去掉「生成/请/帮我」等指令前缀后直接用作报告标题，保住范围与时间段
    const stripped = text.replace(/^[请帮我]*帮我?生成|生成$|^请|^帮我/g, "").trim()
    if (stripped.length >= 4 && /报告|周报|月报|汇报|成稿/.test(stripped)) return stripped
    if (text.includes("暴露")) return "暴露垃圾专题报告"
    if (text.includes("周报")) return "治理周报"
    if (text.includes("月报")) return "治理月报"
    if (text.includes("专题")) return "专题分析报告"
    if (text.includes("汇报")) return "汇报材料"
    return "治理分析报告"
  }

  function sendReport(dialogId: string, text: string) {
    // 范围外：引导跳转，不在本条硬答
    if (/另一份|第二份|换个专题|新的专题|无关/.test(text)) {
      setMsgs(dialogId, (prev) => [
        ...prev,
        { role: "user", content: text },
        {
          role: "ai",
          content: "当前报告未覆盖该范围。可前往业务问答，或按此问题新开一份成稿。",
          suggestions: [
            { kind: "goQA", text: "前往业务问答" },
            { kind: "newReport", text: "新开一份成稿" },
          ],
        },
      ])
      return
    }
    const isGen = /生成|写一|出一|周报|月报|汇报/.test(text)
    if (isGen) {
      const title = deriveReportTitle(text)
      const fileId = `f-${Date.now()}`
      setFiles((prev) => [
        { id: fileId, name: `${title}.pdf`, type: "PDF", version: "v1", size: "1.1MB", created: "08-31", dialogId, scope: "近7日 · 全区" },
        ...prev,
      ])
      setDialogs((prev) =>
        prev.map((d) => (d.id === dialogId ? { ...d, fileId } : d))
      )
      setMsgs(dialogId, (prev) => [
        ...prev,
        { role: "user", content: text },
        { role: "status", content: "" },
      ])
      setGen({ dialogId, title, fileId, pct: 0, template: false })
      runAgentFlow(
        dialogId,
        wbMode === "simple"
          ? {
              // 简单模式：压缩为单步生成
              think: "思考中…",
              thinkDetail: `按《${title}》常用结构直接组织正文并生成文件。`,
              acts: ["套用模板生成报告文件"],
            }
          : {
              think: "深度思考中…",
              thinkDetail: `确定《${title}》的章节结构（综合态势 / 事件发生 / 流程运行），规划各章所需数据与口径。`,
              acts: [
                "汇总综合态势：发现、存续、严重件",
                "汇总事件发生与流程运行数据",
                "套用报告模板渲染版式并生成文件",
              ],
            },
        {
          role: "ai",
          content:
            wbTier === "flat"
              ? `《${title}》已生成（全景区无片区/无网格适配模板）。\n\n主要发现：\n• 本周全景区发现事件 62 件，闭环率 91.9%，平均处置时长 1.8h\n• 高频告警相机集中于祇园寺入口-01（19起）、化城广场东侧-02（15起）、百岁宫索道下站-03（12起）\n• 职能部门承接：环卫保洁部 30 件、旅游秩序部 20 件、工程设施部 12 件\n\n文件已保存，可点击下方卡片预览。`
              : wbTier === "subarea"
                ? `《${title}》已生成（行政${wbUnitTerm}+采集相机适配模板）。\n\n主要发现：\n• 本周全区发现事件 138 件，闭环率 89.1%，平均处置时长 2.1h\n• 高发${wbUnitTerm}为秣陵${wbUnitTerm}、东山${wbUnitTerm}；高频告警相机为双龙大道-北-08、金箔路-南-03\n\n文件已保存，可点击下方卡片预览。`
                : `《${title}》已生成。\n\n主要发现：\n• 本周发现事件 312 件，较上周增加 12%\n• 闭环 265 件，闭环率 85%，处置时长 2.4h\n• 朝阳门、东直门街道为高发区域\n\n文件已保存，可点击下方卡片预览。`,
          fileCard: { fileId },
        }
      )
      return
    }
    // 范围内追问：默认先回答、不改稿
    setMsgs(dialogId, (prev) => [
      ...prev,
      { role: "user", content: text },
      { role: "status", content: "" },
    ])
    const ans = /怎么来|来源|口径|解释/.test(text)
      ? "该数来自本报告第 2 节：本周发现事件 312 件，口径为「网格巡查 + AI 识别 + 市民上报」去重后的有效事件。"
      : /环比|同比|为啥|为什么|趋势|多少/.test(text)
      ? "环比 +12%：本周 312 件 vs 上周 279 件。主要增量来自暴露垃圾（+18%）与店外经营（+9%）。"
      : "围绕当前报告：闭环率 85%，处置时长 2.4h，朝阳门、东直门为高发区域。"
    runAgentFlow(
      dialogId,
      wbMode === "simple"
        ? {
            // 简单模式：直接按报告口径作答
            think: "思考中…",
            thinkDetail: "按当前报告口径直接检索并作答。",
            acts: ["生成回答"],
          }
        : {
            think: "深度思考中…",
            thinkDetail: "在当前报告的口径与数据边界内定位该问题，不引入报告外的新数据。",
            acts: ["定位报告对应章节", "按报告口径复核数据"],
          },
      {
        role: "ai",
        content: ans,
        suggestions: [{ kind: "writeIn", text: "是否将这段分析写入本报告？" }],
      }
    )
  }

  // 针对文件追问：围绕该文件内容作答（示例口径），不改动文件本身
  function sendFollowUp(dialogId: string, fileId: string, text: string) {
    const f = files.find((x) => x.id === fileId)
    const name = f?.name ?? "该文件"
    setMsgs(dialogId, (prev) => [
      ...prev,
      { role: "user", content: text },
      { role: "status", content: "" },
    ])
    runAgentFlow(
      dialogId,
      wbMode === "simple"
        ? {
            // 简单模式：直接按文件内容作答
            think: "思考中…",
            thinkDetail: `快速读取《${name}》要点，直接作答。`,
            acts: ["生成回答"],
          }
        : {
            think: "深度思考中…",
            thinkDetail: `定位《${name}》的内容结构与数据口径，围绕文件本身作答，不引入文件外新数据。`,
            acts: [`读取《${name}》内容`, "围绕文件内容生成回答"],
          },
      {
        role: "ai",
        content: `围绕《${name}》回答：\n\n• 核心结论：本周发现事件 312 件，闭环 265 件，闭环率 85%，处置时长 2.4h\n• 数据口径：${f?.scope || "近7日 · 全区"} · 网格巡查 + AI 识别 + 市民上报（去重）\n• 高发区域：朝阳门、东直门街道\n\n以上为围绕该文件的示例回答（演示数据）。可继续追问，或点击右侧文件对照查看。`,
      }
    )
  }

  function sendMessage() {
    if (!chatInput.trim() || !activeDialog || gen) return
    const text = chatInput.trim()
    setChatInput("")
    if (wbFollowFileId) {
      // 追问模式：输入内容围绕指定文件作答
      sendFollowUp(activeDialog.id, wbFollowFileId, text)
      return
    }
    if (activeDialog.type === "qa") sendQA(activeDialog.id, text)
    else sendReport(activeDialog.id, text)
  }

  // 范围内追问后：写入本报告（出新版本）
  function applyWriteIn(dialogId: string, key: string) {
    if (wbConsumed.has(key) || gen) return
    wbConsumed.add(key)
    const d = dialogs.find((x) => x.id === dialogId)
    const file = files.find((f) => f.id === d?.fileId)
    if (!file || !d) return
    const nv = bumpVersion(file.id)
    setMsgs(dialogId, (prev) => [
      ...prev,
      { role: "status", content: "" },
    ])
    runAgentFlow(
      dialogId,
      {
        think: "深度思考中…",
        thinkDetail: "确认写入位置与现有章节结构的关系，避免重复或口径冲突。",
        acts: [`将分析写入《${d.title}》对应章节`, "更新报告文件版本"],
      },
      {
        role: "ai",
        content: `已写入本报告，文件更新至 ${nv}。`,
        fileCard: { fileId: file.id },
      }
    )
  }

  // 成稿 → 范围外问题：跳转业务问答（一次性拷贝意图，不共用上下文）
  function goQAFromReport() {
    const now = new Date()
    const pad = (n: number) => String(n).padStart(2, "0")
    const today = `${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
    const nowClock = `${today} ${pad(now.getHours())}:${pad(now.getMinutes())}`
    const exist = dialogs.find((d) => d.type === "qa" && d.title === `业务问答 · ${today}`)
    if (exist) {
      setActiveDialogId(exist.id)
      return
    }
    const id = `d-${Date.now()}`
    setDialogs((prev) => [
      { id, title: `业务问答 · ${today}`, time: nowClock, type: "qa" },
      ...prev,
    ])
    setConversations((prev) => ({
      ...prev,
      [id]: [
        {
          role: "ai",
          content:
            "已从成稿对话跳转。这里是业务问答，可按当前口径查询任意范围数据；与原成稿对话的上下文相互独立。",
        },
      ],
    }))
    setActiveDialogId(id)
  }

  // 新建对话：直接创建（默认统一问答入口，不再弹类型选择）
  function createDialog(type: WbDialogType = "qa") {
    const now = new Date()
    const pad = (n: number) => String(n).padStart(2, "0")
    const today = `${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
    const nowClock = `${today} ${pad(now.getHours())}:${pad(now.getMinutes())}`
    const id = `d-${Date.now()}`
    setDialogs((prev) => [
      {
        id,
        title: type === "qa" ? `业务问答 · ${today}` : `分析成稿 · ${today}`,
        time: nowClock,
        type,
      },
      ...prev,
    ])
    setConversations((prev) => ({
      ...prev,
      [id]: [
        {
          role: "ai",
          content: "您好，这里是业务问答。我会按当前口径直接给结论，通常几秒内回复。",
        },
      ],
    }))
    setActiveDialogId(id)
    setActiveTab("dialogs")
  }

  // 业务问答 → 整理为报告：打开确认页
  function openExportConfirm() {
    if (!activeDialog || activeDialog.type !== "qa" || !qaQuestionCount) return
    const questions = activeConv
      .filter((m) => m.role === "user")
      .map((m) => m.content)
    setExportConfirm({
      title: "分析摘要 · 问答纪要",
      questions,
      checked: questions.map((_, i) => i),
      useTemplate: false,
    })
  }

  // 确认后：新开一条分析成稿 + 新文件，原问答对话不变
  function confirmExport() {
    if (!exportConfirm) return
    const title = exportConfirm.title.trim() || "分析摘要 · 问答纪要"
    const now = new Date()
    const pad = (n: number) => String(n).padStart(2, "0")
    const today = `${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
    const nowClock = `${today} ${pad(now.getHours())}:${pad(now.getMinutes())}`
    const id = `d-${Date.now()}`
    const fileId = `f-${Date.now()}`
    setDialogs((prev) => [
      { id, title, time: nowClock, type: "report", fileId },
      ...prev,
    ])
    setFiles((prev) => [
      {
        id: fileId,
        name: `${title}.pdf`,
        type: "PDF",
        version: "v1",
        size: "0.9MB",
        created: today,
        dialogId: id,
        scope: exportConfirm.useTemplate
          ? `纳入 ${exportConfirm.checked.length} 轮问答 · 按模板补全`
          : `仅汇总 ${exportConfirm.checked.length} 轮问答 · 不新拉数`,
      },
      ...prev,
    ])
    setConversations((prev) => ({
      ...prev,
      [id]: [
        {
          role: "status",
          content: `正在生成《${title}》，约 2–3 分钟，完成后可在文件记录查看`,
        },
      ],
    }))
    setActiveDialogId(id)
    setActiveTab("dialogs")
    setExportConfirm(null)
    setGen({ dialogId: id, title, fileId, pct: 0, template: exportConfirm.useTemplate })
  }

  return (
    <div
      style={{
        height: "100%",
        display: "flex",
        flexDirection: "column",
        overflow: "hidden",
        backgroundColor: T.bg,
      }}
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          padding: "0 20px",
          height: 48,
          borderBottom: `1px solid ${T.border}`,
          backgroundColor: T.card,
          flexShrink: 0,
          boxShadow: T.shadow,
        }}
      >
        <span style={{ fontWeight: 600, fontSize: 15, color: T.text }}>
          AI 工作台
        </span>
        <WbHint
          down
          label="?"
          text="本页只回答事件 / 指标并生成只读报告；查询、查看更多、下载、追问都不改事件状态、责任人或派发。"
        />
        <WbHint
          down
          label="规则"
          text="本期要有：五类即时问答（摘要 + 结构化结果）+ 报告确认。本期不做：对话改状态 / 转交 / 派发 / 重新激活、任务中心真实调度、上传模板与改正文。"
        />
        <span
          style={{
            marginLeft: 10,
            fontSize: 11,
            color: T.textMuted,
            padding: "2px 7px",
            border: `1px solid ${T.border}`,
            borderRadius: 4,
          }}
        >
          账号权限内查询与成稿 · 不办理、不改状态、不派发 · 数字均为示例
        </span>
      </div>
      <div
        style={{
          flex: 1,
          display: "flex",
          overflow: "hidden",
          gap: 12,
          padding: 12,
          minHeight: 0,
        }}
      >
        <Card
          style={{
            width: 248,
            display: "flex",
            flexDirection: "column",
            overflow: "hidden",
            flexShrink: 0,
          }}
        >
          <div
            style={{
              display: "flex",
              borderBottom: `1px solid ${T.border}`,
              flexShrink: 0,
            }}
          >
            {[
              { id: "dialogs" as const, label: "对话记录" },
              { id: "files" as const, label: "文件记录" },
              { id: "tasks" as const, label: "任务中心" },
            ].map((tab) => (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id)}
                style={{
                  flex: 1,
                  padding: "10px 6px",
                  border: "none",
                  cursor: "pointer",
                  backgroundColor: "transparent",
                  fontSize: 11,
                  fontWeight: activeTab === tab.id ? 600 : 400,
                  color: activeTab === tab.id ? T.primary : T.textMuted,
                  borderBottom:
                    activeTab === tab.id
                      ? `2px solid ${T.primary}`
                      : "2px solid transparent",
                }}
              >
                {tab.label}
              </button>
            ))}
          </div>
          <div style={{ flex: 1, overflowY: "auto", padding: 8 }}>
            {activeTab === "dialogs" && (
              <>
                <button
                  onClick={() => createDialog("qa")}
                  style={{
                    width: "100%",
                    marginBottom: 8,
                    padding: "8px 10px",
                    background: `linear-gradient(135deg, ${T.primary} 0%, #5A8BFF 100%)`,
                    border: "none",
                    borderRadius: 8,
                    color: "#fff",
                    fontSize: 12,
                    fontWeight: 600,
                    cursor: "pointer",
                    boxShadow: "0 4px 12px rgba(50,109,255,0.25)",
                  }}
                >
                  + 新建对话
                </button>
                {dialogs.map((d) => (
                  <div
                    key={d.id}
                    onClick={() => setActiveDialogId(d.id)}
                    style={{
                      padding: "9px 10px",
                      marginBottom: 3,
                      borderRadius: 8,
                      cursor: "pointer",
                      backgroundColor:
                        activeDialogId === d.id
                          ? "rgba(50,109,255,0.06)"
                          : "transparent",
                      border: `1px solid ${
                        activeDialogId === d.id
                          ? "rgba(50,109,255,0.2)"
                          : "transparent"
                      }`,
                      transition: "all 0.15s ease",
                    }}
                  >
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: 5,
                        marginBottom: 2,
                      }}
                    >
                      <span
                        style={{
                          fontSize: 12,
                          fontWeight: 500,
                          color: T.text,
                          flex: 1,
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                          whiteSpace: "nowrap",
                        }}
                      >
                        {d.title}
                      </span>
                      {d.fileId && (
                        <span
                          style={{
                            fontSize: 9,
                            backgroundColor: "rgba(50,109,255,0.1)",
                            color: T.primary,
                            padding: "1px 4px",
                            borderRadius: 4,
                            flexShrink: 0,
                          }}
                        >
                          文件
                        </span>
                      )}
                    </div>
                    <div style={{ fontSize: 10, color: T.textMuted }}>
                      {d.time}
                    </div>
                  </div>
                ))}
              </>
            )}
            {activeTab === "files" &&
              files.map((f) => (
                <div
                  key={f.id}
                  onClick={() => {
                    // 选中文件记录：右侧预览该文件；有来源会话时中间对话同步切换为该会话
                    openWbPreview(f.id)
                    if (f.dialogId) setActiveDialogId(f.dialogId)
                  }}
                  title={f.dialogId ? "点击查看：中间=来源会话，右侧=文件预览" : "点击预览文件"}
                  style={{
                    padding: "9px 10px",
                    marginBottom: 5,
                    borderRadius: 8,
                    border:
                      wbPreviewId === f.id
                        ? "1px solid rgba(50,109,255,0.55)"
                        : `1px solid ${T.border}`,
                    boxShadow:
                      wbPreviewId === f.id
                        ? "0 0 0 1px rgba(50,109,255,0.25)"
                        : "none",
                    cursor: "pointer",
                    backgroundColor: "var(--chip-bg)",
                  }}
                >
                  <div
                    style={{
                      fontSize: 11,
                      fontWeight: 500,
                      color: T.text,
                      marginBottom: 2,
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                      whiteSpace: "nowrap",
                    }}
                  >
                    {f.name}
                  </div>
                  <div style={{ fontSize: 10, color: T.textMuted }}>
                    {f.type} · {f.version} · {f.size} · {f.created}
                  </div>
                  {f.scope && (
                    <div style={{ fontSize: 10, color: T.textMuted, marginTop: 1 }}>
                      数据范围：{f.scope}
                    </div>
                  )}
                  {f.dialogId && (
                    <button
                      onClick={(e) => {
                        e.stopPropagation()
                        setActiveDialogId(f.dialogId!)
                        setActiveTab("dialogs")
                        openWbPreview(f.id)
                      }}
                      style={{
                        marginTop: 5,
                        fontSize: 10,
                        color: T.primary,
                        backgroundColor: "rgba(50,109,255,0.08)",
                        border: "none",
                        padding: "3px 8px",
                        borderRadius: 5,
                        cursor: "pointer",
                        fontWeight: 600,
                      }}
                    >
                      来源对话 →
                    </button>
                  )}
                </div>
              ))}
            {activeTab === "tasks" && (
              <div
                style={{
                  fontSize: 10,
                  color: T.textMuted,
                  padding: "2px 4px 8px",
                  lineHeight: 1.5,
                }}
              >
                定时周报、指标监控属于调度任务：本期不在此调度（示意），不做可执行的定时 / 条件任务。
              </div>
            )}
            {activeTab === "tasks" &&
              wbTasks.map((t) => (
                <div
                  key={t.id}
                  style={{
                    padding: "9px 10px",
                    marginBottom: 5,
                    borderRadius: 6,
                    border: `1px solid ${T.border}`,
                  }}
                >
                  <div style={{ marginBottom: 4 }}>
                    <span
                      style={{
                        fontSize: 9,
                        padding: "1px 5px",
                        borderRadius: 3,
                        backgroundColor:
                          t.status === "已触发"
                            ? "rgba(255,122,66,0.1)"
                            : "rgba(53,185,133,0.08)",
                        color: t.status === "已触发" ? T.amber : T.green,
                      }}
                    >
                      {t.status}
                    </span>
                  </div>
                  <div
                    style={{
                      fontSize: 12,
                      fontWeight: 500,
                      color: T.text,
                      marginBottom: 3,
                    }}
                  >
                    {t.title}
                  </div>
                  <div style={{ fontSize: 10, color: T.textMuted }}>
                    {t.schedule}
                  </div>
                </div>
              ))}
          </div>
        </Card>
        <Card
          style={{
            flex: 1,
            display: "flex",
            flexDirection: "column",
            overflow: "hidden",
          }}
        >
          {activeDialog && (
            <div
              style={{
                padding: "10px 16px",
                borderBottom: `1px solid ${T.border}`,
                backgroundColor: T.card2,
                flexShrink: 0,
                display: "flex",
                alignItems: "center",
                gap: 8,
              }}
            >
              <div style={{ flex: 1, minWidth: 0 }}>
                <div
                  style={{
                    fontSize: 13,
                    fontWeight: 600,
                    color: T.text,
                    display: "flex",
                    alignItems: "center",
                    gap: 6,
                  }}
                >
                  <span
                    style={{
                      fontSize: 10,
                      backgroundColor: WB_TYPE_META[activeDialog.type].bg,
                      color: WB_TYPE_META[activeDialog.type].color,
                      padding: "1px 7px",
                      borderRadius: 5,
                      fontWeight: 700,
                      flexShrink: 0,
                    }}
                  >
                    {WB_TYPE_META[activeDialog.type].label}
                  </span>
                  <span
                    style={{
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                      whiteSpace: "nowrap",
                    }}
                  >
                    {activeDialog.title}
                  </span>
                </div>
                <div style={{ fontSize: 10, color: T.textMuted, marginTop: 1 }}>
                  城运AI · {activeDialog.time} ·{" "}
                  {activeDialog.type === "qa"
                    ? "摘要 + 查询结果 · 可继续问"
                    : activeFile
                    ? `围绕当前报告 · 先答不改稿 · ${activeFile.name.replace(/\.pdf$/i, "")} · ${activeFile.version}`
                    : "围绕当前报告 · 先答不改稿"}
                </div>
              </div>
              {activeDialog.type === "qa" ? (
                <button
                  onClick={openExportConfirm}
                  disabled={!qaQuestionCount}
                  style={{
                    fontSize: 11,
                    fontWeight: 600,
                    color: qaQuestionCount ? T.primary : T.textMuted,
                    backgroundColor: qaQuestionCount
                      ? "rgba(50,109,255,0.08)"
                      : "rgba(110,129,151,0.08)",
                    border: "none",
                    padding: "5px 10px",
                    borderRadius: 7,
                    cursor: qaQuestionCount ? "pointer" : "default",
                    flexShrink: 0,
                  }}
                >
                  整理为报告
                </button>
              ) : activeFile ? (
                <button
                  onClick={() => setActiveTab("files")}
                  style={{
                    fontSize: 10,
                    color: T.primary,
                    backgroundColor: "rgba(50,109,255,0.08)",
                    border: "none",
                    padding: "4px 9px",
                    borderRadius: 7,
                    cursor: "pointer",
                    fontWeight: 600,
                    flexShrink: 0,
                    maxWidth: 200,
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    whiteSpace: "nowrap",
                  }}
                >
                  当前报告 · {activeFile.name} · {activeFile.version}
                </button>
              ) : null}
            </div>
          )}
          {/* 本页规则：固定在对话区顶部，不随消息滚动 */}
          <div
            style={{
              margin: "10px 16px 0",
              flexShrink: 0,
              border: `1px solid ${T.border}`,
              borderRadius: 9,
              backgroundColor: "var(--row-bg)",
              overflow: "hidden",
            }}
          >
            <button
              onClick={() => setWbRulesOpen(!wbRulesOpen)}
              style={{
                width: "100%",
                display: "flex",
                alignItems: "center",
                gap: 8,
                padding: "7px 12px",
                background: "none",
                border: "none",
                cursor: "pointer",
                fontSize: 11,
                fontWeight: 600,
                color: T.text,
              }}
            >
              <span style={{ color: T.primary }}>{wbRulesOpen ? "▾" : "▸"}</span>
              本页规则
              <span style={{ fontSize: 10, color: T.textMuted, fontWeight: 400 }}>
                只查询与成稿，不办理 · 数字均为示例
              </span>
            </button>
            {wbRulesOpen && (
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "1fr 1fr",
                  gap: 12,
                  padding: "4px 12px 10px",
                  borderTop: `1px solid ${T.border}`,
                }}
              >
                <div>
                  <div style={{ fontSize: 10.5, fontWeight: 700, color: T.green, margin: "6px 0 4px" }}>本期要有</div>
                  {[
                    "历史会话可找回；新建不带上一条条件",
                    "五类问答：摘要 + 结构化结果（列表缩略图 / 详情多图 / 饼环图 / 曲线 / 空间排行）",
                    "推荐问题点击即提交；有答案后才出现「整理成周报」",
                    "报告：生成前确认 → 只读预览 → PDF 与 DOCX 同版本",
                  ].map((s) => (
                    <div key={s} style={{ fontSize: 10.5, color: T.textSub, lineHeight: 1.7, display: "flex", gap: 5 }}>
                      <span style={{ color: T.green }}>·</span>
                      <span>{s}</span>
                    </div>
                  ))}
                </div>
                <div>
                  <div style={{ fontSize: 10.5, fontWeight: 700, color: T.amber, margin: "6px 0 4px" }}>本期不要</div>
                  {[
                    "对话改状态、转交、派发、重新激活",
                    "任务中心真实调度 / 定时与条件任务",
                    "上传模板、生成后改正文、PPT",
                    "AI 查档 / 大屏 AI 解读 / 实时治理跟办入口",
                  ].map((s) => (
                    <div key={s} style={{ fontSize: 10.5, color: T.textSub, lineHeight: 1.7, display: "flex", gap: 5 }}>
                      <span style={{ color: T.amber }}>·</span>
                      <span>{s}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
          <div ref={msgsBoxRef} style={{ flex: 1, overflowY: "auto", padding: 16 }}>
            {!activeConv.some((m) => m.role === "user") && (
              <div
                style={{
                  textAlign: "center",
                  color: T.textMuted,
                  fontSize: 12,
                  marginTop: 40,
                  lineHeight: 1.9,
                  maxWidth: 560,
                  marginLeft: "auto",
                  marginRight: "auto",
                }}
              >
                {activeDialog?.type === "report"
                  ? "这是一条分析成稿对话。描述要生成的报告，或围绕当前报告追问。"
                  : "这是一条业务问答对话。点击下方推荐问题直接提问，或输入你的问题。"}
              </div>
            )}
            {activeConv.map((msg, i) => {
              const lastStatusIdx = activeConv.map((m) => m.role).lastIndexOf("status")
              const showProgress =
                msg.role === "status" &&
                i === lastStatusIdx &&
                gen &&
                gen.dialogId === activeDialogId
              return (
                <div
                  key={i}
                  style={{
                    display: "flex",
                    gap: 10,
                    marginBottom: 14,
                    flexDirection: msg.role === "user" ? "row-reverse" : "row",
                    alignItems:
                      msg.role === "status" ? "center" : "flex-start",
                  }}
                >
                  {msg.role === "ai" && (
                    <div
                      style={{
                        width: 28,
                        height: 28,
                        borderRadius: "50%",
                        background: `linear-gradient(135deg,${T.primary},${T.accent})`,
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        flexShrink: 0,
                      }}
                    >
                      <svg
                        width="12"
                        height="12"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="white"
                        strokeWidth="2"
                      >
                        <path d="M12 2L2 7l10 5 10-5-10-5zM2 17l10 5 10-5M2 12l10 5 10-5" />
                      </svg>
                    </div>
                  )}
                  {msg.role === "status" ? (
                    <div
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 8,
                        padding: "8px 14px",
                        backgroundColor: "rgba(50,109,255,0.06)",
                        border: "1px solid rgba(50,109,255,0.15)",
                        borderRadius: 20,
                        margin: "0 auto",
                      }}
                    >
                      <svg
                        width="13"
                        height="13"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke={T.primary}
                        strokeWidth="2.5"
                        style={{ animation: "wb-spin 1s linear infinite" }}
                      >
                        <path d="M21 12a9 9 0 1 1-6.219-8.56" />
                      </svg>
                      <span style={{ fontSize: 11, color: T.primary, fontWeight: 500 }}>
                        {msg.content}
                      </span>
                      {showProgress && (
                        <span
                          style={{
                            fontSize: 10,
                            fontFamily: T.mono,
                            color: T.primary,
                            fontWeight: 700,
                            minWidth: 30,
                            textAlign: "right",
                          }}
                        >
                          {Math.round(gen!.pct)}%
                        </span>
                      )}
                    </div>
                  ) : (
                    <div
                      style={{
                        maxWidth: msg.role === "user" ? "75%" : "92%",
                        display: "flex",
                        flexDirection: "column",
                        gap: 8,
                        alignItems:
                          msg.role === "user" ? "flex-end" : "flex-start",
                      }}
                    >
                      <div
                        style={{
                          padding:
                            msg.role === "user" ? "10px 13px" : "2px 2px 2px 0",
                          borderRadius: msg.role === "user" ? 10 : 0,
                          backgroundColor:
                            msg.role === "user" ? T.primary : "transparent",
                          border: "none",
                          fontSize: 12,
                          color: msg.role === "user" ? T.cardSolid : T.text,
                          lineHeight: 1.6,
                          whiteSpace: "pre-wrap",
                          boxShadow:
                            msg.role === "user"
                              ? "0 3px 10px rgba(50,109,255,0.2)"
                              : "none",
                        }}
                      >
                        {/* 回复流程：思考 → 执行 → 输出（正文在步骤之后出现） */}
                        {msg.steps && msg.steps.length > 0 && (
                          <div
                            style={{
                              display: "flex",
                              flexDirection: "column",
                              gap: 5,
                              marginBottom: msg.content ? 8 : 0,
                            }}
                          >
                            {msg.steps.map((s, si) => (
                              <div key={si}>
                                <button
                                  type="button"
                                  onClick={
                                    s.kind === "think" && s.done && s.detail
                                      ? () => toggleStepOpen(activeDialogId!, conversations[activeDialogId!].indexOf(msg), si)
                                      : undefined
                                  }
                                  style={{
                                    display: "flex",
                                    alignItems: "center",
                                    gap: 7,
                                    padding: 0,
                                    border: "none",
                                    background: "none",
                                    cursor: s.kind === "think" && s.done && s.detail ? "pointer" : "default",
                                    fontSize: 11,
                                    color: s.done ? T.textMuted : T.primary,
                                    textAlign: "left",
                                    width: "100%",
                                  }}
                                >
                                  {s.kind === "think" ? (
                                    <span style={{ flexShrink: 0, fontSize: 12, animation: s.done ? "none" : "wb-think 1.1s ease-in-out infinite" }}>✦</span>
                                  ) : s.done ? (
                                    <span style={{ flexShrink: 0, color: T.green, fontSize: 11 }}>✓</span>
                                  ) : (
                                    <span
                                      style={{
                                        flexShrink: 0,
                                        width: 10,
                                        height: 10,
                                        borderRadius: "50%",
                                        border: `2px solid rgba(50,109,255,0.25)`,
                                        borderTopColor: T.primary,
                                        animation: "wb-spin 0.8s linear infinite",
                                      }}
                                    />
                                  )}
                                  <span style={{ fontWeight: s.done ? 400 : 600 }}>
                                    {s.label}
                                    {s.kind === "think" && s.done && !s.open && s.detail ? " ▸" : s.kind === "think" && s.open ? " ▾" : ""}
                                  </span>
                                </button>
                                {s.kind === "think" && s.open && s.detail && (
                                  <div
                                    style={{
                                      marginTop: 5,
                                      marginLeft: 19,
                                      padding: "7px 10px",
                                      fontSize: 10.5,
                                      color: T.textSub,
                                      lineHeight: 1.7,
                                      backgroundColor: "var(--chip-bg)",
                                      borderLeft: `2px solid rgba(50,109,255,0.35)`,
                                      borderRadius: 4,
                                    }}
                                  >
                                    {s.detail}
                                  </div>
                                )}
                              </div>
                            ))}
                          </div>
                        )}
                        {msg.content}
                        {msg.blocks && msg.blocks.length > 0 && (
                          <div style={{ display: "flex", flexDirection: "column", gap: 8, marginTop: msg.content ? 8 : 0, alignItems: "stretch" }}>
                            {msg.blocks.map((b, bi) => (
                              <WbBlockView
                                key={bi}
                                b={b}
                                files={files}
                                onPreview={openWbPreview}
                                onAction={(action) => handleBlockAction(activeDialogId!, conversations[activeDialogId!].indexOf(msg), action)}
                                onFollowUp={startWbFollowUp}
                              />
                            ))}
                          </div>
                        )}
                      </div>
                      {msg.fileCard &&
                        (() => {
                          const f = files.find(
                            (x) => x.id === msg.fileCard!.fileId
                          )
                          if (!f) return null
                          return (
                            <div
                              role="button"
                              tabIndex={0}
                              onClick={() => openWbPreview(f.id)}
                              onKeyDown={(e) => {
                                if (e.key === "Enter") openWbPreview(f.id)
                              }}
                              title="点击预览文件"
                              style={{
                                display: "flex",
                                alignItems: "center",
                                gap: 8,
                                padding: "8px 11px",
                                backgroundColor: "var(--glass-bg-strong)",
                                border: `1px solid ${T.border}`,
                                borderRadius: 9,
                                boxShadow: "0 2px 8px rgba(22,45,77,0.05)",
                                cursor: "pointer",
                                transition: "border-color .15s ease",
                              }}
                              onMouseEnter={(e) => {
                                ;(e.currentTarget as HTMLDivElement).style.borderColor = "rgba(50,109,255,0.45)"
                              }}
                              onMouseLeave={(e) => {
                                ;(e.currentTarget as HTMLDivElement).style.borderColor = T.border
                              }}
                            >
                              <span
                                style={{
                                  width: 26,
                                  height: 26,
                                  borderRadius: 6,
                                  background:
                                    "linear-gradient(135deg,#E45E58,#FF9A7B)",
                                  color: "#fff",
                                  fontSize: 8,
                                  fontWeight: 800,
                                  display: "flex",
                                  alignItems: "center",
                                  justifyContent: "center",
                                  flexShrink: 0,
                                }}
                              >
                                {f.type}
                              </span>
                              <div>
                                <div
                                  style={{
                                    fontSize: 11,
                                    fontWeight: 600,
                                    color: T.text,
                                  }}
                                >
                                  {f.name}
                                </div>
                                <div
                                  style={{
                                    fontSize: 9,
                                    color: T.textMuted,
                                  }}
                                >
                                  {f.version} · {f.size}
                                </div>
                              </div>
                              <button
                                onClick={(e) => {
                                  e.stopPropagation()
                                  startWbFollowUp(f.id)
                                }}
                                title={`针对《${f.name}》追问`}
                                style={{
                                  marginLeft: 2,
                                  display: "inline-flex",
                                  alignItems: "center",
                                  gap: 3,
                                  fontSize: 10,
                                  color: T.primary,
                                  backgroundColor: "transparent",
                                  border: "none",
                                  padding: "3px 6px",
                                  borderRadius: 5,
                                  cursor: "pointer",
                                  fontWeight: 500,
                                  flexShrink: 0,
                                  opacity: 0.85,
                                }}
                                onMouseEnter={(e) => {
                                  ;(e.currentTarget as HTMLButtonElement).style.backgroundColor = "rgba(50,109,255,0.10)"
                                }}
                                onMouseLeave={(e) => {
                                  ;(e.currentTarget as HTMLButtonElement).style.backgroundColor = "transparent"
                                }}
                              >
                                <svg
                                  width="11"
                                  height="11"
                                  viewBox="0 0 24 24"
                                  fill="none"
                                  stroke="currentColor"
                                  strokeWidth="2"
                                  strokeLinecap="round"
                                  strokeLinejoin="round"
                                >
                                  <path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z" />
                                </svg>
                                追问
                              </button>
                              <button
                                onClick={(e) => {
                                  e.stopPropagation()
                                  setActiveTab("files")
                                }}
                                style={{
                                  marginLeft: 4,
                                  fontSize: 10,
                                  color: T.primary,
                                  backgroundColor: "rgba(50,109,255,0.08)",
                                  border: "none",
                                  padding: "3px 8px",
                                  borderRadius: 5,
                                  cursor: "pointer",
                                  fontWeight: 600,
                                  flexShrink: 0,
                                }}
                              >
                                在文件记录查看
                              </button>
                            </div>
                          )
                        })()}
                      {msg.suggestions &&
                        msg.suggestions.length > 0 && (
                          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                            {msg.suggestions.map((s) => {
                              const key = `${activeDialogId}-${i}-${s.kind}`
                              if (s.kind === "writeIn" && wbConsumed.has(key))
                                return null
                              return (
                                <button
                                  key={s.kind}
                                  onClick={() => {
                                    if (!activeDialog) return
                                    if (s.kind === "writeIn")
                                      applyWriteIn(activeDialog.id, key)
                                    else if (s.kind === "goQA") goQAFromReport()
                                    else if (s.kind === "newReport")
                                      createDialog("report")
                                  }}
                                  style={{
                                    fontSize: 11,
                                    fontWeight: 600,
                                    color: T.primary,
                                    backgroundColor: "var(--chip-bg)",
                                    border: `1px solid rgba(50,109,255,0.35)`,
                                    padding: "4px 11px",
                                    borderRadius: 14,
                                    cursor: "pointer",
                                    boxShadow:
                                      "0 2px 6px rgba(50,109,255,0.08)",
                                  }}
                                >
                                  {s.text}
                                </button>
                              )
                            })}
                          </div>
                        )}
                    </div>
                  )}
                </div>
              )
            })}
          </div>
          <div
            style={{
              padding: "12px 16px",
              borderTop: `1px solid ${T.border}`,
              flexShrink: 0,
            }}
          >
            <div
              style={{
                display: wbFollowFile ? "none" : "flex",
                gap: 6,
                flexWrap: "wrap",
                marginBottom: 8,
              }}
            >
              {(activeDialog?.type === "report"
                ? [
                    wbTier === "flat" ? "生成本周景区治理周报" : `生成上周${wbRootName}治理周报`,
                    "生成垃圾满溢专题报告",
                    "这个数怎么来的？",
                    "环比变化是多少？",
                  ]
                : [
                    ...wbQaChips.map((c) => c.q),
                    ...(conversations[activeDialogId]?.some((m) => m.role === "ai" && m.blocks && m.blocks.length > 0)
                      ? [QA_CHIP_REPORT]
                      : []),
                  ]
              ).map((q) => {
                  const chip = wbQaChips.find((c) => c.q === q) || QA_CHIPS.find((c) => c.q === q)
                  return (
                  <button
                    key={q}
                    onClick={() => {
                      if (chip && activeDialogId) answerPreset(activeDialogId, chip.key)
                      else if (q === QA_CHIP_REPORT && activeDialogId) answerPreset(activeDialogId, "report")
                      else setChatInput(q)
                    }}
                    style={{
                      fontSize: 11,
                      color: T.textMuted,
                      border: `1px solid ${T.border}`,
                      backgroundColor: T.card2,
                      padding: "3px 8px",
                      borderRadius: 4,
                      cursor: "pointer",
                    }}
                  >
                    {q}
                  </button>
                  )
                })}
              <span style={{ alignSelf: "center" }}>
                <WbHint
                  label="?"
                  text="点击芯片 = 直接提交该问句并走出完整答案，不是只填输入框。空会话 5 条业务问；本会话已有答案后才出现「把上述内容整理成治理周报」。禁止「重新派发 / 重新激活」芯片。"
                />
              </span>
            </div>
            {/* 输入容器：追问上下文以内嵌引用 chip 形式置于输入框内部（对话内统一风格） */}
            <div
              style={{
                display: "flex",
                gap: 8,
                alignItems: "flex-end",
                padding: "7px 9px",
                backgroundColor: T.card2,
                border: wbFollowFile
                  ? "1px solid rgba(50,109,255,0.45)"
                  : `1px solid ${T.border}`,
                borderRadius: 8,
                transition: "border-color .15s ease",
              }}
            >
              <div
                style={{
                  flex: 1,
                  display: "flex",
                  flexDirection: "column",
                  gap: 6,
                  minWidth: 0,
                }}
              >
                {wbFollowFile && (
                  <div
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 6,
                      alignSelf: "flex-start",
                      padding: "2px 6px 2px 3px",
                      backgroundColor: "var(--glass-bg-strong)",
                      border: `1px solid ${T.border}`,
                      borderRadius: 6,
                      maxWidth: "100%",
                    }}
                  >
                    <span
                      style={{
                        width: 16,
                        height: 16,
                        borderRadius: 4,
                        background:
                          wbFollowFile.type === "PDF"
                            ? "linear-gradient(135deg,#E45E58,#FF9A7B)"
                            : "linear-gradient(135deg,#326DFF,#24D6D2)",
                        color: "#fff",
                        fontSize: 6,
                        fontWeight: 800,
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        flexShrink: 0,
                      }}
                    >
                      {wbFollowFile.type}
                    </span>
                    <span
                      style={{
                        fontSize: 10.5,
                        color: T.text,
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                      }}
                    >
                      {wbFollowFile.name}
                    </span>
                    <button
                      onClick={() => setWbFollowFileId(null)}
                      title="退出文件追问"
                      style={{
                        border: "none",
                        background: "none",
                        color: T.textMuted,
                        fontSize: 12,
                        lineHeight: 1,
                        cursor: "pointer",
                        padding: 0,
                        flexShrink: 0,
                      }}
                    >
                      ×
                    </button>
                  </div>
                )}
                <textarea
                  value={chatInput}
                  onChange={(e) => setChatInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.shiftKey) {
                      e.preventDefault()
                      sendMessage()
                    }
                  }}
                  placeholder={
                    wbFollowFile
                      ? `针对《${wbFollowFile.name}》追问…（Enter发送）`
                      : activeDialog?.type === "report"
                      ? "围绕当前报告追问…（Enter发送）"
                      : "按当前口径查询治理数据，直接给结论…（Enter发送）"
                  }
                  style={{
                    flex: 1,
                    padding: "2px 2px 0",
                    backgroundColor: "transparent",
                    border: "none",
                    outline: "none",
                    color: T.text,
                    fontSize: 12,
                    resize: "none",
                    height: 42,
                    fontFamily: "inherit",
                    lineHeight: 1.5,
                  }}
                />
                {/* 复杂模式开关：默认关闭（直接作答）；开启后深度思考 + 多步执行 */}
                <div style={{ display: "flex", alignItems: "center", gap: 2 }}>
                  <button
                    onClick={() => setWbMode((v) => (v === "simple" ? "complex" : "simple"))}
                    title={
                      wbMode === "complex"
                        ? "复杂模式已开启，点击关闭"
                        : "开启复杂模式：深度思考 + 多步执行，适合复杂分析与成稿"
                    }
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 4,
                      fontSize: 11,
                      fontWeight: 600,
                      color: wbMode === "complex" ? T.primary : T.textMuted,
                      backgroundColor:
                        wbMode === "complex" ? "rgba(50,109,255,0.08)" : "transparent",
                      border: "none",
                      padding: "2px 6px",
                      borderRadius: 6,
                      cursor: "pointer",
                      transition: "all .15s ease",
                    }}
                    onMouseEnter={(e) => {
                      ;(e.currentTarget as HTMLButtonElement).style.backgroundColor =
                        wbMode === "complex" ? "rgba(50,109,255,0.12)" : "rgba(22,45,77,0.05)"
                    }}
                    onMouseLeave={(e) => {
                      ;(e.currentTarget as HTMLButtonElement).style.backgroundColor =
                        wbMode === "complex" ? "rgba(50,109,255,0.08)" : "transparent"
                    }}
                  >
                    <svg
                      width="12"
                      height="12"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <path d="M12 3l2 5 5 2-5 2-2 5-2-5-5-2 5-2 2-5z" />
                      <path d="M19 15l.7 1.8 1.8.7-1.8.7L19 20l-.7-1.8-1.8-.7 1.8-.7L19 15z" />
                    </svg>
                    复杂模式
                    {wbMode === "complex" && (
                      <svg
                        width="11"
                        height="11"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2.6"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      >
                        <polyline points="20 6 9 17 4 12" />
                      </svg>
                    )}
                  </button>
                  <span style={{ fontSize: 9.5, color: T.textMuted }}>
                    {wbMode === "complex" ? "已开启" : "未开启"}
                  </span>
                </div>
              </div>
              <button
                onClick={sendMessage}
                style={{
                  width: 30,
                  height: 30,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  backgroundColor: T.primary,
                  color: T.cardSolid,
                  border: "none",
                  borderRadius: 7,
                  cursor: "pointer",
                  flexShrink: 0,
                }}
              >
                <svg
                  width="14"
                  height="14"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="white"
                  strokeWidth="2.5"
                >
                  <line x1="22" y1="2" x2="11" y2="13" />
                  <polygon points="22 2 15 22 11 13 2 9 22 2" />
                </svg>
              </button>
            </div>
          </div>
        </Card>
        {showOpPreview && (
          <Card
            style={{
              width: 290,
              display: "flex",
              flexDirection: "column",
              overflow: "hidden",
            }}
          >
            <div
              style={{
                padding: "11px 14px",
                borderBottom: `1px solid ${T.border}`,
                display: "flex",
                alignItems: "center",
                flexShrink: 0,
              }}
            >
              <span style={{ fontSize: 12, fontWeight: 600, color: T.amber }}>
                ⚠ 操作预检与确认
              </span>
              <button
                onClick={() => setShowOpPreview(false)}
                style={{
                  marginLeft: "auto",
                  background: "none",
                  border: "none",
                  cursor: "pointer",
                  color: T.textMuted,
                  fontSize: 14,
                }}
              >
                ×
              </button>
            </div>
            <div style={{ flex: 1, overflow: "auto", padding: 14 }}>
              <div
                style={{
                  fontSize: 12,
                  fontWeight: 500,
                  color: T.text,
                  marginBottom: 12,
                }}
              >
                重新激活事件 DC-2026-07082
              </div>
              {[
                {
                  label: "操作预检",
                  status: "通过",
                  detail: "事件已终态（已结案），具备重新激活条件",
                  ok: true,
                },
                {
                  label: "操作预览",
                  status: "待确认",
                  detail: "事件将从已结案进入待立案，历史终态记录保留",
                  ok: false,
                },
              ].map((step, i) => (
                <div
                  key={i}
                  style={{
                    marginBottom: 10,
                    padding: "10px 12px",
                    border: `1px solid ${T.border}`,
                    borderRadius: 7,
                  }}
                >
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: 8,
                      marginBottom: 4,
                    }}
                  >
                    <span
                      style={{ fontSize: 11, fontWeight: 600, color: T.text }}
                    >
                      {i + 1}. {step.label}
                    </span>
                    <span
                      style={{
                        fontSize: 10,
                        marginLeft: "auto",
                        padding: "1px 6px",
                        borderRadius: 3,
                        backgroundColor: step.ok
                          ? "rgba(53,185,133,0.08)"
                          : "rgba(255,122,66,0.08)",
                        color: step.ok ? T.green : T.amber,
                      }}
                    >
                      {step.status}
                    </span>
                  </div>
                  <div
                    style={{ fontSize: 11, color: T.textSub, lineHeight: 1.5 }}
                  >
                    {step.detail}
                  </div>
                </div>
              ))}
              <button
                style={{
                  width: "100%",
                  padding: 10,
                  backgroundColor: T.primary,
                  color: T.cardSolid,
                  border: "none",
                  borderRadius: 6,
                  cursor: "pointer",
                  fontSize: 13,
                  fontWeight: 600,
                  marginBottom: 8,
                }}
              >
                确认执行
              </button>
              <button
                onClick={() => setShowOpPreview(false)}
                style={{
                  width: "100%",
                  padding: 9,
                  backgroundColor: "transparent",
                  color: T.textMuted,
                  border: `1px solid ${T.border}`,
                  borderRadius: 6,
                  cursor: "pointer",
                  fontSize: 12,
                }}
              >
                取消
              </button>
            </div>
          </Card>
        )}
      {/* 文件预览：对话右侧分栏（Trae 式三段面板：顶栏工具 / 内容缩放 / 底部状态） */}
      {wbPreviewFile && (
        <Card
          style={{
            flexShrink: 0,
            width: wbWide ? 720 : 480,
            flex: "0 0 auto",
            display: "flex",
            flexDirection: "column",
            overflow: "hidden",
          }}
        >
          {/* 顶栏：文件标识 + 工具组（缩小 / 百分比 / 放大 / 面板宽档 / 下载 / 关闭） */}
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: 8,
              padding: "10px 12px",
              borderBottom: `1px solid ${T.border}`,
              backgroundColor: T.card2,
              flexShrink: 0,
            }}
          >
            <span
              style={{
                width: 24,
                height: 24,
                borderRadius: 6,
                background: wbPreviewFile.type === "Excel" ? "linear-gradient(135deg,#35B985,#7BD8A9)" : wbPreviewFile.type === "图片" ? "linear-gradient(135deg,#8B7CF6,#B8A9FF)" : "linear-gradient(135deg,#E45E58,#FF9A7B)",
                color: "#fff",
                fontSize: 8,
                fontWeight: 800,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                flexShrink: 0,
              }}
            >
              {wbPreviewFile.type}
            </span>
            <div style={{ minWidth: 0, flex: 1 }}>
              <div style={{ fontSize: 12, fontWeight: 700, color: T.text, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                {wbPreviewFile.name}
              </div>
              <div style={{ fontSize: 9, color: T.textMuted }}>
                {wbPreviewFile.version} · {wbPreviewFile.size}
              </div>
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 2, flexShrink: 0, border: `1px solid ${T.border}`, borderRadius: 7, padding: "1px 3px", backgroundColor: T.panelSolid }}>
              <button
                onClick={() => setWbZoom((z) => Math.max(0.6, Math.round((z - 0.1) * 10) / 10))}
                title="缩小"
                style={{ width: 24, height: 24, border: "none", background: "none", cursor: "pointer", color: wbZoom <= 0.6 ? T.textMuted : T.text, fontSize: 15, lineHeight: 1, borderRadius: 5 }}
              >
                −
              </button>
              <button
                onClick={() => setWbZoom(1)}
                title="重置缩放"
                style={{ minWidth: 40, height: 24, border: "none", background: "none", cursor: "pointer", color: T.textMuted, fontSize: 10, fontFamily: "JetBrains Mono, monospace", borderRadius: 5 }}
              >
                {Math.round(wbZoom * 100)}%
              </button>
              <button
                onClick={() => setWbZoom((z) => Math.min(2, Math.round((z + 0.1) * 10) / 10))}
                title="放大"
                style={{ width: 24, height: 24, border: "none", background: "none", cursor: "pointer", color: wbZoom >= 2 ? T.textMuted : T.text, fontSize: 15, lineHeight: 1, borderRadius: 5 }}
              >
                +
              </button>
            </div>
            <button
              onClick={() => setWbWide((w) => !w)}
              title={wbWide ? "还原面板宽度" : "放大面板宽度"}
              style={{
                width: 26, height: 26, border: `1px solid ${T.border}`, background: wbWide ? "rgba(50,109,255,0.1)" : "none",
                cursor: "pointer", color: wbWide ? T.primary : T.textMuted, fontSize: 12, borderRadius: 7, flexShrink: 0,
              }}
            >
              ⤢
            </button>
            {/* 下载：默认 PDF，可选 Word（落浏览器默认下载路径） */}
            <div style={{ position: "relative", flexShrink: 0 }}>
              <button
                onClick={() => setWbDlMenu((v) => !v)}
                style={{
                  height: 26, padding: "0 10px", border: "none", background: "rgba(50,109,255,0.08)", cursor: "pointer",
                  color: T.primary, fontSize: 11, fontWeight: 600, borderRadius: 7,
                }}
              >
                下载 ▾
              </button>
              {wbDlMenu && (
                <div
                  style={{
                    position: "absolute",
                    top: 30,
                    right: 0,
                    width: 218,
                    backgroundColor: T.panelSolid,
                    border: `1px solid ${T.border}`,
                    borderRadius: 9,
                    boxShadow: "0 10px 28px rgba(22,45,77,0.18)",
                    zIndex: 20,
                    overflow: "hidden",
                  }}
                >
                  <button
                    onClick={(e) => {
                      const btn = e.currentTarget
                      btn.textContent = "PDF 已开始下载（演示环境）"
                      window.setTimeout(() => { setWbDlMenu(false); btn.textContent = "下载 PDF（默认）" }, 1500)
                    }}
                    style={{ display: "block", width: "100%", padding: "8px 12px", border: "none", background: "none", cursor: "pointer", fontSize: 11, color: T.text, textAlign: "left", fontWeight: 600 }}
                  >
                    下载 PDF（默认）
                  </button>
                  <button
                    onClick={(e) => {
                      // Word：前端真实落一个 .doc（Word 兼容 HTML 内容）到浏览器默认下载路径
                      const name = wbPreviewFile.name.replace(/\.pdf$/i, "")
                      const html = `<html xmlns:w="urn:schemas-microsoft-com:office:word"><head><meta charset="utf-8"><title>${name}</title></head><body style="font-family:SimSun,serif;"><h2 style="text-align:center;">${name}</h2><p style="text-align:center;font-size:12px;color:#666;">东城区城运中心 · ${wbPreviewFile.created} · 数据范围：${wbPreviewFile.scope || "全区"}</p><hr/><p><b>一、综合态势</b><br/>本周全区发现事件 312 件，环比 +12%；存续事件 15 件，其中严重 7 件。待立案 7 件为当前主要积压环节。</p><p><b>二、事件发生</b><br/>暴露垃圾、共享单车占道、施工占道为前三类型，合计占 61%。朝阳门、东直门、北新桥为高发街道；08–09 时为高发时段。</p><p><b>三、流程运行</b><br/>本周闭环 265 件，闭环率 85%；核查退回 2 件。责任网格在办以 A11、C07 为前二。</p><p><b>四、下周建议</b><br/>建议早高峰对高发两类、三个街道加密巡检；优先扩充立案审核力量消化待立案积压。</p><p style="font-size:10px;color:#999;text-align:center;">城运AI 生成 · 演示环境样例内容</p></body></html>`
                      const blob = new Blob(["\ufeff", html], { type: "application/msword" })
                      const a = document.createElement("a")
                      a.href = URL.createObjectURL(blob)
                      a.download = `${name}.doc`
                      a.click()
                      URL.revokeObjectURL(a.href)
                      const btn = e.currentTarget
                      btn.textContent = "Word 已下载至默认路径"
                      window.setTimeout(() => { setWbDlMenu(false); btn.textContent = "下载 Word" }, 1600)
                    }}
                    style={{ display: "block", width: "100%", padding: "8px 12px", borderTop: `1px solid ${T.border}`, background: "none", cursor: "pointer", fontSize: 11, color: T.text, textAlign: "left" }}
                  >
                    下载 Word
                  </button>
                  <div style={{ padding: "6px 12px", borderTop: `1px solid ${T.border}`, fontSize: 9, color: T.textMuted, backgroundColor: T.card2 }}>
                    在线预览为 HTML 版式 · 正式环境由服务端生成文件流，落浏览器默认下载路径
                  </div>
                </div>
              )}
            </div>
            <button
              onClick={() => setWbPreviewId(null)}
              title="关闭预览"
              aria-label="关闭预览"
              style={{ width: 26, height: 26, border: "none", background: "none", cursor: "pointer", color: T.textMuted, fontSize: 16, borderRadius: 7, flexShrink: 0 }}
            >
              ×
            </button>
          </div>
          {/* 内容区：缩放渲染（PDF 报告版式 / 表格 / 热力示意） */}
          <div style={{ flex: 1, overflow: "auto", backgroundColor: "var(--background-soft)", padding: 14, minHeight: 0 }}>
            <div
              style={{
                transform: `scale(${wbZoom})`,
                transformOrigin: "top left",
                width: `${100 / wbZoom}%`,
              }}
            >
              {wbPreviewFile.type === "PDF" ? (
                <div style={{ maxWidth: 520, margin: "0 auto", backgroundColor: "#fff", border: `1px solid ${T.border}`, borderRadius: 6, padding: "26px 30px", boxShadow: "0 4px 18px rgba(22,45,77,0.08)" }}>
                  <div style={{ fontSize: 16, fontWeight: 800, color: T.text, textAlign: "center" }}>
                    {wbPreviewFile.name.replace(/\.pdf$/i, "")}
                  </div>
                  <div style={{ fontSize: 10, color: T.textMuted, textAlign: "center", marginTop: 4, paddingBottom: 12, borderBottom: `2px solid ${T.primary}` }}>
                    {wbOrgTitle} · {wbPreviewFile.created} · 数据范围：{wbRootName}{wbTier === "flat" ? "（全景区直管·无片区/网格）" : wbTier === "subarea" ? `（最小粒度至${wbUnitTerm}·无网格）` : ""}
                  </div>
                  {(wbTier === "flat"
                    ? [
                        { sec: "一、综合态势", body: `本周${wbRootName}发现事件 62 件，闭环 57 件（闭环率 91.9%），存续在办 5 件，平均处置用时 1.8 小时。` },
                        { sec: "二、前端高发相机与问题结构", body: "景区未划分地理片区与网格；垃圾满溢、店外经营为前二高发类型（占 74%）。前端高频告警集中于祇园寺入口-01 相机（19起）、化城广场东侧-02 相机（15起）、百岁宫索道下站-03 相机（12起）；10:00–15:00 游览高峰为集中发生时段。" },
                        { sec: "三、职能部门流程运行", body: "按承办部门统计：环卫保洁部受理 30 件（在办待处置 2 件，平均用时 1.5h）、旅游秩序部受理 20 件（平均用时 1.9h）、工程设施部受理 12 件（平均用时 2.4h）。" },
                        { sec: "四、下周调度建议", body: "建议游览高峰时段（10:00–15:00）在祇园寺入口与化城广场东侧两路高频告警探头点位预置环卫保洁与秩序劝导力量。" },
                      ]
                    : wbTier === "subarea"
                      ? [
                          { sec: "一、综合态势", body: `本周${wbRootName}发现事件 138 件，闭环 123 件（闭环率 89.1%），存续在办 15 件。` },
                          { sec: "二、行政辖区与高频相机分布", body: `垃圾满溢、店外经营、消防通道堵塞为前三类型。按相机绑定${wbUnitTerm}统计，秣陵${wbUnitTerm}（58起）、东山${wbUnitTerm}（50起）居前二；高频告警集中于双龙大道-北-08 相机（24起）、金箔路-南-03 相机（19起）。` },
                          { sec: "三、承办单位流程运行", body: `各承办单位平均处置用时 2.1 小时；当前待处置负荷集中在东山${wbUnitTerm}与秣陵${wbUnitTerm}（本租户未接入网格与街巷图层，按承办单位考核）。` },
                          { sec: "四、下周建议", body: `建议早晚高峰针对双龙大道-北-08、金箔路-南-03 等高频告警相机所属${wbUnitTerm}加密巡检清运。` },
                        ]
                      : [
                          { sec: "一、综合态势", body: "本周全区发现事件 312 件，环比 +12%；存续事件 15 件，其中严重 7 件。待立案 7 件为当前主要积压环节。" },
                          { sec: "二、事件发生", body: "暴露垃圾、共享单车占道、施工占道为前三类型，合计占 61%。朝阳门、东直门、北新桥为高发街道；08–09 时为高发时段。" },
                          { sec: "三、流程运行", body: "本周闭环 265 件，闭环率 85%；核查退回 2 件。责任网格在办以 A11、C07 为前二。" },
                          { sec: "四、下周建议", body: "建议早高峰对高发两类、三个街道加密巡检；优先扩充立案审核力量消化待立案积压。" },
                        ]
                  ).map((b) => (
                    <div key={b.sec} style={{ marginTop: 14 }}>
                      <div style={{ fontSize: 12, fontWeight: 700, color: T.text, marginBottom: 5 }}>{b.sec}</div>
                      <div style={{ fontSize: 11, color: T.textSub, lineHeight: 1.8 }}>{b.body}</div>
                    </div>
                  ))}
                  <div style={{ marginTop: 20, paddingTop: 10, borderTop: `1px solid ${T.border}`, fontSize: 9, color: T.textMuted, textAlign: "center" }}>
                    城运AI 生成 · 本预览为演示版式，正式环境由报告引擎渲染
                  </div>
                </div>
              ) : wbPreviewFile.type === "Excel" ? (
                <div style={{ maxWidth: 520, margin: "0 auto", backgroundColor: "#fff", border: `1px solid ${T.border}`, borderRadius: 6, overflow: "hidden" }}>
                  <div style={{ display: "flex", background: "rgba(53,185,133,0.08)", fontSize: 11, fontWeight: 700, color: T.text, padding: "8px 14px" }}>
                    <span style={{ flex: 1 }}>指标</span>
                    <span style={{ flex: 1 }}>数值</span>
                    <span style={{ flex: 1 }}>环比</span>
                  </div>
                  {[
                    ["识别候选", "1,284", "+9%"],
                    ["立案有效", "312", "+12%"],
                    ["分类准确率", "91.2%", "+0.8pt"],
                    ["位置准确率", "88.4%", "+1.1pt"],
                  ].map((row) => (
                    <div key={row[0]} style={{ display: "flex", fontSize: 11, color: T.textSub, padding: "8px 14px", borderTop: `1px solid ${T.border}` }}>
                      <span style={{ flex: 1 }}>{row[0]}</span>
                      <span style={{ flex: 1, fontFamily: "JetBrains Mono, monospace" }}>{row[1]}</span>
                      <span style={{ flex: 1, color: T.green }}>{row[2]}</span>
                    </div>
                  ))}
                  <div style={{ padding: "10px 14px", fontSize: 9, color: T.textMuted, borderTop: `1px solid ${T.border}` }}>
                    城运AI 生成 · 本预览为演示版式，正式环境由报表引擎渲染
                  </div>
                </div>
              ) : (
                <div style={{ maxWidth: 520, margin: "0 auto", backgroundColor: "#fff", border: `1px solid ${T.border}`, borderRadius: 6, padding: 18 }}>
                  <div style={{ fontSize: 12, fontWeight: 700, color: T.text, marginBottom: 10 }}>
                    {wbPreviewFile.name.replace(/\.png$/i, "")}
                  </div>
                  <div style={{ position: "relative", height: 220, borderRadius: 8, overflow: "hidden", background: "linear-gradient(160deg,#f4f7fb,#e9eff7)" }}>
                    {[
                      { l: "58%", t: "38%", s: 120, c: "rgba(228,94,88,0.5)" },
                      { l: "30%", t: "55%", s: 90, c: "rgba(255,154,66,0.45)" },
                      { l: "70%", t: "62%", s: 70, c: "rgba(255,196,77,0.5)" },
                      { l: "42%", t: "28%", s: 56, c: "rgba(50,109,255,0.35)" },
                    ].map((h, i) => (
                      <span
                        key={i}
                        style={{
                          position: "absolute", left: h.l, top: h.t, width: h.s, height: h.s,
                          borderRadius: "50%", background: `radial-gradient(circle,${h.c},transparent 70%)`,
                          transform: "translate(-50%,-50%)", filter: "blur(6px)",
                        }}
                      />
                    ))}
                    <span style={{ position: "absolute", right: 10, bottom: 8, fontSize: 9, color: T.textMuted }}>
                      颜色越深，发现越密集 · 演示示意
                    </span>
                  </div>
                </div>
              )}
            </div>
          </div>
          {/* 底部状态条 */}
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: 10,
              padding: "8px 12px",
              borderTop: `1px solid ${T.border}`,
              backgroundColor: T.card2,
              fontSize: 10,
              color: T.textMuted,
              flexShrink: 0,
            }}
          >
            <span>{wbPreviewFile.type}</span>
            {wbPreviewFile.scope && <span>数据范围：{wbPreviewFile.scope}</span>}
            <span>演示版式 · 正式环境由报告引擎渲染</span>
            {wbPreviewFile.dialogId && (
              <button
                onClick={() => {
                  setActiveDialogId(wbPreviewFile.dialogId!)
                  setActiveTab("dialogs")
                  setWbPreviewId(null)
                }}
                style={{
                  marginLeft: "auto",
                  fontSize: 10,
                  color: T.primary,
                  backgroundColor: "rgba(50,109,255,0.08)",
                  border: "none",
                  padding: "3px 8px",
                  borderRadius: 5,
                  cursor: "pointer",
                  fontWeight: 600,
                  flexShrink: 0,
                }}
              >
                来源对话 →
              </button>
            )}
          </div>
        </Card>
      )}
      </div>
      {/* 新建对话：两档业务入口选择器 */}
      {wbToast && (
        <div
          onClick={() => setWbToast("")}
          style={{
            position: "fixed",
            bottom: 28,
            left: "50%",
            transform: "translateX(-50%)",
            zIndex: 70,
            backgroundColor: "rgba(22,45,77,0.92)",
            color: "#fff",
            fontSize: 11.5,
            padding: "9px 16px",
            borderRadius: 9,
            boxShadow: "0 8px 24px rgba(22,45,77,0.3)",
            cursor: "pointer",
            maxWidth: 420,
          }}
        >
          {wbToast}
        </div>
      )}
      {/* 新建对话：类型选择弹窗已移除，统一问答入口（见 createDialog） */}
      {/* 业务问答 → 整理为报告：确认页 */}
      {exportConfirm && (
        <div
          onClick={() => setExportConfirm(null)}
          style={{
            position: "fixed",
            inset: 0,
            backgroundColor: "rgba(22,45,77,0.35)",
            backdropFilter: "blur(4px)",
            zIndex: 60,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              width: 540,
              maxHeight: "80vh",
              overflowY: "auto",
              backgroundColor: T.panelSolid,
              borderRadius: 14,
              boxShadow: "0 24px 64px rgba(22,45,77,0.25)",
              padding: 20,
            }}
          >
            <div style={{ fontSize: 15, fontWeight: 700, color: T.text }}>
              整理为报告
            </div>
            <div style={{ fontSize: 11, color: T.textMuted, marginTop: 3 }}>
              确认后将新开一条分析成稿，原问答对话保持不变
            </div>
            <div style={{ marginTop: 14 }}>
              <div
                style={{
                  fontSize: 11,
                  fontWeight: 600,
                  color: T.text,
                  marginBottom: 6,
                }}
              >
                拟用标题
              </div>
              <input
                value={exportConfirm.title}
                onChange={(e) =>
                  setExportConfirm({ ...exportConfirm, title: e.target.value })
                }
                style={{
                  width: "100%",
                  padding: "8px 11px",
                  border: `1px solid ${T.border}`,
                  borderRadius: 8,
                  fontSize: 12,
                  color: T.text,
                  backgroundColor: "var(--chip-bg)",
                  outline: "none",
                }}
              />
            </div>
            <div style={{ marginTop: 14 }}>
              <div
                style={{
                  fontSize: 11,
                  fontWeight: 600,
                  color: T.text,
                  marginBottom: 6,
                }}
              >
                纳入哪几轮问答（默认只汇总，不新拉数）
              </div>
              {exportConfirm.questions.map((q, qi) => {
                const checked = exportConfirm.checked.includes(qi)
                return (
                  <label
                    key={qi}
                    onClick={() =>
                      setExportConfirm({
                        ...exportConfirm,
                        checked: checked
                          ? exportConfirm.checked.filter((x) => x !== qi)
                          : [...exportConfirm.checked, qi],
                      })
                    }
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: 8,
                      padding: "7px 10px",
                      borderRadius: 8,
                      border: `1px solid ${checked ? "rgba(50,109,255,0.25)" : T.border}`,
                      backgroundColor: checked
                        ? "rgba(50,109,255,0.04)"
                        : "transparent",
                      marginBottom: 5,
                      cursor: "pointer",
                    }}
                  >
                    <span
                      style={{
                        width: 14,
                        height: 14,
                        borderRadius: 4,
                        border: checked
                          ? "none"
                          : `1.5px solid ${T.border}`,
                        backgroundColor: checked ? T.primary : "transparent",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        flexShrink: 0,
                      }}
                    >
                      {checked && (
                        <svg
                          width="9"
                          height="9"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="#fff"
                          strokeWidth="3.5"
                        >
                          <polyline points="20 6 9 17 4 12" />
                        </svg>
                      )}
                    </span>
                    <span
                      style={{
                        fontSize: 11,
                        color: T.text,
                        flex: 1,
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                      }}
                    >
                      {q}
                    </span>
                  </label>
                )
              })}
            </div>
            <div
              style={{
                marginTop: 12,
                padding: "8px 11px",
                backgroundColor: "var(--card-2)",
                border: `1px solid ${T.border}`,
                borderRadius: 8,
                fontSize: 10,
                color: T.textMuted,
                lineHeight: 1.7,
              }}
            >
              数据范围：主时间 近7日 · 主范围 全区 · 全部类型
              <br />
              若轮次间存在多个时间窗，将选择一个主时间，其余作为对照附录；口径不一致将在报告内分节标明。
            </div>
            <div style={{ marginTop: 12 }}>
              <div
                style={{
                  fontSize: 11,
                  fontWeight: 600,
                  color: T.text,
                  marginBottom: 6,
                }}
              >
                成稿意图
              </div>
              {[
                {
                  v: false,
                  t: "仅汇总本对话已问内容",
                  d: "只用本对话已有结论，不新拉数，内容边界等于本对话",
                },
                {
                  v: true,
                  t: "按模板补全",
                  d: "将补查未问过的章节，按标准模板拉数补全",
                },
              ].map((opt) => {
                const selected = exportConfirm.useTemplate === opt.v
                return (
                  <div
                    key={String(opt.v)}
                    onClick={() =>
                      setExportConfirm({ ...exportConfirm, useTemplate: opt.v })
                    }
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: 8,
                      padding: "8px 11px",
                      borderRadius: 8,
                      border: `1px solid ${selected ? "rgba(50,109,255,0.3)" : T.border}`,
                      backgroundColor: selected
                        ? "rgba(50,109,255,0.04)"
                        : "transparent",
                      marginBottom: 5,
                      cursor: "pointer",
                    }}
                  >
                    <span
                      style={{
                        width: 13,
                        height: 13,
                        borderRadius: "50%",
                        border: selected
                          ? `4px solid ${T.primary}`
                          : `1.5px solid ${T.border}`,
                        flexShrink: 0,
                      }}
                    />
                    <div>
                      <div style={{ fontSize: 11, fontWeight: 600, color: T.text }}>
                        {opt.t}
                      </div>
                      <div style={{ fontSize: 10, color: T.textMuted }}>
                        {opt.d}
                      </div>
                    </div>
                  </div>
                )
              })}
            </div>
            <div
              style={{
                display: "flex",
                justifyContent: "flex-end",
                gap: 8,
                marginTop: 16,
              }}
            >
              <button
                onClick={() => setExportConfirm(null)}
                style={{
                  padding: "8px 16px",
                  backgroundColor: "transparent",
                  color: T.textMuted,
                  border: `1px solid ${T.border}`,
                  borderRadius: 8,
                  cursor: "pointer",
                  fontSize: 12,
                }}
              >
                取消
              </button>
              <button
                onClick={confirmExport}
                style={{
                  padding: "8px 18px",
                  background: `linear-gradient(135deg, ${T.primary} 0%, #5A8BFF 100%)`,
                  color: "#fff",
                  border: "none",
                  borderRadius: 8,
                  cursor: "pointer",
                  fontSize: 12,
                  fontWeight: 600,
                  boxShadow: "0 4px 12px rgba(50,109,255,0.25)",
                }}
              >
                生成（新开分析成稿）
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

// ─── GovernanceConfig ─────────────────────────────────────────────────────────

// ─── TopNav ───────────────────────────────────────────────────────────────────

// ─── 菜单管理（功能栏创建 / 编辑 / 删除） ─────────────────────────────────────
// 菜单以「名称 + 图标 key」持久化在 localStorage；内置 6 项对应真实模块，
// 自定义项在主区渲染占位页。所有改动即时生效，刷新后保留，可一键恢复默认。

const BUILTIN_MODULE_IDS: readonly string[] = [
  "dashboard",
  "realtime",
  "archive",
  "statistics",
  "workbench",
  "config",
]

// 图标池：新建 / 编辑菜单时从中选择（内置 6 枚 + 可选 6 枚）
const NAV_ICONS: Record<string, React.ReactNode> = {
  grid: (
      <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor">
        <rect x="2" y="2" width="9" height="9" rx="2" opacity="0.95" />
        <rect x="13" y="2" width="9" height="9" rx="2" opacity="0.7" />
        <rect x="2" y="13" width="9" height="9" rx="2" opacity="0.7" />
        <rect x="13" y="13" width="9" height="9" rx="2" opacity="0.95" />
      </svg>
    ),
  bolt: (
      <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor">
        <path d="M13.25 2.3a1.2 1.2 0 0 0-2.1.75l.35 4.2a.8.8 0 0 1-1.33.67l-3.3-2.9a1.2 1.2 0 0 0-1.75 1.55l4.4 9.8a.8.8 0 0 0 1.45-.1l2.1-5.6a.8.8 0 0 1 1.45-.05l2.8 6.6a1.2 1.2 0 0 0 2.2-.95l-3.4-10.6a1.2 1.2 0 0 0-2.2-.3l-1.2 2.2a.8.8 0 0 1-1.4-.55l.6-4.3Z" />
        <circle cx="17.5" cy="17.5" r="3.5" opacity="0.25" />
      </svg>
    ),
  archive: (
      <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor">
        <path d="M3 4a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v3H3V4Z" opacity="0.7" />
        <path d="M2 8a1 1 0 0 1 1-1h18a1 1 0 0 1 1 1v12a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V8Z" />
        <rect
          x="9"
          y="12"
          width="6"
          height="2"
          rx="1"
          fill="#fff"
          opacity="0.9"
        />
      </svg>
    ),
  chart: (
      <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor">
        <rect x="16" y="9" width="5" height="13" rx="1.5" />
        <rect x="9.5" y="4" width="5" height="18" rx="1.5" opacity="0.85" />
        <rect x="3" y="13" width="5" height="9" rx="1.5" opacity="0.6" />
      </svg>
    ),
  workbench: (
      <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor">
        <path d="M19 4H5a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2Z" />
        <path
          d="M5 16.5V19a1 1 0 0 0 1.6.8l2.5-1.9a1 1 0 0 1 .6-.2h4.6a1 1 0 0 1 .6.2l2.5 1.9A1 1 0 0 0 19 19v-2.5H5Z"
          opacity="0.85"
        />
        <circle cx="9" cy="10" r="1.3" fill="#fff" />
        <circle cx="12" cy="10" r="1.3" fill="#fff" />
        <circle cx="15" cy="10" r="1.3" fill="#fff" />
      </svg>
    ),
  gear: (
      <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor">
        <path d="M12 15.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7Z" />
        <path
          d="M20.6 10.3c.2-.7.2-1.4 0-2.1l-2.4-.6a7.5 7.5 0 0 0-.9-2.1l1.3-2.1a9.5 9.5 0 0 0-2.9-2.1l-1.8 1.7a7.8 7.8 0 0 0-2.2-.6l-.7-2.4A9.5 9.5 0 0 0 9.2 0l-.7 2.4c-.8.1-1.5.3-2.2.6L4.5 1.3A9.5 9.5 0 0 0 1.6 3.4l1.3 2.1a7.5 7.5 0 0 0-.9 2.1l-2.4.6a9.5 9.5 0 0 0 0 4.2l2.4.6c.2.7.5 1.4.9 2.1l-1.3 2.1a9.5 9.5 0 0 0 2.9 2.1l1.8-1.7c.7.3 1.4.5 2.2.6l.7 2.4a9.5 9.5 0 0 0 4.2 0l.7-2.4c.8-.1 1.5-.3 2.2-.6l1.8 1.7a9.5 9.5 0 0 0 2.9-2.1l-1.3-2.1c.4-.7.7-1.4.9-2.1l2.4-.6c.2-.7.2-1.4 0-2.1Z"
          opacity="0.9"
        />
      </svg>
    ),
  // 可选图标（自定义菜单用）
  link: (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round">
      <path d="M9.5 14.5l5-5" />
      <path d="M11.5 6l1.8-1.8a4.4 4.4 0 0 1 6.2 6.2L17.7 12" />
      <path d="M12.5 18l-1.8 1.8a4.4 4.4 0 0 1-6.2-6.2L6.3 12" />
    </svg>
  ),
  star: (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor">
      <path d="M12 2.6l2.9 5.9 6.5.9-4.7 4.6 1.1 6.4L12 17.4l-5.8 3 1.1-6.4L2.6 9.4l6.5-.9z" />
    </svg>
  ),
  camera: (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor">
      <path d="M4.5 7h2.7l1.5-2.2h6.6L16.8 7h2.7a1.8 1.8 0 0 1 1.8 1.8v10a1.8 1.8 0 0 1-1.8 1.8h-15a1.8 1.8 0 0 1-1.8-1.8v-10A1.8 1.8 0 0 1 4.5 7Z" />
      <circle cx="12" cy="13.5" r="3.6" fill="#fff" opacity="0.85" />
    </svg>
  ),
  pin: (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor">
      <path d="M12 2a7.2 7.2 0 0 0-7.2 7.2C4.8 14.4 12 22 12 22s7.2-7.6 7.2-12.8A7.2 7.2 0 0 0 12 2Z" />
      <circle cx="12" cy="9.2" r="2.6" fill="#fff" opacity="0.9" />
    </svg>
  ),
  shield: (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor">
      <path d="M12 2l8 3v6.2c0 5.2-3.4 9.5-8 11.1-4.6-1.6-8-5.9-8-11.1V5Z" />
    </svg>
  ),
  doc: (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor">
      <path d="M6 2h8.5L19 6.5V22H6Z" />
      <path d="M14.5 2v4.5H19Z" fill="#fff" opacity="0.55" />
    </svg>
  ),
}

interface MenuAdminItem {
  id: string
  label: string
  iconKey: string
  builtin: boolean
}

const DEFAULT_NAV_CONFIG: MenuAdminItem[] = [
  { id: "dashboard", label: "治理大屏", iconKey: "grid", builtin: true },
  { id: "realtime", label: "AI实时治理", iconKey: "bolt", builtin: true },
  { id: "archive", label: "事件档案", iconKey: "archive", builtin: true },
  { id: "statistics", label: "AI统计", iconKey: "chart", builtin: true },
  { id: "workbench", label: "AI工作台", iconKey: "workbench", builtin: true },
  { id: "config", label: "治理配置", iconKey: "gear", builtin: true },
]

const NAV_STORAGE_KEY = "app-nav-config-v1.3"

function loadNavConfig(): MenuAdminItem[] {
  try {
    const raw = localStorage.getItem(NAV_STORAGE_KEY)
    if (!raw) return DEFAULT_NAV_CONFIG
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return DEFAULT_NAV_CONFIG
    const items = parsed
      .filter(
        (it): it is MenuAdminItem =>
          !!it &&
          typeof (it as MenuAdminItem).id === "string" &&
          typeof (it as MenuAdminItem).label === "string" &&
          typeof (it as MenuAdminItem).iconKey === "string" &&
          NAV_ICONS[(it as MenuAdminItem).iconKey] !== undefined,
      )
      .map((it) => ({
        id: it.id,
        label: it.label,
        iconKey: it.iconKey,
        builtin: it.builtin === true,
      }))
    // 配置为空或全部非法时回落默认，保证顶部导航永远不为空
    return items.length > 0 ? items : DEFAULT_NAV_CONFIG
  } catch {
    return DEFAULT_NAV_CONFIG
  }
}

function saveNavConfig(items: MenuAdminItem[]) {
  try {
    localStorage.setItem(NAV_STORAGE_KEY, JSON.stringify(items))
  } catch {
    /* ignore */
  }
}

function navIcon(key: string): React.ReactNode {
  return NAV_ICONS[key] ?? NAV_ICONS.grid
}

function TopNav({
  activeModule,
  onModuleChange,
  skin,
  onSkinChange,
  // V2.0 三大控制器
  tenants,
  currentTenantId,
  webAccountId,
  appOpen,
  appMineCount,
  onSwitchTenant,
  onSwitchWeb,
  onToggleApp,
  onResetAll,
  // V1.3 兼容参数（保留，后续清理）
  navList,
  identity,
  onIdentityChange,
}: {
  activeModule: ModuleId
  onModuleChange: (id: ModuleId) => void
  skin: "light" | "tech"
  onSkinChange: (s: "light" | "tech") => void
  tenants: { id: string; name: string; accounts: { id: string; name: string }[] }[]
  currentTenantId: string
  webAccountId: string
  appOpen: boolean
  appMineCount: number
  onSwitchTenant: (id: string) => void
  onSwitchWeb: (id: string) => void
  onToggleApp: () => void
  onResetAll: () => void
  navList?: MenuAdminItem[]
  identity?: IdentityState
  onIdentityChange?: (next: IdentityState) => void
}) {
  const v20Ctx = useV20()
  const [openDrop, setOpenDrop] = useState<null | "tenant" | "account">(null)
  const pickerRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!openDrop) return
    const onDown = (e: MouseEvent) => {
      if (pickerRef.current && !pickerRef.current.contains(e.target as Node)) setOpenDrop(null)
    }
    document.addEventListener("mousedown", onDown)
    return () => document.removeEventListener("mousedown", onDown)
  }, [openDrop])

  const curTenantObj = v20Ctx.s.tenants[currentTenantId]
  const curAccObj = curTenantObj?.accounts.find((a) => a.id === webAccountId)
  const curRoleObj = curTenantObj ? resolveAccountRole(curTenantObj, curAccObj) : undefined
  const curOrgObj = curTenantObj?.orgs.find((o) => o.id === curAccObj?.orgId)
  const shortTenant = (name?: string) => {
    if (!name) return "城指中心"
    if (name.includes("东城")) return "东城城指"
    if (name.includes("九华山")) return "九华山景区"
    if (name.includes("江宁")) return "江宁政数局"
    if (name.includes("SeeTime")) return "SeeTime平台"
    return name.length > 7 ? `${name.slice(0, 6)}…` : name
  }

  return (
    <header
      style={{
        height: 56,
        flexShrink: 0,
        display: "flex",
        alignItems: "center",
        background: "var(--topbar-bg)",
        backdropFilter: "blur(20px)",
        WebkitBackdropFilter: "blur(20px)",
        borderBottom: `1px solid var(--topbar-border)`,
        boxShadow: "var(--topbar-shadow)",
        paddingLeft: 10,
        paddingRight: 10,
        gap: 0,
        overflow: "visible",
        position: "relative",
        zIndex: 60,
      }}
    >
      {/* 品牌区：城运AI + V2.0 徽标 */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 6,
          marginRight: 8,
          flexShrink: 0,
        }}
      >
        <div
          style={{
            width: 30,
            height: 30,
            borderRadius: 8,
            background: `linear-gradient(135deg,${T.primary} 0%,${T.accent} 100%)`,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            boxShadow: "0 5px 16px rgba(50,109,255,0.36), inset 0 1px 0 rgba(255,255,255,0.30)",
          }}
        >
          <svg
            width="15"
            height="15"
            viewBox="0 0 24 24"
            fill="none"
            stroke={T.cardSolid}
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M12 2L2 7l10 5 10-5-10-5zM2 17l10 5 10-5M2 12l10 5 10-5" />
          </svg>
        </div>
        <div>
          <div
            style={{
              fontWeight: 800,
              fontSize: 14,
              color: T.text,
              lineHeight: 1.15,
              letterSpacing: "0.02em",
              whiteSpace: "nowrap",
            }}
          >
            城运AI
          </div>
          <div style={{ fontSize: 9.5, color: T.textMuted, fontWeight: 500, letterSpacing: "0.02em", whiteSpace: "nowrap" }}>
            {shortTenant(curTenantObj?.meta.name)}
          </div>
        </div>
        <span
          title={APP_VERSION}
          style={{
            fontSize: 9.5,
            fontWeight: 700,
            color: T.primary,
            backgroundColor: "var(--primary-light)",
            whiteSpace: "nowrap",
            padding: "1px 6px",
            borderRadius: 999,
            border: "1px solid rgba(50,109,255,0.22)",
          }}
        >
          V2.0
        </span>
      </div>

      {/* Divider */}
      <div
        style={{
          width: 1,
          height: 20,
          backgroundColor: T.border,
          marginRight: 6,
          flexShrink: 0,
        }}
      />

      {/* 导航（6 模块 · 禁止挤压重叠） */}
      <nav style={{ display: "flex", alignItems: "center", gap: 1, flexShrink: 0 }}>
        {(navList ?? []).map((item) => {
          const isActive = activeModule === item.id
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onModuleChange(item.id)}
              style={{
                display: "flex",
                alignItems: "center",
                gap: 4,
                padding: "5px 7px",
                borderRadius: 8,
                border: "none",
                cursor: "pointer",
                position: "relative",
                backgroundColor: isActive ? "var(--nav-active-bg)" : "transparent",
                color: isActive ? T.primary : T.textSub,
                fontWeight: isActive ? 700 : 500,
                fontSize: 12,
                whiteSpace: "nowrap",
                flexShrink: 0,
                transition: "all 0.2s ease",
                boxShadow: isActive ? "inset 0 1px 0 var(--inset-hi)" : "none",
              }}
            >
              <span style={{ opacity: isActive ? 1 : 0.65, display: "flex" }}>
                {navIcon(item.iconKey)}
              </span>
              {item.label}
              {isActive && (
                <span
                  style={{
                    position: "absolute",
                    bottom: -1,
                    left: 10,
                    right: 10,
                    height: 2.5,
                    borderRadius: "2px 2px 0 0",
                    background: `linear-gradient(90deg,transparent,${T.primary},transparent)`,
                    boxShadow: "0 0 10px rgba(50,109,255,0.55)",
                  }}
                />
              )}
            </button>
          )
        })}
      </nav>

      {/* 右侧控制器组：一体化玻璃身份胶囊 → 治理App分屏 → 皮肤 → 重置 */}
      <div style={{ display: "flex", alignItems: "center", gap: 5, marginLeft: "auto", flexShrink: 0 }}>
        {/* 一体化玻璃拟态租户 & 身份切换器（对齐 V1.3 IdentityPicker，告别原生 select） */}
        <div
          ref={pickerRef}
          style={{
            position: "relative",
            display: "flex",
            alignItems: "center",
            gap: 1,
            padding: 2,
            borderRadius: 10,
            border: `1px solid ${T.border}`,
            backgroundColor: "var(--chip-bg)",
            boxShadow: "inset 0 1px 0 var(--inset-hi)",
          }}
        >
          {/* 租户段 */}
          <button
            type="button"
            onClick={() => setOpenDrop((o) => (o === "tenant" ? null : "tenant"))}
            title={curTenantObj?.meta.name ?? "切换租户"}
            style={{
              display: "flex",
              alignItems: "center",
              gap: 3,
              padding: "4px 6px",
              borderRadius: 8,
              border: "none",
              background: openDrop === "tenant" ? "var(--nav-active-bg)" : "transparent",
              color: T.text,
              cursor: "pointer",
              whiteSpace: "nowrap",
            }}
          >
            <span style={{ fontSize: 10, color: T.textMuted, fontWeight: 500 }}>租户</span>
            <span style={{ fontSize: 11, fontWeight: 700, maxWidth: 72, overflow: "hidden", textOverflow: "ellipsis" }}>
              {shortTenant(curTenantObj?.meta.name)}
            </span>
            <svg width="9" height="9" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" style={{ opacity: 0.6 }}>
              <path d="M6 9l6 6 6-6" />
            </svg>
          </button>

          <span style={{ width: 1, height: 14, backgroundColor: T.border }} />

          {/* 账号·角色段 */}
          <button
            type="button"
            onClick={() => setOpenDrop((o) => (o === "account" ? null : "account"))}
            title={curAccObj ? `${curAccObj.name} · ${curOrgObj?.name ?? ""} · ${curRoleObj?.name ?? ""}` : "切换账号"}
            style={{
              display: "flex",
              alignItems: "center",
              gap: 4,
              padding: "4px 6px",
              borderRadius: 8,
              border: "none",
              background: openDrop === "account" ? "var(--nav-active-bg)" : "transparent",
              color: T.text,
              cursor: "pointer",
              whiteSpace: "nowrap",
            }}
          >
            <span
              style={{
                width: 17,
                height: 17,
                borderRadius: "50%",
                background: `linear-gradient(135deg,${T.primary},${T.accent})`,
                color: "#fff",
                fontSize: 9.5,
                fontWeight: 700,
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center",
                flexShrink: 0,
              }}
            >
              {(curAccObj?.name ?? "用").slice(0, 1)}
            </span>
            <span style={{ fontSize: 11, fontWeight: 700 }}>{curAccObj?.name ?? "选择账号"}</span>
            {curRoleObj && (
              <span style={{ fontSize: 10, color: T.textMuted, maxWidth: 68, overflow: "hidden", textOverflow: "ellipsis" }}>
                · {curRoleObj.name}
              </span>
            )}
            <svg width="9" height="9" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" style={{ opacity: 0.6 }}>
              <path d="M6 9l6 6 6-6" />
            </svg>
          </button>

          {/* 租户浮层菜单 */}
          {openDrop === "tenant" && (
            <div
              style={{
                position: "absolute",
                left: 0,
                top: "calc(100% + 6px)",
                zIndex: 200,
                minWidth: 248,
                border: `1px solid ${T.border}`,
                borderRadius: 11,
                backgroundColor: "var(--panel-solid)",
                boxShadow: "var(--shadow-lg)",
                padding: 5,
              }}
            >
              <div style={{ fontSize: 10, fontWeight: 700, color: T.textMuted, padding: "4px 8px 6px" }}>切换演示租户场景</div>
              {Object.values(v20Ctx.s.tenants).map((tn) => {
                const on = tn.meta.id === currentTenantId
                const custRec = v20Ctx.s.tenants["seetime"]?.customers?.find((c) => c.id === tn.meta.id)
                const isDisabledCust = custRec?.status === "停用"
                const tplTag = isDisabledCust
                  ? "已停用"
                  : tn.meta.id === "seetime"
                    ? "SaaS超管"
                    : tn.meta.template === "city"
                      ? "城市治理"
                      : tn.meta.template === "scenic"
                        ? "智慧景区"
                        : "轻量直派"
                return (
                  <button
                    key={tn.meta.id}
                    type="button"
                    disabled={isDisabledCust}
                    onClick={() => {
                      if (isDisabledCust) return
                      onSwitchTenant(tn.meta.id)
                      setOpenDrop(null)
                    }}
                    style={{
                      width: "100%",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: 8,
                      padding: "7px 9px",
                      borderRadius: 8,
                      border: "none",
                      cursor: isDisabledCust ? "not-allowed" : "pointer",
                      opacity: isDisabledCust ? 0.45 : 1,
                      textAlign: "left",
                      backgroundColor: on ? "var(--nav-active-bg)" : "transparent",
                      color: on ? T.primary : T.text,
                    }}
                  >
                    <span style={{ fontSize: 12, fontWeight: on ? 700 : 500 }}>{tn.meta.name}</span>
                    <span style={{ fontSize: 10, padding: "1px 6px", borderRadius: 999, backgroundColor: "var(--card-2)", color: isDisabledCust ? T.red : T.textMuted, flexShrink: 0 }}>
                      {tplTag}
                    </span>
                  </button>
                )
              })}
            </div>
          )}

          {/* 账号浮层菜单 */}
          {openDrop === "account" && curTenantObj && (
            <div
              style={{
                position: "absolute",
                right: 0,
                top: "calc(100% + 6px)",
                zIndex: 200,
                minWidth: 286,
                maxHeight: 380,
                overflowY: "auto",
                border: `1px solid ${T.border}`,
                borderRadius: 11,
                backgroundColor: "var(--panel-solid)",
                boxShadow: "var(--shadow-lg)",
                padding: 5,
              }}
            >
              <div style={{ fontSize: 10, fontWeight: 700, color: T.textMuted, padding: "4px 8px 6px" }}>
                切换登录账号
              </div>
              {curTenantObj.accounts.map((acc) => {
                const on = acc.id === webAccountId
                const isAccDisabled = acc.status === "停用"
                const org = curTenantObj.orgs.find((o) => o.id === acc.orgId)
                const role = resolveAccountRole(curTenantObj, acc)
                return (
                  <button
                    key={acc.id}
                    type="button"
                    disabled={isAccDisabled}
                    onClick={() => {
                      if (isAccDisabled) return
                      onSwitchWeb(acc.id)
                      setOpenDrop(null)
                    }}
                    style={{
                      width: "100%",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: 8,
                      padding: "7px 9px",
                      borderRadius: 8,
                      border: "none",
                      cursor: isAccDisabled ? "not-allowed" : "pointer",
                      opacity: isAccDisabled ? 0.45 : 1,
                      textAlign: "left",
                      backgroundColor: on ? "var(--nav-active-bg)" : "transparent",
                      color: on ? T.primary : T.text,
                    }}
                  >
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontSize: 12, fontWeight: on ? 700 : 600 }}>
                        {acc.name}
                        <span style={{ fontSize: 10.5, fontWeight: 400, color: T.textMuted, marginLeft: 6 }}>
                          {org?.name ?? ""}{role ? ` · ${role.name}` : ""}{isAccDisabled ? "（已停用）" : ""}
                        </span>
                      </div>
                    </div>
                    {on && <span style={{ fontSize: 12, fontWeight: 700, color: T.primary, flexShrink: 0 }}>✓</span>}
                  </button>
                )
              })}
            </div>
          )}
        </div>

        {/* 治理App 开关胶囊（带矢量手机图标与角标） */}
        <button
          type="button"
          onClick={onToggleApp}
          title="右侧分屏展示城运治理 App 仿真器"
          style={{
            display: "flex",
            alignItems: "center",
            gap: 4,
            padding: "4px 8px",
            borderRadius: 10,
            border: `1px solid ${appOpen ? T.primary : T.border}`,
            background: appOpen ? "var(--nav-active-bg)" : "var(--chip-bg)",
            color: appOpen ? T.primary : T.textSub,
            fontSize: 11,
            fontWeight: 700,
            cursor: "pointer",
            whiteSpace: "nowrap",
            boxShadow: "inset 0 1px 0 var(--inset-hi)",
          }}
        >
          <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
            <rect x="6" y="2" width="12" height="20" rx="2.5" />
            <line x1="11" y1="18" x2="13" y2="18" />
          </svg>
          治理App
          <span
            style={{
              fontSize: 10,
              fontWeight: 700,
              color: appOpen ? "#FFFFFF" : T.primary,
              background: appOpen ? T.primary : "var(--primary-light)",
              borderRadius: 999,
              padding: "0 5px",
              lineHeight: "15px",
            }}
          >
            {appMineCount}
          </span>
        </button>

        {/* 皮肤切换：清爽 / 科技 */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 1,
            padding: 2,
            borderRadius: 10,
            border: `1px solid ${T.border}`,
            backgroundColor: "var(--chip-bg)",
          }}
          role="group"
          aria-label="皮肤配色切换"
        >
          {(
            [
              ["light", "清爽", (
                <svg key="sun" width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
                  <circle cx="12" cy="12" r="4" />
                  <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
                </svg>
              )],
              ["tech", "科技", (
                <svg key="moon" width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8Z" />
                </svg>
              )],
            ] as const
          ).map(([value, label, icon]) => {
            const active = skin === value
            return (
              <button
                key={value}
                type="button"
                onClick={() => onSkinChange(value)}
                aria-pressed={active}
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 3,
                  padding: "4px 6px",
                  borderRadius: 7,
                  border: "none",
                  cursor: "pointer",
                  fontSize: 10.5,
                  fontWeight: 600,
                  whiteSpace: "nowrap",
                  transition: "all 0.2s ease",
                  backgroundColor: active ? T.primary : "transparent",
                  color: active ? "#FFFFFF" : T.textMuted,
                  boxShadow: active ? "0 2px 8px rgba(50,109,255,0.35)" : "none",
                }}
              >
                {icon}
                {label}
              </button>
            )
          })}
        </div>

        {/* 重置演示数据（小图标） */}
        <button
          type="button"
          onClick={() => { if (confirm("确定重置 V2.0 演示数据？")) onResetAll() }}
          title="重置 V2.0 演示数据"
          style={{
            width: 26,
            height: 26,
            flexShrink: 0,
            borderRadius: 8,
            border: `1px solid ${T.border}`,
            background: "var(--chip-bg)",
            color: T.textSub,
            cursor: "pointer",
            fontSize: 13,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          ↻
        </button>
      </div>
    </header>
  )
}

// ─── 菜单管理弹层（新建 / 编辑 / 删除 / 排序 / 恢复默认） ─────────────────────
// 编辑规则：名称必填且不可重名；至少保留 1 个菜单；删除采用二次点击确认。
// 所有变更通过 onApply 即时回写 App 状态并持久化，弹层不单独保存。

function MenuManagerModal({
  items,
  onApply,
  onClose,
}: {
  items: MenuAdminItem[]
  onApply: (next: MenuAdminItem[]) => void
  onClose: () => void
}) {
  const [editingId, setEditingId] = useState<string | null>(null) // "__new__" = 新建表单
  const [draftLabel, setDraftLabel] = useState("")
  const [draftIcon, setDraftIcon] = useState("star")
  const [err, setErr] = useState("")
  const [deletingId, setDeletingId] = useState<string | null>(null) // 两段式删除确认

  const iconKeys = Object.keys(NAV_ICONS)

  function startCreate() {
    setEditingId("__new__")
    setDraftLabel("")
    setDraftIcon("star")
    setErr("")
    setDeletingId(null)
  }
  function startEdit(it: MenuAdminItem) {
    setEditingId(it.id)
    setDraftLabel(it.label)
    setDraftIcon(it.iconKey)
    setErr("")
    setDeletingId(null)
  }
  function cancelEdit() {
    setEditingId(null)
    setErr("")
  }
  function submitEdit() {
    const label = draftLabel.trim()
    if (!label) {
      setErr("请输入菜单名称")
      return
    }
    if (items.some((it) => it.id !== editingId && it.label === label)) {
      setErr("已存在同名菜单，请换一个名称")
      return
    }
    if (editingId === "__new__") {
      const id = `custom-${Date.now().toString(36)}`
      onApply([...items, { id, label, iconKey: draftIcon, builtin: false }])
    } else {
      onApply(
        items.map((it) =>
          it.id === editingId ? { ...it, label, iconKey: draftIcon } : it,
        ),
      )
    }
    setEditingId(null)
    setErr("")
  }
  function removeItem(id: string) {
    if (deletingId !== id) {
      setDeletingId(id)
      return
    }
    if (items.length <= 1) {
      setErr("至少保留 1 个菜单，无法删除")
      setDeletingId(null)
      return
    }
    onApply(items.filter((it) => it.id !== id))
    setDeletingId(null)
  }
  function move(idx: number, dir: -1 | 1) {
    const next = [...items]
    const j = idx + dir
    if (j < 0 || j >= next.length) return
    const tmp = next[idx]
    next[idx] = next[j]
    next[j] = tmp
    onApply(next)
  }
  function resetAll() {
    onApply(DEFAULT_NAV_CONFIG.map((it) => ({ ...it })))
    setEditingId(null)
    setDeletingId(null)
    setErr("")
  }

  const smallBtn = (
    disabled: boolean,
  ): React.CSSProperties => ({
    border: "none",
    backgroundColor: "transparent",
    color: disabled ? "rgba(120,140,165,0.35)" : T.textMuted,
    fontSize: 12,
    cursor: disabled ? "not-allowed" : "pointer",
    padding: "3px 6px",
    borderRadius: 5,
    lineHeight: 1.4,
  })

  const inputStyle: React.CSSProperties = {
    flex: 1,
    height: 30,
    padding: "0 10px",
    borderRadius: 7,
    border: `1px solid ${T.border}`,
    backgroundColor: "transparent",
    color: T.text,
    fontSize: 12,
    outline: "none",
    minWidth: 0,
  }

  // 行内编辑 / 新建表单：图标选择 + 名称输入
  const editForm = (
    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
        <span style={{ fontSize: 11, color: T.textMuted, flexShrink: 0, width: 44 }}>
          {editingId === "__new__" ? "新菜单" : "编辑"}
        </span>
        <input
          autoFocus
          value={draftLabel}
          onChange={(e) => {
            setDraftLabel(e.target.value)
            setErr("")
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") submitEdit()
            if (e.key === "Escape") cancelEdit()
          }}
          placeholder="菜单名称，如：专项调度"
          style={inputStyle}
        />
      </div>
      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
        <span style={{ fontSize: 11, color: T.textMuted, flexShrink: 0, width: 44 }}>
          图标
        </span>
        <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
          {iconKeys.map((k) => {
            const on = draftIcon === k
            return (
              <button
                key={k}
                onClick={() => setDraftIcon(k)}
                title={k}
                style={{
                  width: 28,
                  height: 28,
                  borderRadius: 7,
                  border: `1px solid ${on ? T.primary : T.border}`,
                  backgroundColor: on ? "rgba(50,109,255,0.10)" : "transparent",
                  color: on ? T.primary : T.textMuted,
                  cursor: "pointer",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  padding: 0,
                  transition: "all 0.15s ease",
                }}
              >
                {navIcon(k)}
              </button>
            )
          })}
        </div>
      </div>
      <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
        <button
          onClick={cancelEdit}
          style={{
            padding: "6px 14px",
            borderRadius: 7,
            border: `1px solid ${T.border}`,
            backgroundColor: "transparent",
            color: T.textSub,
            fontSize: 12,
            cursor: "pointer",
          }}
        >
          取消
        </button>
        <button
          onClick={submitEdit}
          style={{
            padding: "6px 16px",
            borderRadius: 7,
            border: "none",
            background: `linear-gradient(135deg, ${T.primary} 0%, #5A8BFF 100%)`,
            color: "#fff",
            fontSize: 12,
            fontWeight: 700,
            cursor: "pointer",
            boxShadow: "0 4px 12px rgba(50,109,255,0.25)",
          }}
        >
          {editingId === "__new__" ? "创建菜单" : "保存修改"}
        </button>
      </div>
    </div>
  )

  return (
    <div
      onClick={onClose}
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 93,
        backgroundColor: "rgba(10,22,40,0.45)",
        backdropFilter: "blur(3px)",
        WebkitBackdropFilter: "blur(3px)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: 540,
          maxHeight: "84vh",
          overflow: "auto",
          borderRadius: 14,
          border: `1px solid ${T.border}`,
          backgroundColor: "var(--panel-solid, var(--card))",
          boxShadow: T.shadowLg,
          padding: "18px 20px 16px",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", marginBottom: 4 }}>
          <span style={{ fontSize: 15, fontWeight: 800, color: T.text }}>
            菜单管理
          </span>
          <button
            onClick={onClose}
            style={{
              marginLeft: "auto",
              border: "none",
              background: "none",
              color: T.textMuted,
              fontSize: 16,
              cursor: "pointer",
              lineHeight: 1,
            }}
          >
            ×
          </button>
        </div>
        <div style={{ fontSize: 11, color: T.textMuted, marginBottom: 14 }}>
          支持顶部功能栏菜单的新建、编辑、删除与排序，保存后立即生效并本地记住；「恢复默认」可随时还原系统菜单。
        </div>

        <div
          style={{
            border: `1px solid ${T.border}`,
            borderRadius: 10,
            overflow: "hidden",
          }}
        >
          {items.map((it, idx) => {
            const editing = editingId === it.id
            const deleting = deletingId === it.id
            return (
              <div
                key={it.id}
                style={{
                  padding: editing ? "10px 12px" : "8px 12px",
                  borderBottom:
                    idx < items.length - 1 ? `1px solid ${T.border}` : "none",
                  backgroundColor: editing
                    ? "rgba(50,109,255,0.04)"
                    : "transparent",
                }}
              >
                {editing ? (
                  editForm
                ) : (
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: 10,
                      minWidth: 0,
                    }}
                  >
                    <span
                      style={{
                        width: 30,
                        height: 30,
                        borderRadius: 8,
                        border: `1px solid ${T.border}`,
                        backgroundColor: "var(--card-2)",
                        color: T.primary,
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        flexShrink: 0,
                      }}
                    >
                      {navIcon(it.iconKey)}
                    </span>
                    <span
                      style={{
                        fontSize: 13,
                        fontWeight: 600,
                        color: T.text,
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                      }}
                    >
                      {it.label}
                    </span>
                    <span
                      style={{
                        fontSize: 10,
                        padding: "2px 7px",
                        borderRadius: 5,
                        flexShrink: 0,
                        color: it.builtin ? T.textMuted : T.primary,
                        backgroundColor: it.builtin
                          ? "var(--card-2)"
                          : "rgba(50,109,255,0.08)",
                        border: `1px solid ${it.builtin ? T.border : "rgba(50,109,255,0.30)"}`,
                        fontWeight: 600,
                      }}
                    >
                      {it.builtin ? "系统" : "自定义"}
                    </span>
                    <div style={{ marginLeft: "auto", display: "flex", alignItems: "center", gap: 2, flexShrink: 0 }}>
                      <button
                        onClick={() => move(idx, -1)}
                        disabled={idx === 0}
                        title="上移"
                        style={smallBtn(idx === 0)}
                      >
                        ↑
                      </button>
                      <button
                        onClick={() => move(idx, 1)}
                        disabled={idx === items.length - 1}
                        title="下移"
                        style={smallBtn(idx === items.length - 1)}
                      >
                        ↓
                      </button>
                      <button
                        onClick={() => startEdit(it)}
                        style={smallBtn(false)}
                      >
                        编辑
                      </button>
                      <button
                        onClick={() => removeItem(it.id)}
                        onBlur={() => {
                          if (deletingId === it.id) setDeletingId(null)
                        }}
                        style={{
                          ...smallBtn(false),
                          color: deleting ? "#fff" : T.red,
                          backgroundColor: deleting ? T.red : "transparent",
                          fontWeight: deleting ? 700 : 500,
                          whiteSpace: "nowrap",
                        }}
                      >
                        {deleting ? "确认删除" : "删除"}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )
          })}

          {/* 新建入口：未处于任何编辑态时显示 */}
          {editingId === "__new__" ? (
            <div style={{ padding: "10px 12px", backgroundColor: "rgba(50,109,255,0.04)" }}>
              {editForm}
            </div>
          ) : (
            editingId === null && (
              <button
                onClick={startCreate}
                style={{
                  width: "100%",
                  padding: "9px 0",
                  border: "none",
                  borderTop: `1px dashed ${T.border}`,
                  backgroundColor: "transparent",
                  color: T.primary,
                  fontSize: 12,
                  fontWeight: 700,
                  cursor: "pointer",
                }}
              >
                ＋ 新建菜单
              </button>
            )
          )}
        </div>

        {err && (
          <div style={{ fontSize: 11, color: T.red, marginTop: 10 }}>{err}</div>
        )}

        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            marginTop: 14,
          }}
        >
          <button
            onClick={resetAll}
            style={{
              padding: "7px 14px",
              borderRadius: 8,
              border: `1px solid ${T.border}`,
              backgroundColor: "transparent",
              color: T.textSub,
              fontSize: 12,
              cursor: "pointer",
            }}
          >
            恢复默认
          </button>
          <span style={{ fontSize: 11, color: T.textMuted }}>
            共 {items.length} 个菜单 · 系统内置{" "}
            {items.filter((it) => it.builtin).length} 个
          </span>
        </div>
      </div>
    </div>
  )
}

// ─── 自定义菜单占位页 ──────────────────────────────────────────────────────────

function CustomModulePlaceholder({ label }: { label: string }) {
  return (
    <div
      style={{
        flex: 1,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: T.bg,
      }}
    >
      <div
        style={{
          width: 420,
          padding: "36px 32px",
          borderRadius: 16,
          border: `1px dashed ${T.borderStrong}`,
          textAlign: "center",
          backgroundColor: "var(--card)",
          boxShadow: "0 8px 24px rgba(22,45,77,0.06)",
        }}
      >
        <div
          style={{
            width: 52,
            height: 52,
            margin: "0 auto 14px",
            borderRadius: 14,
            background: `linear-gradient(135deg, ${T.primary} 0%, #5A8BFF 100%)`,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            color: "#fff",
            boxShadow: "0 6px 20px rgba(50,109,255,0.35)",
          }}
        >
          <svg
            width="22"
            height="22"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
          >
            <path d="M12 5v14M5 12h14" />
          </svg>
        </div>
        <div
          style={{
            fontSize: 15,
            fontWeight: 800,
            color: T.text,
            marginBottom: 6,
          }}
        >
          自定义菜单「{label}」
        </div>
        <div style={{ fontSize: 12, color: T.textMuted, lineHeight: 1.8 }}>
          该菜单由「菜单管理」创建，当前为演示占位页。
          <br />
          实际项目中可在此挂载对应的业务模块页面。
        </div>
      </div>
    </div>
  )
}

// ─── App ──────────────────────────────────────────────────────────────────────

// 平台全局身份（账号 → 客户上下文 → 活动角色）：由根组件持有并持久化，
// 顶栏右上角与治理配置页共用同一份状态；GcProvider 提升到根，为选择器提供
// 客户 / SeeTime 账号 / 台账角色数据（gc 状态仅治理配置页内变更，不影响其他模块渲染）。
export default function App() {
  return (
    <V20Provider>
      <GcProvider>
        <AppShell />
      </GcProvider>
    </V20Provider>
  )
}

function AppShell() {
  // 默认以「赵敏 · 东城区」进入（账号配置了 2 个角色，可直接演示角色切换）
  const [identity, setIdentity] = useState<IdentityState>(
    () => loadIdentity() ?? { personaId: "p-zm", cid: "", roleKey: "" },
  )
  useEffect(() => {
    saveIdentity(identity)
  }, [identity])
  const [activeModule, setActiveModule] = useState<ModuleId>("dashboard")
  // 功能栏菜单配置（菜单管理创建/编辑/删除），localStorage 持久化
  const [navConfig, setNavConfig] = useState<MenuAdminItem[]>(loadNavConfig)
  const [menuMgrOpen, setMenuMgrOpen] = useState(false)
  useEffect(() => {
    saveNavConfig(navConfig)
  }, [navConfig])
  // 应用菜单变更；若当前激活的菜单被删除，回到治理大屏
  function applyNav(next: MenuAdminItem[]) {
    setNavConfig(next)
    setActiveModule((cur) =>
      next.some((n) => n.id === cur) ? cur : "dashboard",
    )
  }
  // 皮肤状态：清爽（浅色）/ 科技（深空蓝），持久化并同步 <html data-theme>
  const [skin, setSkin] = useState<"light" | "tech">(() => {
    try {
      const v = localStorage.getItem("seetime_v20_skin")
      return v === "tech" ? "tech" : "light"
    } catch {
      return "light"
    }
  })
  useEffect(() => {
    // 用 data-skin 承载皮肤（宿主运行时会强制改写 data-theme，故与其解耦）
    document.documentElement.setAttribute("data-skin", skin)
    try {
      localStorage.setItem("seetime_v20_skin", skin)
    } catch {
      /* ignore */
    }
  }, [skin])
  const [presentationMode, setPresentationMode] = useState(false)
  // V2.0 Store（V20Provider 已在外层包裹，此处读共享状态供顶栏控制器使用）
  const v20 = useV20()
  const topAct = v20.act
  const topS = v20.s
  const topTenants = Object.values(topS.tenants)
  const topCurrentT = topS.tenants[topS.currentTenantId]
  const topWebAccount = topCurrentT?.accounts.find(a => a.id === topS.webAccountId)
  // 计算当前账号辖区锁定街道/片区（区级/中心账号返回 null 看全区；街道/片区/社区账号返回所属街道/片区名）
  const scopedJurisdiction = useMemo(() => {
    if (!topCurrentT || !topWebAccount) return null
    if (isOrgWide(topCurrentT, topWebAccount.orgId)) return null
    let cur = topCurrentT.orgs.find(o => o.id === topWebAccount.orgId)
    while (cur && cur.parentId) {
      const parent = topCurrentT.orgs.find(o => o.id === cur!.parentId)
      if (!parent || isOrgWide(topCurrentT, parent.id)) break
      cur = parent
    }
    return cur?.name ?? null
  }, [topCurrentT, topWebAccount])
  const topAppMineCount = useMemo(() => {
    if (!topCurrentT) return 0
    const appAccId = topS.appAccountId
    const canDisp = v20Can(topCurrentT, appAccId, "dispose:execute")
    const canFld = v20Can(topCurrentT, appAccId, "verify:field_feedback")
    const canSup = v20Can(topCurrentT, appAccId, "verify:supplement")
    return topCurrentT.cases.filter(c => {
      if (c.mergedInto || c.status === "ENDED") return false
      if (c.subStage === "VERIFY_FIELD_CHECK") {
        return canFld && (!c.fieldTask?.assignedToId || c.fieldTask.assignedToId === appAccId)
      }
      if (!v20Visible(topCurrentT, appAccId, c)) return false
      if (c.subStage === "DISPOSE_WAIT_CLAIM") return canDisp
      if (c.subStage === "DISPOSE_DOING") return canDisp && (!c.handlerId || c.handlerId === appAccId)
      if (c.subStage === "VERIFY_WAIT_SUPPLEMENT") return canSup
      return false
    }).length
  }, [topCurrentT, topS.appAccountId])

  const effectiveNavList = useMemo(() => {
    if (topS.currentTenantId === "seetime") {
      return navConfig.filter((n) => n.id === "config")
    }
    const custRec = topS.tenants["seetime"]?.customers?.find((c) => c.id === topS.currentTenantId)
    const custMenus = custRec?.enabledMenus && custRec.enabledMenus.length > 0 ? new Set<string>(custRec.enabledMenus) : null
    const roleMenus = v20.myRole?.menus ? new Set<string>(v20.myRole.menus) : null
    return navConfig.filter((n) => {
      if (!BUILTIN_MODULE_IDS.includes(n.id)) return true
      if (custMenus && !custMenus.has(n.id)) return false
      if (roleMenus && !roleMenus.has(n.id)) return false
      return true
    })
  }, [navConfig, topS.currentTenantId, topS.tenants, v20.myRole])

  useEffect(() => {
    if (effectiveNavList.length > 0 && !effectiveNavList.some((n) => n.id === activeModule)) {
      setActiveModule(effectiveNavList[0].id as ModuleId)
    }
  }, [effectiveNavList, activeModule])

  const mainRef = useRef<HTMLElement>(null)
  const mainContentRef = useRef<HTMLDivElement>(null)
  // 切换一级模块或切换租户时，自动复位页面及主容器横向滚动位置 scrollLeft = 0
  useEffect(() => {
    try {
      window.scrollTo({ left: 0, behavior: "auto" })
    } catch {
      window.scrollTo(0, window.scrollY)
    }
    if (document.documentElement) document.documentElement.scrollLeft = 0
    if (document.body) document.body.scrollLeft = 0
    if (mainRef.current) mainRef.current.scrollLeft = 0
    if (mainContentRef.current) {
      mainContentRef.current.scrollLeft = 0
      mainContentRef.current.querySelectorAll<HTMLElement>("*").forEach((el) => {
        if (el.scrollLeft > 0) el.scrollLeft = 0
      })
    }
  }, [activeModule, topS.currentTenantId])

  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        height: "100%",
        overflow: "hidden",
        position: "relative",
        backgroundColor: T.bg,
        color: T.text,
        fontFamily: "'Noto Sans SC','Inter',system-ui,sans-serif",
      }}
    >
      {!presentationMode && (
        <TopNav
          activeModule={activeModule}
          skin={skin}
          onSkinChange={setSkin}
          // V2.0 三大控制器
          tenants={topTenants.map(t => ({ id: t.meta.id, name: t.meta.name, accounts: t.accounts.map(a => ({ id: a.id, name: a.name })) }))}
          currentTenantId={topS.currentTenantId}
          webAccountId={topS.webAccountId}
          appOpen={topS.appOpen}
          appMineCount={topAppMineCount}
          onSwitchTenant={(id) => topAct.switchTenant(id)}
          onSwitchWeb={(id) => topAct.switchWeb(id)}
          onToggleApp={() => topAct.toggleApp(!topS.appOpen)}
          onResetAll={() => topAct.resetAll()}
          // V1.3 兼容（可选，保留签名不崩）
          navList={effectiveNavList}
          identity={identity}
          onIdentityChange={setIdentity}
          onModuleChange={(id) => {
            setActiveModule(id)
            setPresentationMode(false)
          }}
        />
      )}
      <main
        ref={mainRef}
        style={{
          flex: 1,
          overflow: "hidden",
          display: "flex",
          flexDirection: "row",
          minWidth: 0,
        }}
      >
        {/* 左侧主内容：flex:1 min-width:0 确保 1440×900 展开 App 时不横向溢出 */}
        <div
          ref={mainContentRef}
          style={{
            flex: 1, minWidth: 0, overflow: "hidden",
            display: "flex", flexDirection: "column",
          }}
        >
          {activeModule === "dashboard" && (
            <V20Dashboard children={
              <GovernanceDashboard
                presentationMode={presentationMode}
                setPresentationMode={setPresentationMode}
                lockedDistrict={scopedJurisdiction}
              />
            } />
          )}
          {activeModule === "realtime" && <V20Realtime />}
          {activeModule === "archive" && <V20Archive />}
          {activeModule === "statistics" && (
            <V20Stats children={<AIStatisticsV2 skin={skin} lockedStreet={scopedJurisdiction} rootLabel={topCurrentT?.meta.rootArea} />} />
          )}
          {activeModule === "workbench" && (
            <V20Workbench children={<AIWorkbench />} />
          )}
          {activeModule === "config" && <V20Config />}
          {/* 自定义菜单（菜单管理创建）：渲染占位页 */}
          {(() => {
            const custom = navConfig.find(
              (n) => n.id === activeModule && !BUILTIN_MODULE_IDS.includes(n.id),
            )
            return custom ? <CustomModulePlaceholder label={custom.label} /> : null
          })()}
        </div>

        {/* 右侧分屏：治理 App 仿真器（视口自适应高度，保证底栏永不裁切） */}
        {topS.appOpen && (
          <aside
            style={{
              width: 386, flexShrink: 0, height: "100%",
              display: "flex", flexDirection: "column",
              alignItems: "center", justifyContent: "center",
              padding: "10px 10px",
              borderLeft: `1px solid ${T.border}`,
              background: "var(--sidebar-bg)",
              overflow: "hidden",
            }}
          >
            <V20GovernanceApp />
          </aside>
        )}
      </main>
      {menuMgrOpen && (
        <MenuManagerModal
          items={navConfig}
          onApply={applyNav}
          onClose={() => setMenuMgrOpen(false)}
        />
      )}
      {/*
        治理配置：绝对定位覆盖层，相对最外层容器定位而不参与 main 的正常流。
        目的：让这块盒子尺寸与 iframe 视口恒定，切断两处跳变/闪烁——
        - 进入 config 时 TopNav 卸载，若参与正常流则主区瞬时长高 56px，整页上移跳变；
        - display:none 会让 iframe 视口塌成 0，重新显示时文档二次排版，产生闪烁。
        因此用 inset:0 + visibility 切换；GC 页自带 56px 顶栏，正好接续此前 TopNav 的位置。
      */}
      <GlobalAiCopilot
        activeModule={activeModule}
        onNavigate={(mod) => {
          setActiveModule(mod)
          setPresentationMode(false)
        }}
      />
    </div>
  )
}

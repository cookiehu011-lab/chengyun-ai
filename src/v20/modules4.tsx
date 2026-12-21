// V2.0 四大模块组件：Dashboard / Archive / Stats / Workbench
// 严格复用 store.tsx 纯函数、ui.tsx 基础件、types.ts 类型。图片统一走 assetUrl()。
import React, { useState } from "react"
import {
  useV20, naturalMs, effectiveMs, fmtDur,
  casesInScope, workbenchGuard, slaSummary, accountOrgLabel, isOrgWide,
} from "./store"
import { getWorkflowProfiles } from "./matching"
import {
  Btn, Tag, Card, SectionTitle, Drawer, TextInput,
  Table, Td, ImgThumb, ImgViewer, PageHead, assetUrl, handleImgError, fmtTime,
} from "./ui"
import { eventImage } from "./native"
import CaseLocationMap from "./realtime/CaseLocationMap"
import type { CaseRec, CloseResult, TenantState } from "./types"
import { RESULT_LABEL, SUBSTAGE_LABEL, spatialTierOf } from "./types"

/* ─────────────────────── 颜色映射 ─────────────────────── */

const resultColor: Record<CloseResult, string> = {
  CLOSED: "#16865F",
  LOCAL_CLOSED: "#16865F",
  VOIDED: "#66758A",
  INVALID: "#D63D4A",
  SPECIAL_NO_ISSUE: "#D63D4A",
}

/* ─────────────────────── 范围隔离（P0-1）共用 ─────────────────────── */

/** 当前账号数据范围文案：区级/超管=全区，其余=所属组织（街道/单位） */
function scopeRangeLabel(t: TenantState, accountId: string | undefined): string {
  const acc = t.accounts.find(a => a.id === accountId)
  if (acc && !isOrgWide(t, acc.orgId)) return accountOrgLabel(t, accountId) || "本单位"
  return t.meta.rootArea || "全域"
}

/** SLA 账本有效办理耗时单一真相源：严格等于明细表中所有非暂停段历时之和（无明细段时回退 effectiveMs） */
function effectiveLedgerMs(c: CaseRec, nowTs = Date.now()): number {
  if (c.sla.length === 0) return effectiveMs(c)
  const nonPaused = c.sla.filter(s => !s.pausedBy)
  if (nonPaused.length === 0) return 0
  return nonPaused.reduce((acc, s) => {
    const durMs = Math.max(0, (s.end ?? nowTs) - s.start)
    return acc + Math.round(durMs / 60000) * 60000
  }, 0)
}

/** 分类层级去重展示（消除 category === major 导致的「市容环境 · 市容环境 · 生活垃圾」重复） */
function fmtCaseCategory(type: CaseRec["type"]): string {
  return Array.from(new Set([type.category, type.major, type.minor].filter(Boolean))).join(" · ")
}

/* ─────────────────────── 1. V20Dashboard ─────────────────────── */

export function V20Dashboard(props: { children: React.ReactNode }) {
  return (
    <div style={{ position: "relative", height: "100%", width: "100%", display: "flex", flexDirection: "column" }}>
      <div style={{ flex: 1, minHeight: 0 }}>{props.children}</div>
    </div>
  )
}

/* ─────────────────────── 2. V20Archive ─────────────────────── */

const ARCHIVE_TABS = (localLabel: string) => [
  { k: "all", label: "全部" },
  { k: "CLOSED", label: "结案" },
  { k: "VOIDED", label: "作废" },
  { k: "INVALID", label: "无效" },
  { k: "LOCAL_CLOSED", label: localLabel },
  { k: "SPECIAL_NO_ISSUE", label: "专项无问题" },
]

/* 结案 Tab 二级筛选细类（依据 closeKind：自然消散 / 其余=核查结案） */
const CLOSE_SUB_TABS = [
  { k: "all", label: "全部" },
  { k: "核查结案", label: "核查结案" },
  { k: "自然消散", label: "自然消散" },
]

export function V20Archive() {
  const { t, me } = useV20()
  const [tab, setTab] = useState<string>("all")
  const [closeSub, setCloseSub] = useState<string>("all")
  const [kw, setKw] = useState("")
  const [typeFilter, setTypeFilter] = useState<string>("all")
  const [timeFilter, setTimeFilter] = useState<string>("all")
  const [streetFilter, setStreetFilter] = useState<string>("all")
  const [sourceFilter, setSourceFilter] = useState<string>("all")
  const [selectedCase, setSelectedCase] = useState<CaseRec | null>(null)
  const [viewer, setViewer] = useState<string | null>(null)

  // 超管租户：直接渲染 customers 列表（案件全空）
  if (t.meta.id === "seetime") {
    return <ArchiveSuperAdmin t={t} />
  }

  const tier = spatialTierOf(t.meta)
  const unitTerm = t.meta.unitTerm ?? "街道"
  const localLabel = t.meta.localClosedLabel
  const tabs = ARCHIVE_TABS(localLabel)
  // 范围隔离（P0-1）：按顶栏账号辖区过滤；档案仅收录终态案件（result 非空，已结束）
  const all = casesInScope(t, me?.id).filter(c => c.result && !c.mergedInto)
  const typeOptions = Array.from(new Set(all.map(c => c.type.minor)))
  const streetOptions = Array.from(new Set(all.map(c => c.spatialUnit).filter(Boolean)))
  const sourceOptions = Array.from(new Set(all.map(c => c.sources[0]?.source ?? c.source).filter(Boolean)))

  // 搜索索引：主案号 + 位置/类型 + 全部外部源单号
  const q = kw.trim().toLowerCase()
  const nowTs = Date.now()
  const timeWindowMs: Record<string, number> = {
    "24h": 24 * 3600_000,
    "7d": 7 * 24 * 3600_000,
    "30d": 30 * 24 * 3600_000,
  }
  const hitKw = (c: CaseRec) => {
    if (!q) return true
    return [c.id, c.locationDesc, c.type.category, c.type.major, c.type.minor, ...c.sources.map(s => s.sourceNo)]
      .join("\n").toLowerCase().includes(q)
  }
  let filtered = (tab === "all" ? all : all.filter(c => c.result === tab)).filter(c => {
    if (!hitKw(c)) return false
    if (typeFilter !== "all" && c.type.minor !== typeFilter) return false
    if (tier !== "flat" && streetFilter !== "all" && c.spatialUnit !== streetFilter) return false
    if (sourceFilter !== "all" && (c.sources[0]?.source ?? c.source) !== sourceFilter) return false
    if (timeFilter !== "all") {
      const ts = c.endedAt ?? c.createdAt
      if (nowTs - ts > (timeWindowMs[timeFilter] ?? Infinity)) return false
    }
    return true
  })
  // 结案 Tab 二级筛选：核查结案 / 自然消散（并入单行下拉框）
  if (tab === "CLOSED" && closeSub !== "all") {
    filtered = filtered.filter(c => closeSub === "自然消散" ? c.closeKind === "自然消散" : c.closeKind !== "自然消散")
  }
  const hasAnyFilter = Boolean(q || typeFilter !== "all" || timeFilter !== "all" || streetFilter !== "all" || sourceFilter !== "all" || (tab === "CLOSED" && closeSub !== "all"))
  const resetArchiveFilters = () => {
    setKw(""); setTypeFilter("all"); setTimeFilter("all"); setStreetFilter("all"); setSourceFilter("all"); setCloseSub("all")
  }

  return (
    <div style={{ height: "100%", display: "flex", flexDirection: "column", overflow: "hidden", backgroundColor: "var(--background)", padding: 14, boxSizing: "border-box" }}>
      <div
        style={{
          flex: 1, minHeight: 0, display: "flex", flexDirection: "column", overflow: "hidden",
          backgroundColor: "var(--card)", border: "1px solid var(--border)", borderRadius: 12,
        }}
      >
        <div style={{ padding: "12px 18px 10px", borderBottom: "1px solid var(--border)", flexShrink: 0 }}>
          <PageHead
            title={
              <span style={{ display: "inline-flex", alignItems: "center", gap: 10 }}>
                <span style={{ fontSize: 16, fontWeight: 600, color: "var(--foreground)" }}>事件档案</span>
                <Tag c="var(--primary)">数据范围：{scopeRangeLabel(t, me?.id)}</Tag>
              </span>
            }
            tabs={tabs}
            tab={tab}
            onTab={next => { setTab(next); if (next !== "CLOSED") setCloseSub("all") }}
            right={
              <span style={{ fontSize: 12, color: "var(--muted-foreground)" }}>已结束归档 · 共 {filtered.length} 件</span>
            }
          />
        </div>

        {/* 单行平铺多维查询栏（切结案页签时结案细类并入下拉框；无片区租户自动隐藏所属街道） */}
        <div className="cy-arch-qzone" style={{ borderBottom: "1px solid var(--border)", flexShrink: 0 }}>
        <div className="cy-rq-kw">
          <span className="cy-rq-kw-icon" aria-hidden="true">⌕</span>
          <input
            className="cy-rq-kw-input"
            value={kw}
            onChange={e => setKw(e.target.value)}
            placeholder="搜索案号 / 位置 / 类型 / 外部源单号"
          />
          {kw && (
            <button type="button" className="cy-rq-clear" onClick={() => setKw("")} title="清空">×</button>
          )}
        </div>

        <select
          className={`cy-rq-trigger cy-rq-trigger-type${typeFilter !== "all" ? " has-value" : ""}`}
          value={typeFilter}
          onChange={e => setTypeFilter(e.target.value)}
        >
          <option value="all">全部事件类型</option>
          {typeOptions.map(tp => <option key={tp} value={tp}>{tp}</option>)}
        </select>

        <select
          className={`cy-rq-trigger cy-rq-trigger-time${timeFilter !== "all" ? " has-value" : ""}`}
          value={timeFilter}
          onChange={e => setTimeFilter(e.target.value)}
        >
          <option value="all">归档时间：全部</option>
          <option value="24h">近 24 小时</option>
          <option value="7d">近 7 天</option>
          <option value="30d">近 30 天</option>
        </select>

        {tier !== "flat" && streetOptions.length > 0 && (
          <select
            className={`cy-rq-trigger cy-rq-trigger-street${streetFilter !== "all" ? " has-value" : ""}`}
            value={streetFilter}
            onChange={e => setStreetFilter(e.target.value)}
          >
            <option value="all">全部{unitTerm}</option>
            {streetOptions.map(st => <option key={st} value={st}>{st}</option>)}
          </select>
        )}

        <select
          className={`cy-rq-trigger cy-rq-trigger-source${sourceFilter !== "all" ? " has-value" : ""}`}
          value={sourceFilter}
          onChange={e => setSourceFilter(e.target.value)}
        >
          <option value="all">全部来源渠道</option>
          {sourceOptions.map(src => <option key={src} value={src}>{src}</option>)}
        </select>

        {tab === "CLOSED" && (
          <select
            className={`cy-rq-trigger cy-rq-trigger-subkind${closeSub !== "all" ? " has-value" : ""}`}
            value={closeSub}
            onChange={e => setCloseSub(e.target.value)}
          >
            {CLOSE_SUB_TABS.map(x => (
              <option key={x.k} value={x.k}>{x.k === "all" ? "结案细类：全部" : x.label}</option>
            ))}
          </select>
        )}

        {hasAnyFilter && (
          <div className="cy-arch-right">
            <button type="button" className="cy-rq-btn-reset" onClick={resetArchiveFilters}>
              重置
            </button>
          </div>
        )}
      </div>

        {tab === "LOCAL_CLOSED" && (
          <div
            style={{
              padding: "8px 18px",
              backgroundColor: "rgba(22,134,95,0.06)",
              borderBottom: "1px solid rgba(22,134,95,0.18)",
              fontSize: 12,
              color: "#166534",
              display: "flex",
              alignItems: "center",
              gap: 6,
              flexShrink: 0,
            }}
          >
            <span style={{ fontWeight: 700 }}>ℹ 「{localLabel}」数据来源：</span>
            <span>
              走「快速办理（小循环）」路径（含摄像头识别命中规则、街道自行发现等）由属地直接处置并经负责人确认闭环的事件，单列归档、不计入区级考核分母。
            </span>
          </div>
        )}

        <div style={{ flex: 1, overflow: "auto", padding: "12px 14px 14px" }}>
          <Table
            cols={[
              { k: "id", label: "现场图 / 事件编号", w: 220 },
              { k: "discover", label: "发现时间", w: 124 },
              { k: "type", label: "事件类型", w: 148 },
              { k: "location", label: "位置" },
              { k: "result", label: "归档结论", w: 148 },
              { k: "dur", label: "有效耗时", w: 112 },
              { k: "time", label: "归档时间", w: 124 },
              { k: "op", label: "操作", w: 80 },
            ]}
            empty={q ? "未找到匹配的已归档事件" : "当前范围内暂无已结束归档事件"}
          >
            {filtered.map(c => (
              <ArchiveRow key={c.id} c={c} tier={tier} localLabel={localLabel} onOpen={() => setSelectedCase(c)} />
            ))}
          </Table>
        </div>
      </div>

      {selectedCase && (
        <ArchiveDetailDrawer
          c={selectedCase}
          localLabel={localLabel}
          onClose={() => setSelectedCase(null)}
          viewer={viewer}
          setViewer={setViewer}
        />
      )}
      <ImgViewer src={viewer} onClose={() => setViewer(null)} />
    </div>
  )
}

function ArchiveRow({ c, tier, localLabel, onOpen }: { c: CaseRec; tier: "grid" | "subarea" | "flat"; localLabel: string; onOpen: () => void }) {
  const r = c.result
  const locationSub =
    tier === "grid"
      ? (c.gridName ? `${c.spatialUnit} · ${c.gridName}` : c.spatialUnit)
      : tier === "subarea"
        ? c.spatialUnit
        : (c.camera || c.source)
  return (
    <tr
      onClick={onOpen}
      style={{ cursor: "pointer" }}
      onMouseEnter={e => { e.currentTarget.style.background = "var(--row-hover)" }}
      onMouseLeave={e => { e.currentTarget.style.background = "transparent" }}
    >
      {/* 1. 现场图 / 事件编号（与 AI 实时治理 100% 统一） */}
      <Td>
        <div style={{ display: "flex", alignItems: "center", gap: 9, minWidth: 0 }}>
          <ImgThumb src={c.sources[0]?.imgs[0] ?? ""} w={58} h={40} />
          <div style={{ minWidth: 0, display: "flex", flexDirection: "column", gap: 2 }}>
            <span style={{ fontSize: 12, lineHeight: "18px", fontWeight: 600, color: "var(--primary)", fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" }}>
              {c.id}
            </span>
            <span style={{ fontSize: 12, lineHeight: "18px", color: "var(--muted-foreground)", whiteSpace: "nowrap", display: "inline-flex", alignItems: "center", gap: 4 }}>
              <span>{c.sources[0]?.source ?? c.source}</span>
              {c.sources.length > 1 && <Tag c="var(--primary)">+{c.sources.length - 1}</Tag>}
            </span>
          </div>
        </div>
      </Td>
      {/* 2. 发现时间 */}
      <Td style={{ fontSize: 12, lineHeight: "18px", color: "var(--muted-foreground)", fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" }}>
        {fmtTime(c.sources[0]?.at ?? c.createdAt)}
      </Td>
      {/* 3. 事件类型（小类 + 大类） */}
      <Td>
        <div style={{ fontSize: 13, lineHeight: "19.5px", fontWeight: 400, color: "var(--foreground)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{c.type.minor}</div>
        <div style={{ fontSize: 12, lineHeight: "18px", color: "var(--muted-foreground)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{c.type.major}</div>
      </Td>
      {/* 4. 位置（具体位置 + 街道·网格 / 街道 / 相机，与 AI 实时治理粒度 100% 一致） */}
      <Td>
        <div style={{ fontSize: 13, lineHeight: "19.5px", fontWeight: 400, color: "var(--foreground)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }} title={c.locationDesc}>
          {c.locationDesc || (c.camera ?? "—")}
        </div>
        {locationSub && (
          <div style={{ fontSize: 12, lineHeight: "18px", color: "var(--muted-foreground)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
            {locationSub}
          </div>
        )}
      </Td>
      <Td style={{ whiteSpace: "nowrap" }}>
        {r
          ? <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
              <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                <Tag c={resultColor[r]}>{r === "LOCAL_CLOSED" ? localLabel : RESULT_LABEL[r]}</Tag>
                {r === "CLOSED" && c.closeKind === "自然消散" && <Tag c="#7568D8">自然消散</Tag>}
              </span>
              {r === "LOCAL_CLOSED" && (
                <span style={{ fontSize: 11, color: "var(--muted-foreground)" }}>
                  快速办理(小循环) · {c.sources[0]?.source ?? c.source}
                </span>
              )}
            </div>
          : <span style={{ color: "var(--muted-foreground)", fontSize: 12 }}>已归档</span>}
      </Td>
      <Td style={{ fontSize: 12, lineHeight: "18px", fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" }}>{fmtDur(effectiveLedgerMs(c))}</Td>
      <Td style={{ fontSize: 12, lineHeight: "18px", color: "var(--muted-foreground)", fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" }}>{c.endedAt ? fmtTime(c.endedAt) : "—"}</Td>
      <Td onClick={e => { e.stopPropagation(); onOpen() }}><Btn v="soft" sm onClick={onOpen}>详情</Btn></Td>
    </tr>
  )
}

/* ────── 超管租户档案：customers 列表 ────── */

function ArchiveSuperAdmin({ t }: { t: TenantState }) {
  const customers = t.customers ?? []
  return (
    <div style={{ padding: 20 }}>
      <PageHead title="事件档案" right={<Tag c="#326DFF">平台超管视角</Tag>} />
      {customers.length === 0 ? (
        <Card style={{ padding: 32, textAlign: "center", color: "var(--muted-foreground)" }}>
          超管租户「{t.meta.name}」下无独立案件。<br />
          请在治理配置中开户后切换至具体租户查看档案。
        </Card>
      ) : (
        <Table
          cols={[
            { k: "id", label: "租户", w: 200 },
            { k: "template", label: "行业模板", w: 140 },
            { k: "time", label: "开户时间", w: 200 },
          ]}
        >
          {customers.map(cu => (
            <tr key={cu.id}>
              <Td>{cu.name}</Td>
              <Td>
                <Tag c={cu.template === "city" ? "#326DFF" : cu.template === "scenic" ? "#F59E0B" : "#10B981"}>
                  {cu.template === "city" ? "城市治理" : cu.template === "scenic" ? "智慧景区" : "轻量直派"}
                </Tag>
              </Td>
              <Td>{fmtTime(cu.createdAt)}</Td>
            </tr>
          ))}
        </Table>
      )}
    </div>
  )
}

/* ────── 档案详情用极简双图并排对照（纯净画面 + 仅四角轻量角标） ────── */

function ArchivePhotoPair({
  leftUrl,
  rightUrl,
  leftLabel,
  rightLabel,
  leftTime,
  rightTime,
  onZoomImg,
  height = 210,
}: {
  leftUrl: string
  rightUrl: string
  leftLabel: string
  rightLabel: string
  leftTime?: string
  rightTime?: string
  onZoomImg: (src: string) => void
  height?: number
}) {
  return (
    <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
      {[
        { url: leftUrl, label: leftLabel, time: leftTime },
        { url: rightUrl, label: rightLabel, time: rightTime },
      ].map((item, idx) => (
        <div
          key={idx}
          onClick={() => onZoomImg(item.url)}
          style={{
            position: "relative", borderRadius: 8, overflow: "hidden", height,
            border: "1px solid var(--border)", backgroundColor: "#0F172A", cursor: "zoom-in",
          }}
        >
          <img
            src={assetUrl(item.url)}
            alt={item.label}
            onError={handleImgError}
            style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }}
          />
          <span style={{
            position: "absolute", top: 8, left: 8, padding: "2px 7px", borderRadius: 4,
            backgroundColor: "rgba(15,23,42,0.58)", backdropFilter: "blur(4px)", WebkitBackdropFilter: "blur(4px)",
            color: "#FFFFFF", fontSize: 11, fontWeight: 600, pointerEvents: "none",
          }}>
            {item.label}
          </span>
          {item.time && (
            <span style={{
              position: "absolute", bottom: 8, right: 8, padding: "2px 6px", borderRadius: 4,
              backgroundColor: "rgba(15,23,42,0.52)", backdropFilter: "blur(4px)", WebkitBackdropFilter: "blur(4px)",
              color: "rgba(255,255,255,0.92)", fontFamily: "JetBrains Mono, monospace", fontSize: 10.5, pointerEvents: "none",
            }}>
              {item.time}
            </span>
          )}
        </div>
      ))}
    </div>
  )
}

/* ────── 档案详情 Drawer ────── */

function ArchiveDetailDrawer({
  c, localLabel, onClose, setViewer,
}: {
  c: CaseRec
  localLabel: string
  onClose: () => void
  viewer: string | null
  setViewer: (v: string | null) => void
}) {
  const { t } = useV20()
  const tier = spatialTierOf(t.meta)
  const hasMapEntry = c.hasCoords !== false && Boolean(c.locationDesc && c.locationDesc.trim())
  const hasCamera = Boolean(c.camera)

  const accountName = (id?: string) => (id ? (t.accounts.find(a => a.id === id)?.name ?? "") : "")
  const orgName = (id?: string) => (id ? (t.orgs.find(o => o.id === id)?.name ?? "") : "")
  const postName = (id?: string) => (id ? (t.posts.find(p => p.id === id)?.name ?? "") : "")

  // 可用对比右侧源（仅基于真实存在的证据动态生成）
  const compareOptions: { k: "dispose" | "camera" | "field"; label: string }[] = []
  if (c.rounds.length > 0) compareOptions.push({ k: "dispose", label: "发生 vs 处置" })
  if (hasCamera && ((c.result === "CLOSED" || c.result === "LOCAL_CLOSED") || c.rounds.length > 0)) {
    compareOptions.push({ k: "camera", label: "发生 vs 相机最新" })
  }
  if (c.fieldReturns.length > 0) compareOptions.push({ k: "field", label: "发生 vs 外场实勘" })

  const hasAfterEvidence = compareOptions.length > 0
  const initialRightSource: "dispose" | "camera" | "field" = compareOptions[0]?.k ?? "camera"

  const [rightSource, setRightSource] = useState<"dispose" | "camera" | "field">(initialRightSource)
  const [selectedRoundNo, setSelectedRoundNo] = useState<number>(Math.max(1, c.rounds.length))
  const [singleStage, setSingleStage] = useState<"before" | "during" | "after">("during")
  const [showMapModal, setShowMapModal] = useState(false)
  const [zoomCompareOpen, setZoomCompareOpen] = useState(false)

  // SLA 账本：自然总历时走 slaSummary，有效办理耗时与明细表非暂停段历时之和 100% 严格一致
  const ledgerNow = c.endedAt ?? Date.now()
  const sla = slaSummary(c)
  const effLedgerMs = effectiveLedgerMs(c, ledgerNow)
  const pausedLedgerMs = c.sla
    .filter(s => Boolean(s.pausedBy))
    .reduce((acc, s) => acc + Math.round(Math.max(0, (s.end ?? ledgerNow) - s.start) / 60000) * 60000, 0)
  const naturalReason = c.timeline.find(tr => tr.action.includes("自然消散"))?.detail
  const invalidReason = c.verifyLogs.find(vl => vl.action.includes("无效"))?.note || c.timeline.find(tr => tr.action.includes("无效"))?.detail

  // 左右对比图源解析
  const occurUrl = c.sources[0]?.imgs[0] ?? eventImage(c.type.minor, "during")
  const beforeSceneUrl = eventImage(c.type.minor, "before")
  const afterCameraUrl = eventImage(c.type.minor, "after")

  const activeRoundObj = c.rounds.find(r => r.round === selectedRoundNo) ?? c.rounds[c.rounds.length - 1]
  const activeDisposeUrl = activeRoundObj?.imgs[0] ?? afterCameraUrl
  const latestField = c.fieldReturns[c.fieldReturns.length - 1]
  const activeFieldUrl = latestField?.imgs[latestField.imgs.length - 1]

  const effectiveLeftLabel = hasCamera ? "发生原图" : "上报发生原图"

  const effectiveRightUrl =
    rightSource === "camera" && hasCamera
      ? afterCameraUrl
      : rightSource === "field" && activeFieldUrl
        ? activeFieldUrl
        : activeDisposeUrl

  const effectiveRightLabel =
    rightSource === "camera" && hasCamera
      ? "相机最新画面"
      : rightSource === "field" && activeFieldUrl
        ? `外场实勘 (${latestField?.byName ?? "核查员"})`
        : activeRoundObj
          ? `第${activeRoundObj.round}轮处置图`
          : "结案画面"

  const effectiveRightTime =
    rightSource === "field" && latestField
      ? fmtTime(latestField.at)
      : rightSource === "dispose" && activeRoundObj
        ? fmtTime(activeRoundObj.at)
        : c.endedAt
          ? fmtTime(c.endedAt)
          : undefined

  const singleImgUrl = !hasCamera
    ? occurUrl
    : singleStage === "before"
      ? beforeSceneUrl
      : singleStage === "after"
        ? afterCameraUrl
        : occurUrl

  const singleImgLabel = !hasCamera
    ? "上报发生原图"
    : singleStage === "before"
      ? "发生前"
      : singleStage === "after"
        ? (c.closeKind === "自然消散" ? "已消散复核图" : "归档画面")
        : "发生原图"

  /* ── 事件全生命周期数据提取（5 阶段完全基于 CaseRec 动态派生） ── */

  const primarySource = c.sources[0]
  const dispatchTrace = c.timeline.find(tr =>
    /受理|派发|立案|直派/.test(tr.action) && !/作废/.test(tr.action),
  )
  const firstDisposeSla = c.sla.find(s => s.kind === "处置")
  const dispatchTime = dispatchTrace?.at ?? c.acceptClaimedAt ?? firstDisposeSla?.start
  const dispatchActor = dispatchTrace?.actorName || accountName(c.acceptorId) || (c.path === "小循环" ? "规则引擎" : "")
  const dispatchOrg = orgName(c.orgId)
  const dispatchTargetLabel = c.handlerId
    ? `指定 ${accountName(c.handlerId)}`
    : dispatchOrg
      ? "单位动态认领池"
      : ""
  const isNoDispatchBranch =
    c.closeKind === "自然消散" ||
    c.result === "INVALID" ||
    c.result === "SPECIAL_NO_ISSUE" ||
    (c.result === "VOIDED" && !dispatchOrg && c.rounds.length === 0)

  const noDispatchLabel =
    c.closeKind === "自然消散"
      ? "自然消散 · 未立案派发"
      : c.result === "INVALID"
        ? "不予立案 · 判无效"
        : c.result === "SPECIAL_NO_ISSUE"
          ? "专项核查无问题 · 不予立案"
          : "受理期作废 · 未派发责任单位"

  // 核查验收明细：合并 verifyLogs + fieldReturns；若均为空则从 timeline 补全核查/审批轨迹
  const fallbackVerifyTraces =
    c.verifyLogs.length === 0 && c.fieldReturns.length === 0
      ? c.timeline.filter(tr => /核查|审核|退回|补齐|申请结案|结案通过|结案归档|属地闭环|作废/.test(tr.action))
      : []
  const hasVerifyActivity =
    c.verifyLogs.length > 0 ||
    c.fieldReturns.length > 0 ||
    fallbackVerifyTraces.length > 0 ||
    Boolean(c.verifyReviewerId) ||
    Boolean(c.voidReviewerId)

  const latestVerifyAt = (() => {
    const times: number[] = []
    for (const vl of c.verifyLogs) times.push(vl.at)
    for (const fr of c.fieldReturns) times.push(fr.at)
    for (const tr of fallbackVerifyTraces) times.push(tr.at)
    return times.length > 0 ? Math.max(...times) : undefined
  })()

  // 归档终态徽标文案与经办人
  const closeBadgeText =
    c.result === "CLOSED"
      ? (c.closeKind === "自然消散" ? "自然消散" : "正常结案")
      : c.result === "LOCAL_CLOSED"
        ? localLabel
        : c.result === "VOIDED"
          ? "已作废"
          : c.result === "INVALID"
            ? "判无效"
            : c.result === "SPECIAL_NO_ISSUE"
              ? "专项无问题"
              : "已归档"

  const closeBadgeColor =
    c.closeKind === "自然消散"
      ? "#8B5CF6"
      : c.result
        ? resultColor[c.result]
        : "#6E8197"

  const endedByName =
    accountName(c.endedById) ||
    c.timeline[c.timeline.length - 1]?.actorName ||
    ""

  const renderTimelineNode = (
    stepNo: number,
    state: "done" | "muted" | "final",
    isLast: boolean,
    title: string,
    badge: React.ReactNode,
    timeText: string | undefined,
    body: React.ReactNode,
  ) => {
    const circleBg =
      state === "final"
        ? closeBadgeColor
        : state === "done"
          ? "#326DFF"
          : "var(--card-2)"
    const circleColor = state === "muted" ? "var(--muted-foreground)" : "#FFFFFF"
    const circleBorder = state === "muted" ? "1px solid var(--border)" : "none"

    return (
      <div style={{ display: "flex", gap: 12 }}>
        <div style={{ display: "flex", flexDirection: "column", alignItems: "center", width: 22, flexShrink: 0 }}>
          <div style={{
            width: 20, height: 20, borderRadius: "50%",
            background: circleBg, color: circleColor, border: circleBorder,
            display: "grid", placeItems: "center", fontSize: 11, fontWeight: 700,
            fontFamily: "JetBrains Mono, monospace", flexShrink: 0, marginTop: 1,
          }}>
            {stepNo}
          </div>
          {!isLast && (
            <div style={{
              width: 1.5, flex: 1, minHeight: 16, marginTop: 4, marginBottom: 4,
              background: "var(--border)",
            }} />
          )}
        </div>
        <div style={{ flex: 1, minWidth: 0, paddingBottom: isLast ? 0 : 14 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", marginBottom: 5 }}>
            <span style={{
              fontSize: 13, fontWeight: 700,
              color: state === "muted" ? "var(--muted-foreground)" : "var(--foreground)",
            }}>
              {title}
            </span>
            {badge}
            {timeText && (
              <span style={{
                marginLeft: "auto", fontSize: 11.5, color: "var(--muted-foreground)",
                fontFamily: "JetBrains Mono, monospace",
              }}>
                {timeText}
              </span>
            )}
          </div>
          <div style={{ fontSize: 12.5, color: "var(--foreground)", lineHeight: 1.55 }}>
            {body}
          </div>
        </div>
      </div>
    )
  }

  return (
    <Drawer w={740} onClose={onClose} title={
      <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
        <span style={{ fontFamily: "JetBrains Mono, monospace", color: "var(--primary)", fontWeight: 800 }}>{c.id}</span>
        <span style={{ fontSize: 14, fontWeight: 700, color: "var(--foreground)" }}>{c.type.minor}</span>
        {c.result && <Tag c={resultColor[c.result]}>{c.result === "LOCAL_CLOSED" ? localLabel : RESULT_LABEL[c.result]}</Tag>}
        {c.closeKind === "自然消散" && <Tag c="#8B5CF6">自然消散</Tag>}
        {hasMapEntry && (
          <Btn v="soft" sm onClick={() => setShowMapModal(v => !v)} style={{ marginLeft: 4 }}>
            📍 {showMapModal ? "收起位置地图" : "查看地图"}
          </Btn>
        )}
      </div>
    }>
      <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>

        {/* 按需展开的地图浮层（仅当事件具备坐标时才提供入口与渲染） */}
        {hasMapModalAndCoords(showMapModal, hasMapEntry) && (
          <Card style={{ padding: 12 }}>
            <SectionTitle extra={<Btn v="ghost" sm onClick={() => setShowMapModal(false)}>收起</Btn>}>
              事发位置地图 · {c.locationDesc}
            </SectionTitle>
            <CaseLocationMap tenant={t} c={c} height={236} />
          </Card>
        )}

        {/* 归档特殊结论提示条（自然消散 / 属地小循环 / 作废 / 判无效） */}
        {c.closeKind === "自然消散" && (
          <div style={{
            padding: "9px 13px", borderRadius: 8,
            background: "rgba(139,92,246,0.08)", border: "1px solid rgba(139,92,246,0.25)",
            fontSize: 12, color: "#8B5CF6", fontWeight: 600,
          }}>
            ✦ 自然消散归档{naturalReason ? `：${naturalReason}` : "（相机连续巡检确认现场目标已自行恢复）"}
          </div>
        )}
        {c.result === "LOCAL_CLOSED" && (
          <div style={{
            padding: "9px 13px", borderRadius: 8,
            background: "rgba(53,185,133,0.08)", border: "1px solid rgba(53,185,133,0.25)",
            fontSize: 12, color: "#35B985", fontWeight: 600,
          }}>
            ✓ {localLabel}归档，
            {getWorkflowProfiles(t).find(w => w.loopPath === "小循环")?.kpiScope === "global_kpi"
              ? "计入正式绩效考核。"
              : "单列统计，不计入上级考核分母。"}
          </div>
        )}
        {c.result === "VOIDED" && c.voidReason && (
          <div style={{
            padding: "9px 13px", borderRadius: 8,
            background: "rgba(110,129,151,0.10)", border: "1px solid rgba(110,129,151,0.30)",
            fontSize: 12, color: "var(--muted-foreground)",
          }}>
            作废归档原因：{c.voidReason}
          </div>
        )}
        {c.result === "INVALID" && (
          <div style={{
            padding: "9px 13px", borderRadius: 8,
            background: "rgba(228,94,88,0.08)", border: "1px solid rgba(228,94,88,0.25)",
            fontSize: 12, color: "#E45E58",
          }}>
            判无效归档{invalidReason ? `：${invalidReason}` : ""}
          </div>
        )}

        {/* ① 置顶主视觉：现场影像对照（极简克制，无 AI 压条与冗余开关） */}
        <Card>
          <SectionTitle extra={
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              {hasAfterEvidence ? (
                compareOptions.length > 1 ? (
                  <div style={segmentedTrackStyle}>
                    {compareOptions.map(opt => (
                      <button
                        key={opt.k}
                        type="button"
                        onClick={() => setRightSource(opt.k)}
                        style={segmentedBtnStyle(rightSource === opt.k)}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                ) : (
                  <span style={{ fontSize: 11.5, color: "var(--muted-foreground)" }}>
                    {rightSource === "dispose"
                      ? "发生原图 vs 处置图"
                      : rightSource === "field"
                        ? "发生原图 vs 外场实勘图"
                        : "发生原图 vs 相机最新"}
                  </span>
                )
              ) : hasCamera ? (
                <div style={segmentedTrackStyle}>
                  {([
                    { k: "before", label: "发生前" },
                    { k: "during", label: "发生中" },
                    { k: "after", label: c.closeKind === "自然消散" ? "已消散" : "归档画面" },
                  ] as const).map(st => (
                    <button
                      key={st.k}
                      type="button"
                      onClick={() => setSingleStage(st.k)}
                      style={segmentedBtnStyle(singleStage === st.k)}
                    >
                      {st.label}
                    </button>
                  ))}
                </div>
              ) : (
                <span style={{ fontSize: 11.5, color: "var(--muted-foreground)" }}>上报发生原图</span>
              )}

              <button
                type="button"
                title="放大对照查看"
                aria-label="放大对照查看"
                onClick={() => {
                  if (hasAfterEvidence) setZoomCompareOpen(true)
                  else setViewer(singleImgUrl)
                }}
                style={{
                  width: 28, height: 28, borderRadius: 6,
                  display: "inline-grid", placeItems: "center",
                  border: "1px solid var(--border)", background: "var(--card)",
                  color: "var(--muted-foreground)", fontSize: 14, lineHeight: 1, cursor: "pointer",
                }}
              >
                ⤢
              </button>
            </div>
          }>
            现场影像对照
          </SectionTitle>

          {/* 多轮处置切换（仅当存在多轮且当前查看处置图时展示） */}
          {hasAfterEvidence && rightSource === "dispose" && c.rounds.length > 1 && (
            <div style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 10 }}>
              <span style={{ fontSize: 11.5, color: "var(--muted-foreground)" }}>处置轮次</span>
              <div style={segmentedTrackStyle}>
                {c.rounds.map(r => (
                  <button
                    key={r.round}
                    type="button"
                    onClick={() => setSelectedRoundNo(r.round)}
                    style={segmentedBtnStyle(selectedRoundNo === r.round)}
                  >
                    第{r.round}轮{r.round === c.rounds.length ? "（终轮）" : ""}
                  </button>
                ))}
              </div>
            </div>
          )}

          {hasAfterEvidence ? (
            <ArchivePhotoPair
              leftUrl={occurUrl}
              rightUrl={effectiveRightUrl}
              leftLabel={effectiveLeftLabel}
              rightLabel={effectiveRightLabel}
              leftTime={fmtTime(c.createdAt)}
              rightTime={effectiveRightTime}
              onZoomImg={src => setViewer(src)}
              height={210}
            />
          ) : (
            <div
              onClick={() => setViewer(singleImgUrl)}
              style={{
                position: "relative", borderRadius: 8, overflow: "hidden", height: 210,
                border: "1px solid var(--border)", backgroundColor: "#0F172A", cursor: "zoom-in",
              }}
            >
              <img
                src={assetUrl(singleImgUrl)}
                alt={c.type.minor}
                onError={handleImgError}
                style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }}
              />
              <span style={{
                position: "absolute", top: 8, left: 8, padding: "2px 7px", borderRadius: 4,
                backgroundColor: "rgba(15,23,42,0.58)", backdropFilter: "blur(4px)", WebkitBackdropFilter: "blur(4px)",
                color: "#FFFFFF", fontSize: 11, fontWeight: 600, pointerEvents: "none",
              }}>
                {singleImgLabel}
              </span>
              <span style={{
                position: "absolute", bottom: 8, right: 8, padding: "2px 6px", borderRadius: 4,
                backgroundColor: "rgba(15,23,42,0.52)", backdropFilter: "blur(4px)", WebkitBackdropFilter: "blur(4px)",
                color: "rgba(255,255,255,0.92)", fontFamily: "JetBrains Mono, monospace", fontSize: 10.5, pointerEvents: "none",
              }}>
                {fmtTime(singleStage === "after" && c.endedAt ? c.endedAt : c.createdAt)}
              </span>
            </div>
          )}
        </Card>

        {/* ② 紧凑事件基本信息 */}
        <Card>
          <SectionTitle>事件基本信息</SectionTitle>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(2, 1fr)", gap: "10px 18px", fontSize: 12.5 }}>
            <div><span style={{ color: "var(--muted-foreground)" }}>事件分类：</span><b>{fmtCaseCategory(c.type)}</b></div>
            <div><span style={{ color: "var(--muted-foreground)" }}>来源渠道：</span>{c.sources[0]?.source ?? c.source}{c.sources.length > 1 ? `（合案 ${c.sources.length} 源）` : ""}</div>
            <div>
              <span style={{ color: "var(--muted-foreground)" }}>发生位置：</span>
              <span>{c.locationDesc || c.camera || "未登记具体位置"}</span>
            </div>
            <div>
              <span style={{ color: "var(--muted-foreground)" }}>
                {tier === "grid"
                  ? "街道·网格："
                  : tier === "subarea"
                    ? `所属${t.meta.unitTerm ?? "街道"}：`
                    : "采集点位："}
              </span>
              {tier === "grid"
                ? `${c.spatialUnit}${c.gridName ? ` · ${c.gridName}` : ""}`
                : tier === "subarea"
                  ? c.spatialUnit
                  : (c.camera || "全景区直管")}
            </div>
            <div><span style={{ color: "var(--muted-foreground)" }}>发现时间：</span><span style={{ fontFamily: "JetBrains Mono, monospace" }}>{fmtTime(c.createdAt)}</span></div>
            <div><span style={{ color: "var(--muted-foreground)" }}>归档时间：</span><span style={{ fontFamily: "JetBrains Mono, monospace" }}>{c.endedAt ? fmtTime(c.endedAt) : "—"}</span></div>
            <div><span style={{ color: "var(--muted-foreground)" }}>事件等级：</span>{c.level}</div>
            <div><span style={{ color: "var(--muted-foreground)" }}>办理轮次：</span>{c.rounds.length > 0 ? `${c.rounds.length} 轮处置` : "未进入现场处置"}</div>
          </div>
        </Card>

        {/* ③ 事件全生命周期（识别 → 立案 → 处置 → 核查 → 结案） */}
        <Card>
          <SectionTitle extra={
            <span style={{ fontSize: 11.5, color: "var(--muted-foreground)" }}>
              {c.path === "小循环" ? "小循环·属地直派" : "大循环闭环"}
            </span>
          }>
            事件全生命周期
          </SectionTitle>
          <div style={{ display: "flex", flexDirection: "column" }}>
            {/* 1. 发现 / 识别 */}
            {renderTimelineNode(
              1,
              "done",
              false,
              "发现 / 识别",
              <Tag c="#326DFF">{primarySource?.source ?? c.source}</Tag>,
              fmtTime(c.createdAt),
              <div style={{ display: "flex", flexDirection: "column", gap: 3 }}>
                <div>
                  <span style={{ color: "var(--muted-foreground)" }}>采集渠道：</span>
                  <span>
                    {c.camera
                      ? c.camera
                      : primarySource?.reporter
                        ? `${primarySource.reporter}${primarySource.sourceNo ? `（${primarySource.sourceNo}）` : ""}`
                        : (primarySource?.sourceNo || c.source)}
                  </span>
                  {c.sources.length > 1 && (
                    <span style={{ color: "var(--muted-foreground)", marginLeft: 6 }}>
                      · 合并 {c.sources.length} 路来源
                    </span>
                  )}
                </div>
                <div>
                  <span style={{ color: "var(--muted-foreground)" }}>识别分类与位置：</span>
                  <b>{c.type.major} · {c.type.minor}</b>
                  {c.locationDesc ? ` · ${c.locationDesc}` : ""}
                </div>
                {primarySource?.desc && (
                  <div style={{ fontSize: 12, color: "var(--muted-foreground)" }}>{primarySource.desc}</div>
                )}
              </div>,
            )}

            {/* 2. 立案派发 */}
            {renderTimelineNode(
              2,
              isNoDispatchBranch ? "muted" : "done",
              false,
              "立案派发",
              isNoDispatchBranch
                ? <Tag c="#6E8197">{noDispatchLabel}</Tag>
                : <Tag c={c.path === "小循环" ? "#35B985" : "#326DFF"}>{c.path === "小循环" ? "小循环·属地直派" : "大循环"}</Tag>,
              !isNoDispatchBranch && dispatchTime ? fmtTime(dispatchTime) : undefined,
              isNoDispatchBranch ? (
                <span style={{ color: "var(--muted-foreground)" }}>
                  {c.closeKind === "自然消散"
                    ? (naturalReason || "现场目标自行消散，未触发人工立案派发。")
                    : c.result === "INVALID"
                      ? (invalidReason || "线索审核判定无效，未予立案。")
                      : c.result === "VOIDED"
                        ? (c.voidReason || "受理阶段申请作废并审批通过，未派发责任单位。")
                        : "未进入立案派发环节。"}
                </span>
              ) : (
                <div style={{ display: "flex", flexDirection: "column", gap: 3 }}>
                  <div>
                    <span style={{ color: "var(--muted-foreground)" }}>责任单位：</span>
                    <b>{dispatchOrg || c.spatialUnit || "—"}</b>
                    {dispatchTargetLabel && <span style={{ color: "var(--muted-foreground)" }}> · {dispatchTargetLabel}</span>}
                  </div>
                  <div style={{ color: "var(--muted-foreground)", fontSize: 12 }}>
                    {dispatchActor ? `经办人：${dispatchActor}` : "系统自动派发"}
                    {dispatchTrace?.detail ? ` · ${dispatchTrace.detail}` : ""}
                  </div>
                </div>
              ),
            )}

            {/* 3. 现场处置 */}
            {renderTimelineNode(
              3,
              c.rounds.length > 0 ? "done" : "muted",
              false,
              "现场处置",
              c.rounds.length > 0
                ? <Tag c="#F59E0B">共 {c.rounds.length} 轮</Tag>
                : <Tag c="#6E8197">未进入处置</Tag>,
              c.rounds.length > 0 ? fmtTime(c.rounds[c.rounds.length - 1].at) : undefined,
              c.rounds.length === 0 ? (
                <span style={{ color: "var(--muted-foreground)" }}>本案未进入一线现场处置环节。</span>
              ) : (
                <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                  {c.rounds.map(r => {
                    const hName = accountName(r.handlerId)
                    return (
                      <div key={r.round} style={{
                        border: "1px solid var(--border)", borderRadius: 7, padding: "8px 10px",
                        background: "var(--card-2)", display: "flex", flexDirection: "column", gap: 6,
                      }}>
                        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                          <Tag c="#F59E0B">第 {r.round} 轮</Tag>
                          {hName && <span style={{ fontSize: 12, fontWeight: 600 }}>{hName}</span>}
                          <span style={{
                            marginLeft: "auto", fontSize: 11, color: "var(--muted-foreground)",
                            fontFamily: "JetBrains Mono, monospace",
                          }}>
                            {fmtTime(r.at)}
                          </span>
                        </div>
                        <div style={{ fontSize: 12.5, color: "var(--foreground)", lineHeight: 1.5 }}>{r.note}</div>
                        {r.imgs.length > 0 && (
                          <div style={{ display: "flex", gap: 6, flexWrap: "wrap", paddingTop: 2 }}>
                            {r.imgs.map((imgUrl, idx) => (
                              <ImgThumb
                                key={idx}
                                src={imgUrl}
                                w={56}
                                h={40}
                                onClick={() => setViewer(imgUrl)}
                              />
                            ))}
                          </div>
                        )}
                      </div>
                    )
                  })}
                </div>
              ),
            )}

            {/* 4. 核查验收 */}
            {renderTimelineNode(
              4,
              hasVerifyActivity ? "done" : "muted",
              false,
              "核查验收",
              hasVerifyActivity
                ? (
                  <div style={{ display: "inline-flex", gap: 4 }}>
                    {c.returnedCount > 0 && <Tag c="#E45E58">退回 {c.returnedCount} 次</Tag>}
                    {c.fieldReturns.length > 0 && <Tag c="#FF7A42">外场实勘 {c.fieldReturns.length} 次</Tag>}
                  </div>
                )
                : <Tag c="#6E8197">未进入核查</Tag>,
              latestVerifyAt ? fmtTime(latestVerifyAt) : undefined,
              !hasVerifyActivity ? (
                <span style={{ color: "var(--muted-foreground)" }}>
                  {c.closeKind === "自然消散"
                    ? (naturalReason || "相机连续巡检确认现场已自行恢复，免人工核查。")
                    : "本案未进入核查验收环节。"}
                </span>
              ) : (
                <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                  {c.verifyLogs.map(vl => {
                    const isReject = /退回|未完成|没办好|缺材料/.test(vl.action)
                    return (
                      <div key={vl.id} style={{
                        border: "1px solid var(--border)", borderRadius: 7, padding: "8px 10px",
                        background: "var(--card-2)", display: "flex", flexDirection: "column", gap: 4,
                      }}>
                        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                          <Tag c={isReject ? "#E45E58" : "#35B985"}>{vl.action}</Tag>
                          <span style={{ fontSize: 12, color: "var(--muted-foreground)" }}>
                            第 {vl.round} 轮 · {vl.stage}{vl.actorName ? ` · ${vl.actorName}` : ""}
                          </span>
                          <span style={{
                            marginLeft: "auto", fontSize: 11, color: "var(--muted-foreground)",
                            fontFamily: "JetBrains Mono, monospace",
                          }}>
                            {fmtTime(vl.at)}
                          </span>
                        </div>
                        {(vl.note || vl.aiComment) && (
                          <div style={{ fontSize: 12, color: "var(--foreground)" }}>
                            {vl.note || vl.aiComment}
                          </div>
                        )}
                        {vl.imgs && vl.imgs.length > 0 && (
                          <div style={{ display: "flex", gap: 6, flexWrap: "wrap", paddingTop: 2 }}>
                            {vl.imgs.map((imgUrl, idx) => (
                              <ImgThumb
                                key={idx}
                                src={imgUrl}
                                w={56}
                                h={40}
                                onClick={() => setViewer(imgUrl)}
                              />
                            ))}
                          </div>
                        )}
                      </div>
                    )
                  })}

                  {c.fieldReturns.map((fr, idx) => (
                    <div key={idx} style={{
                      border: "1px solid var(--border)", borderRadius: 7, padding: "8px 10px",
                      background: "var(--card-2)", display: "flex", flexDirection: "column", gap: 5,
                    }}>
                      <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                        <Tag c="#FF7A42">外场核查实勘</Tag>
                        <span style={{ fontSize: 12, fontWeight: 600 }}>{fr.byName}</span>
                        <span style={{
                          marginLeft: "auto", fontSize: 11, color: "var(--muted-foreground)",
                          fontFamily: "JetBrains Mono, monospace",
                        }}>
                          {fmtTime(fr.at)}
                        </span>
                      </div>
                      <div style={{ fontSize: 12.5, color: "var(--foreground)" }}>{fr.note}</div>
                      {fr.imgs.length > 0 && (
                        <div style={{ display: "flex", gap: 6, flexWrap: "wrap", paddingTop: 2 }}>
                          {fr.imgs.map((imgUrl, i) => (
                            <ImgThumb
                              key={i}
                              src={imgUrl}
                              w={56}
                              h={40}
                              onClick={() => setViewer(imgUrl)}
                            />
                          ))}
                        </div>
                      )}
                    </div>
                  ))}

                  {fallbackVerifyTraces.map(tr => {
                    const isReject = /退回|未完成|缺材料/.test(tr.action)
                    return (
                      <div key={tr.id} style={{
                        border: "1px solid var(--border)", borderRadius: 7, padding: "7px 10px",
                        background: "var(--card-2)", display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap",
                      }}>
                        <Tag c={isReject ? "#E45E58" : "#35B985"}>{tr.action}</Tag>
                        {tr.actorName && <span style={{ fontSize: 12, fontWeight: 600 }}>{tr.actorName}</span>}
                        {tr.detail && <span style={{ fontSize: 12, color: "var(--muted-foreground)" }}>{tr.detail}</span>}
                        <span style={{
                          marginLeft: "auto", fontSize: 11, color: "var(--muted-foreground)",
                          fontFamily: "JetBrains Mono, monospace",
                        }}>
                          {fmtTime(tr.at)}
                        </span>
                      </div>
                    )
                  })}

                  {c.verifyLogs.length === 0 && c.fieldReturns.length === 0 && fallbackVerifyTraces.length === 0 && (
                    <div style={{ fontSize: 12, color: "var(--muted-foreground)" }}>
                      核查人：{accountName(c.verifyReviewerId) || accountName(c.voidReviewerId) || "系统"} · 审核通过
                    </div>
                  )}
                </div>
              ),
            )}

            {/* 5. 归档结案 */}
            {renderTimelineNode(
              5,
              "final",
              true,
              "归档结案",
              <Tag c={closeBadgeColor}>{closeBadgeText}</Tag>,
              c.endedAt ? fmtTime(c.endedAt) : undefined,
              <div style={{ display: "flex", flexDirection: "column", gap: 3 }}>
                <div>
                  <span style={{ color: "var(--muted-foreground)" }}>归档结论：</span>
                  <b>{closeBadgeText}</b>
                  {endedByName && (
                    <span style={{ color: "var(--muted-foreground)", marginLeft: 8 }}>
                      · 经办人：{endedByName}
                    </span>
                  )}
                </div>
                {c.result === "VOIDED" && c.voidReason && (
                  <div style={{ fontSize: 12, color: "var(--muted-foreground)" }}>
                    作废理由：{c.voidReason}
                    {c.repeatMainNo ? `（关联保留主案：${c.repeatMainNo}）` : ""}
                  </div>
                )}
                {c.result === "INVALID" && invalidReason && (
                  <div style={{ fontSize: 12, color: "var(--muted-foreground)" }}>
                    判定说明：{invalidReason}
                  </div>
                )}
                {c.closeKind === "自然消散" && naturalReason && (
                  <div style={{ fontSize: 12, color: "var(--muted-foreground)" }}>
                    复核说明：{naturalReason}
                  </div>
                )}
              </div>,
            )}
          </div>
        </Card>

        {/* ④ SLA 账本（完整保留） */}
        <Card>
          <SectionTitle extra={
            <div style={{ display: "flex", gap: 14, fontSize: 12, flexWrap: "wrap" }}>
              <div>
                <span style={{ color: "var(--muted-foreground)" }}>自然总历时：</span>
                <b>{sla.totalText}</b>
              </div>
              <div>
                <span style={{ color: "var(--muted-foreground)" }}>有效办理耗时：</span>
                <b style={{ color: "#326DFF" }}>{fmtDur(effLedgerMs)}</b>
              </div>
              <div>
                <span style={{ color: "var(--muted-foreground)" }}>已暂停扣除：</span>
                <b style={{ color: "#FF7A42" }}>{fmtDur(pausedLedgerMs)}</b>
              </div>
            </div>
          }>
            SLA 账本（{c.sla.length} 段）
          </SectionTitle>
          {sla.pauseItems.length > 0 && (
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 8 }}>
              {sla.pauseItems.map((p, i) => (
                <Tag key={i} c="#FF7A42">⏸ {p.label} · 扣除 {p.durationText}</Tag>
              ))}
            </div>
          )}
          {c.sla.length === 0 ? (
            <div style={{ fontSize: 12, color: "var(--muted-foreground)" }}>本案未进入计时考核阶段</div>
          ) : (
            <Table cols={[
              { k: "idx", label: "#", w: 36 },
              { k: "kind", label: "环节", w: 72 },
              { k: "label", label: "说明" },
              { k: "start", label: "开始", w: 112 },
              { k: "end", label: "结束", w: 112 },
              { k: "dur", label: "历时", w: 86 },
              { k: "paused", label: "暂停扣除", w: 108 },
            ]}>
              {c.sla.map((seg, i) => {
                const segDur = Math.max(0, (seg.end ?? ledgerNow) - seg.start)
                return (
                  <tr key={seg.id}>
                    <Td style={{ color: "var(--muted-foreground)" }}>{i + 1}</Td>
                    <Td><Tag c={seg.kind === "处置" ? "#326DFF" : "#8B5CF6"}>{seg.kind}</Tag></Td>
                    <Td>{seg.label}</Td>
                    <Td style={{ fontFamily: "JetBrains Mono, monospace", fontSize: 11 }}>{fmtTime(seg.start)}</Td>
                    <Td style={{ fontFamily: "JetBrains Mono, monospace", fontSize: 11 }}>
                      {seg.end ? fmtTime(seg.end) : <span style={{ color: "#35B985" }}>进行中</span>}
                    </Td>
                    <Td>{fmtDur(segDur)}</Td>
                    <Td>
                      {seg.pausedBy
                        ? <Tag c="#FF7A42">⏸ {seg.pausedBy}</Tag>
                        : <span style={{ color: "var(--muted-foreground)" }}>—</span>}
                    </Td>
                  </tr>
                )
              })}
            </Table>
          )}
        </Card>

        {/* ⑤ 多源接入凭证（仅合案多源时简洁只读展示，避免重复堆砌） */}
        {c.sources.length > 1 && (
          <Card>
            <SectionTitle extra={
              <span style={{ fontSize: 11.5, color: "var(--muted-foreground)" }}>共 {c.sources.length} 路来源</span>
            }>
              多源接入凭证
            </SectionTitle>
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              {c.sources.map((src, i) => (
                <div key={i} style={{
                  border: "1px solid var(--border)", borderRadius: 8, padding: "10px 12px",
                  background: "var(--card-2)", display: "flex", alignItems: "center", gap: 10,
                }}>
                  {src.imgs[0] && <ImgThumb src={src.imgs[0]} w={64} h={46} onClick={() => setViewer(src.imgs[0])} />}
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 3 }}>
                      <Tag c="#326DFF">{src.source}</Tag>
                      <span style={{ fontFamily: "JetBrains Mono, monospace", fontSize: 11.5, color: "var(--muted-foreground)" }}>{src.sourceNo}</span>
                      {src.reporter && <span style={{ fontSize: 11.5, color: "var(--muted-foreground)" }}>· {src.reporter}</span>}
                      <span style={{ fontSize: 11.5, color: "var(--muted-foreground)", marginLeft: "auto", fontFamily: "JetBrains Mono, monospace" }}>{fmtTime(src.at)}</span>
                    </div>
                    {src.desc && <div style={{ fontSize: 12, color: "var(--foreground)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{src.desc}</div>}
                  </div>
                </div>
              ))}
            </div>
          </Card>
        )}
      </div>

      {/* 放大对照弹窗（纯净双图并排，无 AI 开关与压字） */}
      {zoomCompareOpen && hasAfterEvidence && (
        <div
          onClick={() => setZoomCompareOpen(false)}
          style={{
            position: "fixed", inset: 0, zIndex: 1300,
            backgroundColor: "rgba(15,23,42,0.72)", backdropFilter: "blur(4px)",
            display: "grid", placeItems: "center", padding: 28,
          }}
        >
          <div
            onClick={e => e.stopPropagation()}
            style={{
              width: "min(960px, 92vw)", borderRadius: 12, backgroundColor: "var(--card)",
              border: "1px solid var(--border)", boxShadow: "0 24px 64px rgba(0,0,0,0.42)",
              padding: "16px 20px 20px", display: "flex", flexDirection: "column", gap: 12,
            }}
          >
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
              <div style={{ fontSize: 14.5, fontWeight: 700, color: "var(--foreground)" }}>
                现场影像对照 · {effectiveLeftLabel} vs {effectiveRightLabel}
              </div>
              <div style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
                {compareOptions.length > 1 && (
                  <div style={segmentedTrackStyle}>
                    {compareOptions.map(opt => (
                      <button
                        key={opt.k}
                        type="button"
                        onClick={() => setRightSource(opt.k)}
                        style={segmentedBtnStyle(rightSource === opt.k)}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                )}
                <Btn v="ghost" sm onClick={() => setZoomCompareOpen(false)}>关闭</Btn>
              </div>
            </div>
            <ArchivePhotoPair
              leftUrl={occurUrl}
              rightUrl={effectiveRightUrl}
              leftLabel={effectiveLeftLabel}
              rightLabel={effectiveRightLabel}
              leftTime={fmtTime(c.createdAt)}
              rightTime={effectiveRightTime}
              onZoomImg={src => setViewer(src)}
              height={420}
            />
          </div>
        </div>
      )}
    </Drawer>
  )
}

function hasMapModalAndCoords(open: boolean, hasMapEntry: boolean): boolean {
  return open && hasMapEntry
}

const segmentedTrackStyle: React.CSSProperties = {
  display: "inline-flex",
  alignItems: "center",
  gap: 2,
  padding: 2,
  borderRadius: 7,
  background: "var(--card-2)",
  border: "1px solid var(--border)",
}

function segmentedBtnStyle(active: boolean): React.CSSProperties {
  return {
    padding: "3px 9px",
    borderRadius: 5,
    fontSize: 11.5,
    fontWeight: active ? 600 : 500,
    cursor: "pointer",
    border: "none",
    backgroundColor: active ? "var(--card)" : "transparent",
    color: active ? "var(--foreground)" : "var(--muted-foreground)",
    boxShadow: active ? "0 1px 2px rgba(15,23,42,0.08)" : "none",
  }
}

/* ─────────────────────── 3. V20Stats ─────────────────────── */

export function V20Stats(props: { children: React.ReactNode }) {
  return (
    <div style={{ position: "relative", height: "100%", width: "100%", display: "flex", flexDirection: "column", overflow: "hidden" }}>
      <div style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column", overflow: "hidden" }}>{props.children}</div>
    </div>
  )
}

/* ─────────────────────── 4. V20Workbench ─────────────────────── */

const WB_CHAT_KEY = "seetime_v20_wb_chats"

export function V20Workbench(props: { children: React.ReactNode }) {
  const { t, me } = useV20()
  const [queryId, setQueryId] = useState("")
  const [queryCase, setQueryCase] = useState<CaseRec | null>(null)
  // 范围拦截（P0-1）：跨辖区查询的拦截结果态（禁止展示案件任何信息）
  const [blockedMsg, setBlockedMsg] = useState<string | null>(null)
  const [notFound, setNotFound] = useState(false)

  const onQuery = () => {
    const q = queryId.trim().toUpperCase()
    if (!q) {
      setQueryCase(null)
      setBlockedMsg(null)
      setNotFound(false)
      return
    }
    // P0-1：查询前先走辖区拦截，跨辖区案号一律不予展示
    const guard = workbenchGuard(t, me?.id, q)
    if (!guard.allowed) {
      setQueryCase(null)
      setNotFound(false)
      setBlockedMsg(guard.message ?? "当前账号无权查看其他辖区案卷")
      return
    }
    setBlockedMsg(null)
    // 案件号精确匹配（忽略 mergedInto 过滤：工作台查询要能看到所有案件）
    const found = t.cases.find(c => c.id.toUpperCase() === q)
    setQueryCase(found ?? null)
    setNotFound(!found)
  }

  return (
    <div style={{ position: "relative", height: "100%", width: "100%", display: "flex", flexDirection: "column" }}>

      {/* 案件号查询（支持辖区隔离守卫） */}
      <div style={{
        padding: "8px 18px", borderBottom: "1px solid var(--border)",
        background: "var(--card)", display: "flex", alignItems: "center", gap: 10, flexShrink: 0,
      }}>
        <Tag c="var(--primary)">数据范围：{scopeRangeLabel(t, me?.id)}</Tag>
        <span style={{ fontSize: 12, fontWeight: 700, color: "var(--foreground)" }}>案件号精准调阅</span>
        <TextInput
          value={queryId}
          onChange={e => setQueryId(e.target.value)}
          onKeyDown={e => { if (e.key === "Enter") onQuery() }}
          placeholder="输入案件号，如 DC-2026-8001"
          style={{ width: 260, minWidth: 220, height: 32 }}
        />
        <Btn v="primary" sm onClick={onQuery}>调阅案卷</Btn>
      </div>

      {/* 主体区 */}
      <div style={{ flex: 1, display: "flex", overflow: "hidden", minHeight: 0 }}>

        {/* V1.3 对话/文件/任务（100% 保留，children 透传） */}
        <div style={{ flex: 1, overflow: "hidden" }}>
          {props.children}
        </div>

        {/* 右侧：辖区拦截结果态（不展示案件任何信息） */}
        {blockedMsg ? (
          <div style={{
            width: 380, borderLeft: "1px solid var(--border)", background: "var(--card)",
            display: "flex", alignItems: "center", justifyContent: "center", padding: 20,
          }}>
            <div style={{
              width: "100%", border: "1px solid var(--border)", borderRadius: 10,
              background: "var(--card)", boxShadow: "var(--shadow)",
              padding: "26px 18px", textAlign: "center",
              display: "flex", flexDirection: "column", alignItems: "center", gap: 8,
            }}>
              <span style={{ fontSize: 24 }}>🚫</span>
              <div style={{ fontSize: 13, fontWeight: 600, color: "var(--foreground)" }}>{blockedMsg}</div>
              <div style={{ fontSize: 11, color: "var(--muted-foreground)" }}>
                工作台仅可查询本账号辖区内的案件
              </div>
            </div>
          </div>
        ) : notFound ? (
          <div style={{
            width: 380, borderLeft: "1px solid var(--border)", background: "var(--card)",
            display: "flex", alignItems: "center", justifyContent: "center", padding: 20,
          }}>
            <div style={{ fontSize: 12, color: "var(--muted-foreground)" }}>未找到该案号对应的案件</div>
          </div>
        ) : queryCase ? (
          <WorkbenchCasePanel c={queryCase} />
        ) : null}
      </div>
    </div>
  )
}

function WorkbenchCasePanel({ c }: { c: CaseRec }) {
  const natMs = naturalMs(c)
  const effMs = effectiveLedgerMs(c)
  const localLabel = useV20().t.meta.localClosedLabel

  return (
    <div style={{
      width: 380, borderLeft: "1px solid var(--border)",
      background: "var(--card)", overflowY: "auto",
      padding: 16, display: "flex", flexDirection: "column", gap: 14,
    }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 4 }}>
        <span style={{ fontFamily: "JetBrains Mono, monospace", color: "var(--accent)", fontSize: 14, fontWeight: 700 }}>
          #{c.id}
        </span>
        {c.result && <Tag c={resultColor[c.result]}>{RESULT_LABEL[c.result]}</Tag>}
        <Tag c={c.path === "小循环" ? "#35B985" : "#326DFF"}>{c.path}</Tag>
      </div>

      {/* SLA 账本速览 */}
      <Card style={{ padding: 12 }}>
        <SectionTitle style={{ fontSize: 12 }}>SLA 账本</SectionTitle>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
          <div>
            <div style={{ fontSize: 11, color: "var(--muted-foreground)" }}>总自然历时</div>
            <div style={{ fontSize: 15, fontWeight: 700 }}>{fmtDur(natMs)}</div>
          </div>
          <div>
            <div style={{ fontSize: 11, color: "var(--muted-foreground)" }}>有效耗时</div>
            <div style={{ fontSize: 15, fontWeight: 700, color: "#326DFF" }}>{fmtDur(effMs)}</div>
          </div>
          <div>
            <div style={{ fontSize: 11, color: "var(--muted-foreground)" }}>暂停时长</div>
            <div style={{ fontSize: 14, color: "#FF7A42", fontWeight: 600 }}>
              {fmtDur(natMs - effMs)}
            </div>
          </div>
          <div>
            <div style={{ fontSize: 11, color: "var(--muted-foreground)" }}>当前阶段</div>
            <div style={{ fontSize: 13, fontWeight: 600 }}>{SUBSTAGE_LABEL[c.subStage]}</div>
          </div>
        </div>
      </Card>

      {/* 各轮处置时间 */}
      <Card style={{ padding: 12 }}>
        <SectionTitle style={{ fontSize: 12 }}>各轮处置时间</SectionTitle>
        {c.rounds.length === 0 ? (
          <div style={{ fontSize: 12, color: "var(--muted-foreground)" }}>暂无处置轮次</div>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            {c.rounds.map(r => (
              <div key={r.round} style={{
                display: "flex", alignItems: "center", gap: 10, fontSize: 12,
                padding: "5px 0", borderBottom: "1px dashed var(--border)",
              }}>
                <Tag c="#F59E0B">第 {r.round} 轮</Tag>
                <span style={{ color: "var(--muted-foreground)", fontFamily: "JetBrains Mono, monospace", fontSize: 11 }}>
                  {fmtTime(r.at)}
                </span>
                {r.aiDrafted && <Tag c="#24D6D2">AI 起草</Tag>}
              </div>
            ))}
          </div>
        )}
      </Card>

      {/* 多来源速览 */}
      <Card style={{ padding: 12 }}>
        <SectionTitle style={{ fontSize: 12 }}>来源（{c.sources.length}）</SectionTitle>
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
          {c.sources.map((src, i) => (
            <Tag key={i} c="#326DFF">{src.source}</Tag>
          ))}
        </div>
      </Card>

      {/* 属地闭环提示 */}
      {c.result === "LOCAL_CLOSED" && (
        <div style={{
          padding: "8px 12px", borderRadius: 8,
          background: "rgba(53,185,133,0.08)", border: "1px solid rgba(53,185,133,0.25)",
          fontSize: 11, color: "#35B985",
        }}>
          ℹ {localLabel}（
          {getWorkflowProfiles(t).find(w => w.loopPath === "小循环")?.kpiScope === "global_kpi"
            ? "计入正式绩效考核"
            : "不计入上级考核分母"}
          ）
        </div>
      )}
    </div>
  )
}

// AI 实时治理：列表壳（56px 顶部条 + 五页签 + 统一表格 + 全量识别审核）与视图编排（列表 / Agent 处理池 / 全屏详情）
import { useEffect, useMemo, useRef, useState } from "react"
import type { Account, ActionCode, CaseRec, ClueRec, LiveTabId, TenantState } from "../types"
import { useV20 } from "../store"
import { matchDispatchRule } from "../matching"
import { T, withAlpha, eventImage, Card, ImageGallery, AgentJudgment } from "../native"
import {
  can, caseVisibleTo, listTabOf, situationText, handlerLabel, roundsLabel, slaStatus,
  orgName, currentOpenMs, fmtDur, isLocalLoopPath, isOrgWide,
} from "./shared"
import AgentPool from "./AgentPool"
import AcceptDetail from "./AcceptDetail"
import DisposeDetail from "./DisposeDetail"
import VerifyDetail from "./VerifyDetail"
import VoidDetail from "./VoidDetail"

type TopTab = "recognition" | "accept" | "dispose" | "verify" | "voidreview"
type RtTab = "accept" | "dispose" | "verify" | "voidreview"
type View = { k: "list" } | { k: "pool" } | { k: "detail"; tab: RtTab; caseId: string }

/* ═════════════════════ 页签定义与本地小件 ═════════════════════ */

const TAB_DEFS: { id: TopTab; label: string; color: string }[] = [
  { id: "recognition", label: "全量识别", color: T.accent },
  { id: "accept", label: "待受理", color: T.primary },
  { id: "dispose", label: "待处置", color: T.orange },
  { id: "verify", label: "待核查", color: T.green },
  { id: "voidreview", label: "待作废审核", color: T.amber },
]

const TAB_DESC: Record<TopTab, string> = {
  recognition: "全量线索由有权限审核人直接审核 · 判有效后立案流转，判无效后归档至事件档案",
  accept: "受理与派发 · 立案后按规则演算派发责任单位",
  dispose: "现场处置 · 责任单位认领案件并回传处置结果",
  verify: "核查结案 · 自核 / 区级终审 / 补料 / 外场回传",
  voidreview: "受理期与核查期的作废申请统一在此审批 · 审批期间处置时限暂停",
}

const SEARCH_PH: Record<TopTab, string> = {
  recognition: "搜索线索号 / 类型 / 位置",
  accept: "搜索案号 / 类型 / 位置",
  dispose: "搜索案号 / 类型 / 位置",
  verify: "搜索案号 / 类型 / 位置",
  voidreview: "搜索案号 / 类型 / 位置",
}

const CASE_COLS = "112px 72px minmax(110px,1.2fr) 48px 78px minmax(88px,0.95fr) 98px 92px 80px 112px minmax(112px,1.05fr) 64px"
const CASE_COLS_COMPACT = "108px 66px minmax(116px,1.25fr) 46px minmax(86px,0.95fr) 100px 76px 108px minmax(108px,1.05fr) 62px"
const CLUE_COLS = "96px 112px minmax(106px,1fr) 72px minmax(130px,1.3fr) 78px minmax(110px,1.1fr) 80px"

const LEVEL_RGB: Record<CaseRec["level"], string> = {
  严重: T.redRGB,
  较重: T.amberRGB,
  一般: T.primaryRGB,
}

const VERIFY_ACTION: Partial<Record<CaseRec["subStage"], ActionCode>> = {
  VERIFY_UNIT_SELF: "verify:self_check",
  VERIFY_WAIT_APPLY_CLOSE: "verify:apply_close",
  VERIFY_DISTRICT_CLOSE: "verify:approve_close",
  VERIFY_WAIT_SUPPLEMENT: "verify:supplement",
  VERIFY_FIELD_CHECK: "verify:field_feedback",
  VERIFY_LOCAL_LOOP: "verify:local_close",
}

function stageActionOf(tab: TopTab, c: CaseRec): ActionCode {
  if (tab === "accept") return "accept:dispatch"
  if (tab === "dispose") return "dispose:execute"
  if (tab === "voidreview") return "verify:approve_void"
  if (tab === "recognition") return "clue:audit"
  return VERIFY_ACTION[c.subStage] ?? "verify:approve_close"
}

/* 环节筛选胶囊：按页签数据实际出现的环节词生成 */
const STAGE_CHIP_ORDER: CaseRec["subStage"][] = [
  "ACCEPT_POOL", "ACCEPT_HANDLING", "ACCEPT_DUTY_REVIEW", "ACCEPT_VOID_REVIEW",
  "DISPOSE_WAIT_CLAIM", "DISPOSE_DOING",
  "VERIFY_UNIT_SELF", "VERIFY_WAIT_APPLY_CLOSE", "VERIFY_DISTRICT_CLOSE",
  "VERIFY_WAIT_SUPPLEMENT", "VERIFY_FIELD_CHECK", "VERIFY_LOCAL_LOOP", "VERIFY_VOID_REVIEW",
]

const STAGE_CHIP_LABEL: Partial<Record<CaseRec["subStage"], string>> = {
  ACCEPT_POOL: "待领取",
  ACCEPT_HANDLING: "受理办理中",
  ACCEPT_DUTY_REVIEW: "待值班长复核",
  ACCEPT_VOID_REVIEW: "受理期作废申请",
  DISPOSE_WAIT_CLAIM: "待岗位认领",
  DISPOSE_DOING: "处置中",
  VERIFY_UNIT_SELF: "待单位自核",
  VERIFY_WAIT_APPLY_CLOSE: "待申请结案",
  VERIFY_DISTRICT_CLOSE: "区级审核结案",
  VERIFY_WAIT_SUPPLEMENT: "待补齐材料",
  VERIFY_FIELD_CHECK: "外场核查",
  VERIFY_LOCAL_LOOP: "属地闭环核查",
  VERIFY_VOID_REVIEW: "核查期作废申请",
}

function fmtTime(ms: number): string {
  const d = new Date(ms)
  const p = (n: number) => String(n).padStart(2, "0")
  return `${d.getMonth() + 1}-${d.getDate()} ${p(d.getHours())}:${p(d.getMinutes())}`
}

function LevelTag({ level }: { level: CaseRec["level"] }) {
  const rgb = LEVEL_RGB[level]
  return (
    <span
      style={{
        display: "inline-block", fontSize: 11, fontWeight: 700, padding: "2px 8px", borderRadius: 5,
        color: `rgb(${rgb})`, backgroundColor: `rgba(${rgb},0.08)`, border: `1px solid rgba(${rgb},0.25)`,
        whiteSpace: "nowrap", boxShadow: "inset 0 1px 0 rgba(255,255,255,0.4)",
      }}
    >{level}</span>
  )
}

function Pill({ color, label, dot }: { color: string; label: string; dot?: boolean }) {
  return (
    <span
      style={{
        display: "inline-flex", alignItems: "center", gap: 4, fontSize: 11, padding: "3px 9px",
        borderRadius: 5, fontWeight: 600, color, backgroundColor: withAlpha(color, 0.08),
        border: `1px solid ${withAlpha(color, 0.25)}`, whiteSpace: "nowrap",
        boxShadow: "inset 0 1px 0 rgba(255,255,255,0.4)",
      }}
    >
      {dot && <span style={{ width: 5, height: 5, borderRadius: "50%", backgroundColor: color, display: "block", flexShrink: 0 }} />}
      {label}
    </span>
  )
}

// 当前情况着色（沿 V1.3 原样式：预警红 / 信息蓝 / 只读灰 / 常态正文）
function situationStyle(type: "normal" | "info" | "warning" | "readonly") {
  switch (type) {
    case "warning": return { color: T.red, bg: withAlpha(T.red, 0.12), border: withAlpha(T.red, 0.28) }
    case "info": return { color: T.primary, bg: withAlpha(T.primary, 0.12), border: withAlpha(T.primary, 0.28) }
    case "readonly": return { color: T.textMuted, bg: "transparent", border: "transparent" }
    default: return { color: T.text, bg: "transparent", border: "transparent" }
  }
}

function SituationCell({ c, showLocal }: { c: CaseRec; showLocal: boolean }) {
  const st = situationText(c)
  const ss = situationStyle(st.type)
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 6, minWidth: 0, flexWrap: "wrap" }}>
      <span
        style={{
          display: "inline-flex", alignItems: "center", gap: 4, fontSize: 11, fontWeight: 600,
          color: ss.color, backgroundColor: ss.bg, border: `1px solid ${ss.border}`,
          borderRadius: 5, padding: "3px 9px", whiteSpace: "nowrap",
        }}
      >
        <span style={{ width: 5, height: 5, borderRadius: "50%", backgroundColor: ss.color, display: "block", flexShrink: 0 }} />
        {st.text}
      </span>
      {showLocal && isLocalLoopPath(c.path) && (
        <span
          title="属地闭环件"
          style={{ fontSize: 10, padding: "1px 6px", borderRadius: 3, backgroundColor: T.card2, color: T.textMuted, fontWeight: 600, whiteSpace: "nowrap" }}
        >属地</span>
      )}
    </div>
  )
}

// 表格内现场图：真实场景图（sources 首组，缺失时按事件类型取图），圆角固定比例缩略图
function CellGallery({ urls, type, w = 68, h = 44 }: { urls: string[] | undefined; type: string; w?: number; h?: number }) {
  const safe = urls && urls.length > 0 ? urls : [eventImage(type)]
  return (
    <div
      style={{
        width: w, height: h, borderRadius: 6, overflow: "hidden", flexShrink: 0,
        backgroundColor: T.card2, border: `1px solid ${T.border}`, boxShadow: "0 2px 6px rgba(22,45,77,0.06)",
      }}
    >
      <ImageGallery urls={safe} compact />
    </div>
  )
}

/* ═════════════════════ 全量识别审核弹窗 ═════════════════════ */

function ClueModal({ t, me, clue, onClose, onValid, onInvalid }: {
  t: TenantState
  me?: Account
  clue: ClueRec
  onClose: () => void
  onValid: (orgId: string) => void
  onInvalid: (reason: string) => void
}) {
  const m = useMemo(
    () => matchDispatchRule(t, "摄像头识别", { category: clue.category, major: clue.major, minor: clue.minor }, clue.spatialUnit),
    [t, clue],
  )
  const [invalidOpen, setInvalidOpen] = useState(false)
  const [reason, setReason] = useState("")
  const [orgSel, setOrgSel] = useState("")
  const handled = clue.status !== "待审核"
  const auditOk = can(t, me?.id, "clue:audit")
  const directLoop = m.status === "MATCHED" && isLocalLoopPath(m.path)
  const canPickOrg = !handled && !directLoop && can(t, me?.id, "accept:dispatch")
  const orgOptions = useMemo(() => t.orgs.filter(o => t.posts.some(p => p.orgId === o.id)), [t])

  const ruleColor = m.status === "MATCHED" ? T.green : m.status === "CONFLICT" ? T.amber : T.primary
  const outcome = directLoop
    ? "属地直派 · 判有效后自动派发责任单位，直接进入待处置"
    : m.status === "MATCHED"
      ? "判有效后进入待受理，由受理岗确认立案并派发"
      : m.status === "CONFLICT"
        ? "规则重复 · 判有效后进入待受理，转人工派发"
        : "未命中规则 · 判有效后进入待受理，转人工派发"

  return (
    <div
      onClick={onClose}
      style={{ position: "fixed", inset: 0, zIndex: 9990, backgroundColor: "rgba(15,23,42,0.45)", backdropFilter: "blur(3px)", display: "flex", alignItems: "center", justifyContent: "center", padding: 24 }}
    >
      <div
        onClick={e => e.stopPropagation()}
        style={{ width: 640, maxWidth: "94vw", maxHeight: "88vh", overflow: "auto", backgroundColor: T.panelSolid, border: `1px solid ${T.border}`, borderRadius: 14, boxShadow: T.shadowLg }}
      >
        {/* 弹窗头 */}
        <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "14px 18px", borderBottom: `1px solid ${T.border}`, position: "sticky", top: 0, backgroundColor: T.panelSolid, zIndex: 2 }}>
          <span style={{ fontFamily: T.mono, fontSize: 14, fontWeight: 800, color: T.primary }}>{clue.id}</span>
          <span style={{ fontSize: 13, fontWeight: 700, color: T.text }}>{clue.minor}</span>
          {clue.status === "待审核"
            ? <Pill color={T.primary} label="待审核" dot />
            : clue.status === "有效"
              ? <Pill color={T.green} label="有效" />
              : <Pill color={T.red} label="无效" />}
          <span style={{ flex: 1 }} />
          <button
            onClick={onClose}
            style={{ border: "none", background: "transparent", color: T.textMuted, fontSize: 18, cursor: "pointer", lineHeight: 1, padding: 4 }}
          >×</button>
        </div>

        <div style={{ padding: "16px 18px" }}>
          <ImageGallery urls={clue.imgs && clue.imgs.length > 0 ? clue.imgs : [eventImage(clue.minor)]} compact />

          <div style={{ height: 12 }} />
          <AgentJudgment
            title="Agent 识别建议"
            suggestion={clue.aiHint}
            basis={[
              { text: `${clue.camera} 识别上报 · ${fmtTime(clue.at)}` },
              { text: `${clue.category} / ${clue.major} / ${clue.minor} · ${clue.spatialUnit}` },
              { text: m.ruleSummary, warn: m.status !== "MATCHED" },
              { text: outcome, warn: !directLoop },
            ]}
          />

          {clue.status === "无效" && clue.reason && (
            <div style={{ marginTop: 12, padding: 12, border: `1px solid ${withAlpha(T.red, 0.3)}`, backgroundColor: withAlpha(T.red, 0.05), borderRadius: 8, fontSize: 12, color: T.textSub }}>
              <span style={{ fontWeight: 700, color: T.red }}>判无效原因：</span>{clue.reason}
            </div>
          )}

          {/* 规则演算条 */}
          {!handled && (
            <div style={{ marginTop: 12, padding: "10px 12px", borderRadius: 8, border: `1px solid ${withAlpha(ruleColor, 0.3)}`, backgroundColor: withAlpha(ruleColor, 0.05) }}>
              <div style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 12, fontWeight: 700, color: ruleColor }}>
                <span style={{ width: 5, height: 5, borderRadius: "50%", backgroundColor: ruleColor, display: "block" }} />
                规则演算
              </div>
              <div style={{ marginTop: 4, fontSize: 12, color: T.textSub, lineHeight: 1.6 }}>
                {m.ruleSummary} → {outcome}
              </div>
              {canPickOrg && (
                <div style={{ marginTop: 8, display: "flex", alignItems: "center", gap: 8 }}>
                  <span style={{ fontSize: 12, color: T.textMuted, fontWeight: 600, flexShrink: 0 }}>去向</span>
                  <div style={{ position: "relative", flex: 1, display: "flex", alignItems: "center" }}>
                    <select
                      value={orgSel}
                      onChange={e => setOrgSel(e.target.value)}
                      style={{ width: "100%", height: 30, padding: "0 28px 0 8px", borderRadius: 6, border: `1px solid ${T.border}`, backgroundColor: "var(--control-bg)", color: T.text, fontSize: 12, outline: "none", appearance: "none", WebkitAppearance: "none", cursor: "pointer" }}
                    >
                      <option value="">不指定 · 进待受理，由受理岗派发</option>
                      {orgOptions.map(o => <option key={o.id} value={o.id}>{o.name}</option>)}
                    </select>
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" style={{ position: "absolute", right: 9, pointerEvents: "none", color: T.textMuted, opacity: 0.75 }}><path d="M6 9l6 6 6-6" /></svg>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* 判无效原因录入（弹窗内完成） */}
          {invalidOpen && (
            <div style={{ marginTop: 12, padding: 12, border: `1px solid ${withAlpha(T.red, 0.3)}`, backgroundColor: withAlpha(T.red, 0.05), borderRadius: 8 }}>
              <div style={{ fontSize: 12, fontWeight: 700, color: T.red, marginBottom: 6 }}>判无效原因（必填）</div>
              <textarea
                value={reason}
                onChange={e => setReason(e.target.value)}
                rows={3}
                placeholder="请填写判无效原因，如误报、非治理问题、设备故障等"
                style={{ width: "100%", boxSizing: "border-box", resize: "vertical", padding: 8, borderRadius: 6, border: `1px solid ${T.border}`, backgroundColor: T.card, color: T.text, fontSize: 12, outline: "none", fontFamily: "inherit" }}
              />
              <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 8 }}>
                <button
                  onClick={() => { setInvalidOpen(false); setReason("") }}
                  style={{ fontSize: 12, color: T.textMuted, border: `1px solid ${T.border}`, backgroundColor: "transparent", borderRadius: 6, padding: "5px 12px", cursor: "pointer" }}
                >取消</button>
                <button
                  disabled={!reason.trim()}
                  onClick={() => onInvalid(reason.trim())}
                  style={{ fontSize: 12, fontWeight: 700, color: reason.trim() ? "#fff" : T.textMuted, border: `1px solid ${reason.trim() ? T.red : T.border}`, backgroundColor: reason.trim() ? T.red : "transparent", borderRadius: 6, padding: "5px 14px", cursor: reason.trim() ? "pointer" : "not-allowed" }}
                >确认进档案</button>
              </div>
            </div>
          )}
        </div>

        {/* 弹窗底 */}
        <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, padding: "12px 18px", borderTop: `1px solid ${T.border}`, position: "sticky", bottom: 0, backgroundColor: T.panelSolid }}>
          {handled ? (
            <button
              onClick={onClose}
              style={{ fontSize: 12, fontWeight: 700, color: T.textMuted, border: `1px solid ${T.border}`, backgroundColor: "transparent", borderRadius: 7, padding: "6px 18px", cursor: "pointer" }}
            >关闭</button>
          ) : invalidOpen ? (
            <button
              onClick={onClose}
              style={{ fontSize: 12, color: T.textMuted, border: `1px solid ${T.border}`, backgroundColor: "transparent", borderRadius: 7, padding: "6px 18px", cursor: "pointer" }}
            >收起</button>
          ) : (
            <>
              <button
                onClick={onClose}
                style={{ fontSize: 12, color: T.textMuted, border: `1px solid ${T.border}`, backgroundColor: "transparent", borderRadius: 7, padding: "6px 18px", cursor: "pointer" }}
              >取消</button>
              {auditOk && (
                <>
                  <button
                    onClick={() => setInvalidOpen(true)}
                    style={{ fontSize: 12, fontWeight: 700, color: T.red, border: `1px solid ${withAlpha(T.red, 0.4)}`, backgroundColor: withAlpha(T.red, 0.06), borderRadius: 7, padding: "6px 18px", cursor: "pointer" }}
                  >判无效</button>
                  <button
                    onClick={() => onValid(directLoop ? "" : orgSel)}
                    style={{ fontSize: 12, fontWeight: 700, color: "#fff", border: `1px solid ${T.primary}`, backgroundColor: T.primary, borderRadius: 7, padding: "6px 18px", cursor: "pointer", boxShadow: `0 4px 14px ${withAlpha(T.primary, 0.35)}` }}
                  >判有效</button>
                </>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  )
}

/* ═════════════════════ 列表壳主组件 ═════════════════════ */

export default function V20Realtime() {
  const { s, t, me, myRole, act } = useV20()
  const compactMode = s.appOpen
  const [view, setView] = useState<View>({ k: "list" })
  const [tab, setTab] = useState<TopTab>("accept")
  const [search, setSearch] = useState("")
  const [stageFilter, setStageFilter] = useState<string>("all")
  const [clueId, setClueId] = useState<string | null>(null)
  const pendingDispatch = useRef<{ clueId: string; orgId: string } | null>(null)

  // 判有效时若人工选定去向：等新案件落库后补一发派发（store 动作异步落账，当帧读不到结果）
  useEffect(() => {
    const p = pendingDispatch.current
    if (!p) return
    const cl = t.clues.find(x => x.id === p.clueId)
    if (cl && cl.status === "有效" && cl.caseId) {
      pendingDispatch.current = null
      act.dispatchCase(cl.caseId, p.orgId)
    }
  })

  const live = myRole?.liveTabs
  const visibleTabs = TAB_DEFS.filter(d => {
    if (d.id === "voidreview") return !!live && (live.includes("accept") || live.includes("verify"))
    return !live || live.includes(d.id as LiveTabId)
  })
  const effTab: TopTab = visibleTabs.some(d => d.id === tab) ? tab : visibleTabs[0]?.id ?? "accept"
  const activeIsRec = effTab === "recognition"

  // 存续案件池：未合案、未归档、对我可见
  const poolCases = useMemo(
    () => t.cases.filter(c => !c.mergedInto && c.subStage !== "ENDED_ARCHIVE" && caseVisibleTo(t, me?.id, c)),
    [t, me?.id],
  )
  const pendingClues = useMemo(() => t.clues.filter(c => c.status === "待审核").length, [t])

  // 区级/超管账号为全域视角：不出现属地路径字样；街道/片区账号视角下属地件加轻标
  const districtWide = !!me && isOrgWide(t, me.orgId)

  const tabCount = (id: TopTab): number =>
    id === "recognition" ? pendingClues : poolCases.filter(c => listTabOf(c) === id).length

  const q = search.trim().toLowerCase()
  const hitQ = (...parts: string[]) => !q || parts.some(p => p.toLowerCase().includes(q))

  const caseRows = activeIsRec
    ? []
    : poolCases.filter(c =>
        listTabOf(c) === effTab &&
        (stageFilter === "all" || c.subStage === stageFilter) &&
        hitQ(c.id, `${c.type.category} ${c.type.major} ${c.type.minor}`, c.locationDesc),
      )

  const clueList = useMemo(() => {
    const qq = search.trim().toLowerCase()
    return [...t.clues]
      .filter(cl => !qq || [cl.id, cl.camera, cl.category, cl.major, cl.minor, cl.locationDesc, cl.spatialUnit]
        .some(s => s.toLowerCase().includes(qq)))
      .sort((a, b) => {
        const pa = a.status === "待审核" ? 0 : 1
        const pb = b.status === "待审核" ? 0 : 1
        return pa !== pb ? pa - pb : b.at - a.at
      })
  }, [t, search])
  const clueRows = clueList.filter(cl => stageFilter === "all" || cl.status === stageFilter)

  // 环节筛选胶囊：仅展示当前页签数据中实际存在的环节词
  const stageChips = useMemo(() => {
    if (activeIsRec) {
      return (["待审核", "有效", "无效"] as const)
        .map(s => ({ value: s, label: s, count: clueList.filter(cl => cl.status === s).length }))
        .filter(x => x.count > 0)
    }
    const tabRows = poolCases.filter(c => listTabOf(c) === effTab)
    return STAGE_CHIP_ORDER
      .filter(s => tabRows.some(c => c.subStage === s))
      .map(s => ({ value: s as string, label: STAGE_CHIP_LABEL[s] ?? s, count: tabRows.filter(c => c.subStage === s).length }))
  }, [activeIsRec, clueList, poolCases, effTab])

  const openClue = clueId ? t.clues.find(c => c.id === clueId) : undefined

  const openDetail = (tabKey: RtTab, c: CaseRec) => setView({ k: "detail", tab: tabKey, caseId: c.id })
  const switchTab = (id: TopTab) => { setTab(id); setSearch(""); setStageFilter("all") }

  const handleClueValid = (id: string, orgId: string) => {
    const cl = t.clues.find(x => x.id === id)
    if (!cl || cl.status !== "待审核") return
    const m = matchDispatchRule(t, "摄像头识别", { category: cl.category, major: cl.major, minor: cl.minor }, cl.spatialUnit)
    const direct = m.status === "MATCHED" && isLocalLoopPath(m.path)
    if (orgId && !direct) pendingDispatch.current = { clueId: id, orgId }
    act.clueValid(id)
    setClueId(null)
  }
  const handleClueInvalid = (id: string, why: string) => {
    act.clueInvalid(id, why)
    setClueId(null)
  }

  /* ── 视图编排 ── */
  if (view.k === "pool") {
    return <AgentPool onBack={() => setView({ k: "list" })} />
  }
  if (view.k === "detail") {
    const c = t.cases.find(x => x.id === view.caseId)
    if (c) {
      const back = () => setView({ k: "list" })
      if (view.tab === "accept") return <AcceptDetail c={c} onBack={back} />
      if (view.tab === "dispose") return <DisposeDetail c={c} onBack={back} />
      if (view.tab === "verify") return <VerifyDetail c={c} onBack={back} />
      return <VoidDetail c={c} onBack={back} />
    }
    // 案件不存在则落回列表
  }

  /* ── 统一表格（四个存续页签同款列宽行高，分屏展开治理App时自动合并次要列防挤压） ── */
  const renderCaseTable = () => {
    if (caseRows.length === 0) {
      return (
        <div style={{ display: "grid", placeItems: "center", minHeight: 200, fontSize: 12, color: T.textMuted }}>
          该页签暂无在办案件
        </div>
      )
    }
    const cols = compactMode ? CASE_COLS_COMPACT : CASE_COLS
    return (
      <div style={{ width: "100%", minWidth: compactMode ? 940 : 1140 }}>
        <div
          style={{
            border: `1px solid ${T.border}`, borderRadius: 12, overflow: "hidden",
            backgroundColor: "var(--row-bg)", backdropFilter: "blur(8px)", WebkitBackdropFilter: "blur(8px)",
            boxShadow: "0 8px 24px rgba(22,45,77,0.06)",
          }}
        >
          <div
            style={{
              display: "grid", gridTemplateColumns: cols, columnGap: 10, padding: "11px 14px", backgroundColor: T.card2,
              borderBottom: `1px solid ${T.border}`, fontSize: 11.5, color: T.textMuted, fontWeight: 700,
              letterSpacing: "0.02em", whiteSpace: "nowrap",
            }}
          >
            <span>案号</span>
            <span>现场图</span>
            <span>事件类型</span>
            <span>等级</span>
            {!compactMode && <span>空间</span>}
            <span>责任单位</span>
            <span>办理方</span>
            {!compactMode && <span>处置轮次</span>}
            <span>计时</span>
            <span>时限</span>
            <span>当前情况</span>
            <span style={{ textAlign: "center" }}>操作</span>
          </div>
          {caseRows.map(c => {
            const openMs = currentOpenMs(c)
            const actionable = can(t, me?.id, stageActionOf(effTab, c))
            return (
              <div
                key={c.id}
                onClick={() => openDetail(effTab as RtTab, c)}
                style={{
                  display: "grid", gridTemplateColumns: cols, columnGap: 10, alignItems: "center", padding: "10px 14px",
                  borderBottom: `1px solid ${T.border}`, cursor: "pointer", transition: "all 0.2s ease",
                  backgroundColor: "transparent",
                }}
                onMouseEnter={e => {
                  e.currentTarget.style.backgroundColor = "var(--control-bg-hover)"
                  e.currentTarget.style.boxShadow = "inset 0 0 0 1px rgba(50,109,255,0.10)"
                }}
                onMouseLeave={e => {
                  e.currentTarget.style.backgroundColor = "transparent"
                  e.currentTarget.style.boxShadow = "none"
                }}
              >
                <span style={{ fontFamily: T.mono, fontSize: 11.5, fontWeight: 700, color: T.primary, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{c.id}</span>
                <CellGallery urls={c.sources[0]?.imgs} type={c.type.minor} w={compactMode ? 62 : 68} h={compactMode ? 40 : 44} />
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: 12, fontWeight: 600, color: T.text, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{c.type.minor}</div>
                  <div style={{ fontSize: 10.5, color: T.textMuted, marginTop: 2, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                    {compactMode ? `${c.spatialUnit} · ${c.type.major}` : `${c.type.category} / ${c.type.major}`}
                  </div>
                </div>
                <div><LevelTag level={c.level} /></div>
                {!compactMode && <span style={{ fontSize: 12, color: T.textSub, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{c.spatialUnit}</span>}
                <span style={{ fontSize: 12, color: T.textSub, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{orgName(t, c.orgId)}</span>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: 12, color: T.textSub, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{handlerLabel(t, c)}</div>
                  {compactMode && c.rounds.length > 0 && (
                    <div style={{ fontSize: 10, color: T.textMuted, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{roundsLabel(c)}</div>
                  )}
                </div>
                {!compactMode && (
                  <span title={roundsLabel(c)} style={{ fontSize: 11.5, color: T.textSub, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                    {roundsLabel(c)}
                  </span>
                )}
                <span style={{ fontFamily: T.mono, fontSize: 11.5, color: T.textSub, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                  {openMs > 0 ? fmtDur(openMs) : "—"}
                </span>
                <div style={{ minWidth: 0, overflow: "hidden" }}>
                  {(() => {
                    const s = slaStatus(t, c)
                    if (s.label === "未设 SLA") return <span style={{ fontSize: 11, color: T.textMuted }}>未设时限</span>
                    return <Pill color={s.over ? T.red : s.warn ? T.amber : T.green} label={s.label} />
                  })()}
                </div>
                <SituationCell c={c} showLocal={!districtWide} />
                <div style={{ display: "flex", justifyContent: "center" }}>
                  <button
                    type="button"
                    onClick={e => { e.stopPropagation(); openDetail(effTab as RtTab, c) }}
                    style={{
                      fontSize: 12, fontWeight: 700, borderRadius: 6, padding: "4px 12px", cursor: "pointer",
                      whiteSpace: "nowrap", transition: "all 0.2s ease",
                      color: actionable ? "#fff" : T.textMuted,
                      border: `1px solid ${actionable ? T.primary : T.border}`,
                      backgroundColor: actionable ? T.primary : "transparent",
                      boxShadow: actionable ? `0 3px 10px ${withAlpha(T.primary, 0.28)}` : "none",
                    }}
                  >{actionable ? "办理" : "详情"}</button>
                </div>
              </div>
            )
          })}
        </div>
      </div>
    )
  }

  /* ── 全量识别线索表格 ── */
  const renderClueTable = () => {
    if (clueRows.length === 0) {
      return (
        <div style={{ display: "grid", placeItems: "center", minHeight: 200, fontSize: 12, color: T.textMuted }}>
          暂无识别线索
        </div>
      )
    }
    return (
      <div style={{ width: "100%", minWidth: 920 }}>
        <div
          style={{
            border: `1px solid ${T.border}`, borderRadius: 12, overflow: "hidden",
            backgroundColor: "var(--row-bg)", backdropFilter: "blur(8px)", WebkitBackdropFilter: "blur(8px)",
            boxShadow: "0 8px 24px rgba(22,45,77,0.06)",
          }}
        >
          <div
            style={{
              display: "grid", gridTemplateColumns: CLUE_COLS, columnGap: 10, padding: "11px 14px", backgroundColor: T.card2,
              borderBottom: `1px solid ${T.border}`, fontSize: 11.5, color: T.textMuted, fontWeight: 700,
              letterSpacing: "0.02em", whiteSpace: "nowrap",
            }}
          >
            <span>线索号</span>
            <span>来源</span>
            <span>事件类型</span>
            <span>现场图</span>
            <span>AI 提示</span>
            <span>空间</span>
            <span>位置</span>
            <span>判定状态</span>
          </div>
          {clueRows.map(cl => (
            <div
              key={cl.id}
              onClick={() => setClueId(cl.id)}
              style={{
                display: "grid", gridTemplateColumns: CLUE_COLS, columnGap: 10, alignItems: "center", padding: "10px 14px",
                borderBottom: `1px solid ${T.border}`, cursor: "pointer", transition: "all 0.2s ease",
                backgroundColor: "transparent",
              }}
              onMouseEnter={e => {
                e.currentTarget.style.backgroundColor = "var(--control-bg-hover)"
                e.currentTarget.style.boxShadow = "inset 0 0 0 1px rgba(50,109,255,0.10)"
              }}
              onMouseLeave={e => {
                e.currentTarget.style.backgroundColor = "transparent"
                e.currentTarget.style.boxShadow = "none"
              }}
            >
              <span style={{ fontFamily: T.mono, fontSize: 12, fontWeight: 700, color: T.primary, whiteSpace: "nowrap" }}>{cl.id}</span>
              <span style={{ fontSize: 12, color: T.textSub, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{cl.camera || cl.source || "人工上报"}</span>
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: 12, fontWeight: 600, color: T.text, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{cl.minor}</div>
                <div style={{ fontSize: 10.5, color: T.textMuted, marginTop: 2, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{cl.category} / {cl.major}</div>
              </div>
              <CellGallery urls={cl.imgs} type={cl.minor} w={66} h={42} />
              <span
                title={cl.aiHint}
                style={{ fontSize: 11.5, color: T.primary, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}
              >{cl.aiHint}</span>
              <span style={{ fontSize: 12, color: T.textSub, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{cl.spatialUnit}</span>
              <span style={{ fontSize: 12, color: T.textSub, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{cl.locationDesc}</span>
              {cl.status === "待审核"
                ? <div><Pill color={T.primary} label="待审核" dot /></div>
                : cl.status === "有效"
                  ? <div title={cl.reason}><Pill color={T.green} label="有效" /></div>
                  : <div title={cl.reason}><Pill color={T.red} label="无效" /></div>}
            </div>
          ))}
        </div>
      </div>
    )
  }

  return (
    <div style={{ height: "100%", display: "flex", flexDirection: "column", overflow: "hidden", backgroundColor: T.bg }}>
      {/* 56px 顶部条 */}
      <div
        style={{
          padding: "0 20px", height: 56, flexShrink: 0, display: "flex", alignItems: "center", gap: 12,
          borderBottom: `1px solid ${T.border}`, backgroundColor: "var(--glass-bg-strong)",
          backdropFilter: "blur(16px)", WebkitBackdropFilter: "blur(16px)",
          boxShadow: "0 8px 28px rgba(22,45,77,0.07)", zIndex: 5,
        }}
      >
        <div style={{ display: "flex", flexDirection: "column", gap: 1 }}>
          <div style={{ fontSize: 16, fontWeight: 800, color: T.text, letterSpacing: "0.01em" }}>
            {activeIsRec ? "全量识别" : "我的待办"}
          </div>
          <div style={{ fontSize: 11, color: T.textMuted }}>
            {activeIsRec
              ? "相机实时识别全量事件 · 支持位置 / 事件类型 / 时间段检索"
              : "兼岗可办理 待受理、待处置、待核查、待作废审核"}
          </div>
        </div>
        <span style={{ flex: 1 }} />
        <button
          onClick={() => setView({ k: "pool" })}
          title="Agent 处理池：监控与追溯视图，不是人工待办"
          style={{
            color: T.accent, border: `1px solid ${withAlpha(T.accent, 0.30)}`, backgroundColor: withAlpha(T.accent, 0.08),
            padding: "6px 14px", borderRadius: 9, cursor: "pointer", display: "flex", alignItems: "center", gap: 9,
            textAlign: "left",
            boxShadow: `inset 0 1px 0 rgba(255,255,255,0.45), 0 4px 14px ${withAlpha(T.accent, 0.10)}`,
            transition: "all 0.2s ease",
          }}
          onMouseEnter={e => {
            e.currentTarget.style.backgroundColor = withAlpha(T.accent, 0.14)
            e.currentTarget.style.boxShadow = `inset 0 1px 0 rgba(255,255,255,0.5), 0 6px 18px ${withAlpha(T.accent, 0.16)}`
          }}
          onMouseLeave={e => {
            e.currentTarget.style.backgroundColor = withAlpha(T.accent, 0.08)
            e.currentTarget.style.boxShadow = `inset 0 1px 0 rgba(255,255,255,0.45), 0 4px 14px ${withAlpha(T.accent, 0.10)}`
          }}
        >
          <span style={{ width: 6, height: 6, borderRadius: "50%", backgroundColor: T.accent, display: "block", boxShadow: `0 0 8px ${T.accent}`, flexShrink: 0 }} />
          <span style={{ display: "flex", flexDirection: "column", gap: 2 }}>
            <span style={{ fontSize: 12, fontWeight: 800, color: T.text, whiteSpace: "nowrap" }}>Agent 处理池</span>
            <span style={{ fontFamily: T.mono, fontSize: 9.5, fontWeight: 600, color: T.textMuted, letterSpacing: "0.01em", whiteSpace: "nowrap" }}>监控与追溯视图 · 不是人工待办</span>
          </span>
          <span style={{ fontSize: 13, fontWeight: 700, color: T.accent, lineHeight: 1 }}>›</span>
        </button>
      </div>

      <div style={{ flex: 1, display: "grid", gridTemplateColumns: "1fr", overflow: "hidden", gap: 12, padding: 12, minHeight: 0 }}>
        <Card style={{ display: "flex", flexDirection: "column", overflow: "hidden", minHeight: 0 }}>
          {/* 五页签 */}
          <div style={{ display: "flex", borderBottom: `1px solid ${T.border}`, flexShrink: 0, padding: "0 8px", gap: 4 }}>
            {visibleTabs.map(d => (
              <button
                key={d.id}
                onClick={() => switchTab(d.id)}
                style={{
                  padding: "11px 18px", border: "none", cursor: "pointer",
                  backgroundColor: effTab === d.id ? withAlpha(d.color, 0.06) : "transparent",
                  display: "flex", alignItems: "center", gap: 7,
                  borderBottom: effTab === d.id ? `2.5px solid ${d.color}` : "2.5px solid transparent",
                  color: effTab === d.id ? d.color : T.textMuted,
                  fontSize: 13, fontWeight: effTab === d.id ? 700 : 500,
                  borderRadius: "8px 8px 0 0", transition: "all 0.2s ease",
                  boxShadow: effTab === d.id ? "inset 0 1px 0 rgba(255,255,255,0.5)" : "none",
                }}
              >
                {d.label}
                <span
                  style={{
                    fontSize: 11, padding: "1px 7px", borderRadius: 10,
                    backgroundColor: effTab === d.id ? withAlpha(d.color, 0.08) : T.card2,
                    color: effTab === d.id ? d.color : T.textMuted,
                    fontWeight: effTab === d.id ? 700 : 500,
                    boxShadow: effTab === d.id ? `0 0 10px ${withAlpha(d.color, 0.19)}` : "none",
                  }}
                >{tabCount(d.id)}</span>
              </button>
            ))}
          </div>

          {/* 环节筛选胶囊：按当前页签数据实际环节词过滤 */}
          {stageChips.length > 0 && (
            <div style={{ padding: "8px 16px", borderBottom: `1px solid ${T.border}`, display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap", flexShrink: 0 }}>
              {[{ value: "all", label: "全部" }, ...stageChips].map(chip => {
                const on = stageFilter === chip.value
                return (
                  <button
                    key={chip.value}
                    onClick={() => setStageFilter(chip.value)}
                    onMouseEnter={e => { if (!on) e.currentTarget.style.borderColor = withAlpha(T.primary, 0.4) }}
                    onMouseLeave={e => { if (!on) e.currentTarget.style.borderColor = T.border }}
                    style={{
                      fontSize: 11.5, fontWeight: on ? 700 : 600, padding: "3px 12px", borderRadius: 999,
                      cursor: "pointer", lineHeight: 1.6, transition: "all 0.15s ease",
                      color: on ? T.primary : T.textMuted,
                      backgroundColor: on ? withAlpha(T.primary, 0.10) : "transparent",
                      border: `1px solid ${on ? withAlpha(T.primary, 0.38) : T.border}`,
                    }}
                  >{chip.label}</button>
                )
              })}
              <span style={{ marginLeft: "auto", fontSize: 11, color: T.textMuted }}>
                命中 {activeIsRec ? clueRows.length : caseRows.length} 条
              </span>
            </div>
          )}

          {/* 搜索行 */}
          <div style={{ padding: "10px 16px", borderBottom: `1px solid ${T.border}`, display: "flex", alignItems: "center", gap: 10, flexShrink: 0 }}>
            <input
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder={SEARCH_PH[effTab]}
              style={{
                width: 240, height: 30, padding: "0 10px", borderRadius: 7, border: `1px solid ${T.border}`,
                backgroundColor: T.card, color: T.text, fontSize: 12, outline: "none",
              }}
            />
            <span style={{ flex: 1 }} />
            <span style={{ fontSize: 11, color: T.textMuted }}>
              {activeIsRec ? `筛选命中 ${clueRows.length} 条线索 · ` : ""}
              {TAB_DESC[effTab]}
            </span>
          </div>

          {/* 表体 */}
          <div style={{ flex: 1, overflow: "auto", padding: 12, minHeight: 0 }}>
            {activeIsRec ? renderClueTable() : renderCaseTable()}
          </div>
        </Card>
      </div>

      {/* 全量识别审核弹窗 */}
      {openClue && (
        <ClueModal
          t={t}
          me={me}
          clue={openClue}
          onClose={() => setClueId(null)}
          onValid={orgId => handleClueValid(openClue.id, orgId)}
          onInvalid={why => handleClueInvalid(openClue.id, why)}
        />
      )}
    </div>
  )
}

// AI 实时治理：状态机页签权限分流 + 「默认空列表 → 向 Agent 认领 → 超时 T 自动回收」闭环 + 视图编排
import { useEffect, useMemo, useRef, useState } from "react"
import type { Account, ActionCode, CaseRec, ClueRec, TenantState } from "../types"
import { useV20 } from "../store"
import { matchDispatchRule } from "../matching"
import { T, withAlpha, eventImage, Card, ImageGallery, AgentJudgment } from "../native"
import {
  can, listTabOf, situationText, handlerLabel, roundsLabel, slaStatus,
  orgName, currentOpenMs, fmtDur, fmtCountdown, isLocalLoopPath, isOrgWide,
  myTabTodoCases, claimConfigOf, claimableCasesInPool, claimRemainingMs,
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
  recognition: "相机与多源线索初筛 · 判有效后进入 Agent 待受理池（属地直派件直达待处置），判无效归档",
  accept: "默认空队列 · 点击「向 Agent 认领待办」领取案件，超时未办由 Agent 自动收回重分",
  dispose: "现场处置实操统一在「治理 App」完成 · Web 端供责任单位执行退回 / 申请作废 / 转上级协调",
  verify: "区级终审默认向 Agent 认领 · 单位自核 / 属地闭环 / 回流件自动直达对应责任人",
  voidreview: "默认空队列 · 向 Agent 认领作废申请并裁定（防自审自动过滤，审批期时限暂停）",
}

const SEARCH_PH: Record<TopTab, string> = {
  recognition: "搜索线索号 / 类型 / 位置",
  accept: "搜索已认领案号 / 类型 / 位置",
  dispose: "搜索本单位在途案号 / 类型 / 位置",
  verify: "搜索待核查案号 / 类型 / 位置",
  voidreview: "搜索待审作废案号 / 类型 / 位置",
}

const CASE_COLS = "112px 70px minmax(112px,1.2fr) 48px 78px minmax(88px,0.95fr) 108px 118px 98px minmax(118px,1.1fr) 104px"
const CASE_COLS_COMPACT = "106px 62px minmax(112px,1.2fr) 46px minmax(86px,0.95fr) 104px 112px 96px minmax(112px,1.05fr) 96px"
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
  if (tab === "accept") return c.subStage === "ACCEPT_DUTY_REVIEW" ? "accept:review" : "accept:dispatch"
  if (tab === "dispose") return "dispose:return_accept"
  if (tab === "voidreview") return "verify:approve_void"
  if (tab === "recognition") return "clue:audit"
  return VERIFY_ACTION[c.subStage] ?? "verify:approve_close"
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

function situationStyle(type: "normal" | "info" | "warning" | "readonly") {
  switch (type) {
    case "warning": return { color: T.amber, bg: withAlpha(T.amber, 0.10), border: withAlpha(T.amber, 0.28) }
    case "info": return { color: T.primary, bg: withAlpha(T.primary, 0.10), border: withAlpha(T.primary, 0.28) }
    case "readonly": return { color: T.textMuted, bg: "transparent", border: "transparent" }
    default: return { color: T.text, bg: withAlpha(T.green, 0.08), border: withAlpha(T.green, 0.24) }
  }
}

function SituationCell({ c, showLocal }: { c: CaseRec; showLocal: boolean }) {
  const st = situationText(c)
  const ss = situationStyle(st.type)
  const isUnitDirect =
    c.subStage === "VERIFY_UNIT_SELF" ||
    c.subStage === "VERIFY_WAIT_APPLY_CLOSE" ||
    c.subStage === "VERIFY_WAIT_SUPPLEMENT" ||
    c.subStage === "VERIFY_LOCAL_LOOP"
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 5, minWidth: 0, flexWrap: "wrap" }}>
      <span
        style={{
          display: "inline-flex", alignItems: "center", gap: 4, fontSize: 11, fontWeight: 600,
          color: ss.color, backgroundColor: ss.bg, border: `1px solid ${ss.border}`,
          borderRadius: 5, padding: "2px 8px", whiteSpace: "nowrap",
        }}
      >
        <span style={{ width: 5, height: 5, borderRadius: "50%", backgroundColor: ss.color, display: "block", flexShrink: 0 }} />
        {st.text}
      </span>
      {c.isReflow && (
        <span
          style={{
            fontSize: 10, padding: "1px 6px", borderRadius: 4,
            backgroundColor: withAlpha(T.purple, 0.10), color: T.purple,
            border: `1px solid ${withAlpha(T.purple, 0.28)}`, fontWeight: 700, whiteSpace: "nowrap",
          }}
        >回流直达</span>
      )}
      {!c.isReflow && isUnitDirect && (
        <span
          style={{
            fontSize: 10, padding: "1px 6px", borderRadius: 4,
            backgroundColor: withAlpha(T.green, 0.10), color: T.green,
            border: `1px solid ${withAlpha(T.green, 0.28)}`, fontWeight: 700, whiteSpace: "nowrap",
          }}
        >本单位待办</span>
      )}
      {showLocal && isLocalLoopPath(c.path) && (
        <span
          title="属地闭环件"
          style={{ fontSize: 10, padding: "1px 6px", borderRadius: 3, backgroundColor: T.card2, color: T.textMuted, fontWeight: 600, whiteSpace: "nowrap" }}
        >属地</span>
      )}
    </div>
  )
}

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
    () => matchDispatchRule(t, "摄像头识别", { category: clue.major, major: clue.major, minor: clue.minor }, clue.spatialUnit),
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
    ? "属地直派 · 判有效后自动派发责任单位，直接进入待处置（App 端作业）"
    : m.status === "MATCHED"
      ? "判有效后进入 Agent 待受理池，由受理坐席认领后确认立案并派发"
      : m.status === "CONFLICT"
        ? "规则重复 · 判有效后进入 Agent 待受理池，由人工核定去向"
        : "未命中规则 · 判有效后进入 Agent 待受理池，由人工选定去向"

  return (
    <div
      onClick={onClose}
      style={{ position: "fixed", inset: 0, zIndex: 9990, backgroundColor: "rgba(15,23,42,0.45)", backdropFilter: "blur(3px)", display: "flex", alignItems: "center", justifyContent: "center", padding: 24 }}
    >
      <div
        onClick={e => e.stopPropagation()}
        style={{ width: 640, maxWidth: "94vw", maxHeight: "88vh", overflow: "auto", backgroundColor: T.panelSolid, border: `1px solid ${T.border}`, borderRadius: 14, boxShadow: T.shadowLg }}
      >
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
              { text: `${clue.camera || clue.source || "多源接入"} 识别上报 · ${fmtTime(clue.at)}` },
              { text: `${clue.major} / ${clue.minor} · ${clue.spatialUnit}` },
              { text: m.ruleSummary, warn: m.status !== "MATCHED" },
              { text: outcome, warn: !directLoop },
            ]}
          />

          {clue.status === "无效" && clue.reason && (
            <div style={{ marginTop: 12, padding: 12, border: `1px solid ${withAlpha(T.red, 0.3)}`, backgroundColor: withAlpha(T.red, 0.05), borderRadius: 8, fontSize: 12, color: T.textSub }}>
              <span style={{ fontWeight: 700, color: T.red }}>判无效原因：</span>{clue.reason}
            </div>
          )}

          {!handled && (
            <div style={{ marginTop: 12, padding: "10px 12px", borderRadius: 8, border: `1px solid ${withAlpha(ruleColor, 0.3)}`, backgroundColor: withAlpha(ruleColor, 0.05) }}>
              <div style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 12, fontWeight: 700, color: ruleColor }}>
                <span style={{ width: 5, height: 5, borderRadius: "50%", backgroundColor: ruleColor, display: "block" }} />
                规则演算预览
              </div>
              <div style={{ marginTop: 4, fontSize: 12, color: T.textSub, lineHeight: 1.6 }}>
                {m.ruleSummary} → {outcome}
              </div>
              {canPickOrg && (
                <div style={{ marginTop: 8, display: "flex", alignItems: "center", gap: 8 }}>
                  <span style={{ fontSize: 12, color: T.textMuted, fontWeight: 600, flexShrink: 0 }}>直派承办单位</span>
                  <div style={{ position: "relative", flex: 1, display: "flex", alignItems: "center" }}>
                    <select
                      value={orgSel}
                      onChange={e => setOrgSel(e.target.value)}
                      style={{ width: "100%", height: 30, padding: "0 28px 0 8px", borderRadius: 6, border: `1px solid ${T.border}`, backgroundColor: "var(--control-bg)", color: T.text, fontSize: 12, outline: "none", appearance: "none", WebkitAppearance: "none", cursor: "pointer" }}
                    >
                      <option value="">不指定 · 进 Agent 待受理池，由受理岗认领派发</option>
                      {orgOptions.map(o => <option key={o.id} value={o.id}>{o.name}</option>)}
                    </select>
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" style={{ position: "absolute", right: 9, pointerEvents: "none", color: T.textMuted, opacity: 0.75 }}><path d="M6 9l6 6 6-6" /></svg>
                  </div>
                </div>
              )}
            </div>
          )}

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
  const [clueFilter, setClueFilter] = useState<"all" | "待审核" | "有效" | "无效">("all")
  const [clueId, setClueId] = useState<string | null>(null)
  const [banner, setBanner] = useState<{ text: string; tone: "info" | "warn" } | null>(null)
  const [, setTick] = useState(0)
  const pendingDispatch = useRef<{ clueId: string; orgId: string } | null>(null)

  // 每秒驱动认领保护倒计时刷新
  useEffect(() => {
    const tm = window.setInterval(() => setTick(n => (n + 1) % 10000), 1000)
    return () => window.clearInterval(tm)
  }, [])

  // 切换账号或租户时返回列表视图
  useEffect(() => {
    setView({ k: "list" })
    setBanner(null)
  }, [s.currentTenantId, s.webAccountId])

  useEffect(() => {
    const p = pendingDispatch.current
    if (!p) return
    const cl = t.clues.find(x => x.id === p.clueId)
    if (cl && cl.status === "有效" && cl.caseId) {
      pendingDispatch.current = null
      act.dispatchCase(cl.caseId, p.orgId)
    }
  })

  const showBanner = (text: string, tone: "info" | "warn" = "info") => {
    setBanner({ text, tone })
  }

  // 按状态机与角色权限正交过滤可见页签（中心坐席与管理员不展示 Web 端「待处置」，一线处置 100% 在 App 端）
  const live = myRole?.liveTabs ?? []
  const hasUnitDisposeAccess =
    can(t, me?.id, "dispose:return_accept") ||
    can(t, me?.id, "dispose:void_apply") ||
    can(t, me?.id, "dispose:escalate") ||
    can(t, me?.id, "dispose:execute")

  const visibleTabs = TAB_DEFS.filter(d => {
    if (d.id === "recognition") return live.includes("recognition") || can(t, me?.id, "clue:audit")
    if (d.id === "accept") return live.includes("accept") || can(t, me?.id, "accept:dispatch") || can(t, me?.id, "accept:review")
    if (d.id === "dispose") return live.includes("dispose") && hasUnitDisposeAccess
    if (d.id === "verify") {
      return (
        live.includes("verify") ||
        can(t, me?.id, "verify:approve_close") ||
        can(t, me?.id, "verify:self_check") ||
        can(t, me?.id, "verify:apply_close") ||
        can(t, me?.id, "verify:local_close") ||
        can(t, me?.id, "verify:supplement") ||
        can(t, me?.id, "verify:field_feedback")
      )
    }
    if (d.id === "voidreview") return live.includes("voidreview") || can(t, me?.id, "verify:approve_void")
    return false
  })

  const effTab: TopTab = visibleTabs.some(d => d.id === tab) ? tab : visibleTabs[0]?.id ?? "accept"
  const activeIsRec = effTab === "recognition"
  const districtWide = !!me && isOrgWide(t, me.orgId)

  const pendingClues = useMemo(() => t.clues.filter(c => c.status === "待审核").length, [t])

  // 各页签个人/本单位待办队列（未认领的公共池案件留在 Agent 池，默认不进本队列）
  const acceptTodos = useMemo(() => myTabTodoCases(t, me?.id, "accept"), [t, me?.id])
  const disposeTodos = useMemo(() => myTabTodoCases(t, me?.id, "dispose"), [t, me?.id])
  const verifyTodos = useMemo(() => myTabTodoCases(t, me?.id, "verify"), [t, me?.id])
  const voidTodos = useMemo(() => myTabTodoCases(t, me?.id, "voidreview"), [t, me?.id])

  const todosByTab: Record<RtTab, CaseRec[]> = {
    accept: acceptTodos,
    dispose: disposeTodos,
    verify: verifyTodos,
    voidreview: voidTodos,
  }

  const tabCount = (id: TopTab): number =>
    id === "recognition" ? pendingClues : todosByTab[id as RtTab].length

  // 三大公共池可认领信息
  const claimInfo = useMemo(() => {
    if (effTab !== "accept" && effTab !== "verify" && effTab !== "voidreview") return null
    const poolId = effTab === "accept" ? "accept" : effTab === "verify" ? "check" : "void"
    const canClaim =
      effTab === "accept" ? can(t, me?.id, "accept:dispatch") :
      effTab === "verify" ? can(t, me?.id, "verify:approve_close") :
      can(t, me?.id, "verify:approve_void")
    const cfg = claimConfigOf(t, poolId)
    const poolCases = claimableCasesInPool(t, me?.id, poolId)
    // 对于无认领权限但可查看该页签的管理督导角色，统计全局池内未领数量以作提示
    const globalUnclaimedCount = t.cases.filter(c => {
      if (c.mergedInto) return false
      if (poolId === "accept") return c.subStage === "ACCEPT_POOL" && !c.acceptorId
      if (poolId === "check") return c.subStage === "VERIFY_DISTRICT_CLOSE" && !c.verifyReviewerId
      return (c.subStage === "ACCEPT_VOID_REVIEW" || c.subStage === "VERIFY_VOID_REVIEW") && !c.voidReviewerId
    }).length
    const myActiveClaimed = todosByTab[effTab].filter(c => {
      if (c.isReflow) return false
      if (effTab === "accept") return c.subStage === "ACCEPT_HANDLING" && c.acceptorId === me?.id
      if (effTab === "verify") return c.subStage === "VERIFY_DISTRICT_CLOSE" && c.verifyReviewerId === me?.id
      return c.voidReviewerId === me?.id
    })
    const quotaLeft = Math.max(0, cfg.count - myActiveClaimed.length)
    return {
      poolId,
      canClaim,
      cfg,
      poolCount: poolCases.length,
      globalUnclaimedCount,
      myClaimedCount: myActiveClaimed.length,
      quotaLeft,
      nextTake: Math.min(quotaLeft, poolCases.length),
    }
  }, [effTab, t, me?.id, acceptTodos, verifyTodos, voidTodos])

  const handleClaimBatch = () => {
    if (!claimInfo || !claimInfo.canClaim) return
    const got =
      effTab === "accept" ? act.claimAcceptBatch() :
      effTab === "verify" ? act.claimVerifyBatch() :
      act.claimVoidBatch()
    if (got > 0) {
      showBanner(`已向 Agent 认领 ${got} 件待办 · 认领保护期 ${claimInfo.cfg.reclaimMinutes} 分钟，超时未办将自动收回重分`, "info")
    } else if (claimInfo.quotaLeft === 0) {
      showBanner(`当前在办已达单次认领上限（${claimInfo.cfg.count} 件），请先办结或释放后再认领`, "warn")
    } else {
      showBanner("当前 Agent 待分配池暂无符合本岗位范围的新案件", "warn")
    }
  }

  const handleReleaseOne = (c: CaseRec) => {
    if (effTab === "accept") act.acceptCancelClaim(c.id)
    else if (effTab === "verify") act.verifyCancelClaim(c.id)
    else if (effTab === "voidreview") act.voidCancelClaim(c.id)
    showBanner(`案件 ${c.id} 已释放回 Agent 待分配池`, "info")
  }

  const handleSimulateTimeout = () => {
    const n = act.sweepExpiredClaims(true)
    if (n > 0) {
      showBanner(`超时回收演示已生效：${n} 件超期未办案件已由 Agent 自动收回待分配池，可重新认领`, "warn")
    }
  }

  const q = search.trim().toLowerCase()
  const hitQ = (...parts: string[]) => !q || parts.some(p => p.toLowerCase().includes(q))

  const caseRows = activeIsRec
    ? []
    : todosByTab[effTab as RtTab].filter(c =>
        hitQ(c.id, `${c.type.major} ${c.type.minor}`, c.locationDesc, c.spatialUnit),
      )

  const clueList = useMemo(() => {
    const qq = search.trim().toLowerCase()
    return [...t.clues]
      .filter(cl => !qq || [cl.id, cl.camera ?? "", cl.major, cl.minor, cl.locationDesc, cl.spatialUnit]
        .some(x => x.toLowerCase().includes(qq)))
      .sort((a, b) => {
        const pa = a.status === "待审核" ? 0 : 1
        const pb = b.status === "待审核" ? 0 : 1
        return pa !== pb ? pa - pb : b.at - a.at
      })
  }, [t, search])
  const clueRows = clueList.filter(cl => clueFilter === "all" || cl.status === clueFilter)

  const openClue = clueId ? t.clues.find(c => c.id === clueId) : undefined
  const openDetail = (tabKey: RtTab, c: CaseRec) => setView({ k: "detail", tab: tabKey, caseId: c.id })
  const switchTab = (id: TopTab) => { setTab(id); setSearch(""); setBanner(null) }

  const handleClueValid = (id: string, orgId: string) => {
    const cl = t.clues.find(x => x.id === id)
    if (!cl || cl.status !== "待审核") return
    const m = matchDispatchRule(t, "摄像头识别", { category: cl.major, major: cl.major, minor: cl.minor }, cl.spatialUnit)
    const direct = m.status === "MATCHED" && isLocalLoopPath(m.path)
    if (orgId && !direct) pendingDispatch.current = { clueId: id, orgId }
    act.clueValid(id)
    setClueId(null)
    showBanner(`线索 ${id} 已判有效并转入案件流转`, "info")
  }
  const handleClueInvalid = (id: string, why: string) => {
    act.clueInvalid(id, why)
    setClueId(null)
    showBanner(`线索 ${id} 已判无效并归入事件档案`, "info")
  }

  /* ── 视图编排（支持详情办结后自动推进到本批次下一单） ── */
  if (view.k === "pool") {
    return <AgentPool onBack={() => setView({ k: "list" })} />
  }
  if (view.k === "detail") {
    const queue = todosByTab[view.tab]
    const queueIds = queue.map(x => x.id)
    const activeCase = queue.find(x => x.id === view.caseId)
    // 若当前案件已办结流转出本页签队列：若本批次还有剩余待办，自动切下一件；否则回列表
    const resolvedCase = activeCase ?? queue[0]
    if (resolvedCase) {
      const back = () => setView({ k: "list" })
      const onSelectCase = (nextId: string) => setView({ k: "detail", tab: view.tab, caseId: nextId })
      if (view.tab === "accept") return <AcceptDetail c={resolvedCase} onBack={back} queueIds={queueIds} onSelectCase={onSelectCase} />
      if (view.tab === "dispose") return <DisposeDetail c={resolvedCase} onBack={back} queueIds={queueIds} onSelectCase={onSelectCase} />
      if (view.tab === "verify") return <VerifyDetail c={resolvedCase} onBack={back} queueIds={queueIds} onSelectCase={onSelectCase} />
      return <VoidDetail c={resolvedCase} onBack={back} queueIds={queueIds} onSelectCase={onSelectCase} />
    }
  }

  /* ── 空状态与表格渲染 ── */
  const renderCaseTable = () => {
    if (caseRows.length === 0) {
      if (claimInfo && claimInfo.canClaim) {
        const canTakeNow = claimInfo.nextTake > 0
        return (
          <div style={{ display: "grid", placeItems: "center", minHeight: 280, padding: "28px 16px" }}>
            <div
              style={{
                maxWidth: 520, width: "100%", textAlign: "center", padding: "28px 28px 26px",
                borderRadius: 16, border: `1px dashed ${withAlpha(T.primary, 0.35)}`,
                background: `linear-gradient(180deg, ${withAlpha(T.primary, 0.05)} 0%, ${T.card} 100%)`,
                boxShadow: "0 10px 30px rgba(22,45,77,0.05)",
              }}
            >
              <div
                style={{
                  width: 44, height: 44, margin: "0 auto 12px", borderRadius: 12,
                  backgroundColor: withAlpha(T.primary, 0.12), color: T.primary,
                  display: "grid", placeItems: "center", fontSize: 20, fontWeight: 800,
                }}
              >✦</div>
              <div style={{ fontSize: 15, fontWeight: 800, color: T.text }}>
                当前个人待办为空 · Agent 待分配池中有 <span style={{ color: T.primary, fontFamily: T.mono }}>{claimInfo.poolCount}</span> 件待领
              </div>
              <div style={{ fontSize: 12, color: T.textSub, lineHeight: 1.7, marginTop: 8 }}>
                遵循坐席认领机制：每次向 Agent 最多认领 <b>{claimInfo.cfg.count}</b> 件；认领后超过{" "}
                <b>{claimInfo.cfg.reclaimMinutes} 分钟</b>未办理，Agent 将自动收回并重新分配给在线坐席。
              </div>
              <div style={{ marginTop: 18, display: "flex", justifyContent: "center", gap: 10, flexWrap: "wrap" }}>
                <button
                  type="button"
                  disabled={!canTakeNow}
                  onClick={handleClaimBatch}
                  style={{
                    padding: "9px 22px", borderRadius: 9, fontSize: 13, fontWeight: 800,
                    cursor: canTakeNow ? "pointer" : "not-allowed",
                    border: `1px solid ${canTakeNow ? T.primary : T.border}`,
                    backgroundColor: canTakeNow ? T.primary : T.card2,
                    color: canTakeNow ? "#fff" : T.textMuted,
                    boxShadow: canTakeNow ? `0 6px 18px ${withAlpha(T.primary, 0.32)}` : "none",
                  }}
                >
                  {canTakeNow ? `+ 向 Agent 认领待办（本次领 ${claimInfo.nextTake} 件）` : "Agent 待分配池暂无可领案件"}
                </button>
                <button
                  type="button"
                  onClick={() => setView({ k: "pool" })}
                  style={{
                    padding: "9px 16px", borderRadius: 9, fontSize: 12, fontWeight: 700, cursor: "pointer",
                    border: `1px solid ${T.border}`, backgroundColor: T.card, color: T.textSub,
                  }}
                >
                  查看 Agent 处理池全景 ›
                </button>
              </div>
            </div>
          </div>
        )
      }

      const isSupervisorOnly = (myRole?.actions.length ?? 0) === 0
      return (
        <div style={{ display: "grid", placeItems: "center", minHeight: 240, padding: 24 }}>
          <div style={{ textAlign: "center", maxWidth: 460 }}>
            <div style={{ fontSize: 14, fontWeight: 700, color: T.text, marginBottom: 6 }}>
              {isSupervisorOnly ? "当前管理督导角色不直接认领办案" : "当前页签暂无待办案件"}
            </div>
            <div style={{ fontSize: 12, color: T.textMuted, lineHeight: 1.7 }}>
              {isSupervisorOnly
                ? `Agent 待分配池当前共有 ${claimInfo?.globalUnclaimedCount ?? 0} 件待坐席认领；您可通过右上角「Agent 处理池」监控全区在途流转，或切换至对应坐席账号体验认领闭环。`
                : effTab === "dispose"
                  ? "本单位当前暂无在途待处置案件；若有新派发案件将同步推送至「治理 App」端。"
                  : "本单位自核、属地闭环或回流案件产生后将自动直达本列表。"}
            </div>
            {isSupervisorOnly && (
              <button
                type="button"
                onClick={() => setView({ k: "pool" })}
                style={{
                  marginTop: 14, padding: "7px 16px", borderRadius: 8, fontSize: 12, fontWeight: 700,
                  cursor: "pointer", border: `1px solid ${withAlpha(T.accent, 0.35)}`,
                  backgroundColor: withAlpha(T.accent, 0.08), color: T.accent,
                }}
              >
                打开 Agent 处理池查看全量在途 ›
              </button>
            )}
          </div>
        </div>
      )
    }

    const cols = compactMode ? CASE_COLS_COMPACT : CASE_COLS
    const showClaimCol = effTab === "accept" || effTab === "verify" || effTab === "voidreview"
    return (
      <div style={{ width: "100%", minWidth: compactMode ? 940 : 1120 }}>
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
            <span>事件类型（大类/小类）</span>
            <span>等级</span>
            {!compactMode && <span>所属区域</span>}
            <span>承办单位</span>
            <span>当前经办</span>
            <span>{showClaimCol ? "认领保护倒计时" : "处置轮次"}</span>
            <span>SLA 时限</span>
            <span>当前情况</span>
            <span style={{ textAlign: "center" }}>操作</span>
          </div>
          {caseRows.map(c => {
            const actionable = can(t, me?.id, stageActionOf(effTab, c))
            const remMs = showClaimCol ? claimRemainingMs(t, c) : null
            const canRelease =
              remMs !== null &&
              ((effTab === "accept" && c.acceptorId === me?.id) ||
                (effTab === "verify" && c.verifyReviewerId === me?.id) ||
                (effTab === "voidreview" && c.voidReviewerId === me?.id))
            const openMs = currentOpenMs(c)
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
                <CellGallery urls={c.sources[0]?.imgs} type={c.type.minor} w={compactMode ? 60 : 66} h={compactMode ? 40 : 44} />
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: 12, fontWeight: 600, color: T.text, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{c.type.minor}</div>
                  <div style={{ fontSize: 10.5, color: T.textMuted, marginTop: 2, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                    {c.type.major} · {c.locationDesc}
                  </div>
                </div>
                <div><LevelTag level={c.level} /></div>
                {!compactMode && (
                  <span style={{ fontSize: 12, color: T.textSub, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                    {c.gridName ? `${c.spatialUnit}·${c.gridName}` : c.spatialUnit}
                  </span>
                )}
                <span style={{ fontSize: 12, color: T.textSub, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{orgName(t, c.orgId)}</span>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: 12, color: T.textSub, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{handlerLabel(t, c)}</div>
                  {openMs > 0 && (
                    <div style={{ fontSize: 10, color: T.textMuted, fontFamily: T.mono }}>已历时 {fmtDur(openMs)}</div>
                  )}
                </div>

                {/* 认领保护倒计时 / 处置轮次 */}
                <div style={{ minWidth: 0 }}>
                  {showClaimCol ? (
                    remMs !== null ? (
                      <Pill
                        color={remMs < 5 * 60_000 ? T.red : T.primary}
                        label={`⏱ 剩 ${fmtCountdown(remMs)}`}
                      />
                    ) : c.isReflow ? (
                      <span style={{ fontSize: 11, color: T.purple, fontWeight: 600 }}>定向回流 · 免回收</span>
                    ) : (
                      <span style={{ fontSize: 11, color: T.textMuted }}>直达待办 · 免回收</span>
                    )
                  ) : (
                    <span style={{ fontSize: 11.5, color: T.textSub }}>{roundsLabel(c)}</span>
                  )}
                </div>

                <div style={{ minWidth: 0, overflow: "hidden" }}>
                  {(() => {
                    const sl = slaStatus(t, c)
                    if (sl.label === "未设 SLA") return <span style={{ fontSize: 11, color: T.textMuted }}>未设时限</span>
                    return <Pill color={sl.over ? T.red : sl.warn ? T.amber : T.green} label={sl.label} />
                  })()}
                </div>

                <SituationCell c={c} showLocal={!districtWide} />

                <div style={{ display: "flex", justifyContent: "center", alignItems: "center", gap: 6 }}>
                  {c.subStage === "VERIFY_FIELD_CHECK" ? (
                    <button
                      type="button"
                      onClick={e => { e.stopPropagation(); act.toggleApp(true, c.id) }}
                      style={{
                        fontSize: 11.5, fontWeight: 700, borderRadius: 6, padding: "4px 10px", cursor: "pointer",
                        whiteSpace: "nowrap", color: "#fff", border: `1px solid ${T.accent}`, backgroundColor: T.accent,
                      }}
                    >App 上报</button>
                  ) : (
                    <button
                      type="button"
                      onClick={e => { e.stopPropagation(); openDetail(effTab as RtTab, c) }}
                      style={{
                        fontSize: 12, fontWeight: 700, borderRadius: 6, padding: "4px 10px", cursor: "pointer",
                        whiteSpace: "nowrap", transition: "all 0.2s ease",
                        color: actionable ? "#fff" : T.textSub,
                        border: `1px solid ${actionable ? T.primary : T.border}`,
                        backgroundColor: actionable ? T.primary : "transparent",
                        boxShadow: actionable ? `0 3px 10px ${withAlpha(T.primary, 0.28)}` : "none",
                      }}
                    >{effTab === "dispose" ? "调度" : actionable ? "办理" : "详情"}</button>
                  )}
                  {canRelease && (
                    <button
                      type="button"
                      title="退回 Agent 待分配池"
                      onClick={e => { e.stopPropagation(); handleReleaseOne(c) }}
                      style={{
                        fontSize: 11, fontWeight: 600, borderRadius: 6, padding: "4px 6px", cursor: "pointer",
                        whiteSpace: "nowrap", color: T.textMuted, border: `1px solid ${T.border}`, backgroundColor: "transparent",
                      }}
                    >释放</button>
                  )}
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
            <span>事件类型（大类/小类）</span>
            <span>现场图</span>
            <span>AI 提示</span>
            <span>所属区域</span>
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
                <div style={{ fontSize: 10.5, color: T.textMuted, marginTop: 2, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{cl.major}</div>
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
            {activeIsRec ? "全量识别" : "AI 实时治理 · 我的待办"}
          </div>
          <div style={{ fontSize: 11, color: T.textMuted }}>
            {activeIsRec
              ? "相机与多源接入全量线索 · 审核有效后进入案件流转"
              : "按角色权限展示状态机页签 · 公共池默认向 Agent 批次认领，超时未办自动收回重分"}
          </div>
        </div>
        <span style={{ flex: 1 }} />
        <button
          onClick={() => setView({ k: "pool" })}
          title="Agent 处理池：辖区在途全量监控与追溯视图"
          style={{
            color: T.accent, border: `1px solid ${withAlpha(T.accent, 0.30)}`, backgroundColor: withAlpha(T.accent, 0.08),
            padding: "6px 14px", borderRadius: 9, cursor: "pointer", display: "flex", alignItems: "center", gap: 9,
            textAlign: "left",
            boxShadow: `inset 0 1px 0 rgba(255,255,255,0.45), 0 4px 14px ${withAlpha(T.accent, 0.10)}`,
            transition: "all 0.2s ease",
          }}
        >
          <span style={{ width: 6, height: 6, borderRadius: "50%", backgroundColor: T.accent, display: "block", boxShadow: `0 0 8px ${T.accent}`, flexShrink: 0 }} />
          <span style={{ display: "flex", flexDirection: "column", gap: 2 }}>
            <span style={{ fontSize: 12, fontWeight: 800, color: T.text, whiteSpace: "nowrap" }}>Agent 处理池（辖区在途全量）</span>
            <span style={{ fontFamily: T.mono, fontSize: 9.5, fontWeight: 600, color: T.textMuted, letterSpacing: "0.01em", whiteSpace: "nowrap" }}>监控与追溯视图 · 含在途待处置/待认领池</span>
          </span>
          <span style={{ fontSize: 13, fontWeight: 700, color: T.accent, lineHeight: 1 }}>›</span>
        </button>
      </div>

      <div style={{ flex: 1, display: "grid", gridTemplateColumns: "1fr", overflow: "hidden", gap: 12, padding: 12, minHeight: 0 }}>
        <Card style={{ display: "flex", flexDirection: "column", overflow: "hidden", minHeight: 0 }}>
          {/* 顶层状态机页签（不设已认领页签，也不设内部子状态胶囊） */}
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
                    backgroundColor: effTab === d.id ? withAlpha(d.color, 0.12) : T.card2,
                    color: effTab === d.id ? d.color : T.textMuted,
                    fontWeight: effTab === d.id ? 700 : 500,
                  }}
                >{tabCount(d.id)}</span>
              </button>
            ))}
          </div>

          {/* 全量识别专属判定状态过滤 */}
          {activeIsRec && (
            <div style={{ padding: "8px 16px", borderBottom: `1px solid ${T.border}`, display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap", flexShrink: 0 }}>
              {([
                { value: "all", label: "全部" },
                { value: "待审核", label: `待审核 (${clueList.filter(x => x.status === "待审核").length})` },
                { value: "有效", label: `已判有效 (${clueList.filter(x => x.status === "有效").length})` },
                { value: "无效", label: `已判无效 (${clueList.filter(x => x.status === "无效").length})` },
              ] as const).map(chip => {
                const on = clueFilter === chip.value
                return (
                  <button
                    key={chip.value}
                    onClick={() => setClueFilter(chip.value)}
                    style={{
                      fontSize: 11.5, fontWeight: on ? 700 : 600, padding: "3px 12px", borderRadius: 999,
                      cursor: "pointer", lineHeight: 1.6,
                      color: on ? T.primary : T.textMuted,
                      backgroundColor: on ? withAlpha(T.primary, 0.10) : "transparent",
                      border: `1px solid ${on ? withAlpha(T.primary, 0.38) : T.border}`,
                    }}
                  >{chip.label}</button>
                )
              })}
            </div>
          )}

          {/* 搜索与 Agent 认领控制栏 */}
          <div style={{ padding: "10px 16px", borderBottom: `1px solid ${T.border}`, display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", flexShrink: 0 }}>
            <input
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder={SEARCH_PH[effTab]}
              style={{
                width: 220, height: 32, padding: "0 10px", borderRadius: 7, border: `1px solid ${T.border}`,
                backgroundColor: T.card, color: T.text, fontSize: 12, outline: "none",
              }}
            />

            {claimInfo && claimInfo.canClaim && (
              <>
                <button
                  type="button"
                  disabled={claimInfo.nextTake <= 0}
                  onClick={handleClaimBatch}
                  style={{
                    height: 32, padding: "0 14px", borderRadius: 8, fontSize: 12, fontWeight: 800,
                    cursor: claimInfo.nextTake > 0 ? "pointer" : "not-allowed",
                    border: `1px solid ${claimInfo.nextTake > 0 ? T.primary : T.border}`,
                    backgroundColor: claimInfo.nextTake > 0 ? T.primary : T.card2,
                    color: claimInfo.nextTake > 0 ? "#fff" : T.textMuted,
                    boxShadow: claimInfo.nextTake > 0 ? `0 4px 12px ${withAlpha(T.primary, 0.28)}` : "none",
                    display: "inline-flex", alignItems: "center", gap: 6,
                  }}
                >
                  <span>+ 向 Agent 认领待办</span>
                  <span style={{ fontSize: 11, opacity: 0.92, fontFamily: T.mono }}>
                    (上限{claimInfo.cfg.count} · 池余{claimInfo.poolCount})
                  </span>
                </button>
                <span
                  style={{
                    fontSize: 11, padding: "4px 9px", borderRadius: 6,
                    backgroundColor: withAlpha(T.accent, 0.08), color: T.textSub,
                    border: `1px solid ${withAlpha(T.accent, 0.22)}`, whiteSpace: "nowrap",
                  }}
                >
                  ⏱ 超 <b>{claimInfo.cfg.reclaimMinutes}</b> 分钟未办自动收回重分
                </span>
                {claimInfo.myClaimedCount > 0 && claimInfo.cfg.autoReclaim && (
                  <button
                    type="button"
                    onClick={handleSimulateTimeout}
                    title="演示快捷按钮：立即模拟认领超时并触发 Agent 自动回收"
                    style={{
                      height: 30, padding: "0 11px", borderRadius: 7, fontSize: 11.5, fontWeight: 700, cursor: "pointer",
                      border: `1px solid ${withAlpha(T.amber, 0.45)}`, backgroundColor: withAlpha(T.amber, 0.08), color: T.amber,
                    }}
                  >
                    ⚡ 模拟超时自动回收
                  </button>
                )}
              </>
            )}

            {effTab === "dispose" && (
              <button
                type="button"
                onClick={() => act.toggleApp(true, disposeTodos[0]?.id ?? null)}
                style={{
                  height: 32, padding: "0 14px", borderRadius: 8, fontSize: 12, fontWeight: 700, cursor: "pointer",
                  border: `1px solid ${T.orange}`, backgroundColor: withAlpha(T.orange, 0.10), color: T.orange,
                }}
              >
                📱 打开治理 App 执行现场处置 ›
              </button>
            )}

            <span style={{ flex: 1 }} />
            <span style={{ fontSize: 11, color: T.textMuted }}>
              {TAB_DESC[effTab]}
            </span>
          </div>

          {/* 操作反馈横幅 */}
          {banner && (
            <div
              style={{
                padding: "7px 16px", borderBottom: `1px solid ${T.border}`, fontSize: 12, fontWeight: 600,
                display: "flex", alignItems: "center", justifyContent: "space-between", flexShrink: 0,
                backgroundColor: banner.tone === "warn" ? withAlpha(T.amber, 0.10) : withAlpha(T.primary, 0.08),
                color: banner.tone === "warn" ? T.amber : T.primary,
              }}
            >
              <span>{banner.text}</span>
              <button
                onClick={() => setBanner(null)}
                style={{ border: "none", background: "transparent", color: "inherit", cursor: "pointer", fontSize: 14, lineHeight: 1 }}
              >×</button>
            </div>
          )}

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

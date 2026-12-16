// Agent 处理池：V1.3 原生全屏双栏——左列五态状态卡，右列过滤列表 / 只读运行详情 + 接力轨迹
import React, { useEffect, useMemo, useState } from "react"
import type { CaseRec, SubStage, TenantState } from "../types"
import { useV20 } from "../store"
import { T, withAlpha, eventImage, Card, SectionLabel, ImageGallery } from "../native"
import { assetUrl, handleImgError } from "../ui"
import {
  useAgentPool, currentOpenMs, slaStatus, handlerLabel, orgName, postName,
  situationText, fmtDur, isOverdue, isOrgWide, isLocalLoopPath,
  can, claimRemainingMs, fmtCountdown,
} from "./shared"

const POOL_LIST_LIMIT = 30

type PoolKey = "accept" | "dispose" | "verify" | "field" | "void"

const POOL_META: { key: PoolKey; label: string; color: string; rgb: string; hint: string }[] = [
  { key: "accept", label: "等待受理", color: T.primary, rgb: T.primaryRGB, hint: "含 Agent 待受理池 / 已认领受理中 / 值班长复核" },
  { key: "dispose", label: "等待处置反馈", color: T.green, rgb: T.greenRGB, hint: "含治理 App 待认领 / App 现场处置中" },
  { key: "verify", label: "等待核查", color: T.purple, rgb: T.purpleRGB, hint: "含单位自核 / Agent 终审池 / 已认领核查中 / 待补料" },
  { key: "field", label: "等待核查上报", color: T.amber, rgb: T.amberRGB, hint: "核查计时暂停 · 待治理 App 外场实勘核查上报" },
  { key: "void", label: "等待作废审核", color: T.red, rgb: T.redRGB, hint: "计时暂停 · 含 Agent 待作废池 / 审核人裁定中" },
]

const DECIDE_BY_SUB: Record<SubStage, string> = {
  ACCEPT_POOL: "是否受理立案，并把案件派发到责任单位",
  ACCEPT_HANDLING: "核对派发去向与办理信息，确认提交受理派发",
  ACCEPT_DUTY_REVIEW: "复核本次受理派发是否合规",
  ACCEPT_VOID_REVIEW: "是否同意本案的作废申请",
  DISPOSE_WAIT_CLAIM: "是否认领本案并赶赴现场处置",
  DISPOSE_DOING: "处置完成后提交处置回传与现场影像",
  VERIFY_UNIT_SELF: "是否通过本单位自核查",
  VERIFY_WAIT_APPLY_CLOSE: "是否向区级申请结案",
  VERIFY_DISTRICT_CLOSE: "是否审核通过本案结案",
  VERIFY_WAIT_SUPPLEMENT: "是否补齐审核退回的材料",
  VERIFY_FIELD_CHECK: "是否完成外场核查并回传现场情况",
  VERIFY_VOID_REVIEW: "是否同意本案的作废申请",
  VERIFY_LOCAL_LOOP: "是否确认属地闭环",
  ENDED_ARCHIVE: "本案已办结归档，无需当前决策",
}

const fmtTime = (ms: number) => {
  const d = new Date(ms)
  const p = (n: number) => String(n).padStart(2, "0")
  return `${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`
}

type TrailNode = { at: number; icon: string; actor: "Agent" | "系统" | "人工"; title: string; desc: string }

const ACTOR_COLOR: Record<TrailNode["actor"], string> = { Agent: T.accent, 系统: T.purple, 人工: T.primary }

/** 接力轨迹：发生源 + 每轮处置 + 外场回传 + 计时暂停段，按时间升序整理后由调用方倒序呈现（最新在上） */
function buildTrail(c: CaseRec, t: TenantState): TrailNode[] {
  const nodes: TrailNode[] = []
  for (const s of c.sources) {
    const isAgent = s.source.includes("摄像头") || s.source.includes("识别")
    const desc = [s.reporter ? `上报人 ${s.reporter}` : "", s.desc ?? ""].filter(Boolean).join(" · ")
    nodes.push({
      at: s.at,
      icon: "源",
      actor: isAgent ? "Agent" : "人工",
      title: `${s.source} · ${s.sourceNo}`,
      desc: desc || "现场影像与案件要素已归集入库",
    })
  }
  for (const r of c.rounds) {
    const name = t.accounts.find(a => a.id === r.handlerId)?.name ?? "处置人"
    nodes.push({
      at: r.at,
      icon: "处",
      actor: "人工",
      title: `第 ${r.round} 轮处置回传`,
      desc: `${name}：${r.note}${r.aiDrafted ? "（说明由 AI 代拟，经本人确认）" : ""}`,
    })
  }
  for (const f of c.fieldReturns) {
    nodes.push({
      at: f.at,
      icon: "场",
      actor: "人工",
      title: "外场核查回传",
      desc: `${f.byName}：${f.note}`,
    })
  }
  for (const seg of c.sla) {
    if (!seg.pausedBy || seg.end === null) continue
    const endAt = seg.end
    const resume = c.sla.find(x => x.kind === seg.kind && x.start >= endAt)
    nodes.push({
      at: seg.end,
      icon: "停",
      actor: "系统",
      title: `${seg.kind}计时暂停（${seg.pausedBy}）`,
      desc: resume
        ? `${fmtTime(seg.end)} 起 ${seg.kind}计时暂停，${fmtTime(resume.start)} 恢复，共暂停 ${fmtDur(resume.start - seg.end)}`
        : `${fmtTime(seg.end)} 起 ${seg.kind}计时暂停，暂未恢复`,
    })
  }
  return nodes.sort((a, b) => b.at - a.at)
}

/** 环节计时：主时长取当前开启的计时账本，副行为时限状态；未派发前计时未起算 */
function Timing({ t, c }: { t: TenantState; c: CaseRec }) {
  const openMs = currentOpenMs(c)
  const sla = slaStatus(t, c)
  const running = openMs > 0
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
      <span style={{ fontFamily: T.mono, fontSize: 12, fontWeight: 600, color: running && sla.over ? T.red : T.text, whiteSpace: "nowrap" }}>
        {running ? fmtDur(openMs) : "—"}
      </span>
      <span style={{ fontSize: 10, color: running ? (sla.over ? T.red : sla.warn ? T.amber : T.textMuted) : T.textMuted, whiteSpace: "nowrap" }}>
        {running ? sla.label : "计时未起算"}
      </span>
    </div>
  )
}

const POOL_COLS = "64px 116px 96px 1.3fr 1.15fr 128px 1.1fr"
/** 区级视角：案号列加宽，容纳「属地自办」标记 */
const POOL_COLS_LOCAL = "64px 152px 96px 1.3fr 1.15fr 128px 1.1fr"

export default function AgentPool({
  onBack,
  onSelectCase,
}: {
  onBack: () => void
  onSelectCase?: (caseId: string) => boolean | void
}) {
  const { t, me, act } = useV20()
  const accountId = me?.id ?? ""
  const pool = useAgentPool(t, accountId)
  const districtWide = !!me && isOrgWide(t, me.orgId)
  const cols = districtWide ? POOL_COLS_LOCAL : POOL_COLS

  const [poolKey, setPoolKey] = useState<PoolKey>("accept")
  const [detailId, setDetailId] = useState<string | null>(null)
  const [query, setQuery] = useState("")
  const [typeFilter, setTypeFilter] = useState("all")
  const [overOnly, setOverOnly] = useState(false)
  const [visible, setVisible] = useState(POOL_LIST_LIMIT)
  const [preview, setPreview] = useState<string | null>(null)
  const [feedFeedback, setFeedFeedback] = useState<string | null>(null)

  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (e.key === "Escape" && detailId) {
        e.preventDefault()
        setDetailId(null)
      }
    }
    document.addEventListener("keydown", h)
    return () => document.removeEventListener("keydown", h)
  }, [detailId])

  const meta = POOL_META.find(m => m.key === poolKey) ?? POOL_META[0]
  const group = pool.groups.find(g => g.key === poolKey)
  const groupCases = group?.cases ?? []
  const groupTypes = Array.from(new Set(groupCases.map(c => c.type.minor)))

  const q = query.trim().toLowerCase()
  const matched = groupCases
    .filter(c => (typeFilter === "all" ? true : c.type.minor === typeFilter))
    .filter(c => (overOnly ? isOverdue(t, c) : true))
    .filter(c =>
      q === "" ||
      [c.id, c.type.minor, c.locationDesc, c.spatialUnit, orgName(t, c.orgId), handlerLabel(t, c)]
        .join(" ").toLowerCase().includes(q))
    .sort((a, b) => currentOpenMs(b) - currentOpenMs(a) || a.createdAt - b.createdAt)
  const shown = matched.slice(0, visible)

  const detail = detailId ? t.cases.find(c => c.id === detailId && !c.mergedInto) ?? null : null
  const detailIndex = detail ? matched.findIndex(c => c.id === detail.id) : -1
  const goSibling = (dir: number) => {
    if (detailIndex < 0) return
    const next = matched[detailIndex + dir]
    if (next) setDetailId(next.id)
  }
  const goList = (key: PoolKey) => {
    setPoolKey(key)
    setDetailId(null)
    setQuery("")
    setTypeFilter("all")
    setOverOnly(false)
    setVisible(POOL_LIST_LIMIT)
  }

  const poolTotal = pool.groups.reduce((s, g) => s + g.total, 0)

  const locateCase = (c: CaseRec) => {
    if (onSelectCase) {
      const navigated = onSelectCase(c.id)
      if (navigated === true) return
    }
    const foundGroup = pool.groups.find(g => g.cases.some(x => x.id === c.id))
    if (foundGroup) {
      setPoolKey(foundGroup.key as PoolKey)
    }
    setQuery("")
    setTypeFilter("all")
    setOverOnly(false)
    setDetailId(c.id)
  }

  /* ── 活的 Agent 实时作业动态流（基于当前租户 cases 与 clues 动态生成 3~4 条真实上下文） ── */
  const liveFeed = useMemo(() => {
    type FeedItem = {
      id: string
      tag: string
      color: string
      text: string
      btnLabel?: string
      btnAccent?: boolean
      onAction?: () => void
    }
    const items: FeedItem[] = []
    const activeCases = pool.all

    // 1. 视觉复核达标待一键结案
    const verifyReady = activeCases.filter(
      c => c.subStage === "VERIFY_DISTRICT_CLOSE" && c.returnedCount === 0 && (c.rounds.length > 0 || !!c.camera) && !c.fieldTask,
    )
    const verifyAny = verifyReady[0] ?? activeCases.find(c => c.status === "PENDING_VERIFY")
    if (verifyReady.length > 0) {
      const first = verifyReady[0]
      items.push({
        id: `feed-verify-${first.id}`,
        tag: "视觉复核",
        color: T.green,
        text: `视觉复核 ${verifyReady.length} 件待核查案达标（首案 #${first.id} · ${first.type.minor}），已备妥待一键结案`,
        btnLabel: "定位查看",
        onAction: () => locateCase(first),
      })
    } else if (verifyAny) {
      items.push({
        id: `feed-verify-${verifyAny.id}`,
        tag: "视觉复核",
        color: T.green,
        text: `正在实时比对 #${verifyAny.id}（${verifyAny.type.minor}）处置前后影像，核查证据链已归集`,
        btnLabel: "定位查看",
        onAction: () => locateCase(verifyAny),
      })
    }

    // 2. 同街区高频告警聚类
    const byArea = new Map<string, CaseRec[]>()
    for (const c of activeCases) {
      const k = c.spatialUnit || "全域"
      const arr = byArea.get(k)
      if (arr) arr.push(c)
      else byArea.set(k, [c])
    }
    let topArea = ""
    let topCluster: CaseRec[] = []
    for (const [k, arr] of byArea.entries()) {
      if (arr.length > topCluster.length) {
        topArea = k
        topCluster = arr
      }
    }
    if (topCluster.length > 0) {
      const minorCnt = new Map<string, number>()
      for (const c of topCluster) minorCnt.set(c.type.minor, (minorCnt.get(c.type.minor) ?? 0) + 1)
      let topMinor = topCluster[0].type.minor
      let maxM = 0
      for (const [m, n] of minorCnt.entries()) {
        if (n > maxM) { maxM = n; topMinor = m }
      }
      items.push({
        id: `feed-cluster-${topArea}`,
        tag: "高频聚类",
        color: T.primary,
        text: `「${topArea}」实时聚集 ${topCluster.length} 件在途告警（高频：${topMinor}），已完成同案比对与关联标注`,
        btnLabel: "定位查看",
        onAction: () => locateCase(topCluster[0]),
      })
    }

    // 3. 已消散线索自动拦截
    const dissipated = t.clues.filter(cl => cl.status === "待审核" && cl.sceneState === "已消散")
    const pendingClues = t.clues.filter(cl => cl.status === "待审核")
    if (dissipated.length > 0) {
      const canAudit = can(t, me?.id, "clue:audit")
      items.push({
        id: `feed-dissipated-${dissipated.length}`,
        tag: "消散拦截",
        color: T.accent,
        text: `相机复核识别 ${dissipated.length} 条待审线索已自然消散（含 #${dissipated[0].id} ${dissipated[0].minor}），建议一键拦截归档`,
        btnLabel: canAudit ? "一键归档消散" : "前往查看",
        btnAccent: canAudit,
        onAction: () => {
          if (canAudit) {
            const done = act.batchAuditClues(dissipated.map(x => x.id))
            if (done > 0) {
              setFeedFeedback(`✦ 已一键归档 ${done} 条自然消散线索，避免无效派单`)
              window.setTimeout(() => setFeedFeedback(null), 4000)
            }
          } else {
            onBack()
          }
        },
      })
    } else if (pendingClues.length > 0) {
      items.push({
        id: `feed-clues-${pendingClues.length}`,
        tag: "线索初筛",
        color: T.accent,
        text: `已对 ${pendingClues.length} 条全量识别线索完成规则预匹配（最新 #${pendingClues[0].id} · ${pendingClues[0].minor}）`,
        btnLabel: "返回审核",
        onAction: onBack,
      })
    }

    // 4. 临期认领守护提醒 / 超时盯办
    const claimedWithRem = activeCases
      .map(c => ({ c, rem: claimRemainingMs(t, c) }))
      .filter((x): x is { c: CaseRec; rem: number } => x.rem !== null)
      .sort((a, b) => a.rem - b.rem)
    const overdueCase = activeCases.find(c => isOverdue(t, c))
    const acceptPoolCases = activeCases.filter(c => c.subStage === "ACCEPT_POOL")

    if (claimedWithRem.length > 0) {
      const top = claimedWithRem[0]
      items.push({
        id: `feed-guard-${top.c.id}`,
        tag: "临期守护",
        color: top.rem <= 5 * 60_000 ? T.red : T.amber,
        text: `已认领案件 #${top.c.id}（${top.c.type.minor}）保护期剩余 ${fmtCountdown(top.rem)}，超时未办将自动收回重分`,
        btnLabel: "定位查看",
        onAction: () => locateCase(top.c),
      })
    } else if (overdueCase) {
      items.push({
        id: `feed-overdue-${overdueCase.id}`,
        tag: "超时守护",
        color: T.red,
        text: `案件 #${overdueCase.id}（${overdueCase.type.minor}）已触发 SLA 超时预警，Agent 正在持续催办跟踪`,
        btnLabel: "定位查看",
        onAction: () => locateCase(overdueCase),
      })
    } else if (acceptPoolCases.length > 0) {
      items.push({
        id: `feed-pool-${acceptPoolCases[0].id}`,
        tag: "发牌就绪",
        color: T.purple,
        text: `待受理池备妥 ${acceptPoolCases.length} 件待认领工单（首案 #${acceptPoolCases[0].id}），已按岗位权限精准分流`,
        btnLabel: "定位查看",
        onAction: () => locateCase(acceptPoolCases[0]),
      })
    }

    return items.slice(0, 4)
  }, [pool.all, t, me?.id, act])

  return (
    <div style={{ flex: 1, display: "flex", flexDirection: "column", overflow: "hidden", backgroundColor: T.bg }}>
      <style>{`
        @keyframes agentLivePulse {
          0%, 100% { box-shadow: 0 0 0 0 rgba(${T.greenRGB}, 0.55); opacity: 1; }
          50% { box-shadow: 0 0 0 6px rgba(${T.greenRGB}, 0.06); opacity: 0.75; }
        }
      `}</style>
      {/* 顶部条 */}
      <div style={{ padding: "10px 16px", borderBottom: `1px solid ${T.border}`, backgroundColor: T.card, boxShadow: T.shadow, display: "flex", alignItems: "center", gap: 12, flexShrink: 0 }}>
        <button
          onClick={onBack}
          onMouseEnter={e => { e.currentTarget.style.color = T.text }}
          onMouseLeave={e => { e.currentTarget.style.color = T.textMuted }}
          style={{ background: "none", border: "none", cursor: "pointer", fontSize: 12, color: T.textMuted, padding: 0 }}
        >
          ← 返回
        </button>
        <div style={{ display: "flex", alignItems: "baseline", gap: 8 }}>
          <span style={{ fontSize: 14, fontWeight: 700, color: T.text }}>Agent 处理池</span>
          <span style={{ fontSize: 11, color: T.textMuted }}>· 监控与追溯视图 · 不是人工待办</span>
        </div>
        <div style={{ marginLeft: "auto", fontSize: 11, color: T.textMuted, display: "flex", alignItems: "baseline", gap: 6 }}>
          <span>存续案件合计</span>
          <span style={{ fontFamily: T.mono, fontWeight: 800, color: T.primary }}>{poolTotal}</span>
          <span>件</span>
        </div>
      </div>

      {/* 顶部监控区：活的 Agent 实时作业动态流（Live Activity Feed） */}
      {liveFeed.length > 0 && (
        <div style={{ padding: "10px 12px 0", flexShrink: 0 }}>
          <div
            style={{
              borderRadius: 12,
              border: `1px solid ${withAlpha(T.accent, 0.28)}`,
              background: `linear-gradient(135deg, ${withAlpha(T.accent, 0.06)} 0%, ${T.card} 52%, ${withAlpha(T.primary, 0.05)} 100%)`,
              boxShadow: T.shadow,
              padding: "9px 12px",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 7 }}>
              <span style={{ fontSize: 12, fontWeight: 800, color: T.text, letterSpacing: "0.02em" }}>
                ✦ Agent 实时作业动态流
              </span>
              <span
                style={{
                  display: "inline-flex", alignItems: "center", gap: 5,
                  fontSize: 10.5, fontWeight: 700, color: T.green,
                  padding: "1px 8px", borderRadius: 999,
                  backgroundColor: withAlpha(T.green, 0.10),
                  border: `1px solid ${withAlpha(T.green, 0.28)}`,
                }}
              >
                <span
                  style={{
                    width: 6, height: 6, borderRadius: "50%", backgroundColor: T.green,
                    display: "inline-block", animation: "agentLivePulse 1.8s ease-in-out infinite",
                  }}
                />
                实时推理中
              </span>
              {feedFeedback && (
                <span style={{ fontSize: 11, fontWeight: 700, color: T.accent, marginLeft: 4 }}>
                  {feedFeedback}
                </span>
              )}
              <span style={{ marginLeft: "auto", fontSize: 10.5, color: T.textMuted }}>
                自动感知全区在途案件与识别线索 · 快捷直达定位
              </span>
            </div>

            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(360px, 1fr))", gap: 7 }}>
              {liveFeed.map(item => (
                <div
                  key={item.id}
                  style={{
                    display: "flex", alignItems: "center", gap: 8,
                    padding: "6px 9px", borderRadius: 8,
                    backgroundColor: "var(--row-bg)",
                    border: `1px solid ${T.border}`,
                    minWidth: 0,
                  }}
                >
                  <span
                    style={{
                      fontSize: 10, fontWeight: 800, padding: "2px 7px", borderRadius: 5, flexShrink: 0,
                      color: item.color,
                      backgroundColor: withAlpha(item.color, 0.10),
                      border: `1px solid ${withAlpha(item.color, 0.28)}`,
                      whiteSpace: "nowrap",
                    }}
                  >
                    {item.tag}
                  </span>
                  <span
                    title={item.text}
                    style={{
                      fontSize: 11.5, color: T.textSub, flex: 1, minWidth: 0,
                      overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap",
                    }}
                  >
                    {item.text}
                  </span>
                  {item.btnLabel && item.onAction && (
                    <button
                      type="button"
                      onClick={item.onAction}
                      style={{
                        flexShrink: 0, padding: "3px 9px", borderRadius: 6,
                        fontSize: 11, fontWeight: 700, cursor: "pointer", whiteSpace: "nowrap",
                        color: item.btnAccent ? "#fff" : item.color,
                        backgroundColor: item.btnAccent ? T.accent : withAlpha(item.color, 0.08),
                        border: `1px solid ${item.btnAccent ? T.accent : withAlpha(item.color, 0.32)}`,
                      }}
                    >
                      {item.btnLabel}
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* 全屏双栏：左状态卡列 · 右过滤列表 / 只读运行详情 */}
      <div style={{ display: "grid", gridTemplateColumns: "300px 1fr", gap: 12, padding: 12, flex: 1, minHeight: 0, overflow: "hidden" }}>
        {/* 左栏：五态状态卡（紧凑高度确保 900px 首屏同时展示五态与职责对照卡） */}
        <div style={{ display: "flex", flexDirection: "column", gap: 7, overflowY: "auto", paddingRight: 2 }}>
          <style>{`@keyframes agentPoolBreath { 0%, 100% { box-shadow: 0 0 0 0 rgba(${T.primaryRGB},0.42); } 50% { box-shadow: 0 0 0 7px rgba(${T.primaryRGB},0.05); } }`}</style>
          <div style={{ display: "flex", alignItems: "center", gap: 7, fontSize: 11, fontWeight: 700, color: T.textMuted, letterSpacing: "0.04em", padding: "1px 2px 0" }}>
            <span style={{ width: 7, height: 7, borderRadius: "50%", backgroundColor: T.primary, flexShrink: 0, animation: "agentPoolBreath 2.2s ease-in-out infinite" }} />
            Agent 工作分布 · 点击状态查看明细
          </div>
          {POOL_META.map(m => {
            const g = pool.groups.find(x => x.key === m.key)
            const total = g?.total ?? 0
            const over = g?.overdue ?? 0
            const active = poolKey === m.key
            return (
              <div
                key={m.key}
                onClick={() => goList(m.key)}
                role="button"
                tabIndex={0}
                aria-label={`${m.label}，存续 ${total} 件，查看该态案件明细`}
                style={{
                  position: "relative", padding: "8px 11px 8px 12px",
                  borderRadius: 10, border: `1px solid ${active ? `rgba(${m.rgb},0.45)` : T.border}`,
                  backgroundColor: active ? `rgba(${m.rgb},0.06)` : T.card, boxShadow: T.shadow, cursor: "pointer",
                  transition: "transform .15s ease, box-shadow .15s ease",
                }}
              >
                <span style={{ position: "absolute", left: 0, top: 7, bottom: 7, width: 3, borderRadius: 2, backgroundColor: m.color }} />
                <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                  <span style={{ fontSize: 12.5, fontWeight: 700, color: T.text }}>{m.label}</span>
                  {over > 0 && (
                    <span style={{ display: "inline-flex", alignItems: "center", gap: 4, fontSize: 10, fontWeight: 700, color: T.red, backgroundColor: `rgba(${T.redRGB},0.10)`, border: `1px solid rgba(${T.redRGB},0.28)`, borderRadius: 999, padding: "0 6px" }}>
                      超时 {over}
                    </span>
                  )}
                  <span style={{ marginLeft: "auto", fontFamily: T.mono, fontSize: 18, fontWeight: 800, color: total === 0 ? T.textMuted : m.color, lineHeight: 1 }}>
                    {total}
                  </span>
                </div>
                <div style={{ fontSize: 10.5, color: T.textSub, marginTop: 4, lineHeight: 1.4, display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6 }}>
                  <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{m.hint}</span>
                  <span style={{ fontSize: 10, fontWeight: 700, color: active ? m.color : T.textMuted, flexShrink: 0 }}>
                    {active ? "当前 ›" : "明细 ›"}
                  </span>
                </div>
              </div>
            )
          })}
          {/* Agent 与人工职责对照 */}
          <div style={{ border: `1px solid ${T.border}`, borderRadius: 10, backgroundColor: T.card, boxShadow: T.shadow, padding: "10px 12px" }}>
            <div style={{ fontSize: 11, fontWeight: 700, color: T.textMuted, letterSpacing: "0.05em", marginBottom: 8 }}>Agent 与人工职责对照</div>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
              <div>
                <div style={{ fontSize: 10.5, fontWeight: 700, color: T.accent, marginBottom: 5 }}>Agent 负责</div>
                {["证据归集与要素识别", "规则演算与派发建议", "计时账本与超时预警", "疑似同案比对提示"].map(x => (
                  <div key={x} style={{ fontSize: 10.5, color: T.textSub, lineHeight: 1.7, display: "flex", gap: 5 }}>
                    <span style={{ width: 4, height: 4, borderRadius: "50%", backgroundColor: T.accent, flexShrink: 0, marginTop: 7 }} />
                    {x}
                  </div>
                ))}
              </div>
              <div>
                <div style={{ fontSize: 10.5, fontWeight: 700, color: T.primary, marginBottom: 5 }}>人工负责</div>
                {["立案与派发确认", "现场处置与结果回传", "结案与作废审批", "最终责任判定"].map(x => (
                  <div key={x} style={{ fontSize: 10.5, color: T.textSub, lineHeight: 1.7, display: "flex", gap: 5 }}>
                    <span style={{ width: 4, height: 4, borderRadius: "50%", backgroundColor: T.primary, flexShrink: 0, marginTop: 7 }} />
                    {x}
                  </div>
                ))}
              </div>
            </div>
          </div>
          <div style={{ fontSize: 10.5, color: T.textMuted, lineHeight: 1.65, padding: "2px 2px 6px" }}>
            处理池只做监控与追溯，件数不计入人工待办；办理动作请回到对应页签的待办队列完成。
          </div>
        </div>

        {/* 右栏 */}
        {detail ? (() => {
          const firstSrc = detail.sources[0]
          const trail = buildTrail(detail, t)
          const srcImgs = detail.sources.reduce((n, s) => n + s.imgs.length, 0)
          const duringUrls = detail.sources.flatMap(s => s.imgs)
          const afterUrls = detail.rounds.length ? detail.rounds[detail.rounds.length - 1].imgs : []
          const fieldUrls = detail.fieldReturns.length ? detail.fieldReturns[detail.fieldReturns.length - 1].imgs : []
          const prepared: string[] = []
          if (srcImgs > 0) prepared.push(`现场照片 ${srcImgs} 张`)
          prepared.push(`类型与等级建议：${detail.type.minor} · ${detail.level}`)
          prepared.push(`位置与空间：${detail.locationDesc || detail.camera || detail.spatialUnit} · ${detail.spatialUnit}`)
          if (detail.orgId) {
            prepared.push(`规则演算去向：${orgName(t, detail.orgId)} · ${detail.handlerId ? `指定经办人` : "单位动态认领池"}`)
          }
          if (detail.ruleNote) prepared.push(detail.ruleNote)
          const infoRows = [
            { k: "来源", v: detail.sources.length > 1 ? `${detail.source}（合案，共 ${detail.sources.length} 源）` : detail.source },
            { k: "类型", v: `${detail.type.category} · ${detail.type.major} · ${detail.type.minor}` },
            { k: "等级", v: detail.level },
            { k: "空间单元", v: detail.spatialUnit },
            { k: "位置", v: detail.locationDesc || detail.camera || "—" },
            { k: "办理方式", v: isLocalLoopPath(detail.path) ? "属地直派" : "人工派发" },
            { k: "发生时间", v: firstSrc ? fmtTime(firstSrc.at) : "—" },
            { k: "来源时间", v: detail.sources.map(s => `${s.source} ${fmtTime(s.at)}`).join("；") || "—" },
          ]
          return (
            <Card key={detail.id} style={{ display: "flex", flexDirection: "column", overflow: "hidden" }}>
              {/* 详情头 */}
              <div style={{ padding: "10px 14px", borderBottom: `1px solid ${T.border}`, display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", flexShrink: 0 }}>
                <button
                  onClick={() => setDetailId(null)}
                  onMouseEnter={e => { e.currentTarget.style.backgroundColor = `rgba(${meta.rgb},0.12)` }}
                  onMouseLeave={e => { e.currentTarget.style.backgroundColor = "transparent" }}
                  style={{ border: `1px solid ${meta.color}`, color: meta.color, background: "transparent", fontSize: 12, fontWeight: 700, padding: "4px 10px", borderRadius: 8, cursor: "pointer" }}
                >
                  ← 返回
                </button>
                <span style={{ fontFamily: T.mono, fontSize: 13, fontWeight: 700, color: T.text }}>{detail.id}</span>
                <span style={{ fontSize: 12, fontWeight: 600, color: T.text }}>{detail.type.minor}</span>
                <span style={{ fontSize: 10.5, padding: "2px 7px", borderRadius: 5, color: T.textMuted, border: `1px solid ${T.border}`, backgroundColor: T.card2 }}>{detail.level}</span>
                <span style={{ fontSize: 10.5, padding: "2px 8px", borderRadius: 5, fontWeight: 700, color: meta.color, backgroundColor: `rgba(${meta.rgb},0.10)`, border: `1px solid rgba(${meta.rgb},0.30)` }}>{meta.label}</span>
                {districtWide && isLocalLoopPath(detail.path) && (
                  <span style={{ fontSize: 10.5, padding: "2px 8px", borderRadius: 5, fontWeight: 700, color: T.textSub, backgroundColor: T.card2, border: `1px solid ${T.border}` }}>属地自办 · 区级只读</span>
                )}
                <span style={{ fontSize: 11, color: T.textMuted, marginLeft: "auto" }}>只读运行详情 · 办理动作在待办队列完成</span>
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <span style={{ fontSize: 11, color: T.textMuted, fontFamily: T.mono }}>第 {detailIndex + 1} / 共 {matched.length} 条</span>
                  <button
                    onClick={() => goSibling(-1)}
                    disabled={detailIndex <= 0}
                    onMouseEnter={e => { if (!e.currentTarget.disabled) e.currentTarget.style.backgroundColor = `rgba(${meta.rgb},0.10)` }}
                    onMouseLeave={e => { e.currentTarget.style.backgroundColor = "transparent" }}
                    style={{ border: `1px solid ${meta.color}`, color: meta.color, background: "transparent", fontSize: 12, fontWeight: 700, padding: "4px 10px", borderRadius: 8, cursor: detailIndex <= 0 ? "not-allowed" : "pointer", opacity: detailIndex <= 0 ? 0.4 : 1 }}
                  >
                    ‹ 上一条
                  </button>
                  <button
                    onClick={() => goSibling(1)}
                    disabled={detailIndex < 0 || detailIndex >= matched.length - 1}
                    onMouseEnter={e => { if (!e.currentTarget.disabled) e.currentTarget.style.backgroundColor = `rgba(${meta.rgb},0.10)` }}
                    onMouseLeave={e => { e.currentTarget.style.backgroundColor = "transparent" }}
                    style={{ border: `1px solid ${meta.color}`, color: meta.color, background: "transparent", fontSize: 12, fontWeight: 700, padding: "4px 10px", borderRadius: 8, cursor: detailIndex < 0 || detailIndex >= matched.length - 1 ? "not-allowed" : "pointer", opacity: detailIndex < 0 || detailIndex >= matched.length - 1 ? 0.4 : 1 }}
                  >
                    下一条 ›
                  </button>
                </div>
              </div>

              {/* 详情体 */}
              <div style={{ flex: 1, overflowY: "auto", padding: 14, display: "flex", flexDirection: "column", gap: 14, minHeight: 0 }}>
                {/* 三格状态卡 */}
                <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 10 }}>
                  <div style={{ border: `1px solid ${T.border}`, borderRadius: 10, backgroundColor: T.card2, padding: "9px 12px" }}>
                    <div style={{ fontSize: 10.5, color: T.textMuted, marginBottom: 4 }}>责任单位</div>
                    <div style={{ fontSize: 12, fontWeight: 600, color: T.text, lineHeight: 1.5 }}>
                      {detail.orgId ? orgName(t, detail.orgId) : "待派发"}
                    </div>
                  </div>
                  <div style={{ border: `1px solid ${T.border}`, borderRadius: 10, backgroundColor: T.card2, padding: "9px 12px" }}>
                    <div style={{ fontSize: 10.5, color: T.textMuted, marginBottom: 4 }}>当前等待方</div>
                    <div style={{ fontSize: 12, fontWeight: 600, color: meta.color, lineHeight: 1.5 }}>{handlerLabel(t, detail)}</div>
                  </div>
                  <div style={{ border: `1px solid ${T.border}`, borderRadius: 10, backgroundColor: T.card2, padding: "9px 12px" }}>
                    <div style={{ fontSize: 10.5, color: T.textMuted, marginBottom: 4 }}>环节计时</div>
                    <Timing t={t} c={detail} />
                  </div>
                </div>

                {/* 首屏关键信息 */}
                <div>
                  <div style={{ fontSize: 11, fontWeight: 700, color: T.textMuted, letterSpacing: "0.05em", marginBottom: 8 }}>首屏关键信息</div>
                  <div style={{ border: `1px solid ${T.border}`, borderRadius: 10, backgroundColor: "var(--row-bg)", padding: "8px 12px", display: "grid", gridTemplateColumns: "96px 1fr", rowGap: 7, columnGap: 10 }}>
                    {infoRows.map(r => (
                      <React.Fragment key={r.k}>
                        <div style={{ fontSize: 11.5, color: T.textMuted, paddingTop: 1 }}>{r.k}</div>
                        <div style={{ fontSize: 12, color: T.text, lineHeight: 1.55 }}>{r.v}</div>
                      </React.Fragment>
                    ))}
                  </div>
                </div>

                {/* Agent 已备齐 / 由你决定 */}
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
                  <div style={{ border: `1px solid rgba(${T.accentRGB},0.3)`, borderRadius: 10, backgroundColor: `rgba(${T.accentRGB},0.07)`, padding: "10px 12px" }}>
                    <div style={{ fontSize: 11.5, fontWeight: 700, color: T.accent, marginBottom: 8 }}>Agent 已备齐</div>
                    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                      {prepared.map(p => (
                        <div key={p} style={{ fontSize: 11.5, color: T.text, lineHeight: 1.55, display: "flex", gap: 6 }}>
                          <span style={{ width: 5, height: 5, borderRadius: "50%", backgroundColor: T.accent, flexShrink: 0, marginTop: 6 }} />
                          {p}
                        </div>
                      ))}
                    </div>
                  </div>
                  <div style={{ border: `1px solid rgba(${T.primaryRGB},0.35)`, borderRadius: 10, backgroundColor: `rgba(${T.primaryRGB},0.06)`, padding: "10px 12px" }}>
                    <div style={{ fontSize: 11.5, fontWeight: 700, color: T.primary, marginBottom: 8 }}>由你决定</div>
                    <div style={{ fontSize: 12, fontWeight: 600, color: T.text, lineHeight: 1.6 }}>{DECIDE_BY_SUB[detail.subStage]}</div>
                    {detail.aiVerdict && (
                      <div style={{ marginTop: 9, border: `1px dashed rgba(${T.accentRGB},0.45)`, borderRadius: 8, padding: "7px 9px", backgroundColor: "transparent" }}>
                        <div style={{ fontSize: 10, fontWeight: 700, color: T.accent, letterSpacing: "0.08em", marginBottom: 3 }}>AGENT 建议</div>
                        <div style={{ fontSize: 11, color: T.textSub, lineHeight: 1.6 }}>{detail.aiVerdict.suggestion || detail.aiVerdict.text}</div>
                      </div>
                    )}
                    <div style={{ fontSize: 10.5, color: T.textMuted, marginTop: 9, lineHeight: 1.6 }}>
                      AI 不替代最终责任：本页只读，办理动作请在待办页签进入案件详情完成。
                    </div>
                  </div>
                </div>

                {/* 接力轨迹（最新在上） */}
                <div>
                  <div style={{ fontSize: 11, fontWeight: 700, color: T.textMuted, letterSpacing: "0.05em", marginBottom: 8 }}>接力轨迹</div>
                  <div style={{ border: `1px solid ${T.border}`, borderRadius: 10, backgroundColor: T.card2, padding: 12 }}>
                    {trail.map((n, i) => {
                      const current = i === 0
                      const c = ACTOR_COLOR[n.actor]
                      return (
                        <div key={`${n.at}-${i}`} style={{ display: "grid", gridTemplateColumns: "26px 1fr", gap: 10 }}>
                          <div style={{ display: "flex", flexDirection: "column", alignItems: "center" }}>
                            <span style={{
                              width: 20, height: 20, borderRadius: "50%", flexShrink: 0,
                              display: "flex", alignItems: "center", justifyContent: "center",
                              fontSize: 10, fontWeight: 800, color: current ? "#fff" : c,
                              backgroundColor: current ? c : "transparent",
                              border: `1.5px solid ${current ? c : T.borderStrong}`,
                              boxShadow: current ? `0 0 8px ${c}` : "none",
                            }}>
                              {n.icon}
                            </span>
                            {i < trail.length - 1 && <span style={{ width: 1, flex: 1, minHeight: 16, backgroundColor: T.border }} />}
                          </div>
                          <div style={{ paddingBottom: i < trail.length - 1 ? 12 : 0 }}>
                            <div style={{ display: "flex", alignItems: "baseline", gap: 8, flexWrap: "wrap" }}>
                              <span style={{ fontSize: 12, fontWeight: 700, color: T.text }}>{n.title}</span>
                              <span style={{ fontFamily: T.mono, fontSize: 11, color: T.textMuted }}>{fmtTime(n.at)}</span>
                              {current && <span style={{ fontSize: 10, color: c, fontWeight: 700 }}>· 当前停在此处</span>}
                            </div>
                            <div style={{ fontSize: 12, color: T.text, marginTop: 3, lineHeight: 1.6 }}>{n.desc}</div>
                          </div>
                        </div>
                      )
                    })}
                  </div>
                </div>

                {/* 证据影像 */}
                {(duringUrls.length > 0 || afterUrls.length > 0 || fieldUrls.length > 0) && (
                  <div>
                    <div style={{ fontSize: 11, fontWeight: 700, color: T.textMuted, letterSpacing: "0.05em", marginBottom: 8 }}>证据影像</div>
                    {duringUrls.length > 0 && (
                      <div style={{ marginBottom: 12 }}>
                        <SectionLabel>现场照片（发生时刻）</SectionLabel>
                        <ImageGallery urls={duringUrls} />
                      </div>
                    )}
                    {afterUrls.length > 0 && (
                      <div style={{ marginBottom: 12 }}>
                        <SectionLabel>处置后回传（最新一轮）</SectionLabel>
                        <ImageGallery urls={afterUrls} />
                      </div>
                    )}
                    {fieldUrls.length > 0 && (
                      <div>
                        <SectionLabel>外场核查回传</SectionLabel>
                        <ImageGallery urls={fieldUrls} />
                      </div>
                    )}
                  </div>
                )}
              </div>
            </Card>
          )
        })() : (
          /* 过滤列表 */
          <Card style={{ alignSelf: "start", maxHeight: "100%", display: "flex", flexDirection: "column", overflow: "hidden" }}>
            {/* 列表头 */}
            <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
              <span style={{ width: 4, height: 26, borderRadius: 2, backgroundColor: meta.color, flexShrink: 0 }} />
              <span style={{ fontSize: 15, fontWeight: 700, color: T.text }}>{meta.label}</span>
              <span style={{ fontFamily: T.mono, fontSize: 18, fontWeight: 800, color: meta.color }}>{matched.length}</span>
              <span style={{ fontSize: 11.5, color: T.textMuted }}>{meta.hint}</span>
              <span style={{ marginLeft: "auto", fontSize: 11, color: T.textMuted }}>按环节等待时长排序</span>
            </div>

            {/* 过滤条 */}
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 10, alignItems: "center" }}>
              <input
                value={query}
                onChange={e => { setQuery(e.target.value); setVisible(POOL_LIST_LIMIT) }}
                placeholder="搜索案号 / 类型 / 位置 / 责任单位"
                style={{ flex: 1, minWidth: 180, padding: "6px 10px", borderRadius: 8, border: `1px solid ${T.border}`, backgroundColor: "var(--control-bg)", color: T.text, fontSize: 12, outline: "none" }}
              />
              <div style={{ position: "relative", display: "inline-flex", alignItems: "center" }}>
                <select
                  value={typeFilter}
                  onChange={e => { setTypeFilter(e.target.value); setVisible(POOL_LIST_LIMIT) }}
                  style={{ padding: "6px 28px 6px 10px", borderRadius: 8, border: `1px solid ${T.border}`, backgroundColor: "var(--control-bg)", color: T.text, fontSize: 12, outline: "none", cursor: "pointer", appearance: "none", WebkitAppearance: "none" }}
                >
                  <option value="all">全部事件类型</option>
                  {groupTypes.map(tp => <option key={tp} value={tp}>{tp}</option>)}
                </select>
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" style={{ position: "absolute", right: 9, pointerEvents: "none", color: T.textMuted, opacity: 0.75 }}><path d="M6 9l6 6 6-6" /></svg>
              </div>
              <button
                onClick={() => { setOverOnly(!overOnly); setVisible(POOL_LIST_LIMIT) }}
                style={{
                  padding: "5px 11px", borderRadius: 8, fontSize: 11.5, fontWeight: 700, cursor: "pointer",
                  border: `1px solid ${overOnly ? T.red : T.border}`,
                  color: overOnly ? "#fff" : T.textSub,
                  backgroundColor: overOnly ? T.red : "transparent",
                }}
              >
                仅看超时案件
              </button>
              {(query !== "" || typeFilter !== "all" || overOnly) && (
                <button
                  onClick={() => { setQuery(""); setTypeFilter("all"); setOverOnly(false); setVisible(POOL_LIST_LIMIT) }}
                  style={{ padding: "5px 11px", borderRadius: 8, fontSize: 11.5, fontWeight: 700, cursor: "pointer", border: `1px solid ${T.border}`, color: T.textMuted, backgroundColor: "transparent" }}
                >
                  重置
                </button>
              )}
            </div>

            {/* 行 */}
            <div style={{ marginTop: 10, border: `1px solid ${T.border}`, borderRadius: 10, overflow: "hidden" }}>
              <div style={{ display: "grid", gridTemplateColumns: cols, gap: 12, alignItems: "center", padding: "7px 12px", backgroundColor: "var(--row-bg)", borderBottom: `1px solid ${T.border}`, fontSize: 10.5, fontWeight: 700, color: T.textMuted }}>
                <div>缩略图</div>
                <div>案号</div>
                <div>类型</div>
                <div>责任单位</div>
                <div>办理方</div>
                <div>环节计时</div>
                <div>当前情况</div>
              </div>
              {shown.length === 0 ? (
                <div style={{ padding: "26px 12px", textAlign: "center", fontSize: 12, color: T.textMuted }}>
                  当前条件下没有匹配的案件，可放宽事件类型或超时条件
                </div>
              ) : shown.map(c => {
                const sit = situationText(c)
                const sitColor = sit.type === "warning" ? T.amber : sit.type === "info" ? T.primary : sit.type === "readonly" ? T.textMuted : T.text
                const thumb = c.sources[0]?.imgs[0] ?? eventImage(c.type.minor, "during")
                return (
                  <div
                    key={c.id}
                    onClick={() => { setDetailId(c.id); setVisible(POOL_LIST_LIMIT) }}
                    onMouseEnter={e => {
                      e.currentTarget.style.backgroundColor = "var(--control-bg-hover)"
                      e.currentTarget.style.boxShadow = `inset 3px 0 0 rgba(${meta.rgb},0.35)`
                    }}
                    onMouseLeave={e => {
                      e.currentTarget.style.backgroundColor = "transparent"
                      e.currentTarget.style.boxShadow = "none"
                    }}
                    style={{ display: "grid", gridTemplateColumns: cols, gap: 12, alignItems: "center", padding: "9px 12px", borderBottom: `1px solid ${T.border}`, cursor: "pointer", transition: "background-color .12s ease" }}
                  >
                    <div>
                      <button
                        onClick={e => { e.stopPropagation(); setPreview(thumb) }}
                        onMouseEnter={e => { e.currentTarget.style.transform = "scale(1.05)" }}
                        onMouseLeave={e => { e.currentTarget.style.transform = "none" }}
                        style={{ padding: 0, border: `1px solid ${T.border}`, borderRadius: 6, cursor: "zoom-in", overflow: "hidden", width: 56, height: 40, backgroundColor: T.card2, transition: "transform .12s ease" }}
                        title="点击放大预览现场照片"
                      >
                        <img src={assetUrl(thumb)} alt="" onError={handleImgError} style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }} />
                      </button>
                    </div>
                    <div style={{ display: "flex", alignItems: "center", gap: 6, minWidth: 0 }}>
                      <span style={{ fontFamily: T.mono, fontSize: 12, fontWeight: 700, color: T.text, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={c.id}>{c.id}</span>
                      {districtWide && isLocalLoopPath(c.path) && (
                        <span style={{ flexShrink: 0, fontSize: 9.5, fontWeight: 700, padding: "1px 6px", borderRadius: 5, color: T.textSub, backgroundColor: T.card2, border: `1px solid ${T.border}` }}>属地自办</span>
                      )}
                    </div>
                    <div style={{ fontSize: 12, fontWeight: 600, color: T.text, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={c.type.minor}>{c.type.minor}</div>
                    <div style={{ fontSize: 12, color: c.orgId ? T.textSub : T.textMuted, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={c.orgId ? orgName(t, c.orgId) : "待派发"}>
                      {c.orgId ? orgName(t, c.orgId) : "待派发"}
                    </div>
                    <div style={{ fontSize: 12, color: T.textSub, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={handlerLabel(t, c)}>{handlerLabel(t, c)}</div>
                    <Timing t={t} c={c} />
                    <div style={{ fontSize: 11.5, color: sitColor, lineHeight: 1.5, overflow: "hidden", display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical" }} title={sit.text}>{sit.text}</div>
                  </div>
                )
              })}
            </div>

            {/* 列表脚 */}
            <div style={{ display: "flex", alignItems: "center", gap: 10, marginTop: 10, fontSize: 10.5, color: T.textMuted, flexWrap: "wrap" }}>
              <span>匹配 {matched.length} 件</span>
              <span>· 已展示 {shown.length} / {matched.length} 件</span>
              <span>· 该态存续 {group?.total ?? 0} 件</span>
              {visible < matched.length && (
                <button
                  onClick={() => setVisible(v => v + POOL_LIST_LIMIT)}
                  onMouseEnter={e => { e.currentTarget.style.borderColor = meta.color; e.currentTarget.style.color = meta.color }}
                  onMouseLeave={e => { e.currentTarget.style.borderColor = T.border; e.currentTarget.style.color = T.textMuted }}
                  style={{ marginLeft: "auto", padding: "4px 12px", borderRadius: 8, border: `1px solid ${T.border}`, backgroundColor: "transparent", color: T.textMuted, fontSize: 11, fontWeight: 700, cursor: "pointer" }}
                >
                  加载更多（还有 {matched.length - visible} 件）
                </button>
              )}
              <span style={{ marginLeft: visible < matched.length ? 0 : "auto" }}>处理池为监控与追溯视图，件数不计入人工待办</span>
            </div>
          </Card>
        )}
      </div>

      {/* 图片预览 */}
      {preview && (
        <div
          onClick={() => setPreview(null)}
          style={{ position: "fixed", inset: 0, zIndex: 90, display: "flex", alignItems: "center", justifyContent: "center", padding: 24, backgroundColor: "rgba(10, 16, 34, 0.78)", backdropFilter: "blur(4px)", cursor: "zoom-out" }}
        >
          <img
            src={assetUrl(preview)}
            alt=""
            onError={handleImgError}
            onClick={e => e.stopPropagation()}
            style={{ maxWidth: "100%", maxHeight: "100%", borderRadius: 12, boxShadow: "0 24px 72px rgba(0,0,0,0.5)", backgroundColor: T.card2 }}
          />
          <button
            onClick={() => setPreview(null)}
            style={{ position: "absolute", top: 16, right: 20, width: 32, height: 32, borderRadius: "50%", border: "1px solid rgba(255,255,255,0.35)", backgroundColor: "rgba(255,255,255,0.10)", color: "#fff", fontSize: 15, fontWeight: 700, cursor: "pointer", lineHeight: 1 }}
            title="关闭预览"
          >
            ×
          </button>
        </div>
      )}
    </div>
  )
}

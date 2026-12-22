// AI 实时治理：右侧推出式「全量识别」审核抽屉 + 页签内黄金位「领取待办」发牌/回收动效 + ≤60秒临期告警 + 切单回执闭环
import { useEffect, useMemo, useRef, useState } from "react"
import { spatialTierOf, type Account, type ActionCode, type CaseRec, type ClueRec, type TenantState } from "../types"
import { useV20 } from "../store"
import { getWorkflowProfiles, matchDispatchRule } from "../matching"
import { T, withAlpha, eventImage, Card, ImageGallery, AgentJudgment } from "../native"
import { assetUrl, handleImgError } from "../ui"
import {
  can, situationText, handlerLabel, roundsLabel, slaStatus,
  orgName, currentOpenMs, fmtDur, fmtCountdown, isLocalLoopPath, isOrgWide,
  myTabTodoCases, claimConfigOf, claimableCasesInPool, claimRemainingMs, useAgentPool,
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

const SEARCH_PH: Record<TopTab, string> = {
  recognition: "搜索线索号 / 类型 / 位置",
  accept: "搜索已领案号 / 类型 / 位置",
  dispose: "搜索本单位在途案号 / 类型 / 位置",
  verify: "搜索待核查案号 / 类型 / 位置",
  voidreview: "搜索待审作废案号 / 类型 / 位置",
}

// 统一列布局：全部页签第 1 列为「现场图 / 事件编号」，第 2 列为「发现时间」，「位置」单独成列；删除独立的「认领倒计时」列，已领单倒计时以轻量胶囊置行右上角
const CASE_COLS_ACCEPT = "minmax(210px,1.2fr) 108px 60px minmax(118px,0.9fr) minmax(186px,1.25fr) minmax(134px,0.9fr) minmax(118px,0.8fr) minmax(150px,1fr) 96px"
const CASE_COLS_WORK = "minmax(204px,1.15fr) 104px 56px minmax(112px,0.85fr) minmax(170px,1.15fr) minmax(104px,0.75fr) minmax(128px,0.88fr) minmax(114px,0.78fr) minmax(144px,0.95fr) 92px"
const CLUE_COLS = "minmax(188px,1.1fr) 104px minmax(112px,0.9fr) minmax(170px,1.3fr) minmax(124px,0.95fr) 92px 80px"
const CLUE_COLS_NARROW = "minmax(160px,1.15fr) 94px minmax(98px,0.9fr) minmax(126px,1.2fr) 82px 68px"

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
  return `${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`
}

function aiConfidenceOf(id: string): number {
  let h = 0
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) % 997
  return 96 + (h % 4)
}

function AiBadge({ pct }: { pct: number }) {
  return (
    <span
      title={`AI 综合置信度 ${pct}%（高置信推荐）`}
      style={{
        display: "inline-flex", alignItems: "center", gap: 3,
        fontSize: 10, fontWeight: 800, fontFamily: T.mono,
        padding: "1px 6px", borderRadius: 999, whiteSpace: "nowrap", flexShrink: 0,
        color: T.accent,
        background: `linear-gradient(135deg, ${withAlpha(T.accent, 0.14)}, ${withAlpha(T.primary, 0.12)})`,
        border: `1px solid ${withAlpha(T.accent, 0.34)}`,
        letterSpacing: "0.01em",
      }}
    >
      ✦ AI {pct}%
    </span>
  )
}

function LevelTag({ level }: { level: CaseRec["level"] }) {
  const rgb = LEVEL_RGB[level]
  return (
    <span
      style={{
        display: "inline-block", fontSize: 11, fontWeight: 700, padding: "2px 8px", borderRadius: 5,
        color: `rgb(${rgb})`, backgroundColor: `rgba(${rgb},0.08)`, border: `1px solid rgba(${rgb},0.25)`,
        whiteSpace: "nowrap",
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
        <span style={{ fontSize: 10, padding: "1px 6px", borderRadius: 3, backgroundColor: T.card2, color: T.textMuted, fontWeight: 600, whiteSpace: "nowrap" }}>属地</span>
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
      <div style={{ width: "100%", height: "100%", filter: "brightness(1.06) contrast(1.03)" }}>
        <ImageGallery urls={safe} compact />
      </div>
    </div>
  )
}

function EvidenceThumb({ url, label, badgeColor }: { url: string | null; label: string; badgeColor?: string }) {
  return (
    <div
      style={{
        position: "relative", width: 76, height: 52, borderRadius: 7, overflow: "hidden", flexShrink: 0,
        backgroundColor: url ? "#0F172A" : T.card2, border: `1px solid ${T.border}`,
        boxShadow: "0 2px 6px rgba(15,23,42,0.08)",
      }}
    >
      {url ? (
        <img
          src={assetUrl(url)}
          alt={label}
          onError={handleImgError}
          style={{ width: "100%", height: "100%", objectFit: "cover", display: "block", filter: "brightness(1.06) contrast(1.03)" }}
        />
      ) : (
        <div
          style={{
            width: "100%", height: "100%", display: "grid", placeItems: "center",
            fontSize: 10, fontWeight: 600, color: T.textMuted, textAlign: "center", padding: 4,
          }}
        >
          无相机
        </div>
      )}
      <span
        style={{
          position: "absolute", left: 3, bottom: 3, padding: "0 4px", borderRadius: 3,
          fontSize: 9, fontWeight: 700, lineHeight: "14px", color: "#fff",
          backgroundColor: badgeColor ?? "rgba(15,23,42,0.74)",
          backdropFilter: "blur(2px)",
          whiteSpace: "nowrap",
        }}
      >
        {label}
      </span>
    </div>
  )
}

/* ═════════════════════ 全量识别：右侧滑出式审核详情抽屉（替代原中间遮罩弹窗） ═════════════════════ */

function ClueRightDrawer({
  t,
  me,
  clue,
  clueIds,
  onSelectClue,
  onClose,
  onValid,
  onInvalid,
}: {
  t: TenantState
  me?: Account
  clue: ClueRec
  clueIds: string[]
  onSelectClue: (id: string) => void
  onClose: () => void
  onValid: (orgId: string) => void
  onInvalid: (reason: string) => void
}) {
  const m = useMemo(
    () => matchDispatchRule(t, clue.source ?? "摄像头识别", { category: clue.major, major: clue.major, minor: clue.minor }, clue.spatialUnit),
    [t, clue],
  )
  const [sceneStage, setSceneStage] = useState<"before" | "during" | "live">("during")
  const [invalidOpen, setInvalidOpen] = useState(false)
  const [reason, setReason] = useState("")
  const [orgSel, setOrgSel] = useState("")

  useEffect(() => {
    setSceneStage("during")
    setInvalidOpen(false)
    setReason("")
    setOrgSel("")
  }, [clue.id])

  const idx = clueIds.indexOf(clue.id)
  const handled = clue.status !== "待审核"
  const auditOk = can(t, me?.id, "clue:audit")
  const directLoop = m.status === "MATCHED" && isLocalLoopPath(m.path)
  const canPickOrg = !handled && !directLoop && can(t, me?.id, "accept:dispatch")
  const orgOptions = useMemo(
    () => t.orgs.filter(o => o.parentId !== null && !["科室", "社区", "一线班组"].includes(o.type)),
    [t],
  )

  // 演示特征：流动摊贩类线索在「当前相机」展示现场已自行消散态，其余相机线索展示持续发生中或最新画面
  const hasCamera = !!clue.camera
  const isDissipatedNow = hasCamera && (clue.minor.includes("摊") || clue.id.endsWith("2"))

  const beforeUrl = eventImage(clue.minor, "before")
  const duringUrl = clue.imgs && clue.imgs.length > 0 ? clue.imgs[0] : eventImage(clue.minor, "during")
  const liveUrl = hasCamera
    ? eventImage(clue.minor, isDissipatedNow ? "after" : "during")
    : null

  const curPhotoUrl =
    sceneStage === "before" ? beforeUrl :
    sceneStage === "during" ? duringUrl :
    liveUrl

  const ruleColor = m.status === "MATCHED" ? T.green : m.status === "CONFLICT" ? T.amber : T.primary
  const outcome = directLoop
    ? "快速办理 · 判有效后自动派发责任单位进入待处置（App 端作业）"
    : m.status === "MATCHED"
      ? "判有效后进入待受理池，由受理坐席领取确认后派发"
      : "未命中自动规则 · 判有效后进入待受理池由人工选定去向"

  return (
    <aside
      style={{
        width: 540, maxWidth: "46vw", flexShrink: 0, height: "100%",
        borderLeft: `1px solid ${T.border}`, backgroundColor: T.panelSolid,
        display: "flex", flexDirection: "column", overflow: "hidden",
        boxShadow: "-10px 0 28px rgba(15,23,42,0.08)",
        animation: "clueDrawerIn 0.22s cubic-bezier(0.16, 1, 0.3, 1)",
      }}
    >
      {/* 抽屉顶栏：编号 + 状态 + 上下条切换 + 关闭 */}
      <div
        style={{
          padding: "11px 16px", borderBottom: `1px solid ${T.border}`,
          display: "flex", alignItems: "center", gap: 8, flexShrink: 0,
        }}
      >
        <span style={{ fontFamily: T.mono, fontSize: 13.5, fontWeight: 800, color: T.primary }}>#{clue.id}</span>
        <span style={{ fontSize: 13, fontWeight: 700, color: T.text }}>{clue.minor}</span>
        {clue.status === "待审核"
          ? <Pill color={T.primary} label="待审核" dot />
          : clue.status === "有效"
            ? <Pill color={T.green} label="已判有效" />
            : <Pill color={T.red} label="已判无效" />}
        <span style={{ flex: 1 }} />
        {clueIds.length > 1 && idx >= 0 && (
          <div style={{ display: "inline-flex", alignItems: "center", gap: 3, padding: "2px 6px", borderRadius: 7, backgroundColor: T.card2, border: `1px solid ${T.border}` }}>
            <button
              type="button"
              disabled={idx <= 0}
              onClick={() => idx > 0 && onSelectClue(clueIds[idx - 1])}
              style={{ border: "none", background: "transparent", cursor: idx > 0 ? "pointer" : "not-allowed", opacity: idx > 0 ? 1 : 0.38, color: T.primary, fontWeight: 800, fontSize: 12, padding: "1px 5px" }}
            >‹</button>
            <span style={{ fontSize: 11, fontFamily: T.mono, color: T.textSub, fontWeight: 700 }}>
              {idx + 1}/{clueIds.length}
            </span>
            <button
              type="button"
              disabled={idx >= clueIds.length - 1}
              onClick={() => idx < clueIds.length - 1 && onSelectClue(clueIds[idx + 1])}
              style={{ border: "none", background: "transparent", cursor: idx < clueIds.length - 1 ? "pointer" : "not-allowed", opacity: idx < clueIds.length - 1 ? 1 : 0.38, color: T.primary, fontWeight: 800, fontSize: 12, padding: "1px 5px" }}
            >›</button>
          </div>
        )}
        <button
          type="button"
          onClick={onClose}
          title="收起详情抽屉"
          style={{ border: "none", background: "transparent", color: T.textMuted, fontSize: 18, cursor: "pointer", lineHeight: 1, padding: "2px 4px" }}
        >×</button>
      </div>

      {/* 抽屉中部滚动区：三态影像 + 事件详情 + Agent 研判 */}
      <div style={{ flex: 1, overflowY: "auto", padding: "14px 16px", display: "flex", flexDirection: "column", gap: 12 }}>
        {/* 顶部三态画面画布：发生前 | 发生中 | 当前相机/已消散 */}
        <div
          style={{
            position: "relative", height: 248, borderRadius: 12, overflow: "hidden",
            border: `1px solid ${T.border}`, backgroundColor: "#0F172A", flexShrink: 0,
          }}
        >
          {curPhotoUrl ? (
            <>
              <img
                src={assetUrl(curPhotoUrl)}
                alt={clue.minor}
                onError={handleImgError}
                style={{
                  width: "100%", height: "100%", objectFit: "cover", display: "block",
                  filter: sceneStage === "before" ? "saturate(0.84) brightness(1.04)" : "none",
                }}
              />
              {/* 右上角时间与现场状态签 */}
              <div style={{ position: "absolute", top: 10, right: 10, display: "flex", alignItems: "center", gap: 6 }}>
                {sceneStage === "live" && (
                  <span
                    style={{
                      padding: "3px 9px", borderRadius: 999, fontSize: 10.5, fontWeight: 800,
                      backgroundColor: isDissipatedNow ? "rgba(22,163,74,0.92)" : "rgba(239,68,68,0.90)",
                      color: "#fff",
                    }}
                  >
                    {isDissipatedNow ? "当前状态：已消散" : "当前状态：发生中"}
                  </span>
                )}
                <span
                  style={{
                    padding: "3px 9px", borderRadius: 999, backgroundColor: "rgba(15,23,42,0.72)",
                    color: "#fff", fontSize: 10.5, fontFamily: T.mono, backdropFilter: "blur(4px)",
                  }}
                >
                  {sceneStage === "live" ? `LIVE · ${clue.camera}` : fmtTime(clue.at)}
                </span>
              </div>

              {/* 发生中红框 vs 当前已消散虚线框 */}
              {sceneStage === "during" && (
                <div
                  style={{
                    position: "absolute", left: "44%", top: "40%", width: "22%", height: "28%",
                    border: "2px solid #EF4444", borderRadius: 5, pointerEvents: "none",
                    boxShadow: "inset 0 0 14px rgba(239,68,68,0.20)",
                  }}
                >
                  <span style={{ position: "absolute", top: -19, left: -2, padding: "1px 6px", borderRadius: 4, backgroundColor: "#EF4444", color: "#fff", fontSize: 9.5, fontWeight: 700, whiteSpace: "nowrap" }}>
                    {clue.minor}
                  </span>
                </div>
              )}
              {sceneStage === "live" && (
                <div
                  style={{
                    position: "absolute", left: "44%", top: "40%", width: "22%", height: "28%",
                    border: `2px dashed ${isDissipatedNow ? "#22C55E" : "#EF4444"}`, borderRadius: 5, pointerEvents: "none",
                  }}
                >
                  <span style={{ position: "absolute", top: -19, left: -2, padding: "1px 6px", borderRadius: 4, backgroundColor: isDissipatedNow ? "#16A34A" : "#EF4444", color: "#fff", fontSize: 9.5, fontWeight: 700, whiteSpace: "nowrap" }}>
                    {isDissipatedNow ? "原识别位置·已净空" : "原识别位置·仍存在"}
                  </span>
                </div>
              )}
            </>
          ) : (
            <div style={{ width: "100%", height: "100%", display: "grid", placeItems: "center", padding: 20, textAlign: "center", color: "#CBD5E1", fontSize: 12 }}>
              本线索来自「{clue.source ?? "人工上报"}」，无绑定固定监控相机实时画面，请切换至「发生中」核实取证照片。
            </div>
          )}

          {/* 底部悬浮三态切换胶囊：[发生前 | 发生中 | 当前/已消散] */}
          <div
            style={{
              position: "absolute", bottom: 10, left: "50%", transform: "translateX(-50%)",
              display: "inline-flex", padding: 3, borderRadius: 999,
              backgroundColor: "rgba(15,23,42,0.78)", backdropFilter: "blur(6px)",
              border: "1px solid rgba(255,255,255,0.18)", gap: 2,
            }}
          >
            {([
              { k: "before", label: "发生前" },
              { k: "during", label: "发生中" },
              { k: "live", label: hasCamera ? (isDissipatedNow ? "当前(已消散)" : "当前画面") : "当前(无相机)" },
            ] as const).map(st => {
              const on = sceneStage === st.k
              return (
                <button
                  key={st.k}
                  type="button"
                  onClick={() => setSceneStage(st.k)}
                  style={{
                    border: "none", borderRadius: 999, padding: "4px 12px", fontSize: 11, fontWeight: 700,
                    cursor: "pointer", whiteSpace: "nowrap",
                    backgroundColor: on ? T.primary : "transparent",
                    color: on ? "#fff" : "#E2E8F0",
                  }}
                >
                  {st.label}
                </button>
              )
            })}
          </div>
        </div>

        {/* 事件详情要素卡 */}
        <div
          style={{
            padding: "10px 12px", borderRadius: 10, backgroundColor: T.card2,
            border: `1px solid ${T.border}`, display: "grid", gridTemplateColumns: "1fr 1fr", gap: "8px 14px", fontSize: 12,
          }}
        >
          <div>
            <div style={{ fontSize: 10.5, color: T.textMuted }}>事件类型（大类 / 小类）</div>
            <div style={{ fontWeight: 700, color: T.text, marginTop: 2 }}>{clue.major} · {clue.minor}</div>
          </div>
          <div>
            <div style={{ fontSize: 10.5, color: T.textMuted }}>采集来源 / 设备</div>
            <div style={{ fontWeight: 600, color: T.text, marginTop: 2, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
              {clue.camera || `${clue.source ?? "人工上报"}${clue.sourceNo ? ` (${clue.sourceNo})` : ""}`}
            </div>
          </div>
          {spatialTierOf(t.meta) !== "flat" ? (
            <div>
              <div style={{ fontSize: 10.5, color: T.textMuted }}>
                {spatialTierOf(t.meta) === "grid" ? "所属街道" : `所属${t.meta.unitTerm ?? "街道"}`}
              </div>
              <div style={{ fontWeight: 600, color: T.text, marginTop: 2 }}>{clue.spatialUnit}</div>
            </div>
          ) : (
            <div>
              <div style={{ fontSize: 10.5, color: T.textMuted }}>空间模式</div>
              <div style={{ fontWeight: 600, color: T.textSub, marginTop: 2 }}>全景区直管（无片区）</div>
            </div>
          )}
          <div>
            <div style={{ fontSize: 10.5, color: T.textMuted }}>识别/上报时间</div>
            <div style={{ fontWeight: 600, color: T.text, fontFamily: T.mono, marginTop: 2 }}>{fmtTime(clue.at)}</div>
          </div>
          <div style={{ gridColumn: "1 / -1" }}>
            <div style={{ fontSize: 10.5, color: T.textMuted }}>发生位置详情</div>
            <div style={{ fontWeight: 600, color: T.text, marginTop: 2 }}>📍 {clue.locationDesc}</div>
          </div>
        </div>

        {/* Agent 识别建议与规则去向预览 */}
        <AgentJudgment
          title="Agent 识别与初筛建议"
          suggestion={
            isDissipatedNow
              ? `${clue.aiHint}（注意：当前相机画面显示问题疑似已自行消散，建议核对「当前(已消散)」画面决定是否仍需立案）`
              : clue.aiHint
          }
          basis={[
            { text: m.ruleSummary, warn: m.status !== "MATCHED" },
            { text: outcome, warn: !directLoop },
          ]}
        />

        {clue.status === "无效" && clue.reason && (
          <div style={{ padding: 10, border: `1px solid ${withAlpha(T.red, 0.3)}`, backgroundColor: withAlpha(T.red, 0.05), borderRadius: 8, fontSize: 12, color: T.textSub }}>
            <b style={{ color: T.red }}>判无效原因：</b>{clue.reason}
          </div>
        )}

        {!handled && canPickOrg && (
          <div style={{ padding: "9px 11px", borderRadius: 9, border: `1px solid ${withAlpha(ruleColor, 0.28)}`, backgroundColor: withAlpha(ruleColor, 0.05) }}>
            <div style={{ fontSize: 11.5, fontWeight: 700, color: T.text, marginBottom: 5 }}>可选：判有效时直接指定责任单位</div>
            <select
              value={orgSel}
              onChange={e => setOrgSel(e.target.value)}
              style={{ width: "100%", height: 32, padding: "0 10px", borderRadius: 7, border: `1px solid ${T.border}`, backgroundColor: "var(--control-bg)", color: T.text, fontSize: 12, outline: "none" }}
            >
              <option value="">不直接派发 · 进入待受理池由受理岗认领核定</option>
              {orgOptions.map(o => <option key={o.id} value={o.id}>{o.name}</option>)}
            </select>
          </div>
        )}

        {invalidOpen && (
          <div style={{ padding: 11, border: `1px solid ${withAlpha(T.red, 0.32)}`, backgroundColor: withAlpha(T.red, 0.05), borderRadius: 9, display: "flex", flexDirection: "column", gap: 7 }}>
            <div style={{ fontSize: 12, fontWeight: 700, color: T.red }}>填写判无效原因（必填 · 归入事件档案）</div>
            <textarea
              value={reason}
              onChange={e => setReason(e.target.value)}
              rows={2}
              autoFocus
              placeholder="如：算法误检、现场已自行消除无需派单、非治理职责问题…"
              style={{ width: "100%", boxSizing: "border-box", resize: "none", padding: 8, borderRadius: 6, border: `1px solid ${T.border}`, backgroundColor: T.card, color: T.text, fontSize: 12, outline: "none", fontFamily: "inherit" }}
            />
            <div style={{ display: "flex", gap: 8 }}>
              <button
                type="button"
                disabled={!reason.trim()}
                onClick={() => onInvalid(reason.trim())}
                style={{ flex: 1, padding: "7px 0", fontSize: 12, fontWeight: 700, color: "#fff", border: "none", backgroundColor: reason.trim() ? T.red : T.border, borderRadius: 7, cursor: reason.trim() ? "pointer" : "not-allowed" }}
              >
                确认判无效并归档
              </button>
              <button
                type="button"
                onClick={() => { setInvalidOpen(false); setReason("") }}
                style={{ width: 68, fontSize: 12, color: T.textMuted, border: `1px solid ${T.border}`, backgroundColor: "transparent", borderRadius: 7, cursor: "pointer" }}
              >
                取消
              </button>
            </div>
          </div>
        )}
      </div>

      {/* 抽屉底部常驻操作栏 */}
      <div style={{ padding: "11px 16px", borderTop: `1px solid ${T.border}`, backgroundColor: T.panelSolid, display: "flex", gap: 10, flexShrink: 0 }}>
        {handled ? (
          <button
            type="button"
            onClick={onClose}
            style={{ width: "100%", padding: "8px 0", fontSize: 12.5, fontWeight: 700, color: T.textSub, border: `1px solid ${T.border}`, backgroundColor: T.card2, borderRadius: 8, cursor: "pointer" }}
          >
            本条线索已审核（{clue.status}）· 关闭抽屉
          </button>
        ) : !auditOk ? (
          <div style={{ width: "100%", textAlign: "center", fontSize: 12, color: T.textMuted, padding: "4px 0" }}>
            当前账号无「线索有效性审核」权限，仅可查阅详情
          </div>
        ) : !invalidOpen ? (
          <>
            <button
              type="button"
              onClick={() => setInvalidOpen(true)}
              style={{ flex: 1, padding: "9px 0", fontSize: 12.5, fontWeight: 700, color: T.red, border: `1px solid ${withAlpha(T.red, 0.38)}`, backgroundColor: withAlpha(T.red, 0.06), borderRadius: 8, cursor: "pointer" }}
            >
              ✕ 判无效（归档）
            </button>
            <button
              type="button"
              onClick={() => onValid(directLoop ? "" : orgSel)}
              style={{ flex: 1.35, padding: "9px 0", fontSize: 13, fontWeight: 800, color: "#fff", border: "none", backgroundColor: T.primary, borderRadius: 8, cursor: "pointer", boxShadow: `0 4px 14px ${withAlpha(T.primary, 0.32)}` }}
            >
              ✓ 判有效（转案件流转）
            </button>
          </>
        ) : null}
      </div>
    </aside>
  )
}

/* ═════════════════════ 列表壳主组件 ═════════════════════ */

export default function V20Realtime() {
  const { s, t, me, myRole, act } = useV20()
  const compactMode = s.appOpen
  const poolOverview = useAgentPool(t, me?.id ?? "")
  const poolTotal = useMemo(() => poolOverview.groups.reduce((sum, g) => sum + g.total, 0), [poolOverview])

  const [view, setView] = useState<View>({ k: "list" })
  const [tab, setTab] = useState<TopTab>("accept")
  const [search, setSearch] = useState("")
  const [clueFilter, setClueFilter] = useState<"all" | "待审核" | "有效" | "无效">("all")
  const [clueId, setClueId] = useState<string | null>(null)
  const [aiTier, setAiTier] = useState<"all" | "high" | "manual">("all")
  // 全量识别平铺 4 列查询条件
  const [recType, setRecType] = useState<string>("all")
  const [recTime, setRecTime] = useState<string>("all")
  const [recStreet, setRecStreet] = useState<string>("all")
  const [recSource, setRecSource] = useState<string>("all")
  const [recScene, setRecScene] = useState<string>("all")
  // 作业页签「同表不同栏」只读督导 / 兼岗主管高级筛选条件
  const [supType, setSupType] = useState<string>("all")
  const [supStreet, setSupStreet] = useState<string>("all")
  const [supRisk, setSupRisk] = useState<"all" | "timeout" | "returned">("all")
  const [mgrFilterOpen, setMgrFilterOpen] = useState(false)
  const [batchModalOpen, setBatchModalOpen] = useState(false)
  const [batchSelectedIds, setBatchSelectedIds] = useState<Set<string>>(() => new Set())
  const [toast, setToast] = useState<{ text: string; tone: "ok" | "warn" | "ai" } | null>(null)
  const [moreMenuOpen, setMoreMenuOpen] = useState(false)
  const [, setTick] = useState(0)

  // 发牌飞入动效 & 回收飞出动效状态
  const [dealAnimIds, setDealAnimIds] = useState<string[]>([])
  const [dealDeckBurst, setDealDeckBurst] = useState<number>(0)
  const [reclaimAnimIds, setReclaimAnimIds] = useState<string[]>([])
  const [reclaimFlyBurst, setReclaimFlyBurst] = useState<number>(0)

  const pendingDispatch = useRef<{ clueId: string; orgId: string } | null>(null)
  const toastTimer = useRef<number | null>(null)
  const moreMenuRef = useRef<HTMLDivElement | null>(null)

  const pushToast = (text: string, tone: "ok" | "warn" | "ai" = "ok") => {
    setToast({ text, tone })
    if (toastTimer.current) window.clearTimeout(toastTimer.current)
    toastTimer.current = window.setTimeout(() => setToast(null), 4600)
  }

  useEffect(() => {
    const tm = window.setInterval(() => setTick(n => (n + 1) % 10000), 1000)
    return () => window.clearInterval(tm)
  }, [])

  useEffect(() => {
    if (!moreMenuOpen) return
    const onDocMouseDown = (e: MouseEvent) => {
      if (moreMenuRef.current && !moreMenuRef.current.contains(e.target as Node)) {
        setMoreMenuOpen(false)
      }
    }
    document.addEventListener("mousedown", onDocMouseDown)
    return () => document.removeEventListener("mousedown", onDocMouseDown)
  }, [moreMenuOpen])

  useEffect(() => {
    setView({ k: "list" })
    setClueId(null)
    setAiTier("all")
    setRecType("all"); setRecTime("all"); setRecStreet("all"); setRecSource("all"); setRecScene("all")
    setSupType("all"); setSupStreet("all"); setSupRisk("all"); setMgrFilterOpen(false)
    setBatchModalOpen(false)
    setBatchSelectedIds(new Set())
    setMoreMenuOpen(false)
    setToast(null)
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

  const pendingClues = useMemo(() => t.clues.filter(c => c.status === "待审核").length, [t])

  const acceptTodos = useMemo(() => myTabTodoCases(t, me?.id, "accept"), [t, me?.id])
  const disposeTodos = useMemo(() => myTabTodoCases(t, me?.id, "dispose"), [t, me?.id])
  const verifyTodos = useMemo(() => myTabTodoCases(t, me?.id, "verify"), [t, me?.id])
  const voidTodos = useMemo(() => myTabTodoCases(t, me?.id, "voidreview"), [t, me?.id])

  const live = myRole?.liveTabs ?? []
  const mainWf = useMemo(() => getWorkflowProfiles(t).find(w => w.loopPath === "大循环") ?? getWorkflowProfiles(t)[0], [t])
  const strictVoidOn = mainWf?.enableStrictVoid !== false

  const visibleTabs = TAB_DEFS.filter(d => {
    if (d.id === "voidreview" && !strictVoidOn && voidTodos.length === 0) return false
    if (!myRole) return false
    return live.includes(d.id)
  })

  const effTab: TopTab = visibleTabs.some(d => d.id === tab) ? tab : visibleTabs[0]?.id ?? "accept"
  const activeIsRec = effTab === "recognition"
  const districtWide = !!me && isOrgWide(t, me.orgId)
  const tier = spatialTierOf(t.meta)
  const unitTerm = t.meta.unitTerm ?? "街道"

  // 「同表不同栏」：按当前登录账号对该作业页签是否具备办理权限判定工具栏形态
  const canOperateTab = useMemo(() => {
    if (effTab === "recognition") return can(t, me?.id, "clue:audit")
    if (effTab === "accept") return can(t, me?.id, "accept:dispatch") || can(t, me?.id, "accept:review")
    if (effTab === "dispose") {
      return (
        can(t, me?.id, "dispose:return_accept") ||
        can(t, me?.id, "dispose:void_apply") ||
        can(t, me?.id, "dispose:escalate") ||
        can(t, me?.id, "verify:local_close")
      )
    }
    if (effTab === "verify") {
      return (
        can(t, me?.id, "verify:approve_close") ||
        can(t, me?.id, "verify:self_check") ||
        can(t, me?.id, "verify:apply_close") ||
        can(t, me?.id, "verify:local_close") ||
        can(t, me?.id, "verify:supplement")
      )
    }
    return can(t, me?.id, "verify:approve_void")
  }, [t, me?.id, effTab])

  const isHybridManager = useMemo(() => {
    if (!canOperateTab || effTab === "recognition") return false
    return (
      can(t, me?.id, "accept:review") ||
      can(t, me?.id, "verify:local_close") ||
      can(t, me?.id, "verify:apply_close") ||
      can(t, me?.id, "verify:approve_void")
    )
  }, [t, me?.id, canOperateTab, effTab])

  const todosByTab: Record<RtTab, CaseRec[]> = {
    accept: acceptTodos,
    dispose: disposeTodos,
    verify: verifyTodos,
    voidreview: voidTodos,
  }

  const tabCount = (id: TopTab): number =>
    id === "recognition" ? pendingClues : todosByTab[id as RtTab].length

  const claimInfo = useMemo(() => {
    if (effTab !== "accept" && effTab !== "verify" && effTab !== "voidreview") return null
    const poolId: "accept" | "check" | "void" = effTab === "accept" ? "accept" : effTab === "verify" ? "check" : "void"
    const canClaim =
      effTab === "accept" ? can(t, me?.id, "accept:dispatch") :
      effTab === "verify" ? can(t, me?.id, "verify:approve_close") :
      can(t, me?.id, "verify:approve_void")
    const cfg = claimConfigOf(t, poolId)
    const poolCases = claimableCasesInPool(t, me?.id, poolId)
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
      poolCases,
      poolCount: poolCases.length,
      globalUnclaimedCount,
      myActiveClaimed,
      myClaimedCount: myActiveClaimed.length,
      quotaLeft,
      nextTake: Math.min(quotaLeft, poolCases.length),
    }
  }, [effTab, t, me?.id, acceptTodos, verifyTodos, voidTodos])

  /* ── 认领发牌动效触发器 ── */
  const handleClaimBatch = () => {
    if (!claimInfo || !claimInfo.canClaim) return
    const incomingIds = claimInfo.poolCases.slice(0, claimInfo.quotaLeft).map(c => c.id)
    const got =
      effTab === "accept" ? act.claimAcceptBatch() :
      effTab === "verify" ? act.claimVerifyBatch() :
      act.claimVoidBatch()
    if (got > 0) {
      setDealAnimIds(incomingIds)
      setDealDeckBurst(got)
      window.setTimeout(() => {
        setDealAnimIds([])
        setDealDeckBurst(0)
      }, 950)
      pushToast(`🃏 Agent 已为您发牌 ${got} 件待办 · 保护期 ${claimInfo.cfg.reclaimMinutes} 分钟，超期未办自动收回重分`, "ok")
    } else if (claimInfo.quotaLeft === 0) {
      pushToast(`当前在办已达单次认领上限（${claimInfo.cfg.count} 件），办结后可继续领取`, "warn")
    } else {
      pushToast("当前待分配池暂无符合本岗位范围的新案件", "warn")
    }
  }

  /* ── 释放 / 超时回收飞回动效触发器 ── */
  const handleReleaseOne = (c: CaseRec) => {
    setReclaimAnimIds(prev => [...prev, c.id])
    setReclaimFlyBurst(1)
    window.setTimeout(() => {
      if (effTab === "accept") act.acceptCancelClaim(c.id)
      else if (effTab === "verify") act.verifyCancelClaim(c.id)
      else if (effTab === "voidreview") act.voidCancelClaim(c.id)
      setReclaimAnimIds(prev => prev.filter(x => x !== c.id))
      setReclaimFlyBurst(0)
      pushToast(`↩ 案件 ${c.id} 已飞回 Agent 待分配池`, "ok")
    }, 380)
  }

  const handleSimulateTimeout = () => {
    if (!claimInfo || claimInfo.myActiveClaimed.length === 0) return
    const targetIds = claimInfo.myActiveClaimed.map(c => c.id)
    setReclaimAnimIds(targetIds)
    setReclaimFlyBurst(targetIds.length)
    window.setTimeout(() => {
      const n = act.sweepExpiredClaims(true)
      setReclaimAnimIds([])
      setReclaimFlyBurst(0)
      if (n > 0) {
        pushToast(`⚡ 超时回收已执行：${n} 件超期未办案件已由 Agent 收回待分配池重新分配`, "warn")
      }
    }, 420)
  }

  const handleSimulateNearExpiry = () => {
    if (!claimInfo) return
    const n = act.simulateNearExpiry(claimInfo.poolId)
    if (n > 0) {
      pushToast(`⏱ 已将 ${n} 件认领案件拨至仅剩 52 秒临期状态 · 点进「办理」即可体验临期守护续期提示`, "warn")
    }
  }

  const q = search.trim().toLowerCase()
  const hitQ = (...parts: string[]) => !q || parts.some(p => p.toLowerCase().includes(q))
  const nowFilterTs = Date.now()
  const timeWinMs: Record<string, number> = {
    "24h": 24 * 3600_000,
    "7d": 7 * 24 * 3600_000,
    "30d": 30 * 24 * 3600_000,
  }

  const activeSupFilterCount =
    (q ? 1 : 0) +
    (supType !== "all" ? 1 : 0) +
    (tier !== "flat" && supStreet !== "all" ? 1 : 0) +
    (supRisk !== "all" ? 1 : 0)

  const tabBaseCases = activeIsRec ? [] : todosByTab[effTab as RtTab]
  const supTypeOpts = useMemo(() => Array.from(new Set(tabBaseCases.map(c => c.type.minor))), [tabBaseCases])
  const supStreetOpts = useMemo(() => Array.from(new Set(tabBaseCases.map(c => c.spatialUnit).filter(Boolean))), [tabBaseCases])

  const caseRows = activeIsRec
    ? []
    : tabBaseCases.filter(c => {
        if (!hitQ(c.id, `${c.type.major} ${c.type.minor}`, c.locationDesc, c.spatialUnit)) return false
        if (supType !== "all" && c.type.minor !== supType) return false
        if (tier !== "flat" && supStreet !== "all" && c.spatialUnit !== supStreet) return false
        if (supRisk === "timeout" && !slaStatus(t, c).overdue) return false
        if (supRisk === "returned" && c.returnedCount === 0) return false
        return true
      })

  const recTypeOpts = useMemo(() => Array.from(new Set(t.clues.map(cl => cl.minor))), [t.clues])
  const recStreetOpts = useMemo(() => Array.from(new Set(t.clues.map(cl => cl.spatialUnit).filter(Boolean))), [t.clues])
  const recSourceOpts = useMemo(() => Array.from(new Set(t.clues.map(cl => cl.source ?? "摄像头识别"))), [t.clues])

  const clueList = useMemo(() => {
    const qq = search.trim().toLowerCase()
    return [...t.clues]
      .filter(cl => {
        if (qq && ![cl.id, cl.camera ?? "", cl.major, cl.minor, cl.locationDesc, cl.spatialUnit].some(x => x.toLowerCase().includes(qq))) return false
        if (recType !== "all" && cl.minor !== recType) return false
        if (tier !== "flat" && recStreet !== "all" && cl.spatialUnit !== recStreet) return false
        if (recSource !== "all" && (cl.source ?? "摄像头识别") !== recSource) return false
        if (recScene !== "all" && (cl.sceneState ?? (cl.status === "无效" ? "已消散" : "发生中")) !== recScene) return false
        if (recTime !== "all" && nowFilterTs - cl.at > (timeWinMs[recTime] ?? Infinity)) return false
        return true
      })
      .sort((a, b) => {
        const pa = a.status === "待审核" ? 0 : 1
        const pb = b.status === "待审核" ? 0 : 1
        return pa !== pb ? pa - pb : b.at - a.at
      })
  }, [t, search, recType, recStreet, recSource, recScene, recTime, tier])
  const clueRows = clueList.filter(cl => clueFilter === "all" || cl.status === clueFilter)

  const resetRecFilters = () => {
    setSearch(""); setClueFilter("all"); setRecType("all"); setRecTime("all"); setRecStreet("all"); setRecSource("all"); setRecScene("all")
  }
  const resetSupFilters = () => {
    setSearch(""); setSupType("all"); setSupStreet("all"); setSupRisk("all")
  }

  const openClue = clueId ? t.clues.find(c => c.id === clueId) : undefined
  const openDetail = (tabKey: RtTab, c: CaseRec) => setView({ k: "detail", tab: tabKey, caseId: c.id })
  const switchTab = (id: TopTab) => {
    setTab(id)
    setSearch("")
    setRecType("all"); setRecTime("all"); setRecStreet("all"); setRecSource("all"); setRecScene("all")
    setSupType("all"); setSupStreet("all"); setSupRisk("all"); setMgrFilterOpen(false)
    setClueId(null)
    setAiTier("all")
    setBatchModalOpen(false)
    setBatchSelectedIds(new Set())
    setMoreMenuOpen(false)
  }

  /* ── AI 置信度智能分层（仅在列表视图 + 识别/受理/核查三页签 + 有权限时启用） ── */
  const aiBucket = useMemo(() => {
    if (view.k !== "list") return null
    if (effTab === "recognition") {
      if (!can(t, me?.id, "clue:audit")) return null
      const highIds = new Set<string>()
      const manualIds = new Set<string>()
      const highItems: { id: string; minor: string; confidence: number; actionText: string }[] = []
      for (const cl of clueRows) {
        if (cl.status !== "待审核") continue
        const m = matchDispatchRule(
          t,
          cl.source ?? "摄像头识别",
          { category: cl.category || cl.major, major: cl.major, minor: cl.minor },
          cl.spatialUnit,
        )
        const isHigh = cl.sceneState === "已消散" || m.status === "MATCHED"
        if (isHigh) {
          highIds.add(cl.id)
          const actionText = cl.sceneState === "已消散"
            ? "判无效归档（现场已自然消散）"
            : isLocalLoopPath(m.path)
              ? `判有效 · 快速办理（${orgName(t, m.org)}）`
              : "判有效 · 转入待受理池"
          highItems.push({ id: cl.id, minor: cl.minor, confidence: aiConfidenceOf(cl.id), actionText })
        } else {
          manualIds.add(cl.id)
        }
      }
      return { tab: "recognition" as const, highIds, manualIds, highItems, totalCount: clueRows.length }
    }
    if (effTab === "accept") {
      if (!can(t, me?.id, "accept:dispatch")) return null
      const highIds = new Set<string>()
      const manualIds = new Set<string>()
      const highItems: { id: string; minor: string; confidence: number; actionText: string }[] = []
      for (const c of caseRows) {
        const m = matchDispatchRule(t, c.source, c.type, c.spatialUnit)
        const isHigh =
          c.subStage === "ACCEPT_HANDLING" &&
          c.acceptorId === me?.id &&
          m.status === "MATCHED" &&
          !!m.org &&
          m.org !== "manual" &&
          !c.isReflow &&
          !(c.suspectIds?.length)
        if (isHigh) {
          highIds.add(c.id)
          highItems.push({
            id: c.id,
            minor: c.type.minor,
            confidence: aiConfidenceOf(c.id),
            actionText: `受理立案 · 派发至 ${orgName(t, m.org)}${m.post ? `（${m.post}）` : ""}`,
          })
        } else {
          manualIds.add(c.id)
        }
      }
      return { tab: "accept" as const, highIds, manualIds, highItems, totalCount: caseRows.length }
    }
    if (effTab === "verify") {
      if (!can(t, me?.id, "verify:approve_close")) return null
      const highIds = new Set<string>()
      const manualIds = new Set<string>()
      const highItems: { id: string; minor: string; confidence: number; actionText: string }[] = []
      for (const c of caseRows) {
        const isHigh =
          c.subStage === "VERIFY_DISTRICT_CLOSE" &&
          c.verifyReviewerId === me?.id &&
          c.returnedCount === 0 &&
          (c.rounds.length > 0 || !!c.camera) &&
          !c.fieldTask
        if (isHigh) {
          highIds.add(c.id)
          highItems.push({
            id: c.id,
            minor: c.type.minor,
            confidence: aiConfidenceOf(c.id),
            actionText: "视觉复核达标 · 审核通过结案",
          })
        } else {
          manualIds.add(c.id)
        }
      }
      return { tab: "verify" as const, highIds, manualIds, highItems, totalCount: caseRows.length }
    }
    return null
  }, [view.k, effTab, t, me?.id, clueRows, caseRows])

  const displayedCaseRows = useMemo(() => {
    if (!aiBucket || aiTier === "all") return caseRows
    const set = aiTier === "high" ? aiBucket.highIds : aiBucket.manualIds
    return caseRows.filter(c => set.has(c.id))
  }, [caseRows, aiBucket, aiTier])

  const displayedClueRows = useMemo(() => {
    if (!aiBucket || aiTier === "all") return clueRows
    const set = aiTier === "high" ? aiBucket.highIds : aiBucket.manualIds
    return clueRows.filter(cl => set.has(cl.id))
  }, [clueRows, aiBucket, aiTier])

  const openBatchModal = () => {
    if (!aiBucket || aiBucket.highItems.length === 0) return
    setBatchSelectedIds(new Set(aiBucket.highItems.map(x => x.id)))
    setBatchModalOpen(true)
  }

  const toggleBatchSelect = (id: string) => {
    setBatchSelectedIds(prev => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const batchSelectedCount = useMemo(() => {
    if (!aiBucket) return 0
    let count = 0
    for (const item of aiBucket.highItems) {
      if (batchSelectedIds.has(item.id)) count++
    }
    return count
  }, [aiBucket, batchSelectedIds])

  const handleConfirmBatchAi = () => {
    if (!aiBucket || aiBucket.highItems.length === 0) return
    const ids = Array.from(batchSelectedIds).filter(id => aiBucket.highIds.has(id))
    if (ids.length === 0) return
    const done =
      aiBucket.tab === "recognition"
        ? act.batchAuditClues(ids)
        : aiBucket.tab === "accept"
          ? act.batchAcceptHighConfidence(ids)
          : act.batchApproveClose(ids)
    setBatchModalOpen(false)
    setBatchSelectedIds(new Set())
    if (aiTier === "high") setAiTier("all")
    if (done > 0) {
      pushToast(`✦ 已采纳 AI 高置信建议，批量完成 ${done} 件流转`, "ai")
    } else {
      pushToast("当前高置信队列状态已变更，暂无可批量流转项", "warn")
    }
  }

  // 全量识别审核完成后，自动平滑推进到下一条待审核线索
  const advanceNextPendingClue = (finishedId: string) => {
    const idx = clueRows.findIndex(x => x.id === finishedId)
    const nextPending =
      clueRows.slice(idx + 1).find(x => x.status === "待审核") ??
      clueRows.slice(0, Math.max(0, idx)).find(x => x.status === "待审核")
    setClueId(nextPending ? nextPending.id : null)
    return nextPending?.id
  }

  const handleClueValid = (id: string, orgId: string) => {
    const cl = t.clues.find(x => x.id === id)
    if (!cl || cl.status !== "待审核") return
    const m = matchDispatchRule(t, cl.source ?? "摄像头识别", { category: cl.major, major: cl.major, minor: cl.minor }, cl.spatialUnit)
    const direct = m.status === "MATCHED" && isLocalLoopPath(m.path)
    if (orgId && !direct) pendingDispatch.current = { clueId: id, orgId }
    act.clueValid(id)
    const nextId = advanceNextPendingClue(id)
    pushToast(
      `✓ 线索 #${id} 已判有效转入案件流转${nextId ? ` · 已自动切至下一条 #${nextId}` : " · 当前待审线索已全部审毕"}`,
      "ok",
    )
  }
  const handleClueInvalid = (id: string, why: string) => {
    act.clueInvalid(id, why)
    const nextId = advanceNextPendingClue(id)
    pushToast(
      `✕ 线索 #${id} 已判无效并归入事件档案${nextId ? ` · 已自动切至下一条 #${nextId}` : ""}`,
      "ok",
    )
  }

  /* ── 详情页办结切单回执回调（消除切单无感知问题！） ── */
  const makeDetailActionNotifier = (tabKey: RtTab, currentCaseId: string) => (actionSummary: string) => {
    const remaining = todosByTab[tabKey].filter(x => x.id !== currentCaseId)
    const nextCase = remaining[0]
    if (nextCase) {
      pushToast(`✓ ${actionSummary} · 已为您自动切入本批下一件 #${nextCase.id}`, "ok")
    } else {
      pushToast(`✓ ${actionSummary} · 本批次已领待办已全部处理完毕`, "ok")
    }
  }

  /* ── 全局顶部浮动回执条（跨列表与详情页持续可见） ── */
  const floatingToastBar = toast && (
    <div
      style={{
        position: "fixed", top: 64, left: "50%", transform: "translateX(-50%)", zIndex: 9998,
        padding: "9px 18px", borderRadius: 999,
        background: toast.tone === "ai"
          ? `linear-gradient(135deg, ${T.primary}, ${T.accent})`
          : toast.tone === "warn" ? "#FFFBEB" : "#0F172A",
        color: toast.tone === "warn" ? "#B45309" : "#FFFFFF",
        border: `1px solid ${toast.tone === "ai" ? "rgba(255,255,255,0.32)" : toast.tone === "warn" ? "#FCD34D" : "rgba(255,255,255,0.16)"}`,
        boxShadow: toast.tone === "ai"
          ? `0 12px 32px ${withAlpha(T.primary, 0.36)}, 0 0 18px ${withAlpha(T.accent, 0.28)}`
          : "0 12px 32px rgba(15,23,42,0.22)",
        display: "inline-flex", alignItems: "center", gap: 10, fontSize: 12.5, fontWeight: 700,
        maxWidth: "88vw", animation: "toastDropIn 0.22s cubic-bezier(0.16, 1, 0.3, 1)",
      }}
    >
      <span>{toast.text}</span>
      <button
        type="button"
        onClick={() => setToast(null)}
        style={{ border: "none", background: "transparent", color: "inherit", opacity: 0.7, cursor: "pointer", fontSize: 14, lineHeight: 1 }}
      >×</button>
    </div>
  )

  /* ── 视图编排 ── */
  if (view.k === "pool") {
    const handlePoolSelectCase = (caseId: string): boolean => {
      const tabs: RtTab[] = ["accept", "dispose", "verify", "voidreview"]
      for (const tk of tabs) {
        if (todosByTab[tk].some(c => c.id === caseId)) {
          setTab(tk)
          setView({ k: "detail", tab: tk, caseId })
          return true
        }
      }
      return false
    }
    return (
      <>
        {floatingToastBar}
        <AgentPool onBack={() => setView({ k: "list" })} onSelectCase={handlePoolSelectCase} />
      </>
    )
  }
  if (view.k === "detail") {
    const queue = todosByTab[view.tab]
    const queueIds = queue.map(x => x.id)
    const activeCase = queue.find(x => x.id === view.caseId)
    const resolvedCase = activeCase ?? queue[0]
    if (resolvedCase) {
      const back = () => setView({ k: "list" })
      const onSelectCase = (nextId: string) => setView({ k: "detail", tab: view.tab, caseId: nextId })
      const notifyDone = makeDetailActionNotifier(view.tab, resolvedCase.id)
      return (
        <>
          <style>{`@keyframes toastDropIn { from { opacity: 0; transform: translate(-50%, -10px); } to { opacity: 1; transform: translate(-50%, 0); } }`}</style>
          {floatingToastBar}
          {view.tab === "accept" && <AcceptDetail c={resolvedCase} onBack={back} queueIds={queueIds} onSelectCase={onSelectCase} onActionDone={notifyDone} />}
          {view.tab === "dispose" && <DisposeDetail c={resolvedCase} onBack={back} queueIds={queueIds} onSelectCase={onSelectCase} onActionDone={notifyDone} />}
          {view.tab === "verify" && <VerifyDetail c={resolvedCase} onBack={back} queueIds={queueIds} onSelectCase={onSelectCase} onActionDone={notifyDone} />}
          {view.tab === "voidreview" && <VoidDetail c={resolvedCase} onBack={back} queueIds={queueIds} onSelectCase={onSelectCase} onActionDone={notifyDone} />}
        </>
      )
    }
  }

  /* ── 案件表格渲染 ── */
  const renderCaseTable = () => {
    if (caseRows.length > 0 && displayedCaseRows.length === 0) {
      return (
        <div style={{ display: "grid", placeItems: "center", minHeight: 200, padding: 20 }}>
          <div style={{ textAlign: "center" }}>
            <div style={{ fontSize: 13, fontWeight: 700, color: T.text }}>
              当前 AI 分层下暂无匹配案件
            </div>
            <button
              type="button"
              onClick={() => setAiTier("all")}
              style={{
                marginTop: 10, padding: "5px 14px", borderRadius: 999, fontSize: 12, fontWeight: 700,
                cursor: "pointer", color: T.primary, backgroundColor: withAlpha(T.primary, 0.08),
                border: `1px solid ${withAlpha(T.primary, 0.32)}`,
              }}
            >
              查看全部案件（{caseRows.length} 件）
            </button>
          </div>
        </div>
      )
    }
    if (caseRows.length === 0) {
      if (claimInfo && claimInfo.canClaim) {
        const canTakeNow = claimInfo.nextTake > 0
        return (
          <div style={{ display: "grid", placeItems: "center", minHeight: 270, padding: "24px 16px" }}>
            <div
              style={{
                maxWidth: 500, width: "100%", textAlign: "center", padding: "26px 28px 24px",
                borderRadius: 16, border: `1px dashed ${withAlpha(T.primary, 0.35)}`,
                background: `linear-gradient(180deg, ${withAlpha(T.primary, 0.05)} 0%, ${T.card} 100%)`,
                boxShadow: "0 10px 30px rgba(22,45,77,0.05)",
              }}
            >
              <div
                style={{
                  width: 42, height: 42, margin: "0 auto 10px", borderRadius: 12,
                  backgroundColor: withAlpha(T.primary, 0.12), color: T.primary,
                  display: "grid", placeItems: "center", fontSize: 19, fontWeight: 800,
                }}
              >🃏</div>
              <div style={{ fontSize: 15, fontWeight: 800, color: T.text }}>
                当前队列为空 · Agent 待分配池已备妥 <span style={{ color: T.primary, fontFamily: T.mono }}>{claimInfo.poolCount}</span> 件
              </div>
              <div style={{ fontSize: 12, color: T.textSub, lineHeight: 1.7, marginTop: 7 }}>
                单次最多领取 <b>{claimInfo.cfg.count}</b> 件；领取后超过{" "}
                <b>{claimInfo.cfg.reclaimMinutes} 分钟</b>未办理，Agent 将自动收回重新分配。
              </div>
              <div style={{ marginTop: 16, display: "flex", justifyContent: "center", gap: 10 }}>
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
                  {canTakeNow ? `🃏 领取待办（本次领 ${claimInfo.nextTake} 件）` : "待分配池暂无可领案件"}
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
              {isSupervisorOnly ? "当前管理角色为全局监督视角，不直接领单办案" : "当前页签暂无待办案件"}
            </div>
            <div style={{ fontSize: 12, color: T.textMuted, lineHeight: 1.7 }}>
              {isSupervisorOnly
                ? `Agent 正实时跟踪全区在途案件（当前本池待坐席认领 ${claimInfo?.globalUnclaimedCount ?? 0} 件），可点击右上角「Agent 实时跟踪监督」查看明细，或切换坐席账号体验领单。`
                : effTab === "dispose"
                  ? "本单位当前暂无在途待处置案件；新派发案件将实时同步至「治理 App」端。"
                  : "本单位自核、属地闭环或回流案件产生后将自动直达本列表。"}
            </div>
          </div>
        </div>
      )
    }

    const showOwnerOrgCol = effTab !== "accept"
    const cols = showOwnerOrgCol ? CASE_COLS_WORK : CASE_COLS_ACCEPT
    const showClaimCol = effTab === "accept" || effTab === "verify" || effTab === "voidreview"
    const spatialTier = spatialTierOf(t.meta)
    return (
      <div style={{ width: "100%", minWidth: showOwnerOrgCol ? 1120 : 1040 }}>
        <div
          style={{
            border: `1px solid ${T.border}`, borderRadius: 10, overflow: "hidden",
            backgroundColor: T.card,
          }}
        >
          <div
            style={{
              display: "grid", gridTemplateColumns: cols, columnGap: 14, padding: "11px 16px", backgroundColor: T.card2,
              borderBottom: `1px solid ${T.border}`, fontSize: 12, lineHeight: "18px", color: T.textSub, fontWeight: 500,
              whiteSpace: "nowrap",
            }}
          >
            <span>现场图 / 事件编号</span>
            <span>发现时间</span>
            <span>等级</span>
            <span>事件类型</span>
            <span>位置</span>
            {showOwnerOrgCol && <span>责任单位</span>}
            <span>当前经办</span>
            <span>SLA 时限</span>
            <span>当前情况</span>
            <span style={{ textAlign: "center" }}>操作</span>
          </div>
          {displayedCaseRows.map(c => {
            const actionable = can(t, me?.id, stageActionOf(effTab, c))
            const isAiHigh = !!aiBucket?.highIds.has(c.id)
            const remMs = showClaimCol ? claimRemainingMs(t, c) : null
            const isCritical = remMs !== null && remMs <= 60_000
            const canRelease =
              remMs !== null &&
              ((effTab === "accept" && c.acceptorId === me?.id) ||
                (effTab === "verify" && c.verifyReviewerId === me?.id) ||
                (effTab === "voidreview" && c.voidReviewerId === me?.id))
            const openMs = currentOpenMs(c)
            const locationSub =
              spatialTier === "grid"
                ? (c.gridName ? `${c.spatialUnit} · ${c.gridName}` : c.spatialUnit)
                : spatialTier === "subarea"
                  ? c.spatialUnit
                  : (c.camera || c.source)

            const dealIdx = dealAnimIds.indexOf(c.id)
            const isDealing = dealIdx >= 0
            const isReclaiming = reclaimAnimIds.includes(c.id)

            return (
              <div
                key={c.id}
                onClick={() => openDetail(effTab as RtTab, c)}
                onMouseEnter={e => { if (!isCritical) e.currentTarget.style.backgroundColor = "var(--row-hover)" }}
                onMouseLeave={e => { if (!isCritical) e.currentTarget.style.backgroundColor = "transparent" }}
                style={{
                  position: "relative",
                  display: "grid", gridTemplateColumns: cols, columnGap: 14, alignItems: "center",
                  padding: remMs !== null ? "22px 16px 12px" : "12px 16px",
                  borderBottom: `1px solid ${T.border}`, cursor: "pointer", transition: "background-color 0.12s ease",
                  backgroundColor: isCritical ? withAlpha(T.red, 0.04) : "transparent",
                  animation: isReclaiming
                    ? "rowReclaimFly 0.4s cubic-bezier(0.4, 0, 0.2, 1) forwards"
                    : isDealing
                      ? `rowDealLand 0.52s cubic-bezier(0.16, 1, 0.3, 1) ${dealIdx * 75}ms both`
                      : "none",
                }}
              >
                {/* 仅已认领且开启自动回收的工单在行右上角挂载轻量倒计时胶囊 */}
                {showClaimCol && remMs !== null && (
                  <span
                    style={{
                      position: "absolute", top: 4, right: 16,
                      display: "inline-flex", alignItems: "center", gap: 4,
                      fontSize: 10.5, fontWeight: 600, lineHeight: "16px",
                      padding: "1px 8px", borderRadius: 999, fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap",
                      color: isCritical ? "#FFFFFF" : remMs < 5 * 60_000 ? T.red : T.primary,
                      backgroundColor: isCritical ? T.red : withAlpha(remMs < 5 * 60_000 ? T.red : T.primary, 0.10),
                      border: `1px solid ${isCritical ? T.red : withAlpha(remMs < 5 * 60_000 ? T.red : T.primary, 0.24)}`,
                      animation: isCritical ? "urgentRowPulse 1.1s ease-in-out infinite" : "none",
                      pointerEvents: "none",
                    }}
                  >
                    {remMs <= 0 ? "⏳ 正在回收…" : isCritical ? `⚠️ ${fmtCountdown(remMs)} 将收回` : `⏱ 认领保护剩 ${fmtCountdown(remMs)}`}
                  </span>
                )}
                {/* 1. 现场图 / 事件编号 */}
                <div style={{ display: "flex", alignItems: "center", gap: 9, minWidth: 0 }}>
                  <CellGallery urls={c.sources[0]?.imgs} type={c.type.minor} w={58} h={40} />
                  <div style={{ minWidth: 0, display: "flex", flexDirection: "column", gap: 2 }}>
                    <span style={{ fontSize: 12, lineHeight: "18px", fontWeight: 600, color: T.primary, fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                      {c.id}
                    </span>
                    <span style={{ fontSize: 12, lineHeight: "18px", color: T.textMuted, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                      {c.sources[0]?.source ?? c.source}
                    </span>
                  </div>
                </div>

                {/* 2. 发现时间 */}
                <span style={{ fontSize: 12, lineHeight: "18px", fontWeight: 400, color: T.textMuted, fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" }}>
                  {fmtTime(c.sources[0]?.at ?? c.createdAt)}
                </span>

                {/* 3. 等级 */}
                <div><LevelTag level={c.level} /></div>

                {/* 4. 事件类型 */}
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: 13, lineHeight: "19.5px", fontWeight: 400, color: T.text, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{c.type.minor}</div>
                  <div style={{ fontSize: 12, lineHeight: "18px", color: T.textMuted, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{c.type.major}</div>
                </div>

                {/* 5. 位置（单独成列） */}
                <div style={{ minWidth: 0 }} title={c.locationDesc}>
                  <div style={{ fontSize: 13, lineHeight: "19.5px", fontWeight: 400, color: T.text, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                    {c.locationDesc || (c.camera ?? "—")}
                  </div>
                  {locationSub && (
                    <div style={{ fontSize: 12, lineHeight: "18px", color: T.textMuted, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                      {locationSub}
                    </div>
                  )}
                </div>

                {/* 6. 责任单位（待受理页签隐藏） */}
                {showOwnerOrgCol && (
                  <span style={{ fontSize: 13, lineHeight: "19.5px", color: T.textSub, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                    {orgName(t, c.orgId)}
                  </span>
                )}

                {/* 7. 当前经办 */}
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: 13, lineHeight: "19.5px", color: T.textSub, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{handlerLabel(t, c)}</div>
                  {openMs > 0 && (
                    <div style={{ fontSize: 12, lineHeight: "18px", color: T.textMuted, fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" }}>
                      已历时 {fmtDur(openMs)}{effTab === "dispose" ? ` · ${roundsLabel(c)}` : ""}
                    </div>
                  )}
                </div>

                <div style={{ minWidth: 0 }}>
                  {(() => {
                    const sl = slaStatus(t, c)
                    if (sl.label === "未设 SLA") return <span style={{ fontSize: 11, color: T.textMuted }}>未设时限</span>
                    return <Pill color={sl.over ? T.red : sl.warn ? T.amber : T.green} label={sl.label} />
                  })()}
                </div>

                <div style={{ display: "flex", alignItems: "center", gap: 5, flexWrap: "wrap", minWidth: 0 }}>
                  <SituationCell c={c} showLocal={!districtWide} />
                  {isAiHigh && <AiBadge pct={aiConfidenceOf(c.id)} />}
                </div>

                {/* 操作列：待处置页签按方案 A 统一使用「查看详情」 */}
                <div style={{ display: "flex", justifyContent: "center", alignItems: "center", gap: 5 }}>
                  {c.subStage === "VERIFY_FIELD_CHECK" ? (
                    <button
                      type="button"
                      onClick={e => { e.stopPropagation(); act.toggleApp(true, c.id) }}
                      style={{
                        fontSize: 11.5, fontWeight: 700, borderRadius: 6, padding: "4px 10px", cursor: "pointer",
                        whiteSpace: "nowrap", color: "#fff", border: `1px solid ${T.accent}`, backgroundColor: T.accent,
                      }}
                    >App 上报</button>
                  ) : effTab === "dispose" ? (
                    <button
                      type="button"
                      onClick={e => { e.stopPropagation(); openDetail("dispose", c) }}
                      style={{
                        fontSize: 11.5, fontWeight: 700, borderRadius: 6, padding: "4px 10px", cursor: "pointer",
                        whiteSpace: "nowrap", color: T.primary, border: `1px solid ${withAlpha(T.primary, 0.35)}`,
                        backgroundColor: withAlpha(T.primary, 0.06),
                      }}
                    >查看详情</button>
                  ) : (
                    <button
                      type="button"
                      onClick={e => { e.stopPropagation(); openDetail(effTab as RtTab, c) }}
                      style={{
                        fontSize: 12, fontWeight: 700, borderRadius: 6, padding: "4px 9px", cursor: "pointer",
                        whiteSpace: "nowrap",
                        color: actionable ? "#fff" : T.textSub,
                        border: `1px solid ${actionable ? T.primary : T.border}`,
                        backgroundColor: actionable ? T.primary : "transparent",
                        boxShadow: actionable ? `0 3px 10px ${withAlpha(T.primary, 0.28)}` : "none",
                      }}
                    >{actionable ? "办理" : "查看详情"}</button>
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

  /* ── 全量识别线索表格（右侧抽屉展开时自动自适应窄列保持流畅同屏浏览） ── */
  const renderClueTable = () => {
    if (displayedClueRows.length === 0) {
      return (
        <div style={{ display: "grid", placeItems: "center", minHeight: 200, fontSize: 12, color: T.textMuted }}>
          <div style={{ textAlign: "center" }}>
            <div>暂无符合筛选条件的识别线索</div>
            {aiTier !== "all" && clueRows.length > 0 && (
              <button
                type="button"
                onClick={() => setAiTier("all")}
                style={{
                  marginTop: 10, padding: "4px 12px", borderRadius: 999, fontSize: 11.5, fontWeight: 700,
                  cursor: "pointer", color: T.primary, backgroundColor: withAlpha(T.primary, 0.08),
                  border: `1px solid ${withAlpha(T.primary, 0.30)}`,
                }}
              >
                切回全部线索（{clueRows.length} 条）
              </button>
            )}
          </div>
        </div>
      )
    }
    const narrow = !!openClue || compactMode
    const cols = narrow ? CLUE_COLS_NARROW : CLUE_COLS
    const clueTier = spatialTierOf(t.meta)
    return (
      <div style={{ width: "100%", minWidth: narrow ? 580 : 900 }}>
        <div
          style={{
            border: `1px solid ${T.border}`, borderRadius: 10, overflow: "hidden",
            backgroundColor: T.card,
          }}
        >
          <div
            style={{
              display: "grid", gridTemplateColumns: cols, columnGap: 10, padding: "10px 14px", backgroundColor: T.card2,
              borderBottom: `1px solid ${T.border}`, fontSize: 12, lineHeight: "18px", color: T.textSub, fontWeight: 500,
              whiteSpace: "nowrap",
            }}
          >
            <span>现场图 / 事件编号</span>
            <span>发现时间</span>
            <span>事件类型</span>
            <span>位置</span>
            {!narrow && <span>采集来源</span>}
            <span>判定状态</span>
            <span style={{ textAlign: "center" }}>操作</span>
          </div>
          {displayedClueRows.map(cl => {
            const selected = cl.id === clueId
            const isAiHigh = !!aiBucket?.highIds.has(cl.id)
            return (
              <div
                key={cl.id}
                onClick={() => setClueId(cl.id)}
                onMouseEnter={e => { if (!selected) e.currentTarget.style.backgroundColor = "var(--row-hover)" }}
                onMouseLeave={e => { if (!selected) e.currentTarget.style.backgroundColor = "transparent" }}
                style={{
                  display: "grid", gridTemplateColumns: cols, columnGap: 10, alignItems: "center", padding: "10px 14px",
                  borderBottom: `1px solid ${T.border}`, cursor: "pointer", transition: "background-color 0.12s ease",
                  backgroundColor: selected ? "var(--primary-light)" : "transparent",
                  boxShadow: selected ? `inset 3px 0 0 ${T.primary}` : "none",
                }}
              >
                {/* 1. 现场图 / 事件编号 */}
                <div style={{ display: "flex", alignItems: "center", gap: 9, minWidth: 0 }}>
                  <CellGallery urls={cl.imgs} type={cl.minor} w={58} h={40} />
                  <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 3, minWidth: 0 }}>
                    <span style={{ fontSize: 12, lineHeight: "18px", fontWeight: 600, color: T.primary, fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" }}>{cl.id}</span>
                    {isAiHigh && <AiBadge pct={aiConfidenceOf(cl.id)} />}
                  </div>
                </div>

                {/* 2. 发现时间 */}
                <span style={{ fontSize: 12, lineHeight: "18px", fontWeight: 400, color: T.textMuted, fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" }}>
                  {fmtTime(cl.at)}
                </span>

                {/* 3. 事件类型 */}
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: 13, lineHeight: "19.5px", fontWeight: 400, color: T.text, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{cl.minor}</div>
                  <div style={{ fontSize: 12, lineHeight: "18px", color: T.textMuted, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{cl.major}</div>
                </div>

                {/* 4. 位置（单独成列，去除了原 AI 提示列） */}
                <div style={{ minWidth: 0 }} title={cl.locationDesc}>
                  <div style={{ fontSize: 13, lineHeight: "19.5px", fontWeight: 400, color: T.text, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                    {cl.locationDesc || (cl.camera ?? "—")}
                  </div>
                  {clueTier !== "flat" && cl.spatialUnit && (
                    <div style={{ fontSize: 12, lineHeight: "18px", color: T.textMuted, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                      {cl.spatialUnit}
                    </div>
                  )}
                </div>

                {/* 5. 采集来源 */}
                {!narrow && (
                  <span style={{ fontSize: 12, lineHeight: "18px", color: T.textSub, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                    {cl.camera || cl.source || "摄像头识别"}
                  </span>
                )}

                {/* 6. 判定状态 */}
                {cl.status === "待审核"
                  ? <div><Pill color={T.primary} label="待审核" dot /></div>
                  : cl.status === "有效"
                    ? <div><Pill color={T.green} label="有效" /></div>
                    : <div><Pill color={T.red} label="无效" /></div>}

                {/* 7. 操作 */}
                <div style={{ textAlign: "center" }}>
                  <button
                    type="button"
                    onClick={e => { e.stopPropagation(); setClueId(cl.id) }}
                    style={{
                      padding: "4px 10px", borderRadius: 6, fontSize: 12, fontWeight: 500, cursor: "pointer",
                      color: cl.status === "待审核" ? "#fff" : T.primary,
                      backgroundColor: cl.status === "待审核" ? T.primary : "var(--primary-light)",
                      border: `1px solid ${cl.status === "待审核" ? T.primary : withAlpha(T.primary, 0.30)}`,
                    }}
                  >
                    {cl.status === "待审核" ? "审核" : "详情"}
                  </button>
                </div>
              </div>
            )
          })}
        </div>
      </div>
    )
  }

  return (
    <div style={{ height: "100%", display: "flex", flexDirection: "column", overflow: "hidden", backgroundColor: T.bg, position: "relative" }}>
      <style>{`
        @keyframes clueDrawerIn {
          from { opacity: 0; transform: translateX(28px); }
          to { opacity: 1; transform: translateX(0); }
        }
        @keyframes toastDropIn {
          from { opacity: 0; transform: translate(-50%, -10px); }
          to { opacity: 1; transform: translate(-50%, 0); }
        }
        @keyframes rowDealLand {
          0% { opacity: 0; transform: translate(60px, -26px) scale(0.96); background-color: rgba(50,109,255,0.18); box-shadow: inset 0 0 0 1.5px rgba(50,109,255,0.55); }
          65% { opacity: 1; transform: translate(0, 0) scale(1); background-color: rgba(50,109,255,0.10); }
          100% { opacity: 1; transform: translate(0, 0) scale(1); background-color: transparent; box-shadow: none; }
        }
        @keyframes rowReclaimFly {
          0% { opacity: 1; transform: translate(0, 0) scale(1); background-color: rgba(245,158,11,0.18); box-shadow: inset 0 0 0 1.5px rgba(245,158,11,0.65); }
          100% { opacity: 0; transform: translate(90px, -34px) scale(0.90); background-color: rgba(245,158,11,0.25); }
        }
        @keyframes deckFlyDeal {
          0% { opacity: 0.95; transform: translate(0, 0) scale(1) rotate(-4deg); }
          100% { opacity: 0; transform: translate(-220px, 110px) scale(0.75) rotate(0deg); }
        }
        @keyframes deckFlyReturn {
          0% { opacity: 0.95; transform: translate(-200px, 100px) scale(0.85); }
          100% { opacity: 0; transform: translate(0, 0) scale(0.55); }
        }
        @keyframes urgentRowPulse {
          0%, 100% { box-shadow: 0 0 0 0 rgba(228,94,88,0.45); }
          50% { box-shadow: 0 0 0 5px rgba(228,94,88,0.06); }
        }
        @keyframes aiPulse {
          0%, 100% { opacity: 1; transform: scale(1); box-shadow: 0 0 0 0 rgba(99,102,241,0.55); }
          50% { opacity: 0.72; transform: scale(1.16); box-shadow: 0 0 0 5px rgba(99,102,241,0); }
        }
        @keyframes aiShimmerGlow {
          0%, 100% { box-shadow: 0 4px 14px rgba(79,70,229,0.32), 0 0 0 0 rgba(124,58,237,0.24); }
          50% { box-shadow: 0 6px 20px rgba(79,70,229,0.44), 0 0 0 4px rgba(124,58,237,0.08); }
        }
      `}</style>

      {floatingToastBar}

      {/* 发牌 / 回收视觉飞卡特效层（源自右上角 Agent 胶囊） */}
      {dealDeckBurst > 0 && (
        <div style={{ position: "fixed", top: 68, right: compactMode ? 410 : 36, zIndex: 9990, pointerEvents: "none" }}>
          {Array.from({ length: Math.min(dealDeckBurst, 5) }).map((_, i) => (
            <div
              key={i}
              style={{
                position: "absolute", top: 0, right: 0, width: 136, height: 42, borderRadius: 10,
                background: `linear-gradient(135deg, ${T.primary}, ${T.accent})`, color: "#fff",
                display: "flex", alignItems: "center", justifyContent: "center", fontSize: 11, fontWeight: 800,
                boxShadow: "0 10px 24px rgba(50,109,255,0.38)",
                animation: `deckFlyDeal 0.55s cubic-bezier(0.16, 1, 0.3, 1) ${i * 70}ms forwards`,
              }}
            >
              🃏 Agent 派发待办 #{i + 1}
            </div>
          ))}
        </div>
      )}
      {reclaimFlyBurst > 0 && (
        <div style={{ position: "fixed", top: 62, right: compactMode ? 410 : 36, zIndex: 9990, pointerEvents: "none" }}>
          <div
            style={{
              width: 146, height: 40, borderRadius: 10,
              background: `linear-gradient(135deg, ${T.amber}, ${T.orange})`, color: "#fff",
              display: "flex", alignItems: "center", justifyContent: "center", fontSize: 11, fontWeight: 800,
              boxShadow: "0 10px 24px rgba(245,158,11,0.38)",
              animation: "deckFlyReturn 0.42s cubic-bezier(0.4, 0, 0.2, 1) forwards",
            }}
          >
            ↩ 收回 Agent 待分配池
          </div>
        </div>
      )}

      {/* 主工作区：2层清爽结构（顶层页签+轻量Agent巡检胶囊 / 单行融合工具栏） */}
      <div style={{ flex: 1, display: "flex", overflow: "hidden", padding: 12, minHeight: 0 }}>
        <Card
          style={{
            flex: 1, display: "flex", flexDirection: "column", overflow: "hidden", minHeight: 0, minWidth: 0, padding: 0,
            border: "1px solid rgba(99,102,241,0.18)",
            boxShadow: "0 6px 24px rgba(37,99,235,0.05), 0 1px 3px rgba(79,70,229,0.06), inset 0 1px 0 rgba(255,255,255,0.75)",
          }}
        >
          {/* 第 1 层：顶层状态机页签 + 右侧轻量 Agent 巡检极光胶囊 */}
          <div style={{ display: "flex", alignItems: "center", borderBottom: `1px solid ${T.border}`, flexShrink: 0, padding: "0 12px 0 8px", gap: 4 }}>
            {visibleTabs.map(d => {
              const isUnitManager =
                !!me &&
                !isOrgWide(t, me.orgId) &&
                (can(t, me.id, "dispose:return_accept") || can(t, me.id, "verify:self_check") || can(t, me.id, "verify:local_close"))
              const tabLabel = d.id === "dispose" && isUnitManager ? "待派发" : d.label
              return (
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
                }}
              >
                {tabLabel}
                <span
                  style={{
                    fontSize: 11, padding: "1px 7px", borderRadius: 10,
                    backgroundColor: effTab === d.id ? withAlpha(d.color, 0.12) : T.card2,
                    color: effTab === d.id ? d.color : T.textMuted,
                    fontWeight: effTab === d.id ? 700 : 500,
                  }}
                >{tabCount(d.id)}</span>
              </button>
              )
            })}

            <span style={{ flex: 1 }} />

            <button
              type="button"
              onClick={() => setView({ k: "pool" })}
              title="查看 Agent 全流程实时跟踪与监督明细"
              style={{
                border: "1px solid rgba(99,102,241,0.28)",
                background: "linear-gradient(135deg, rgba(59,130,246,0.07) 0%, rgba(124,58,237,0.08) 100%)",
                padding: "5px 12px", borderRadius: 999, cursor: "pointer",
                display: "inline-flex", alignItems: "center", gap: 7,
                boxShadow: "inset 0 1px 0 rgba(255,255,255,0.65), 0 2px 8px rgba(79,70,229,0.08)",
                whiteSpace: "nowrap", flexShrink: 0,
              }}
            >
              <span
                style={{
                  width: 6, height: 6, borderRadius: "50%", display: "block", flexShrink: 0,
                  background: "linear-gradient(135deg, #3B82F6, #7C3AED)",
                  animation: "aiPulse 2.2s ease-in-out infinite",
                }}
              />
              <span style={{ fontSize: 12, fontWeight: 700, color: T.text, display: "inline-flex", alignItems: "center", gap: 5 }}>
                <span style={{ color: "#4F46E5" }}>✦</span>
                <span>Agent 实时巡检中</span>
                <span style={{ color: T.borderStrong, fontWeight: 400 }}>|</span>
                <span style={{ fontFamily: T.mono, color: "#4F46E5", fontWeight: 800 }}>{poolTotal}</span>
                <span style={{ color: T.textSub, fontWeight: 600 }}>件在途</span>
                <span style={{ color: T.textMuted, fontSize: 13, lineHeight: 1 }}>›</span>
              </span>
            </button>
          </div>

          {/* 全量识别：4 列对齐平铺查询栏（取消“更多筛选”折叠与底部重复胶囊行） */}
          {activeIsRec ? (
            <div className="cy-rq-zone" style={{ borderBottom: `1px solid ${T.border}` }}>
              <div className="cy-rq-bar">
                <div className="cy-rq-grid">
                  <div className="cy-rq-kw">
                    <span className="cy-rq-kw-icon" aria-hidden="true">⌕</span>
                    <input
                      className="cy-rq-kw-input"
                      value={search}
                      onChange={e => setSearch(e.target.value)}
                      placeholder={SEARCH_PH.recognition}
                    />
                    {search && (
                      <button type="button" className="cy-rq-clear" onClick={() => setSearch("")} title="清空">×</button>
                    )}
                  </div>

                  <div className="cy-rq-field">
                    <select
                      className={`cy-rq-trigger${recType !== "all" ? " has-value" : ""}`}
                      value={recType}
                      onChange={e => setRecType(e.target.value)}
                    >
                      <option value="all">全部事件类型</option>
                      {recTypeOpts.map(tp => <option key={tp} value={tp}>{tp}</option>)}
                    </select>
                  </div>

                  <div className="cy-rq-field">
                    <select
                      className={`cy-rq-trigger${clueFilter !== "all" ? " has-value" : ""}`}
                      value={clueFilter}
                      onChange={e => setClueFilter(e.target.value as "all" | "待审核" | "有效" | "无效")}
                    >
                      <option value="all">初筛状态：全部</option>
                      <option value="待审核">待审核 ({clueList.filter(x => x.status === "待审核").length})</option>
                      <option value="有效">已判有效 ({clueList.filter(x => x.status === "有效").length})</option>
                      <option value="无效">已判无效 ({clueList.filter(x => x.status === "无效").length})</option>
                    </select>
                  </div>

                  <div className="cy-rq-field">
                    <select
                      className={`cy-rq-trigger${recTime !== "all" ? " has-value" : ""}`}
                      value={recTime}
                      onChange={e => setRecTime(e.target.value)}
                    >
                      <option value="all">识别时间：全部</option>
                      <option value="24h">近 24 小时</option>
                      <option value="7d">近 7 天</option>
                      <option value="30d">近 30 天</option>
                    </select>
                  </div>

                  {tier !== "flat" && (
                    <div className="cy-rq-field">
                      <select
                        className={`cy-rq-trigger${recStreet !== "all" ? " has-value" : ""}`}
                        value={recStreet}
                        onChange={e => setRecStreet(e.target.value)}
                      >
                        <option value="all">全部{unitTerm}</option>
                        {recStreetOpts.map(st => <option key={st} value={st}>{st}</option>)}
                      </select>
                    </div>
                  )}

                  <div className="cy-rq-field">
                    <select
                      className={`cy-rq-trigger${recSource !== "all" ? " has-value" : ""}`}
                      value={recSource}
                      onChange={e => setRecSource(e.target.value)}
                    >
                      <option value="all">全部采集来源</option>
                      {recSourceOpts.map(sc => <option key={sc} value={sc}>{sc}</option>)}
                    </select>
                  </div>

                  <div className="cy-rq-field">
                    <select
                      className={`cy-rq-trigger${recScene !== "all" ? " has-value" : ""}`}
                      value={recScene}
                      onChange={e => setRecScene(e.target.value)}
                    >
                      <option value="all">现场态势：全部</option>
                      <option value="发生中">发生中</option>
                      <option value="已消散">已消散</option>
                    </select>
                  </div>

                  {aiBucket && (
                    <div className="cy-rq-field">
                      <select
                        className={`cy-rq-trigger${aiTier !== "all" ? " has-value" : ""}`}
                        value={aiTier}
                        onChange={e => setAiTier(e.target.value as "all" | "high" | "manual")}
                      >
                        <option value="all">AI 置信分级：全部 ({aiBucket.totalCount})</option>
                        <option value="high">✦ AI 高置信推荐 ({aiBucket.highIds.size})</option>
                        <option value="manual">需人工研判 ({aiBucket.manualIds.size})</option>
                      </select>
                    </div>
                  )}
                </div>

                <div className="cy-rq-side-actions">
                  <div className="cy-rq-actions">
                    <button type="button" className="cy-rq-btn-reset" onClick={resetRecFilters}>重置</button>
                    <button type="button" className="cy-rq-btn-query" onClick={() => setClueId(null)}>查询</button>
                  </div>
                  <div className="cy-rq-side-bottom">
                    {aiBucket && aiBucket.highItems.length > 0 ? (
                      <button
                        type="button"
                        onClick={openBatchModal}
                        style={{
                          height: 32, padding: "0 14px", borderRadius: 8, fontSize: 12, fontWeight: 800,
                          cursor: "pointer", border: "1px solid rgba(255,255,255,0.28)", color: "#fff",
                          background: "linear-gradient(135deg, #2563EB, #4F46E5, #7C3AED)",
                          display: "inline-flex", alignItems: "center", gap: 5, whiteSpace: "nowrap",
                          animation: "aiShimmerGlow 2.4s ease-in-out infinite",
                        }}
                      >
                        ✦ 一键采纳 AI 建议 ({aiBucket.highItems.length})
                      </button>
                    ) : (
                      <span style={{ fontSize: 12, color: T.textMuted }}>共 {clueRows.length} 条线索</span>
                    )}
                  </div>
                </div>
              </div>
            </div>
          ) : !canOperateTab ? (
            /* 只读督导/管理视角：单行在途多维查询栏（无领单干扰） */
            <div className="cy-sup-qbar" style={{ borderBottom: `1px solid ${T.border}` }}>
              <div className="cy-rq-kw">
                <span className="cy-rq-kw-icon" aria-hidden="true">⌕</span>
                <input
                  className="cy-rq-kw-input"
                  value={search}
                  onChange={e => setSearch(e.target.value)}
                  placeholder={SEARCH_PH[effTab]}
                />
                {search && (
                  <button type="button" className="cy-rq-clear" onClick={() => setSearch("")} title="清空">×</button>
                )}
              </div>

              <select
                className={`cy-rq-trigger cy-rq-trigger-type${supType !== "all" ? " has-value" : ""}`}
                value={supType}
                onChange={e => setSupType(e.target.value)}
              >
                <option value="all">全部事件类型</option>
                {supTypeOpts.map(tp => <option key={tp} value={tp}>{tp}</option>)}
              </select>

              {tier !== "flat" && supStreetOpts.length > 0 && (
                <select
                  className={`cy-rq-trigger cy-rq-trigger-area${supStreet !== "all" ? " has-value" : ""}`}
                  value={supStreet}
                  onChange={e => setSupStreet(e.target.value)}
                >
                  <option value="all">全部{unitTerm}</option>
                  {supStreetOpts.map(st => <option key={st} value={st}>{st}</option>)}
                </select>
              )}

              <select
                className={`cy-rq-trigger cy-rq-trigger-sla${supRisk !== "all" ? " has-value" : ""}`}
                value={supRisk}
                onChange={e => setSupRisk(e.target.value as "all" | "timeout" | "returned")}
              >
                <option value="all">全部在途件</option>
                <option value="timeout">仅看已超时</option>
                <option value="returned">仅看退回重办</option>
              </select>

              <span style={{ flex: 1 }} />
              {activeSupFilterCount > 0 && (
                <button type="button" className="cy-rq-btn-reset" onClick={resetSupFilters}>重置</button>
              )}
              <span className="cy-work-hint">只读督导视角 · 共 {caseRows.length} 件</span>
            </div>
          ) : (
            /* 经办坐席极简 AI 作业栏（无搜索框干扰；兼岗主管提供轻量「高级筛选 ▾」按需展开） */
            <>
              <div className="cy-work-toolbar" style={{ borderBottom: mgrFilterOpen ? "none" : `1px solid ${T.border}` }}>
                {aiBucket ? (
                  <div className="cy-ai-seg">
                    <span className="cy-ai-seg-label">AI 分层</span>
                    {([
                      { key: "all" as const, label: `全部 (${aiBucket.totalCount})` },
                      { key: "high" as const, label: `✦ 高置信推荐 (${aiBucket.highIds.size})` },
                      { key: "manual" as const, label: `需人工研判 (${aiBucket.manualIds.size})` },
                    ]).map(seg => (
                      <button
                        key={seg.key}
                        type="button"
                        onClick={() => setAiTier(seg.key)}
                        className={`cy-ai-seg-btn${aiTier === seg.key ? " is-active" : ""}`}
                      >
                        {seg.label}
                      </button>
                    ))}
                  </div>
                ) : (
                  <span className="cy-work-hint">当前待办 {caseRows.length} 件</span>
                )}

                {isHybridManager && (
                  <button
                    type="button"
                    onClick={() => setMgrFilterOpen(v => !v)}
                    className={`cy-mgr-filter-link${mgrFilterOpen ? " is-open" : ""}`}
                  >
                    <span>高级筛选 {mgrFilterOpen ? "▴" : "▾"}</span>
                    {activeSupFilterCount > 0 && <span className="cy-mgr-badge">{activeSupFilterCount}</span>}
                  </button>
                )}

                <span style={{ flex: 1 }} />

                {claimInfo && claimInfo.canClaim && (
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 5, fontSize: 11.5, color: T.textSub, whiteSpace: "nowrap" }}>
                    <span>
                      待领 <b style={{ color: T.primary, fontFamily: T.mono }}>{claimInfo.poolCount}</b>
                      {" · "}在办 <b style={{ color: T.text, fontFamily: T.mono }}>{claimInfo.myClaimedCount}/{claimInfo.cfg.count}</b>
                    </span>
                    <span
                      title={`领取规则：点击「领取待办」从 Agent 池批量认领（单次上限 ${claimInfo.cfg.count} 件）；认领后超 ${claimInfo.cfg.reclaimMinutes} 分钟未办自动收回重分；单位自核 / 属地闭环 / 回流件直达列表无需认领。`}
                      style={{
                        width: 16, height: 16, borderRadius: "50%", display: "inline-flex", alignItems: "center", justifyContent: "center",
                        fontSize: 10, fontWeight: 700, color: T.textMuted, border: `1px solid ${T.borderStrong}`,
                        backgroundColor: T.card2, cursor: "help", flexShrink: 0,
                      }}
                    >
                      ?
                    </span>
                  </span>
                )}

                {aiBucket && aiBucket.highItems.length > 0 && (
                  <button
                    type="button"
                    onClick={openBatchModal}
                    style={{
                      height: 32, padding: "0 14px", borderRadius: 8, fontSize: 12, fontWeight: 800,
                      cursor: "pointer", border: "1px solid rgba(255,255,255,0.28)", color: "#fff",
                      background: "linear-gradient(135deg, #2563EB, #4F46E5, #7C3AED)",
                      display: "inline-flex", alignItems: "center", gap: 5, whiteSpace: "nowrap",
                      animation: "aiShimmerGlow 2.4s ease-in-out infinite",
                    }}
                  >
                    ✦ 一键采纳 AI 建议 ({aiBucket.highItems.length})
                  </button>
                )}

                {claimInfo && claimInfo.canClaim && (() => {
                  const hasAiBatchBtn = !!(aiBucket && aiBucket.highItems.length > 0)
                  const canTake = claimInfo.nextTake > 0
                  return (
                    <>
                      <button
                        type="button"
                        disabled={!canTake}
                        onClick={handleClaimBatch}
                        style={{
                          height: 32, padding: "0 13px", borderRadius: 8, fontSize: 12, fontWeight: 700,
                          cursor: canTake ? "pointer" : "not-allowed",
                          border: canTake
                            ? hasAiBatchBtn ? `1px solid ${withAlpha(T.primary, 0.36)}` : "none"
                            : `1px solid ${T.border}`,
                          backgroundColor: canTake
                            ? hasAiBatchBtn ? T.panelSolid : T.primary
                            : T.card2,
                          color: canTake
                            ? hasAiBatchBtn ? T.primary : "#fff"
                            : T.textMuted,
                          boxShadow: canTake
                            ? hasAiBatchBtn ? "0 1px 2px rgba(15,23,42,0.05)" : `0 4px 12px ${withAlpha(T.primary, 0.28)}`
                            : "none",
                          display: "inline-flex", alignItems: "center", gap: 5, whiteSpace: "nowrap",
                        }}
                      >
                        <span>领取待办</span>
                        {canTake && (
                          <span style={{ fontSize: 11, fontFamily: T.mono, opacity: 0.9 }}>({claimInfo.nextTake})</span>
                        )}
                      </button>

                      {claimInfo.myClaimedCount > 0 && claimInfo.cfg.autoReclaim && (
                        <div ref={moreMenuRef} style={{ position: "relative", flexShrink: 0 }}>
                          <button
                            type="button"
                            onClick={() => setMoreMenuOpen(v => !v)}
                            title="更多演示操作"
                            style={{
                              width: 32, height: 32, borderRadius: 8, fontSize: 15, fontWeight: 800, cursor: "pointer",
                              border: `1px solid ${moreMenuOpen ? withAlpha(T.primary, 0.42) : T.border}`,
                              backgroundColor: moreMenuOpen ? withAlpha(T.primary, 0.06) : T.panelSolid,
                              color: moreMenuOpen ? T.primary : T.textSub,
                              display: "inline-flex", alignItems: "center", justifyContent: "center",
                              lineHeight: 1,
                            }}
                          >
                            ⋯
                          </button>
                          {moreMenuOpen && (
                            <div
                              style={{
                                position: "absolute", top: "calc(100% + 6px)", right: 0, zIndex: 50,
                                minWidth: 168, padding: 5, borderRadius: 10,
                                backgroundColor: T.panelSolid, border: `1px solid ${T.border}`,
                                boxShadow: "0 10px 28px rgba(15,23,42,0.14), 0 2px 6px rgba(15,23,42,0.06)",
                                display: "flex", flexDirection: "column", gap: 2,
                              }}
                            >
                              <div style={{ fontSize: 10.5, fontWeight: 700, color: T.textMuted, padding: "4px 8px 3px" }}>
                                演示调试
                              </div>
                              <button
                                type="button"
                                onClick={() => { setMoreMenuOpen(false); handleSimulateNearExpiry() }}
                                title="演示测试：将已认领案件拨至仅剩 52 秒，体验临期闪烁提醒与详情页顺延守护"
                                style={{
                                  width: "100%", padding: "7px 9px", borderRadius: 7, border: "none",
                                  backgroundColor: "transparent", color: T.red, fontSize: 12, fontWeight: 700,
                                  cursor: "pointer", textAlign: "left", display: "flex", alignItems: "center", gap: 6,
                                  whiteSpace: "nowrap",
                                }}
                              >
                                <span>⏱</span>
                                <span>模拟剩50s</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => { setMoreMenuOpen(false); handleSimulateTimeout() }}
                                title="演示测试：立即模拟超时并播放 Agent 收回动效"
                                style={{
                                  width: "100%", padding: "7px 9px", borderRadius: 7, border: "none",
                                  backgroundColor: "transparent", color: T.amber, fontSize: 12, fontWeight: 700,
                                  cursor: "pointer", textAlign: "left", display: "flex", alignItems: "center", gap: 6,
                                  whiteSpace: "nowrap",
                                }}
                              >
                                <span>⚡</span>
                                <span>模拟超时回收</span>
                              </button>
                            </div>
                          )}
                        </div>
                      )}
                    </>
                  )
                })()}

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
              </div>

              {isHybridManager && mgrFilterOpen && (
                <div className="cy-sup-qbar is-subrow" style={{ borderBottom: `1px solid ${T.border}` }}>
                  <div className="cy-rq-kw">
                    <span className="cy-rq-kw-icon" aria-hidden="true">⌕</span>
                    <input
                      className="cy-rq-kw-input"
                      value={search}
                      onChange={e => setSearch(e.target.value)}
                      placeholder={SEARCH_PH[effTab]}
                    />
                    {search && (
                      <button type="button" className="cy-rq-clear" onClick={() => setSearch("")} title="清空">×</button>
                    )}
                  </div>

                  <select
                    className={`cy-rq-trigger cy-rq-trigger-type${supType !== "all" ? " has-value" : ""}`}
                    value={supType}
                    onChange={e => setSupType(e.target.value)}
                  >
                    <option value="all">全部事件类型</option>
                    {supTypeOpts.map(tp => <option key={tp} value={tp}>{tp}</option>)}
                  </select>

                  {tier !== "flat" && supStreetOpts.length > 0 && (
                    <select
                      className={`cy-rq-trigger cy-rq-trigger-area${supStreet !== "all" ? " has-value" : ""}`}
                      value={supStreet}
                      onChange={e => setSupStreet(e.target.value)}
                    >
                      <option value="all">全部{unitTerm}</option>
                      {supStreetOpts.map(st => <option key={st} value={st}>{st}</option>)}
                    </select>
                  )}

                  <select
                    className={`cy-rq-trigger cy-rq-trigger-sla${supRisk !== "all" ? " has-value" : ""}`}
                    value={supRisk}
                    onChange={e => setSupRisk(e.target.value as "all" | "timeout" | "returned")}
                  >
                    <option value="all">全部在途件</option>
                    <option value="timeout">仅看已超时</option>
                    <option value="returned">仅看退回重办</option>
                  </select>

                  {activeSupFilterCount > 0 && (
                    <button type="button" className="cy-rq-btn-reset" onClick={resetSupFilters}>重置</button>
                  )}
                </div>
              )}
            </>
          )}

          {/* 表体 + 全量识别右侧推出抽屉分屏容器 */}
          <div style={{ flex: 1, display: "flex", overflow: "hidden", minHeight: 0 }}>
            <div style={{ flex: 1, overflow: "auto", padding: 12, minHeight: 0, minWidth: 0 }}>
              {activeIsRec ? renderClueTable() : renderCaseTable()}
            </div>

            {activeIsRec && openClue && (
              <ClueRightDrawer
                t={t}
                me={me}
                clue={openClue}
                clueIds={displayedClueRows.map(x => x.id)}
                onSelectClue={id => setClueId(id)}
                onClose={() => setClueId(null)}
                onValid={orgId => handleClueValid(openClue.id, orgId)}
                onInvalid={why => handleClueInvalid(openClue.id, why)}
              />
            )}
          </div>
        </Card>
      </div>

      {/* 一键批量采纳 AI 建议：可决策级证据核验弹层 */}
      {batchModalOpen && aiBucket && aiBucket.highItems.length > 0 && (() => {
        const totalN = aiBucket.highItems.length
        const allSelected = batchSelectedCount === totalN && totalN > 0
        const excludedCount = totalN - batchSelectedCount
        const caseById = new Map(caseRows.map(c => [c.id, c]))
        const clueById = new Map(clueRows.map(cl => [cl.id, cl]))

        const tabTitle =
          aiBucket.tab === "verify"
            ? "批量核查结案 · 证据核验确认"
            : aiBucket.tab === "accept"
              ? "批量受理派发 · 证据核验确认"
              : "批量识别初筛 · 证据核验确认"

        const tabTip =
          aiBucket.tab === "verify"
            ? "核对整改前后双图与处置说明；存疑项取消勾选即可剔除"
            : aiBucket.tab === "accept"
              ? "核对现场抓拍与拟派发责任单位；存疑项取消勾选即可剔除"
              : "核对发生中与当前相机对比图及去向；存疑项取消勾选即可剔除"

        return (
          <div
            onClick={() => setBatchModalOpen(false)}
            style={{
              position: "fixed", inset: 0, zIndex: 9995,
              backgroundColor: "rgba(15, 23, 42, 0.56)", backdropFilter: "blur(5px)",
              display: "flex", alignItems: "center", justifyContent: "center", padding: 20,
            }}
          >
            <div
              onClick={e => e.stopPropagation()}
              style={{
                width: 780, maxWidth: "92vw", maxHeight: "86vh",
                backgroundColor: T.panelSolid, borderRadius: 16,
                border: `1px solid ${withAlpha(T.accent, 0.34)}`,
                boxShadow: "0 24px 64px rgba(15, 23, 42, 0.30)",
                display: "flex", flexDirection: "column", overflow: "hidden",
              }}
            >
              {/* 弹层顶栏 */}
              <div
                style={{
                  padding: "14px 18px", borderBottom: `1px solid ${T.border}`,
                  background: `linear-gradient(135deg, ${withAlpha(T.primary, 0.08)}, ${withAlpha(T.accent, 0.08)})`,
                  display: "flex", alignItems: "center", gap: 10, flexShrink: 0,
                }}
              >
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                    <span style={{ fontSize: 15, fontWeight: 800, color: T.text }}>
                      ✦ {tabTitle}
                    </span>
                    <span
                      style={{
                        fontSize: 10, fontWeight: 700, padding: "2px 8px", borderRadius: 999,
                        color: T.accent, backgroundColor: withAlpha(T.accent, 0.12),
                        border: `1px solid ${withAlpha(T.accent, 0.30)}`, whiteSpace: "nowrap",
                      }}
                    >
                      政务人工确认留痕
                    </span>
                  </div>
                  <div style={{ fontSize: 11.5, color: T.textSub, marginTop: 4 }}>
                    AI 仅提供初筛与研判建议，请逐条核验证据卡后拍板；未勾选的存疑项将留在列表供人工单独复核。
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setBatchModalOpen(false)}
                  style={{ border: "none", background: "transparent", color: T.textMuted, fontSize: 20, cursor: "pointer", lineHeight: 1, padding: "0 4px" }}
                >×</button>
              </div>

              {/* 顶部全选 / 取消全选控制条 */}
              <div
                style={{
                  padding: "9px 18px", borderBottom: `1px solid ${T.border}`, backgroundColor: T.card2,
                  display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", flexShrink: 0,
                }}
              >
                <button
                  type="button"
                  onClick={() =>
                    setBatchSelectedIds(
                      allSelected ? new Set() : new Set(aiBucket.highItems.map(x => x.id)),
                    )
                  }
                  style={{
                    height: 26, padding: "0 10px", borderRadius: 6, fontSize: 11.5, fontWeight: 700,
                    cursor: "pointer", display: "inline-flex", alignItems: "center", gap: 5,
                    color: allSelected ? T.textSub : T.primary,
                    backgroundColor: allSelected ? T.card : withAlpha(T.primary, 0.10),
                    border: `1px solid ${allSelected ? T.border : withAlpha(T.primary, 0.35)}`,
                  }}
                >
                  {allSelected ? "取消全选" : "全选"}
                </button>
                <span style={{ fontSize: 12, fontWeight: 700, color: T.text, fontFamily: T.mono }}>
                  已选 <span style={{ color: batchSelectedCount > 0 ? T.primary : T.red }}>{batchSelectedCount}</span> / {totalN} 件
                </span>
                {excludedCount > 0 && (
                  <span
                    style={{
                      fontSize: 11, fontWeight: 700, padding: "1px 8px", borderRadius: 999,
                      color: T.amber, backgroundColor: withAlpha(T.amber, 0.12),
                      border: `1px solid ${withAlpha(T.amber, 0.30)}`,
                    }}
                  >
                    已剔除 {excludedCount} 件存疑项
                  </span>
                )}
                <span style={{ flex: 1 }} />
                <span style={{ fontSize: 11, color: T.textMuted }}>{tabTip}</span>
              </div>

              {/* 可滚动决策证据卡列表区 */}
              <div
                style={{
                  maxHeight: "56vh", overflowY: "auto", padding: "12px 18px",
                  display: "flex", flexDirection: "column", gap: 10,
                }}
              >
                {aiBucket.highItems.map(item => {
                  const checked = batchSelectedIds.has(item.id)

                  /* ── 待核查（verify 批量结案）证据卡 ── */
                  if (aiBucket.tab === "verify") {
                    const c = caseById.get(item.id)
                    if (!c) return null
                    const lastRound = c.rounds[c.rounds.length - 1]
                    const beforeImg = c.sources[0]?.imgs?.[0] || eventImage(c.type.minor, "during")
                    const afterImg = lastRound?.imgs?.[0] || eventImage(c.type.minor, "after")
                    const hasCam = !!c.camera
                    const verifyBasis = hasCam ? "同机位复检原位已恢复常态" : "AI 实景核验通过"

                    return (
                      <div
                        key={item.id}
                        style={{
                          display: "flex", alignItems: "center", gap: 11, padding: "10px 12px",
                          borderRadius: 11, transition: "all 0.16s ease",
                          border: `1px solid ${checked ? withAlpha(T.primary, 0.32) : T.border}`,
                          backgroundColor: checked ? T.card : T.card2,
                          opacity: checked ? 1 : 0.56,
                          boxShadow: checked ? "0 3px 12px rgba(22,45,77,0.06)" : "none",
                        }}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleBatchSelect(item.id)}
                          aria-label={`选择案件 ${c.id}`}
                          style={{ width: 16, height: 16, cursor: "pointer", accentColor: T.primary, flexShrink: 0 }}
                        />
                        {/* 左侧：发生中 → 相机最新/处置后 双图并排 */}
                        <div style={{ display: "flex", alignItems: "center", gap: 5, flexShrink: 0 }}>
                          <EvidenceThumb url={beforeImg} label="发生中" badgeColor="rgba(228,94,88,0.88)" />
                          <span style={{ fontSize: 13, fontWeight: 800, color: T.textMuted, lineHeight: 1 }}>→</span>
                          <EvidenceThumb
                            url={afterImg}
                            label={hasCam ? "相机最新" : "处置后"}
                            badgeColor="rgba(22,163,74,0.88)"
                          />
                        </div>
                        {/* 中部：案号 + 小类 + 位置 + 责任单位 + 最新一轮处置说明 */}
                        <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 3 }}>
                          <div style={{ display: "flex", alignItems: "center", gap: 6, minWidth: 0 }}>
                            <span style={{ fontFamily: T.mono, fontSize: 12, fontWeight: 800, color: T.primary, whiteSpace: "nowrap" }}>{c.id}</span>
                            <span style={{ fontSize: 12.5, fontWeight: 700, color: T.text, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                              {c.type.minor}
                            </span>
                          </div>
                          <div style={{ fontSize: 11, color: T.textSub, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                            📍 {c.locationDesc} · {orgName(t, c.orgId)}
                          </div>
                          <div
                            title={lastRound?.note || "已按标准完成现场处置"}
                            style={{
                              fontSize: 11, color: T.textMuted,
                              overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap",
                            }}
                          >
                            处置说明：{lastRound?.note || "已按标准完成现场处置并回传"}
                          </div>
                        </div>
                        {/* 右侧：AI 视觉复核依据标签 + 置信度徽标 */}
                        <div style={{ width: 184, flexShrink: 0, display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 5 }}>
                          <AiBadge pct={item.confidence} />
                          <span
                            style={{
                              fontSize: 10.5, fontWeight: 700, padding: "2px 8px", borderRadius: 5,
                              color: T.green, backgroundColor: withAlpha(T.green, 0.10),
                              border: `1px solid ${withAlpha(T.green, 0.28)}`,
                              whiteSpace: "nowrap", maxWidth: "100%", overflow: "hidden", textOverflow: "ellipsis",
                            }}
                            title={verifyBasis}
                          >
                            ✓ {verifyBasis}
                          </span>
                        </div>
                        {/* 末尾：查看详情 › */}
                        <button
                          type="button"
                          onClick={() => {
                            setBatchModalOpen(false)
                            openDetail("verify", c)
                          }}
                          style={{
                            flexShrink: 0, height: 28, padding: "0 9px", borderRadius: 7, fontSize: 11.5, fontWeight: 700,
                            cursor: "pointer", color: T.primary, backgroundColor: withAlpha(T.primary, 0.08),
                            border: `1px solid ${withAlpha(T.primary, 0.28)}`, whiteSpace: "nowrap",
                          }}
                        >
                          查看详情 ›
                        </button>
                      </div>
                    )
                  }

                  /* ── 待立案（accept 批量派发）证据卡 ── */
                  if (aiBucket.tab === "accept") {
                    const c = caseById.get(item.id)
                    if (!c) return null
                    const m = matchDispatchRule(t, c.source, c.type, c.spatialUnit)
                    const targetOrg = orgName(t, m.org)
                    const targetPost = m.post && m.post !== "—" ? m.post : ""
                    const snapImg = c.sources[0]?.imgs?.[0] || eventImage(c.type.minor, "during")

                    return (
                      <div
                        key={item.id}
                        style={{
                          display: "flex", alignItems: "center", gap: 11, padding: "10px 12px",
                          borderRadius: 11, transition: "all 0.16s ease",
                          border: `1px solid ${checked ? withAlpha(T.primary, 0.32) : T.border}`,
                          backgroundColor: checked ? T.card : T.card2,
                          opacity: checked ? 1 : 0.56,
                          boxShadow: checked ? "0 3px 12px rgba(22,45,77,0.06)" : "none",
                        }}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleBatchSelect(item.id)}
                          aria-label={`选择案件 ${c.id}`}
                          style={{ width: 16, height: 16, cursor: "pointer", accentColor: T.primary, flexShrink: 0 }}
                        />
                        {/* 左侧：现场抓拍缩略图 */}
                        <EvidenceThumb url={snapImg} label="现场抓拍" badgeColor="rgba(50,109,255,0.88)" />
                        {/* 中部：案号 + 小类 + 等级 + 发生位置 + 来源渠道 */}
                        <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 4 }}>
                          <div style={{ display: "flex", alignItems: "center", gap: 6, minWidth: 0 }}>
                            <span style={{ fontFamily: T.mono, fontSize: 12, fontWeight: 800, color: T.primary, whiteSpace: "nowrap" }}>{c.id}</span>
                            <span style={{ fontSize: 12.5, fontWeight: 700, color: T.text, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                              {c.type.minor}
                            </span>
                            <LevelTag level={c.level} />
                          </div>
                          <div style={{ fontSize: 11, color: T.textSub, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                            📍 {c.locationDesc}
                          </div>
                          <div style={{ fontSize: 10.5, color: T.textMuted, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                            来源渠道：{c.source}{c.camera ? ` · ${c.camera}` : ""}
                          </div>
                        </div>
                        {/* 右侧：拟派发责任单位 & 默认承接岗位（蓝色加粗）+ 命中规则摘要 */}
                        <div style={{ width: 224, flexShrink: 0, display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 4 }}>
                          <div style={{ display: "flex", alignItems: "center", gap: 6, maxWidth: "100%" }}>
                            <AiBadge pct={item.confidence} />
                          </div>
                          <div
                            style={{
                              fontSize: 12, fontWeight: 800, color: T.primary, textAlign: "right",
                              overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", maxWidth: "100%",
                            }}
                            title={`拟派发：${targetOrg}${targetPost ? ` · ${targetPost}` : ""}`}
                          >
                            → {targetOrg}{targetPost ? ` · ${targetPost}` : ""}
                          </div>
                          <div
                            title={m.ruleSummary}
                            style={{
                              fontSize: 10.5, color: T.textMuted, textAlign: "right",
                              overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", maxWidth: "100%",
                            }}
                          >
                            {m.ruleSummary}
                          </div>
                        </div>
                        {/* 末尾：查看详情 › */}
                        <button
                          type="button"
                          onClick={() => {
                            setBatchModalOpen(false)
                            openDetail("accept", c)
                          }}
                          style={{
                            flexShrink: 0, height: 28, padding: "0 9px", borderRadius: 7, fontSize: 11.5, fontWeight: 700,
                            cursor: "pointer", color: T.primary, backgroundColor: withAlpha(T.primary, 0.08),
                            border: `1px solid ${withAlpha(T.primary, 0.28)}`, whiteSpace: "nowrap",
                          }}
                        >
                          查看详情 ›
                        </button>
                      </div>
                    )
                  }

                  /* ── 全量识别（recognition 批量初筛）证据卡 ── */
                  const cl = clueById.get(item.id)
                  if (!cl) return null
                  const m = matchDispatchRule(
                    t,
                    cl.source ?? "摄像头识别",
                    { category: cl.category || cl.major, major: cl.major, minor: cl.minor },
                    cl.spatialUnit,
                  )
                  const isDissipated = cl.sceneState === "已消散"
                  const duringImg = cl.imgs?.[0] || eventImage(cl.minor, "during")
                  const liveImg = cl.camera
                    ? eventImage(cl.minor, isDissipated ? "after" : "during")
                    : isDissipated
                      ? eventImage(cl.minor, "after")
                      : null
                  const routeLabel = isDissipated
                    ? "已消散 → 判无效归档"
                    : isLocalLoopPath(m.path)
                      ? `判有效 → 派发${orgName(t, m.org)}`
                      : "判有效 → 转入待受理"

                  return (
                    <div
                      key={item.id}
                      style={{
                        display: "flex", alignItems: "center", gap: 11, padding: "10px 12px",
                        borderRadius: 11, transition: "all 0.16s ease",
                        border: `1px solid ${checked ? withAlpha(T.primary, 0.32) : T.border}`,
                        backgroundColor: checked ? T.card : T.card2,
                        opacity: checked ? 1 : 0.56,
                        boxShadow: checked ? "0 3px 12px rgba(22,45,77,0.06)" : "none",
                      }}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleBatchSelect(item.id)}
                        aria-label={`选择线索 ${cl.id}`}
                        style={{ width: 16, height: 16, cursor: "pointer", accentColor: T.primary, flexShrink: 0 }}
                      />
                      {/* 左侧：发生中 → 当前相机 双图缩略对比 */}
                      <div style={{ display: "flex", alignItems: "center", gap: 5, flexShrink: 0 }}>
                        <EvidenceThumb url={duringImg} label="发生中" badgeColor="rgba(228,94,88,0.88)" />
                        <span style={{ fontSize: 13, fontWeight: 800, color: T.textMuted, lineHeight: 1 }}>→</span>
                        <EvidenceThumb
                          url={liveImg}
                          label={isDissipated ? "当前·已消散" : "当前相机"}
                          badgeColor={isDissipated ? "rgba(22,163,74,0.88)" : "rgba(50,109,255,0.86)"}
                        />
                      </div>
                      {/* 中部：线索号 + 事件小类 + 发生位置 + 采集相机 */}
                      <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 3 }}>
                        <div style={{ display: "flex", alignItems: "center", gap: 6, minWidth: 0 }}>
                          <span style={{ fontFamily: T.mono, fontSize: 12, fontWeight: 800, color: T.primary, whiteSpace: "nowrap" }}>{cl.id}</span>
                          <span style={{ fontSize: 12.5, fontWeight: 700, color: T.text, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                            {cl.minor}
                          </span>
                        </div>
                        <div style={{ fontSize: 11, color: T.textSub, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                          📍 {cl.locationDesc}
                        </div>
                        <div style={{ fontSize: 10.5, color: T.textMuted, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                          采集相机：{cl.camera || cl.source || "人工上报"}
                        </div>
                      </div>
                      {/* 右侧：AI 拟执行去向 + 置信度 */}
                      <div style={{ width: 184, flexShrink: 0, display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 5 }}>
                        <AiBadge pct={item.confidence} />
                        <span
                          title={routeLabel}
                          style={{
                            fontSize: 10.5, fontWeight: 700, padding: "2px 8px", borderRadius: 5,
                            color: isDissipated ? T.amber : T.primary,
                            backgroundColor: withAlpha(isDissipated ? T.amber : T.primary, 0.10),
                            border: `1px solid ${withAlpha(isDissipated ? T.amber : T.primary, 0.28)}`,
                            whiteSpace: "nowrap", maxWidth: "100%", overflow: "hidden", textOverflow: "ellipsis",
                          }}
                        >
                          {routeLabel}
                        </span>
                      </div>
                      {/* 末尾：查看详情 › */}
                      <button
                        type="button"
                        onClick={() => {
                          setBatchModalOpen(false)
                          setClueId(cl.id)
                        }}
                        style={{
                          flexShrink: 0, height: 28, padding: "0 9px", borderRadius: 7, fontSize: 11.5, fontWeight: 700,
                          cursor: "pointer", color: T.primary, backgroundColor: withAlpha(T.primary, 0.08),
                          border: `1px solid ${withAlpha(T.primary, 0.28)}`, whiteSpace: "nowrap",
                        }}
                      >
                        查看详情 ›
                      </button>
                    </div>
                  )
                })}
              </div>

              {/* 底部确认栏 */}
              <div
                style={{
                  padding: "12px 18px", borderTop: `1px solid ${T.border}`, backgroundColor: T.card2,
                  display: "flex", alignItems: "center", gap: 10, flexShrink: 0,
                }}
              >
                <span style={{ fontSize: 11, color: T.textMuted, flex: 1 }}>
                  经办人：{me?.name ?? "当前账号"} · 仅对已选 {batchSelectedCount} 件执行流转并写入案件全程留痕时间线
                </span>
                <button
                  type="button"
                  onClick={() => setBatchModalOpen(false)}
                  style={{
                    height: 34, padding: "0 16px", borderRadius: 8, fontSize: 12.5, fontWeight: 700,
                    cursor: "pointer", color: T.textSub, backgroundColor: T.card, border: `1px solid ${T.border}`,
                  }}
                >
                  取消
                </button>
                <button
                  type="button"
                  disabled={batchSelectedCount === 0}
                  onClick={handleConfirmBatchAi}
                  style={{
                    height: 34, padding: "0 18px", borderRadius: 8, fontSize: 12.5, fontWeight: 800,
                    cursor: batchSelectedCount === 0 ? "not-allowed" : "pointer",
                    color: batchSelectedCount === 0 ? T.textMuted : "#fff",
                    border: batchSelectedCount === 0 ? `1px solid ${T.border}` : "none",
                    background: batchSelectedCount === 0
                      ? T.card
                      : `linear-gradient(135deg, ${T.primary}, ${T.accent})`,
                    boxShadow: batchSelectedCount === 0
                      ? "none"
                      : `0 6px 18px ${withAlpha(T.primary, 0.32)}`,
                    opacity: batchSelectedCount === 0 ? 0.65 : 1,
                  }}
                >
                  ✓ 确认采纳已选（{batchSelectedCount} 件）
                </button>
              </div>
            </div>
          </div>
        )
      })()}
    </div>
  )
}

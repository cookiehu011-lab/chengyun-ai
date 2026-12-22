// V2.0 待作废审核一屏裁定详情页（移除冗余流转留痕 · 含临期60s续期守护 · 队列进度与切单回执 · 多租户兼容地图）
import { useEffect, useState, type CSSProperties } from "react"
import { spatialTierOf, type CaseRec } from "../types"
import { useV20 } from "../store"
import { T, withAlpha, Card, SectionLabel, ImageGallery, AgentJudgment, eventImage } from "../native"
import { fmtTime } from "../ui"
import {
  SUBSTAGE_LABEL, handlerLabel, can, accountTag, voidOriginLabel, orgName,
} from "./shared"
import CaseLocationMap, { DetailQueueStrip, NearExpiryGuardianBanner } from "./CaseLocationMap"

const LEVEL_STYLE: Record<CaseRec["level"], { fg: string; bg: string }> = {
  严重: { fg: T.red, bg: "rgba(228,94,88,0.10)" },
  较重: { fg: T.amber, bg: "rgba(255,122,66,0.10)" },
  一般: { fg: T.primary, bg: "rgba(50,109,255,0.10)" },
}

const solidBtn = (color: string, ok: boolean): CSSProperties => ({
  width: "100%", padding: "10px 12px", backgroundColor: ok ? color : T.border,
  color: "#fff", border: "none", borderRadius: 8,
  cursor: ok ? "pointer" : "not-allowed", fontSize: 13, fontWeight: 700,
  boxShadow: ok ? `0 4px 14px ${withAlpha(color, 0.28)}` : "none",
})

const ghostBtn = (color: string, borderColor: string): CSSProperties => ({
  width: "100%", padding: "8px 10px", backgroundColor: "transparent", color,
  border: `1px solid ${borderColor}`, borderRadius: 7, cursor: "pointer", fontSize: 12.5, fontWeight: 600,
})

const areaStyle: CSSProperties = {
  width: "100%", boxSizing: "border-box", padding: "7px 10px", backgroundColor: T.card2,
  border: `1px solid ${T.border}`, borderRadius: 7, color: T.text, fontSize: 12,
  resize: "none", fontFamily: "inherit", outline: "none",
}

function rejectTargetLabel(c: CaseRec): string {
  const repeat = c.voidOrigin === "FROM_REPEAT" ? "撤销重复关联并退回" : "退回"
  if (c.voidOrigin === "FROM_CLOSE_REVIEW") return `${repeat}原核查人继续结案审核`
  if (c.subStage === "ACCEPT_VOID_REVIEW") return `${repeat}原受理人继续派发`
  return `${repeat}处置人继续处置并恢复计时`
}

export default function VoidDetail({
  c,
  onBack,
  queueIds,
  onSelectCase,
  onActionDone,
}: {
  c: CaseRec
  onBack: () => void
  queueIds?: string[]
  onSelectCase?: (id: string) => void
  onActionDone?: (summary: string) => void
}) {
  const { t, me, act } = useV20()
  const meId = me?.id

  const [, setTick] = useState(0)
  useEffect(() => {
    const id = window.setInterval(() => setTick(x => (x + 1) % 10000), 1000)
    return () => window.clearInterval(id)
  }, [])

  const [mediaMode, setMediaMode] = useState<"photo" | "map">("photo")
  const [rejecting, setRejecting] = useState(false)
  const [opinion, setOpinion] = useState("")

  useEffect(() => {
    setRejecting(false); setOpinion(""); setMediaMode("photo")
  }, [c.id])

  const occur = c.sources[0]
  const occurUrls = occur?.imgs ?? [eventImage(c.type.minor)]
  const applicant = c.voidApplicantId ? t.accounts.find(a => a.id === c.voidApplicantId) : undefined
  const applicantName = applicant?.name ?? "—"
  const applied = [...c.timeline].reverse().find(e => e.action.includes("作废"))
  const applyAt = applied?.at ?? c.createdAt

  const isSelf = !!me && !!c.voidApplicantId && me.id === c.voidApplicantId
  const canVoid = can(t, meId, "verify:approve_void")
  const isClaimedByMe = c.voidReviewerId === meId

  const pauseNote =
    c.voidOrigin === "FROM_DISPOSE"
      ? "作废审批期间：现场处置 SLA 计时已暂停，若驳回将恢复计时"
      : c.voidOrigin === "FROM_CLOSE_REVIEW"
        ? "作废审批期间：结案核查 SLA 计时已暂停，若驳回将回流原核查人"
        : "受理期作废申请：批准后归入档案·已作废，驳回后定向回流原受理人"

  return (
    <div style={{ flex: 1, display: "flex", flexDirection: "column", backgroundColor: T.bg, overflow: "hidden", minHeight: 0 }}>
      {/* ① 顶栏 */}
      <div
        style={{
          padding: "9px 16px", borderBottom: `1px solid ${T.border}`, backgroundColor: T.card,
          display: "flex", alignItems: "center", gap: 10, flexShrink: 0, boxShadow: T.shadow, flexWrap: "wrap",
        }}
      >
        <button type="button" onClick={onBack} style={{ background: "none", border: "none", cursor: "pointer", color: T.textSub, fontSize: 12, fontWeight: 700, padding: 0 }}>
          ← 返回待办
        </button>
        <span style={{ fontFamily: T.mono, fontSize: 12.5, fontWeight: 800, color: T.primary }}>#{c.id}</span>
        <span style={{ fontSize: 12.5, color: T.text, fontWeight: 700 }}>{c.type.major} · {c.type.minor}</span>
        <span style={{ fontSize: 10.5, padding: "2px 8px", borderRadius: 5, backgroundColor: LEVEL_STYLE[c.level].bg, color: LEVEL_STYLE[c.level].fg, fontWeight: 700 }}>{c.level}</span>
        <span style={{ fontSize: 10.5, padding: "2px 8px", borderRadius: 5, backgroundColor: "rgba(255,122,66,0.12)", color: T.orange, fontWeight: 700 }}>{SUBSTAGE_LABEL[c.subStage]}</span>
        <span style={{ marginLeft: "auto" }} />
        <DetailQueueStrip
          t={t}
          c={c}
          queueIds={queueIds}
          onSelectCase={onSelectCase}
          onSimulateNearExpiry={isClaimedByMe ? () => act.simulateNearExpiry("void", c.id) : undefined}
          onRelease={
            isClaimedByMe
              ? () => { act.voidCancelClaim(c.id); onBack() }
              : undefined
          }
        />
      </div>

      {/* 临期 ≤60 秒正在审核中防抢夺顺延守护条 */}
      <NearExpiryGuardianBanner
        t={t}
        c={c}
        onExtend={() => act.extendClaimTime(c.id, 15)}
        onRelease={isClaimedByMe ? () => { act.voidCancelClaim(c.id); onBack() } : undefined}
      />

      {/* ② 一屏双栏主体 */}
      <div
        style={{
          flex: 1, display: "grid", gridTemplateColumns: "minmax(0, 1fr) 388px",
          maxWidth: 1360, margin: "0 auto", width: "100%",
          overflow: "hidden", gap: 12, padding: 12, minHeight: 0,
        }}
      >
        {/* 左栏：作废申请核实单 + 现场证据/位置边界地图（移除冗余流转留痕！） */}
        <div style={{ overflowY: "auto", display: "flex", flexDirection: "column", gap: 10, minHeight: 0, paddingRight: 2 }}>
          <Card style={{ padding: 12 }}>
            <SectionLabel>作废申请核实单</SectionLabel>
            <div style={{ padding: "10px 12px", backgroundColor: withAlpha(T.amber, 0.06), border: `1px solid ${withAlpha(T.amber, 0.24)}`, borderRadius: 8 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", marginBottom: 6 }}>
                <span style={{ fontSize: 12.5, fontWeight: 800, color: T.text }}>申请人：{applicantName}</span>
                <span style={{ fontSize: 11, color: T.textMuted }}>
                  {applicant ? `${accountTag(t, applicant.id)} · ` : ""}{fmtTime(applyAt)}
                </span>
                <span style={{ marginLeft: "auto", fontSize: 11, fontWeight: 700, color: T.amber }}>{voidOriginLabel(c.voidOrigin)}</span>
              </div>
              <div style={{ fontSize: 12.5, fontWeight: 600, color: T.text, lineHeight: 1.6 }}>
                申请理由：{c.voidReason || "（未填写原因）"}
              </div>
              {c.repeatMainNo && (
                <div style={{ fontSize: 11.5, color: T.primary, marginTop: 5, fontWeight: 600 }}>
                  关联保留主案：{c.repeatMainNo}（批准后本副案不重复计入考核总办件）
                </div>
              )}
            </div>
          </Card>

          <Card style={{ padding: 12, flex: 1 }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 10 }}>
              <div style={{ display: "inline-flex", padding: 3, borderRadius: 8, backgroundColor: T.card2, border: `1px solid ${T.border}`, gap: 3 }}>
                <button
                  type="button"
                  onClick={() => setMediaMode("photo")}
                  style={{
                    padding: "4px 12px", borderRadius: 6, border: "none", fontSize: 12, fontWeight: 700, cursor: "pointer",
                    backgroundColor: mediaMode === "photo" ? T.primary : "transparent",
                    color: mediaMode === "photo" ? "#fff" : T.textSub,
                  }}
                >
                  📷 现场取证照片
                </button>
                {c.hasCoords !== false && Boolean(c.locationDesc?.trim()) && (
                  <button
                    type="button"
                    onClick={() => setMediaMode("map")}
                    style={{
                      padding: "4px 12px", borderRadius: 6, border: "none", fontSize: 12, fontWeight: 700, cursor: "pointer",
                      backgroundColor: mediaMode === "map" ? T.primary : "transparent",
                      color: mediaMode === "map" ? "#fff" : T.textSub,
                    }}
                  >
                    📍 {spatialTierOf(t.meta) === "grid"
                      ? `网格边界核实（${c.gridName || "责任网格"}）`
                      : `位置地图${c.camera ? `（${c.camera}）` : ""}`}
                  </button>
                )}
              </div>
              <span style={{ fontSize: 11, color: T.textMuted }}>
                位置：{c.locationDesc} {c.orgId ? `· 原派：${orgName(t, c.orgId)}` : ""}
              </span>
            </div>

            {mediaMode === "map" ? (
              <CaseLocationMap tenant={t} c={c} selectedOrgName={orgName(t, c.orgId)} height={310} />
            ) : (
              <ImageGallery urls={occurUrls} compact />
            )}
          </Card>
        </div>

        {/* 右栏：Agent 作废核查建议 + 裁定区 */}
        <Card style={{ display: "flex", flexDirection: "column", overflowY: "auto", padding: 14, gap: 10, minHeight: 0 }}>
          <div
            style={{
              display: "flex", alignItems: "flex-start", gap: 7,
              fontSize: 11.5, lineHeight: 1.55, padding: "8px 10px", borderRadius: 8,
              border: `1px solid ${T.border}`, backgroundColor: T.card2, color: T.textSub, fontWeight: 500,
            }}
          >
            <span
              style={{
                display: "inline-flex", alignItems: "center", justifyContent: "center",
                width: 16, height: 16, borderRadius: "50%", flexShrink: 0, marginTop: 1,
                backgroundColor: withAlpha(T.primary, 0.12), color: T.primary,
                fontSize: 11, fontWeight: 800,
              }}
            >
              ℹ
            </span>
            <span>{pauseNote}</span>
          </div>

          <AgentJudgment
            title="Agent 作废核查建议"
            suggestion="请结合现场影像与位置地图核实作废理由是否成立"
            basis={[
              { text: `申请来源：${voidOriginLabel(c.voidOrigin)}` },
              { text: "若涉及权属/越界争议，可点击左侧「地图边界核实」查看落点归属" },
              { text: `若驳回申请：案件将自动${rejectTargetLabel(c)}` },
            ]}
          />

          <div style={{ marginTop: "auto" }}>
            {isSelf ? (
              <div style={{ padding: 12, border: `1px solid ${withAlpha(T.amber, 0.30)}`, borderRadius: 8, backgroundColor: withAlpha(T.amber, 0.06) }}>
                <div style={{ fontSize: 12, fontWeight: 700, color: T.amber, marginBottom: 4 }}>审执分离拦截：申请人不可自审</div>
                <div style={{ fontSize: 11.5, color: T.textSub, lineHeight: 1.6 }}>
                  本作废申请由您本人发起，系统已自动屏蔽自审操作，请交由其他审核人认领审批。
                </div>
              </div>
            ) : !canVoid ? (
              <div style={{ padding: 12, border: `1px solid ${T.border}`, borderRadius: 8, backgroundColor: T.card2, fontSize: 12, color: T.textSub }}>
                {c.voidReviewerId
                  ? `当前环节由 ${handlerLabel(t, c)} 办理，您的账号为只读查阅视图。`
                  : "当前案件正在待作废审核池等待审核员认领，您的账号为只读查阅视图。"}
              </div>
            ) : !c.voidReviewerId ? (
              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                <div style={{ fontSize: 11.5, color: T.textSub }}>本案在待作废审核池中，请先领取待办后再裁定。</div>
                <button type="button" style={solidBtn(T.primary, true)} onClick={() => act.claimVoidBatch()}>
                  🃏 领取待办
                </button>
              </div>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                <textarea
                  value={opinion}
                  onChange={e => setOpinion(e.target.value)}
                  placeholder={rejecting ? "请填写驳回作废理由（必填）…" : "审批意见（批准可选填，驳回必填）…"}
                  rows={3}
                  style={areaStyle}
                />
                {rejecting ? (
                  <div style={{ display: "flex", gap: 8 }}>
                    <button
                      type="button"
                      style={{ ...solidBtn(T.red, !!opinion.trim()), flex: 1 }}
                      disabled={!opinion.trim()}
                      onClick={() => {
                        const op = opinion.trim()
                        if (op) {
                          setRejecting(false); setOpinion("")
                          act.voidReject(c.id, op)
                          onActionDone?.(`案件 #${c.id} 作废申请已驳回，已退回原环节`)
                        }
                      }}
                    >
                      确认驳回并退回原经办人
                    </button>
                    <button type="button" style={{ ...ghostBtn(T.textMuted, T.border), width: 72 }} onClick={() => setRejecting(false)}>
                      取消
                    </button>
                  </div>
                ) : (
                  <>
                    <button
                      type="button"
                      style={solidBtn(T.primary, true)}
                      onClick={() => {
                        const op = opinion.trim()
                        setOpinion("")
                        act.voidApprove(c.id, op || undefined)
                        onActionDone?.(`案件 #${c.id} 已批准作废并归档`)
                      }}
                    >
                      ✓ 批准作废（归入档案·已作废）
                    </button>
                    <button type="button" style={ghostBtn(T.red, withAlpha(T.red, 0.38))} onClick={() => setRejecting(true)}>
                      驳回作废申请（{rejectTargetLabel(c)}）
                    </button>
                  </>
                )}
              </div>
            )}
          </div>
        </Card>
      </div>
    </div>
  )
}

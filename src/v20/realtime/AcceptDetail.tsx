// V2.0 待立案一屏详情页（无冗余流转留痕 · 承接岗位三级规则回显与防呆 · 转值班长复核内联确认 · 切单去向回执 · 临期60s续期守护）
import { useEffect, useMemo, useState, type CSSProperties } from "react"
import { spatialTierOf, type CaseRec, type ClueRec } from "../types"
import { useV20 } from "../store"
import { getWorkflowProfiles, matchDispatchRule, resolveDynamicUnitPool } from "../matching"
import {
  T, withAlpha, Card, AgentJudgment, eventImage,
} from "../native"
import { fmtTime, assetUrl, handleImgError, Select } from "../ui"
import {
  SUBSTAGE_LABEL, slaStatus, handlerLabel, can, tenantHasAction, isLocalLoopPath, orgName,
} from "./shared"
import VoidApplyForm from "./VoidApplyForm"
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
  border: `1px solid ${borderColor}`, borderRadius: 7, cursor: "pointer", fontSize: 12, fontWeight: 600,
})

const areaStyle: CSSProperties = {
  width: "100%", boxSizing: "border-box", padding: "7px 10px", backgroundColor: "var(--control-bg)",
  border: `1px solid ${T.border}`, borderRadius: 7, color: T.text, fontSize: 12,
  resize: "none", fontFamily: "inherit", outline: "none",
}

const inputStyle: CSSProperties = {
  width: "100%", boxSizing: "border-box", height: 32, padding: "0 10px",
  border: `1px solid var(--border-strong, ${T.border})`,
  borderRadius: 7, fontSize: 12, color: T.text, backgroundColor: "var(--control-bg)", outline: "none",
}

const subActionBtn = (dotColor: string): CSSProperties => ({
  display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 6,
  width: "100%", padding: "7px 8px", backgroundColor: "var(--control-bg)",
  color: T.text, border: `1px solid ${T.border}`, borderRadius: 7,
  cursor: "pointer", fontSize: 11.5, fontWeight: 600, whiteSpace: "nowrap",
  boxShadow: `inset 2.5px 0 0 ${withAlpha(dotColor, 0.65)}`,
})

type MediaMode = "photo" | "map"
type SceneStage = "before" | "during" | "live"

export default function AcceptDetail({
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

  /* ── 预填核改状态 ── */
  const [updMinor, setUpdMinor] = useState(c.type.minor)
  const [updLevel, setUpdLevel] = useState<CaseRec["level"]>(c.level)
  const [updLoc, setUpdLoc] = useState(c.locationDesc)
  const [dispatchNote, setDispatchNote] = useState("")

  const activeStd = useMemo(
    () => t.stds.find(x => x.minor === updMinor && x.status === "启用") ?? t.stds.find(x => x.minor === c.type.minor),
    [t.stds, updMinor, c.type.minor],
  )
  const effectiveType = useMemo(
    () => ({
      category: activeStd?.major ?? c.type.major,
      major: activeStd?.major ?? c.type.major,
      minor: updMinor,
    }),
    [activeStd, c.type.major, updMinor],
  )

  /* 动态派发规则演算 */
  const m = useMemo(
    () => matchDispatchRule(t, c.source, effectiveType, c.spatialUnit),
    [t, c.source, effectiveType, c.spatialUnit],
  )

  const mainWf = useMemo(
    () => getWorkflowProfiles(t).find(w => w.loopPath === "大循环") ?? getWorkflowProfiles(t)[0],
    [t],
  )

  /* 可选责任单位：展示全部主责承办组织（街道/片区、委办局、景区职能部门；下辖社区/班组归入上级单位池） */
  const candidateOrgs = useMemo(() => {
    return t.orgs.filter(o => o.parentId !== null && o.type !== "科室" && o.type !== "社区" && o.type !== "一线班组")
  }, [t])

  // 兼容单层直属单位场景
  const orgs = useMemo(() => {
    if (candidateOrgs.length > 0) return candidateOrgs
    return t.orgs.filter(o => o.parentId !== null)
  }, [candidateOrgs, t])

  const defaultOrg = m.org && m.org !== "manual" ? m.org : ""
  const [orgId, setOrgId] = useState(defaultOrg)

  useEffect(() => {
    setOrgId(defaultOrg)
  }, [defaultOrg])

  /* ── 第 2 级：单位动态认领池与可选指定具体处置人 ── */
  const unitPool = useMemo(
    () => resolveDynamicUnitPool(t, orgId, effectiveType, c.spatialUnit),
    [t, orgId, effectiveType, c.spatialUnit],
  )
  const [selectedHandlerId, setSelectedHandlerId] = useState<string>("")
  useEffect(() => {
    // 轻量单级直派客户若该单位仅 1 名处置人可默认预填，城市/景区默认保持「不指定（进单位动态认领池）」
    if (t.meta.template === "light" && unitPool.eligibleWorkers.length === 1) {
      setSelectedHandlerId(unitPool.eligibleWorkers[0].id)
    } else {
      setSelectedHandlerId("")
    }
  }, [orgId, t.meta.template, unitPool.eligibleWorkers.length])

  /* 左栏视图模式与右栏子面板状态（新增 "duty" 转值班长复核确认面板！） */
  const [mediaMode, setMediaMode] = useState<MediaMode>("photo")
  const [sceneStage, setSceneStage] = useState<SceneStage>("during")
  const [panel, setPanel] = useState<null | "invalid" | "void" | "natural" | "duty">(null)
  const [invalidReason, setInvalidReason] = useState("")
  const [naturalReason, setNaturalReason] = useState("")
  const [dutyAskNote, setDutyAskNote] = useState("")
  const [dutyDecideNote, setDutyDecideNote] = useState("")

  /* 同案核对 / 同屏比图 / 重复事件详情预览 */
  const [cmpQ, setCmpQ] = useState("")
  const [cmpTarget, setCmpTarget] = useState<null | {
    kind: "case" | "clue"
    id: string
    title: string
    minor: string
    stageLabel: string
    at: number
    locationDesc: string
    urls: string[]
    canMerge: boolean
    mergeDirection?: "into_current" | "current_into_target"
  }>(null)
  const [previewTarget, setPreviewTarget] = useState<null | (
    | { kind: "case"; rec: CaseRec; canMerge: boolean; mergeDirection?: "into_current" | "current_into_target" }
    | { kind: "clue"; rec: ClueRec }
  )>(null)
  const [mergeMsg, setMergeMsg] = useState<null | { ok: boolean; text: string }>(null)
  const [mergedExpanded, setMergedExpanded] = useState(true)

  useEffect(() => {
    setUpdMinor(c.type.minor)
    setUpdLevel(c.level)
    setUpdLoc(c.locationDesc)
    setDispatchNote("")
    setPanel(null); setInvalidReason(""); setNaturalReason(""); setDutyAskNote(""); setDutyDecideNote("")
    setMediaMode("photo"); setSceneStage("during")
    setCmpQ(""); setCmpTarget(null); setPreviewTarget(null); setMergeMsg(null); setMergedExpanded(true)
  }, [c.id])

  const occur = c.sources[0]
  const occurUrls = occur?.imgs ?? []
  const duringImg = occurUrls[0] ?? eventImage(updMinor, "during")
  const beforeImg = occurUrls[1] ?? eventImage(updMinor, "before")
  const liveCamImg = c.camera ? eventImage(updMinor, "during") : null

  const activePhotoUrl =
    sceneStage === "before" ? beforeImg :
    sceneStage === "during" ? duringImg :
    liveCamImg

  const selectedOrgObj = orgs.find(o => o.id === orgId)
  const defaultOrgObj = orgs.find(o => o.id === defaultOrg)

  /* 提取真正有决策价值的「异常退回/复核回流原因」（替代无意义的流水账留痕！） */
  const actionableReturnNotice = useMemo(() => {
    const rev = [...c.timeline].reverse()
    const hit = rev.find(e =>
      e.action.includes("退回") ||
      e.action.includes("复核") ||
      e.action.includes("驳回作废") ||
      e.action.includes("转上级协调"),
    )
    if (!hit) return null
    return {
      title: hit.action,
      actor: hit.actorName,
      at: hit.at,
      detail: hit.detail || "请重新核实权属与派发单位",
    }
  }, [c.timeline])

  /* 同片区疑似同案候选 */
  const cmpQuery = cmpQ.trim().toLowerCase()
  const sameCases = useMemo(
    () => t.cases
      .filter(x => x.id !== c.id && !x.mergedInto && x.spatialUnit === c.spatialUnit && x.status !== "ENDED"
        && (!cmpQuery || x.id.toLowerCase().includes(cmpQuery) || x.locationDesc.toLowerCase().includes(cmpQuery) || x.type.minor.toLowerCase().includes(cmpQuery)))
      .sort((a, b) => b.createdAt - a.createdAt),
    [t.cases, c.id, c.spatialUnit, cmpQuery],
  )
  const sameClues = useMemo(
    () => t.clues
      .filter(cl => cl.status === "待审核" && !cl.mergedInto && cl.spatialUnit === c.spatialUnit
        && (!cmpQuery || cl.id.toLowerCase().includes(cmpQuery) || cl.locationDesc.toLowerCase().includes(cmpQuery)))
      .sort((a, b) => b.at - a.at),
    [t.clues, c.spatialUnit, cmpQuery],
  )
  const totalSameCount = sameCases.length + sameClues.length
  const mergedCases = useMemo(() => t.cases.filter(x => x.mergedInto === c.id), [t.cases, c.id])
  const mergedClues = useMemo(() => t.clues.filter(x => x.mergedInto === c.id), [t.clues, c.id])
  const totalMergedCount = mergedCases.length + mergedClues.length
  const suspectSet = new Set(c.suspectIds ?? [])
  const sla = slaStatus(t, c)

  const doMergeCase = (subId: string) => {
    act.mergeCase(c.id, subId)
    setMergedExpanded(true)
    setMergeMsg({ ok: true, text: `已将重复件 #${subId} 并入本主案，总办件只计 1 件（可在上方「已并入本案」随时查看或撤销）。` })
  }
  const doMergeCurrentInto = (targetMainId: string) => {
    act.mergeCase(targetMainId, c.id)
    onActionDone?.(`本案 #${c.id} 已作为补充来源并入在途主案 #${targetMainId}（双源留证，不重复派单）`)
  }
  const doMergeClue = (clueId: string) => {
    const r = act.mergeClueIntoCase(clueId, c.id, "同片区人工核对并入主案")
    if (r.ok) setMergedExpanded(true)
    setMergeMsg({ ok: r.ok, text: r.ok ? `线索 #${clueId} 已并入本案来源凭证（可在上方「已并入本案」随时查看或撤销）。` : (r.reason ?? "并入失败") })
  }

  const handleConfirmDispatch = () => {
    if (!orgId || unitPool.totalEnabledInSubtree === 0) return
    const orgLabel = selectedOrgObj?.name ?? orgId
    const chosenWorker = selectedHandlerId ? unitPool.eligibleWorkers.find(w => w.id === selectedHandlerId) : undefined
    const targetDesc = chosenWorker ? `${orgLabel} · ${chosenWorker.name}` : orgLabel
    act.dispatchCase(c.id, orgId, {
      level: updLevel,
      locationDesc: updLoc,
      minor: updMinor,
      note: dispatchNote.trim() || undefined,
      handlerId: chosenWorker?.id,
    })
    onActionDone?.(`案件 #${c.id} 已立案派发至「${targetDesc}」`)
  }

  const canReleaseCurrent = c.subStage === "ACCEPT_HANDLING" && c.acceptorId === meId && !c.isReflow

  return (
    <div style={{ flex: 1, display: "flex", flexDirection: "column", overflow: "hidden", backgroundColor: T.bg, minHeight: 0 }}>
      {/* ① 紧凑顶栏 */}
      <div
        style={{
          padding: "9px 16px", borderBottom: `1px solid ${T.border}`, backgroundColor: T.card,
          display: "flex", alignItems: "center", gap: 10, flexShrink: 0, boxShadow: T.shadow, flexWrap: "wrap",
        }}
      >
        <button
          type="button"
          onClick={onBack}
          style={{ background: "none", border: "none", cursor: "pointer", color: T.textSub, fontSize: 12, fontWeight: 700, padding: 0 }}
        >
          ← 返回待办
        </button>
        <span style={{ fontFamily: T.mono, fontSize: 12.5, fontWeight: 800, color: T.primary }}>#{c.id}</span>
        <span style={{ fontSize: 12.5, color: T.text, fontWeight: 700 }}>{effectiveType.major} · {updMinor}</span>
        <span style={{ fontSize: 10.5, padding: "2px 8px", borderRadius: 5, backgroundColor: LEVEL_STYLE[updLevel].bg, color: LEVEL_STYLE[updLevel].fg, fontWeight: 700 }}>
          {updLevel}
        </span>
        <span style={{ fontSize: 10.5, padding: "2px 8px", borderRadius: 5, backgroundColor: withAlpha(T.primary, 0.09), color: T.primary, fontWeight: 700 }}>
          {SUBSTAGE_LABEL[c.subStage]}
        </span>
        {c.sources.length > 1 && (
          <span style={{ fontSize: 10.5, padding: "2px 8px", borderRadius: 5, backgroundColor: withAlpha(T.purple, 0.10), color: T.purple, fontWeight: 700 }}>
            多源合案 · {c.sources.length} 源
          </span>
        )}
        <span style={{ marginLeft: "auto" }} />
        <DetailQueueStrip
          t={t}
          c={c}
          queueIds={queueIds}
          onSelectCase={onSelectCase}
          onSimulateNearExpiry={canReleaseCurrent ? () => act.simulateNearExpiry("accept", c.id) : undefined}
          onRelease={
            canReleaseCurrent
              ? () => { act.acceptCancelClaim(c.id); onBack() }
              : undefined
          }
        />
      </div>

      {/* 临期 ≤60 秒正在办理中防抢夺顺延守护条 */}
      <NearExpiryGuardianBanner
        t={t}
        c={c}
        onExtend={() => act.extendClaimTime(c.id, 15)}
        onRelease={canReleaseCurrent ? () => { act.acceptCancelClaim(c.id); onBack() } : undefined}
      />

      {/* ② 一屏双栏主体 */}
      <div
        style={{
          flex: 1, display: "grid", gridTemplateColumns: "minmax(0, 1fr) 416px",
          maxWidth: 1380, margin: "0 auto", width: "100%",
          overflow: "hidden", gap: 12, padding: 12, minHeight: 0,
        }}
      >
        {/* ═══════════════ 左栏：现场影像/地图 + 同案核对（移除无增量流转留痕！） ═══════════════ */}
        <div style={{ overflowY: "auto", display: "flex", flexDirection: "column", gap: 10, minHeight: 0, paddingRight: 2 }}>
          <Card style={{ padding: 12, flexShrink: 0 }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, marginBottom: 10, flexWrap: "wrap" }}>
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
                  📷 现场取证影像
                </button>
                {c.hasCoords !== false && Boolean(c.locationDesc?.trim()) && (
                  <button
                    type="button"
                    onClick={() => setMediaMode("map")}
                    style={{
                      padding: "4px 12px", borderRadius: 6, border: "none", fontSize: 12, fontWeight: 700,
                      cursor: "pointer",
                      backgroundColor: mediaMode === "map" ? T.primary : "transparent",
                      color: mediaMode === "map" ? "#fff" : T.textSub,
                    }}
                  >
                    📍 {spatialTierOf(t.meta) === "grid"
                      ? `网格定位地图（${c.gridName || "责任网格"}）`
                      : `位置地图${c.camera ? `（${c.camera}）` : ""}`}
                  </button>
                )}
              </div>

              {mediaMode === "photo" && (
                <div style={{ display: "inline-flex", gap: 5, alignItems: "center" }}>
                  {([
                    { k: "before", label: "发生前（常态）" },
                    { k: "during", label: "发生中（抓拍）" },
                    { k: "live", label: c.camera ? "当前相机实时" : "当前相机(无)" },
                  ] as const).map(st => {
                    const active = sceneStage === st.k
                    return (
                      <button
                        key={st.k}
                        type="button"
                        onClick={() => setSceneStage(st.k)}
                        style={{
                          padding: "4px 11px", borderRadius: 999, fontSize: 11.5, fontWeight: active ? 700 : 600, cursor: "pointer",
                          color: active ? T.primary : T.textMuted,
                          backgroundColor: active ? withAlpha(T.primary, 0.10) : "transparent",
                          border: `1px solid ${active ? withAlpha(T.primary, 0.38) : T.border}`,
                        }}
                      >
                        {st.label}
                      </button>
                    )
                  })}
                </div>
              )}
            </div>

            {mediaMode === "map" ? (
              <CaseLocationMap
                tenant={t}
                c={c}
                locationText={updLoc}
                selectedOrgName={selectedOrgObj?.name}
                height={306}
              />
            ) : activePhotoUrl ? (
              <div
                style={{
                  position: "relative", borderRadius: 10, overflow: "hidden",
                  border: `1px solid ${T.border}`, backgroundColor: "#0f172a", height: 306,
                }}
              >
                <img
                  src={assetUrl(activePhotoUrl)}
                  alt={updMinor}
                  onError={handleImgError}
                  style={{
                    width: "100%", height: "100%", objectFit: "cover", display: "block",
                    filter: sceneStage === "before" ? "saturate(0.85) brightness(1.03)" : "none",
                  }}
                />
                <div
                  style={{
                    position: "absolute", top: 10, right: 10, padding: "4px 10px", borderRadius: 999,
                    backgroundColor: "rgba(15,23,42,0.72)", color: "#fff", fontSize: 11, fontFamily: T.mono,
                    backdropFilter: "blur(4px)",
                  }}
                >
                  {sceneStage === "live"
                    ? `LIVE · ${c.camera}`
                    : `${sceneStage === "before" ? "发生前基线" : "事件抓拍"} · ${fmtTime(occur?.at ?? c.createdAt)}`}
                </div>

                {sceneStage === "during" && (
                  <div
                    style={{
                      position: "absolute", left: "44%", top: "40%", width: "22%", height: "30%",
                      border: "2.2px solid #EF4444", borderRadius: 6,
                      boxShadow: "0 0 0 1px rgba(255,255,255,0.35), inset 0 0 16px rgba(239,68,68,0.18)",
                      pointerEvents: "none",
                    }}
                  >
                    <span
                      style={{
                        position: "absolute", top: -20, left: -2, padding: "1px 7px", borderRadius: 4,
                        backgroundColor: "#EF4444", color: "#fff", fontSize: 10, fontWeight: 700, whiteSpace: "nowrap",
                      }}
                    >
                      AI 识别：{updMinor}
                    </span>
                  </div>
                )}

                <div
                  style={{
                    position: "absolute", left: 10, right: 10, bottom: 10,
                    display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8,
                  }}
                >
                  <span
                    style={{
                      padding: "4px 10px", borderRadius: 7, backgroundColor: "rgba(15,23,42,0.72)",
                      color: "#E2E8F0", fontSize: 11, backdropFilter: "blur(4px)",
                      overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap",
                    }}
                  >
                    {c.source}（{occur?.sourceNo ?? "—"}） · 📍 {updLoc}
                  </span>
                  {c.hasCoords !== false && Boolean(updLoc?.trim()) && (
                    <button
                      type="button"
                      onClick={() => setMediaMode("map")}
                      style={{
                        padding: "4px 11px", borderRadius: 7, border: "1px solid rgba(255,255,255,0.35)",
                        backgroundColor: "rgba(15,23,42,0.75)", color: "#fff", fontSize: 11, fontWeight: 700,
                        cursor: "pointer", flexShrink: 0, backdropFilter: "blur(4px)",
                      }}
                    >
                      📍 查看地图落点 ›
                    </button>
                  )}
                </div>
              </div>
            ) : (
              <div
                style={{
                  height: 306, borderRadius: 10, border: `1px dashed ${T.border}`, backgroundColor: T.card2,
                  display: "grid", placeItems: "center", textAlign: "center", padding: 20,
                }}
              >
                <div>
                  <div style={{ fontSize: 13, fontWeight: 700, color: T.textSub }}>本案为人工上报点位，无绑定监控相机实时流</div>
                  <div style={{ fontSize: 11.5, color: T.textMuted, marginTop: 6 }}>
                    请切换至「发生中（抓拍）」查看现场上报照片进行核实。
                  </div>
                </div>
              </div>
            )}

            <div
              style={{
                marginTop: 9, padding: "7px 11px", borderRadius: 8,
                backgroundColor: withAlpha(T.primary, 0.05), border: `1px solid ${withAlpha(T.primary, 0.16)}`,
                display: "flex", alignItems: "baseline", gap: 8, fontSize: 11.5, lineHeight: 1.5,
              }}
            >
              <span style={{ fontWeight: 800, color: T.primary, flexShrink: 0 }}>立案标准</span>
              <span style={{ color: T.textSub }}>
                {activeStd?.criteria || "现场问题清晰属实，符合治理事件立案范围"}
                {occur?.desc ? ` · 上报描述：「${occur.desc}」` : ""}
              </span>
            </div>
          </Card>

          {/* 左下专属卡片：人工同案核对（专注查重并案，不掺杂系统流水账） */}
          <Card style={{ padding: 12, flex: 1, display: "flex", flexDirection: "column", minHeight: 150 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 8 }}>
              <span style={{ fontSize: 12.5, fontWeight: 800, color: T.text }}>
                同片区疑似重复单核对（{totalSameCount}）
              </span>
              <span style={{ fontSize: 11, color: T.textMuted }}>· 并入主案后共享处置凭证，不重复计件</span>
              <input
                value={cmpQ}
                onChange={e => setCmpQ(e.target.value)}
                placeholder="筛选同片区案号/路名…"
                style={{ ...inputStyle, height: 26, width: 168, marginLeft: "auto", fontSize: 11 }}
              />
            </div>

            {mergeMsg && (
              <div
                style={{
                  marginBottom: 8, padding: "6px 10px", borderRadius: 7, fontSize: 11, fontWeight: 600,
                  backgroundColor: mergeMsg.ok ? withAlpha(T.green, 0.09) : withAlpha(T.amber, 0.10),
                  border: `1px solid ${mergeMsg.ok ? withAlpha(T.green, 0.30) : withAlpha(T.amber, 0.32)}`,
                  color: mergeMsg.ok ? T.green : T.amber,
                  display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, flexShrink: 0,
                }}
              >
                <span>{mergeMsg.ok ? "✓ " : "⚠️ "}{mergeMsg.text}</span>
                <button
                  type="button"
                  onClick={() => setMergeMsg(null)}
                  style={{ border: "none", background: "transparent", color: "inherit", cursor: "pointer", fontSize: 13, lineHeight: 1, padding: 0 }}
                >
                  ×
                </button>
              </div>
            )}

            {totalMergedCount > 0 && (
              <div
                style={{
                  marginBottom: 8, borderRadius: 8,
                  border: `1px solid ${withAlpha(T.purple, 0.28)}`,
                  backgroundColor: withAlpha(T.purple, 0.05),
                  overflow: "hidden", flexShrink: 0,
                }}
              >
                <div
                  onClick={() => setMergedExpanded(v => !v)}
                  style={{
                    padding: "6px 10px", display: "flex", alignItems: "center", justifyContent: "space-between",
                    cursor: "pointer", userSelect: "none",
                  }}
                >
                  <span style={{ fontSize: 11.5, fontWeight: 700, color: T.purple }}>
                    已并入本案（{totalMergedCount} 件）
                  </span>
                  <span style={{ fontSize: 11, fontWeight: 600, color: T.textSub }}>
                    {mergedExpanded ? "收起 ▴" : "展开 ▾"}
                  </span>
                </div>
                {mergedExpanded && (
                  <div style={{ padding: "0 8px 8px", display: "flex", flexDirection: "column", gap: 5 }}>
                    {mergedCases.map(mc => (
                      <div
                        key={mc.id}
                        style={{
                          display: "flex", alignItems: "center", gap: 8, padding: "5px 8px", borderRadius: 6,
                          backgroundColor: T.card, border: `1px solid ${T.border}`, fontSize: 11,
                        }}
                      >
                        <button
                          type="button"
                          onClick={() => setPreviewTarget({ kind: "case", rec: mc, canMerge: false })}
                          style={{
                            border: "none", background: "transparent", padding: 0, cursor: "pointer",
                            fontFamily: T.mono, fontWeight: 700, color: T.primary, textDecoration: "underline",
                          }}
                        >
                          #{mc.id}
                        </button>
                        <span style={{ fontSize: 10, padding: "0 5px", borderRadius: 4, backgroundColor: withAlpha(T.purple, 0.12), color: T.purple, fontWeight: 700 }}>
                          案件
                        </span>
                        <span style={{ flex: 1, minWidth: 0, color: T.textSub, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                          {mc.type.minor} · {mc.locationDesc}
                        </span>
                        {can(t, meId, "accept:dispatch") && (
                          <button
                            type="button"
                            onClick={() => {
                              const r = act.unmergeFromCase(c.id, "case", mc.id)
                              setMergeMsg({ ok: r.ok, text: r.ok ? `已撤销 #${mc.id} 的并入，恢复至待受理池。` : (r.reason ?? "撤销失败") })
                            }}
                            style={{
                              padding: "2px 8px", borderRadius: 5, border: `1px solid ${withAlpha(T.amber, 0.4)}`,
                              backgroundColor: "transparent", color: T.amber, fontSize: 10.5, fontWeight: 700, cursor: "pointer", flexShrink: 0,
                            }}
                          >
                            撤销并入
                          </button>
                        )}
                      </div>
                    ))}
                    {mergedClues.map(mcl => (
                      <div
                        key={mcl.id}
                        style={{
                          display: "flex", alignItems: "center", gap: 8, padding: "5px 8px", borderRadius: 6,
                          backgroundColor: T.card, border: `1px solid ${T.border}`, fontSize: 11,
                        }}
                      >
                        <button
                          type="button"
                          onClick={() => setPreviewTarget({ kind: "clue", rec: mcl })}
                          style={{
                            border: "none", background: "transparent", padding: 0, cursor: "pointer",
                            fontFamily: T.mono, fontWeight: 700, color: T.primary, textDecoration: "underline",
                          }}
                        >
                          #{mcl.id}
                        </button>
                        <span style={{ fontSize: 10, padding: "0 5px", borderRadius: 4, backgroundColor: withAlpha(T.accent, 0.12), color: T.accent, fontWeight: 700 }}>
                          线索
                        </span>
                        <span style={{ flex: 1, minWidth: 0, color: T.textSub, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                          {mcl.minor} · {mcl.locationDesc}
                        </span>
                        {can(t, meId, "accept:dispatch") && (
                          <button
                            type="button"
                            onClick={() => {
                              const r = act.unmergeFromCase(c.id, "clue", mcl.id)
                              setMergeMsg({ ok: r.ok, text: r.ok ? `已撤销线索 #${mcl.id} 的并入，恢复至待审核列表。` : (r.reason ?? "撤销失败") })
                            }}
                            style={{
                              padding: "2px 8px", borderRadius: 5, border: `1px solid ${withAlpha(T.amber, 0.4)}`,
                              backgroundColor: "transparent", color: T.amber, fontSize: 10.5, fontWeight: 700, cursor: "pointer", flexShrink: 0,
                            }}
                          >
                            撤销并入
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {totalSameCount === 0 ? (
              <div style={{ fontSize: 11.5, color: T.textMuted, padding: "10px 4px" }}>
                「{c.spatialUnit}」近 24 小时无其他在办同案或同点位待审线索。
              </div>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                {sameCases.map(s => {
                  const isSuspect = suspectSet.has(s.id)
                  const canMergeIntoCurrent = s.status === "PENDING_ACCEPT" || isSuspect
                  const canMergeCurrentIntoTarget = !canMergeIntoCurrent && s.status !== "ENDED"
                  const mergeDir: "into_current" | "current_into_target" | undefined = canMergeIntoCurrent
                    ? "into_current"
                    : canMergeCurrentIntoTarget
                      ? "current_into_target"
                      : undefined
                  return (
                    <div
                      key={s.id}
                      style={{
                        display: "flex", alignItems: "center", gap: 9, padding: "6px 8px", borderRadius: 8,
                        backgroundColor: isSuspect ? withAlpha(T.amber, 0.06) : T.card2,
                        border: `1px solid ${isSuspect ? withAlpha(T.amber, 0.30) : T.border}`,
                      }}
                    >
                      <img
                        src={assetUrl(s.sources[0]?.imgs[0] ?? eventImage(s.type.minor))}
                        alt=""
                        onError={handleImgError}
                        onClick={() => setPreviewTarget({ kind: "case", rec: s, canMerge: !!mergeDir, mergeDirection: mergeDir })}
                        title="点击查看详情"
                        style={{ width: 44, height: 32, borderRadius: 5, objectFit: "cover", flexShrink: 0, cursor: "pointer" }}
                      />
                      <div
                        onClick={() => setPreviewTarget({ kind: "case", rec: s, canMerge: !!mergeDir, mergeDirection: mergeDir })}
                        title="点击查看事件详情"
                        style={{ flex: 1, minWidth: 0, cursor: "pointer" }}
                      >
                        <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                          <span style={{ fontFamily: T.mono, fontSize: 11.5, fontWeight: 700, color: T.primary, textDecoration: "underline" }}>{s.id}</span>
                          {isSuspect && (
                            <span style={{ fontSize: 10, padding: "0 6px", borderRadius: 4, backgroundColor: withAlpha(T.amber, 0.14), color: T.amber, fontWeight: 700 }}>
                              Agent 疑似同案
                            </span>
                          )}
                          <span style={{ fontSize: 10, color: T.textMuted }}>{SUBSTAGE_LABEL[s.subStage]}</span>
                        </div>
                        <div style={{ fontSize: 11, color: T.textSub, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                          {s.type.minor} · {s.locationDesc}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setPreviewTarget({ kind: "case", rec: s, canMerge: !!mergeDir, mergeDirection: mergeDir })}
                        style={{ padding: "3px 8px", borderRadius: 5, border: `1px solid ${T.border}`, backgroundColor: T.card, color: T.textSub, fontSize: 11, fontWeight: 600, cursor: "pointer", flexShrink: 0 }}
                      >查看详情</button>
                      <button
                        type="button"
                        onClick={() => setCmpTarget({
                          kind: "case",
                          id: s.id,
                          title: s.id,
                          minor: s.type.minor,
                          stageLabel: SUBSTAGE_LABEL[s.subStage],
                          at: s.sources[0]?.at ?? s.createdAt,
                          locationDesc: s.locationDesc,
                          urls: s.sources[0]?.imgs ?? [],
                          canMerge: !!mergeDir,
                          mergeDirection: mergeDir,
                        })}
                        style={{ padding: "3px 9px", borderRadius: 5, border: `1px solid ${withAlpha(T.primary, 0.35)}`, backgroundColor: "transparent", color: T.primary, fontSize: 11, cursor: "pointer", flexShrink: 0 }}
                      >同屏比图</button>
                      {canMergeIntoCurrent && can(t, meId, "accept:dispatch") && (
                        <button
                          type="button"
                          onClick={() => doMergeCase(s.id)}
                          title="将此未立案重复件并入当前主案，当前主案继续派发"
                          style={{ padding: "3px 9px", borderRadius: 5, border: "none", backgroundColor: T.primary, color: "#fff", fontSize: 11, fontWeight: 700, cursor: "pointer", flexShrink: 0 }}
                        >并入本案</button>
                      )}
                      {canMergeCurrentIntoTarget && can(t, meId, "accept:dispatch") && (
                        <button
                          type="button"
                          onClick={() => doMergeCurrentInto(s.id)}
                          title="该案已在途办理中：将当前未立案的新单作为补充来源并入该主案，不重复派单"
                          style={{
                            padding: "3px 9px", borderRadius: 5,
                            border: `1px solid ${withAlpha(T.purple, 0.42)}`,
                            backgroundColor: withAlpha(T.purple, 0.08),
                            color: T.purple, fontSize: 11, fontWeight: 700, cursor: "pointer", flexShrink: 0,
                          }}
                        >本案并入该案</button>
                      )}
                    </div>
                  )
                })}
                {sameClues.map(cl => (
                  <div
                    key={cl.id}
                    style={{
                      display: "flex", alignItems: "center", gap: 9, padding: "6px 8px", borderRadius: 8,
                      backgroundColor: T.card2, border: `1px solid ${T.border}`,
                    }}
                  >
                    <img
                      src={assetUrl(cl.imgs[0] ?? eventImage(cl.minor))}
                      alt=""
                      onError={handleImgError}
                      onClick={() => setPreviewTarget({ kind: "clue", rec: cl })}
                      title="点击查看详情"
                      style={{ width: 44, height: 32, borderRadius: 5, objectFit: "cover", flexShrink: 0, cursor: "pointer" }}
                    />
                    <div
                      onClick={() => setPreviewTarget({ kind: "clue", rec: cl })}
                      title="点击查看线索详情"
                      style={{ flex: 1, minWidth: 0, cursor: "pointer" }}
                    >
                      <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                        <span style={{ fontFamily: T.mono, fontSize: 11.5, fontWeight: 700, color: T.primary, textDecoration: "underline" }}>{cl.id}</span>
                        <span style={{ fontSize: 10, padding: "0 6px", borderRadius: 4, backgroundColor: withAlpha(T.accent, 0.12), color: T.accent, fontWeight: 700 }}>待审线索</span>
                      </div>
                      <div style={{ fontSize: 11, color: T.textSub, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                        {cl.minor} · {cl.locationDesc}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setPreviewTarget({ kind: "clue", rec: cl })}
                      style={{ padding: "3px 8px", borderRadius: 5, border: `1px solid ${T.border}`, backgroundColor: T.card, color: T.textSub, fontSize: 11, fontWeight: 600, cursor: "pointer", flexShrink: 0 }}
                    >查看详情</button>
                    <button
                      type="button"
                      onClick={() => setCmpTarget({
                        kind: "clue",
                        id: cl.id,
                        title: cl.id,
                        minor: cl.minor,
                        stageLabel: "待审线索",
                        at: cl.at,
                        locationDesc: cl.locationDesc,
                        urls: cl.imgs,
                        canMerge: true,
                      })}
                      style={{ padding: "3px 9px", borderRadius: 5, border: `1px solid ${withAlpha(T.primary, 0.35)}`, backgroundColor: "transparent", color: T.primary, fontSize: 11, cursor: "pointer", flexShrink: 0 }}
                    >同屏比图</button>
                    {can(t, meId, "accept:dispatch") && (
                      <button
                        type="button"
                        onClick={() => doMergeClue(cl.id)}
                        style={{ padding: "3px 9px", borderRadius: 5, border: "none", backgroundColor: T.primary, color: "#fff", fontSize: 11, fontWeight: 700, cursor: "pointer", flexShrink: 0 }}
                      >并入主案</button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>

        {/* ═══════════════ 右栏：回流黄条(按需) + Agent 建议 + 责任单位&承接岗位规则确认 + 裁定 ═══════════════ */}
        <Card style={{ display: "flex", flexDirection: "column", overflowY: "auto", padding: 14, gap: 10, minHeight: 0 }}>
          {/* 仅当存在退回/复核/作废驳回前情时，展示高优回流说明卡！ */}
          {actionableReturnNotice && (
            <div
              style={{
                padding: "9px 11px", borderRadius: 9,
                backgroundColor: withAlpha(T.amber, 0.08), border: `1px solid ${withAlpha(T.amber, 0.35)}`,
                fontSize: 11.5, lineHeight: 1.55,
              }}
            >
              <div style={{ display: "flex", justifyContent: "space-between", fontWeight: 800, color: T.amber }}>
                <span>↩ {actionableReturnNotice.title}（{actionableReturnNotice.actor}）</span>
                <span style={{ fontFamily: T.mono, fontSize: 10.5 }}>{fmtTime(actionableReturnNotice.at)}</span>
              </div>
              <div style={{ color: T.text, marginTop: 3 }}>{actionableReturnNotice.detail}</div>
            </div>
          )}

          {/* 1. Agent 立案建议卡 */}
          <AgentJudgment
            title="Agent 立案建议"
            suggestion={
              defaultOrgObj
                ? `建议确认立案，派发至「${defaultOrgObj.name}」（${isLocalLoopPath(m.path) ? "快速办理" : "标准流转"}）`
                : "建议核实现场情况后，人工指定责任单位立案派发"
            }
            basis={[
              {
                text:
                  spatialTierOf(t.meta) === "grid"
                    ? `AI 预填要素：${effectiveType.major}/${updMinor} · ${updLevel} · ${c.spatialUnit}${c.gridName ? ` (${c.gridName})` : ""}`
                    : spatialTierOf(t.meta) === "subarea"
                      ? `AI 预填要素：${effectiveType.major}/${updMinor} · ${updLevel} · 所属${t.meta.unitTerm ?? "街道"}：${c.spatialUnit}`
                      : `AI 预填要素：${effectiveType.major}/${updMinor} · ${updLevel}${c.camera ? ` · 采集设备：${c.camera}` : ""}`,
              },
              { text: m.ruleSummary, warn: m.status !== "MATCHED" },
              { text: `处置时限账本：${sla.label}` },
            ]}
          />

          {/* 2. 办理动作分支 */}
          {c.subStage === "ACCEPT_DUTY_REVIEW" ? (
            can(t, meId, "accept:review") ? (
              <div style={{ display: "flex", flexDirection: "column", gap: 10, marginTop: 4 }}>
                <div style={{ padding: 12, border: `1px solid ${withAlpha(T.amber, 0.30)}`, borderRadius: 8, backgroundColor: withAlpha(T.amber, 0.06) }}>
                  <div style={{ fontSize: 12, fontWeight: 700, color: T.amber, marginBottom: 4 }}>待值班长复核</div>
                  <div style={{ fontSize: 11.5, color: T.textSub, lineHeight: 1.6 }}>
                    受理坐席提请复核权属或立案口径。裁定后将定向回流原受理人名下（免重复认领）。
                  </div>
                </div>
                <textarea
                  value={dutyDecideNote}
                  onChange={e => setDutyDecideNote(e.target.value)}
                  placeholder="填写值班长复核指导意见（退回修改时必填）…"
                  rows={3}
                  style={areaStyle}
                />
                <button
                  type="button"
                  style={solidBtn(T.primary, true)}
                  onClick={() => {
                    const n = dutyDecideNote.trim()
                    setDutyDecideNote("")
                    act.dutyDecide(c.id, true, n)
                    onActionDone?.(`案件 #${c.id} 复核通过，已定向回流原受理人`)
                  }}
                >
                  复核通过 · 回流原受理人派发
                </button>
                <button
                  type="button"
                  style={solidBtn(T.red, !!dutyDecideNote.trim())}
                  disabled={!dutyDecideNote.trim()}
                  onClick={() => {
                    const n = dutyDecideNote.trim()
                    setDutyDecideNote("")
                    act.dutyDecide(c.id, false, n)
                    onActionDone?.(`案件 #${c.id} 已附复核意见退回原受理人修改`)
                  }}
                >
                  退回修改意见
                </button>
              </div>
            ) : (
              <div style={{ padding: 12, borderRadius: 8, border: `1px solid ${T.border}`, backgroundColor: T.card2, fontSize: 12, color: T.textSub }}>
                本案正在等待值班长复核，复核完成后将自动回流原受理人列表。
              </div>
            )
          ) : (
            /* ── ACCEPT_HANDLING / 预览视图：一屏核改 + 责任单位→指定处置人两级级联 + 底部裁定 ── */
            <>
              {(c.subStage === "ACCEPT_POOL" || !can(t, meId, "accept:dispatch")) && (
                <div
                  style={{
                    padding: "9px 11px", borderRadius: 8,
                    border: `1px solid ${withAlpha(T.primary, 0.30)}`,
                    backgroundColor: withAlpha(T.primary, 0.06),
                    display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, flexWrap: "wrap",
                  }}
                >
                  <span style={{ fontSize: 11.5, color: T.textSub, lineHeight: 1.5 }}>
                    {c.subStage === "ACCEPT_POOL"
                      ? "本单当前在待受理池中（下方可直接预览两级派单设计）"
                      : "当前为管理员界面预览视图（可切换受理坐席实操派单）"}
                  </span>
                  {c.subStage === "ACCEPT_POOL" && can(t, meId, "accept:dispatch") ? (
                    <button
                      type="button"
                      onClick={() => act.claimAcceptBatch()}
                      style={{
                        padding: "4px 10px", borderRadius: 6, border: "none",
                        backgroundColor: T.primary, color: "#fff", fontSize: 11.5, fontWeight: 700, cursor: "pointer",
                      }}
                    >
                      🃏 领取待办实操
                    </button>
                  ) : !can(t, meId, "accept:dispatch") ? (
                    <button
                      type="button"
                      onClick={() => {
                        const acc = t.accounts.find(a => a.status === "启用" && can(t, a.id, "accept:dispatch"))
                        if (acc) act.switchWeb(acc.id)
                      }}
                      style={{
                        padding: "4px 10px", borderRadius: 6, border: "none",
                        backgroundColor: T.primary, color: "#fff", fontSize: 11.5, fontWeight: 700, cursor: "pointer",
                      }}
                    >
                      切至受理坐席实操 ›
                    </button>
                  ) : null}
                </div>
              )}
              <div
                style={{
                  padding: "11px 12px", borderRadius: 10, border: `1px solid ${T.border}`,
                  backgroundColor: T.card2, display: "flex", flexDirection: "column", gap: 9,
                }}
              >
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                  <span style={{ fontSize: 12, fontWeight: 800, color: T.text }}>立案信息与派发责任确认</span>
                  <span style={{ fontSize: 10.5, color: T.textMuted }}>Agent 已预填 · 可直接核改</span>
                </div>

                <div style={{ display: "grid", gridTemplateColumns: "1fr 108px", gap: 8 }}>
                  <div>
                    <div style={{ display: "flex", alignItems: "center", gap: 5, marginBottom: 4 }}>
                      <span style={{ fontSize: 11, fontWeight: 600, color: T.textSub }}>事件类型（大类·小类）</span>
                      <span style={{ fontSize: 9.5, padding: "0 5px", borderRadius: 4, backgroundColor: withAlpha(T.primary, 0.10), color: T.primary, fontWeight: 700 }}>
                        {updMinor !== c.type.minor ? "人工已改" : "AI预填"}
                      </span>
                    </div>
                    <Select
                      value={updMinor}
                      onChange={setUpdMinor}
                      options={t.stds.filter(x => x.status === "启用").map(x => ({ value: x.minor, label: `${x.major} · ${x.minor}` }))}
                      style={{ width: "100%" }}
                    />
                  </div>
                  <div>
                    <div style={{ display: "flex", alignItems: "center", gap: 5, marginBottom: 4 }}>
                      <span style={{ fontSize: 11, fontWeight: 600, color: T.textSub }}>严重程度</span>
                    </div>
                    <Select
                      value={updLevel}
                      onChange={(v: string) => setUpdLevel(v as CaseRec["level"])}
                      options={[
                        { value: "一般", label: "一般" },
                        { value: "较重", label: "较重" },
                        { value: "严重", label: "严重" },
                      ]}
                      style={{ width: "100%" }}
                    />
                  </div>
                </div>

                <div>
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 4 }}>
                    <span style={{ fontSize: 11, fontWeight: 600, color: T.textSub }}>
                      事件发生位置
                      {spatialTierOf(t.meta) === "grid"
                        ? `（${c.spatialUnit}${c.gridName ? ` · ${c.gridName}` : ""}）`
                        : spatialTierOf(t.meta) === "subarea"
                          ? `（相机绑定${t.meta.unitTerm ?? "街道"}：${c.spatialUnit}）`
                          : ""}
                    </span>
                    {c.hasCoords !== false && Boolean(updLoc?.trim()) && (
                      <button
                        type="button"
                        onClick={() => setMediaMode(mediaMode === "map" ? "photo" : "map")}
                        style={{ border: "none", background: "transparent", color: T.primary, fontSize: 11, fontWeight: 700, cursor: "pointer", padding: 0 }}
                      >
                        {mediaMode === "map" ? "切回现场照片" : "📍 查看地图"}
                      </button>
                    )}
                  </div>
                  <input value={updLoc} onChange={e => setUpdLoc(e.target.value)} style={inputStyle} />
                </div>

                {/* 派发责任单位 + 承接岗位/角色三级漏斗智能解析回显 */}
                <div>
                  <div style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 4 }}>
                    <span style={{ fontSize: 11, fontWeight: 600, color: T.textSub }}>派发责任单位</span>
                    <span
                      style={{
                        fontSize: 9.5, padding: "0 6px", borderRadius: 4, fontWeight: 700,
                        backgroundColor: !defaultOrg ? withAlpha(T.amber, 0.14) : orgId !== defaultOrg ? withAlpha(T.purple, 0.12) : withAlpha(T.green, 0.12),
                        color: !defaultOrg ? T.amber : orgId !== defaultOrg ? T.purple : T.green,
                      }}
                    >
                      {!defaultOrg ? "需人工指定" : orgId !== defaultOrg ? "人工改派" : "规则推荐"}
                    </span>
                  </div>
                  <Select
                    value={orgId}
                    onChange={setOrgId}
                    options={[
                      { value: "", label: "请选择责任单位…" },
                      ...orgs.map(o => ({ value: o.id, label: o.name })),
                    ]}
                    style={{ width: "100%" }}
                  />

                  {/* 第 2 级级联：指定处置人（选填） */}
                  {orgId && (
                    <div style={{ marginTop: 8, display: "flex", flexDirection: "column", gap: 6 }}>
                      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                        <span style={{ fontSize: 11.5, fontWeight: 700, color: T.text }}>
                          指定处置人 <span style={{ fontWeight: 500, color: T.textMuted }}>（选填）</span>
                        </span>
                        {unitPool.eligibleWorkers.length === 0 && unitPool.managers.length === 0 && (
                          <span style={{ fontSize: 10.5, fontWeight: 700, color: T.amber }}>
                            暂无启用人员
                          </span>
                        )}
                      </div>
                      <Select
                        value={selectedHandlerId}
                        onChange={setSelectedHandlerId}
                        options={[
                          {
                            value: "",
                            label: "不指定",
                          },
                          ...unitPool.eligibleWorkers.map(w => {
                            const wOrg = t.orgs.find(o => o.id === w.orgId)?.name ?? ""
                            return {
                              value: w.id,
                              label: `${w.name}${wOrg ? `（${wOrg}）` : ""}`,
                            }
                          }),
                        ]}
                        style={{ width: "100%" }}
                      />

                      {unitPool.mismatchWarning && (
                        <div
                          style={{
                            padding: "6px 9px", borderRadius: 7, fontSize: 11, lineHeight: 1.5,
                            backgroundColor: withAlpha(T.amber, 0.10), border: `1px solid ${withAlpha(T.amber, 0.35)}`, color: T.amber, fontWeight: 600,
                          }}
                        >
                          ⚠️ {unitPool.mismatchWarning}
                        </div>
                      )}
                    </div>
                  )}
                </div>

                <div>
                  <input
                    value={dispatchNote}
                    onChange={e => setDispatchNote(e.target.value)}
                    placeholder="派发批注 / 现场处置提示（选填）…"
                    style={{ ...inputStyle, height: 30, fontSize: 11.5 }}
                  />
                </div>
              </div>

              {/* 底部主操作与异常裁定区（含转值班长复核内联确认！） */}
              <div style={{ marginTop: "auto", display: "flex", flexDirection: "column", gap: 8 }}>
                {panel === "invalid" ? (
                  <div style={{ padding: 10, borderRadius: 8, border: `1px solid ${withAlpha(T.red, 0.3)}`, backgroundColor: withAlpha(T.red, 0.04), display: "flex", flexDirection: "column", gap: 7 }}>
                    <div style={{ fontSize: 11.5, fontWeight: 700, color: T.red }}>不予立案（归入档案·无效）</div>
                    <textarea value={invalidReason} onChange={e => setInvalidReason(e.target.value)} placeholder="请填写不予立案原因（必填），如误报、非治理职责问题…" rows={2} style={areaStyle} autoFocus />
                    <div style={{ display: "flex", gap: 8 }}>
                      <button
                        type="button"
                        style={{ ...solidBtn(T.red, !!invalidReason.trim()), flex: 1, padding: "8px 0" }}
                        disabled={!invalidReason.trim()}
                        onClick={() => {
                          const r = invalidReason.trim()
                          setPanel(null); setInvalidReason("")
                          act.acceptInvalid(c.id, r)
                          onActionDone?.(`案件 #${c.id} 已判不予立案并归档`)
                        }}
                      >确认不予立案</button>
                      <button type="button" style={{ ...ghostBtn(T.textMuted, T.border), width: 76 }} onClick={() => { setPanel(null); setInvalidReason("") }}>取消</button>
                    </div>
                  </div>
                ) : panel === "duty" ? (
                  <div style={{ padding: 10, borderRadius: 8, border: `1px solid ${withAlpha(T.primary, 0.32)}`, backgroundColor: withAlpha(T.primary, 0.05), display: "flex", flexDirection: "column", gap: 7 }}>
                    <div style={{ fontSize: 11.5, fontWeight: 700, color: T.primary }}>提请值班长复核（复核后将自动回流您的待办）</div>
                    <textarea
                      value={dutyAskNote}
                      onChange={e => setDutyAskNote(e.target.value)}
                      placeholder="请简述需值班长核定的问题（如：跨街道边界权属存疑，请值班长确认责任单位）…"
                      rows={2}
                      style={areaStyle}
                      autoFocus
                    />
                    <div style={{ display: "flex", gap: 8 }}>
                      <button
                        type="button"
                        style={{ ...solidBtn(T.primary, true), flex: 1, padding: "8px 0" }}
                        onClick={() => {
                          const n = dutyAskNote.trim()
                          setPanel(null); setDutyAskNote("")
                          act.acceptDutyReview(c.id, n || "跨部门/边界权属存疑，提请值班长复核")
                          onActionDone?.(`案件 #${c.id} 已移交「值班长复核」（复核完成后将自动回流您的列表）`)
                        }}
                      >
                        确认转交值班长复核
                      </button>
                      <button type="button" style={{ ...ghostBtn(T.textMuted, T.border), width: 76 }} onClick={() => { setPanel(null); setDutyAskNote("") }}>
                        取消
                      </button>
                    </div>
                  </div>
                ) : panel === "void" ? (
                  <VoidApplyForm
                    hint="发起作废申请后转入待作废审核池，由上级审核人裁定。"
                    submitLabel="提交作废申请"
                    accent="amber"
                    onSubmit={(r, mainNo) => {
                      setPanel(null)
                      act.acceptVoidApply(c.id, r, mainNo)
                      onActionDone?.(`案件 #${c.id} 已提交作废申请`)
                    }}
                    onCancel={() => setPanel(null)}
                  />
                ) : panel === "natural" ? (
                  <div style={{ padding: 10, borderRadius: 8, border: `1px solid ${withAlpha(T.green, 0.3)}`, backgroundColor: withAlpha(T.green, 0.04), display: "flex", flexDirection: "column", gap: 7 }}>
                    <div style={{ fontSize: 11.5, fontWeight: 700, color: T.green }}>自然消散结案（现场问题已自行消除）</div>
                    <textarea value={naturalReason} onChange={e => setNaturalReason(e.target.value)} placeholder="请填写自然消散核实说明（必填）…" rows={2} style={areaStyle} autoFocus />
                    <div style={{ display: "flex", gap: 8 }}>
                      <button
                        type="button"
                        style={{ ...solidBtn(T.green, !!naturalReason.trim()), flex: 1, padding: "8px 0" }}
                        disabled={!naturalReason.trim()}
                        onClick={() => {
                          const r = naturalReason.trim()
                          setPanel(null); setNaturalReason("")
                          act.naturalClose(c.id, r)
                          onActionDone?.(`案件 #${c.id} 已确认自然消散结案`)
                        }}
                      >确认自然消散结案</button>
                      <button type="button" style={{ ...ghostBtn(T.textMuted, T.border), width: 76 }} onClick={() => { setPanel(null); setNaturalReason("") }}>取消</button>
                    </div>
                  </div>
                ) : (
                  <>
                    <button
                      type="button"
                      style={solidBtn(T.primary, !!orgId && unitPool.totalEnabledInSubtree > 0 && c.subStage === "ACCEPT_HANDLING" && can(t, meId, "accept:dispatch"))}
                      disabled={!orgId || unitPool.totalEnabledInSubtree === 0 || c.subStage !== "ACCEPT_HANDLING" || !can(t, meId, "accept:dispatch")}
                      onClick={handleConfirmDispatch}
                    >
                      ✓ 确认立案并派发（推送至治理 App 处置）
                    </button>
                    {c.specialTask && (
                      <button
                        type="button"
                        style={solidBtn(T.green, true)}
                        onClick={() => {
                          act.acceptSpecialNoIssue(c.id)
                          onActionDone?.(`专项案件 #${c.id} 已确认无问题归档`)
                        }}
                      >
                        专项核查无问题（直接归档）
                      </button>
                    )}
                    <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 7 }}>
                      <button type="button" style={subActionBtn(T.green)} onClick={() => setPanel("natural")}>自然消散结案</button>
                      <button type="button" style={subActionBtn(T.red)} onClick={() => setPanel("invalid")}>不予立案</button>
                      <button type="button" style={subActionBtn(T.amber)} onClick={() => setPanel("void")}>申请作废</button>
                      {Boolean(mainWf?.enableDutyReview) && tenantHasAction(t, "accept:review") && (
                        <button type="button" style={subActionBtn(T.primary)} onClick={() => setPanel("duty")}>转值班长复核</button>
                      )}
                    </div>
                  </>
                )}
              </div>
            </>
          )}
        </Card>
      </div>

      {/* 疑似重复事件详情预览浮层 */}
      {previewTarget && (
        <div
          onClick={() => setPreviewTarget(null)}
          style={{
            position: "fixed", inset: 0, zIndex: 9991, backgroundColor: "rgba(15,23,42,0.52)",
            backdropFilter: "blur(3px)", display: "flex", alignItems: "center", justifyContent: "center", padding: 24,
          }}
        >
          <div
            onClick={e => e.stopPropagation()}
            style={{
              width: 600, maxWidth: "95vw", maxHeight: "88vh", overflowY: "auto",
              backgroundColor: T.panelSolid, border: `1px solid ${T.border}`, borderRadius: 14,
              boxShadow: T.shadowLg, padding: 18, display: "flex", flexDirection: "column", gap: 12,
            }}
          >
            {(() => {
              const isCase = previewTarget.kind === "case"
              const recCase = isCase ? previewTarget.rec : null
              const recClue = !isCase ? previewTarget.rec : null
              const itemId = isCase ? recCase!.id : recClue!.id
              const typeText = isCase ? `${recCase!.type.major} · ${recCase!.type.minor}` : `${recClue!.major} · ${recClue!.minor}`
              const minorName = isCase ? recCase!.type.minor : recClue!.minor
              const levelText = isCase ? recCase!.level : "待核定"
              const stageText = isCase
                ? (recCase!.mergedInto ? `已并入 #${recCase!.mergedInto}` : SUBSTAGE_LABEL[recCase!.subStage])
                : (recClue!.mergedInto ? `已并入 #${recClue!.mergedInto}` : recClue!.status)
              const foundAt = isCase ? (recCase!.sources[0]?.at ?? recCase!.createdAt) : recClue!.at
              const locText = isCase ? `${recCase!.spatialUnit} · ${recCase!.locationDesc}` : `${recClue!.spatialUnit} · ${recClue!.locationDesc}`
              const orgText = isCase ? (recCase!.orgId ? orgName(t, recCase!.orgId) : "暂未派发") : "线索待分派"
              const remarkText = isCase
                ? (recCase!.sources[0]?.desc || recCase!.ruleNote || "暂无补充备注")
                : (recClue!.aiHint || "暂无补充备注")
              const imgs = isCase ? (recCase!.sources[0]?.imgs ?? []) : recClue!.imgs
              const coverImg = imgs[0] ?? eventImage(minorName)
              const isAlreadyMerged = isCase ? !!recCase!.mergedInto : !!recClue!.mergedInto
              const canMergeNow = !isAlreadyMerged && can(t, meId, "accept:dispatch") && (isCase ? previewTarget.canMerge : true)
              const mergeDir = isCase ? previewTarget.mergeDirection : "into_current"

              return (
                <>
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                      <span style={{ fontSize: 14, fontWeight: 800, color: T.text }}>
                        {isCase ? "疑似重复案件详情" : "待审识别线索详情"}
                      </span>
                      <span style={{ fontFamily: T.mono, fontSize: 12.5, fontWeight: 800, color: T.primary }}>#{itemId}</span>
                      {isCase && recCase && (
                        <span style={{ fontSize: 10.5, padding: "1px 7px", borderRadius: 5, backgroundColor: LEVEL_STYLE[recCase.level].bg, color: LEVEL_STYLE[recCase.level].fg, fontWeight: 700 }}>
                          {recCase.level}
                        </span>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => setPreviewTarget(null)}
                      style={{ border: "none", background: "transparent", fontSize: 18, color: T.textMuted, cursor: "pointer", lineHeight: 1 }}
                    >
                      ×
                    </button>
                  </div>

                  <div
                    style={{
                      height: 220, borderRadius: 10, overflow: "hidden",
                      border: `1px solid ${T.border}`, backgroundColor: "#0f172a", position: "relative",
                    }}
                  >
                    <img
                      src={assetUrl(coverImg)}
                      alt={minorName}
                      onError={handleImgError}
                      style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }}
                    />
                    <span
                      style={{
                        position: "absolute", right: 10, bottom: 10, padding: "3px 9px", borderRadius: 999,
                        backgroundColor: "rgba(15,23,42,0.72)", color: "#fff", fontSize: 10.5, fontFamily: T.mono,
                      }}
                    >
                      现场影像 · {fmtTime(foundAt)}
                    </span>
                  </div>

                  <div
                    style={{
                      display: "grid", gridTemplateColumns: "1fr 1fr", gap: "8px 14px",
                      padding: "10px 12px", borderRadius: 10, backgroundColor: T.card2, border: `1px solid ${T.border}`,
                      fontSize: 11.5, lineHeight: 1.5,
                    }}
                  >
                    <div><span style={{ color: T.textMuted }}>案号/编号：</span><b style={{ fontFamily: T.mono, color: T.text }}>#{itemId}</b></div>
                    <div><span style={{ color: T.textMuted }}>事件类型：</span><b style={{ color: T.text }}>{typeText}</b></div>
                    <div><span style={{ color: T.textMuted }}>严重等级：</span><span style={{ color: T.text, fontWeight: 600 }}>{levelText}</span></div>
                    <div><span style={{ color: T.textMuted }}>当前状态：</span><span style={{ color: T.primary, fontWeight: 700 }}>{stageText}</span></div>
                    <div><span style={{ color: T.textMuted }}>发现时间：</span><span style={{ color: T.text }}>{fmtTime(foundAt)}</span></div>
                    <div><span style={{ color: T.textMuted }}>责任单位：</span><span style={{ color: T.text }}>{orgText}</span></div>
                    <div style={{ gridColumn: "1 / -1" }}><span style={{ color: T.textMuted }}>发生位置：</span><span style={{ color: T.text }}>{locText}</span></div>
                    <div style={{ gridColumn: "1 / -1" }}><span style={{ color: T.textMuted }}>备注说明：</span><span style={{ color: T.textSub }}>{remarkText}</span></div>
                  </div>

                  <div style={{ display: "flex", alignItems: "center", justifyContent: "flex-end", gap: 8, paddingTop: 4, borderTop: `1px solid ${T.border}` }}>
                    <button
                      type="button"
                      onClick={() => {
                        setPreviewTarget(null)
                        setCmpTarget({
                          kind: previewTarget.kind,
                          id: itemId,
                          title: itemId,
                          minor: minorName,
                          stageLabel: stageText,
                          at: foundAt,
                          locationDesc: isCase ? recCase!.locationDesc : recClue!.locationDesc,
                          urls: imgs,
                          canMerge: canMergeNow,
                          mergeDirection: mergeDir,
                        })
                      }}
                      style={{
                        padding: "6px 12px", borderRadius: 7, border: `1px solid ${withAlpha(T.primary, 0.35)}`,
                        backgroundColor: "transparent", color: T.primary, fontSize: 12, fontWeight: 700, cursor: "pointer",
                      }}
                    >
                      同屏比图
                    </button>
                    {canMergeNow && (
                      <button
                        type="button"
                        onClick={() => {
                          if (isCase && mergeDir === "current_into_target") {
                            setPreviewTarget(null)
                            doMergeCurrentInto(itemId)
                          } else {
                            if (isCase) doMergeCase(itemId)
                            else doMergeClue(itemId)
                            setPreviewTarget(null)
                          }
                        }}
                        style={{
                          padding: "6px 14px", borderRadius: 7,
                          border: mergeDir === "current_into_target" ? `1px solid ${withAlpha(T.purple, 0.42)}` : "none",
                          backgroundColor: mergeDir === "current_into_target" ? withAlpha(T.purple, 0.10) : T.primary,
                          color: mergeDir === "current_into_target" ? T.purple : "#fff",
                          fontSize: 12, fontWeight: 700, cursor: "pointer",
                        }}
                      >
                        {mergeDir === "current_into_target" ? "本案并入该案" : "并入本案"}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setPreviewTarget(null)}
                      style={{
                        padding: "6px 14px", borderRadius: 7, border: `1px solid ${T.border}`,
                        backgroundColor: T.card, color: T.textSub, fontSize: 12, fontWeight: 600, cursor: "pointer",
                      }}
                    >
                      关闭
                    </button>
                  </div>
                </>
              )
            })()}
          </div>
        </div>
      )}

      {/* 同屏比图浮层 */}
      {cmpTarget && (
        <div
          onClick={() => setCmpTarget(null)}
          style={{ position: "fixed", inset: 0, zIndex: 9992, backgroundColor: "rgba(15,23,42,0.58)", backdropFilter: "blur(3px)", display: "flex", alignItems: "center", justifyContent: "center", padding: 24 }}
        >
          <div
            onClick={e => e.stopPropagation()}
            style={{
              width: 900, maxWidth: "95vw", maxHeight: "90vh", overflowY: "auto",
              backgroundColor: T.panelSolid, border: `1px solid ${T.border}`, borderRadius: 14,
              boxShadow: T.shadowLg, padding: 18, display: "flex", flexDirection: "column",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 12 }}>
              <span style={{ fontSize: 14, fontWeight: 800, color: T.text }}>同屏比图核对</span>
              <button type="button" onClick={() => setCmpTarget(null)} style={{ border: "none", background: "transparent", fontSize: 18, color: T.textMuted, cursor: "pointer" }}>×</button>
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 14 }}>
              <div style={{ minWidth: 0, display: "flex", flexDirection: "column", gap: 8 }}>
                <div style={{ fontSize: 12.5, fontWeight: 800, color: T.primary }}>
                  本案 #{c.id} · {updMinor}
                </div>
                <div
                  style={{
                    height: 260, borderRadius: 10, overflow: "hidden",
                    border: `1px solid ${T.border}`, backgroundColor: "#0f172a",
                  }}
                >
                  <img
                    src={assetUrl(occurUrls[0] ?? duringImg)}
                    alt={updMinor}
                    onError={handleImgError}
                    style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }}
                  />
                </div>
                <div
                  style={{
                    padding: "7px 10px", borderRadius: 8, backgroundColor: T.card2, border: `1px solid ${T.border}`,
                    fontSize: 11, color: T.textSub, lineHeight: 1.55,
                  }}
                >
                  {fmtTime(occur?.at ?? c.createdAt)} · {SUBSTAGE_LABEL[c.subStage]} · {updLoc}
                </div>
              </div>
              <div style={{ minWidth: 0, display: "flex", flexDirection: "column", gap: 8 }}>
                <div style={{ fontSize: 12.5, fontWeight: 800, color: T.amber }}>
                  比对单 #{cmpTarget.title} · {cmpTarget.minor}
                </div>
                <div
                  style={{
                    height: 260, borderRadius: 10, overflow: "hidden",
                    border: `1px solid ${T.border}`, backgroundColor: "#0f172a",
                  }}
                >
                  <img
                    src={assetUrl(cmpTarget.urls[0] ?? eventImage(cmpTarget.minor))}
                    alt={cmpTarget.minor}
                    onError={handleImgError}
                    style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }}
                  />
                </div>
                <div
                  style={{
                    padding: "7px 10px", borderRadius: 8, backgroundColor: T.card2, border: `1px solid ${T.border}`,
                    fontSize: 11, color: T.textSub, lineHeight: 1.55,
                  }}
                >
                  {fmtTime(cmpTarget.at)} · {cmpTarget.stageLabel} · {cmpTarget.locationDesc}
                </div>
              </div>
            </div>
            <div
              style={{
                marginTop: 14, paddingTop: 12, borderTop: `1px solid ${T.border}`,
                display: "flex", alignItems: "center", justifyContent: "flex-end", gap: 8,
              }}
            >
              {cmpTarget.canMerge && can(t, meId, "accept:dispatch") && (
                <button
                  type="button"
                  onClick={() => {
                    if (cmpTarget.kind === "case" && cmpTarget.mergeDirection === "current_into_target") {
                      const targetId = cmpTarget.id
                      setCmpTarget(null)
                      doMergeCurrentInto(targetId)
                    } else {
                      if (cmpTarget.kind === "case") doMergeCase(cmpTarget.id)
                      else doMergeClue(cmpTarget.id)
                      setCmpTarget(null)
                    }
                  }}
                  style={{
                    padding: "7px 16px", borderRadius: 7,
                    border: cmpTarget.mergeDirection === "current_into_target" ? `1px solid ${withAlpha(T.purple, 0.42)}` : "none",
                    backgroundColor: cmpTarget.mergeDirection === "current_into_target" ? withAlpha(T.purple, 0.10) : T.primary,
                    color: cmpTarget.mergeDirection === "current_into_target" ? T.purple : "#fff",
                    fontSize: 12, fontWeight: 700, cursor: "pointer",
                  }}
                >
                  {cmpTarget.mergeDirection === "current_into_target" ? "本案并入该案" : "并入本案"}
                </button>
              )}
              <button
                type="button"
                onClick={() => setCmpTarget(null)}
                style={{
                  padding: "7px 16px", borderRadius: 7, border: `1px solid ${T.border}`,
                  backgroundColor: T.card, color: T.textSub, fontSize: 12, fontWeight: 600, cursor: "pointer",
                }}
              >
                关闭
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

// V2.0 待受理一屏办理详情页（1440×900 零冗余双栏）
// - 左栏：现场影像（发生前 / 发生中 / 当前相机）与多租户兼容位置地图一键切换 + 立案标准提示 + 同案核对/流转留痕折叠页签
// - 右栏：Agent 立案建议 + Agent 预填信息一屏核改（类型/严重程度/位置/承办单位联动岗位） + 底部裁定按钮一并落库
import { useEffect, useMemo, useState, type CSSProperties } from "react"
import type { CaseRec } from "../types"
import { useV20 } from "../store"
import { matchDispatchRule } from "../matching"
import {
  T, withAlpha, Card, ImageGallery, AgentJudgment, eventImage,
} from "../native"
import { fmtTime, assetUrl, handleImgError, Select } from "../ui"
import {
  SUBSTAGE_LABEL, slaStatus, handlerLabel, can, tenantHasAction, isLocalLoopPath,
} from "./shared"
import VoidApplyForm from "./VoidApplyForm"
import CaseLocationMap, { DetailQueueStrip } from "./CaseLocationMap"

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

interface TraceRow { key: string; at: number; color: string; actor: string; action: string; detail?: string }

function traceRowsOf(c: CaseRec): TraceRow[] {
  const rows: TraceRow[] = []
  c.sources.forEach((s, i) => {
    rows.push({
      key: `src-${i}`, at: s.at, color: T.primary,
      actor: s.reporter || s.source,
      action: i === 0 ? `${s.source}上报 · 接入待受理` : "同案并入来源凭证",
      detail: `源单号 ${s.sourceNo}${s.desc ? ` · ${s.desc}` : ""}`,
    })
  })
  for (const e of c.timeline) {
    rows.push({ key: e.id, at: e.at, color: T.green, actor: e.actorName, action: e.action, detail: e.detail })
  }
  return rows.sort((a, b) => b.at - a.at)
}

type MediaMode = "photo" | "map"
type SceneStage = "before" | "during" | "live"
type BottomTab = "same" | "trace"

export default function AcceptDetail({
  c,
  onBack,
  queueIds,
  onSelectCase,
}: {
  c: CaseRec
  onBack: () => void
  queueIds?: string[]
  onSelectCase?: (id: string) => void
}) {
  const { t, me, act } = useV20()
  const meId = me?.id

  const [, setTick] = useState(0)
  useEffect(() => {
    const id = window.setInterval(() => setTick(x => (x + 1) % 10000), 1000)
    return () => window.clearInterval(id)
  }, [])

  /* ── 预填核改状态（随立案派发一并落库） ── */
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

  /* 动态派发规则演算（当受理员调整事件小类时，实时重算推荐承办单位！） */
  const m = useMemo(
    () => matchDispatchRule(t, c.source, effectiveType, c.spatialUnit),
    [t, c.source, effectiveType, c.spatialUnit],
  )

  const orgs = useMemo(() => {
    const out: { id: string; name: string; post: string }[] = []
    const seen = new Set<string>()
    for (const o of t.orgs) {
      const posts = t.posts.filter(p => p.orgId === o.id)
      const firstExec = posts.find(p => t.roles.find(r => r.id === p.roleId)?.actions.includes("dispose:execute"))
      if (firstExec && !seen.has(o.id)) { seen.add(o.id); out.push({ id: o.id, name: o.name, post: firstExec.name }) }
    }
    return out
  }, [t])

  const defaultOrg = m.status === "MATCHED" && m.org !== "manual" ? m.org : ""
  const [orgId, setOrgId] = useState(defaultOrg)

  // 当推荐单位随事件类型变化且用户尚未手动偏离时同步更新
  useEffect(() => {
    setOrgId(defaultOrg)
  }, [defaultOrg])

  /* 左栏视图模式与子状态 */
  const [mediaMode, setMediaMode] = useState<MediaMode>("photo")
  const [sceneStage, setSceneStage] = useState<SceneStage>("during")
  const [bottomTab, setBottomTab] = useState<BottomTab>("same")
  const [panel, setPanel] = useState<null | "invalid" | "void" | "natural">(null)
  const [invalidReason, setInvalidReason] = useState("")
  const [naturalReason, setNaturalReason] = useState("")
  const [dutyNote, setDutyNote] = useState("")

  /* 同案核对 / 同屏比图 / 线索并入 */
  const [cmpQ, setCmpQ] = useState("")
  const [cmpTarget, setCmpTarget] = useState<null | { title: string; sub: string; urls: string[]; minor: string }>(null)
  const [mergeMsg, setMergeMsg] = useState<null | { ok: boolean; text: string }>(null)

  useEffect(() => {
    setUpdMinor(c.type.minor)
    setUpdLevel(c.level)
    setUpdLoc(c.locationDesc)
    setDispatchNote("")
    setPanel(null); setInvalidReason(""); setNaturalReason(""); setDutyNote("")
    setMediaMode("photo"); setSceneStage("during")
    setCmpQ(""); setCmpTarget(null); setMergeMsg(null)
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

  /* 疑似同案候选（同空间单元近 24h 在途案件及待审线索） */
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
  const suspectSet = new Set(c.suspectIds ?? [])

  const sla = slaStatus(t, c)
  const trace = traceRowsOf(c)

  const handleConfirmDispatch = () => {
    if (!orgId) return
    act.dispatchCase(c.id, orgId, {
      level: updLevel,
      locationDesc: updLoc,
      minor: updMinor,
      note: dispatchNote.trim() || undefined,
    })
  }

  return (
    <div style={{ flex: 1, display: "flex", flexDirection: "column", overflow: "hidden", backgroundColor: T.bg, minHeight: 0 }}>
      {/* ① 紧凑顶栏：案号 + 状态 + 认领保护倒计时 + 批次队列切换 */}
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
          onRelease={
            c.subStage === "ACCEPT_HANDLING" && c.acceptorId === meId && !c.isReflow
              ? () => { act.acceptCancelClaim(c.id); onBack() }
              : undefined
          }
        />
      </div>

      {/* ② 一屏双栏主体：左栏证据与地图（1fr） + 右栏 Agent 建议与核改派发（404px） */}
      <div
        style={{
          flex: 1, display: "grid", gridTemplateColumns: "minmax(0, 1fr) 404px",
          maxWidth: 1380, margin: "0 auto", width: "100%",
          overflow: "hidden", gap: 12, padding: 12, minHeight: 0,
        }}
      >
        {/* ═══════════════ 左栏：现场影像/位置地图 + 同案核对/留痕 ═══════════════ */}
        <div style={{ overflowY: "auto", display: "flex", flexDirection: "column", gap: 10, minHeight: 0, paddingRight: 2 }}>
          <Card style={{ padding: 12, flexShrink: 0 }}>
            {/* 媒体切换头 */}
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
                <button
                  type="button"
                  onClick={() => setMediaMode("map")}
                  style={{
                    padding: "4px 12px", borderRadius: 6, border: "none", fontSize: 12, fontWeight: 700, cursor: "pointer",
                    backgroundColor: mediaMode === "map" ? T.primary : "transparent",
                    color: mediaMode === "map" ? "#fff" : T.textSub,
                  }}
                >
                  📍 {t.meta.hasGridMap ? `网格定位地图（${c.gridName || "责任网格"}）` : `位置电子地图（${c.spatialUnit}）`}
                </button>
              </div>

              {/* QA 同款三态画面胶囊切换：发生前 | 发生中 | 当前相机 */}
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

            {/* 影像或地图画布 */}
            {mediaMode === "map" ? (
              <CaseLocationMap
                tenant={t}
                c={c}
                locationText={updLoc}
                selectedOrgName={selectedOrgObj?.name}
                height={292}
              />
            ) : activePhotoUrl ? (
              <div
                style={{
                  position: "relative", borderRadius: 10, overflow: "hidden",
                  border: `1px solid ${T.border}`, backgroundColor: "#0f172a", height: 292,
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
                {/* 右上角抓拍时间戳胶囊 */}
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

                {/* 发生中状态叠加 AI 红色目标识别框 */}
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

                {/* 左下角来源说明 + 右下角一键看地图 */}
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
                </div>
              </div>
            ) : (
              <div
                style={{
                  height: 292, borderRadius: 10, border: `1px dashed ${T.border}`, backgroundColor: T.card2,
                  display: "grid", placeItems: "center", textAlign: "center", padding: 20,
                }}
              >
                <div>
                  <div style={{ fontSize: 13, fontWeight: 700, color: T.textSub }}>本案为人工上报点位，无绑定监控相机实时流</div>
                  <div style={{ fontSize: 11.5, color: T.textMuted, marginTop: 6 }}>
                    请依据「发生中（抓拍）」现场照片核实，或点击「位置电子地图」核对所属辖区边界。
                  </div>
                </div>
              </div>
            )}

            {/* 立案标准条（QA 精华保留，压缩为单行紧凑条） */}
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

          {/* 左下紧凑双页签：人工同案核对 | 流转留痕 */}
          <Card style={{ padding: 12, flex: 1, display: "flex", flexDirection: "column", minHeight: 170 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 6, borderBottom: `1px solid ${T.border}`, paddingBottom: 8, marginBottom: 8 }}>
              <button
                type="button"
                onClick={() => setBottomTab("same")}
                style={{
                  padding: "4px 12px", borderRadius: 6, border: "none", fontSize: 12, fontWeight: 700, cursor: "pointer",
                  backgroundColor: bottomTab === "same" ? withAlpha(T.primary, 0.10) : "transparent",
                  color: bottomTab === "same" ? T.primary : T.textMuted,
                }}
              >
                人工同案核对（{totalSameCount}）
              </button>
              <button
                type="button"
                onClick={() => setBottomTab("trace")}
                style={{
                  padding: "4px 12px", borderRadius: 6, border: "none", fontSize: 12, fontWeight: 700, cursor: "pointer",
                  backgroundColor: bottomTab === "trace" ? withAlpha(T.primary, 0.10) : "transparent",
                  color: bottomTab === "trace" ? T.primary : T.textMuted,
                }}
              >
                流转留痕（{trace.length}）
              </button>
              {bottomTab === "same" && (
                <input
                  value={cmpQ}
                  onChange={e => setCmpQ(e.target.value)}
                  placeholder="筛选同片区案号/路名…"
                  style={{ ...inputStyle, height: 26, width: 170, marginLeft: "auto", fontSize: 11 }}
                />
              )}
            </div>

            {bottomTab === "same" ? (
              totalSameCount === 0 ? (
                <div style={{ fontSize: 11.5, color: T.textMuted, padding: "12px 4px" }}>
                  「{c.spatialUnit}」当前无其他在办同案或待审同点位线索。
                </div>
              ) : (
                <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                  {sameCases.map(s => {
                    const isSuspect = suspectSet.has(s.id)
                    const canMergeCase = s.status === "PENDING_ACCEPT" || isSuspect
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
                          style={{ width: 44, height: 32, borderRadius: 5, objectFit: "cover", flexShrink: 0 }}
                        />
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                            <span style={{ fontFamily: T.mono, fontSize: 11.5, fontWeight: 700, color: T.primary }}>{s.id}</span>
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
                          onClick={() => setCmpTarget({ title: s.id, sub: `${s.type.minor} · ${s.locationDesc}`, urls: s.sources[0]?.imgs ?? [], minor: s.type.minor })}
                          style={{ padding: "3px 9px", borderRadius: 5, border: `1px solid ${withAlpha(T.primary, 0.35)}`, backgroundColor: "transparent", color: T.primary, fontSize: 11, cursor: "pointer" }}
                        >同屏比图</button>
                        {canMergeCase && can(t, meId, "accept:dispatch") && (
                          <button
                            type="button"
                            onClick={() => {
                              act.mergeCase(c.id, s.id)
                              setMergeMsg({ ok: true, text: `已将重复件 ${s.id} 并入本主案，多源凭证已合并，总办件只计 1 件。` })
                            }}
                            style={{ padding: "3px 9px", borderRadius: 5, border: "none", backgroundColor: T.primary, color: "#fff", fontSize: 11, fontWeight: 700, cursor: "pointer" }}
                          >并入主案</button>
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
                        style={{ width: 44, height: 32, borderRadius: 5, objectFit: "cover", flexShrink: 0 }}
                      />
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                          <span style={{ fontFamily: T.mono, fontSize: 11.5, fontWeight: 700, color: T.primary }}>{cl.id}</span>
                          <span style={{ fontSize: 10, padding: "0 6px", borderRadius: 4, backgroundColor: withAlpha(T.accent, 0.12), color: T.accent, fontWeight: 700 }}>待审线索</span>
                        </div>
                        <div style={{ fontSize: 11, color: T.textSub, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                          {cl.minor} · {cl.locationDesc}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setCmpTarget({ title: cl.id, sub: `${cl.minor} · ${cl.locationDesc}`, urls: cl.imgs, minor: cl.minor })}
                        style={{ padding: "3px 9px", borderRadius: 5, border: `1px solid ${withAlpha(T.primary, 0.35)}`, backgroundColor: "transparent", color: T.primary, fontSize: 11, cursor: "pointer" }}
                      >同屏比图</button>
                      {can(t, meId, "accept:dispatch") && (
                        <button
                          type="button"
                          onClick={() => {
                            const r = act.mergeClueIntoCase(cl.id, c.id, "同片区人工核对并入主案")
                            setMergeMsg({ ok: r.ok, text: r.ok ? `线索 ${cl.id} 已并入本案来源凭证。` : (r.reason ?? "并入失败") })
                          }}
                          style={{ padding: "3px 9px", borderRadius: 5, border: "none", backgroundColor: T.primary, color: "#fff", fontSize: 11, fontWeight: 700, cursor: "pointer" }}
                        >并入主案</button>
                      )}
                    </div>
                  ))}
                  {mergeMsg && (
                    <div style={{ fontSize: 11, color: mergeMsg.ok ? T.green : T.amber, fontWeight: 600 }}>{mergeMsg.text}</div>
                  )}
                </div>
              )
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: 7 }}>
                {trace.map(r => (
                  <div key={r.key} style={{ display: "flex", alignItems: "baseline", gap: 8, fontSize: 11.5, padding: "5px 8px", borderRadius: 7, backgroundColor: T.card2 }}>
                    <span style={{ width: 6, height: 6, borderRadius: "50%", backgroundColor: r.color, flexShrink: 0 }} />
                    <span style={{ fontWeight: 700, color: T.text }}>{r.action}</span>
                    <span style={{ color: T.textMuted }}>· {r.actor}</span>
                    {r.detail && <span style={{ color: T.textSub, flex: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>— {r.detail}</span>}
                    <span style={{ fontFamily: T.mono, fontSize: 10.5, color: T.textMuted, marginLeft: "auto" }}>{fmtTime(r.at)}</span>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>

        {/* ═══════════════ 右栏：Agent 建议 + 预填核改 + 一屏裁定闭环 ═══════════════ */}
        <Card style={{ display: "flex", flexDirection: "column", overflowY: "auto", padding: 14, gap: 10, minHeight: 0 }}>
          {/* 1. Agent 立案建议卡 */}
          <AgentJudgment
            title="Agent 立案建议"
            suggestion={
              defaultOrgObj
                ? `建议确认立案，派发至「${defaultOrgObj.name}」（${isLocalLoopPath(m.path) ? "属地直派" : "标准流转"}）`
                : "建议核实现场情况后，人工指定承办单位立案派发"
            }
            basis={[
              { text: `AI 预填要素：${effectiveType.major}/${updMinor} · ${updLevel} · ${c.spatialUnit}${c.gridName ? ` (${c.gridName})` : ""}` },
              { text: m.ruleSummary, warn: m.status !== "MATCHED" },
              { text: `处置时限账本：${sla.label}` },
              ...(sameCases.some(x => suspectSet.has(x.id))
                ? [{ text: "发现同点位疑似重复上报单，建议在左下「同案核对」并入主案后再派发", warn: true }]
                : []),
            ]}
          />

          {/* 2. 办理动作分支 */}
          {c.subStage === "ACCEPT_DUTY_REVIEW" ? (
            can(t, meId, "accept:review") ? (
              <div style={{ display: "flex", flexDirection: "column", gap: 10, marginTop: 4 }}>
                <div style={{ padding: 12, border: `1px solid ${withAlpha(T.amber, 0.30)}`, borderRadius: 8, backgroundColor: withAlpha(T.amber, 0.06) }}>
                  <div style={{ fontSize: 12, fontWeight: 700, color: T.amber, marginBottom: 4 }}>待值班长复核</div>
                  <div style={{ fontSize: 11.5, color: T.textSub, lineHeight: 1.6 }}>
                    受理坐席提请值班长复核立案口径或跨部门职责归属。裁定后将定向回流原受理人名下（免重复认领）。
                  </div>
                </div>
                <textarea
                  value={dutyNote}
                  onChange={e => setDutyNote(e.target.value)}
                  placeholder="填写值班长复核意见（退回修改时必填）…"
                  rows={3}
                  style={areaStyle}
                />
                <button
                  type="button"
                  style={solidBtn(T.primary, true)}
                  onClick={() => { const n = dutyNote.trim(); setDutyNote(""); act.dutyDecide(c.id, true, n) }}
                >
                  复核通过 · 回流原受理人派发
                </button>
                <button
                  type="button"
                  style={solidBtn(T.red, !!dutyNote.trim())}
                  disabled={!dutyNote.trim()}
                  onClick={() => { const n = dutyNote.trim(); setDutyNote(""); act.dutyDecide(c.id, false, n) }}
                >
                  退回修改意见
                </button>
              </div>
            ) : (
              <div style={{ padding: 12, borderRadius: 8, border: `1px solid ${T.border}`, backgroundColor: T.card2, fontSize: 12, color: T.textSub }}>
                本案正在等待值班长复核，复核完成后将自动回流原受理人列表。
              </div>
            )
          ) : c.subStage === "ACCEPT_POOL" ? (
            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              <div style={{ padding: 12, borderRadius: 8, border: `1px solid ${T.border}`, backgroundColor: T.card2, fontSize: 12, color: T.textSub, lineHeight: 1.6 }}>
                本案当前在 Agent 待受理池中尚未认领。请先点击向 Agent 认领后再核定派发。
              </div>
              {can(t, meId, "accept:dispatch") && (
                <button type="button" style={solidBtn(T.primary, true)} onClick={() => act.claimAcceptBatch()}>
                  + 向 Agent 认领待办
                </button>
              )}
            </div>
          ) : !can(t, meId, "accept:dispatch") ? (
            <div style={{ padding: 12, borderRadius: 8, border: `1px solid ${T.border}`, backgroundColor: T.card2, fontSize: 12, color: T.textSub, lineHeight: 1.6 }}>
              当前环节由 {handlerLabel(t, c)} 办理，您的角色为只读查阅视图。
            </div>
          ) : (
            /* ── ACCEPT_HANDLING：一屏核改 + 底部派发/裁定 ── */
            <>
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

                <div style={{ display: "grid", gridTemplateColumns: "1fr 112px", gap: 8 }}>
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
                      onChange={v => setUpdLevel(v as CaseRec["level"])}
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
                    <span style={{ fontSize: 11, fontWeight: 600, color: T.textSub }}>事件发生位置</span>
                    <button
                      type="button"
                      onClick={() => setMediaMode(mediaMode === "map" ? "photo" : "map")}
                      style={{ border: "none", background: "transparent", color: T.primary, fontSize: 11, fontWeight: 700, cursor: "pointer", padding: 0 }}
                    >
                      {mediaMode === "map" ? "切回现场照片" : "📍 在地图核对落点"}
                    </button>
                  </div>
                  <input value={updLoc} onChange={e => setUpdLoc(e.target.value)} style={inputStyle} />
                </div>

                <div>
                  <div style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 4 }}>
                    <span style={{ fontSize: 11, fontWeight: 600, color: T.textSub }}>派发承办单位（自动联动处置岗）</span>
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
                      { value: "", label: "请选择承办单位…" },
                      ...orgs.map(o => ({ value: o.id, label: `${o.name}（承接：${o.post}）` })),
                    ]}
                    style={{ width: "100%" }}
                  />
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

              {/* 底部主操作与异常裁定区 */}
              <div style={{ marginTop: "auto", display: "flex", flexDirection: "column", gap: 8 }}>
                {panel === "invalid" ? (
                  <div style={{ padding: 10, borderRadius: 8, border: `1px solid ${withAlpha(T.red, 0.3)}`, backgroundColor: withAlpha(T.red, 0.04), display: "flex", flexDirection: "column", gap: 7 }}>
                    <div style={{ fontSize: 11.5, fontWeight: 700, color: T.red }}>不予立案（归入档案·无效）</div>
                    <textarea value={invalidReason} onChange={e => setInvalidReason(e.target.value)} placeholder="请填写不予立案原因（必填），如误报、非治理职责问题…" rows={2} style={areaStyle} autoFocus />
                    <div style={{ display: "flex", gap: 8 }}>
                      <button type="button" style={{ ...solidBtn(T.red, !!invalidReason.trim()), flex: 1, padding: "8px 0" }} disabled={!invalidReason.trim()}
                        onClick={() => { const r = invalidReason.trim(); setPanel(null); setInvalidReason(""); act.acceptInvalid(c.id, r) }}>确认不予立案</button>
                      <button type="button" style={{ ...ghostBtn(T.textMuted, T.border), width: 76 }} onClick={() => { setPanel(null); setInvalidReason("") }}>取消</button>
                    </div>
                  </div>
                ) : panel === "void" ? (
                  <VoidApplyForm
                    hint="发起作废申请后转入 Agent 待作废审核池，由上级审核人裁定。"
                    submitLabel="提交作废申请"
                    accent="amber"
                    onSubmit={(r, mainNo) => { setPanel(null); act.acceptVoidApply(c.id, r, mainNo) }}
                    onCancel={() => setPanel(null)}
                  />
                ) : panel === "natural" ? (
                  <div style={{ padding: 10, borderRadius: 8, border: `1px solid ${withAlpha(T.green, 0.3)}`, backgroundColor: withAlpha(T.green, 0.04), display: "flex", flexDirection: "column", gap: 7 }}>
                    <div style={{ fontSize: 11.5, fontWeight: 700, color: T.green }}>自然消散结案（现场问题已自行消除）</div>
                    <textarea value={naturalReason} onChange={e => setNaturalReason(e.target.value)} placeholder="请填写自然消散核实说明（必填）…" rows={2} style={areaStyle} autoFocus />
                    <div style={{ display: "flex", gap: 8 }}>
                      <button type="button" style={{ ...solidBtn(T.green, !!naturalReason.trim()), flex: 1, padding: "8px 0" }} disabled={!naturalReason.trim()}
                        onClick={() => { const r = naturalReason.trim(); setPanel(null); setNaturalReason(""); act.naturalClose(c.id, r) }}>确认自然消散结案</button>
                      <button type="button" style={{ ...ghostBtn(T.textMuted, T.border), width: 76 }} onClick={() => { setPanel(null); setNaturalReason("") }}>取消</button>
                    </div>
                  </div>
                ) : (
                  <>
                    <button
                      type="button"
                      style={solidBtn(T.primary, !!orgId)}
                      disabled={!orgId}
                      onClick={handleConfirmDispatch}
                    >
                      ✓ 确认立案并派发（推送至治理 App 处置）
                    </button>
                    {c.specialTask && (
                      <button type="button" style={solidBtn(T.green, true)} onClick={() => act.acceptSpecialNoIssue(c.id)}>
                        专项核查无问题（直接归档）
                      </button>
                    )}
                    <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 7 }}>
                      <button type="button" style={subActionBtn(T.green)} onClick={() => setPanel("natural")}>自然消散结案</button>
                      <button type="button" style={subActionBtn(T.red)} onClick={() => setPanel("invalid")}>不予立案</button>
                      <button type="button" style={subActionBtn(T.amber)} onClick={() => setPanel("void")}>申请作废</button>
                      {tenantHasAction(t, "accept:review") && (
                        <button type="button" style={subActionBtn(T.primary)} onClick={() => act.acceptDutyReview(c.id)}>转值班长复核</button>
                      )}
                    </div>
                  </>
                )}
              </div>
            </>
          )}
        </Card>
      </div>

      {/* 同屏比图浮层 */}
      {cmpTarget && (
        <div
          onClick={() => setCmpTarget(null)}
          style={{ position: "fixed", inset: 0, zIndex: 9992, backgroundColor: "rgba(15,23,42,0.58)", backdropFilter: "blur(3px)", display: "flex", alignItems: "center", justifyContent: "center", padding: 24 }}
        >
          <div
            onClick={e => e.stopPropagation()}
            style={{ width: 880, maxWidth: "95vw", backgroundColor: T.panelSolid, border: `1px solid ${T.border}`, borderRadius: 14, boxShadow: T.shadowLg, padding: 18 }}
          >
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 12 }}>
              <span style={{ fontSize: 14, fontWeight: 800, color: T.text }}>同屏比图核对</span>
              <button type="button" onClick={() => setCmpTarget(null)} style={{ border: "none", background: "transparent", fontSize: 18, color: T.textMuted, cursor: "pointer" }}>×</button>
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 14 }}>
              <div>
                <div style={{ fontSize: 12, fontWeight: 700, color: T.primary, marginBottom: 6 }}>本案 #{c.id} · {updLoc}</div>
                <ImageGallery urls={occurUrls.length ? occurUrls : [duringImg]} compact />
              </div>
              <div>
                <div style={{ fontSize: 12, fontWeight: 700, color: T.amber, marginBottom: 6 }}>比对单 #{cmpTarget.title} · {cmpTarget.sub}</div>
                <ImageGallery urls={cmpTarget.urls.length ? cmpTarget.urls : [eventImage(cmpTarget.minor)]} compact />
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

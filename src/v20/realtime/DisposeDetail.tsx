// V2.0 待处置在途详情页（方案 A：列表按钮「查看详情」· 移除冗余流转留痕 · 仅在退回重办/协同备注存在时结构化呈现）
import { useEffect, useMemo, useState, type CSSProperties } from "react"
import type { CaseRec } from "../types"
import { SUBSTAGE_LABEL, spatialTierOf } from "../types"
import { useV20 } from "../store"
import { fmtTime } from "../ui"
import { T, withAlpha, Card, SectionLabel, ImageGallery, eventImage } from "../native"
import {
  currentOpenMs, slaStatus, handlerLabel, roundsLabel, orgName, can,
  fmtDur, slaFor, isOrgWide, isLocalLoopPath,
} from "./shared"
import { resolveDynamicUnitPool } from "../matching"
import VoidApplyForm from "./VoidApplyForm"
import CaseLocationMap, { DetailQueueStrip } from "./CaseLocationMap"

const inputBox: CSSProperties = {
  width: "100%", boxSizing: "border-box", padding: "7px 10px", backgroundColor: T.card2,
  border: `1px solid ${T.border}`, borderRadius: 7, color: T.text, fontSize: 12,
  resize: "none", fontFamily: "inherit", outline: "none",
}
const solidBtn = (color: string): CSSProperties => ({
  width: "100%", padding: "10px 12px", borderRadius: 8, fontSize: 13, fontWeight: 700, textAlign: "center",
  border: "none", backgroundColor: color, color: "#fff", cursor: "pointer",
  boxShadow: `0 4px 14px ${withAlpha(color, 0.28)}`,
})
const ghostBtn = (color: string, disabled = false): CSSProperties => ({
  width: "100%", padding: "8px 10px", borderRadius: 7, fontSize: 12, fontWeight: 600, textAlign: "center",
  backgroundColor: "transparent", border: `1px solid ${withAlpha(color, 0.35)}`,
  color: disabled ? T.textMuted : color, cursor: disabled ? "not-allowed" : "pointer",
  opacity: disabled ? 0.65 : 1,
})
const pill = (color: string): CSSProperties => ({
  display: "inline-flex", alignItems: "center", fontSize: 10.5, fontWeight: 700,
  padding: "2px 8px", borderRadius: 5, color,
  backgroundColor: withAlpha(color, 0.10), border: `1px solid ${withAlpha(color, 0.28)}`,
})

export default function DisposeDetail({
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
  const { t, me, myRole, act } = useV20()
  const meId = me?.id
  const cur = t.cases.find(x => x.id === c.id) ?? c

  const [mediaMode, setMediaMode] = useState<"photo" | "map">("photo")
  const [coordNote, setCoordNote] = useState("")
  const [returnReason, setReturnReason] = useState("")
  const [returnOpen, setReturnOpen] = useState(false)
  const [printOpen, setPrintOpen] = useState(false)
  const [voidOpen, setVoidOpen] = useState(false)
  const [assignUserId, setAssignUserId] = useState("")

  const unitPool = useMemo(
    () => resolveDynamicUnitPool(t, cur.orgId ?? "", cur.type, cur.spatialUnit),
    [t, cur.orgId, cur.type, cur.spatialUnit],
  )
  const canInternalAssign =
    (myRole?.actions.length ?? 0) === 0 ||
    can(t, meId, "verify:local_close") ||
    can(t, meId, "verify:apply_close") ||
    can(t, meId, "dispose:return_accept") ||
    can(t, meId, "accept:dispatch")

  useEffect(() => {
    setMediaMode("photo"); setPrintOpen(false); setVoidOpen(false); setReturnOpen(false); setReturnReason(""); setCoordNote("")
  }, [cur.id])

  const occurringUrls = cur.sources[0]?.imgs ?? [eventImage(cur.type.minor)]
  const st = slaStatus(t, cur)
  const openSegs = cur.sla.filter(x => x.end === null)
  const pausedSeg = openSegs.find(x => x.pausedBy)
  const districtWide = !!me && isOrgWide(t, me.orgId)
  const lvC = cur.level === "严重" ? T.red : cur.level === "较重" ? T.amber : T.primary

  // 若存在打回重办记录，提取最近一次打回说明展示在首屏
  const latestReworkLog = useMemo(
    () => [...cur.verifyLogs].reverse().find(l => l.action.includes("退回") || l.action.includes("不通过")),
    [cur.verifyLogs],
  )

  return (
    <div style={{ flex: 1, display: "flex", flexDirection: "column", overflow: "hidden", backgroundColor: T.bg, minHeight: 0 }}>
      {/* ① 顶栏 */}
      <div
        style={{
          padding: "9px 16px", borderBottom: `1px solid ${T.border}`, backgroundColor: T.card,
          boxShadow: T.shadow, flexShrink: 0, display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap",
        }}
      >
        <button type="button" onClick={onBack} style={{ background: "none", border: "none", cursor: "pointer", color: T.textSub, fontSize: 12, fontWeight: 700, padding: 0 }}>
          ← 返回列表
        </button>
        <span style={{ fontFamily: T.mono, fontSize: 12.5, fontWeight: 800, color: T.primary }}>#{cur.id}</span>
        <span style={{ fontSize: 12.5, fontWeight: 700, color: T.text }}>{cur.type.major} · {cur.type.minor}</span>
        <span style={pill(lvC)}>{cur.level}</span>
        <span style={pill(T.orange)}>{SUBSTAGE_LABEL[cur.subStage]}</span>
        <span style={{ marginLeft: "auto" }} />
        <DetailQueueStrip t={t} c={cur} queueIds={queueIds} onSelectCase={onSelectCase} />
        <button
          type="button"
          onClick={() => setPrintOpen(true)}
          style={{
            padding: "4px 11px", borderRadius: 6, fontSize: 11.5, fontWeight: 700, cursor: "pointer",
            color: T.primary, backgroundColor: withAlpha(T.primary, 0.08), border: `1px solid ${withAlpha(T.primary, 0.30)}`,
          }}
        >
          打印派发单
        </button>
      </div>

      {/* ② 一屏双栏主体（无冗余系统流水账） */}
      <div
        style={{
          flex: 1, display: "grid", gridTemplateColumns: "minmax(0, 1fr) 380px",
          maxWidth: 1360, margin: "0 auto", width: "100%",
          overflow: "hidden", gap: 12, padding: 12, minHeight: 0,
        }}
      >
        {/* 左栏：现场影像/位置地图 + 责任要素 + 协同备注/历史轮次照片（按需呈现） */}
        <div style={{ overflowY: "auto", display: "flex", flexDirection: "column", gap: 10, minHeight: 0, paddingRight: 2 }}>
          {latestReworkLog && (
            <div
              style={{
                padding: "10px 14px", borderRadius: 10,
                backgroundColor: withAlpha(T.red, 0.07), border: `1px solid ${withAlpha(T.red, 0.30)}`,
                fontSize: 12, lineHeight: 1.55,
              }}
            >
              <div style={{ fontWeight: 800, color: T.red }}>
                ⚠️ 核查退回重做要求（{latestReworkLog.actorName} · {fmtTime(latestReworkLog.at)}）
              </div>
              <div style={{ color: T.text, marginTop: 3 }}>{latestReworkLog.note || "请现场彻底整改后重新上传同角度照片"}</div>
            </div>
          )}

          <Card style={{ padding: 12 }}>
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
                  📷 现场发现影像
                </button>
                {cur.hasCoords !== false && Boolean(cur.locationDesc?.trim()) && (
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
                      ? `网格定位地图（${cur.gridName || "责任网格"}）`
                      : `位置地图${cur.camera ? `（${cur.camera}）` : ""}`}
                  </button>
                )}
              </div>
              <span style={{ fontSize: 11, color: T.textMuted }}>
                {cur.source} · {fmtTime(cur.sources[0]?.at ?? cur.createdAt)}
              </span>
            </div>

            {mediaMode === "map" ? (
              <CaseLocationMap tenant={t} c={cur} selectedOrgName={orgName(t, cur.orgId)} height={292} />
            ) : (
              <ImageGallery urls={occurringUrls} compact />
            )}

            <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 8, marginTop: 10 }}>
              {[
                { k: "责任单位", v: orgName(t, cur.orgId) },
                { k: "派发方式", v: cur.dispatchMode === "DIRECT_USER" ? "直接指定到人" : "单位动态认领池" },
                { k: "当前经办", v: handlerLabel(t, cur) },
                { k: "处置轮次", v: roundsLabel(cur) },
              ].map(it => (
                <div key={it.k} style={{ padding: "7px 10px", borderRadius: 8, backgroundColor: T.card2, border: `1px solid ${T.border}` }}>
                  <div style={{ fontSize: 10.5, color: T.textMuted }}>{it.k}</div>
                  <div style={{ fontSize: 12, fontWeight: 700, color: T.text, marginTop: 2, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{it.v}</div>
                </div>
              ))}
            </div>
          </Card>

          {(cur.coordNotes.length > 0 || cur.rounds.length > 0) && (
            <Card style={{ padding: 12 }}>
              <SectionLabel>现场反馈与协同记录</SectionLabel>
              {cur.coordNotes.map(n => (
                <div key={n.id} style={{ padding: "8px 10px", borderRadius: 8, backgroundColor: withAlpha(T.primary, 0.06), border: `1px solid ${withAlpha(T.primary, 0.22)}`, marginBottom: 8, fontSize: 12 }}>
                  <b>协同备注（{n.org} · {t.accounts.find(a => a.id === n.by)?.name ?? "—"}）：</b>{n.note}
                </div>
              ))}
              {cur.rounds.map(r => (
                <div key={r.round} style={{ padding: "8px 10px", borderRadius: 8, backgroundColor: T.card2, border: `1px solid ${T.border}`, marginBottom: 6, fontSize: 12 }}>
                  <div style={{ fontWeight: 700, color: T.text }}>
                    第 {r.round} 轮回传（{t.accounts.find(a => a.id === r.handlerId)?.name ?? "处置员"} · {fmtTime(r.at)}）
                  </div>
                  <div style={{ color: T.textSub, marginTop: 3 }}>{r.note}</div>
                </div>
              ))}
            </Card>
          )}
        </div>

        {/* 右栏：引导打开治理 App 实操 + 低频异常申请 */}
        <Card style={{ display: "flex", flexDirection: "column", overflowY: "auto", padding: 14, gap: 12, minHeight: 0 }}>
          <div
            style={{
              padding: "14px 14px", borderRadius: 12,
              background: `linear-gradient(135deg, ${withAlpha(T.primary, 0.10)} 0%, ${withAlpha(T.accent, 0.08)} 100%)`,
              border: `1px solid ${withAlpha(T.primary, 0.30)}`,
            }}
          >
            <div style={{ fontSize: 13, fontWeight: 800, color: T.primary, marginBottom: 5 }}>
              📱 现场处置在「治理 App」执行
            </div>
            <div style={{ fontSize: 11.5, color: T.textSub, lineHeight: 1.65, marginBottom: 12 }}>
              一线处置人员需到达「{cur.locationDesc}」现场，通过治理 App 拍摄处置后同角度照片并提交反馈。
            </div>
            <button
              type="button"
              style={solidBtn(T.primary)}
              onClick={() => act.toggleApp(true, cur.id)}
            >
              在治理 App 模拟器中打开本案 ›
            </button>
          </div>

          <div style={{ padding: "9px 11px", borderRadius: 9, border: `1px solid ${T.border}`, backgroundColor: T.card2, display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, fontSize: 11.5 }}>
            <div>
              <div style={{ fontSize: 10.5, color: T.textMuted }}>本轮处置历时</div>
              <div style={{ fontWeight: 700, color: pausedSeg ? T.amber : T.text, marginTop: 2, fontFamily: T.mono }}>
                {pausedSeg ? `已暂停 (${pausedSeg.pausedBy})` : openSegs.length ? fmtDur(currentOpenMs(cur)) : "—"}
              </div>
            </div>
            <div>
              <div style={{ fontSize: 10.5, color: T.textMuted }}>处置时限剩余</div>
              <div style={{ fontWeight: 700, color: st.over ? T.red : st.warn ? T.amber : T.green, marginTop: 2 }}>{st.label}</div>
            </div>
          </div>

          {canInternalAssign && unitPool.eligibleWorkers.length > 0 && (
            <div style={{ padding: "10px 11px", borderRadius: 9, border: `1px solid ${T.border}`, backgroundColor: T.card2, display: "flex", flexDirection: "column", gap: 7 }}>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                <SectionLabel style={{ marginBottom: 0 }}>
                  {cur.subStage === "DISPOSE_WAIT_CLAIM" ? "单位主管派发经办人" : "单位主管重新指派经办人"}
                </SectionLabel>
              </div>
              <div style={{ display: "flex", gap: 6 }}>
                <select
                  value={assignUserId}
                  onChange={e => setAssignUserId(e.target.value)}
                  style={{ ...inputBox, height: 32, flex: 1, padding: "0 8px" }}
                >
                  <option value="">选择本单位/下辖社区人员…</option>
                  {unitPool.eligibleWorkers.map(w => {
                    const wOrg = t.orgs.find(o => o.id === w.orgId)?.name ?? ""
                    return (
                      <option key={w.id} value={w.id}>
                        {w.name}{wOrg ? `（${wOrg}）` : ""}
                      </option>
                    )
                  })}
                </select>
                <button
                  type="button"
                  disabled={!assignUserId}
                  onClick={() => {
                    if (!assignUserId) return
                    const w = unitPool.eligibleWorkers.find(x => x.id === assignUserId)
                    act.assignDisposeHandler(cur.id, assignUserId, meId)
                    setAssignUserId("")
                    onActionDone?.(`已将案件 #${cur.id} 指派给「${w?.name ?? "经办人"}」直接办理`)
                  }}
                  style={{ ...ghostBtn(T.primary, !assignUserId), width: 74, padding: "0 8px" }}
                >
                  确认指派
                </button>
              </div>
            </div>
          )}

          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            <SectionLabel style={{ marginBottom: 0 }}>跨部门协同备注</SectionLabel>
            <div style={{ display: "flex", gap: 6 }}>
              <input value={coordNote} onChange={e => setCoordNote(e.target.value)} placeholder="同步协同进展或现场困难…" style={{ ...inputBox, height: 32, flex: 1 }} />
              <button
                type="button"
                disabled={!coordNote.trim() || !meId}
                onClick={() => { if (meId && coordNote.trim()) { act.addCoord(cur.id, meId, coordNote.trim()); setCoordNote("") } }}
                style={{ ...ghostBtn(T.primary, !coordNote.trim()), width: 68, padding: "0 8px" }}
              >记录</button>
            </div>
          </div>

          <div style={{ marginTop: "auto", display: "flex", flexDirection: "column", gap: 8 }}>
            <SectionLabel style={{ marginBottom: 0 }}>责任单位异常申报</SectionLabel>

            {!isLocalLoopPath(cur.path) && can(t, meId, "dispose:return_accept") && (
              returnOpen ? (
                <div style={{ padding: 10, borderRadius: 8, border: `1px solid ${withAlpha(T.amber, 0.35)}`, backgroundColor: withAlpha(T.amber, 0.05), display: "flex", flexDirection: "column", gap: 7 }}>
                  <textarea value={returnReason} onChange={e => setReturnReason(e.target.value)} placeholder="请说明不在本辖区或权属不符的依据…" rows={2} style={inputBox} autoFocus />
                  <div style={{ display: "flex", gap: 8 }}>
                    <button
                      type="button"
                      style={{ ...solidBtn(T.amber), flex: 1, padding: "8px 0" }}
                      onClick={() => {
                        if (meId) {
                          act.returnAccept(cur.id, meId, returnReason.trim() || undefined)
                          setReturnOpen(false)
                          onActionDone?.(`案件 #${cur.id} 已退回中心受理池重派`)
                        }
                      }}
                    >确认退回中心</button>
                    <button type="button" style={{ ...ghostBtn(T.textMuted), width: 68 }} onClick={() => setReturnOpen(false)}>取消</button>
                  </div>
                </div>
              ) : (
                <button type="button" style={ghostBtn(T.amber)} onClick={() => setReturnOpen(true)}>
                  退回改派
                </button>
              )
            )}

            {!isLocalLoopPath(cur.path) && can(t, meId, "dispose:void_apply") && (
              voidOpen ? (
                <VoidApplyForm
                  hint="提交后处置计时自动暂停，进入中心待作废审核池。"
                  submitLabel="提交作废申请"
                  accent="red"
                  onSubmit={(r, mainNo) => {
                    if (meId) {
                      act.disposeVoidApply(cur.id, meId, r, mainNo)
                      setVoidOpen(false)
                      onActionDone?.(`案件 #${cur.id} 已提交作废申请`)
                    }
                  }}
                  onCancel={() => setVoidOpen(false)}
                />
              ) : (
                <button type="button" style={ghostBtn(T.red)} onClick={() => setVoidOpen(true)}>
                  申请作废
                </button>
              )
            )}

            {!districtWide && isLocalLoopPath(cur.path) && can(t, meId, "dispose:escalate") && meId && (
              <button
                type="button"
                style={ghostBtn(T.purple)}
                onClick={() => {
                  act.escalate(cur.id, meId)
                  onActionDone?.(`案件 #${cur.id} 已转交上级中心协调`)
                }}
              >
                转区级办理
              </button>
            )}
          </div>
        </Card>
      </div>

      {printOpen && (
        <div onClick={() => setPrintOpen(false)} style={{ position: "fixed", inset: 0, zIndex: 60, backgroundColor: "rgba(15,23,42,0.45)", display: "flex", alignItems: "center", justifyContent: "center", padding: 24 }}>
          <div style={{ display: "flex", flexDirection: "column", gap: 12, alignItems: "center" }} onClick={e => e.stopPropagation()}>
            <div style={{ width: 540, maxWidth: "100%", backgroundColor: "#ffffff", color: "#1a2b4a", borderRadius: 10, boxShadow: T.shadowLg, padding: "24px 28px" }}>
              <div style={{ textAlign: "center", borderBottom: "2px solid #1a2b4a", paddingBottom: 10, marginBottom: 12 }}>
                <div style={{ fontSize: 17, fontWeight: 700 }}>治理案件派发单</div>
                <div style={{ fontSize: 11, color: "#64748b", marginTop: 4, fontFamily: T.mono }}>{cur.id}</div>
              </div>
              {[
                { label: "事件类型", value: `${cur.type.major} · ${cur.type.minor}` },
                {
                  label: "发生位置",
                  value:
                    spatialTierOf(t.meta) === "grid"
                      ? `${cur.spatialUnit}${cur.gridName ? ` (${cur.gridName})` : ""} · ${cur.locationDesc}`
                      : spatialTierOf(t.meta) === "subarea"
                        ? `${cur.spatialUnit} · ${cur.locationDesc}`
                        : cur.locationDesc,
                },
                { label: "责任单位", value: orgName(t, cur.orgId) },
                { label: "派发方式", value: cur.dispatchMode === "DIRECT_USER" ? `指定经办人（${handlerLabel(t, cur)}）` : "单位动态认领池" },
                { label: "处置时限", value: `${slaFor(t, cur).disposal ?? "—"} 小时` },
              ].map(r => (
                <div key={r.label} style={{ display: "flex", gap: 12, padding: "6px 0", borderBottom: "1px solid #e2e8f0", fontSize: 12 }}>
                  <span style={{ width: 76, flexShrink: 0, color: "#64748b" }}>{r.label}</span>
                  <span style={{ flex: 1 }}>{r.value}</span>
                </div>
              ))}
            </div>
            <div style={{ display: "flex", gap: 10 }}>
              <button type="button" onClick={() => setPrintOpen(false)} style={{ padding: "8px 22px", borderRadius: 6, fontSize: 12.5, fontWeight: 600, cursor: "pointer", backgroundColor: "transparent", border: "1px solid rgba(255,255,255,0.55)", color: "#ffffff" }}>关闭</button>
              <button type="button" onClick={() => window.print()} style={{ padding: "8px 22px", borderRadius: 6, fontSize: 12.5, fontWeight: 600, cursor: "pointer", backgroundColor: T.primary, border: "none", color: "#fff" }}>确认打印</button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

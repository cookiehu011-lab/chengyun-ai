// V2.0 待处置全屏详情页 —— 100% 复用 V1.3 原生全屏办理详情页结构（1fr 主列 + 320px 决策栏），
// 挂载 V2.0 处置状态机子阶段与原子动作：认领 / 取消认领 / 协同 / AI 起草 / 提交处置结果 / 管理操作。
import { useEffect, useState } from "react"
import type { CSSProperties, ReactNode } from "react"
import type { CaseRec } from "../types"
import { SUBSTAGE_LABEL, RESULT_LABEL } from "../types"
import { useV20, draftDisposeNote } from "../store"
import { SAMPLE_IMGS } from "../seed"
import { fmtTime, assetUrl, handleImgError } from "../ui"
import {
  T, withAlpha, Card, SectionLabel, ImageGallery,
} from "../native"
import {
  currentOpenMs, slaStatus, handlerLabel, roundsLabel, orgName, postName, can, caseVisibleTo, fmtDur,
  slaFor, isOrgWide, isLocalLoopPath,
} from "./shared"
import VoidApplyForm from "./VoidApplyForm"

// ---------- 原生决策栏通用样式（对齐 V1.3） ----------
const inputBox: CSSProperties = {
  width: "100%", boxSizing: "border-box", padding: "8px 10px", backgroundColor: T.card2,
  border: `1px solid ${T.border}`, borderRadius: 6, color: T.text, fontSize: 12,
  resize: "none", fontFamily: "inherit", outline: "none",
}
const solidBtn = (color: string, disabled = false): CSSProperties => ({
  width: "100%", padding: 10, borderRadius: 6, fontSize: 13, fontWeight: 600, textAlign: "center",
  border: "none", backgroundColor: color, color: T.cardSolid,
  cursor: disabled ? "not-allowed" : "pointer", opacity: disabled ? 0.45 : 1,
})
const ghostBtn = (color: string, disabled = false): CSSProperties => ({
  width: "100%", padding: 10, borderRadius: 6, fontSize: 13, fontWeight: 600, textAlign: "center",
  backgroundColor: "transparent", border: `1px solid ${withAlpha(color, 0.35)}`,
  color: disabled ? T.textMuted : color, cursor: disabled ? "not-allowed" : "pointer",
  opacity: disabled ? 0.7 : 1,
})
const pill = (color: string): CSSProperties => ({
  display: "inline-flex", alignItems: "center", fontSize: 10, fontWeight: 700,
  padding: "2px 8px", borderRadius: 999, color,
  backgroundColor: withAlpha(color, 0.1), border: `1px solid ${withAlpha(color, 0.32)}`,
})
const levelColor = (lv: CaseRec["level"]) => (lv === "严重" ? T.red : lv === "较重" ? T.amber : T.textMuted)

// ---------- 小组件 ----------
function InfoRow({ label, value }: { label: string; value: string }) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 12, padding: "8px 0", borderBottom: `1px solid ${T.border}` }}>
      <span style={{ fontSize: 11, color: T.textMuted, width: 76, flexShrink: 0 }}>{label}</span>
      <span style={{ fontSize: 12, color: T.text, lineHeight: 1.5 }}>{value}</span>
    </div>
  )
}

function ReadonlyBox({ title, tone = "muted", children }: { title: string; tone?: "muted" | "amber"; children?: ReactNode }) {
  const color = tone === "amber" ? T.amber : T.textMuted
  return (
    <div style={{ padding: 12, borderRadius: 8, backgroundColor: withAlpha(color, tone === "muted" ? 0.05 : 0.07), border: `1px solid ${withAlpha(color, 0.28)}` }}>
      <div style={{ fontSize: 12, fontWeight: 700, color: tone === "muted" ? T.text : color }}>{title}</div>
      {children && <div style={{ fontSize: 11, color: T.textMuted, marginTop: 4, lineHeight: 1.65 }}>{children}</div>}
    </div>
  )
}

// 样图多选（处置后照）
function ImgPicker({ selected, onToggle }: { selected: string[]; onToggle: (u: string) => void }) {
  return (
    <div style={{ display: "flex", flexWrap: "wrap", gap: 6, maxHeight: 156, overflowY: "auto", padding: 2 }}>
      {SAMPLE_IMGS.map(u => {
        const on = selected.includes(u)
        return (
          <div key={u} role="button" tabIndex={0}
            onClick={() => onToggle(u)}
            onKeyDown={e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onToggle(u) } }}
            style={{ position: "relative", width: 64, height: 44, borderRadius: 6, overflow: "hidden", cursor: "pointer", flexShrink: 0, border: `2px solid ${on ? T.primary : T.border}`, backgroundColor: T.card2 }}>
            <img src={assetUrl(u)} alt="" onError={handleImgError} draggable={false} style={{ width: "100%", height: "100%", objectFit: "cover", display: "block", WebkitUserDrag: "none" }} />
            {on && (
              <span style={{ position: "absolute", top: 3, right: 3, width: 16, height: 16, borderRadius: "50%", backgroundColor: T.primary, color: T.cardSolid, fontSize: 10, display: "flex", alignItems: "center", justifyContent: "center", fontWeight: 700 }}>✓</span>
            )}
          </div>
        )
      })}
    </div>
  )
}

// 办理留痕时间线：处置轮次 + 外场回传事件 + SLA 暂停/恢复段，最新在上
type TraceItem = { at: number; actor: string; action: string; detail?: string; pause?: boolean }
function TraceTimeline({ c }: { c: CaseRec }) {
  const items: TraceItem[] = c.timeline.map(x => ({ at: x.at, actor: x.actorName, action: x.action, detail: x.detail }))
  for (const s of c.sla) {
    if (!s.pausedBy) continue
    items.push({ at: s.start, actor: "系统", action: `计时暂停（${s.pausedBy}）`, pause: true })
    if (s.end != null) items.push({ at: s.end, actor: "系统", action: `计时恢复（${s.pausedBy}解除）`, pause: true })
  }
  items.sort((a, b) => b.at - a.at)
  return (
    <div>
      {items.map((e, i) => (
        <div key={i} style={{ display: "flex", gap: 10 }}>
          <div style={{ display: "flex", flexDirection: "column", alignItems: "center", flexShrink: 0 }}>
            <span style={{ width: 7, height: 7, borderRadius: "50%", marginTop: 4, flexShrink: 0, backgroundColor: e.pause ? T.amber : T.primary }} />
            {i < items.length - 1 && <span style={{ width: 1, flex: 1, backgroundColor: T.border, marginTop: 2 }} />}
          </div>
          <div style={{ flex: 1, minWidth: 0, paddingBottom: 14 }}>
            <div style={{ fontSize: 12, color: T.text, fontWeight: 500 }}>
              {e.action}
              <span style={{ fontSize: 11, color: T.textMuted, fontWeight: 400 }}> · {e.actor}</span>
            </div>
            {e.detail && <div style={{ fontSize: 11, color: T.textMuted, marginTop: 2, lineHeight: 1.5 }}>{e.detail}</div>}
            <div style={{ fontSize: 10, color: T.textMuted, marginTop: 2, fontFamily: T.mono }}>{fmtTime(e.at)}</div>
          </div>
        </div>
      ))}
    </div>
  )
}

// ---------- 主组件 ----------
export default function DisposeDetail({ c, onBack }: { c: CaseRec; onBack: () => void }) {
  const { t, me, act } = useV20()
  const meId = me?.id
  // 每次渲染取最新案件记录：动作后子阶段流转，同页继续渲染新环节动作组
  const cur = t.cases.find(x => x.id === c.id) ?? c

  // —— 决策面板本地输入 ——
  const [note, setNote] = useState("")
  const [imgs, setImgs] = useState<string[]>([])
  const [coordNote, setCoordNote] = useState("")

  // —— 发现影像（发生时刻原始依据） ——
  const occurringUrls = cur.sources[0]?.imgs ?? []
  // —— 打印派发单 / 作废申请浮层 ——
  const [printOpen, setPrintOpen] = useState(false)
  const [voidOpen, setVoidOpen] = useState(false)
  useEffect(() => { setPrintOpen(false); setVoidOpen(false) }, [cur.id])

  // —— 计时与 SLA ——
  const st = slaStatus(t, cur)
  const openSegs = cur.sla.filter(x => x.end === null)
  const pausedSeg = openSegs.find(x => x.pausedBy)

  const lvC = levelColor(cur.level)
  const isHandler = !!meId && cur.handlerId === meId
  const districtWide = !!me && isOrgWide(t, me.orgId)
  const isLight = t.meta.template === "light"
  const notDirect = !isLocalLoopPath(cur.path)
  // 提交可见性：轻量直派始终显示；非属地直派案件在治理 App 现场办理提交
  const canShowSubmit = isLight || !notDirect

  // —— 右栏决策组：按子阶段 + 权限精准渲染 ——
  function renderDecision() {
    if (cur.subStage === "DISPOSE_WAIT_CLAIM") {
      const visible = caseVisibleTo(t, meId, cur)
      if (visible && can(t, meId, "dispose:execute") && meId) {
        return (
          <>
            <div style={{ fontSize: 11, color: T.textMuted, lineHeight: 1.6, marginBottom: 8 }}>
              本案已派发至 {orgName(t, cur.orgId)} · {postName(t, cur.postId)}，请到岗核实后认领办理。
            </div>
            <button style={solidBtn(T.primary)} onClick={() => act.claimDispose(cur.id, meId)}>立即认领</button>
            <div style={{ fontSize: 10, color: T.textMuted, marginTop: 6, textAlign: "center" }}>认领后进入处置中，处置计时继续</div>
          </>
        )
      }
      return (
        <ReadonlyBox title="待岗位认领">
          {!visible ? "本案不在你的可见范围内。" : `由 ${postName(t, cur.postId)} 岗位成员认领办理。`}
        </ReadonlyBox>
      )
    }
    if (cur.subStage === "DISPOSE_DOING") {
      const manage = can(t, meId, "dispose:return_accept")
      if (!isHandler && !manage) {
        return <ReadonlyBox title={`当前由 ${handlerLabel(t, cur)} 办理`}>处置由认领人现场执行，可在治理 App 同步查看进度。</ReadonlyBox>
      }
      return (
        <>
          {isHandler && (
            <>
              <SectionLabel>1. 处置后照（必选，可多选）</SectionLabel>
              <ImgPicker selected={imgs} onToggle={u => setImgs(w => (w.includes(u) ? w.filter(x => x !== u) : [...w, u]))} />
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginTop: 10, marginBottom: 6 }}>
                <SectionLabel style={{ marginBottom: 0 }}>2. 处置说明（必填）</SectionLabel>
                <button
                  type="button"
                  style={{ ...ghostBtn(T.primary, imgs.length === 0), width: "auto", padding: "4px 10px", fontSize: 11.5 }}
                  disabled={imgs.length === 0}
                  title={imgs.length === 0 ? "请先选择现场处置后照片" : "结合现场图生成说明"}
                  onClick={() => imgs.length > 0 && setNote(draftDisposeNote(cur))}
                >
                  ✨ AI 辅助起草
                </button>
              </div>
              <textarea value={note} onChange={e => setNote(e.target.value)} placeholder="处置说明（提交必填）" rows={3} style={{ ...inputBox, marginBottom: 8 }} />
              {/* 提交可见性：属地直派件始终显示；非属地直派案件转治理 App 现场办理 */}
              {canShowSubmit ? (
                <div style={{ marginTop: 10 }}>
                  <button style={solidBtn(T.green, !note.trim() || imgs.length === 0)} disabled={!note.trim() || imgs.length === 0}
                    title={!note.trim() ? "请填写处置说明" : imgs.length === 0 ? "请选择处置后照" : undefined}
                    onClick={() => meId && act.submitDispose(cur.id, meId, note.trim(), imgs)}>提交处置结果</button>
                </div>
              ) : (
                <>
                  <div style={{ marginTop: 10, padding: "8px 10px", borderRadius: 6, fontSize: 11, color: T.textMuted, backgroundColor: T.card2, border: `1px dashed ${T.border}`, lineHeight: 1.6 }}>
                    非属地直派案件请在 治理App → 现场办理 提交处置结果
                  </div>
                  <div style={{ marginTop: 8 }}>
                    <button style={solidBtn(T.green, true)} disabled title="非属地直派案件请在 治理App → 现场办理 提交处置结果">提交处置结果</button>
                  </div>
                </>
              )}
              <div style={{ height: 14 }} />
              <SectionLabel>协同说明</SectionLabel>
              <textarea value={coordNote} onChange={e => setCoordNote(e.target.value)} placeholder="添加协同说明（同步协同部门）" rows={2} style={{ ...inputBox, marginBottom: 6 }} />
              <button style={ghostBtn(T.primary, !coordNote.trim())} disabled={!coordNote.trim()} onClick={() => meId && act.addCoord(cur.id, meId, coordNote.trim())}>添加协同说明</button>
              <div style={{ height: 14 }} />
              <button style={ghostBtn(T.textMuted)} onClick={() => meId && act.cancelDisposeClaim(cur.id, meId)}>取消认领</button>
            </>
          )}
          {manage && (
            <>
              {isHandler && <div style={{ borderTop: `1px solid ${T.border}`, margin: "14px 0" }} />}
              <SectionLabel>管理操作</SectionLabel>
              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                <button style={ghostBtn(T.amber)} disabled={!meId} onClick={() => meId && act.returnAccept(cur.id, meId)}>退回受理（不在辖区）</button>
                {can(t, meId, "dispose:void_apply") && (
                  voidOpen ? (
                    <VoidApplyForm
                      hint="提交后转区级审核，处置计时暂停；批准后案件进档案（作废）。"
                      submitLabel="提交作废申请"
                      accent="red"
                      onSubmit={(r, mainNo) => { if (meId) { act.disposeVoidApply(cur.id, meId, r, mainNo); setVoidOpen(false) } }}
                      onCancel={() => setVoidOpen(false)}
                    />
                  ) : (
                    <button style={ghostBtn(T.textMuted)} onClick={() => setVoidOpen(true)}>申请作废</button>
                  )
                )}
                {!districtWide && isLocalLoopPath(cur.path) && can(t, meId, "dispose:escalate") && meId && (
                  <button style={ghostBtn(T.purple)} onClick={() => act.escalate(cur.id, meId)}>转区级受理</button>
                )}
              </div>
              <div style={{ fontSize: 10, color: T.textMuted, marginTop: 8, lineHeight: 1.6 }}>
                退回后案件回待受理池；作废申请转区级审核，处置计时暂停。
              </div>
            </>
          )}
        </>
      )
    }
    return (
      <ReadonlyBox title={`本案已流转至「${SUBSTAGE_LABEL[cur.subStage]}」`}>
        {cur.result ? `处理结果：${RESULT_LABEL[cur.result]}。` : ""}请返回列表，在对应页签继续查看与办理。
      </ReadonlyBox>
    )
  }

  return (
    <div style={{ flex: 1, display: "flex", flexDirection: "column", overflow: "hidden", backgroundColor: T.bg, minHeight: 0 }}>
      {/* ① 统一详情顶栏 */}
      <div style={{ padding: "10px 16px", borderBottom: `1px solid ${T.border}`, backgroundColor: T.card, boxShadow: T.shadow, flexShrink: 0, display: "flex", alignItems: "center", gap: 12 }}>
        <button type="button" onClick={onBack} style={{ background: "none", border: "none", cursor: "pointer", color: T.textMuted, fontSize: 12, padding: 0 }}>
          ← 返回列表
        </button>
        <span style={{ fontFamily: T.mono, fontSize: 12, fontWeight: 700, color: T.primary }}>#{cur.id}</span>
        <span style={{ fontSize: 12.5, fontWeight: 600, color: T.text }}>{cur.type.minor}</span>
        <span style={pill(lvC)}>{cur.level}</span>
        <span style={pill(T.primary)}>{SUBSTAGE_LABEL[cur.subStage]}</span>
        <span style={{ marginLeft: "auto", fontSize: 11, color: T.textMuted }}>{cur.source} · {cur.spatialUnit}</span>
        <button type="button" onClick={() => setPrintOpen(true)} style={{
          padding: "4px 11px", borderRadius: 6, fontSize: 11.5, fontWeight: 600, cursor: "pointer",
          color: T.primary, backgroundColor: withAlpha(T.primary, 0.08), border: `1px solid ${withAlpha(T.primary, 0.30)}`,
        }}>打印派发单</button>
      </div>

      {/* 主体：左主列 + 320px 决策栏 */}
      <div style={{ flex: 1, display: "grid", gridTemplateColumns: "1fr 320px", maxWidth: 1180, margin: "0 auto", width: "100%", overflow: "hidden", gap: 12, padding: 12, minHeight: 0 }}>
        {/* 左主列 */}
        <div style={{ overflowY: "auto", display: "flex", flexDirection: "column", gap: 12, minHeight: 0 }}>
          {/* ② 原始上报图 */}
          <Card style={{ padding: 12 }}>
            <SectionLabel>发现影像</SectionLabel>
            <div style={{ fontSize: 10.5, color: T.textMuted, marginBottom: 6 }}>发生中 · {fmtTime(cur.sources[0]?.at ?? cur.createdAt)}</div>
            <ImageGallery urls={occurringUrls} />
          </Card>

          {/* ③ 处置要求 */}
          <Card style={{ padding: 14 }}>
            <SectionLabel>处置要求</SectionLabel>
            <InfoRow label="责任单位" value={orgName(t, cur.orgId)} />
            <InfoRow label="命中岗位" value={postName(t, cur.postId)} />
            <InfoRow label="处置轮次" value={roundsLabel(cur)} />
            <InfoRow label="位置" value={cur.locationDesc} />
            <InfoRow label="办理方式" value={isLocalLoopPath(cur.path) ? "属地直派" : "人工派发"} />
            <div style={{ display: "flex", alignItems: "center", gap: 12, padding: "8px 0", borderBottom: `1px solid ${T.border}` }}>
              <span style={{ fontSize: 11, color: T.textMuted, width: 76, flexShrink: 0 }}>处置计时</span>
              {pausedSeg ? (
                <span style={{ fontSize: 12, color: T.amber, fontWeight: 600 }}>已暂停 · {pausedSeg.pausedBy}</span>
              ) : openSegs.length ? (
                <span style={{ fontFamily: T.mono, fontSize: 12, color: T.text, fontWeight: 600 }}>{fmtDur(currentOpenMs(cur))}</span>
              ) : (
                <span style={{ fontSize: 12, color: T.textMuted }}>无进行中计时</span>
              )}
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 12, padding: "8px 0", borderBottom: "none" }}>
              <span style={{ fontSize: 11, color: T.textMuted, width: 76, flexShrink: 0 }}>剩余</span>
              <span style={{ fontSize: 12, fontWeight: 600, color: st.over ? T.red : st.warn ? T.amber : T.green }}>{st.label}</span>
            </div>
          </Card>

          {/* ④ 协同说明 */}
          {cur.coordNotes.length > 0 && (
            <Card style={{ padding: 14 }}>
              <SectionLabel>协同说明</SectionLabel>
              {cur.coordNotes.map(n => (
                <div key={n.id} style={{ padding: "8px 10px", borderRadius: 8, backgroundColor: T.card2, border: `1px solid ${T.border}`, marginBottom: 8 }}>
                  <div style={{ fontSize: 11, color: T.textMuted, marginBottom: 3 }}>
                    {n.org} · {t.accounts.find(a => a.id === n.by)?.name ?? "—"} · {fmtTime(n.at)}
                  </div>
                  <div style={{ fontSize: 12, color: T.text, lineHeight: 1.55 }}>{n.note}</div>
                </div>
              ))}
            </Card>
          )}

          {/* ⑤ 各轮处置留痕 */}
          <Card style={{ padding: 14 }}>
            <SectionLabel>处置回传（{cur.rounds.length} 轮）</SectionLabel>
            {cur.rounds.length === 0 ? (
              <div style={{ fontSize: 12, color: T.textMuted, padding: "6px 0" }}>尚未提交处置结果，待处置人现场办理后回传。</div>
            ) : (
              [...cur.rounds].reverse().map(r => {
                const name = t.accounts.find(a => a.id === r.handlerId)?.name ?? "—"
                return (
                  <div key={r.round} style={{ borderLeft: `3px solid ${T.green}`, padding: "8px 12px", marginBottom: 10, backgroundColor: T.card2, borderRadius: "0 8px 8px 0" }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 4 }}>
                      <span style={{ fontSize: 12, fontWeight: 700, color: T.text }}>第 {r.round} 轮 · {name}</span>
                      {r.aiDrafted && <span style={pill(T.purple)}>AI 辅助起草</span>}
                      <span style={{ marginLeft: "auto", fontSize: 10, color: T.textMuted, fontFamily: T.mono }}>{fmtTime(r.at)}</span>
                    </div>
                    <div style={{ fontSize: 12, color: T.text, lineHeight: 1.55, marginBottom: r.imgs.length ? 8 : 0 }}>{r.note}</div>
                    {r.imgs.length > 0 && <ImageGallery urls={r.imgs} compact />}
                  </div>
                )
              })
            )}
          </Card>

          {/* ⑥ 办理留痕 */}
          <Card style={{ padding: 14 }}>
            <SectionLabel>办理留痕</SectionLabel>
            <TraceTimeline c={cur} />
          </Card>
        </div>

        {/* 右栏决策面板 */}
        <Card style={{ display: "flex", flexDirection: "column", overflowY: "auto", padding: 16, minHeight: 0 }}>
          {/* 当前环节 chip + 计时 + SLA */}
          <div style={{ border: `1px solid ${T.border}`, borderRadius: 8, backgroundColor: T.card2, padding: "9px 11px", marginBottom: 12, display: "flex", flexDirection: "column", gap: 5, fontSize: 11, color: T.textMuted }}>
            <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
              <span style={pill(T.primary)}>{SUBSTAGE_LABEL[cur.subStage]}</span>
              <span>当前环节</span>
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
              <span style={{ fontSize: 10, width: 26, flexShrink: 0 }}>计时</span>
              {pausedSeg ? (
                <span style={{ fontSize: 11, color: T.amber, fontWeight: 600 }}>已暂停 · {pausedSeg.pausedBy}</span>
              ) : openSegs.length ? (
                <span style={{ fontFamily: T.mono, fontSize: 11, color: T.text, fontWeight: 600 }}>{fmtDur(currentOpenMs(cur))}</span>
              ) : (
                <span>无进行中计时</span>
              )}
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
              <span style={{ fontSize: 10, width: 26, flexShrink: 0 }}>剩余</span>
              <span style={{ fontSize: 11, fontWeight: 600, color: st.over ? T.red : st.warn ? T.amber : T.green }}>{st.label}</span>
            </div>
          </div>
          {renderDecision()}
        </Card>
      </div>

      {/* 打印派发单预览浮层 */}
      {printOpen && (
        <>
          <style>{`@media print { body * { visibility: hidden !important; } #print-dispatch-sheet, #print-dispatch-sheet * { visibility: visible !important; } #print-dispatch-sheet { position: fixed; inset: 0; box-shadow: none !important; border-radius: 0 !important; max-height: none !important; overflow: visible !important; } }`}</style>
          <div onClick={() => setPrintOpen(false)} style={{ position: "fixed", inset: 0, zIndex: 60, backgroundColor: "rgba(15,23,42,0.45)", display: "flex", alignItems: "center", justifyContent: "center", padding: 24 }}>
            <div style={{ display: "flex", flexDirection: "column", gap: 12, alignItems: "center" }} onClick={e => e.stopPropagation()}>
              <div id="print-dispatch-sheet" style={{ width: 560, maxWidth: "100%", maxHeight: "72vh", overflowY: "auto", boxSizing: "border-box", backgroundColor: "#ffffff", color: "#1a2b4a", borderRadius: 10, boxShadow: T.shadowLg, padding: "26px 30px" }}>
                <div style={{ textAlign: "center", borderBottom: "2px solid #1a2b4a", paddingBottom: 10, marginBottom: 12 }}>
                  <div style={{ fontSize: 17, fontWeight: 700 }}>案件派发单</div>
                  <div style={{ fontSize: 11, color: "#64748b", marginTop: 4, fontFamily: T.mono }}>{cur.id}</div>
                </div>
                {[
                  { label: "案件类型", value: `${cur.type.category} · ${cur.type.major} · ${cur.type.minor}` },
                  { label: "位置", value: cur.locationDesc },
                  { label: "事件描述", value: cur.sources[0]?.desc || cur.locationDesc },
                  { label: "承办单位", value: orgName(t, cur.orgId) },
                  { label: "承接岗位", value: postName(t, cur.postId) },
                  { label: "处置时限", value: `${slaFor(t, cur).disposal ?? "—"} 小时` },
                  { label: "来源单号", value: cur.sources.map(s => s.sourceNo).join(" / ") },
                ].map(r => (
                  <div key={r.label} style={{ display: "flex", gap: 12, padding: "6px 0", borderBottom: "1px solid #e2e8f0", fontSize: 12 }}>
                    <span style={{ width: 76, flexShrink: 0, color: "#64748b" }}>{r.label}</span>
                    <span style={{ flex: 1, lineHeight: 1.6 }}>{r.value}</span>
                  </div>
                ))}
                <div style={{ borderTop: "1px dashed #cbd5e1", marginTop: 14, paddingTop: 8, display: "flex", justifyContent: "space-between", fontSize: 10.5, color: "#64748b" }}>
                  <span>打印时间 {fmtTime(Date.now())}</span>
                  <span>城运AI · 派发单</span>
                </div>
              </div>
              <div style={{ display: "flex", gap: 10 }}>
                <button onClick={() => setPrintOpen(false)} style={{ padding: "8px 22px", borderRadius: 6, fontSize: 12.5, fontWeight: 600, cursor: "pointer", backgroundColor: "transparent", border: "1px solid rgba(255,255,255,0.55)", color: "#ffffff" }}>取消</button>
                <button onClick={() => window.print()} style={{ padding: "8px 22px", borderRadius: 6, fontSize: 12.5, fontWeight: 600, cursor: "pointer", backgroundColor: T.primary, border: "none", color: T.cardSolid }}>确认打印</button>
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  )
}

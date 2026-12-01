// V2.0 待核查全屏详情页 —— 100% 复用 V1.3 InspectDecisionPage 原生结构（1fr 主列 + 320px 决策栏），
// 挂载 V2.0 状态机子阶段与原子动作：每个子阶段一组精准动作，动作后同页继续渲染新环节。
import { useEffect, useState } from "react"
import type { CSSProperties, ReactNode } from "react"
import type { CaseRec } from "../types"
import { SUBSTAGE_LABEL, RESULT_LABEL } from "../types"
import { useV20 } from "../store"
import { SAMPLE_IMGS } from "../seed"
import { fmtTime } from "../ui"
import {
  T, withAlpha, Card, SectionLabel, AgentJudgment, SubmissionCards, eventImage,
  type SubmitRec, type FieldReturnRec,
} from "../native"
import {
  currentOpenMs, slaStatus, handlerLabel, roundsLabel, orgName, slaFor, can, voidOriginLabel, fmtDur,
  slaSummary, isOrgWide, isLocalLoopPath,
} from "./shared"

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

function ReadonlyBox({ title, tone = "muted", children }: { title: string; tone?: "muted" | "amber" | "purple"; children?: ReactNode }) {
  const color = tone === "amber" ? T.amber : tone === "purple" ? T.purple : T.textMuted
  return (
    <div style={{ padding: 12, borderRadius: 8, backgroundColor: withAlpha(color, tone === "muted" ? 0.05 : 0.07), border: `1px solid ${withAlpha(color, 0.28)}` }}>
      <div style={{ fontSize: 12, fontWeight: 700, color: tone === "muted" ? T.text : color }}>{title}</div>
      {children && <div style={{ fontSize: 11, color: T.textMuted, marginTop: 4, lineHeight: 1.65 }}>{children}</div>}
    </div>
  )
}

// 次要决策动作：点击后展开必填输入 + 确认（对齐 V1.3 决策栏的输入-执行节奏）
function IntentInput({ label, color, placeholder, confirmLabel, onConfirm }: {
  label: string; color: string; placeholder: string; confirmLabel?: string; onConfirm: (v: string) => void
}) {
  const [open, setOpen] = useState(false)
  const [v, setV] = useState("")
  const ready = v.trim() !== ""
  return (
    <div>
      <button style={ghostBtn(color)} onClick={() => { setOpen(o => !o); setV("") }}>{label}</button>
      {open && (
        <div style={{ marginTop: 8, display: "flex", flexDirection: "column", gap: 6 }}>
          <textarea value={v} onChange={e => setV(e.target.value)} placeholder={placeholder} rows={2} style={inputBox} />
          <div style={{ display: "flex", gap: 6 }}>
            <button style={{ ...solidBtn(color), padding: 8, flex: 1 }} disabled={!ready}
              onClick={() => { if (ready) { onConfirm(v.trim()); setOpen(false) } }}>
              {confirmLabel ?? `确认${label}`}
            </button>
            <button style={{ ...ghostBtn(T.textMuted), padding: 8, flex: "0 0 56px" }} onClick={() => setOpen(false)}>取消</button>
          </div>
        </div>
      )}
    </div>
  )
}

// 样图多选（处置后照 / 补齐材料）
function ImgPicker({ selected, onToggle }: { selected: string[]; onToggle: (u: string) => void }) {
  return (
    <div style={{ display: "flex", flexWrap: "wrap", gap: 6, maxHeight: 156, overflowY: "auto", padding: 2 }}>
      {SAMPLE_IMGS.map(u => {
        const on = selected.includes(u)
        return (
          <div key={u} role="button" tabIndex={0}
            onClick={() => onToggle(u)}
            onKeyDown={e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onToggle(u) } }}
            style={{ position: "relative", width: 64, height: 44, borderRadius: 6, overflow: "hidden", cursor: "pointer", flexShrink: 0, border: `2px solid ${on ? T.primary : "transparent"}`, backgroundColor: "#000" }}>
            <img src={u} alt="" draggable={false} style={{ width: "100%", height: "100%", objectFit: "cover", display: "block", WebkitUserDrag: "none" }} />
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

// ---------- 三档证据对照：处置后 | 相机最新 | 外场核查 ----------
type VerifyTab = "after" | "camera" | "field"

function VerifyCompare({ afterUrls, afterBadge, cameraName, cameraUrl, fieldUrls, fieldBadge, tab, onTab, idx, onIdx }: {
  afterUrls: string[]; afterBadge: string
  cameraName: string | null; cameraUrl: string | null
  fieldUrls: string[]; fieldBadge: string
  tab: VerifyTab; onTab: (t: VerifyTab) => void; idx: number; onIdx: (i: number) => void
}) {
  const tabs: { key: VerifyTab; label: string }[] = [
    { key: "after", label: "处置后" },
    { key: "camera", label: "相机最新" },
    { key: "field", label: "外场核查" },
  ]
  const list = tab === "after" ? afterUrls : tab === "camera" ? (cameraUrl ? [cameraUrl] : []) : fieldUrls
  const badge = tab === "after"
    ? afterBadge
    : tab === "camera"
      ? (cameraName ? `${cameraName} · 实时快照` : "无绑定相机")
      : fieldBadge
  const safeIdx = Math.min(idx, Math.max(0, list.length - 1))
  const curUrl = list[safeIdx]
  return (
    <div>
      <div style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 10, flexWrap: "wrap" }}>
        {tabs.map(tb => {
          const on = tab === tb.key
          return (
            <button
              key={tb.key}
              onClick={() => { onTab(tb.key); onIdx(0) }}
              style={{
                fontSize: 11.5, fontWeight: on ? 700 : 600, padding: "4px 12px", borderRadius: 999, cursor: "pointer",
                color: on ? T.primary : T.textMuted,
                backgroundColor: on ? withAlpha(T.primary, 0.1) : "transparent",
                border: `1px solid ${on ? withAlpha(T.primary, 0.38) : T.border}`,
              }}
            >{tb.label}</button>
          )
        })}
        <span style={{ marginLeft: "auto", fontSize: 10.5, color: T.textMuted }}>{badge}</span>
      </div>
      {curUrl ? (
        <div style={{ borderRadius: 10, overflow: "hidden", border: `1px solid ${T.border}`, backgroundColor: "#000" }}>
          <img src={curUrl} alt={badge} draggable={false} style={{ width: "100%", display: "block", maxHeight: 340, objectFit: "cover" }} />
        </div>
      ) : tab === "camera" ? (
        <div style={{ padding: "34px 0", textAlign: "center", backgroundColor: T.card2, borderRadius: 10, border: `1px dashed ${T.border}` }}>
          <div style={{ fontSize: 12, color: T.textMuted, fontWeight: 600 }}>人工上报点位，无绑定相机实时画面</div>
          <div style={{ fontSize: 10.5, color: T.textMuted, marginTop: 4 }}>请以「处置后」「外场核查」影像为准开展核查</div>
        </div>
      ) : (
        <div style={{ padding: "34px 0", textAlign: "center", backgroundColor: T.card2, borderRadius: 10, border: `1px dashed ${T.border}`, fontSize: 11.5, color: T.textMuted }}>
          暂无该档影像
        </div>
      )}
      {list.length > 1 && (
        <div style={{ display: "flex", gap: 6, marginTop: 10, overflowX: "auto" }}>
          {list.map((u, i) => (
            <div
              key={`${u}-${i}`}
              role="button"
              tabIndex={0}
              onClick={() => onIdx(i)}
              onKeyDown={e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onIdx(i) } }}
              style={{ width: 72, height: 50, borderRadius: 6, overflow: "hidden", cursor: "pointer", flexShrink: 0, border: `2px solid ${i === safeIdx ? T.primary : "transparent"}`, backgroundColor: "#000" }}
            >
              <img src={u} alt="" draggable={false} style={{ width: "100%", height: "100%", objectFit: "cover", display: "block", WebkitUserDrag: "none" }} />
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

// ---------- 主组件 ----------
export default function VerifyDetail({ c, onBack }: { c: CaseRec; onBack: () => void }) {
  const { t, me, act } = useV20()
  const meId = me?.id
  // 每次渲染取最新案件记录：动作后子阶段流转，同页继续渲染新环节动作组
  const cur = t.cases.find(x => x.id === c.id) ?? c

  // —— 决策面板本地输入 ——
  const [selfNote, setSelfNote] = useState("")
  const [closeNote, setCloseNote] = useState("")
  const [supNote, setSupNote] = useState("")
  const [supImgs, setSupImgs] = useState<string[]>([])
  const [localNote, setLocalNote] = useState("")

  // —— 三图对照档位与索引：存在外场回传时默认核查最新一张（对齐 V1.3 默认档） ——
  const [tab, setTab] = useState<VerifyTab>(() => (c.fieldReturns.length ? "field" : "after"))
  const [idx, setIdx] = useState(0)
  useEffect(() => {
    if (cur.fieldReturns.length) {
      setTab("field")
      setIdx(Math.max(0, cur.fieldReturns[cur.fieldReturns.length - 1].imgs.length - 1))
    } else {
      setTab("after")
      setIdx(0)
    }
  }, [cur.id, cur.subStage])

  // —— 三档证据对照数据映射：处置后（轮次回传）/ 相机最新（绑定相机快照）/ 外场核查 ——
  const cameraUrl = cur.camera ? eventImage(cur.type.minor) : null
  const districtWide = !!me && isOrgWide(t, me.orgId)
  const latestRound = cur.rounds[cur.rounds.length - 1]
  const gridUrls = latestRound?.imgs ?? []
  const gridBadge = latestRound ? `处置后 · 第${latestRound.round}轮` : "处置后"
  const latestField = cur.fieldReturns[cur.fieldReturns.length - 1]
  const fieldUrls = latestField?.imgs ?? []
  const fieldBadge = latestField ? `外场回传 · ${fmtTime(latestField.at)}` : "外场回传"

  // —— SubmissionCards 数据映射 ——
  const gridSubmits: SubmitRec[] = cur.rounds.map(r => ({
    by: t.accounts.find(a => a.id === r.handlerId)?.name ?? "—",
    time: fmtTime(r.at),
    note: r.note,
    imgs: r.imgs.length,
  }))
  const fieldRecs: FieldReturnRec[] = cur.fieldReturns.map(f => ({
    by: f.byName,
    time: fmtTime(f.at),
    feedback: f.note.includes("未恢复") ? "未恢复" : "已恢复",
    note: f.note,
    imgs: f.imgs.length,
  }))

  // —— 计时与 SLA ——
  const st = slaStatus(t, cur)
  const wf = slaSummary(cur)
  const openSegs = cur.sla.filter(x => x.end === null)
  const pausedSeg = openSegs.find(x => x.pausedBy)
  const lim = slaFor(t, cur)

  const lvC = levelColor(cur.level)
  const inVerifyDomain = cur.subStage.startsWith("VERIFY_")

  // —— 右栏决策组：按子阶段 + 权限精准渲染 ——
  function renderDecision() {
    if (cur.subStage === "VERIFY_UNIT_SELF") {
      if (!can(t, meId, "verify:self_check")) {
        return <ReadonlyBox title="待责任单位自核查">由责任单位具有「本单位自核查」权限的账号执行自核。</ReadonlyBox>
      }
      return (
        <>
          <div style={{ fontSize: 11, color: T.textMuted, lineHeight: 1.6, marginBottom: 8 }}>
            请对照证据影像确认处置是否达标：通过后由本单位申请结案；不通过则退回待处置池重新认领。
          </div>
          <textarea value={selfNote} onChange={e => setSelfNote(e.target.value)} placeholder="自核不通过原因（不通过时必填）" rows={3} style={{ ...inputBox, marginBottom: 10 }} />
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <button style={solidBtn(T.green)} disabled={!meId} onClick={() => meId && act.selfCheckPass(cur.id, meId)}>自核通过</button>
            <button style={ghostBtn(T.amber, !selfNote.trim())} disabled={!selfNote.trim()} onClick={() => meId && act.selfCheckFail(cur.id, meId, selfNote.trim())}>自核不通过</button>
          </div>
        </>
      )
    }
    if (cur.subStage === "VERIFY_WAIT_APPLY_CLOSE") {
      const ok = can(t, meId, "verify:apply_close")
      return (
        <>
          <div style={{ fontSize: 11, color: T.textMuted, lineHeight: 1.6, marginBottom: 8 }}>
            处置单位确认已恢复，可申请结案；申请后转入区级审核。
          </div>
          <button style={solidBtn(T.primary, !ok)} disabled={!ok} title={ok ? undefined : "由处置人申请结案"}
            onClick={() => meId && act.applyClose(cur.id, meId)}>申请结案</button>
          {!ok && <div style={{ fontSize: 10, color: T.textMuted, marginTop: 6, textAlign: "center" }}>由处置人申请结案</div>}
        </>
      )
    }
    if (cur.subStage === "VERIFY_DISTRICT_CLOSE") {
      if (!can(t, meId, "verify:approve_close")) {
        return <ReadonlyBox title="区级审核结案">由具有「上级审核结案」权限的核查员领取并审核。</ReadonlyBox>
      }
      if (!cur.verifyReviewerId) {
        const limit = t.claims.find(x => x.id === "check")?.count ?? 4
        return (
          <>
            <div style={{ fontSize: 11, color: T.textMuted, lineHeight: 1.6, marginBottom: 8 }}>
              本案已进入区级审核队列，领取后即可结案 / 退回重办 / 要求补齐材料 / 派外场核查 / 申请作废。
            </div>
            <button style={solidBtn(T.primary)} onClick={() => act.claimVerifyBatch()}>领取</button>
            <div style={{ fontSize: 10, color: T.textMuted, marginTop: 6, textAlign: "center" }}>批次领取上限 {limit} 件 / 次，领取后进入个人核查队列</div>
          </>
        )
      }
      if (cur.verifyReviewerId !== meId) {
        const n = t.accounts.find(a => a.id === cur.verifyReviewerId)?.name ?? "核查员"
        return <ReadonlyBox title={`已由 ${n} 领取核查`}>同一案件由领取人单独审核，避免并发操作。</ReadonlyBox>
      }
      return (
        <>
          <textarea value={closeNote} onChange={e => setCloseNote(e.target.value)} placeholder="核查说明（结案时选填）" rows={3} style={{ ...inputBox, marginBottom: 10 }} />
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <button style={solidBtn(T.green)} onClick={() => act.closeApprove(cur.id, closeNote.trim() || undefined)}>结案</button>
            <IntentInput label="退回重办" color={T.red} placeholder="退回原因（必填）" onConfirm={v => act.closeRework(cur.id, v)} />
            <IntentInput label="要求补齐材料" color={T.amber} placeholder="补齐要求（必填）" onConfirm={v => act.closeSupplement(cur.id, v)} />
            <IntentInput label="申请作废" color={T.textMuted} placeholder="作废原因（必填）" confirmLabel="提交作废申请"
              onConfirm={v => meId && act.closeVoidApply(cur.id, meId, v)} />
            <IntentInput label="派外场核查" color={T.purple} placeholder="外场核查要求（必填）" confirmLabel="派出外场核查"
              onConfirm={v => act.closeAssignField(cur.id, v)} />
          </div>
          <div style={{ fontSize: 10, color: T.textMuted, marginTop: 8, lineHeight: 1.6 }}>
            结案后进档案；退回后原单位重新认领；补齐材料后仍回本环节；外场核查期间核查计时暂停。
          </div>
        </>
      )
    }
    if (cur.subStage === "VERIFY_WAIT_SUPPLEMENT") {
      return (
        <>
          <div style={{ padding: 12, borderRadius: 8, backgroundColor: withAlpha(T.amber, 0.08), border: `1px solid ${withAlpha(T.amber, 0.32)}`, marginBottom: 12 }}>
            <div style={{ fontSize: 11, fontWeight: 700, color: T.amber, marginBottom: 4 }}>缺材料 · 补齐要求</div>
            <div style={{ fontSize: 12, color: T.text, lineHeight: 1.6 }}>{cur.supplementNote ?? "—"}</div>
          </div>
          {can(t, meId, "verify:supplement") ? (
            <>
              <textarea value={supNote} onChange={e => setSupNote(e.target.value)} placeholder="补齐说明（必填）" rows={3} style={{ ...inputBox, marginBottom: 8 }} />
              <SectionLabel>补齐材料照片（多选）</SectionLabel>
              <ImgPicker selected={supImgs} onToggle={u => setSupImgs(w => (w.includes(u) ? w.filter(x => x !== u) : [...w, u]))} />
              <div style={{ marginTop: 10 }}>
                <button style={solidBtn(T.green, !supNote.trim() || supImgs.length === 0)} disabled={!supNote.trim() || supImgs.length === 0}
                  onClick={() => meId && act.submitSupplement(cur.id, meId, supNote.trim(), supImgs)}>提交补齐材料</button>
              </div>
              <div style={{ fontSize: 10, color: T.textMuted, marginTop: 6, textAlign: "center" }}>提交后直回区级审核结案</div>
            </>
          ) : (
            <ReadonlyBox title="待责任单位补齐">由责任单位具有「退补材料提交」权限的账号提交补齐材料。</ReadonlyBox>
          )}
        </>
      )
    }
    if (cur.subStage === "VERIFY_FIELD_CHECK") {
      return (
        <ReadonlyBox title="外场核查中" tone="purple">
          外场核查进行中，等待 App 端回传；核查计时已暂停，Web 端无需操作。
          {cur.fieldTask?.required && <div style={{ marginTop: 6 }}>核查要求：{cur.fieldTask.required}</div>}
        </ReadonlyBox>
      )
    }
    if (cur.subStage === "VERIFY_LOCAL_LOOP") {
      if (!can(t, meId, "verify:local_close")) {
        return <ReadonlyBox title="属地闭环核查">由负责人具有「属地闭环核查」权限的账号确认。</ReadonlyBox>
      }
      return (
        <>
          <div style={{ fontSize: 11, color: T.textMuted, lineHeight: 1.6, marginBottom: 8 }}>
            请确认现场已恢复整洁：确认后案件进档案（{t.meta.localClosedLabel}）；不通过则退回一线重新处置。
          </div>
          <textarea value={localNote} onChange={e => setLocalNote(e.target.value)} placeholder="不通过原因（退回时必填）" rows={3} style={{ ...inputBox, marginBottom: 10 }} />
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <button style={solidBtn(T.green)} disabled={!meId} onClick={() => act.localConfirm(cur.id)}>确认属地闭环</button>
            <button style={ghostBtn(T.amber, !localNote.trim())} disabled={!localNote.trim()} onClick={() => act.localFail(cur.id, localNote.trim())}>不通过退回</button>
            {!districtWide && isLocalLoopPath(cur.path) && can(t, meId, "dispose:escalate") && meId && (
              <button style={ghostBtn(T.purple)} onClick={() => act.escalate(cur.id, meId)}>转区级受理</button>
            )}
          </div>
        </>
      )
    }
    if (cur.subStage === "VERIFY_VOID_REVIEW") {
      const applicant = cur.voidApplicantId ? t.accounts.find(a => a.id === cur.voidApplicantId)?.name ?? "—" : "—"
      return (
        <ReadonlyBox title="作废申请待审核" tone="amber">
          <div>作废申请待审核（在 待作废审核 页签处理）。</div>
          <div style={{ marginTop: 4 }}>发起人：{applicant} · {voidOriginLabel(cur.voidOrigin)}</div>
          {cur.voidReason && <div style={{ marginTop: 4 }}>申请理由：{cur.voidReason}</div>}
        </ReadonlyBox>
      )
    }
    if (!inVerifyDomain) {
      return (
        <ReadonlyBox title={`本案已流转至「${SUBSTAGE_LABEL[cur.subStage]}」`}>
          {cur.result ? `处理结果：${RESULT_LABEL[cur.result]}。` : ""}请返回列表，在对应页签继续查看与办理。
        </ReadonlyBox>
      )
    }
    return <ReadonlyBox title={`当前环节：${SUBSTAGE_LABEL[cur.subStage]}`}>当前由 {handlerLabel(t, cur)} 办理。</ReadonlyBox>
  }

  return (
    <div style={{ flex: 1, display: "flex", flexDirection: "column", overflow: "hidden", backgroundColor: T.bg, minHeight: 0 }}>
      {/* ① 大标题区 */}
      <div style={{ padding: "10px 16px 12px", borderBottom: `1px solid ${T.border}`, backgroundColor: T.card, boxShadow: T.shadow, flexShrink: 0 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <button onClick={onBack} style={{ background: "none", border: "none", cursor: "pointer", color: T.textMuted, fontSize: 12, padding: 0 }}>
            ← 返回
          </button>
          <span style={{ fontFamily: T.mono, fontSize: 12, color: T.primary }}>{cur.id}</span>
          <span style={pill(T.primary)}>{SUBSTAGE_LABEL[cur.subStage]}</span>
          <span style={pill(lvC)}>{cur.level}</span>
          <span style={{ marginLeft: "auto", fontSize: 11, color: T.textMuted }}>{cur.source} · {isLocalLoopPath(cur.path) ? "属地直派" : "人工派发"}</span>
        </div>
        <div style={{ marginTop: 8, display: "flex", alignItems: "baseline", gap: 10 }}>
          <span style={{ fontSize: 17, fontWeight: 700, color: T.text }}>{cur.type.minor}</span>
          <span style={{ fontSize: 12, color: T.textMuted }}>{cur.locationDesc}</span>
        </div>
      </div>

      {/* 主体：左主列 + 320px 决策栏 */}
      <div style={{ flex: 1, display: "grid", gridTemplateColumns: "1fr 320px", maxWidth: 1180, margin: "0 auto", width: "100%", overflow: "hidden", gap: 12, padding: 12, minHeight: 0 }}>
        {/* 左主列 */}
        <div style={{ overflowY: "auto", display: "flex", flexDirection: "column", gap: 12, minHeight: 0 }}>
          {/* ② 三图对照 */}
          <Card style={{ padding: 12 }}>
            <VerifyCompare
              afterUrls={gridUrls} afterBadge={gridBadge}
              cameraName={cur.camera ?? null} cameraUrl={cameraUrl}
              fieldUrls={fieldUrls} fieldBadge={fieldBadge}
              tab={tab} onTab={setTab} idx={idx} onIdx={setIdx}
            />
          </Card>

          {/* ③ 人员提交 */}
          <Card style={{ padding: 14 }}>
            <SectionLabel>人员提交</SectionLabel>
            <SubmissionCards
              gridSubmits={gridSubmits} fieldReturns={fieldRecs}
              onPick={grp => {
                if (grp === "after" && gridUrls.length) { setTab("after"); setIdx(0) }
                if (grp === "field" && fieldUrls.length) { setTab("field"); setIdx(fieldUrls.length - 1) }
              }}
            />
          </Card>

          {/* ④ 首屏关键信息 */}
          <Card style={{ padding: 14 }}>
            <SectionLabel>关键信息</SectionLabel>
            <InfoRow label="来源" value={`${cur.source}${cur.sources.length > 1 ? `（含 ${cur.sources.length} 份来源凭证）` : ""}`} />
            <InfoRow label="类型" value={`${cur.type.category} · ${cur.type.major} · ${cur.type.minor}`} />
            <InfoRow label="等级" value={cur.level} />
            <InfoRow label="责任单位" value={orgName(t, cur.orgId)} />
            <InfoRow label="办理方" value={handlerLabel(t, cur)} />
            <InfoRow label="处置轮次" value={roundsLabel(cur)} />
            <InfoRow label="空间" value={cur.spatialUnit} />
            <InfoRow label="位置" value={cur.locationDesc} />
            <InfoRow label="办理方式" value={isLocalLoopPath(cur.path) ? "属地直派" : "人工派发"} />
            <InfoRow label="时限配置" value={lim.disposal != null || lim.check != null ? `处置 ${lim.disposal ?? "—"} 小时 / 核查 ${lim.check ?? "—"} 小时` : "未配置"} />
          </Card>

          {/* ⑤ 办理留痕 */}
          <Card style={{ padding: 14 }}>
            <SectionLabel>办理留痕</SectionLabel>
            <TraceTimeline c={cur} />
          </Card>
        </div>

        {/* 右栏决策面板 */}
        <Card style={{ display: "flex", flexDirection: "column", overflowY: "auto", padding: 16, minHeight: 0 }}>
          <AgentJudgment
            title="Agent 核查建议（仅供核查人参考）"
            suggestion={cur.aiVerdict?.suggestion ?? "影像与处置说明已齐备，请人工核对对照效果"}
            basis={cur.aiVerdict ? [{ text: cur.aiVerdict.text }] : [{ text: "处置前后影像已归集，暂无比对结论" }]}
          />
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
          {/* 工作流信息：环节 + 有效耗时 + 暂停扣除明细 */}
          <div style={{ border: `1px solid ${T.border}`, borderRadius: 8, backgroundColor: T.card2, padding: "10px 11px", marginBottom: 12, display: "flex", flexDirection: "column", gap: 5, fontSize: 11, color: T.textMuted }}>
            <div style={{ fontSize: 11, fontWeight: 700, color: T.text }}>工作流信息</div>
            <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
              <span style={{ fontSize: 10, width: 64, flexShrink: 0 }}>当前核查环节</span>
              <span style={{ fontSize: 11, color: T.text }}>{SUBSTAGE_LABEL[cur.subStage]}</span>
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
              <span style={{ fontSize: 10, width: 64, flexShrink: 0 }}>有效已耗时</span>
              <span style={{ fontFamily: T.mono, fontSize: 11, color: T.text, fontWeight: 600 }}>{wf.effectiveText}</span>
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
              <span style={{ fontSize: 10, width: 64, flexShrink: 0 }}>累计时长</span>
              <span style={{ fontFamily: T.mono, fontSize: 11 }}>{wf.totalText}</span>
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
              <span style={{ fontSize: 10, width: 64, flexShrink: 0 }}>暂停扣除</span>
              <span style={{ fontSize: 11, color: T.amber, fontWeight: 600 }}>{wf.pausedText}</span>
            </div>
            {wf.pauseItems.length > 0 && (
              <div style={{ display: "flex", flexDirection: "column", gap: 3, paddingTop: 4, borderTop: `1px dashed ${T.border}` }}>
                {wf.pauseItems.map((p, i) => (
                  <div key={i} style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
                    <span style={{ fontSize: 10.5 }}>{p.label}</span>
                    <span style={{ fontSize: 10.5, fontFamily: T.mono }}>{p.durationText}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
          {/* 决策动作区：全宽沉底，随右栏滚动常驻可见 */}
          <div style={{
            position: "sticky", bottom: 0, zIndex: 2,
            margin: "auto -16px -16px", padding: "12px 16px 16px",
            backgroundColor: T.panelSolid, borderTop: `1px solid ${T.border}`,
            borderBottomLeftRadius: 14, borderBottomRightRadius: 14,
          }}>
            {renderDecision()}
          </div>
        </Card>
      </div>
    </div>
  )
}

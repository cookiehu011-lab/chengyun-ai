// V2.0 待作废审核全屏详情页 — 100% 复用 V1.3 VoidDecisionPage 原生结构（申请信息卡/证据/关键信息表/留痕/右栏 320px 决策面板），挂载 V2.0 案件数据与动作
import { useEffect, useState, type CSSProperties } from "react"
import type { CaseRec } from "../types"
import { useV20 } from "../store"
import {
  T, withAlpha, Card, SectionLabel, ImageGallery,
} from "../native"
import { fmtTime } from "../ui"
import {
  SUBSTAGE_LABEL, currentOpenMs, slaStatus, handlerLabel, can,
  fmtDur, accountTag, voidOriginLabel, isLocalLoopPath,
} from "./shared"

/* ───── 样式常量（V1.3 决策栏同款） ───── */

const LEVEL_STYLE: Record<CaseRec["level"], { fg: string; bg: string }> = {
  严重: { fg: T.red, bg: "rgba(228,94,88,0.08)" },
  较重: { fg: T.amber, bg: "rgba(255,122,66,0.08)" },
  一般: { fg: T.primary, bg: "rgba(50,109,255,0.08)" },
}

const solidBtn = (color: string, ok: boolean): CSSProperties => ({
  width: "100%", padding: 11, backgroundColor: ok ? color : T.border,
  color: T.cardSolid, border: "none", borderRadius: 6,
  cursor: ok ? "pointer" : "not-allowed", fontSize: 13, fontWeight: 600,
})

const ghostBtn = (color: string, borderColor: string): CSSProperties => ({
  width: "100%", padding: 10, backgroundColor: "transparent", color,
  border: `1px solid ${borderColor}`, borderRadius: 6, cursor: "pointer", fontSize: 13,
})

const areaStyle: CSSProperties = {
  width: "100%", boxSizing: "border-box", padding: "8px 10px", backgroundColor: T.card,
  border: `1px solid ${T.border}`, borderRadius: 6, color: T.text, fontSize: 12,
  resize: "none", fontFamily: "inherit", outline: "none",
}

/* ───── 关键信息表（V1.3 字段表样式） ───── */

function InfoRows({ rows }: { rows: { label: string; value: string }[] }) {
  return (
    <div>
      {rows.map(r => (
        <div key={r.label} style={{ display: "flex", alignItems: "center", gap: 12, padding: "8px 0", borderBottom: `1px solid ${T.border}` }}>
          <span style={{ fontSize: 11, color: T.textMuted, width: 76, flexShrink: 0 }}>{r.label}</span>
          <span style={{ fontSize: 12, color: T.text, flex: 1, minWidth: 0 }}>{r.value}</span>
        </div>
      ))}
    </div>
  )
}

/* ───── 办理留痕时间线（V1.3 时间线样式） ───── */

interface TraceRow { key: string; at: number; color: string; actor: string; action: string; detail?: string }

function traceRowsOf(c: CaseRec): TraceRow[] {
  const rows: TraceRow[] = []
  c.sources.forEach((s, i) => {
    rows.push({
      key: `src-${i}`, at: s.at, color: T.primary,
      actor: s.reporter || s.source,
      action: i === 0 ? `${s.source}上报 · 立案接入` : "同案并入来源上报",
      detail: `源单号 ${s.sourceNo}${i > 0 ? "（多源合案并入本案）" : ""}`,
    })
  })
  for (const e of c.timeline) {
    rows.push({ key: e.id, at: e.at, color: T.green, actor: e.actorName, action: e.action, detail: e.detail })
  }
  for (const s of c.sla) {
    if (s.pausedBy) rows.push({ key: s.id, at: s.start, color: T.amber, actor: "计时账本", action: `${s.label} · 计时暂停`, detail: `暂停原因：${s.pausedBy}` })
  }
  return rows.sort((a, b) => a.at - b.at)
}

function TraceList({ rows }: { rows: TraceRow[] }) {
  return (
    <div style={{ position: "relative", paddingLeft: 22 }}>
      <div style={{ position: "absolute", left: 8, top: 8, bottom: 8, width: 2, borderRadius: 1, backgroundColor: T.border }} />
      {rows.map(r => (
        <div key={r.key} style={{ position: "relative", marginBottom: 14 }}>
          <div style={{
            position: "absolute", left: -22, top: 4, width: 12, height: 12, borderRadius: "50%",
            backgroundColor: r.color, border: `2px solid ${T.cardSolid}`,
            boxShadow: `0 0 0 1px ${withAlpha(r.color, 0.5)}, 0 0 10px ${withAlpha(r.color, 0.32)}`,
          }} />
          <div style={{ padding: "10px 12px", backgroundColor: T.card2, borderRadius: 10, border: `1px solid ${T.border}` }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: r.detail ? 5 : 0, flexWrap: "wrap" }}>
              <span style={{ fontSize: 12, fontWeight: 700, color: T.text }}>{r.action}</span>
              <span style={{
                fontSize: 10, padding: "2px 7px", borderRadius: 8, fontWeight: 700,
                backgroundColor: withAlpha(r.color, 0.08), color: r.color, border: `1px solid ${withAlpha(r.color, 0.15)}`,
              }}>{r.actor}</span>
              <span style={{ marginLeft: "auto", fontSize: 10, color: T.textMuted, fontFamily: T.mono }}>{fmtTime(r.at)}</span>
            </div>
            {r.detail && <div style={{ fontSize: 11, color: T.textMuted, lineHeight: 1.6 }}>{r.detail}</div>}
          </div>
        </div>
      ))}
    </div>
  )
}

/* ───── 驳回落点提示（与作废退回逻辑一致，仅提示文案） ───── */

function rejectTargetLabel(c: CaseRec): string {
  const repeat = c.voidOrigin === "FROM_REPEAT" ? "重复立案关联已撤销，" : ""
  if (c.voidOrigin === "FROM_CLOSE_REVIEW") return `${repeat}④结案审核`
  if (c.subStage === "ACCEPT_VOID_REVIEW") return `${repeat}①受理办理（原受理人继续派发）`
  return `${repeat}③现场处置（恢复处置计时）`
}

/* ───── 主组件 ───── */

export default function VoidDetail({ c, onBack }: { c: CaseRec; onBack: () => void }) {
  const { t, me, act } = useV20()

  // 计时每 30 秒自动刷新一次
  const [, setTick] = useState(0)
  useEffect(() => {
    const id = setInterval(() => setTick(x => x + 1), 30000)
    return () => clearInterval(id)
  }, [])

  const [rejecting, setRejecting] = useState(false)
  const [note, setNote] = useState("")

  /* 换案时重置面板状态 */
  useEffect(() => {
    setRejecting(false); setNote("")
  }, [c.id])

  /* 证据与信息 */
  const occur = c.sources[0]
  const occurUrls = occur?.imgs ?? []
  const times = c.sources.map(s => s.at)
  const earliestAt = times.length ? Math.min(...times) : c.createdAt
  const latestAt = times.length ? Math.max(...times) : c.createdAt

  const sla = slaStatus(t, c)
  const trace = traceRowsOf(c)
  const applicant = c.voidApplicantId ? t.accounts.find(a => a.id === c.voidApplicantId) : undefined
  const applicantName = applicant?.name ?? "—"
  const applied = [...c.timeline].reverse().find(e => e.action.includes("申请作废"))
  const applyAt = applied?.at ?? c.createdAt

  const isSelf = !!me && !!c.voidApplicantId && me.id === c.voidApplicantId
  const canVoid = can(t, me?.id, "verify:approve_void")

  /* 暂停计时说明：根据发起环节精准展示（修复处置期发起作废却显示保持待受理的文案错位） */
  const pausedVoidSeg = c.sla.find(x => x.end == null && x.pausedBy === "作废审核")
  const pauseNote = c.voidOrigin === "FROM_DISPOSE"
    ? "作废审核中 · 现场处置计时已暂停，驳回后恢复原处置人计时"
    : c.voidOrigin === "FROM_CLOSE_REVIEW"
      ? "作废审核中 · 结案核查计时已暂停，驳回后回结案审核"
      : pausedVoidSeg
        ? `作废审核中 · ${pausedVoidSeg.kind}计时已暂停`
        : "作废审核中 · 案件保持待受理，待审核人审批"

  const header = (
    <div style={{ padding: "10px 16px", borderBottom: `1px solid ${T.border}`, backgroundColor: T.card, display: "flex", alignItems: "center", gap: 12, flexShrink: 0, boxShadow: T.shadow }}>
      <button type="button" onClick={onBack} style={{ background: "none", border: "none", cursor: "pointer", color: T.textMuted, fontSize: 12, padding: 0 }}>← 返回列表</button>
      <span style={{ fontFamily: T.mono, fontSize: 12, fontWeight: 700, color: T.primary }}>#{c.id}</span>
      <span style={{ fontSize: 12, color: T.text, fontWeight: 600 }}>{c.type.minor}</span>
      <span style={{ fontSize: 10, padding: "2px 7px", borderRadius: 4, backgroundColor: LEVEL_STYLE[c.level].bg, color: LEVEL_STYLE[c.level].fg, fontWeight: 700 }}>{c.level}</span>
      <span style={{ fontSize: 10, padding: "2px 7px", borderRadius: 4, backgroundColor: "rgba(255,122,66,0.1)", color: T.orange, fontWeight: 700 }}>{SUBSTAGE_LABEL[c.subStage]}</span>
      <span style={{ marginLeft: "auto", fontSize: 11, color: T.textMuted }}>{c.source} · {c.spatialUnit}</span>
    </div>
  )

  const applyCard = (
    <Card style={{ padding: 14 }}>
      <SectionLabel>作废申请</SectionLabel>
      <div style={{ padding: "10px 12px", backgroundColor: withAlpha(T.amber, 0.04), border: `1px solid ${withAlpha(T.amber, 0.18)}`, borderRadius: 7 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", marginBottom: 6 }}>
          <div style={{
            width: 22, height: 22, borderRadius: "50%", background: `linear-gradient(135deg,${T.primary},${T.accent})`,
            display: "flex", alignItems: "center", justifyContent: "center", fontSize: 10, fontWeight: 700,
            color: T.cardSolid, flexShrink: 0,
          }}>{applicantName.slice(0, 1)}</div>
          <span style={{ fontSize: 12, fontWeight: 500, color: T.text }}>{applicantName}</span>
          <span style={{ fontSize: 10, color: T.textMuted }}>
            {applicant ? `· ${accountTag(t, applicant.id)} · ` : "· "}{fmtTime(applyAt)}
          </span>
        </div>
        <div style={{ fontSize: 12, color: T.text, lineHeight: 1.6 }}>{c.voidReason || "（未填写原因）"}</div>
        <div style={{ fontSize: 10, color: T.textMuted, marginTop: 6 }}>申请环节：{voidOriginLabel(c.voidOrigin)}</div>
        {c.repeatMainNo && (
          <div style={{ fontSize: 11, color: T.text, marginTop: 6, lineHeight: 1.6 }}>
            重复立案（关联保留主案 <span style={{ fontFamily: T.mono, color: T.primary, fontWeight: 600 }}>{c.repeatMainNo}</span>）：材料并入主案办理，本案批准作废后从总办件中扣除。
          </div>
        )}
      </div>
    </Card>
  )

  const evidenceCard = (
    <Card style={{ padding: 12 }}>
      <SectionLabel>现场证据</SectionLabel>
      {occurUrls.length > 0 ? (
        <>
          <div style={{ fontSize: 10.5, color: T.textMuted, marginBottom: 6 }}>{occur!.source} · {fmtTime(occur!.at)}</div>
          <ImageGallery urls={occurUrls} />
        </>
      ) : (
        <ImageGallery urls={[]} />
      )}
    </Card>
  )

  const infoCard = (
    <Card style={{ padding: 14 }}>
      <SectionLabel>案件信息</SectionLabel>
      <InfoRows rows={[
        { label: "来源", value: c.sources.length > 1 ? `${c.source} 等 ${c.sources.length} 个来源` : c.source },
        { label: "分类", value: c.type.category },
        { label: "大类", value: c.type.major },
        { label: "小类", value: c.type.minor },
        { label: "事件等级", value: c.level },
        { label: "空间单元", value: c.spatialUnit },
        { label: "位置描述", value: c.locationDesc },
        { label: "办理方式", value: isLocalLoopPath(c.path) ? "属地直派" : "人工派发" },
        { label: "发生时间", value: fmtTime(earliestAt) },
        { label: "来源时间", value: fmtTime(latestAt) },
      ]} />
    </Card>
  )

  const traceCard = (
    <Card style={{ padding: 14 }}>
      <SectionLabel>办理留痕</SectionLabel>
      {trace.length === 0
        ? <div style={{ fontSize: 11, color: T.textMuted }}>暂无留痕记录。</div>
        : <TraceList rows={trace} />}
    </Card>
  )

  /* ── 右栏决策区主体（紧凑流式排布，消除中部 380px 巨大空白空洞） ── */
  const decisionBody = () => {
    if (isSelf) {
      return (
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <div style={{ padding: 12, border: `1px solid ${withAlpha(T.amber, 0.25)}`, borderRadius: 8, backgroundColor: withAlpha(T.amber, 0.05) }}>
            <div style={{ fontSize: 12, fontWeight: 600, color: T.amber, marginBottom: 5 }}>申请人不可自行审批</div>
            <div style={{ fontSize: 11, color: T.textMuted, lineHeight: 1.7 }}>
              本作废申请由你的账号发起。作废申请实行审核人与申请人分离，请由其他具审批权限的审核人处理。
            </div>
          </div>
          <button type="button" style={{ ...solidBtn(T.primary, false), opacity: 0.45, cursor: "not-allowed" }} disabled>同意作废（进档案·终态）</button>
          <button type="button" style={{ ...ghostBtn(T.red, withAlpha(T.red, 0.35)), opacity: 0.45, cursor: "not-allowed" }} disabled>驳回作废申请</button>
        </div>
      )
    }

    if (canVoid) {
      return (
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <div style={{ padding: "10px 12px", borderRadius: 8, backgroundColor: T.card2, border: `1px solid ${T.border}`, fontSize: 11, color: T.textMuted, lineHeight: 1.65 }}>
            <div><b style={{ color: T.text }}>发起人：</b>{applicantName}（{voidOriginLabel(c.voidOrigin)}）</div>
            <div style={{ marginTop: 3 }}><b style={{ color: T.text }}>驳回落点：</b>{rejectTargetLabel(c)}</div>
          </div>
          {rejecting ? (
            <>
              <textarea value={note} onChange={e => setNote(e.target.value)} placeholder="驳回意见（必填），请说明驳回理由…" rows={3} style={areaStyle} autoFocus />
              <button type="button" style={solidBtn(T.red, !!note.trim())} disabled={!note.trim()}
                onClick={() => { if (note.trim()) { setRejecting(false); setNote(""); act.voidReject(c.id) } }}>确认驳回并退回</button>
              <button type="button" style={ghostBtn(T.textMuted, T.border)} onClick={() => { setRejecting(false); setNote("") }}>取消</button>
            </>
          ) : (
            <>
              <button type="button" style={solidBtn(T.primary, true)} onClick={() => act.voidApprove(c.id)}>同意作废（归档）</button>
              <button type="button" style={ghostBtn(T.text, T.borderStrong)} onClick={() => setRejecting(true)}>驳回作废申请</button>
            </>
          )}
        </div>
      )
    }

    return (
      <div style={{ padding: 12, border: `1px solid ${T.border}`, borderRadius: 8, backgroundColor: T.card2 }}>
        <div style={{ fontSize: 12, fontWeight: 600, color: T.text, marginBottom: 5 }}>当前环节由 {handlerLabel(t, c)} 办理</div>
        <div style={{ fontSize: 11, color: T.textMuted, lineHeight: 1.7 }}>
          你的账号无作废审批权限，本详情仅可查阅。
        </div>
      </div>
    )
  }

  return (
    <div style={{ flex: 1, display: "flex", flexDirection: "column", backgroundColor: T.bg, overflow: "hidden", minHeight: 0 }}>
      {header}
      <div style={{ flex: 1, display: "grid", gridTemplateColumns: "1fr 320px", maxWidth: 1180, margin: "0 auto", width: "100%", overflow: "hidden", gap: 12, padding: 12, minHeight: 0 }}>
        <div style={{ overflow: "auto", display: "flex", flexDirection: "column", gap: 12, minHeight: 0 }}>
          {applyCard}
          {evidenceCard}
          {infoCard}
          {traceCard}
        </div>
        <Card style={{ display: "flex", flexDirection: "column", overflow: "auto", padding: 16, minHeight: 0 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 10 }}>
            <span style={{ fontSize: 10, padding: "2px 8px", borderRadius: 4, backgroundColor: "rgba(255,122,66,0.08)", color: T.orange, fontWeight: 700 }}>待审作废申请</span>
            <span style={{ marginLeft: "auto", fontFamily: T.mono, fontSize: 11, color: T.text }}>{fmtDur(currentOpenMs(c))}</span>
          </div>
          <div style={{
            fontSize: 11, padding: "6px 10px", borderRadius: 6, marginBottom: 12,
            border: `1px solid ${withAlpha(T.amber, 0.2)}`, backgroundColor: withAlpha(T.amber, 0.05), color: T.amber,
          }}>
            {pauseNote}
          </div>
          <div style={{ padding: 12, border: `1px solid ${T.border}`, borderRadius: 8, backgroundColor: T.card2, marginBottom: 14 }}>
            <div style={{ fontSize: 12, fontWeight: 600, color: T.text, marginBottom: 5 }}>Agent 建议</div>
            <div style={{ fontSize: 11, color: T.textMuted, lineHeight: 1.7 }}>
              建议核对申请依据与现场材料：{voidOriginLabel(c.voidOrigin)}。
              <br />若批准，案件进入已作废终态并归档；若驳回，案件回到{rejectTargetLabel(c)}继续办理。
            </div>
          </div>
          {decisionBody()}
        </Card>
      </div>
    </div>
  )
}

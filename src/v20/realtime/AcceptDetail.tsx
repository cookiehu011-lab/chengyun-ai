// V2.0 待受理全屏详情页 — 100% 复用 V1.3 CaseDecisionPage 原生结构（大标题区/三图对照/Agent判定/关键信息表/办理留痕/右栏 320px 决策面板），挂载 V2.0 案件数据与动作
import { useEffect, useMemo, useState, type CSSProperties } from "react"
import type { CaseRec } from "../types"
import { useV20 } from "../store"
import { matchDispatchRule } from "../matching"
import {
  T, withAlpha, Card, SectionLabel, ImageGallery, AgentJudgment, eventImage,
} from "../native"
import { fmtTime } from "../ui"
import {
  SUBSTAGE_LABEL, currentOpenMs, slaStatus, handlerLabel, can, tenantHasAction,
  fmtDur, voidOriginLabel, isLocalLoopPath,
} from "./shared"
import VoidApplyForm from "./VoidApplyForm"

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

const inputStyle: CSSProperties = {
  width: "100%", boxSizing: "border-box", padding: "5px 8px", border: `1px solid ${T.border}`,
  borderRadius: 5, fontSize: 12, color: T.text, backgroundColor: T.card, outline: "none",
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

/* ───── 主组件 ───── */

export default function AcceptDetail({ c, onBack }: { c: CaseRec; onBack: () => void }) {
  const { t, me, act } = useV20()
  const meId = me?.id

  // 计时每 30 秒自动刷新一次
  const [, setTick] = useState(0)
  useEffect(() => {
    const id = setInterval(() => setTick(x => x + 1), 30000)
    return () => clearInterval(id)
  }, [])

  /* 派发规则演算 */
  const m = matchDispatchRule(t, c.source, c.type, c.spatialUnit)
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

  /* 表单/面板状态 */
  const [orgId, setOrgId] = useState(defaultOrg)
  const [panel, setPanel] = useState<null | "invalid" | "void" | "natural">(null)
  const [invalidReason, setInvalidReason] = useState("")
  const [naturalReason, setNaturalReason] = useState("")
  const [dutyNote, setDutyNote] = useState("")
  const [updLevel, setUpdLevel] = useState<CaseRec["level"]>(c.level)
  const [updLoc, setUpdLoc] = useState(c.locationDesc)
  const [updMinor, setUpdMinor] = useState(c.type.minor)
  const [postName, setPostName] = useState("")

  /* 同案核对 / 同屏比图 / 线索并入 */
  const [cmpStreet, setCmpStreet] = useState(c.spatialUnit)
  const [cmpQ, setCmpQ] = useState("")
  const [cmpTarget, setCmpTarget] = useState<null | { title: string; sub: string; urls: string[]; minor: string }>(null)
  const [mergeClueId, setMergeClueId] = useState<string | null>(null)
  const [mergeNote, setMergeNote] = useState("")
  const [mergeMsg, setMergeMsg] = useState<null | { ok: boolean; text: string }>(null)

  /* 换案时重置面板状态并同步最新字段 */
  useEffect(() => {
    setPanel(null); setInvalidReason(""); setNaturalReason(""); setDutyNote("")
    setOrgId(defaultOrg); setUpdLevel(c.level); setUpdLoc(c.locationDesc); setUpdMinor(c.type.minor)
    setCmpStreet(c.spatialUnit); setCmpQ(""); setCmpTarget(null)
    setMergeClueId(null); setMergeNote(""); setMergeMsg(null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [c.id])

  /* 多源同案候选：疑似同案中同类型、未结案、未被合并的案件 */
  const mergeCandidates = useMemo(
    () => (c.suspectIds ?? [])
      .map(id => t.cases.find(x => x.id === id))
      .filter((x): x is CaseRec => !!x && !x.mergedInto && x.status !== "ENDED" && x.type.minor === c.type.minor),
    [c, t],
  )

  /* 证据与信息 */
  const occur = c.sources[0]
  const occurUrls = occur?.imgs ?? []
  const times = c.sources.map(s => s.at)
  const earliestAt = times.length ? Math.min(...times) : c.createdAt
  const latestAt = times.length ? Math.max(...times) : c.createdAt

  /* 承接岗位：与所选承办单位联动，取可执行处置的岗位 */
  const postOptions = useMemo(
    () => t.posts.filter(p => p.orgId === orgId && t.roles.find(r => r.id === p.roleId)?.actions.includes("dispose:execute")),
    [t, orgId],
  )
  useEffect(() => {
    setPostName(postOptions[0]?.name ?? "")
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orgId])

  /* 人工同案核对：同街道/片区 + 近 24 小时 + 在办及待受理（排除本案件与并案从属案），并含待受理线索池线索 */
  const cmpStreets = useMemo(() => {
    const set = new Set<string>([c.spatialUnit])
    t.cases.forEach(x => set.add(x.spatialUnit))
    t.clues.forEach(cl => set.add(cl.spatialUnit))
    return [...set]
  }, [t, c])

  const cmpQuery = cmpQ.trim().toLowerCase()
  const sameCases = useMemo(() => t.cases
    .filter(x => x.id !== c.id && !x.mergedInto && x.spatialUnit === cmpStreet
      && x.status !== "ENDED"
      && Date.now() - Math.max(x.createdAt, ...x.sources.map(s => s.at)) < 86400000
      && (!cmpQuery || x.id.toLowerCase().includes(cmpQuery) || x.locationDesc.toLowerCase().includes(cmpQuery)))
    .sort((a, b) => b.createdAt - a.createdAt),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [t, c, cmpStreet, cmpQuery],
  )

  const sameClues = useMemo(() => t.clues
    .filter(cl => cl.status === "待审核" && !cl.mergedInto && cl.spatialUnit === cmpStreet
      && Date.now() - cl.at < 86400000
      && (!cmpQuery || cl.id.toLowerCase().includes(cmpQuery) || cl.locationDesc.toLowerCase().includes(cmpQuery)))
    .sort((a, b) => b.at - a.at),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [t, cmpStreet, cmpQuery],
  )

  const doMergeClue = (clueId: string) => {
    const r = act.mergeClueIntoCase(clueId, c.id, mergeNote.trim() || "同片区人工核对并入主案")
    if (r.ok) {
      setMergeMsg({ ok: true, text: "已并入主案：该线索移出待受理池，来源凭证随本案留痕，总办件只计 1。" })
      setMergeClueId(null); setMergeNote("")
    } else {
      setMergeMsg({ ok: false, text: r.reason ?? "并入未成功，请稍后重试。" })
    }
  }

  const sla = slaStatus(t, c)
  const trace = traceRowsOf(c)
  const applicantName = c.voidApplicantId ? t.accounts.find(a => a.id === c.voidApplicantId)?.name ?? "—" : "—"

  const readOnly = (extra?: string) => (
    <div style={{ padding: 12, border: `1px solid ${T.border}`, borderRadius: 8, backgroundColor: T.card2 }}>
      <div style={{ fontSize: 12, fontWeight: 600, color: T.text, marginBottom: 5 }}>当前环节由 {handlerLabel(t, c)} 办理</div>
      <div style={{ fontSize: 11, color: T.textMuted, lineHeight: 1.7 }}>
        {extra ?? "你的账号在当前环节无办理权限，本详情仅可查阅。"}
      </div>
    </div>
  )

  const slaBar = (
    <div style={{
      fontSize: 11, padding: "6px 10px", borderRadius: 6, marginBottom: 12,
      border: `1px solid ${sla.over ? withAlpha(T.red, 0.2) : sla.warn ? withAlpha(T.amber, 0.2) : T.border}`,
      backgroundColor: sla.over ? withAlpha(T.red, 0.05) : sla.warn ? withAlpha(T.amber, 0.05) : T.card2,
      color: sla.over ? T.red : sla.warn ? T.amber : T.textMuted,
    }}>
      处置时限 · {sla.label}
    </div>
  )

  const header = (
    <div style={{ padding: "10px 16px", borderBottom: `1px solid ${T.border}`, backgroundColor: T.card, display: "flex", alignItems: "center", gap: 12, flexShrink: 0, boxShadow: T.shadow }}>
      <button onClick={onBack} style={{ background: "none", border: "none", cursor: "pointer", color: T.textMuted, fontSize: 12, padding: 0 }}>← 返回列表</button>
      <span style={{ fontFamily: T.mono, fontSize: 12, color: T.primary }}>#{c.id}</span>
      <span style={{ fontSize: 12, color: T.text, fontWeight: 500 }}>{c.type.minor}</span>
      <span style={{ fontSize: 10, padding: "2px 7px", borderRadius: 4, backgroundColor: LEVEL_STYLE[c.level].bg, color: LEVEL_STYLE[c.level].fg, fontWeight: 700 }}>{c.level}</span>
      <span style={{ fontSize: 10, padding: "2px 7px", borderRadius: 4, backgroundColor: withAlpha(T.primary, 0.08), color: T.primary, fontWeight: 700 }}>{SUBSTAGE_LABEL[c.subStage]}</span>
      <span style={{ marginLeft: "auto", fontSize: 11, color: T.textMuted }}>{c.source} · {c.spatialUnit}</span>
    </div>
  )

  const factCard = (
    <Card style={{ padding: 14 }}>
      <SectionLabel>发现事实与标准</SectionLabel>
      <InfoRows rows={[
        { label: "来源渠道", value: c.source },
        { label: "源单号", value: occur?.sourceNo ?? "—" },
        { label: "发生位置", value: c.locationDesc },
        { label: "上报时间", value: occur ? fmtTime(occur.at) : fmtTime(c.createdAt) },
      ]} />
      <div style={{ marginTop: 12 }}>
        <div style={{ fontSize: 11, color: T.textMuted, marginBottom: 6 }}>上报影像</div>
        <ImageGallery urls={occurUrls} />
      </div>
    </Card>
  )

  const specialCard = c.specialTask ? (
    <div style={{ padding: "12px 14px", borderRadius: 8, border: `1px solid ${withAlpha(T.primary, 0.28)}`, backgroundColor: withAlpha(T.primary, 0.05) }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 8, flexWrap: "wrap" }}>
        <span style={{ fontSize: 12, fontWeight: 700, color: T.primary }}>专项任务 · {c.specialTask.name}</span>
        <span style={{ fontSize: 10, padding: "1px 8px", borderRadius: 999, fontWeight: 700, backgroundColor: withAlpha(T.primary, 0.1), color: T.primary }}>专项检查</span>
      </div>
      <InfoRows rows={[
        { label: "指定检查点位", value: c.specialTask.points },
        { label: "检查范围要求", value: c.specialTask.scope },
      ]} />
    </div>
  ) : null

  const suggestChipStyle = (changed: boolean): CSSProperties => ({
    fontSize: 10, padding: "1px 8px", borderRadius: 999, fontWeight: 700, whiteSpace: "nowrap",
    backgroundColor: changed ? withAlpha(T.primary, 0.1) : withAlpha(T.primary, 0.05),
    color: changed ? T.primary : T.textMuted,
    border: `1px solid ${changed ? withAlpha(T.primary, 0.35) : withAlpha(T.primary, 0.12)}`,
  })

  const confirmLabel: CSSProperties = { fontSize: 11.5, color: T.text, fontWeight: 600 }

  const sameCaseCard = (
    <Card style={{ padding: 14 }}>
      <SectionLabel>人工同案核对 · 同片区近 24 小时在办及待受理</SectionLabel>
      <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 10, flexWrap: "wrap" }}>
        <select value={cmpStreet} onChange={e => setCmpStreet(e.target.value)} style={{ ...inputStyle, width: 180, flexShrink: 0 }}>
          {cmpStreets.map(s => <option key={s} value={s}>{s}</option>)}
        </select>
        <input value={cmpQ} onChange={e => setCmpQ(e.target.value)} placeholder="按路名 / 案号筛选…" style={{ ...inputStyle, flex: 1, minWidth: 140 }} />
      </div>
      {sameCases.length === 0 && sameClues.length === 0 ? (
        <div style={{ fontSize: 11, color: T.textMuted, padding: "10px 0" }}>
          该片区近 24 小时无在办及待受理同案，待受理线索池中亦无可并入线索。
        </div>
      ) : (
        <div>
          {sameClues.map(cl => (
            <div key={cl.id} style={{ borderTop: `1px dashed ${T.border}`, padding: "9px 0" }}>
              <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                <img
                  src={cl.imgs[0] ?? eventImage(cl.minor)}
                  alt={cl.minor}
                  style={{ width: 46, height: 34, borderRadius: 5, objectFit: "cover", border: `1px solid ${T.border}`, flexShrink: 0, backgroundColor: T.card2 }}
                />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                    <span style={{ fontFamily: T.mono, fontSize: 11.5, color: T.primary, fontWeight: 600 }}>{cl.id}</span>
                    <span style={{ fontSize: 10, padding: "1px 7px", borderRadius: 4, fontWeight: 700, backgroundColor: withAlpha(T.amber, 0.1), color: T.amber }}>线索 · 待受理</span>
                    {cl.camera && <span style={{ fontSize: 10, color: T.textMuted }}>相机识别</span>}
                  </div>
                  <div style={{ fontSize: 10.5, color: T.textMuted, marginTop: 2, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                    {cl.minor} · {cl.locationDesc} · 待受理岗领取
                  </div>
                </div>
                <span style={{ fontSize: 10, color: T.textMuted, fontFamily: T.mono, flexShrink: 0 }}>{fmtTime(cl.at)}</span>
                <button
                  onClick={() => setCmpTarget({ title: cl.id, sub: `${cl.minor} · ${cl.locationDesc}`, urls: cl.imgs, minor: cl.minor })}
                  style={{ padding: "4px 10px", backgroundColor: "transparent", color: T.primary, border: `1px solid ${withAlpha(T.primary, 0.35)}`, borderRadius: 5, fontSize: 11, cursor: "pointer", flexShrink: 0, whiteSpace: "nowrap" }}
                >同屏比图</button>
                <button
                  onClick={() => { setMergeClueId(mergeClueId === cl.id ? null : cl.id); setMergeNote(""); setMergeMsg(null) }}
                  style={{ padding: "4px 10px", backgroundColor: T.primary, color: T.cardSolid, border: "none", borderRadius: 5, fontSize: 11, fontWeight: 600, cursor: "pointer", flexShrink: 0, whiteSpace: "nowrap" }}
                >并入该主案</button>
              </div>
              {mergeClueId === cl.id && (
                <div style={{ marginTop: 8, padding: "9px 10px", border: `1px solid ${withAlpha(T.purple, 0.3)}`, borderRadius: 6, backgroundColor: withAlpha(T.purple, 0.04), display: "flex", flexDirection: "column", gap: 6 }}>
                  <div style={{ fontSize: 11, color: T.textMuted, lineHeight: 1.6 }}>
                    并入后该线索移出待受理池，来源凭证随本案留痕，总办件只计 1。
                  </div>
                  <textarea value={mergeNote} onChange={e => setMergeNote(e.target.value)} placeholder="并入备注（选填），如：同一点位重复上报…" rows={2} style={areaStyle} />
                  <div style={{ display: "flex", gap: 8 }}>
                    <button
                      onClick={() => doMergeClue(cl.id)}
                      style={{ flex: 1, padding: "7px 0", backgroundColor: T.primary, color: T.cardSolid, border: "none", borderRadius: 5, fontSize: 12, fontWeight: 600, cursor: "pointer" }}
                    >确认并入</button>
                    <button
                      onClick={() => { setMergeClueId(null); setMergeNote("") }}
                      style={{ flex: 1, padding: "7px 0", backgroundColor: "transparent", color: T.textMuted, border: `1px solid ${T.border}`, borderRadius: 5, fontSize: 12, cursor: "pointer" }}
                    >取消</button>
                  </div>
                </div>
              )}
            </div>
          ))}
          {sameCases.map(s => (
            <div key={s.id} style={{ borderTop: `1px dashed ${T.border}`, padding: "9px 0" }}>
              <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                <img
                  src={s.sources[0]?.imgs[0] ?? eventImage(s.type.minor)}
                  alt={s.type.minor}
                  style={{ width: 46, height: 34, borderRadius: 5, objectFit: "cover", border: `1px solid ${T.border}`, flexShrink: 0, backgroundColor: T.card2 }}
                />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                    <span style={{ fontFamily: T.mono, fontSize: 11.5, color: T.primary, fontWeight: 600 }}>{s.id}</span>
                    <span style={{ fontSize: 10, padding: "1px 7px", borderRadius: 4, fontWeight: 700, backgroundColor: T.card2, color: T.textMuted }}>{SUBSTAGE_LABEL[s.subStage]}</span>
                  </div>
                  <div style={{ fontSize: 10.5, color: T.textMuted, marginTop: 2, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                    {s.type.minor} · {s.locationDesc} · {handlerLabel(t, s)}
                  </div>
                </div>
                <span style={{ fontSize: 10, color: T.textMuted, fontFamily: T.mono, flexShrink: 0 }}>{fmtTime(Math.max(s.createdAt, ...s.sources.map(x => x.at)))}</span>
                <button
                  onClick={() => setCmpTarget({ title: s.id, sub: `${s.type.minor} · ${s.locationDesc}`, urls: s.sources[0]?.imgs ?? [], minor: s.type.minor })}
                  style={{ padding: "4px 10px", backgroundColor: "transparent", color: T.primary, border: `1px solid ${withAlpha(T.primary, 0.35)}`, borderRadius: 5, fontSize: 11, cursor: "pointer", flexShrink: 0, whiteSpace: "nowrap" }}
                >同屏比图</button>
              </div>
              <div style={{ fontSize: 10, color: T.textMuted, marginTop: 4, lineHeight: 1.5 }}>
                如属重复立案，请在其详情申请作废并关联本主案。
              </div>
            </div>
          ))}
          {mergeMsg && (
            <div style={{ marginTop: 8, fontSize: 11, lineHeight: 1.6, color: mergeMsg.ok ? T.green : T.amber }}>{mergeMsg.text}</div>
          )}
        </div>
      )}
    </Card>
  )

  const agentCard = (
    <Card style={{ padding: 14 }}>
      <AgentJudgment
        suggestion={c.subStage === "ACCEPT_POOL"
          ? defaultOrg ? `建议领取受理，预计派发至${t.orgs.find(o => o.id === defaultOrg)?.name ?? ""}（${isLocalLoopPath(m.path) ? "属地直派" : "人工派发"}）` : "建议领取受理，派发去向需人工确认"
          : defaultOrg ? `建议派发至${t.orgs.find(o => o.id === defaultOrg)?.name ?? ""}（${isLocalLoopPath(m.path) ? "属地直派" : "人工派发"}）` : "建议人工选择责任单位后派发"}
        basis={[
          { text: `类型识别：${c.type.category} / ${c.type.major} / ${c.type.minor}，等级「${c.level}」` },
          { text: `位置定位：${c.locationDesc}（空间单元 ${c.spatialUnit}）` },
          { text: `派发演算：${m.ruleSummary}`, warn: m.status !== "MATCHED" },
          ...(mergeCandidates.length > 0
            ? [{ text: `多源比对：存在 ${mergeCandidates.length} 条同类型在办候选，可合案处理`, warn: false }]
            : []),
        ]}
      />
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
        { label: "办理路径", value: isLocalLoopPath(m.path) ? "属地直派" : "人工派发" },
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

  const orgChanged = !!orgId && orgId !== defaultOrg
  const levelChanged = updLevel !== c.level
  const locChanged = updLoc.trim() !== c.locationDesc
  const infoDirty = levelChanged || locChanged

  const confirmCard = (
    <Card style={{ padding: 14 }}>
      <SectionLabel>由你确认立案信息与责任</SectionLabel>
      <div style={{ fontSize: 11, color: T.textMuted, lineHeight: 1.6, marginBottom: 10 }}>
        系统已给出建议值，请逐项核对；修改保存后即真实落库并留痕，承办单位与承接岗位随「确认立案并派发」生效。
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <div>
          <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 4 }}>
            <span style={confirmLabel}>承办单位</span>
            {defaultOrg
              ? <span style={suggestChipStyle(orgChanged)}>{orgChanged ? "已修改" : "建议值 · 待确认"}</span>
              : <span style={suggestChipStyle(true)}>需人工选择</span>}
          </div>
          <select value={orgId} onChange={e => setOrgId(e.target.value)} style={inputStyle}>
            <option value="">请选择承办单位…</option>
            {orgs.map(o => <option key={o.id} value={o.id}>{o.name}</option>)}
          </select>
        </div>
        <div>
          <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 4 }}>
            <span style={confirmLabel}>承接岗位（联动）</span>
            {orgId && postName && <span style={{ fontSize: 10, color: T.textMuted }}>派发后由该岗位承接处置</span>}
          </div>
          <select value={postName} onChange={e => setPostName(e.target.value)} style={inputStyle} disabled={!orgId}>
            <option value="">{orgId ? "请选择承接岗位…" : "请先选择承办单位"}</option>
            {postOptions.map(p => <option key={p.id} value={p.name}>{p.name}</option>)}
          </select>
        </div>
        <div>
          <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 4 }}>
            <span style={confirmLabel}>事件等级</span>
            {levelChanged && <span style={suggestChipStyle(true)}>已修改</span>}
          </div>
          <select value={updLevel} onChange={e => setUpdLevel(e.target.value as CaseRec["level"])} style={inputStyle}>
            <option value="一般">一般</option><option value="较重">较重</option><option value="严重">严重</option>
          </select>
        </div>
        <div>
          <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 4 }}>
            <span style={confirmLabel}>位置描述</span>
            {locChanged && <span style={suggestChipStyle(true)}>已修改</span>}
          </div>
          <input value={updLoc} onChange={e => setUpdLoc(e.target.value)} style={inputStyle} />
        </div>
        <button
          style={{ ...solidBtn(T.primary, infoDirty), marginTop: 2 }}
          disabled={!infoDirty}
          onClick={() => act.acceptUpdate(c.id, { level: updLevel, locationDesc: updLoc, minor: updMinor })}
        >保存信息修改（落库）</button>
        <div style={{ fontSize: 10, color: T.textMuted, lineHeight: 1.6 }}>
          确认无误后在右侧完成派发；无需立案或需作废的，按右侧流程办理。
        </div>
      </div>
    </Card>
  )

  /* ── 右栏决策区主体 ── */
  const decisionBody = () => {
    if (c.subStage === "ACCEPT_POOL") {
      if (can(t, meId, "accept:dispatch")) {
        return (
          <>
            <div style={{ padding: 12, border: `1px solid ${T.border}`, borderRadius: 8, backgroundColor: T.card2, marginBottom: 12 }}>
              <div style={{ fontSize: 12, fontWeight: 700, color: T.text, marginBottom: 5 }}>待受理池 · 待领取</div>
              <div style={{ fontSize: 11, color: T.textMuted, lineHeight: 1.7 }}>
                领取后进入受理办理，由你确认派发去向；按受理岗配置的批次上限成批领取。
              </div>
            </div>
            <div style={{ marginTop: "auto", display: "flex", flexDirection: "column", gap: 8 }}>
              <button style={solidBtn(T.primary, true)} onClick={() => act.claimAcceptBatch()}>领取并受理</button>
              {panel === "natural" ? (
                <>
                  <div style={{ fontSize: 11, color: T.textMuted, lineHeight: 1.6 }}>确认后案件归入 结案 · 自然消散，理由必填留痕。</div>
                  <textarea value={naturalReason} onChange={e => setNaturalReason(e.target.value)} placeholder="自然消散理由（必填）…" rows={2} style={areaStyle} />
                  <button style={solidBtn(T.green, !!naturalReason.trim())} disabled={!naturalReason.trim()}
                    onClick={() => { const r = naturalReason.trim(); setPanel(null); setNaturalReason(""); act.naturalClose(c.id, r) }}>确认自然消散并结案</button>
                  <button style={ghostBtn(T.textMuted, T.border)} onClick={() => { setPanel(null); setNaturalReason("") }}>取消</button>
                </>
              ) : (
                <button style={ghostBtn(T.textMuted, T.border)} onClick={() => setPanel("natural")}>确认自然消散并结案</button>
              )}
            </div>
          </>
        )
      }
      return readOnly()
    }

    if (c.subStage === "ACCEPT_HANDLING") {
      if (!can(t, meId, "accept:dispatch")) return readOnly()

      const handling = (
        <>
          {/* 派发区 */}
          <div style={{ padding: 12, border: `1px solid ${T.border}`, borderRadius: 8, backgroundColor: T.card2, marginBottom: 12 }}>
            <div style={{ fontSize: 12, fontWeight: 700, color: T.text, marginBottom: 8 }}>派发</div>
            <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap", marginBottom: 8 }}>
              <span style={{
                fontSize: 10, padding: "1px 8px", borderRadius: 999, fontWeight: 700,
                backgroundColor: withAlpha(isLocalLoopPath(m.path) ? T.green : T.primary, 0.1),
                color: isLocalLoopPath(m.path) ? T.green : T.primary,
              }}>{isLocalLoopPath(m.path) ? "属地 · 直派" : "人工派发"}</span>
              {m.status !== "MATCHED" && (
                <span style={{ fontSize: 10, padding: "1px 8px", borderRadius: 999, fontWeight: 700, backgroundColor: withAlpha(T.amber, 0.1), color: T.amber }}>
                  {m.status === "CONFLICT" ? "规则重复 · 转人工派发" : "未命中规则 · 人工派发"}
                </span>
              )}
            </div>
            <div style={{ fontSize: 11, color: T.textMuted, lineHeight: 1.6, padding: "6px 8px", border: `1px dashed ${T.border}`, borderRadius: 6, marginBottom: 8 }}>
              {m.ruleSummary}
            </div>
            <select value={orgId} onChange={e => setOrgId(e.target.value)} style={inputStyle}>
              <option value="">请选择责任单位…</option>
              {orgs.map(o => <option key={o.id} value={o.id}>{o.name}（{o.post}）</option>)}
            </select>
            <button style={{ ...solidBtn(T.primary, !!orgId), marginTop: 8 }} disabled={!orgId} onClick={() => act.dispatchCase(c.id, orgId)}>确认立案并派发</button>
          </div>

          {/* 多源同案比对 */}
          {mergeCandidates.length > 0 && (
            <div style={{ padding: 12, border: `1px solid ${withAlpha(T.purple, 0.3)}`, borderRadius: 8, backgroundColor: withAlpha(T.purple, 0.04), marginBottom: 12 }}>
              <div style={{ fontSize: 12, fontWeight: 700, color: T.text, marginBottom: 5 }}>多源同案比对</div>
              <div style={{ fontSize: 11, color: T.textMuted, lineHeight: 1.6, marginBottom: 6 }}>
                同类型在办候选案件，合并后总办件只计 1，多份来源凭证保留在本案（本案为主案）。
              </div>
              {mergeCandidates.map(s => (
                <div key={s.id} style={{ display: "flex", alignItems: "center", gap: 8, padding: "7px 0", borderTop: `1px dashed ${T.border}` }}>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 12, color: T.text }}>
                      <span style={{ fontFamily: T.mono, color: T.purple }}>{s.id}</span> · {s.type.minor}
                    </div>
                    <div style={{ fontSize: 10, color: T.textMuted }}>{s.locationDesc} · {fmtTime(s.createdAt)}</div>
                  </div>
                  <button
                    onClick={() => act.mergeCase(c.id, s.id)}
                    style={{ padding: "5px 12px", backgroundColor: T.primary, color: T.cardSolid, border: "none", borderRadius: 5, fontSize: 11, fontWeight: 600, cursor: "pointer", flexShrink: 0 }}
                  >合并</button>
                </div>
              ))}
            </div>
          )}

          {/* 次级动作组（展开式行内表单，V1.3 决策栏样式） */}
          <div style={{ marginTop: "auto", display: "flex", flexDirection: "column", gap: 8 }}>
            {panel === "invalid" ? (
              <>
                <div style={{ fontSize: 11, color: T.textMuted, lineHeight: 1.6 }}>无需立案后案件进档案·无效，原因必填留痕。</div>
                <textarea value={invalidReason} onChange={e => setInvalidReason(e.target.value)} placeholder="无需立案原因（必填），如：重复上报 / 误报 / 非本辖区问题…" rows={3} style={areaStyle} autoFocus />
                <button style={solidBtn(T.red, !!invalidReason.trim())} disabled={!invalidReason.trim()}
                  onClick={() => { const r = invalidReason.trim(); setPanel(null); setInvalidReason(""); act.acceptInvalid(c.id, r) }}>确认无需立案</button>
                <button style={ghostBtn(T.textMuted, T.border)} onClick={() => { setPanel(null); setInvalidReason("") }}>取消</button>
              </>
            ) : panel === "void" ? (
              <VoidApplyForm
                hint="受理时申请作废：状态保持待受理，转作废审核环节审批；选「重复立案（关联保留主案）」时可填关联主案号。"
                submitLabel="提交作废申请"
                accent="amber"
                onSubmit={(r, mainNo) => { setPanel(null); act.acceptVoidApply(c.id, r, mainNo) }}
                onCancel={() => setPanel(null)}
              />
            ) : panel === "natural" ? (
              <>
                <div style={{ fontSize: 11, color: T.textMuted, lineHeight: 1.6 }}>经核实问题已消除或无需办理的，确认后案件归入 结案 · 自然消散。</div>
                <textarea value={naturalReason} onChange={e => setNaturalReason(e.target.value)} placeholder="自然消散理由（必填），如：现场核查问题已消除 / 重复上报已归并…" rows={3} style={areaStyle} autoFocus />
                {!naturalReason.trim() && <div style={{ fontSize: 10, color: T.amber }}>填写理由后才能确认结案。</div>}
                <button style={solidBtn(T.green, !!naturalReason.trim())} disabled={!naturalReason.trim()}
                  onClick={() => { const r = naturalReason.trim(); setPanel(null); setNaturalReason(""); act.naturalClose(c.id, r) }}>确认自然消散并结案</button>
                <button style={ghostBtn(T.textMuted, T.border)} onClick={() => { setPanel(null); setNaturalReason("") }}>取消</button>
              </>
            ) : (
              <>
                {c.specialTask && (
                  <button style={solidBtn(T.green, true)} onClick={() => act.acceptSpecialNoIssue(c.id)}>专项无问题（归档）</button>
                )}
                <button style={ghostBtn(T.green, withAlpha(T.green, 0.35))} onClick={() => setPanel("natural")}>确认自然消散并结案</button>
                <button style={ghostBtn(T.red, withAlpha(T.red, 0.35))} onClick={() => setPanel("invalid")}>无需立案（不立案归档）</button>
                <button style={ghostBtn(T.amber, withAlpha(T.amber, 0.35))} onClick={() => setPanel("void")}>申请作废</button>
                {tenantHasAction(t, "accept:review") && (
                  <button style={ghostBtn(T.primary, withAlpha(T.primary, 0.35))} onClick={() => act.acceptDutyReview(c.id)}>转值班长复核</button>
                )}
              </>
            )}
          </div>
        </>
      )
      return handling
    }

    if (c.subStage === "ACCEPT_DUTY_REVIEW") {
      if (can(t, meId, "accept:review")) {
        return (
          <>
            <div style={{ padding: 12, border: `1px solid ${withAlpha(T.amber, 0.2)}`, borderRadius: 8, backgroundColor: withAlpha(T.amber, 0.04), marginBottom: 12 }}>
              <div style={{ fontSize: 12, fontWeight: 600, color: T.amber, marginBottom: 5 }}>值班长复核</div>
              <div style={{ fontSize: 11, color: T.textMuted, lineHeight: 1.7 }}>
                受理人已确认案件信息并申请复核。通过后回到受理办理继续派发；退回修改将退回受理人调整。
              </div>
            </div>
            <div style={{ marginTop: "auto", display: "flex", flexDirection: "column", gap: 8 }}>
              <textarea value={dutyNote} onChange={e => setDutyNote(e.target.value)} placeholder="复核意见（退回时必填，通过可选）…" rows={3} style={areaStyle} />
              <button style={solidBtn(T.primary, true)} onClick={() => { const n = dutyNote.trim(); setDutyNote(""); act.dutyDecide(c.id, true, n) }}>通过，继续办理</button>
              <button style={solidBtn(T.red, !!dutyNote.trim())} disabled={!dutyNote.trim()}
                onClick={() => { const n = dutyNote.trim(); setDutyNote(""); act.dutyDecide(c.id, false, n) }}>退回修改</button>
            </div>
          </>
        )
      }
      return readOnly()
    }

    if (c.subStage === "ACCEPT_VOID_REVIEW") {
      return (
        <div style={{ padding: 12, border: `1px solid ${withAlpha(T.amber, 0.2)}`, borderRadius: 8, backgroundColor: withAlpha(T.amber, 0.04) }}>
          <div style={{ fontSize: 12, fontWeight: 600, color: T.amber, marginBottom: 5 }}>作废申请审核中</div>
          <div style={{ fontSize: 11, color: T.text, lineHeight: 1.8 }}>
            {voidOriginLabel(c.voidOrigin)} · 申请人 {applicantName}
            <br />作废原因：{c.voidReason || "—"}
            <br />审核通过案件将作废归档；驳回后恢复受理办理。审批操作请由持有作废审核权限的账号在「待作废审核」页签进行。
          </div>
        </div>
      )
    }

    return readOnly()
  }

  return (
    <div style={{ flex: 1, display: "flex", flexDirection: "column", backgroundColor: T.bg, overflow: "hidden", minHeight: 0 }}>
      {header}
      <div style={{ flex: 1, display: "grid", gridTemplateColumns: "1fr 320px", maxWidth: 1180, margin: "0 auto", width: "100%", overflow: "hidden", gap: 12, padding: 12, minHeight: 0 }}>
        <div style={{ overflow: "auto", display: "flex", flexDirection: "column", gap: 12, minHeight: 0 }}>
          {factCard}
          {specialCard}
          {sameCaseCard}
          {agentCard}
          {(c.subStage === "ACCEPT_POOL" || c.subStage === "ACCEPT_HANDLING") && confirmCard}
          {infoCard}
          {traceCard}
        </div>
        <Card style={{ display: "flex", flexDirection: "column", overflow: "auto", padding: 16, minHeight: 0 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 10 }}>
            <span style={{ fontSize: 10, padding: "2px 8px", borderRadius: 4, backgroundColor: withAlpha(T.primary, 0.08), color: T.primary, fontWeight: 700 }}>{SUBSTAGE_LABEL[c.subStage]}</span>
            <span style={{ marginLeft: "auto", fontFamily: T.mono, fontSize: 11, color: T.text }}>{fmtDur(currentOpenMs(c))}</span>
          </div>
          {slaBar}
          {decisionBody()}
        </Card>
      </div>

      {/* 同屏比图弹窗：本案件与候选影像并排对照 */}
      {cmpTarget && (
        <div
          onClick={() => setCmpTarget(null)}
          style={{ position: "fixed", inset: 0, zIndex: 90, backgroundColor: "rgba(15,23,42,0.45)", display: "flex", alignItems: "center", justifyContent: "center", padding: 20 }}
        >
          <div
            onClick={e => e.stopPropagation()}
            style={{ width: 780, maxWidth: "94vw", backgroundColor: T.card, borderRadius: 12, border: `1px solid ${T.border}`, boxShadow: T.shadow, overflow: "hidden" }}
          >
            <div style={{ padding: "12px 16px", borderBottom: `1px solid ${T.border}`, display: "flex", alignItems: "center", gap: 10 }}>
              <span style={{ fontSize: 13, fontWeight: 700, color: T.text }}>同屏比图</span>
              <span style={{ fontSize: 11, color: T.textMuted }}>本案件与候选影像并排对照</span>
              <button onClick={() => setCmpTarget(null)} style={{ marginLeft: "auto", background: "none", border: "none", cursor: "pointer", color: T.textMuted, fontSize: 12 }}>关闭</button>
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12, padding: 14 }}>
              <div>
                <div style={{ fontSize: 11, color: T.textMuted, marginBottom: 6 }}>本案件 · {c.id}</div>
                <img
                  src={occurUrls[0] ?? eventImage(c.type.minor)}
                  alt="本案件影像"
                  style={{ width: "100%", borderRadius: 8, display: "block", border: `1px solid ${T.border}`, backgroundColor: T.card2 }}
                />
              </div>
              <div>
                <div style={{ fontSize: 11, color: T.textMuted, marginBottom: 6 }}>候选 · {cmpTarget.title}</div>
                <img
                  src={cmpTarget.urls[0] ?? eventImage(cmpTarget.minor)}
                  alt="候选影像"
                  style={{ width: "100%", borderRadius: 8, display: "block", border: `1px solid ${T.border}`, backgroundColor: T.card2 }}
                />
              </div>
            </div>
            <div style={{ padding: "0 14px 12px", fontSize: 10.5, color: T.textMuted }}>{cmpTarget.sub}</div>
          </div>
        </div>
      )}
    </div>
  )
}

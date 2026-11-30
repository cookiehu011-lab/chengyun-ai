// V2.0 待受理全屏详情页 — 100% 复用 V1.3 CaseDecisionPage 原生结构（大标题区/三图对照/Agent判定/关键信息表/办理留痕/右栏 320px 决策面板），挂载 V2.0 案件数据与动作
import { useEffect, useMemo, useState, type CSSProperties } from "react"
import type { CaseRec } from "../types"
import { useV20 } from "../store"
import { matchDispatchRule } from "../matching"
import {
  T, withAlpha, Card, SectionLabel, ImageGallery, AgentJudgment, EvidenceCompare,
  type EvidenceTab,
} from "../native"
import { fmtTime } from "../ui"
import {
  SUBSTAGE_LABEL, currentOpenMs, slaStatus, handlerLabel, can, tenantHasAction,
  fmtDur, voidOriginLabel,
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

const inputStyle: CSSProperties = {
  width: "100%", boxSizing: "border-box", padding: "5px 8px", border: `1px solid ${T.border}`,
  borderRadius: 5, fontSize: 12, color: T.text, backgroundColor: T.card, outline: "none",
}

const fieldLabel: CSSProperties = { fontSize: 11, color: T.textMuted, marginBottom: 4 }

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
  const [panel, setPanel] = useState<null | "invalid" | "void" | "update">(null)
  const [invalidReason, setInvalidReason] = useState("")
  const [voidReason, setVoidReason] = useState("")
  const [dutyNote, setDutyNote] = useState("")
  const [updLevel, setUpdLevel] = useState<CaseRec["level"]>(c.level)
  const [updLoc, setUpdLoc] = useState(c.locationDesc)
  const [updMinor, setUpdMinor] = useState(c.type.minor)

  /* 换案时重置面板状态并同步最新字段 */
  useEffect(() => {
    setPanel(null); setInvalidReason(""); setVoidReason(""); setDutyNote("")
    setOrgId(defaultOrg); setUpdLevel(c.level); setUpdLoc(c.locationDesc); setUpdMinor(c.type.minor)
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
  const [evTab, setEvTab] = useState<EvidenceTab>("after")
  const [evIdx, setEvIdx] = useState(0)
  const times = c.sources.map(s => s.at)
  const earliestAt = times.length ? Math.min(...times) : c.createdAt
  const latestAt = times.length ? Math.max(...times) : c.createdAt

  const sla = slaStatus(t, c)
  const trace = traceRowsOf(c)
  const applicantName = c.voidApplicantId ? t.accounts.find(a => a.id === c.voidApplicantId)?.name ?? "—" : "—"
  const minorOptions = Array.from(new Set([c.type.minor, ...t.stds.filter(s => s.status === "启用").map(s => s.minor)]))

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

  const evidenceCard = (
    <Card style={{ padding: 12 }}>
      <SectionLabel>原始上报影像</SectionLabel>
      {occurUrls.length > 0 ? (
        <EvidenceCompare
          occurringUrls={occurUrls}
          occurringBadge={`${occur!.source} · ${fmtTime(occur!.at)}`}
          gridUrls={[]} fieldUrls={[]} gridBadge="" fieldBadge=""
          tab={evTab} onTab={() => {}} idx={evIdx} onIdx={() => {}}
        />
      ) : (
        <ImageGallery urls={[]} />
      )}
    </Card>
  )

  const agentCard = (
    <Card style={{ padding: 14 }}>
      <AgentJudgment
        suggestion={c.subStage === "ACCEPT_POOL"
          ? defaultOrg ? `建议领取受理，预计派发至${t.orgs.find(o => o.id === defaultOrg)?.name ?? ""}（${m.path === "小循环" ? "小循环直派" : "大循环"}）` : "建议领取受理，派发去向需人工确认"
          : defaultOrg ? `建议派发至${t.orgs.find(o => o.id === defaultOrg)?.name ?? ""}（${m.path === "小循环" ? "小循环直派" : "大循环"}）` : "建议人工选择责任单位后派发"}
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
        { label: "办理路径", value: m.path === "小循环" ? "小循环（直派）" : "大循环" },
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
                backgroundColor: withAlpha(m.path === "小循环" ? T.green : T.primary, 0.1),
                color: m.path === "小循环" ? T.green : T.primary,
              }}>{m.path === "小循环" ? "小循环 · 直派" : "大循环"}</span>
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
            <button style={{ ...solidBtn(T.primary, !!orgId), marginTop: 8 }} disabled={!orgId} onClick={() => act.dispatchCase(c.id, orgId)}>确认派发</button>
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
                <div style={{ fontSize: 11, color: T.textMuted, lineHeight: 1.6 }}>不立案后案件进档案·无效，原因必填留痕。</div>
                <textarea value={invalidReason} onChange={e => setInvalidReason(e.target.value)} placeholder="不立案原因（必填），如：重复上报 / 误报 / 非本辖区问题…" rows={3} style={areaStyle} autoFocus />
                <button style={solidBtn(T.red, !!invalidReason.trim())} disabled={!invalidReason.trim()}
                  onClick={() => { const r = invalidReason.trim(); setPanel(null); setInvalidReason(""); act.acceptInvalid(c.id, r) }}>确认不立案</button>
                <button style={ghostBtn(T.textMuted, T.border)} onClick={() => { setPanel(null); setInvalidReason("") }}>取消</button>
              </>
            ) : panel === "void" ? (
              <>
                <div style={{ fontSize: 11, color: T.textMuted, lineHeight: 1.6 }}>受理时申请作废：状态保持待受理，转作废审核环节审批。</div>
                <textarea value={voidReason} onChange={e => setVoidReason(e.target.value)} placeholder="作废原因（必填），如：非本辖区 / 重复案件 / 已自行解决…" rows={3} style={areaStyle} autoFocus />
                <button style={solidBtn(T.amber, !!voidReason.trim())} disabled={!voidReason.trim()}
                  onClick={() => { const r = voidReason.trim(); setPanel(null); setVoidReason(""); act.acceptVoidApply(c.id, r) }}>提交作废申请</button>
                <button style={ghostBtn(T.textMuted, T.border)} onClick={() => { setPanel(null); setVoidReason("") }}>取消</button>
              </>
            ) : panel === "update" ? (
              <>
                <div style={{ fontSize: 11, color: T.textMuted, lineHeight: 1.6 }}>修改受理信息（等级 / 位置 / 小类），修改将留痕。</div>
                <div>
                  <div style={fieldLabel}>事件等级</div>
                  <select value={updLevel} onChange={e => setUpdLevel(e.target.value as CaseRec["level"])} style={inputStyle}>
                    <option value="一般">一般</option><option value="较重">较重</option><option value="严重">严重</option>
                  </select>
                </div>
                <div>
                  <div style={fieldLabel}>位置描述</div>
                  <input value={updLoc} onChange={e => setUpdLoc(e.target.value)} style={inputStyle} />
                </div>
                <div>
                  <div style={fieldLabel}>事件小类</div>
                  <select value={updMinor} onChange={e => setUpdMinor(e.target.value)} style={inputStyle}>
                    {minorOptions.map(mo => <option key={mo} value={mo}>{mo}</option>)}
                  </select>
                </div>
                <button style={solidBtn(T.primary, true)} onClick={() => { setPanel(null); act.acceptUpdate(c.id, { level: updLevel, locationDesc: updLoc, minor: updMinor }) }}>保存修改</button>
                <button style={ghostBtn(T.textMuted, T.border)} onClick={() => setPanel(null)}>取消</button>
              </>
            ) : (
              <>
                {c.source === "专项点位" && (
                  <button style={solidBtn(T.green, true)} onClick={() => act.acceptSpecialNoIssue(c.id)}>专项到点无问题（归档）</button>
                )}
                <button style={ghostBtn(T.red, withAlpha(T.red, 0.35))} onClick={() => setPanel("invalid")}>判无效（不立案）</button>
                <button style={ghostBtn(T.amber, withAlpha(T.amber, 0.35))} onClick={() => setPanel("void")}>申请作废</button>
                <button style={ghostBtn(T.primary, withAlpha(T.primary, 0.35))} onClick={() => setPanel("update")}>修改信息</button>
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
          {evidenceCard}
          {agentCard}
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
    </div>
  )
}

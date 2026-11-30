// 待受理 Tab：批次领取 + 列表 + 中心登记/模拟接入 + 详情跳转
import React, { useMemo, useState } from "react"
import type { CaseRec, CaseSource, TenantState } from "../types"
import { V20Ctx, accountTag } from "../store"
import { agentPool, can, caseVisibleTo, currentOpenMs, fmtDur, handlerLabel, isOverdue, orgName, slaStatus } from "./shared"
import { Card, SectionTitle, Table, Td, Btn, ImgThumb, Field, TextInput, TextArea, Select, Tag, Modal, fmtTime, fmtClock, SearchBox } from "../ui"

interface Props {
  ctx: V20Ctx
  search: string
  onCaseClick: (c: CaseRec) => void
}

const SOURCE_OPTIONS: CaseSource[] = [
  "消防上报", "群众上报", "监督员上报", "中心登记", "专项点位", "街道自行发现",
]

export default function AcceptTab({ ctx, search, onCaseClick }: Props) {
  const { t, me, act } = ctx
  const meId = me?.id
  const pool = useMemo(() => agentPool(t, meId ?? ""), [t, meId])

  // 批次领取上限 & 上批未清
  const claimLimit = t.claims.find(c => c.id === "accept")?.count ?? 5
  const busyMyAccept = t.cases.some(c => c.subStage === "ACCEPT_HANDLING" && c.acceptorId === meId && !c.mergedInto)
  const poolCount = t.cases.filter(c => c.subStage === "ACCEPT_POOL" && !c.mergedInto && caseVisibleTo(t, meId, c)).length

  // 列表过滤：主池 + 办理中 + 值班长审核 + 受理期作废审核
  const rows = useMemo(() => {
    const base = t.cases
      .filter(c => !c.mergedInto && c.status === "PENDING_ACCEPT")
      .filter(c => caseVisibleTo(t, meId, c))
    if (!search.trim()) return base
    const s = search.trim().toLowerCase()
    return base.filter(c =>
      c.id.toLowerCase().includes(s) ||
      c.type.minor.toLowerCase().includes(s) ||
      c.source.toLowerCase().includes(s) ||
      c.locationDesc.toLowerCase().includes(s)
    )
  }, [t, meId, search])

  // 中心登记/模拟接入 对话框
  const [showRegister, setShowRegister] = useState(false)
  const [regSource, setRegSource] = useState<CaseSource>("中心登记")
  const [regMajor, setRegMajor] = useState("占道经营")
  const [regMinor, setRegMinor] = useState("店外经营")
  const [regLoc, setRegLoc] = useState("")
  const [regUnit, setRegUnit] = useState(t.meta.rootArea)
  const [regLevel, setRegLevel] = useState<CaseRec["level"]>("一般")
  const [regReporter, setRegReporter] = useState("")
  const [regDesc, setRegDesc] = useState("")

  const canClaimAccept = can(t, meId, "accept:dispatch")

  return (
    <>
      <Card style={{ marginBottom: 10 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 14, flexWrap: "wrap" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
            <div style={{ fontSize: 13, fontWeight: 600 }}>批次领取（上限 {claimLimit} 件/次）</div>
            <Tag c="var(--status-pending-case)">可领 {poolCount}</Tag>
            {busyMyAccept && <Tag c="var(--status-warning)">上批未清·禁领</Tag>}
          </div>
          <Btn v="primary" sm disabled={!canClaimAccept || busyMyAccept || poolCount === 0}
            onClick={() => { const n = act.claimAcceptBatch(); if (n > 0) { /* ok */ } }}>
            一键领取
          </Btn>
          <div style={{ flex: 1 }} />
          <Btn v="soft" sm onClick={() => setShowRegister(true)}>+ 中心登记 / 模拟接入</Btn>
        </div>
      </Card>

      <Card>
        <SectionTitle>
          待受理案件（{rows.length}）
        </SectionTitle>
        <Table cols={[
          { k: "id", label: "案号", w: 140 },
          { k: "src", label: "来源", w: 100 },
          { k: "img", label: "现场", w: 80 },
          { k: "type", label: "事件类型", w: 180 },
          { k: "lv", label: "等级", w: 60 },
          { k: "loc", label: "位置 / 空间单元", w: 260 },
          { k: "stage", label: "当前子阶段", w: 140 },
          { k: "handler", label: "处理人", w: 140 },
          { k: "sla", label: "SLA", w: 180 },
          { k: "act", label: "操作", w: 100 },
        ]} empty="当前账号无待受理案件">
          {rows.map(c => {
            const st = slaStatus(t, c)
            return (
              <tr key={c.id} onClick={() => onCaseClick(c)} style={{ cursor: "pointer" }}>
                <Td style={{ fontWeight: 600, color: "var(--primary)" }}>{c.id}</Td>
                <Td><Tag c="var(--primary)">{c.source}</Tag></Td>
                <Td><ImgThumb src={c.sources[0]?.imgs[0]} /></Td>
                <Td>
                  <div style={{ fontSize: 12, fontWeight: 600 }}>{c.type.minor}</div>
                  <div style={{ fontSize: 11, color: "var(--muted-foreground)" }}>{c.type.major}</div>
                </Td>
                <Td>
                  <Tag c={c.level === "严重" ? "var(--status-invalid)" : c.level === "较重" ? "var(--status-warning)" : "var(--muted-foreground)"}>
                    {c.level}
                  </Tag>
                </Td>
                <Td>
                  <div style={{ fontSize: 12 }}>{c.locationDesc}</div>
                  <div style={{ fontSize: 11, color: "var(--muted-foreground)" }}>{c.spatialUnit}</div>
                </Td>
                <Td>
                  <Tag c={c.subStage === "ACCEPT_VOID_REVIEW" ? "var(--status-aborted)" : c.subStage === "ACCEPT_DUTY_REVIEW" ? "var(--status-warning)" : "var(--status-pending-case)"}>
                    {c.subStage}
                  </Tag>
                </Td>
                <Td>
                  <div style={{ fontSize: 12 }}>{handlerLabel(t, c)}</div>
                </Td>
                <Td>
                  {st.over && <Tag c="var(--status-invalid)">超时 {st.label}</Tag>}
                  {!st.over && st.label !== "未设 SLA" && <Tag c={st.warn ? "var(--status-warning)" : "var(--status-closed)"}>{st.label}</Tag>}
                  {st.label === "未设 SLA" && <Tag c="var(--muted-foreground)">未设</Tag>}
                </Td>
                <Td>
                  {canClaimAccept && c.subStage === "ACCEPT_POOL" && (
                    <Btn v="primary" sm onClick={e => { e.stopPropagation(); act.claimAcceptBatch() }}>领取</Btn>
                  )}
                  {(c.subStage === "ACCEPT_HANDLING" || c.subStage === "ACCEPT_DUTY_REVIEW" || c.subStage === "ACCEPT_VOID_REVIEW") && (
                    <Btn v="ghost" sm onClick={e => { e.stopPropagation(); onCaseClick(c) }}>详情</Btn>
                  )}
                </Td>
              </tr>
            )
          })}
        </Table>
      </Card>

      {/* 中心登记 / 模拟接入 */}
      {showRegister && (
        <Modal w={680} title="中心登记 / 模拟接入" onClose={() => setShowRegister(false)} footer={
          <>
            <Btn v="ghost" onClick={() => setShowRegister(false)}>取消</Btn>
            <Btn v="primary" disabled={!regLoc.trim() || !regUnit.trim()}
              onClick={() => {
                act.registerCase({
                  source: regSource,
                  type: { category: "市容环境", major: regMajor, minor: regMinor },
                  level: regLevel,
                  locationDesc: regLoc.trim(),
                  spatialUnit: regUnit,
                  imgs: ["/event-images/trash-before.png"],
                  reporter: regReporter.trim() || undefined,
                  desc: regDesc.trim() || undefined,
                })
                setShowRegister(false)
              }}>
              生成案件
            </Btn>
          </>
        }>
          <Field label="来源" required>
            <Select value={regSource} onChange={e => setRegSource(e.target.value as CaseSource)}>
              {SOURCE_OPTIONS.map(s => <option key={s} value={s}>{s}</option>)}
            </Select>
          </Field>
          <div style={{ height: 10 }} />
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
            <Field label="事件大类" required>
              <TextInput value={regMajor} onChange={e => setRegMajor(e.target.value)} />
            </Field>
            <Field label="事件小类" required>
              <TextInput value={regMinor} onChange={e => setRegMinor(e.target.value)} />
            </Field>
          </div>
          <div style={{ height: 10 }} />
          <Field label="发生地点" required>
            <TextInput value={regLoc} onChange={e => setRegLoc(e.target.value)} placeholder="如：永外大街 42 号路边垃圾桶站" />
          </Field>
          <div style={{ height: 10 }} />
          <div style={{ display: "grid", gridTemplateColumns: "2fr 1fr 1fr", gap: 10 }}>
            <Field label="所属空间单元" required>
              <Select value={regUnit} onChange={e => setRegUnit(e.target.value)}>
                {Array.from(new Set([t.meta.rootArea, ...t.posts.flatMap(p => p.areas), ...t.orgs.map(o => o.name)])).map(a => (
                  <option key={a} value={a}>{a}</option>
                ))}
              </Select>
            </Field>
            <Field label="等级">
              <Select value={regLevel} onChange={e => setRegLevel(e.target.value as CaseRec["level"])}>
                <option value="一般">一般</option>
                <option value="较重">较重</option>
                <option value="严重">严重</option>
              </Select>
            </Field>
            <Field label="上报人">
              <TextInput value={regReporter} onChange={e => setRegReporter(e.target.value)} />
            </Field>
          </div>
          <div style={{ height: 10 }} />
          <Field label="情况描述">
            <TextArea value={regDesc} onChange={e => setRegDesc(e.target.value)} rows={2} />
          </Field>
        </Modal>
      )}
    </>
  )
}

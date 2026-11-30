// 待核查 Tab：6 核查子阶段 + 外场 + 作废审核 + 小循环负责人核查
import React, { useMemo } from "react"
import type { CaseRec } from "../types"
import { V20Ctx } from "../store"
import { accountTag } from "../store"
import { agentPool, can, caseVisibleTo, currentOpenMs, fmtDur, handlerLabel, isOverdue, orgName, postName, roundsLabel, slaStatus, SUBSTAGE_LABEL } from "./shared"
import { Card, SectionTitle, Table, Td, Btn, ImgThumb, Tag, fmtTime, fmtClock } from "../ui"

interface Props {
  ctx: V20Ctx
  search: string
  onCaseClick: (c: CaseRec) => void
}

/** 子阶段分组显示文案 */
const GROUP_LABEL: Record<string, string> = {
  VERIFY_UNIT_SELF: "① 待本单位自核",
  VERIFY_WAIT_APPLY_CLOSE: "② 自核通过·待申请结案",
  VERIFY_DISTRICT_CLOSE: "③ 区级审核结案",
  VERIFY_WAIT_SUPPLEMENT: "④ 缺材料·待补齐",
  VERIFY_FIELD_CHECK: "⑤ 外场核查中",
  VERIFY_VOID_REVIEW: "⑥ 待审作废申请",
  VERIFY_LOCAL_LOOP: "⑦ 小循环·负责人核查",
}

export default function VerifyTab({ ctx, search, onCaseClick }: Props) {
  const { t, me, act } = ctx
  const meId = me?.id

  const rows = useMemo(() => {
    const base = t.cases
      .filter(c => !c.mergedInto && c.subStage.startsWith("VERIFY"))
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

  // 批次领取：④ 区级审核结案中未分配 reviewerId 的
  const canClaimVerify = can(t, meId, "verify:approve_close")
  const verifyLimit = t.claims.find(c => c.id === "check")?.count ?? 4
  const claimableNow = t.cases.filter(c => c.subStage === "VERIFY_DISTRICT_CLOSE" && !c.verifyReviewerId && !c.mergedInto && caseVisibleTo(t, meId, c)).length

  /** 按子阶段分组渲染 */
  const bySubStage = useMemo(() => {
    const m = new Map<string, CaseRec[]>()
    for (const c of rows) {
      const arr = m.get(c.subStage) ?? []
      arr.push(c)
      m.set(c.subStage, arr)
    }
    // 按 spec 顺序排
    const order: string[] = [
      "VERIFY_UNIT_SELF", "VERIFY_WAIT_APPLY_CLOSE", "VERIFY_DISTRICT_CLOSE",
      "VERIFY_WAIT_SUPPLEMENT", "VERIFY_FIELD_CHECK", "VERIFY_VOID_REVIEW", "VERIFY_LOCAL_LOOP",
    ]
    const out: { key: string; label: string; cases: CaseRec[] }[] = []
    for (const k of order) {
      const cs = m.get(k)
      if (cs && cs.length > 0) out.push({ key: k, label: GROUP_LABEL[k], cases: cs })
    }
    return out
  }, [rows])

  return (
    <>
      <Card style={{ marginBottom: 10 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 14, flexWrap: "wrap" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
            <div style={{ fontSize: 13, fontWeight: 600 }}>核查批次领取（上限 {verifyLimit} 件/次）</div>
            <Tag c="var(--status-pending-inspect)">可领 {claimableNow}</Tag>
          </div>
          <Btn v="primary" sm disabled={!canClaimVerify || claimableNow === 0}
            onClick={() => act.claimVerifyBatch()}>一键领取</Btn>
          <div style={{ flex: 1 }} />
          <div style={{ fontSize: 11, color: "var(--muted-foreground)" }}>
            左侧三图对照 / AI 比对卡在详情抽屉中展示
          </div>
        </div>
      </Card>

      {bySubStage.length === 0 && (
        <Card><div style={{ fontSize: 13, color: "var(--muted-foreground)" }}>当前账号无待核查案件</div></Card>
      )}

      {bySubStage.map(group => (
        <Card key={group.key} style={{ marginBottom: 10 }}>
          <SectionTitle>
            <span>{group.label}（{group.cases.length}）</span>
          </SectionTitle>
          <Table cols={[
            { k: "id", label: "案号", w: 140 },
            { k: "img", label: "现场 / 回传", w: 130 },
            { k: "type", label: "事件类型", w: 170 },
            { k: "lv", label: "等级", w: 60 },
            { k: "org", label: "责任单位", w: 150 },
            { k: "handler", label: "处理人", w: 150 },
            { k: "round", label: "处置轮次", w: 100 },
            { k: "clock", label: "计时 / 暂停原因", w: 180 },
            { k: "sla", label: "SLA", w: 170 },
            { k: "act", label: "操作", w: 160 },
          ]} empty="—">
            {group.cases.map(c => {
              const st = slaStatus(t, c)
              const ms = currentOpenMs(c)
              const paused = c.sla.find(s => s.end === null && s.pausedBy)
              return (
                <tr key={c.id} onClick={() => onCaseClick(c)} style={{ cursor: "pointer" }}>
                  <Td style={{ fontWeight: 600, color: "var(--primary)" }}>{c.id}</Td>
                  <Td>
                    <div style={{ display: "flex", gap: 4 }}>
                      <ImgThumb src={c.sources[0]?.imgs[0]} title="发生中" />
                      {c.rounds.length > 0 && (
                        <ImgThumb src={c.rounds[c.rounds.length - 1].imgs[0]} title={`处置后·第${c.rounds.length}轮`} />
                      )}
                      {c.fieldReturns.length > 0 && (
                        <ImgThumb src={c.fieldReturns[c.fieldReturns.length - 1].imgs[0]} title="外场回传" />
                      )}
                    </div>
                  </Td>
                  <Td>
                    <div style={{ fontSize: 12, fontWeight: 600 }}>{c.type.minor}</div>
                    <div style={{ fontSize: 11, color: "var(--muted-foreground)" }}>{c.source}</div>
                  </Td>
                  <Td>
                    <Tag c={c.level === "严重" ? "var(--status-invalid)" : c.level === "较重" ? "var(--status-warning)" : "var(--muted-foreground)"}>
                      {c.level}
                    </Tag>
                  </Td>
                  <Td>
                    <div style={{ fontSize: 12 }}>{orgName(t, c.orgId)}</div>
                    <div style={{ fontSize: 11, color: "var(--muted-foreground)" }}>{c.path}</div>
                  </Td>
                  <Td>
                    <div style={{ fontSize: 12 }}>{handlerLabel(t, c)}</div>
                  </Td>
                  <Td>{roundsLabel(c)}</Td>
                  <Td>
                    {paused
                      ? <Tag c="var(--status-warning)">暂停·{paused.pausedBy}</Tag>
                      : c.sla.filter(s => s.end === null).length > 0
                        ? <Tag c={st.over ? "var(--status-invalid)" : "var(--status-closed)"}>{fmtDur(ms)}</Tag>
                        : <Tag c="var(--muted-foreground)">无计时</Tag>}
                  </Td>
                  <Td>
                    {st.over && <Tag c="var(--status-invalid)">超时 {st.label}</Tag>}
                    {!st.over && st.label !== "未设 SLA" && <Tag c={st.warn ? "var(--status-warning)" : "var(--status-closed)"}>{st.label}</Tag>}
                    {st.label === "未设 SLA" && <Tag c="var(--muted-foreground)">未设</Tag>}
                  </Td>
                  <Td onClick={e => e.stopPropagation()}>
                    <div style={{ display: "flex", gap: 4 }}>
                      <Btn v="ghost" sm onClick={() => onCaseClick(c)}>详情</Btn>
                      {canClaimVerify && c.subStage === "VERIFY_DISTRICT_CLOSE" && !c.verifyReviewerId && (
                        <Btn v="primary" sm onClick={() => act.claimVerifyBatch()}>领取</Btn>
                      )}
                    </div>
                  </Td>
                </tr>
              )
            })}
          </Table>
        </Card>
      ))}
    </>
  )
}

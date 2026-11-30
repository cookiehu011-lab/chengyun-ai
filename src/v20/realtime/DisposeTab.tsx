// 待处置 Tab：待认领 + 处置中
import React, { useMemo } from "react"
import type { CaseRec } from "../types"
import { V20Ctx } from "../store"
import { accountTag } from "../store"
import { agentPool, can, caseVisibleTo, currentOpenMs, fmtDur, handlerLabel, isOverdue, orgName, postName, roundsLabel, slaStatus } from "./shared"
import { Card, SectionTitle, Table, Td, Btn, ImgThumb, Tag, fmtTime, fmtClock } from "../ui"

interface Props {
  ctx: V20Ctx
  search: string
  onCaseClick: (c: CaseRec) => void
}

export default function DisposeTab({ ctx, search, onCaseClick }: Props) {
  const { t, me, act } = ctx
  const meId = me?.id
  const pool = useMemo(() => agentPool(t, meId ?? ""), [t, meId])

  const rows = useMemo(() => {
    const base = pool.groups.find(g => g.key === "dispose")?.cases ?? []
    if (!search.trim()) return base
    const s = search.trim().toLowerCase()
    return base.filter(c =>
      c.id.toLowerCase().includes(s) ||
      c.type.minor.toLowerCase().includes(s) ||
      c.source.toLowerCase().includes(s) ||
      c.locationDesc.toLowerCase().includes(s)
    )
  }, [pool, search])

  const canExecute = can(t, meId, "dispose:execute")
  const canReturn = can(t, meId, "dispose:return_accept")
  const canVoidApply = can(t, meId, "dispose:void_apply")
  const canEscalate = can(t, meId, "dispose:escalate")

  return (
    <Card>
      <SectionTitle>
        待处置案件（{rows.length}）
        <span style={{ fontSize: 11, fontWeight: 500, color: "var(--muted-foreground)", marginLeft: 8 }}>
          Web 端不放"提交处置完成"按钮（在 App）
        </span>
      </SectionTitle>
      <Table cols={[
        { k: "id", label: "案号", w: 140 },
        { k: "img", label: "现场 / 回传", w: 110 },
        { k: "type", label: "事件类型", w: 170 },
        { k: "lv", label: "等级", w: 60 },
        { k: "org", label: "责任单位 / 岗位", w: 180 },
        { k: "handler", label: "认领状态", w: 150 },
        { k: "round", label: "处置轮次", w: 100 },
        { k: "clock", label: "计时", w: 130 },
        { k: "sla", label: "SLA", w: 170 },
        { k: "act", label: "操作", w: 260 },
      ]} empty="当前账号无待处置案件">
        {rows.map(c => {
          const st = slaStatus(t, c)
          const ms = currentOpenMs(c)
          const isMine = c.subStage === "DISPOSE_DOING" && c.handlerId === meId
          return (
            <tr key={c.id} onClick={() => onCaseClick(c)} style={{ cursor: "pointer" }}>
              <Td style={{ fontWeight: 600, color: "var(--primary)" }}>{c.id}</Td>
              <Td>
                <div style={{ display: "flex", gap: 4 }}>
                  <ImgThumb src={c.sources[0]?.imgs[0]} />
                  {c.rounds.length > 0 && <ImgThumb src={c.rounds[c.rounds.length - 1].imgs[0]} />}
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
                <div style={{ fontSize: 11, color: "var(--muted-foreground)" }}>{postName(t, c.postId)} · {c.path}</div>
              </Td>
              <Td>
                <div style={{ fontSize: 12 }}>{handlerLabel(t, c)}</div>
              </Td>
              <Td>
                <div style={{ fontSize: 12 }}>{roundsLabel(c)}</div>
              </Td>
              <Td>
                {c.sla.filter(s => s.end === null && !s.pausedBy).length > 0
                  ? <Tag c={st.over ? "var(--status-invalid)" : "var(--status-closed)"}>{fmtDur(ms)}</Tag>
                  : <Tag c="var(--muted-foreground)">暂停</Tag>}
              </Td>
              <Td>
                {st.over && <Tag c="var(--status-invalid)">超时 {st.label}</Tag>}
                {!st.over && st.label !== "未设 SLA" && <Tag c={st.warn ? "var(--status-warning)" : "var(--status-closed)"}>{st.label}</Tag>}
                {st.label === "未设 SLA" && <Tag c="var(--muted-foreground)">未设</Tag>}
              </Td>
              <Td onClick={e => e.stopPropagation()}>
                <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
                  <Btn v="ghost" sm onClick={() => onCaseClick(c)}>详情</Btn>
                  {canExecute && c.subStage === "DISPOSE_WAIT_CLAIM" && (
                    <Btn v="primary" sm onClick={() => act.claimDispose(c.id, meId!)}>认领</Btn>
                  )}
                  {isMine && canReturn && (
                    <Btn v="ghost" sm onClick={() => { act.returnAccept(c.id, meId!) }}>不在辖区退回</Btn>
                  )}
                  {isMine && canVoidApply && (
                    <Btn v="warn" sm onClick={() => onCaseClick(c)}>申请作废</Btn>
                  )}
                  {canEscalate && c.path === "小循环" && (c.subStage === "DISPOSE_WAIT_CLAIM" || isMine) && (
                    <Btn v="ghost" sm onClick={() => { act.escalate(c.id, meId!) }}>转上级大循环</Btn>
                  )}
                </div>
              </Td>
            </tr>
          )
        })}
      </Table>
    </Card>
  )
}

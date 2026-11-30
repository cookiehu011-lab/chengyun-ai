// 全量识别 Tab：待审核线索列表 + 判有效/判无效
import React, { useMemo, useState } from "react"
import type { ClueRec, TenantState } from "../types"
import { V20Ctx } from "../store"
import { matchDispatchRule } from "../matching"
import { Card, SectionTitle, Table, Td, Btn, ImgThumb, Field, TextArea, Tag, Modal, fmtTime } from "../ui"
import { can } from "./shared"

interface Props {
  ctx: V20Ctx
  onFilter?: (v: string) => void
}

/** 单条线索行 */
function ClueRow({
  ctx, cl, onInvalid,
}: {
  ctx: V20Ctx; cl: ClueRec; onInvalid: (reason: string) => void
}) {
  const { t, act } = ctx
  const [showInvalid, setShowInvalid] = useState(false)
  const [reason, setReason] = useState("")
  const m = useMemo(() => matchDispatchRule(t, "摄像头识别", { category: cl.category, major: cl.major, minor: cl.minor }, cl.spatialUnit),
    [cl.id])
  const handled = cl.status !== "待审核"

  return (
    <>
      <tr>
        <Td style={{ fontWeight: 600, color: "var(--primary)" }}>{cl.id}</Td>
        <Td><ImgThumb src={cl.imgs[0]} /></Td>
        <Td>
          <div style={{ fontSize: 12, fontWeight: 600 }}>{cl.minor}</div>
          <div style={{ fontSize: 11, color: "var(--muted-foreground)" }}>{cl.category} / {cl.major}</div>
        </Td>
        <Td>{cl.camera}</Td>
        <Td style={{ maxWidth: 220 }}>
          <div style={{ fontSize: 12 }}>{cl.locationDesc}</div>
          <div style={{ fontSize: 11, color: "var(--muted-foreground)" }}>{cl.spatialUnit}</div>
        </Td>
        <Td style={{ maxWidth: 220 }}>
          <div style={{ fontSize: 11, color: "var(--primary)" }}>{cl.aiHint}</div>
        </Td>
        <Td>{fmtTime(cl.at)}</Td>
        <Td>
          {handled
            ? <Tag c={cl.status === "有效" ? "var(--status-closed)" : "var(--status-invalid)"}>{cl.status}{cl.reason ? `（${cl.reason}）` : ""}</Tag>
            : (
              <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
                {can(t, ctx.me?.id, "clue:audit") && (
                  <Btn v="primary" sm onClick={() => act.clueValid(cl.id)}>判有效</Btn>
                )}
                {can(t, ctx.me?.id, "clue:audit") && (
                  <Btn v="danger" sm onClick={() => { setShowInvalid(true); setReason("") }}>判无效</Btn>
                )}
              </div>
            )}
        </Td>
      </tr>
      {/* 规则提示条（可隐藏） */}
      {!handled && (
        <tr>
          <Td colSpan={8} style={{ padding: "6px 12px", background: "var(--background-soft)" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 11, color: "var(--muted-foreground)" }}>
              <Tag c="var(--primary)">规则演算</Tag>
              <span>{m.ruleSummary}</span>
              <span style={{ marginLeft: 4 }}>→ {m.path === "小循环" ? "直派小循环（进②待认领）" : "进入大循环（进①待受理）"}</span>
            </div>
          </Td>
        </tr>
      )}
      {/* 判无效对话框 */}
      {showInvalid && (
        <Modal w={460} title={`判无效 · ${cl.id}`} onClose={() => setShowInvalid(false)} footer={
          <>
            <Btn v="ghost" onClick={() => setShowInvalid(false)}>取消</Btn>
            <Btn v="danger" disabled={!reason.trim()} onClick={() => { act.clueInvalid(cl.id, reason.trim()); setShowInvalid(false) }}>确认进档案</Btn>
          </>
        }>
          <Field label="无效原因" required hint="进档案·无效，不生成在办案件">
            <TextArea value={reason} onChange={e => setReason(e.target.value)} rows={3} placeholder="如：误报 / 非治理问题 / 设备故障…" />
          </Field>
        </Modal>
      )}
    </>
  )
}

export default function RecognitionTab({ ctx }: Props) {
  const { t } = ctx
  const clues = t.clues
  const pending = clues.filter(c => c.status === "待审核")
  const done = clues.filter(c => c.status !== "待审核")
  const auditOk = can(t, ctx.me?.id, "clue:audit")

  if (!auditOk) {
    return (
      <Card><div style={{ fontSize: 13, color: "var(--muted-foreground)" }}>
        当前账号无「线索有效性审核」权限（clue:audit），仅展示已审核记录。
      </div></Card>
    )
  }

  return (
    <>
      <Card>
        <SectionTitle>待审核（{pending.length}）</SectionTitle>
        <Table cols={[
          { k: "id", label: "编号", w: 110 },
          { k: "img", label: "现场", w: 80 },
          { k: "type", label: "事件类型", w: 180 },
          { k: "cam", label: "相机", w: 140 },
          { k: "loc", label: "位置", w: 260 },
          { k: "hint", label: "AI 提示", w: 260 },
          { k: "at", label: "时间", w: 120 },
          { k: "act", label: "动作", w: 200 },
        ]} empty="暂无待审核线索">
          {pending.map(cl => <ClueRow key={cl.id} ctx={ctx} cl={cl} onInvalid={() => {}} />)}
        </Table>
      </Card>
      {done.length > 0 && (
        <div style={{ marginTop: 12 }}>
          <Card>
            <SectionTitle>已审核（{done.length}）</SectionTitle>
            <Table cols={[
              { k: "id", label: "编号", w: 110 },
              { k: "img", label: "现场", w: 80 },
              { k: "type", label: "事件类型", w: 180 },
              { k: "cam", label: "相机", w: 140 },
              { k: "loc", label: "位置", w: 260 },
              { k: "hint", label: "AI 提示", w: 260 },
              { k: "at", label: "时间", w: 120 },
              { k: "st", label: "状态", w: 160 },
            ]} empty="—">
              {done.map(cl => (
                <tr key={cl.id}>
                  <Td style={{ fontWeight: 600 }}>{cl.id}</Td>
                  <Td><ImgThumb src={cl.imgs[0]} /></Td>
                  <Td>{cl.minor}</Td>
                  <Td>{cl.camera}</Td>
                  <Td>{cl.locationDesc}</Td>
                  <Td style={{ fontSize: 11, color: "var(--primary)" }}>{cl.aiHint}</Td>
                  <Td>{fmtTime(cl.at)}</Td>
                  <Td>
                    <Tag c={cl.status === "有效" ? "var(--status-closed)" : "var(--status-invalid)"}>{cl.status}</Tag>
                    {cl.reason && <div style={{ fontSize: 11, color: "var(--muted-foreground)", marginTop: 2 }}>{cl.reason}</div>}
                  </Td>
                </tr>
              ))}
            </Table>
          </Card>
        </div>
      )}
    </>
  )
}

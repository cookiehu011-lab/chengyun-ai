// 详情内子对话框：派发 / 判无效 / 申请作废 / 值班长审核 / 修改 / 合案 / 各类退回
import React, { useMemo, useState } from "react"
import type { CaseRec, TenantState, ActionCode, VoidOrigin } from "../types"
import { V20Ctx } from "../store"
import { matchDispatchRule } from "../matching"
import { Modal, Btn, Tag, Field, TextInput, TextArea, Select, fmtTime } from "../ui"
import { can, tenantHasAction } from "./shared"

interface Props {
  ctx: V20Ctx
  c: CaseRec
  dlg: any
  onCloseDlg: () => void
  onClose: () => void
}

/** 可派发组织下拉（至少有一个 dispose:execute 岗位的组织） */
function dispatchableOrgs(t: TenantState): { id: string; name: string; post: string; path: string }[] {
  const out: { id: string; name: string; post: string; path: string }[] = []
  const seen = new Set<string>()
  for (const o of t.orgs) {
    const posts = t.posts.filter(p => p.orgId === o.id)
    const firstExec = posts.find(p => {
      const role = t.roles.find(r => r.id === p.roleId)
      return role?.actions.includes("dispose:execute")
    })
    if (firstExec && !seen.has(o.id)) {
      seen.add(o.id)
      out.push({ id: o.id, name: o.name, post: firstExec.name, path: "大循环" })
    }
  }
  return out
}

export default function Dialogs({ ctx, c, dlg, onCloseDlg, onClose }: Props) {
  const { t, me, act } = ctx
  const meId = me?.id

  // ── 派发 ──
  if (dlg === "dispatch") {
    const m = useMemo(() => matchDispatchRule(t, c.source, c.type, c.spatialUnit), [c.id])
    const orgs = dispatchableOrgs(t)
    const defaultOrg = m.status === "MATCHED" && m.org && m.org !== "manual" ? m.org : ""
    const [selected, setSelected] = useState(defaultOrg)
    const reasonManual = m.status === "UNMATCHED" || m.status === "CONFLICT"
    const ok = selected && selected !== "manual"

    return (
      <Modal w={640} title="受理派发" onClose={onCloseDlg} footer={
        <>
          <Btn v="ghost" onClick={onCloseDlg}>取消</Btn>
          <Btn v="primary" disabled={!ok} onClick={() => { act.dispatchCase(c.id, selected); onCloseDlg(); onClose() }}>
            确认派发
          </Btn>
        </>
      }>
        <Field label="规则演算" hint={m.ruleSummary}>
          <div style={{
            border: "1px dashed var(--border)", borderRadius: 8, padding: 10,
            fontSize: 12, color: "var(--foreground)",
          }}>
            来源：{c.source} · 类型：{c.type.minor} · 空间：{c.spatialUnit}
            <div style={{ marginTop: 4, color: "var(--muted-foreground)" }}>{m.ruleSummary}</div>
          </div>
        </Field>
        <div style={{ height: 12 }} />
        <Field label="派发路径">
          <div style={{ display: "flex", gap: 6 }}>
            <Tag c={m.path === "小循环" ? "var(--primary)" : "var(--muted-foreground)"}>{m.path}</Tag>
            {reasonManual && <Tag c="var(--status-warning)">{m.status === "CONFLICT" ? "规则重复·需人工单选" : "未命中规则·需人工派发"}</Tag>}
          </div>
        </Field>
        <div style={{ height: 12 }} />
        <Field label="责任组织" required err={!ok ? "请选择一个组织" : undefined}>
          <Select value={selected} onChange={e => setSelected(e.target.value)}>
            <option value="">请选择…</option>
            {orgs.map(o => (
              <option key={o.id} value={o.id}>{o.name}（{o.post}）</option>
            ))}
          </Select>
        </Field>
      </Modal>
    )
  }

  // ── 不立案（判无效） ──
  if (dlg === "invalid") {
    const [reason, setReason] = useState("")
    return (
      <Modal w={480} title="不立案（进档案·无效）" onClose={onCloseDlg} footer={
        <>
          <Btn v="ghost" onClick={onCloseDlg}>取消</Btn>
          <Btn v="danger" disabled={!reason.trim()} onClick={() => { act.acceptInvalid(c.id, reason.trim()); onCloseDlg(); onClose() }}>
            确认不立案
          </Btn>
        </>
      }>
        <Field label="不立案原因" required>
          <TextArea value={reason} onChange={e => setReason(e.target.value)} placeholder="如：重复上报 / 误报 / 非本辖区问题…" rows={3} />
        </Field>
      </Modal>
    )
  }

  // ── 专项到点无问题 ──
  if (dlg === "specialNoIssue") {
    return (
      <Modal w={420} title="专项点位到点无问题" onClose={onCloseDlg} footer={
        <>
          <Btn v="ghost" onClick={onCloseDlg}>取消</Btn>
          <Btn v="ok" onClick={() => { act.acceptSpecialNoIssue(c.id); onCloseDlg(); onClose() }}>确认</Btn>
        </>
      }>
        <div style={{ fontSize: 13 }}>
          将标记该专项点位本周期无异常并归档。{c.id} 将作为已结案·专项无问题入库。
        </div>
      </Modal>
    )
  }

  // ── 申请作废（受理期 / 处置期 通用） ──
  if (dlg === "voidApply") {
    const isAccept = c.subStage === "ACCEPT_HANDLING"
    const [reason, setReason] = useState("")
    return (
      <Modal w={480} title={isAccept ? "受理时申请作废" : "处置期申请作废"} onClose={onCloseDlg} footer={
        <>
          <Btn v="ghost" onClick={onCloseDlg}>取消</Btn>
          <Btn v="warn" disabled={!reason.trim()} onClick={() => {
            if (isAccept) act.acceptVoidApply(c.id, reason.trim())
            else act.disposeVoidApply(c.id, meId!, reason.trim())
            onCloseDlg(); onClose()
          }}>
            提交作废申请
          </Btn>
        </>
      }>
        <Field label="作废原因" required hint={isAccept ? "受理岗发起，状态保持待受理·转⑤审核" : "处置岗发起，暂停处置计时·转⑤区级审核"}>
          <TextArea value={reason} onChange={e => setReason(e.target.value)} rows={3} placeholder="如：非本辖区 / 重复案件 / 已自行解决…" />
        </Field>
      </Modal>
    )
  }

  // ── 值班长复核 ──
  if (dlg === "dutyReview") {
    const [note, setNote] = useState("")
    return (
      <Modal w={520} title="值班长复核" onClose={onCloseDlg} footer={
        <>
          <Btn v="ghost" onClick={onCloseDlg}>取消</Btn>
          <Btn v="danger" onClick={() => { act.dutyDecide(c.id, false, note); onCloseDlg(); onClose() }}>驳回</Btn>
          <Btn v="ok" onClick={() => { act.dutyDecide(c.id, true, note); onCloseDlg(); onClose() }}>通过</Btn>
        </>
      }>
        <div style={{ fontSize: 12, color: "var(--muted-foreground)", marginBottom: 8 }}>
          值班长复核仅 {tenantHasAction(t, "accept:review") ? "可用" : "（当前租户无此能力，按钮自动隐藏）"}。
        </div>
        <Field label="复核意见（可选）">
          <TextArea value={note} onChange={e => setNote(e.target.value)} rows={3} />
        </Field>
      </Modal>
    )
  }

  // ── 修改受理信息 ──
  if (dlg === "update") {
    const [level, setLevel] = useState(c.level)
    const [loc, setLoc] = useState(c.locationDesc)
    const [minor, setMinor] = useState(c.type.minor)
    const minors = t.stds.filter(s => s.status === "启用").map(s => s.minor)
    return (
      <Modal w={520} title="修改受理信息" onClose={onCloseDlg} footer={
        <>
          <Btn v="ghost" onClick={onCloseDlg}>取消</Btn>
          <Btn v="primary" onClick={() => {
            act.acceptUpdate(c.id, { level, locationDesc: loc, minor })
            onCloseDlg(); onClose()
          }}>保存</Btn>
        </>
      }>
        <Field label="事件等级">
          <Select value={level} onChange={e => setLevel(e.target.value as any)}>
            <option value="一般">一般</option><option value="较重">较重</option><option value="严重">严重</option>
          </Select>
        </Field>
        <div style={{ height: 10 }} />
        <Field label="位置描述">
          <TextInput value={loc} onChange={e => setLoc(e.target.value)} />
        </Field>
        <div style={{ height: 10 }} />
        <Field label="事件小类">
          <Select value={minor} onChange={e => setMinor(e.target.value)}>
            {minors.map(m => <option key={m} value={m}>{m}</option>)}
          </Select>
        </Field>
      </Modal>
    )
  }

  // ── 多源同案关联（合案建议） ──
  if (dlg === "mergeSuggest") {
    const suspects = (c.suspectIds ?? [])
      .map(id => t.cases.find(x => x.id === id))
      .filter(Boolean) as CaseRec[]
    return (
      <Modal w={720} title="多源同案比对" onClose={onCloseDlg} footer={
        <Btn v="ghost" onClick={onCloseDlg}>关闭</Btn>
      }>
        <div style={{ fontSize: 12, color: "var(--muted-foreground)", marginBottom: 10 }}>
          同街道相近点位在办案件，可合并后总办件只计 1，多份来源凭证保留在主案。
        </div>
        {suspects.length === 0 && <div style={{ fontSize: 12, color: "var(--muted-foreground)" }}>当前无合案候选。</div>}
        {suspects.map(s => (
          <div key={s.id} style={{ border: "1px solid var(--border)", borderRadius: 8, padding: 10, marginBottom: 8, display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <div style={{ fontSize: 12 }}>
              <div><b>{s.id}</b> · {s.source} · {s.type.minor}</div>
              <div style={{ color: "var(--muted-foreground)" }}>{s.locationDesc} · {fmtTime(s.createdAt)}</div>
            </div>
            <Btn v="primary" sm onClick={() => { act.mergeCase(c.id, s.id); onCloseDlg(); onClose() }}>合并进 {c.id}</Btn>
          </div>
        ))}
      </Modal>
    )
  }

  // ── 自核不通过 ──
  if (dlg === "selfFail") {
    const [note, setNote] = useState("")
    return (
      <Modal w={480} title="自核不通过（回②待处置池）" onClose={onCloseDlg} footer={
        <>
          <Btn v="ghost" onClick={onCloseDlg}>取消</Btn>
          <Btn v="danger" disabled={!note.trim()} onClick={() => { act.selfCheckFail(c.id, meId!, note.trim()); onCloseDlg(); onClose() }}>
            提交不通过
          </Btn>
        </>
      }>
        <Field label="不通过原因" required hint="说明哪项未达标，处置岗将据此重办">
          <TextArea value={note} onChange={e => setNote(e.target.value)} rows={3} />
        </Field>
      </Modal>
    )
  }

  // ── 结案退回重办 ──
  if (dlg === "closeRework") {
    const [note, setNote] = useState("")
    return (
      <Modal w={480} title="没办好·退回重办（原单位重新认领）" onClose={onCloseDlg} footer={
        <>
          <Btn v="ghost" onClick={onCloseDlg}>取消</Btn>
          <Btn v="danger" disabled={!note.trim()} onClick={() => { act.closeRework(c.id, note.trim()); onCloseDlg(); onClose() }}>
            提交退回
          </Btn>
        </>
      }>
        <Field label="退回原因" required>
          <TextArea value={note} onChange={e => setNote(e.target.value)} rows={3} placeholder="如：货物仍未清离人行道 / 缺少同角度后照…" />
        </Field>
      </Modal>
    )
  }

  // ── 结案缺材料退回 ──
  if (dlg === "closeSupplement") {
    const [note, setNote] = useState("")
    return (
      <Modal w={480} title="缺材料·退回补齐（状态仍待核查）" onClose={onCloseDlg} footer={
        <>
          <Btn v="ghost" onClick={onCloseDlg}>取消</Btn>
          <Btn v="warn" disabled={!note.trim()} onClick={() => { act.closeSupplement(c.id, note.trim()); onCloseDlg(); onClose() }}>
            提交退补
          </Btn>
        </>
      }>
        <Field label="补齐要求" required hint="原单位按要求补齐后直回 ④ 结案审核">
          <TextArea value={note} onChange={e => setNote(e.target.value)} rows={3} placeholder="如：补拍右盲区同角度照片…" />
        </Field>
      </Modal>
    )
  }

  // ── 结案阶段申请作废 ──
  if (dlg === "closeVoidApply") {
    const [reason, setReason] = useState("")
    return (
      <Modal w={480} title="结案审核阶段申请作废" onClose={onCloseDlg} footer={
        <>
          <Btn v="ghost" onClick={onCloseDlg}>取消</Btn>
          <Btn v="warn" disabled={!reason.trim()} onClick={() => { act.closeVoidApply(c.id, meId!, reason.trim()); onCloseDlg(); onClose() }}>
            提交作废申请
          </Btn>
        </>
      }>
        <Field label="作废原因" required hint="核查计时将暂停，转⑤审核">
          <TextArea value={reason} onChange={e => setReason(e.target.value)} rows={3} />
        </Field>
      </Modal>
    )
  }

  // ── 派外场核查 ──
  if (dlg === "closeAssignField") {
    const [req, setReq] = useState("")
    return (
      <Modal w={480} title="按需派外场核查" onClose={onCloseDlg} footer={
        <>
          <Btn v="ghost" onClick={onCloseDlg}>取消</Btn>
          <Btn v="ghost" disabled={!req.trim()} onClick={() => { act.closeAssignField(c.id, req.trim()); onCloseDlg(); onClose() }}>
            派发
          </Btn>
        </>
      }>
        <Field label="外场核查要求" required hint="核查计时暂停，外场员 App 回传后自动恢复">
          <TextArea value={req} onChange={e => setReq(e.target.value)} rows={3} placeholder="如：要求前往现场确认散落物是否已清离…" />
        </Field>
      </Modal>
    )
  }

  // ── 核查不通过（小循环） ──
  if (dlg === "localFail") {
    const [note, setNote] = useState("")
    return (
      <Modal w={480} title={`核查不通过（回②待处置一线）`} onClose={onCloseDlg} footer={
        <>
          <Btn v="ghost" onClick={onCloseDlg}>取消</Btn>
          <Btn v="danger" disabled={!note.trim()} onClick={() => { act.localFail(c.id, note.trim()); onCloseDlg(); onClose() }}>
            提交不通过
          </Btn>
        </>
      }>
        <Field label="不通过原因" required>
          <TextArea value={note} onChange={e => setNote(e.target.value)} rows={3} />
        </Field>
      </Modal>
    )
  }

  return null
}

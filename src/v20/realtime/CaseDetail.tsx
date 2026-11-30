// 案件详情 Modal：按 subStage + can() 精准渲染动作按钮
import React, { useMemo, useState, useEffect } from "react"
import type { CaseRec, TenantState, SubStage, ActionCode } from "../types"
import { V20Ctx } from "../store"
import {
  can, tenantHasAction, tenantHasSelfCheck, isOverdue,
  orgName, postName, handlerLabel, roundsLabel, currentOpenMs,
  fmtDur, slaStatus,
} from "./shared"
import { Modal, Btn, Tag, Field, TextInput, TextArea, Select, SectionTitle, ImgThumb, fmtTime, Drawer } from "../ui"
import { accountTag, accountOrgLabel } from "../store"
import Dialogs from "./CaseDialogs"

interface Props {
  ctx: V20Ctx
  c: CaseRec | null
  onClose: () => void
  onJumpTab?: (k: string) => void
}

/** 动作按钮包装：先 can() 再渲染；强制校验失败则禁用+提示 */
function ActionBtn({
  ctx, case: c, code, children, onClick, disabled, reason, variant = "primary",
}: {
  ctx: V20Ctx; "case": CaseRec; code: ActionCode;
  children: React.ReactNode; onClick?: () => void; disabled?: boolean; reason?: string;
  variant?: "primary" | "ghost" | "danger" | "warn" | "ok" | "soft"
}) {
  const ok = can(ctx.t, ctx.me?.id, code)
  if (!ok) return null
  const reallyDisabled = disabled || false
  return (
    <Btn v={variant} disabled={reallyDisabled} title={reason} sm onClick={onClick}>
      {children}
    </Btn>
  )
}

/** 来源凭证区 */
function SourcesBlock({ c, t }: { c: CaseRec; t: TenantState }) {
  return (
    <div style={{ marginBottom: 12 }}>
      <div style={{ fontSize: 12, fontWeight: 600, color: "var(--muted-foreground)", marginBottom: 6 }}>
        多源凭证（{c.sources.length}）{c.mergedInto && <Tag c="var(--muted-foreground)">从属单</Tag>}
      </div>
      {c.sources.map((s, i) => (
        <div key={i} style={{ border: "1px solid var(--border)", borderRadius: 8, padding: 10, marginBottom: 8, background: "var(--background-soft)" }}>
          <div style={{ display: "flex", gap: 6, alignItems: "center", marginBottom: 6, flexWrap: "wrap" }}>
            <Tag c="var(--primary)">{s.source}</Tag>
            <span style={{ fontSize: 12, color: "var(--muted-foreground)" }}>{s.sourceNo}</span>
            {s.reporter && <span style={{ fontSize: 12, color: "var(--muted-foreground)" }}>· {s.reporter}</span>}
            <span style={{ fontSize: 12, color: "var(--muted-foreground)" }}>· {fmtTime(s.at)}</span>
          </div>
          {s.desc && <div style={{ fontSize: 12, color: "var(--foreground)", marginBottom: 6 }}>{s.desc}</div>}
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            {s.imgs.map((img, j) => <ImgThumb key={j} src={img} />)}
          </div>
        </div>
      ))}
    </div>
  )
}

/** 处置轮次回传图 */
function RoundsBlock({ c, t }: { c: CaseRec; t: TenantState }) {
  if (c.rounds.length === 0) return null
  return (
    <div style={{ marginBottom: 12 }}>
      <div style={{ fontSize: 12, fontWeight: 600, color: "var(--muted-foreground)", marginBottom: 6 }}>处置回传（{c.rounds.length} 轮）</div>
      {c.rounds.map(r => {
        const who = t.accounts.find(a => a.id === r.handlerId)?.name ?? ""
        return (
          <div key={r.round} style={{ border: "1px solid var(--border)", borderRadius: 8, padding: 10, marginBottom: 8, background: "var(--background-soft)" }}>
            <div style={{ display: "flex", gap: 6, alignItems: "center", marginBottom: 6, flexWrap: "wrap" }}>
              <Tag c="var(--status-pending-handle)">第 {r.round} 轮</Tag>
              <span style={{ fontSize: 12, color: "var(--muted-foreground)" }}>{who}</span>
              <span style={{ fontSize: 12, color: "var(--muted-foreground)" }}>· {fmtTime(r.at)}</span>
              {r.aiDrafted && <Tag c="var(--primary)">AI 草拟</Tag>}
            </div>
            <div style={{ fontSize: 12, color: "var(--foreground)", marginBottom: 6 }}>{r.note}</div>
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
              {r.imgs.map((img, j) => <ImgThumb key={j} src={img} />)}
            </div>
          </div>
        )
      })}
    </div>
  )
}

/** 外场核查回传图 */
function FieldReturnsBlock({ c, t }: { c: CaseRec; t: TenantState }) {
  if (c.fieldReturns.length === 0) return null
  return (
    <div style={{ marginBottom: 12 }}>
      <div style={{ fontSize: 12, fontWeight: 600, color: "var(--muted-foreground)", marginBottom: 6 }}>外场核查回传</div>
      {c.fieldReturns.map((f, i) => (
        <div key={i} style={{ border: "1px solid var(--border)", borderRadius: 8, padding: 10, marginBottom: 8, background: "var(--background-soft)" }}>
          <div style={{ display: "flex", gap: 6, alignItems: "center", marginBottom: 6 }}>
            <Tag c="var(--status-pending-inspect)">{f.byName}</Tag>
            <span style={{ fontSize: 12, color: "var(--muted-foreground)" }}>{fmtTime(f.at)}</span>
          </div>
          <div style={{ fontSize: 12, color: "var(--foreground)", marginBottom: 6 }}>{f.note}</div>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            {f.imgs.map((img, j) => <ImgThumb key={j} src={img} />)}
          </div>
        </div>
      ))}
    </div>
  )
}

/** 时间线 */
function TimelineBlock({ c, t }: { c: CaseRec; t: TenantState }) {
  const items = [...c.timeline, ...c.verifyLogs.map(l => ({ id: l.id, at: l.at, actorName: l.actorName, action: l.action, detail: l.note ?? l.aiComment }))]
  items.sort((a, b) => a.at - b.at)
  return (
    <div>
      <div style={{ fontSize: 12, fontWeight: 600, color: "var(--muted-foreground)", marginBottom: 6 }}>办理留痕</div>
      {items.length === 0 && <div style={{ fontSize: 12, color: "var(--muted-foreground)" }}>暂无留痕</div>}
      {items.map(it => (
        <div key={it.id} style={{ display: "flex", gap: 8, fontSize: 12, padding: "3px 0", borderBottom: "1px dashed var(--border)" }}>
          <span style={{ color: "var(--muted-foreground)", flex: "0 0 120px" }}>{fmtTime(it.at)}</span>
          <span style={{ flex: "0 0 80px", color: "var(--foreground)", fontWeight: 600 }}>{it.actorName}</span>
          <span style={{ color: "var(--primary)", flex: "0 0 130px" }}>{it.action}</span>
          <span style={{ color: "var(--muted-foreground)", flex: 1 }}>{it.detail ?? ""}</span>
        </div>
      ))}
    </div>
  )
}

/** AI 核查比对卡（三图对照提示） */
function AIVerdictBlock({ c }: { c: CaseRec }) {
  if (!c.aiVerdict) return null
  return (
    <div style={{ border: "1px solid color-mix(in srgb, var(--primary) 32%, transparent)", borderRadius: 8, padding: 10, marginBottom: 12, background: "color-mix(in srgb, var(--primary) 8%, transparent)" }}>
      <div style={{ fontSize: 12, fontWeight: 700, color: "var(--primary)", marginBottom: 6 }}>AI 核查比对意见</div>
      <div style={{ fontSize: 12, color: "var(--foreground)", marginBottom: 4 }}>{c.aiVerdict.text}</div>
      <div style={{ fontSize: 11, color: "var(--muted-foreground)" }}>建议：{c.aiVerdict.suggestion}</div>
    </div>
  )
}

/** 作废申请提示卡 */
function VoidBanner({ c, t }: { c: CaseRec; t: TenantState }) {
  if (!c.voidReason) return null
  const who = c.voidApplicantId ? t.accounts.find(a => a.id === c.voidApplicantId)?.name : "系统"
  return (
    <div style={{ border: "1px solid color-mix(in srgb, var(--status-aborted) 40%, transparent)", borderRadius: 8, padding: 10, marginBottom: 10, background: "color-mix(in srgb, var(--status-aborted) 8%, transparent)" }}>
      <div style={{ fontSize: 12, fontWeight: 700, color: "var(--status-aborted)", marginBottom: 4 }}>
        {c.subStage === "VERIFY_VOID_REVIEW" || c.subStage === "ACCEPT_VOID_REVIEW" ? "等待作废审核" : "已申请作废"}
      </div>
      <div style={{ fontSize: 12, color: "var(--foreground)" }}>
        申请人：{who}（来源：{c.voidOrigin === "FROM_ACCEPT" ? "受理阶段" : c.voidOrigin === "FROM_DISPOSE" ? "处置阶段" : "结案审核阶段"}）
      </div>
      <div style={{ fontSize: 12, color: "var(--foreground)", marginTop: 4 }}>原因：{c.voidReason}</div>
    </div>
  )
}

/** SLA 展示 */
function SLABlock({ c, t }: { c: CaseRec; t: TenantState }) {
  const st = slaStatus(t, c)
  return (
    <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center", fontSize: 12 }}>
      <span style={{ color: "var(--muted-foreground)" }}>SLA：</span>
      {c.sla.filter(s => s.end === null).map(s => (
        <Tag key={s.id} c={s.pausedBy ? "var(--muted-foreground)" : st.over ? "var(--status-invalid)" : st.warn ? "var(--status-warning)" : "var(--status-closed)"}>
          {s.label}{s.pausedBy ? ` · 暂停(${s.pausedBy})` : ""}
        </Tag>
      ))}
      {st.over && <Tag c="var(--status-invalid)">⚠ {st.label}</Tag>}
      {!st.over && !st.warn && st.label !== "未设 SLA" && <Tag c="var(--status-closed)">⏱ {st.label}</Tag>}
      {st.warn && <Tag c="var(--status-warning)">⏱ {st.label}</Tag>}
    </div>
  )
}

export default function CaseDetail({ ctx, c, onClose, onJumpTab }: Props) {
  const { t, me, act } = ctx
  const meId = me?.id

  /** 子对话框状态 */
  const [dlg, setDlg] = useState<null |
    "invalid" | "specialNoIssue" | "voidApply" | "dutyReview" |
    "dispatch" | "update" | "mergeSuggest" | "selfFail" |
    "closeRework" | "closeSupplement" | "closeVoidApply" | "closeAssignField" |
    "fieldTask" | "localFail"
  >(null)

  if (!c) return null

  /** 强制校验：作废审核的申请人本人 */
  const isVoidReview = c.subStage === "VERIFY_VOID_REVIEW" || c.subStage === "ACCEPT_VOID_REVIEW"
  const voidSelfDisable = isVoidReview && !!c.voidApplicantId && c.voidApplicantId === meId

  /** 待受理 派发规则解析 */
  const dispatchDisabled =
    !can(t, meId, "accept:dispatch") ||
    c.subStage !== "ACCEPT_HANDLING" ||
    !c.acceptorId || c.acceptorId !== meId

  /** 我是否是当前受理人/处置人 */
  const isMyAccept = c.subStage === "ACCEPT_HANDLING" && c.acceptorId === meId
  const isMyDispose = c.subStage === "DISPOSE_DOING" && c.handlerId === meId

  /** 处置按钮显示（处置 + 待岗位认领 通用） */
  const showDisposeRow = ["DISPOSE_WAIT_CLAIM", "DISPOSE_DOING"].includes(c.subStage)
  const showVerifyRow = c.subStage.startsWith("VERIFY")

  /** 是否社区账号 → dispose:void_apply 需 tenantHasAction 时隐藏，但更精确：can() 已经覆盖了。spec 里的 "社区账号 tenantHasAction check dispose:void_apply 时隐藏" 其实就是 can(). */

  return (
    <>
      <Modal w={1080} onClose={onClose} title={
        <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
          <span style={{ fontSize: 16 }}>{c.id}</span>
          <Tag c="var(--primary)">{c.path}</Tag>
          <Tag c={isOverdue(t, c) ? "var(--status-invalid)" : "var(--muted-foreground)"}>
            {c.subStage}
          </Tag>
          {c.level === "严重" && <Tag c="var(--status-invalid)">严重</Tag>}
          {c.level === "较重" && <Tag c="var(--status-warning)">较重</Tag>}
          {c.mergedInto && <Tag c="var(--muted-foreground)">从属单→{c.mergedInto}</Tag>}
        </div>
      }>
        <div style={{ display: "grid", gridTemplateColumns: "1.2fr 1fr", gap: 14 }}>
          {/* 左：来源 + 回传 + 时间线 */}
          <div>
            <div style={{ fontSize: 12, color: "var(--muted-foreground)", marginBottom: 6 }}>
              生成：{fmtTime(c.createdAt)} · 来源：{c.source} · 地点：{c.locationDesc} · {c.spatialUnit}
            </div>
            <SLABlock c={c} t={t} />
            <SourcesBlock c={c} t={t} />
            <RoundsBlock c={c} t={t} />
            <FieldReturnsBlock c={c} t={t} />
            <VoidBanner c={c} t={t} />
            <AIVerdictBlock c={c} />
            <SectionTitle>办理留痕</SectionTitle>
            <TimelineBlock c={c} t={t} />
          </div>

          {/* 右：基本信息 + 当前处理人 + 按钮 */}
          <div>
            <div style={{ border: "1px solid var(--border)", borderRadius: 8, padding: 12, marginBottom: 12 }}>
              <SectionTitle>基本信息</SectionTitle>
              <div style={{ fontSize: 12, color: "var(--foreground)", lineHeight: 1.9 }}>
                <div>事件类型：{c.type.category} / {c.type.major} / <b>{c.type.minor}</b></div>
                <div>严重等级：{c.level}</div>
                <div>路径：{c.path}</div>
                <div>当前阶段：{c.subStage}</div>
                {c.orgId && <div>责任单位：{orgName(t, c.orgId)}</div>}
                {c.postId && <div>命中岗位：{postName(t, c.postId)}</div>}
                <div>当前处理人：{handlerLabel(t, c)}</div>
                <div>处置轮次：{roundsLabel(c)}</div>
                {c.ruleNote && <div style={{ color: "var(--muted-foreground)" }}>规则：{c.ruleNote}</div>}
              </div>
            </div>

            {/* 多源同案关联提示 */}
            {c.suspectIds && c.suspectIds.length > 0 && (
              <div style={{ border: "1px dashed var(--primary)", borderRadius: 8, padding: 10, marginBottom: 10, background: "color-mix(in srgb, var(--primary) 6%, transparent)" }}>
                <div style={{ fontSize: 12, fontWeight: 700, color: "var(--primary)", marginBottom: 4 }}>多源同案比对</div>
                <div style={{ fontSize: 12, color: "var(--foreground)", marginBottom: 6 }}>
                  检测到 {c.suspectIds.length} 条相近点位同街道在办案件，可合并处理。
                </div>
                {can(t, meId, "accept:dispatch") && c.subStage.startsWith("ACCEPT") && (
                  <Btn v="soft" sm onClick={() => setDlg("mergeSuggest")}>查看合案建议</Btn>
                )}
              </div>
            )}

            {/* 按钮区（按 subStage 分支） */}
            <div style={{ border: "1px solid var(--border)", borderRadius: 8, padding: 12 }}>
              <SectionTitle>可执行动作</SectionTitle>

              {/* 未领取 → 不可操作（待受理池详情） */}
              {c.subStage === "ACCEPT_POOL" && (
                <div style={{ fontSize: 12, color: "var(--muted-foreground)" }}>
                  该案件在待受理池，请从列表"领取"后进入受理办理。
                </div>
              )}

              {/* ① 受理办理中（我领了） */}
              {c.subStage === "ACCEPT_HANDLING" && isMyAccept && (
                <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                  <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                    <Btn v="primary" onClick={() => setDlg("dispatch")}>受理并派发</Btn>
                    <Btn v="ghost" sm onClick={() => setDlg("update")}>修改受理信息</Btn>
                  </div>
                  <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                    <Btn v="danger" sm onClick={() => setDlg("invalid")}>不立案</Btn>
                    {c.source === "专项点位" && (
                      <Btn v="ok" sm onClick={() => setDlg("specialNoIssue")}>专项到点无问题</Btn>
                    )}
                    <ActionBtn ctx={ctx} case={c} code="accept:void_apply" variant="warn" onClick={() => setDlg("voidApply")}>
                      受理时申请作废
                    </ActionBtn>
                    {/* tenantHasAction 江宁租户自动隐藏 accept:review → 按钮不显示 */}
                    {tenantHasAction(t, "accept:review") && (
                      <ActionBtn ctx={ctx} case={c} code="accept:review" variant="ghost" onClick={() => setDlg("dutyReview")}>
                        转值班长审核
                      </ActionBtn>
                    )}
                    <Btn v="soft" sm onClick={() => act.acceptCancelClaim(c.id)}>取消认领·放回池</Btn>
                  </div>
                </div>
              )}

              {/* 值班长审核中 */}
              {c.subStage === "ACCEPT_DUTY_REVIEW" && (
                <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                  <div style={{ fontSize: 12, color: "var(--muted-foreground)" }}>
                    当前等待值班长审核（{tenantHasAction(t, "accept:review") ? "" : "当前租户无此能力，按钮自动隐藏"}）
                  </div>
                  <ActionBtn ctx={ctx} case={c} code="accept:review" variant="ghost" onClick={() => setDlg("dutyReview")}>值班长复核</ActionBtn>
                </div>
              )}

              {/* 受理期作废审核 */}
              {c.subStage === "ACCEPT_VOID_REVIEW" && (
                <VoidReviewRow ctx={ctx} c={c} voidSelfDisable={voidSelfDisable} />
              )}

              {/* 待处置 */}
              {showDisposeRow && (
                <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                  <div style={{ fontSize: 11, color: "var(--muted-foreground)" }}>
                    注意：Web 端不放"提交处置完成"按钮（在 App）。
                  </div>
                  <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                    <ActionBtn ctx={ctx} case={c} code="dispose:return_accept" variant="ghost"
                      onClick={() => { act.returnAccept(c.id, meId!); onClose() }}>
                      不在辖区退回
                    </ActionBtn>
                    <ActionBtn ctx={ctx} case={c} code="dispose:void_apply" variant="warn"
                      onClick={() => setDlg("voidApply")}>
                      无法处置·申请作废
                    </ActionBtn>
                    {/* 小循环 + 负责人 escalate */}
                    {c.path === "小循环" && (
                      <ActionBtn ctx={ctx} case={c} code="dispose:escalate" variant="ghost"
                        onClick={() => { act.escalate(c.id, meId!); onClose() }}>
                        转上级大循环
                      </ActionBtn>
                    )}
                  </div>
                  {c.coordNotes.length > 0 && (
                    <div>
                      <div style={{ fontSize: 11, color: "var(--muted-foreground)", marginBottom: 4 }}>协同备注</div>
                      {c.coordNotes.map(n => (
                        <div key={n.id} style={{ fontSize: 11, color: "var(--foreground)", marginBottom: 2 }}>
                          <Tag c="var(--muted-foreground)" style={{ marginRight: 4 }}>{n.by}</Tag>{n.note}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* 待核查：按子阶段分支 */}
              {showVerifyRow && c.subStage !== "ACCEPT_VOID_REVIEW" && <VerifyStageRow ctx={ctx} c={c} dlg={dlg} setDlg={setDlg} voidSelfDisable={voidSelfDisable} onClose={onClose} />}

              {/* 已结束（详情只读） */}
              {c.subStage === "ENDED_ARCHIVE" && (
                <div style={{ fontSize: 12, color: "var(--muted-foreground)" }}>
                  案件已归档，结果：{c.result}
                </div>
              )}
            </div>
          </div>
        </div>
      </Modal>

      <Dialogs
        ctx={ctx}
        c={c}
        dlg={dlg}
        onCloseDlg={() => setDlg(null)}
        onClose={onClose}
      />
    </>
  )
}

/** 作废审核行 */
function VoidReviewRow({ ctx, c, voidSelfDisable }: { ctx: V20Ctx; c: CaseRec; voidSelfDisable: boolean }) {
  const { me, act } = ctx
  const meId = me?.id
  if (voidSelfDisable) {
    return (
      <div style={{ border: "1px solid color-mix(in srgb, var(--status-invalid) 40%, transparent)", borderRadius: 8, padding: 10, background: "color-mix(in srgb, var(--status-invalid) 6%, transparent)" }}>
        <div style={{ fontSize: 12, fontWeight: 700, color: "var(--status-invalid)", marginBottom: 4 }}>
          申请人本人不可自审
        </div>
        <div style={{ fontSize: 11, color: "var(--muted-foreground)" }}>
          作废申请人 {c.voidApplicantId ? ctx.t.accounts.find(a => a.id === c.voidApplicantId)?.name : ""} 不可审核自己提交的作废申请，请转交上级或其他审核人处理。
        </div>
      </div>
    )
  }
  return (
    <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
      <ActionBtn ctx={ctx} case={c} code="verify:approve_void" variant="ok"
        onClick={() => { act.voidApprove(c.id) }}>
        批准作废（进档案）
      </ActionBtn>
      <ActionBtn ctx={ctx} case={c} code="verify:approve_void" variant="ghost"
        onClick={() => { act.voidReject(c.id) }}>
        驳回作废
      </ActionBtn>
      <div style={{ fontSize: 11, color: "var(--muted-foreground)" }}>
        驳回后自动归位：FROM_ACCEPT → ① 受理继续 / FROM_DISPOSE → ③ 原承办人恢复计时 / FROM_CLOSE_REVIEW → ④ 结案审核
      </div>
    </div>
  )
}

/** 核查阶段按钮行（6 子阶段 + 外场） */
function VerifyStageRow({
  ctx, c, dlg, setDlg, voidSelfDisable, onClose,
}: {
  ctx: V20Ctx; c: CaseRec;
  dlg: any; setDlg: (d: any) => void
  voidSelfDisable: boolean; onClose: () => void
}) {
  const { me, act } = ctx
  const meId = me?.id
  switch (c.subStage) {
    case "VERIFY_UNIT_SELF":
      return (
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
          <ActionBtn ctx={ctx} case={c} code="verify:self_check" variant="ok"
            onClick={() => { act.selfCheckPass(c.id, meId!); onClose() }}>自核通过</ActionBtn>
          <ActionBtn ctx={ctx} case={c} code="verify:self_check" variant="danger"
            onClick={() => setDlg("selfFail")}>自核不通过（回②）</ActionBtn>
        </div>
      )
    case "VERIFY_WAIT_APPLY_CLOSE":
      if (!can(ctx.t, meId, "verify:apply_close")) {
        // 社区账号等场景
        return (
          <div style={{ fontSize: 12, color: "var(--muted-foreground)", borderLeft: "3px solid var(--border)", paddingLeft: 8 }}>
            待所属街道/委办局审核人提交结案申请。当前账号无此权限。
          </div>
        )
      }
      return (
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
          <ActionBtn ctx={ctx} case={c} code="verify:apply_close" variant="primary"
            onClick={() => { act.applyClose(c.id, meId!); onClose() }}>申请结案（提交区级审核）</ActionBtn>
        </div>
      )
    case "VERIFY_DISTRICT_CLOSE":
      return (
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <div style={{ fontSize: 11, color: "var(--muted-foreground)" }}>
            5 项可选动作，按 SLA 与核查情况选择：
          </div>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            <ActionBtn ctx={ctx} case={c} code="verify:approve_close" variant="ok"
              onClick={() => { act.closeApprove(c.id); onClose() }}>① 结案通过</ActionBtn>
            <ActionBtn ctx={ctx} case={c} code="verify:approve_close" variant="danger"
              onClick={() => setDlg("closeRework")}>② 没办好·退回重办</ActionBtn>
            <ActionBtn ctx={ctx} case={c} code="verify:approve_close" variant="warn"
              onClick={() => setDlg("closeSupplement")}>③ 缺材料·退回补齐</ActionBtn>
            <ActionBtn ctx={ctx} case={c} code="verify:approve_close" variant="ghost"
              onClick={() => setDlg("closeAssignField")}>④ 按需派外场核查</ActionBtn>
            <ActionBtn ctx={ctx} case={c} code="verify:approve_close" variant="soft"
              onClick={() => setDlg("closeVoidApply")}>⑤ 申请作废·转审核</ActionBtn>
          </div>
        </div>
      )
    case "VERIFY_WAIT_SUPPLEMENT":
      return (
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          {c.supplementNote && (
            <div style={{ fontSize: 11, color: "var(--muted-foreground)", padding: 8, border: "1px dashed var(--border)", borderRadius: 6 }}>
              要求补齐：{c.supplementNote}
            </div>
          )}
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            <ActionBtn ctx={ctx} case={c} code="verify:supplement" variant="primary"
              onClick={() => {
                // 这里简化：实际应由 App 端提交，Web 模拟
                act.submitSupplement(c.id, meId!, c.supplementNote ?? "材料补齐", [])
                onClose()
              }}>提交补齐材料（模拟）</ActionBtn>
          </div>
        </div>
      )
    case "VERIFY_FIELD_CHECK":
      return (
        <div style={{ fontSize: 12, color: "var(--muted-foreground)", borderLeft: "3px solid var(--primary)", paddingLeft: 8 }}>
          {c.fieldTask && <div style={{ marginBottom: 4 }}>外场核查任务：{c.fieldTask.required}</div>}
          当前等待外场核查员回传现场结果。Web 端不可提交（在 App）。
        </div>
      )
    case "VERIFY_VOID_REVIEW":
      return <VoidReviewRow ctx={ctx} c={c} voidSelfDisable={voidSelfDisable} />
    case "VERIFY_LOCAL_LOOP":
      return (
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
          <ActionBtn ctx={ctx} case={c} code="verify:local_close" variant="ok"
            onClick={() => { act.localConfirm(c.id); onClose() }}>确认{ctx.t.meta.localClosedLabel}</ActionBtn>
          <ActionBtn ctx={ctx} case={c} code="verify:local_close" variant="danger"
            onClick={() => setDlg("localFail")}>核查不通过（回②）</ActionBtn>
          {c.path === "小循环" && (
            <ActionBtn ctx={ctx} case={c} code="dispose:escalate" variant="ghost"
              onClick={() => { act.escalate(c.id, meId!); onClose() }}>转上级大循环</ActionBtn>
          )}
        </div>
      )
    default:
      return null
  }
}

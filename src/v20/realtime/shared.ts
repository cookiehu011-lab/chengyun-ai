// realtime 模块共享工具：时间、SLA 状态、Agent 认领倒计时、个人待办队列与标签 helpers
import { useMemo } from "react"
import type { CaseRec, TenantState, SubStage, MainStatus } from "../types"
import { SUBSTAGE_LABEL, STATUS_LABEL } from "../types"
import {
  fmtDur, isOverdue, accountOrgLabel, accountRole, accountTag, can as canAction,
  tenantHasAction, tenantHasSelfCheck, caseVisibleTo, inStatus,
  agentPool, slaFor, isOrgWide, slaSummary,
  claimConfigOf, claimableCasesInPool, claimRemainingMs, accountMatchesCaseScope,
} from "../store"

export {
  fmtDur, isOverdue, accountOrgLabel, accountTag, canAction as can,
  tenantHasAction, tenantHasSelfCheck, caseVisibleTo, inStatus,
  SUBSTAGE_LABEL, STATUS_LABEL, agentPool, slaFor, isOrgWide, slaSummary,
  claimConfigOf, claimableCasesInPool, claimRemainingMs, accountMatchesCaseScope,
}

/** 判定案件/规则演算是否走快速办理路径 */
export function isLocalLoopPath(path: CaseRec["path"]): boolean {
  return path === "小循环"
}

/** 格式化认领剩余保护时间为 MM:SS */
export function fmtCountdown(ms: number): string {
  const totalSec = Math.max(0, Math.ceil(ms / 1000))
  const mm = Math.floor(totalSec / 60)
  const ss = totalSec % 60
  return `${String(mm).padStart(2, "0")}:${String(ss).padStart(2, "0")}`
}

/** 当前 open 状态段的持续毫秒（用于实时计时） */
export function currentOpenMs(c: CaseRec): number {
  const now = Date.now()
  let sum = 0
  for (const s of c.sla) {
    if (s.end === null) sum += now - s.start
  }
  return sum
}

/** SLA 剩余/超出状态字符串 */
export function slaStatus(t: TenantState, c: CaseRec): { label: string; warn: boolean; over: boolean } {
  const lim = slaFor(t, c)
  let over = false; let remaining = Number.POSITIVE_INFINITY
  const now = Date.now()
  for (const s of c.sla) {
    if (s.end !== null) continue
    const h = (now - s.start) / 3600_000
    const limH = s.kind === "处置" ? lim.disposal : lim.check
    if (limH == null) continue
    if (h > limH) { over = true; remaining = Math.min(remaining, h - limH) }
    else remaining = Math.min(remaining, limH - h)
  }
  if (over) return { label: `超时 ${fmtDur(remaining * 3600_000)}`, warn: false, over: true }
  if (remaining === Number.POSITIVE_INFINITY) return { label: "未设 SLA", warn: false, over: false }
  const ms = remaining * 3600_000
  const warn = ms < 30 * 60_000
  return { label: `剩余 ${fmtDur(ms)}`, warn, over }
}

/** 案件主处理人显示串（区分在 Agent 待分配池中 vs 已认领办理中） */
export function handlerLabel(t: TenantState, c: CaseRec): string {
  if (c.subStage === "ACCEPT_POOL") return "在 Agent 待受理池 · 待认领"
  if (c.subStage === "ACCEPT_HANDLING") {
    const n = c.acceptorId ? t.accounts.find(a => a.id === c.acceptorId)?.name ?? "" : ""
    return n ? `${n} 受理中` : "受理办理中"
  }
  if (c.subStage === "ACCEPT_DUTY_REVIEW") return "值班长复核中"
  if (c.subStage === "ACCEPT_VOID_REVIEW" || c.subStage === "VERIFY_VOID_REVIEW") {
    const n = c.voidReviewerId ? t.accounts.find(a => a.id === c.voidReviewerId)?.name ?? "" : ""
    return n ? `${n} 作废审核中` : "在 Agent 待作废池 · 待认领"
  }
  if (c.subStage === "DISPOSE_WAIT_CLAIM") {
    const o = c.orgId ? t.orgs.find(x => x.id === c.orgId)?.name ?? "" : ""
    return o ? `${o} · 待派发 / 待认领` : "责任单位 · 待派发 / 待认领"
  }
  if (c.subStage === "DISPOSE_DOING") {
    const n = c.handlerId ? t.accounts.find(a => a.id === c.handlerId)?.name ?? "" : ""
    return n ? `${n} · App 处置中` : "App 现场处置中"
  }
  if (c.subStage === "VERIFY_UNIT_SELF") return "本单位自核待办"
  if (c.subStage === "VERIFY_WAIT_APPLY_CLOSE") return "本单位待申请结案"
  if (c.subStage === "VERIFY_DISTRICT_CLOSE") {
    const n = c.verifyReviewerId ? t.accounts.find(a => a.id === c.verifyReviewerId)?.name ?? "" : ""
    return n ? `${n} 核查中` : "在 Agent 待核查池 · 待认领"
  }
  if (c.subStage === "VERIFY_WAIT_SUPPLEMENT") return "待责任单位补齐"
  if (c.subStage === "VERIFY_FIELD_CHECK") {
    const n = c.fieldTask?.assignedToId ? t.accounts.find(a => a.id === c.fieldTask!.assignedToId)?.name ?? "" : ""
    return n ? `${n} · App 核查上报` : "待 App 核查上报"
  }
  if (c.subStage === "VERIFY_LOCAL_LOOP") return "本单位负责人核查"
  return "—"
}

/** 列表「当前情况」列：柔和中文状态短词 */
export function situationText(c: CaseRec): { text: string; type: "normal" | "info" | "warning" | "readonly" } {
  switch (c.subStage) {
    case "ACCEPT_POOL": return { text: "在 Agent 池 · 待认领", type: "info" }
    case "ACCEPT_HANDLING": return c.isReflow ? { text: c.reflowLabel || "复核回流待办", type: "warning" } : { text: "已认领 · 受理中", type: "normal" }
    case "ACCEPT_DUTY_REVIEW": return { text: "待值班长复核", type: "warning" }
    case "ACCEPT_VOID_REVIEW": return c.voidReviewerId ? { text: "已认领 · 审作废中", type: "warning" } : { text: "在 Agent 池 · 待审作废", type: "info" }
    case "DISPOSE_WAIT_CLAIM": return { text: "待派发（可指派 / App认领）", type: "info" }
    case "DISPOSE_DOING": return { text: "App 现场处置中", type: "normal" }
    case "VERIFY_UNIT_SELF": return { text: "待本单位自核", type: "normal" }
    case "VERIFY_WAIT_APPLY_CLOSE": return { text: "待申请结案", type: "normal" }
    case "VERIFY_DISTRICT_CLOSE":
      if (c.isReflow) return { text: c.reflowLabel || "回流待核查", type: "warning" }
      return c.verifyReviewerId ? { text: "已认领 · 终审中", type: "normal" } : { text: "在 Agent 池 · 待认领", type: "info" }
    case "VERIFY_WAIT_SUPPLEMENT": return { text: "退回待补齐材料", type: "warning" }
    case "VERIFY_FIELD_CHECK": return { text: "待 App 核查上报", type: "normal" }
    case "VERIFY_VOID_REVIEW": return c.voidReviewerId ? { text: "已认领 · 审作废中", type: "warning" } : { text: "在 Agent 池 · 待审作废", type: "info" }
    case "VERIFY_LOCAL_LOOP": return { text: "待属地闭环确认", type: "normal" }
  }
  if (c.subStage === "ENDED_ARCHIVE") {
    const map: Record<string, { text: string; type: "readonly" }> = {
      CLOSED: { text: "已结案", type: "readonly" },
      LOCAL_CLOSED: { text: "已属地闭环", type: "readonly" },
      VOIDED: { text: "已作废", type: "readonly" },
      INVALID: { text: "已判无效", type: "readonly" },
      SPECIAL_NO_ISSUE: { text: "专项·无问题", type: "readonly" },
    }
    return (c.result && map[c.result]) || { text: "已归档", type: "readonly" }
  }
  return { text: SUBSTAGE_LABEL[c.subStage] ?? "—", type: "normal" }
}

/** 五页签列表映射 */
export function listTabOf(c: CaseRec): "accept" | "dispose" | "verify" | "voidreview" {
  if (c.subStage === "ACCEPT_VOID_REVIEW" || c.subStage === "VERIFY_VOID_REVIEW") return "voidreview"
  if (c.subStage.startsWith("ACCEPT")) return "accept"
  if (c.subStage.startsWith("DISPOSE")) return "dispose"
  return "verify"
}

/**
 * 当前登录账号在指定状态机页签下的个人/本单位待办队列：
 * - 公共坐席池（待受理 / 区级终审待核查 / 待作废审核）默认在 Agent 待分配池中，未认领前不进入本列表；
 * - 已向 Agent 认领的案件、定向回流单（值班长退回/补料回传/外场核查回传）及责任单位自核/属地闭环单直达本列表。
 */
export function myTabTodoCases(
  t: TenantState,
  accountId: string | undefined,
  tab: "accept" | "dispose" | "verify" | "voidreview",
): CaseRec[] {
  if (!accountId) return []
  const acc = t.accounts.find(a => a.id === accountId)
  if (!acc) return []
  const liveCases = t.cases.filter(c => !c.mergedInto && c.subStage !== "ENDED_ARCHIVE" && caseVisibleTo(t, accountId, c))
  const isSupervisorView = (accountRole(t, accountId)?.actions.length ?? 0) === 0

  if (isSupervisorView) {
    return liveCases.filter(c => listTabOf(c) === tab)
  }

  if (tab === "accept") {
    return liveCases.filter(c =>
      (c.subStage === "ACCEPT_HANDLING" && c.acceptorId === accountId) ||
      (c.subStage === "ACCEPT_DUTY_REVIEW" && canAction(t, accountId, "accept:review")),
    )
  }
  if (tab === "dispose") {
    return liveCases.filter(c => c.status === "PENDING_DISPOSE")
  }
  if (tab === "voidreview") {
    return liveCases.filter(c =>
      (c.subStage === "ACCEPT_VOID_REVIEW" || c.subStage === "VERIFY_VOID_REVIEW") &&
      c.voidReviewerId === accountId,
    )
  }

  // tab === "verify"
  const wide = isOrgWide(t, acc.orgId)
  return liveCases.filter(c => {
    if (c.subStage === "VERIFY_DISTRICT_CLOSE") {
      return c.verifyReviewerId === accountId
    }
    if (c.subStage === "VERIFY_FIELD_CHECK") {
      return canAction(t, accountId, "verify:field_feedback") && (!c.fieldTask?.assignedToId || c.fieldTask.assignedToId === accountId)
    }
    if (
      c.subStage === "VERIFY_UNIT_SELF" ||
      c.subStage === "VERIFY_WAIT_APPLY_CLOSE" ||
      c.subStage === "VERIFY_WAIT_SUPPLEMENT" ||
      c.subStage === "VERIFY_LOCAL_LOOP"
    ) {
      const code =
        c.subStage === "VERIFY_UNIT_SELF" ? "verify:self_check" :
        c.subStage === "VERIFY_WAIT_APPLY_CLOSE" ? "verify:apply_close" :
        c.subStage === "VERIFY_WAIT_SUPPLEMENT" ? "verify:supplement" :
        "verify:local_close"
      if (!canAction(t, accountId, code)) return false
      if (!wide) return true
      return c.orgId === acc.orgId
    }
    return false
  })
}

/** 作废申请发起环节文案 */
export function voidOriginLabel(o: CaseRec["voidOrigin"]): string {
  if (o === "FROM_ACCEPT") return "发起于 受理立案阶段"
  if (o === "FROM_DISPOSE") return "发起于 现场处置阶段"
  if (o === "FROM_CLOSE_REVIEW") return "发起于 结案审核阶段"
  if (o === "FROM_REPEAT") return "重复立案作废（关联保留主案）"
  return "—"
}

/** 处置轮次 / 返回次数 串 */
export function roundsLabel(c: CaseRec): string {
  if (c.rounds.length === 0) return "—"
  const parts = [`第 ${c.rounds.length} 轮`]
  if (c.returnedCount > 0) parts.push(`退回${c.returnedCount}次`)
  return parts.join(" / ")
}

/** subStage 语义分组：用于池卡片跳转 */
export function stageGroupKey(sub: SubStage): "accept" | "dispose" | "verify" | "field" | "void" | "other" {
  if (sub === "ACCEPT_VOID_REVIEW") return "void"
  if (sub.startsWith("ACCEPT")) return "accept"
  if (sub.startsWith("DISPOSE")) return "dispose"
  if (sub === "VERIFY_VOID_REVIEW") return "void"
  if (sub === "VERIFY_FIELD_CHECK") return "field"
  if (sub.startsWith("VERIFY")) return "verify"
  return "other"
}

/** mainStatus → 页签 key 映射 */
export function mainStatusToTab(s: MainStatus): "accept" | "dispose" | "verify" | null {
  if (s === "PENDING_ACCEPT") return "accept"
  if (s === "PENDING_DISPOSE") return "dispose"
  if (s === "PENDING_VERIFY") return "verify"
  return null
}

/** 组织显示串 */
export function orgName(t: TenantState, id?: string): string {
  if (!id) return "—"
  return t.orgs.find(o => o.id === id)?.name ?? "—"
}

/** 岗位显示串 */
export function postName(t: TenantState, id?: string): string {
  if (!id) return "—"
  return t.posts.find(p => p.id === id)?.name ?? "—"
}

/** useMemo 包装 agentPool，避免重复计算 */
export function useAgentPool(t: TenantState, accountId: string) {
  return useMemo(() => agentPool(t, accountId), [t, accountId])
}

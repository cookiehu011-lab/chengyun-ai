// realtime 模块共享工具：时间、SLA 状态、标签 helpers、按钮渲染保护
import { useMemo } from "react"
import type { CaseRec, TenantState, SubStage, MainStatus } from "../types"
import { SUBSTAGE_LABEL, STATUS_LABEL } from "../types"
import {
  fmtDur, isOverdue, accountOrgLabel, accountTag, can as canAction,
  tenantHasAction, tenantHasSelfCheck, caseVisibleTo, inStatus,
  agentPool, slaFor,
} from "../store"

export { fmtDur, isOverdue, accountOrgLabel, accountTag, canAction as can,
  tenantHasAction, tenantHasSelfCheck, caseVisibleTo, inStatus,
  SUBSTAGE_LABEL, STATUS_LABEL, agentPool, slaFor }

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
  const warn = ms < 30 * 60_000 // 30 分钟内告警
  return { label: `剩余 ${fmtDur(ms)}`, warn, over }
}

/** 案件主处理人显示串 */
export function handlerLabel(t: TenantState, c: CaseRec): string {
  if (c.subStage === "DISPOSE_WAIT_CLAIM") return "待岗位认领"
  if (c.handlerId) {
    const n = t.accounts.find(a => a.id === c.handlerId)?.name ?? ""
    return `${n} 处置中`
  }
  if (c.acceptorId) {
    const n = t.accounts.find(a => a.id === c.acceptorId)?.name ?? ""
    return `${n} 受理中`
  }
  if (c.subStage === "ACCEPT_POOL") return "待领取"
  return SUBSTAGE_LABEL[c.subStage]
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

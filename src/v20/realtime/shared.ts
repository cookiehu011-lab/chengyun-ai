// realtime 模块共享工具：时间、SLA 状态、标签 helpers、按钮渲染保护
import { useMemo } from "react"
import type { CaseRec, TenantState, SubStage, MainStatus } from "../types"
import { SUBSTAGE_LABEL, STATUS_LABEL } from "../types"
import {
  fmtDur, isOverdue, accountOrgLabel, accountTag, can as canAction,
  tenantHasAction, tenantHasSelfCheck, caseVisibleTo, inStatus,
  agentPool, slaFor, isOrgWide, slaSummary,
} from "../store"

export { fmtDur, isOverdue, accountOrgLabel, accountTag, canAction as can,
  tenantHasAction, tenantHasSelfCheck, caseVisibleTo, inStatus,
  SUBSTAGE_LABEL, STATUS_LABEL, agentPool, slaFor, isOrgWide, slaSummary }

/** 判定案件/规则演算是否走属地直派路径（展示层统一用「属地直派」措辞，不落循环字样） */
export function isLocalLoopPath(path: CaseRec["path"]): boolean {
  return path === "小循环"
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
  const warn = ms < 30 * 60_000 // 30 分钟内告警
  return { label: `剩余 ${fmtDur(ms)}`, warn, over }
}

/** 案件主处理人显示串（按当前环节的等待方显示，避免办理人错位） */
export function handlerLabel(t: TenantState, c: CaseRec): string {
  if (c.subStage === "ACCEPT_POOL") return "待受理岗领取"
  if (c.subStage === "ACCEPT_HANDLING") {
    const n = c.acceptorId ? t.accounts.find(a => a.id === c.acceptorId)?.name ?? "" : ""
    return n ? `${n} 受理中` : "受理办理中"
  }
  if (c.subStage === "ACCEPT_DUTY_REVIEW") return "值班长复核"
  if (c.subStage === "ACCEPT_VOID_REVIEW") return "待审核人审批"
  if (c.subStage === "DISPOSE_WAIT_CLAIM") {
    const p = c.postId ? t.posts.find(x => x.id === c.postId)?.name ?? "" : ""
    return p ? `${p}·待认领` : "待岗位认领"
  }
  if (c.subStage === "DISPOSE_DOING") {
    const n = c.handlerId ? t.accounts.find(a => a.id === c.handlerId)?.name ?? "" : ""
    return n ? `${n} 处置中` : "现场处置中"
  }
  if (c.subStage === "VERIFY_UNIT_SELF") return "待单位自核"
  if (c.subStage === "VERIFY_WAIT_APPLY_CLOSE") return "待申请结案"
  if (c.subStage === "VERIFY_DISTRICT_CLOSE") {
    const n = c.verifyReviewerId ? t.accounts.find(a => a.id === c.verifyReviewerId)?.name ?? "" : ""
    return n ? `${n} 核查中` : "待核查员领取"
  }
  if (c.subStage === "VERIFY_WAIT_SUPPLEMENT") return "待责任单位补齐"
  if (c.subStage === "VERIFY_FIELD_CHECK") {
    const n = c.fieldTask?.assignedToId ? t.accounts.find(a => a.id === c.fieldTask!.assignedToId)?.name ?? "" : ""
    return n ? `${n} 外场核查` : "外场待回传"
  }
  if (c.subStage === "VERIFY_VOID_REVIEW") return "待审核人审批"
  if (c.subStage === "VERIFY_LOCAL_LOOP") return "待负责人核查"
  return "—"
}

/** 列表「当前情况」列：柔和中文状态短词（清零英文枚举码） */
export function situationText(c: CaseRec): { text: string; type: "normal" | "info" | "warning" | "readonly" } {
  switch (c.subStage) {
    case "ACCEPT_POOL": return { text: "待立案受理", type: "info" }
    case "ACCEPT_HANDLING": return { text: "受理办理中", type: "normal" }
    case "ACCEPT_DUTY_REVIEW": return { text: "待值班长复核", type: "warning" }
    case "ACCEPT_VOID_REVIEW": return { text: "待审作废申请", type: "warning" }
    case "DISPOSE_WAIT_CLAIM": return { text: "待岗位认领", type: "info" }
    case "DISPOSE_DOING": return { text: "现场处置中", type: "normal" }
    case "VERIFY_UNIT_SELF": return { text: "待单位自核", type: "normal" }
    case "VERIFY_WAIT_APPLY_CLOSE": return { text: "待申请结案", type: "normal" }
    case "VERIFY_DISTRICT_CLOSE": return { text: "待结案审核", type: "info" }
    case "VERIFY_WAIT_SUPPLEMENT": return { text: "待补齐材料", type: "warning" }
    case "VERIFY_FIELD_CHECK": return { text: "待外场核查回传", type: "normal" }
    case "VERIFY_VOID_REVIEW": return { text: "待审作废申请", type: "warning" }
    case "VERIFY_LOCAL_LOOP": return { text: "待闭环确认", type: "normal" }
  }
  if (c.subStage === "ENDED_ARCHIVE") {
    const map: Record<string, { text: string; type: "readonly" }> = {
      结案: { text: "已结案", type: "readonly" },
      作废: { text: "已作废", type: "readonly" },
      无效: { text: "已判无效", type: "readonly" },
      "专项无问题": { text: "专项·无问题", type: "readonly" },
    }
    return map[c.result] ?? { text: "已归档", type: "readonly" }
  }
  return { text: SUBSTAGE_LABEL[c.subStage] ?? "—", type: "normal" }
}

/** 五页签列表映射：待作废审核从待受理/待核查中拆回独立页签 */
export function listTabOf(c: CaseRec): "accept" | "dispose" | "verify" | "voidreview" {
  if (c.subStage === "ACCEPT_VOID_REVIEW" || c.subStage === "VERIFY_VOID_REVIEW") return "voidreview"
  if (c.subStage.startsWith("ACCEPT")) return "accept"
  if (c.subStage.startsWith("DISPOSE")) return "dispose"
  return "verify"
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

// V2.0 全局响应式 Store：Web 六模块与右侧治理 App 仿真器实时共享同一份状态。
// 内置三池 Agent 批次认领（待受理 / 待核查 / 待作废审核）、超时 T 自动回收重分与定向回流直达机制。
import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react"
import type {
  Account, ActionCode, CaseRec, CloseResult, CustomerRec, DisposeRound, LoopPath, MainStatus,
  MatchResult, Post, RoleDef, SlaSegment, SourceRec, TenantState, TenantTemplate, V20State, VerifyLog,
} from "./types"
import { buildInitialState, buildTenant } from "./seed"
import { appendDchAdd01 } from "./data/dchAdd01"
import {
  accountCoversArea, accountCoversEvent, getWorkflowProfiles, matchDispatchRule, orgSubtree,
  resolveAccountRole, resolveDynamicUnitPool, resolvePost, ruleEventsOf,
} from "./matching"

/* ───────────────────────── 基础工具 ───────────────────────── */

let _uid = 0
const uid = (p: string) => `${p}-${Date.now().toString(36)}${(++_uid).toString(36)}`
const aName = (t: TenantState, id?: string) => t.accounts.find(a => a.id === id)?.name ?? "系统"
const H = 3600_000

function addTrace(c: CaseRec, t: TenantState, actorId: string, action: string, detail?: string) {
  c.timeline.push({ id: uid("tr"), at: Date.now(), actorId, actorName: actorId === "agent" ? "治理 Agent" : aName(t, actorId), action, detail })
}
function addLog(c: CaseRec, round: number, stage: string, actorId: string, actorName: string, action: string, extra?: Partial<VerifyLog>) {
  c.verifyLogs.push({ id: uid("vl"), round, stage, actorId, actorName, action, at: Date.now(), ...extra })
}
function closeOpenSegs(c: CaseRec, at = Date.now()) {
  for (const s of c.sla) if (s.end === null) s.end = at
}
function openSeg(c: CaseRec, kind: SlaSegment["kind"], label: string, at = Date.now()) {
  for (const s of c.sla) if (s.kind === kind && s.end === null) s.end = at
  c.sla.push({ id: uid("seg"), kind, label, start: at, end: null })
}

/* ───────────────────────── 时限与超时 ───────────────────────── */

export function slaFor(t: TenantState, c: CaseRec): { disposal: number | null; check: number | null } {
  const rows = t.slas
  const hit = (level: "minor" | "major" | "category", val: string) =>
    rows.find(r => r.events.some(e => e.level === level && e.value === val))
  const row =
    hit("minor", c.type.minor) ?? hit("major", c.type.major) ?? hit("category", c.type.category) ??
    rows.find(r => r.events.some(e => e.level === "all"))
  const num = (v: string) => (v.trim() === "" ? null : Number(v))
  if (row) return { disposal: num(row.disposal), check: num(row.check) }
  if (t.defaultSla?.enabled) {
    return { disposal: num(t.defaultSla.disposal), check: num(t.defaultSla.check) }
  }
  return { disposal: null, check: null }
}

export function isOverdue(t: TenantState, c: CaseRec): boolean {
  if (c.status === "ENDED" || c.mergedInto) return false
  const lim = slaFor(t, c)
  for (const s of c.sla) {
    if (s.end !== null) continue
    const h = (Date.now() - s.start) / H
    if (s.kind === "处置" && lim.disposal != null && h > lim.disposal) return true
    if (s.kind === "核查" && lim.check != null && h > lim.check) return true
  }
  return false
}

export function naturalMs(c: CaseRec): number {
  return Math.max(0, (c.endedAt ?? Date.now()) - c.createdAt)
}
export function effectiveMs(c: CaseRec): number {
  let paused = 0
  for (const s of c.sla) if (s.pausedBy && s.end != null) paused += s.end - s.start
  return Math.max(0, naturalMs(c) - paused)
}
export function fmtDur(ms: number): string {
  const m = Math.round(ms / 60000)
  if (m < 60) return `${m}分钟`
  const h = Math.floor(m / 60), mm = m % 60
  if (h < 48) return mm ? `${h}小时${mm}分` : `${h}小时`
  return `${Math.floor(h / 24)}天${h % 24}小时`
}

/* ───────────────────────── 权限、岗位匹配与可见域 ───────────────────────── */

export function accountRole(t: TenantState, accountId: string | undefined): RoleDef | undefined {
  const acc = t.accounts.find(a => a.id === accountId)
  return resolveAccountRole(t, acc)
}
export function accountPost(t: TenantState, accountId: string | undefined): Post | undefined {
  const acc = t.accounts.find(a => a.id === accountId)
  return acc?.postId ? t.posts.find(p => p.id === acc.postId) : undefined
}
export function accountOrgLabel(t: TenantState, accountId: string | undefined): string {
  const acc = t.accounts.find(a => a.id === accountId)
  return t.orgs.find(o => o.id === acc?.orgId)?.name ?? ""
}
export function accountTag(t: TenantState, accountId: string | undefined): string {
  const acc = t.accounts.find(a => a.id === accountId)
  if (!acc) return ""
  return `${accountOrgLabel(t, accountId)} · ${accountRole(t, accountId)?.name ?? "未绑角色"}`
}
export function can(t: TenantState, accountId: string | undefined, code: ActionCode): boolean {
  return accountRole(t, accountId)?.actions.includes(code) ?? false
}
export function tenantHasAction(t: TenantState, code: ActionCode): boolean {
  return t.roles.some(r => r.actions.includes(code))
}
export function tenantHasSelfCheck(t: TenantState): boolean {
  return t.roles.some(r => r.actions.includes("verify:self_check"))
}

/** 校验当前账号（直接角色+可选事件/空间收缩范围）是否覆盖该案件 */
export function accountMatchesCaseScope(t: TenantState, accountId: string | undefined, c: CaseRec): boolean {
  const acc = t.accounts.find(a => a.id === accountId)
  if (!acc || acc.status !== "启用") return false
  return accountCoversEvent(t, acc, c.type) && accountCoversArea(t, acc, c.spatialUnit)
}

export function isOrgWide(t: TenantState, orgId: string): boolean {
  const o = t.orgs.find(x => x.id === orgId)
  if (!o) return false
  if (o.parentId === null) return true
  if (o.type === "区" || o.type === "运营中心" || o.type === "直属单位") return true
  const parent = t.orgs.find(x => x.id === o.parentId)
  return o.type === "科室" && parent?.parentId === null
}
export function caseVisibleTo(t: TenantState, accountId: string | undefined, c: CaseRec): boolean {
  if (c.mergedInto) return false
  const acc = t.accounts.find(a => a.id === accountId)
  if (!acc) return false
  if (c.handlerId === acc.id) return true
  if (isOrgWide(t, acc.orgId)) return true
  if (orgSubtree(t.orgs, acc.orgId).has(c.orgId ?? "")) return true
  // 单位动态认领池向下覆盖：派单至上级街道/片区时，下属社区/班组具备对应事件与空间权限的人员可见并认领
  if (c.orgId && orgSubtree(t.orgs, c.orgId).has(acc.orgId) && accountMatchesCaseScope(t, accountId, c)) return true
  return false
}
export const inStatus = (c: CaseRec, st: MainStatus) => c.status === st && !c.mergedInto

/* ───────────────────────── Agent 三池待领计算与剩余保护时间 ───────────────────────── */

export function claimConfigOf(t: TenantState, poolId: "accept" | "check" | "void") {
  const row = t.claims.find(x => x.id === poolId)
  return {
    count: row?.count ?? 5,
    reclaimMinutes: row?.reclaimMinutes ?? (poolId === "accept" ? 30 : poolId === "check" ? 45 : 60),
    autoReclaim: row?.autoReclaim ?? true,
  }
}

/** 当前账号在三大公共池中可认领的待分配池案件列表 */
export function claimableCasesInPool(t: TenantState, accountId: string | undefined, poolId: "accept" | "check" | "void"): CaseRec[] {
  if (!accountId) return []
  if (poolId === "accept") {
    if (!can(t, accountId, "accept:dispatch")) return []
    return t.cases.filter(c => !c.mergedInto && c.subStage === "ACCEPT_POOL" && !c.acceptorId && accountMatchesCaseScope(t, accountId, c))
  }
  if (poolId === "check") {
    if (!can(t, accountId, "verify:approve_close")) return []
    return t.cases.filter(c => !c.mergedInto && c.subStage === "VERIFY_DISTRICT_CLOSE" && !c.verifyReviewerId && accountMatchesCaseScope(t, accountId, c))
  }
  if (!can(t, accountId, "verify:approve_void")) return []
  return t.cases.filter(c =>
    !c.mergedInto &&
    (c.subStage === "ACCEPT_VOID_REVIEW" || c.subStage === "VERIFY_VOID_REVIEW") &&
    !c.voidReviewerId &&
    c.voidApplicantId !== accountId &&
    accountMatchesCaseScope(t, accountId, c),
  )
}

/** 计算某已认领案件的剩余保护毫秒数（回流单或关闭自动回收时返回 null） */
export function claimRemainingMs(t: TenantState, c: CaseRec): number | null {
  if (c.isReflow) return null
  if (c.subStage === "ACCEPT_HANDLING" && c.acceptClaimedAt) {
    const cfg = claimConfigOf(t, "accept")
    if (!cfg.autoReclaim) return null
    return Math.max(0, cfg.reclaimMinutes * 60_000 - (Date.now() - c.acceptClaimedAt))
  }
  if (c.subStage === "VERIFY_DISTRICT_CLOSE" && c.verifyReviewerId && c.verifyClaimedAt) {
    const cfg = claimConfigOf(t, "check")
    if (!cfg.autoReclaim) return null
    return Math.max(0, cfg.reclaimMinutes * 60_000 - (Date.now() - c.verifyClaimedAt))
  }
  if ((c.subStage === "ACCEPT_VOID_REVIEW" || c.subStage === "VERIFY_VOID_REVIEW") && c.voidReviewerId && c.voidClaimedAt) {
    const cfg = claimConfigOf(t, "void")
    if (!cfg.autoReclaim) return null
    return Math.max(0, cfg.reclaimMinutes * 60_000 - (Date.now() - c.voidClaimedAt))
  }
  return null
}

/* ───────────────────────── 配置防呆与辖区契约 ───────────────────────── */

export type RefCheckKind = "org" | "post" | "role" | "standard"

export function refCheck(t: TenantState, kind: RefCheckKind, id: string): { ok: boolean; reason?: string } {
  const live = (c: CaseRec) => c.status !== "ENDED" && !c.mergedInto
  const reasons: string[] = []
  if (kind === "org") {
    if (t.orgs.some(o => o.parentId === id)) reasons.push("存在下级组织")
    if (t.accounts.some(a => a.orgId === id)) reasons.push("被账号引用")
    if (t.cases.some(c => c.orgId === id && live(c))) reasons.push("存在在途案件")
  } else if (kind === "post") {
    if (t.accounts.some(a => a.postId === id)) reasons.push("被账号引用")
    if (t.cases.some(c => c.postId === id && live(c))) reasons.push("存在在途案件")
  } else if (kind === "role") {
    if (t.accounts.some(a => resolveAccountRole(t, a)?.id === id)) reasons.push("被账号引用")
  } else if (kind === "standard") {
    const std = t.stds.find(x => x.id === id)
    if (std) {
      if (t.rules.some(r => ruleEventsOf(r).some(e => e.level === "minor" && e.value === std.minor))) reasons.push("被派发规则引用")
      if (t.slas.some(r => r.events.some(e => e.level === "minor" && e.value === std.minor))) reasons.push("被时限配置引用")
      if (t.cases.some(c => c.type.minor === std.minor && live(c))) reasons.push("存在在途案件")
    }
  }
  if (reasons.length === 0) return { ok: true }
  return { ok: false, reason: `${reasons.join("；")}，禁止删除` }
}

export function casesInScope(t: TenantState, accountId: string | undefined): CaseRec[] {
  const acc = t.accounts.find(a => a.id === accountId)
  if (!acc) return []
  return t.cases.filter(c => caseVisibleTo(t, accountId, c))
}

export function workbenchGuard(t: TenantState, accountId: string | undefined, query: string): { allowed: boolean; message?: string } {
  const q = query.trim()
  if (!q) return { allowed: true }
  const c = t.cases.find(x => x.id === q) ?? t.cases.find(x => x.id.endsWith(q))
  if (!c || caseVisibleTo(t, accountId, c)) return { allowed: true }
  return { allowed: false, message: "当前账号无权查看其他辖区案卷" }
}

export function slaSummary(c: CaseRec): {
  totalText: string
  effectiveText: string
  pausedText: string
  pauseItems: { label: string; durationText: string }[]
} {
  const total = naturalMs(c)
  const eff = effectiveMs(c)
  const paused = Math.max(0, total - eff)
  const pauseItems = c.sla
    .filter(s => s.pausedBy && s.end != null)
    .map(s => ({ label: `${s.pausedBy}（${s.label}）`, durationText: fmtDur((s.end as number) - s.start) }))
  return { totalText: fmtDur(total), effectiveText: fmtDur(eff), pausedText: fmtDur(paused), pauseItems }
}

/* ───────────────────────── Agent 处理池（全量在途监控） ───────────────────────── */

export function agentPool(t: TenantState, accountId: string) {
  const cs = t.cases.filter(c => !c.mergedInto && c.status !== "ENDED" && caseVisibleTo(t, accountId, c))
  const g = (f: (c: CaseRec) => boolean) => cs.filter(f)
  const accept = g(c => c.status === "PENDING_ACCEPT" && c.subStage !== "ACCEPT_VOID_REVIEW")
  const dispose = g(c => c.status === "PENDING_DISPOSE")
  const verify = g(c => c.status === "PENDING_VERIFY" && !["VERIFY_FIELD_CHECK", "VERIFY_VOID_REVIEW"].includes(c.subStage))
  const field = g(c => c.subStage === "VERIFY_FIELD_CHECK")
  const voiding = g(c => c.subStage === "VERIFY_VOID_REVIEW" || c.subStage === "ACCEPT_VOID_REVIEW")
  const acc = t.accounts.find(a => a.id === accountId)
  const mine = g(c =>
    (c.subStage === "ACCEPT_HANDLING" && c.acceptorId === accountId) ||
    (c.subStage === "ACCEPT_DUTY_REVIEW" && can(t, accountId, "accept:review")) ||
    (c.subStage === "DISPOSE_DOING" && c.handlerId === accountId) ||
    (c.subStage === "VERIFY_WAIT_SUPPLEMENT" && !!acc && c.orgId === acc.orgId) ||
    (c.subStage === "VERIFY_DISTRICT_CLOSE" && c.verifyReviewerId === accountId) ||
    ((c.subStage === "ACCEPT_VOID_REVIEW" || c.subStage === "VERIFY_VOID_REVIEW") && c.voidReviewerId === accountId))
  const claimable =
    claimableCasesInPool(t, accountId, "accept").length +
    claimableCasesInPool(t, accountId, "check").length +
    claimableCasesInPool(t, accountId, "void").length
  const cnt = (arr: CaseRec[]) => ({ total: arr.length, overdue: arr.filter(c => isOverdue(t, c)).length })
  return {
    all: cs,
    mineCount: mine.length,
    claimableCount: claimable,
    groups: [
      { key: "accept", label: "等待受理", sub: "含 Agent 池待认领 / 受理中", ...cnt(accept), cases: accept },
      { key: "dispose", label: "等待处置反馈", sub: "App 端待认领 / 现场处置中", ...cnt(dispose), cases: dispose },
      { key: "verify", label: "等待核查", sub: "含单位自核 / Agent 终审池 / 待补齐", ...cnt(verify), cases: verify },
      { key: "field", label: "等待核查上报", sub: "App 端外场实勘回传中", ...cnt(field), cases: field },
      { key: "void", label: "等待作废审核", sub: "含 Agent 待作废池 / 裁定中", ...cnt(voiding), cases: voiding },
    ],
  }
}

export function resultStats(t: TenantState) {
  const ended = t.cases.filter(c => c.status === "ENDED" && !c.mergedInto)
  const by = (r: CloseResult) => ended.filter(c => c.result === r).length
  return {
    total: ended.length,
    closed: by("CLOSED"),
    localClosed: by("LOCAL_CLOSED"),
    voided: by("VOIDED"),
    invalid: by("INVALID"),
    special: by("SPECIAL_NO_ISSUE"),
    cameraFunnel: {
      identified: t.cases.filter(c => c.sources[0]?.source === "摄像头识别" && !c.mergedInto).length,
      filed: t.cases.filter(c => c.sources[0]?.source === "摄像头识别" && !c.mergedInto && c.status === "ENDED" && c.result === "CLOSED").length,
    },
  }
}

/* ───────────────────────── Action 实现 ───────────────────────── */

export const VOID_REASON_OPTIONS = [
  "非本辖区",
  "不属职权范围",
  "重复立案（关联保留主案）",
  "虚假上报",
  "已自行解决",
  "其他",
]

export interface RegisterInput {
  source: CaseRec["source"]
  type: { category: string; major: string; minor: string }
  level: CaseRec["level"]
  locationDesc: string
  spatialUnit: string
  imgs: string[]
  reporter?: string
  desc?: string
  sourceNo?: string
}

export interface RegisterResult {
  kind: "created" | "duplicate"
  caseId: string
  message: string
}

type Mut = (fn: (s: V20State) => void) => void

/** 执行一次超时未办自动回收检查，返回回收数量 */
function sweepExpiredClaimsInTenant(t: TenantState, nowMs = Date.now()): number {
  let reclaimed = 0
  const accCfg = claimConfigOf(t, "accept")
  const chkCfg = claimConfigOf(t, "check")
  const voidCfg = claimConfigOf(t, "void")

  for (const c of t.cases) {
    if (c.status === "ENDED" || c.mergedInto || c.isReflow) continue
    if (accCfg.autoReclaim && c.subStage === "ACCEPT_HANDLING" && c.acceptorId && c.acceptClaimedAt) {
      if (nowMs - c.acceptClaimedAt >= accCfg.reclaimMinutes * 60_000) {
        const prevName = aName(t, c.acceptorId)
        c.acceptorId = undefined
        c.acceptClaimedAt = undefined
        c.subStage = "ACCEPT_POOL"
        addTrace(c, t, "agent", "认领超时自动回收", `原认领人 ${prevName} 超过 ${accCfg.reclaimMinutes} 分钟未办理，Agent 已收回待受理池重新分配`)
        reclaimed++
      }
    } else if (chkCfg.autoReclaim && c.subStage === "VERIFY_DISTRICT_CLOSE" && c.verifyReviewerId && c.verifyClaimedAt) {
      if (nowMs - c.verifyClaimedAt >= chkCfg.reclaimMinutes * 60_000) {
        const prevName = aName(t, c.verifyReviewerId)
        c.verifyReviewerId = undefined
        c.verifyClaimedAt = undefined
        addTrace(c, t, "agent", "认领超时自动回收", `原认领人 ${prevName} 超过 ${chkCfg.reclaimMinutes} 分钟未办理，Agent 已收回待核查池重新分配`)
        reclaimed++
      }
    } else if (voidCfg.autoReclaim && (c.subStage === "ACCEPT_VOID_REVIEW" || c.subStage === "VERIFY_VOID_REVIEW") && c.voidReviewerId && c.voidClaimedAt) {
      if (nowMs - c.voidClaimedAt >= voidCfg.reclaimMinutes * 60_000) {
        const prevName = aName(t, c.voidReviewerId)
        c.voidReviewerId = undefined
        c.voidClaimedAt = undefined
        addTrace(c, t, "agent", "认领超时自动回收", `原认领人 ${prevName} 超过 ${voidCfg.reclaimMinutes} 分钟未办理，Agent 已收回待作废池重新分配`)
        reclaimed++
      }
    }
  }
  return reclaimed
}

function makeActions(mut: Mut) {
  const T = (s: V20State) => s.tenants[s.currentTenantId]
  const caseOf = (t: TenantState, id: string) => t.cases.find(c => c.id === id)

  return {
    /* —— 顶栏与双端控制器 —— */
    switchTenant(id: string) {
      mut(s => {
        s.currentTenantId = id
        s.webAccountId = defaultWebAccount(s.tenants[id])
        s.appAccountId = defaultAppAccount(s.tenants[id])
        s.appFocusCaseId = null
      })
    },
    switchWeb(id: string) { mut(s => { s.webAccountId = id }) },
    switchApp(id: string) { mut(s => { s.appAccountId = id }) },
    toggleApp(v?: boolean, focusCaseId?: string | null) {
      mut(s => {
        s.appOpen = v ?? !s.appOpen
        if (focusCaseId !== undefined) s.appFocusCaseId = focusCaseId
        // 打开 App 且未指定具体案件时，优先与当前 Web 登录身份同步（若该角色已开通 App 端）
        if (s.appOpen && !focusCaseId) {
          const t = T(s)
          const webAcc = t.accounts.find(a => a.id === s.webAccountId && a.status === "启用")
          const webRole = webAcc ? accountRole(t, webAcc.id) : undefined
          if (webAcc && (webRole?.appModules?.length ?? 0) > 0) {
            s.appAccountId = webAcc.id
          }
        }
        // 若指定了目标案件且有对应经办人/单位处置人，自动帮演示切到可办理该单的 App 账号
        if (focusCaseId && s.appOpen) {
          const t = T(s)
          const c = caseOf(t, focusCaseId)
          if (c) {
            if (c.subStage === "VERIFY_FIELD_CHECK") {
              const fld = c.fieldTask?.assignedToId ?? t.accounts.find(a => a.status === "启用" && can(t, a.id, "verify:field_feedback"))?.id
              if (fld) s.appAccountId = fld
            } else if (c.handlerId) {
              s.appAccountId = c.handlerId
            } else if (c.orgId) {
              const pool = resolveDynamicUnitPool(t, c.orgId, c.type, c.spatialUnit)
              const u = pool.eligibleWorkers[0]?.id ?? t.accounts.find(a => a.status === "启用" && orgSubtree(t.orgs, c.orgId!).has(a.orgId) && can(t, a.id, "dispose:execute"))?.id
              if (u) s.appAccountId = u
            }
          }
        }
      })
    },
    clearAppFocus() { mut(s => { s.appFocusCaseId = null }) },
    resetAll() {
      try { localStorage.removeItem(STORE_KEY) } catch { /* ignore */ }
      mut(s => { Object.assign(s, buildInitialState()) })
    },

    createCustomer(name: string, template: TenantTemplate, extra?: Partial<CustomerRec>): string {
      let newId = ""
      mut(s => {
        const id = `t${Date.now().toString(36)}${Math.floor(Math.random() * 1000)}`
        s.tenants[id] = buildTenant(template, id, name, extra)
        const sup = s.tenants["seetime"]
        const rec: CustomerRec = {
          id,
          name,
          template,
          createdAt: Date.now(),
          status: "启用",
          ...extra,
        }
        if (sup) sup.customers = [rec, ...(sup.customers ?? [])]
        newId = id
      })
      return newId
    },

    updateCustomer(id: string, patch: Partial<CustomerRec>) {
      mut(s => {
        const sup = s.tenants["seetime"]
        if (sup && sup.customers) {
          const target = sup.customers.find(c => c.id === id)
          if (target) Object.assign(target, patch)
        }
        const ten = s.tenants[id]
        if (ten && patch.name) ten.meta.name = patch.name
      })
    },

    toggleCustomerStatus(id: string) {
      mut(s => {
        const sup = s.tenants["seetime"]
        const target = sup?.customers?.find(c => c.id === id)
        if (target) {
          target.status = target.status === "停用" ? "启用" : "停用"
        }
      })
    },

    editConfig(fn: (t: TenantState) => void) {
      mut(s => {
        const t = T(s)
        fn(t)
        // 若账号被停用，立即释放其名下认领中的公共池案件回 Agent 池
        for (const acc of t.accounts) {
          if (acc.status === "停用") {
            for (const c of t.cases) {
              if (c.subStage === "ACCEPT_HANDLING" && c.acceptorId === acc.id) {
                c.acceptorId = undefined; c.acceptClaimedAt = undefined; c.subStage = "ACCEPT_POOL"
                addTrace(c, t, "agent", "账号停用释放", `账号 ${acc.name} 已停用，案件释放回待受理池`)
              }
              if (c.subStage === "VERIFY_DISTRICT_CLOSE" && c.verifyReviewerId === acc.id) {
                c.verifyReviewerId = undefined; c.verifyClaimedAt = undefined
                addTrace(c, t, "agent", "账号停用释放", `账号 ${acc.name} 已停用，案件释放回待核查池`)
              }
              if ((c.subStage === "ACCEPT_VOID_REVIEW" || c.subStage === "VERIFY_VOID_REVIEW") && c.voidReviewerId === acc.id) {
                c.voidReviewerId = undefined; c.voidClaimedAt = undefined
                addTrace(c, t, "agent", "账号停用释放", `账号 ${acc.name} 已停用，案件释放回待作废审核池`)
              }
            }
          }
        }
        // 若当前 Web 登录账号被停用或删除，自动切至可用账号
        const curWeb = t.accounts.find(a => a.id === s.webAccountId)
        if (!curWeb || curWeb.status === "停用") {
          s.webAccountId = defaultWebAccount(t)
        }
      })
    },
    clueValid(clueId: string) {
      mut(s => {
        const t = T(s), cl = t.clues.find(x => x.id === clueId)
        if (!cl || cl.status !== "待审核") return
        const m = matchDispatchRule(t, "摄像头识别", { category: cl.major, major: cl.major, minor: cl.minor }, cl.spatialUnit)
        const id = takeCaseNo(t)
        const locFallback = cl.locationDesc?.trim() || cl.camera || t.meta.rootArea
        const c = blankCase(id, t, "摄像头识别", { category: cl.major, major: cl.major, minor: cl.minor }, "一般", locFallback, cl.spatialUnit, m, cl.imgs)
        applyMatch(c, m, t)
        if (cl.camera) c.camera = cl.camera
        t.cases.push(c)
        cl.status = "有效"; cl.caseId = id
      })
    },
    clueInvalid(clueId: string, reason: string) {
      mut(s => {
        const t = T(s), cl = t.clues.find(x => x.id === clueId)
        if (!cl || cl.status !== "待审核" || !reason.trim()) return
        const id = takeCaseNo(t)
        const c = blankCase(id, t, "摄像头识别", { category: cl.major, major: cl.major, minor: cl.minor }, "一般", cl.locationDesc, cl.spatialUnit,
          { status: "MATCHED", path: "大循环", org: "manual", post: "", ruleSummary: "" }, cl.imgs)
        c.status = "ENDED"; c.subStage = "ENDED_ARCHIVE"; c.result = "INVALID"
        c.endedAt = Date.now(); c.endedById = s.webAccountId
        closeOpenSegs(c)
        c.ruleNote = `线索判无效：${reason}`
        addTrace(c, t, s.webAccountId, "线索判无效（进档案·无效）", reason)
        t.cases.push(c)
        cl.status = "无效"; cl.reason = reason; cl.caseId = id
      })
    },

    /* —— 三池 Agent 认领、手动释放与超时模拟回收 —— */
    claimAcceptBatch(): number {
      let got = 0
      mut(s => {
        const t = T(s), me = s.webAccountId
        if (!can(t, me, "accept:dispatch")) return
        const cfg = claimConfigOf(t, "accept")
        const currentMine = t.cases.filter(c => !c.mergedInto && c.subStage === "ACCEPT_HANDLING" && c.acceptorId === me && !c.isReflow).length
        const quota = Math.max(0, cfg.count - currentMine)
        if (quota === 0) return
        const pool = claimableCasesInPool(t, me, "accept").slice(0, quota)
        const ts = Date.now()
        for (const c of pool) {
          c.acceptorId = me
          c.acceptClaimedAt = ts
          c.isReflow = false
          c.reflowLabel = undefined
          c.subStage = "ACCEPT_HANDLING"
          addTrace(c, t, me, "向 Agent 认领受理", `认领保护时长 ${cfg.reclaimMinutes} 分钟`)
          got++
        }
      })
      return got
    },
    claimVerifyBatch(): number {
      let got = 0
      mut(s => {
        const t = T(s), me = s.webAccountId
        if (!can(t, me, "verify:approve_close")) return
        const cfg = claimConfigOf(t, "check")
        const currentMine = t.cases.filter(c => !c.mergedInto && c.subStage === "VERIFY_DISTRICT_CLOSE" && c.verifyReviewerId === me && !c.isReflow).length
        const quota = Math.max(0, cfg.count - currentMine)
        if (quota === 0) return
        const pool = claimableCasesInPool(t, me, "check").slice(0, quota)
        const ts = Date.now()
        for (const c of pool) {
          c.verifyReviewerId = me
          c.verifyClaimedAt = ts
          c.isReflow = false
          c.reflowLabel = undefined
          addTrace(c, t, me, "向 Agent 认领核查", `认领保护时长 ${cfg.reclaimMinutes} 分钟`)
          got++
        }
      })
      return got
    },
    claimVoidBatch(): number {
      let got = 0
      mut(s => {
        const t = T(s), me = s.webAccountId
        if (!can(t, me, "verify:approve_void")) return
        const cfg = claimConfigOf(t, "void")
        const currentMine = t.cases.filter(c => !c.mergedInto && (c.subStage === "ACCEPT_VOID_REVIEW" || c.subStage === "VERIFY_VOID_REVIEW") && c.voidReviewerId === me).length
        const quota = Math.max(0, cfg.count - currentMine)
        if (quota === 0) return
        const pool = claimableCasesInPool(t, me, "void").slice(0, quota)
        const ts = Date.now()
        for (const c of pool) {
          c.voidReviewerId = me
          c.voidClaimedAt = ts
          addTrace(c, t, me, "向 Agent 认领作废审核", `认领保护时长 ${cfg.reclaimMinutes} 分钟`)
          got++
        }
      })
      return got
    },
    acceptCancelClaim(caseId: string) {
      mut(s => {
        const t = T(s), c = caseOf(t, caseId)
        if (!c || c.subStage !== "ACCEPT_HANDLING") return
        c.subStage = "ACCEPT_POOL"; c.acceptorId = undefined; c.acceptClaimedAt = undefined; c.isReflow = undefined; c.reflowLabel = undefined
        addTrace(c, t, s.webAccountId, "释放回待受理池", "人工主动退回 Agent 待分配池")
      })
    },
    verifyCancelClaim(caseId: string) {
      mut(s => {
        const t = T(s), c = caseOf(t, caseId)
        if (!c || c.subStage !== "VERIFY_DISTRICT_CLOSE" || c.verifyReviewerId !== s.webAccountId) return
        c.verifyReviewerId = undefined; c.verifyClaimedAt = undefined; c.isReflow = undefined; c.reflowLabel = undefined
        addTrace(c, t, s.webAccountId, "释放回待核查池", "人工主动退回 Agent 待分配池")
      })
    },
    voidCancelClaim(caseId: string) {
      mut(s => {
        const t = T(s), c = caseOf(t, caseId)
        if (!c || (c.subStage !== "ACCEPT_VOID_REVIEW" && c.subStage !== "VERIFY_VOID_REVIEW") || c.voidReviewerId !== s.webAccountId) return
        c.voidReviewerId = undefined; c.voidClaimedAt = undefined
        addTrace(c, t, s.webAccountId, "释放回待作废审核池", "人工主动退回 Agent 待分配池")
      })
    },
    /** 临期守护顺延：为正在办理中的已认领案件顺延保护时长（默认 +15 分钟） */
    extendClaimTime(caseId: string, extraMinutes = 15) {
      mut(s => {
        const t = T(s), c = caseOf(t, caseId)
        if (!c) return
        const now = Date.now()
        if (c.subStage === "ACCEPT_HANDLING" && c.acceptorId === s.webAccountId) {
          const cfg = claimConfigOf(t, "accept")
          const curRem = Math.max(0, cfg.reclaimMinutes * 60_000 - (now - (c.acceptClaimedAt ?? now)))
          const targetRem = Math.min((cfg.reclaimMinutes + extraMinutes) * 60_000, curRem + extraMinutes * 60_000)
          c.acceptClaimedAt = now - (cfg.reclaimMinutes * 60_000 - targetRem)
          addTrace(c, t, s.webAccountId, "顺延认领保护时间", `正在办理中，顺延保护时长 +${extraMinutes} 分钟`)
        } else if (c.subStage === "VERIFY_DISTRICT_CLOSE" && c.verifyReviewerId === s.webAccountId) {
          const cfg = claimConfigOf(t, "check")
          const curRem = Math.max(0, cfg.reclaimMinutes * 60_000 - (now - (c.verifyClaimedAt ?? now)))
          const targetRem = Math.min((cfg.reclaimMinutes + extraMinutes) * 60_000, curRem + extraMinutes * 60_000)
          c.verifyClaimedAt = now - (cfg.reclaimMinutes * 60_000 - targetRem)
          addTrace(c, t, s.webAccountId, "顺延认领保护时间", `正在核查中，顺延保护时长 +${extraMinutes} 分钟`)
        } else if ((c.subStage === "ACCEPT_VOID_REVIEW" || c.subStage === "VERIFY_VOID_REVIEW") && c.voidReviewerId === s.webAccountId) {
          const cfg = claimConfigOf(t, "void")
          const curRem = Math.max(0, cfg.reclaimMinutes * 60_000 - (now - (c.voidClaimedAt ?? now)))
          const targetRem = Math.min((cfg.reclaimMinutes + extraMinutes) * 60_000, curRem + extraMinutes * 60_000)
          c.voidClaimedAt = now - (cfg.reclaimMinutes * 60_000 - targetRem)
          addTrace(c, t, s.webAccountId, "顺延认领保护时间", `正在审核中，顺延保护时长 +${extraMinutes} 分钟`)
        }
      })
    },
    /** 演示辅助：将当前认领案件拨至仅剩 52 秒临期状态，便于直观测试 ≤60s 呼吸告警与详情页顺延守护条 */
    simulateNearExpiry(poolId?: "accept" | "check" | "void", caseId?: string): number {
      let touched = 0
      mut(s => {
        const t = T(s)
        const now = Date.now()
        for (const c of t.cases) {
          if (c.isReflow) continue
          if (caseId && c.id !== caseId) continue
          if ((!poolId || poolId === "accept") && c.subStage === "ACCEPT_HANDLING" && c.acceptorId === s.webAccountId && c.acceptClaimedAt) {
            const cfg = claimConfigOf(t, "accept")
            c.acceptClaimedAt = now - (cfg.reclaimMinutes * 60_000 - 52_000)
            touched++
          }
          if ((!poolId || poolId === "check") && c.subStage === "VERIFY_DISTRICT_CLOSE" && c.verifyReviewerId === s.webAccountId && c.verifyClaimedAt) {
            const cfg = claimConfigOf(t, "check")
            c.verifyClaimedAt = now - (cfg.reclaimMinutes * 60_000 - 52_000)
            touched++
          }
          if ((!poolId || poolId === "void") && (c.subStage === "ACCEPT_VOID_REVIEW" || c.subStage === "VERIFY_VOID_REVIEW") && c.voidReviewerId === s.webAccountId && c.voidClaimedAt) {
            const cfg = claimConfigOf(t, "void")
            c.voidClaimedAt = now - (cfg.reclaimMinutes * 60_000 - 52_000)
            touched++
          }
        }
      })
      return touched
    },
    /** 定时检查或演示一键模拟超时回收 */
    sweepExpiredClaims(forceSimulate = false): number {
      let n = 0
      mut(s => {
        const t = T(s)
        if (forceSimulate) {
          // 演示快捷验证：将当前账号认领中的非回流案件时间戳拨前至超限，触发真实回收留痕
          for (const c of t.cases) {
            if (c.isReflow) continue
            if (c.subStage === "ACCEPT_HANDLING" && c.acceptorId === s.webAccountId && c.acceptClaimedAt) c.acceptClaimedAt = 1
            if (c.subStage === "VERIFY_DISTRICT_CLOSE" && c.verifyReviewerId === s.webAccountId && c.verifyClaimedAt) c.verifyClaimedAt = 1
            if ((c.subStage === "ACCEPT_VOID_REVIEW" || c.subStage === "VERIFY_VOID_REVIEW") && c.voidReviewerId === s.webAccountId && c.voidClaimedAt) c.voidClaimedAt = 1
          }
        }
        n = sweepExpiredClaimsInTenant(t, Date.now())
      })
      return n
    },

    /* —— 待受理业务动作 —— */
    acceptInvalid(caseId: string, reason: string) {
      mut(s => {
        const t = T(s), c = caseOf(t, caseId)
        if (!c || c.status !== "PENDING_ACCEPT" || !reason.trim()) return
        c.status = "ENDED"; c.subStage = "ENDED_ARCHIVE"; c.result = "INVALID"
        c.endedAt = Date.now(); c.endedById = s.webAccountId
        c.acceptClaimedAt = undefined
        closeOpenSegs(c)
        addTrace(c, t, s.webAccountId, "不予立案（进档案·无效）", reason)
      })
    },
    acceptSpecialNoIssue(caseId: string) {
      mut(s => {
        const t = T(s), c = caseOf(t, caseId)
        if (!c || c.source !== "专项点位" || c.status !== "PENDING_ACCEPT") return
        c.status = "ENDED"; c.subStage = "ENDED_ARCHIVE"; c.result = "SPECIAL_NO_ISSUE"
        c.endedAt = Date.now(); c.endedById = s.webAccountId
        c.acceptClaimedAt = undefined
        closeOpenSegs(c)
        addTrace(c, t, s.webAccountId, "专项到点无问题（进档案）", "")
      })
    },
    acceptDutyReview(caseId: string, note?: string) {
      mut(s => {
        const t = T(s), c = caseOf(t, caseId)
        if (!c || c.subStage !== "ACCEPT_HANDLING" || !tenantHasAction(t, "accept:review")) return
        c.prevAcceptorId = c.acceptorId ?? s.webAccountId
        c.acceptClaimedAt = undefined
        c.subStage = "ACCEPT_DUTY_REVIEW"
        addTrace(c, t, s.webAccountId, "转值班长复核", note?.trim() || "请值班长核定立案口径或权属归口")
      })
    },
    dutyDecide(caseId: string, pass: boolean, note: string) {
      mut(s => {
        const t = T(s), c = caseOf(t, caseId)
        if (!c || c.subStage !== "ACCEPT_DUTY_REVIEW" || !can(t, s.webAccountId, "accept:review")) return
        c.subStage = "ACCEPT_HANDLING"
        c.acceptorId = c.prevAcceptorId ?? c.acceptorId
        c.isReflow = true
        c.reflowLabel = pass ? "值班长复核通过回流" : "值班长退回修改"
        c.acceptClaimedAt = undefined
        addTrace(c, t, s.webAccountId, pass ? "值班长复核通过" : "值班长复核退回原受理人", note)
      })
    },
    acceptVoidApply(caseId: string, reason: string, repeatMainNo?: string) {
      mut(s => {
        const t = T(s), c = caseOf(t, caseId)
        if (!c || c.status !== "PENDING_ACCEPT" || !reason.trim() || !can(t, s.webAccountId, "accept:void_apply")) return
        const mainWf = getWorkflowProfiles(t).find(w => w.loopPath === "大循环") ?? getWorkflowProfiles(t)[0]
        c.voidOrigin = repeatMainNo?.trim() ? "FROM_REPEAT" : "FROM_ACCEPT"
        c.voidApplicantId = s.webAccountId
        c.voidReason = reason
        c.voidReviewerId = undefined; c.voidClaimedAt = undefined
        if (repeatMainNo?.trim()) c.repeatMainNo = repeatMainNo.trim()
        if (mainWf?.enableStrictVoid === false) {
          c.status = "ENDED"; c.subStage = "ENDED_ARCHIVE"; c.result = "VOIDED"
          c.endedAt = Date.now(); c.endedById = s.webAccountId; c.acceptClaimedAt = undefined
          closeOpenSegs(c)
          addTrace(c, t, s.webAccountId, "直接作废归档（进档案·作废）", reason.trim())
          return
        }
        c.subStage = "ACCEPT_VOID_REVIEW"
        addTrace(c, t, s.webAccountId, "受理时申请作废", `${reason.trim()}${repeatMainNo?.trim() ? `（关联保留主案 ${repeatMainNo.trim()}）` : ""}（进入 Agent 待作废审核池）`)
      })
    },
    closeVoidApply(caseId: string, byId: string, reason: string, repeatMainNo?: string) {
      mut(s => {
        const t = T(s), c = caseOf(t, caseId)
        if (!c || c.status !== "PENDING_VERIFY" || c.subStage !== "VERIFY_DISTRICT_CLOSE" || !reason.trim()) return
        const mainWf = getWorkflowProfiles(t).find(w => w.loopPath === "大循环") ?? getWorkflowProfiles(t)[0]
        c.voidOrigin = repeatMainNo?.trim() ? "FROM_REPEAT" : "FROM_CLOSE_REVIEW"
        c.voidApplicantId = byId
        c.voidReason = reason
        c.voidReviewerId = undefined; c.voidClaimedAt = undefined
        if (repeatMainNo?.trim()) c.repeatMainNo = repeatMainNo.trim()
        if (mainWf?.enableStrictVoid === false) {
          c.status = "ENDED"; c.subStage = "ENDED_ARCHIVE"; c.result = "VOIDED"
          c.endedAt = Date.now(); c.endedById = byId; c.verifyClaimedAt = undefined
          closeOpenSegs(c)
          addTrace(c, t, byId, "直接作废归档（进档案·作废）", reason.trim())
          return
        }
        c.prevVerifyReviewerId = c.verifyReviewerId ?? byId
        c.subStage = "VERIFY_VOID_REVIEW"
        const seg = c.sla.find(x => x.kind === "核查" && !x.end)
        if (seg) seg.pausedBy = "作废审核"
        addTrace(c, t, byId, "申请作废（审结案阶段）", `${reason.trim()}（进入 Agent 待作废审核池）`)
      })
    },
    voidApprove(caseId: string, opinion?: string) {
      mut(s => {
        const t = T(s), c = caseOf(t, caseId)
        if (!c || !can(t, s.webAccountId, "verify:approve_void")) return
        if (!c.voidApplicantId || c.voidApplicantId === s.webAccountId) return
        if (c.subStage !== "ACCEPT_VOID_REVIEW" && c.subStage !== "VERIFY_VOID_REVIEW") return
        c.status = "ENDED"; c.subStage = "ENDED_ARCHIVE"; c.result = "VOIDED"
        c.endedAt = Date.now(); c.endedById = s.webAccountId
        c.voidClaimedAt = undefined
        if (c.repeatMainNo) {
          c.voidOrigin = "FROM_REPEAT"
          const main = t.cases.find(x => x.id === c.repeatMainNo && x.id !== c.id)
          if (main) addTrace(main, t, s.webAccountId, "关联副案已作废", `${c.id}（${c.voidReason ?? ""}）`)
        }
        closeOpenSegs(c)
        addTrace(c, t, s.webAccountId, "批准作废（进档案·作废）", opinion?.trim() ? `审核意见：${opinion.trim()}；原申请理由：${c.voidReason ?? ""}` : c.voidReason)
      })
    },
    voidReject(caseId: string, opinion?: string) {
      mut(s => {
        const t = T(s), c = caseOf(t, caseId)
        if (!c || !can(t, s.webAccountId, "verify:approve_void")) return
        if (!c.voidApplicantId || c.voidApplicantId === s.webAccountId) return
        const origin = c.voidOrigin
        const applicant = c.voidApplicantId
        const repeatMainNo = c.repeatMainNo
        c.voidOrigin = undefined; c.voidApplicantId = undefined; c.voidReason = undefined; c.repeatMainNo = undefined
        c.voidReviewerId = undefined; c.voidClaimedAt = undefined
        const opText = opinion?.trim() ? `（审核意见：${opinion.trim()}）` : ""
        if (c.subStage === "ACCEPT_VOID_REVIEW" && (origin === "FROM_ACCEPT" || origin === "FROM_REPEAT")) {
          c.status = "PENDING_ACCEPT"; c.subStage = "ACCEPT_HANDLING"
          c.acceptorId = applicant ?? c.acceptorId
          c.isReflow = true; c.reflowLabel = "作废驳回回流"
          addTrace(c, t, s.webAccountId, "驳回作废申请", `${repeatMainNo ? "重复立案关联已撤销，" : ""}定向退回原受理人办理${opText}`)
        } else if (c.subStage === "VERIFY_VOID_REVIEW" && (origin === "FROM_DISPOSE" || origin === "FROM_REPEAT")) {
          c.status = "PENDING_DISPOSE"; c.subStage = "DISPOSE_DOING"
          openSeg(c, "处置", `处置轮次${Math.max(1, c.rounds.length)}（续）`)
          addTrace(c, t, s.webAccountId, "驳回作废申请", `${repeatMainNo ? "重复立案关联已撤销，" : ""}恢复原经办人继续处置并恢复计时${opText}`)
        } else if (c.subStage === "VERIFY_VOID_REVIEW" && origin === "FROM_CLOSE_REVIEW") {
          c.status = "PENDING_VERIFY"; c.subStage = "VERIFY_DISTRICT_CLOSE"
          c.verifyReviewerId = c.prevVerifyReviewerId ?? applicant
          c.isReflow = true; c.reflowLabel = "作废驳回回流"
          openSeg(c, "核查", "结案审核（作废驳回后）")
          addTrace(c, t, s.webAccountId, "驳回作废申请", `定向恢复原核查人结案审核${opText}`)
        }
      })
    },
    acceptUpdate(caseId: string, patch: { level?: CaseRec["level"]; locationDesc?: string; minor?: string; spatialUnit?: string }) {
      mut(s => {
        const t = T(s), c = caseOf(t, caseId)
        if (!c || c.status !== "PENDING_ACCEPT") return
        const parts: string[] = []
        if (patch.level && patch.level !== c.level) { c.level = patch.level; parts.push(`等级→${patch.level}`) }
        if (patch.locationDesc && patch.locationDesc.trim() && patch.locationDesc.trim() !== c.locationDesc) { c.locationDesc = patch.locationDesc.trim(); parts.push("位置描述") }
        if (patch.spatialUnit && patch.spatialUnit !== c.spatialUnit) { c.spatialUnit = patch.spatialUnit; parts.push(`空间→${patch.spatialUnit}`) }
        const minor = patch.minor?.trim()
        if (minor && minor !== c.type.minor) {
          const std = t.stds.find(x => x.minor === minor && x.status === "启用")
          if (std) { c.type = { category: std.major, major: std.major, minor: std.minor }; parts.push(`类型→${std.major}/${minor}`) }
        }
        if (parts.length) addTrace(c, t, s.webAccountId, "核定修改立案信息", parts.join(" / "))
      })
    },
    mergeCase(mainId: string, subId: string) {
      mut(s => {
        const t = T(s)
        const main = caseOf(t, mainId), sub = caseOf(t, subId)
        if (!main || !sub || main.id === sub.id || sub.mergedInto) return
        sub.mergedInto = main.id
        sub.status = "ENDED"; sub.subStage = "ENDED_ARCHIVE"; sub.endedAt = Date.now()
        sub.result = undefined
        const srcs: SourceRec[] = sub.sources
        main.sources.push(...srcs)
        main.suspectIds = (main.suspectIds ?? []).filter(x => x !== subId)
        sub.suspectIds = []
        addTrace(sub, t, s.webAccountId, "多源同案关联", `并入主案 ${main.id}`)
        addTrace(main, t, s.webAccountId, "并入同案来源", `${sub.id}（${srcs.map(x => x.sourceNo).join("、")}）`)
      })
    },
    mergeClueIntoCase(clueId: string, mainCaseId: string, note: string): { ok: boolean; reason?: string } {
      let out: { ok: boolean; reason?: string } = { ok: false, reason: "线索或主案不存在" }
      mut(s => {
        const t = T(s)
        const cl = t.clues.find(x => x.id === clueId)
        const main = caseOf(t, mainCaseId)
        if (!cl || !main) return
        if (main.mergedInto) { out = { ok: false, reason: "目标案件本身是并案从属单，不能再并入" }; return }
        if (main.status === "ENDED") { out = { ok: false, reason: "主案已归档，无法并入" }; return }
        if (cl.status === "无效") { out = { ok: false, reason: "线索已判无效，无法并入" }; return }
        if (cl.caseId || cl.mergedInto) { out = { ok: false, reason: "该线索已并入案件或已立案办理" }; return }
        const card: SourceRec = {
          source: cl.source ?? (cl.camera ? "摄像头识别" : "群众上报"),
          sourceNo: cl.sourceNo?.trim() || cl.id,
          imgs: [...cl.imgs],
          at: cl.at,
          desc: cl.aiHint,
        }
        main.sources.push(card)
        cl.mergedInto = main.id
        cl.mergedNote = note.trim() || undefined
        addTrace(main, t, s.webAccountId, "并入线索来源", `${cl.id}（${card.source} · ${card.sourceNo}）${note.trim() ? `：${note.trim()}` : ""}`)
        out = { ok: true }
      })
      return out
    },
    unmergeSource(mainCaseId: string, sourceNo: string, reason: string): { ok: boolean; reason?: string } {
      let out: { ok: boolean; reason?: string } = { ok: false, reason: "主案不存在" }
      mut(s => {
        const t = T(s)
        const main = caseOf(t, mainCaseId)
        if (!main) return
        if (main.result) { out = { ok: false, reason: "主案已归档，无法解除来源关联" }; return }
        if (!reason.trim()) { out = { ok: false, reason: "解除原因必填" }; return }
        const idx = main.sources.findIndex(x => x.sourceNo === sourceNo)
        if (idx < 0) { out = { ok: false, reason: "主案不存在该来源凭证" }; return }
        if (main.sources.length <= 1) { out = { ok: false, reason: "主案仅剩单一来源，不适用解除关联" }; return }
        const card = main.sources[idx]
        const sub = t.cases.find(c => c.mergedInto === main.id && c.sources.some(x => x.sourceNo === sourceNo && x.source === card.source))
        const cl = t.clues.find(x => x.mergedInto === main.id && (x.sourceNo ?? x.id) === sourceNo)
        if (!sub && !cl) { out = { ok: false, reason: "该来源为主案原生来源，无对应从属单可退回" }; return }
        main.sources.splice(idx, 1)
        if (sub) {
          sub.mergedInto = undefined
          sub.status = "PENDING_ACCEPT"; sub.subStage = "ACCEPT_POOL"; sub.endedAt = undefined
          addTrace(sub, t, s.webAccountId, "解除并案", `${reason.trim()}（退回待受理池独立办理）`)
        } else if (cl) {
          cl.mergedInto = undefined; cl.mergedNote = undefined
          cl.status = "待审核"; cl.caseId = undefined
          addTrace(main, t, s.webAccountId, "解除线索关联", `${cl.id}（${card.source} · ${sourceNo}）：${reason.trim()}（退回线索池）`)
          out = { ok: true }
          return
        }
        addTrace(main, t, s.webAccountId, "解除来源关联", `${card.source} · ${sourceNo}：${reason.trim()}`)
        out = { ok: true }
      })
      return out
    },
    /** 轻量撤销并入：将已并入主案的重复案件或线索恢复至原待受理/待审核状态 */
    unmergeFromCase(mainCaseId: string, targetKind: "case" | "clue", targetId: string): { ok: boolean; reason?: string } {
      let out: { ok: boolean; reason?: string } = { ok: false, reason: "主案或目标单不存在" }
      mut(s => {
        const t = T(s)
        const main = caseOf(t, mainCaseId)
        if (!main) return
        if (main.status === "ENDED" || main.result) {
          out = { ok: false, reason: "主案已归档，无法撤销并入" }
          return
        }
        if (targetKind === "case") {
          const sub = caseOf(t, targetId)
          if (!sub || sub.mergedInto !== main.id) {
            out = { ok: false, reason: "该案件未并入本主案" }
            return
          }
          const subSourceNos = new Set(sub.sources.map(x => x.sourceNo))
          const remaining = main.sources.filter((src, idx) => idx === 0 || !subSourceNos.has(src.sourceNo))
          main.sources = remaining.length > 0 ? remaining : main.sources.slice(0, 1)
          sub.mergedInto = undefined
          sub.status = "PENDING_ACCEPT"
          sub.subStage = "ACCEPT_POOL"
          sub.endedAt = undefined
          sub.result = undefined
          addTrace(sub, t, s.webAccountId, "撤销并入", `已从主案 ${main.id} 撤销并入，退回待受理池`)
          addTrace(main, t, s.webAccountId, "撤销同案并入", `已将 ${sub.id} 从本案移出并恢复原状`)
          out = { ok: true }
        } else {
          const cl = t.clues.find(x => x.id === targetId)
          if (!cl || cl.mergedInto !== main.id) {
            out = { ok: false, reason: "该线索未并入本主案" }
            return
          }
          const clSourceNo = cl.sourceNo?.trim() || cl.id
          const remaining = main.sources.filter((src, idx) => idx === 0 || src.sourceNo !== clSourceNo)
          main.sources = remaining.length > 0 ? remaining : main.sources.slice(0, 1)
          cl.mergedInto = undefined
          cl.mergedNote = undefined
          cl.status = "待审核"
          cl.caseId = undefined
          addTrace(main, t, s.webAccountId, "撤销线索并入", `已将线索 ${cl.id} 从本案移出并退回待审核`)
          out = { ok: true }
        }
      })
      return out
    },
    naturalClose(caseId: string, reason: string): { ok: boolean; reason?: string } {
      let out: { ok: boolean; reason?: string } = { ok: false, reason: "案件不存在" }
      mut(s => {
        const t = T(s), c = caseOf(t, caseId)
        if (!c) return
        if (c.mergedInto) { out = { ok: false, reason: "并案从属单不可单独结案" }; return }
        if (c.status === "ENDED" || c.result) { out = { ok: false, reason: "案件已归档，无法自然消散" }; return }
        if (!reason.trim()) { out = { ok: false, reason: "自然消散原因必填" }; return }
        closeOpenSegs(c)
        c.status = "ENDED"; c.subStage = "ENDED_ARCHIVE"; c.result = "CLOSED"; c.closeKind = "自然消散"
        c.endedAt = Date.now(); c.endedById = s.webAccountId; c.acceptClaimedAt = undefined
        addTrace(c, t, s.webAccountId, "确认自然消散（进档案·结案·自然消散）", reason.trim())
        out = { ok: true }
      })
      return out
    },
    /** 确认立案并派发（两级级联：第 1 级必选责任单位 → 第 2 级可选指定处置人；不指定人进单位动态认领池） */
    dispatchCase(
      caseId: string,
      orgId: string,
      patch?: { level?: CaseRec["level"]; locationDesc?: string; minor?: string; note?: string; postId?: string; handlerId?: string },
    ) {
      mut(s => {
        const t = T(s), c = caseOf(t, caseId)
        if (!c || c.status !== "PENDING_ACCEPT" || !orgId || orgId === "manual") return
        if (patch) {
          const edits: string[] = []
          if (patch.level && patch.level !== c.level) { c.level = patch.level; edits.push(`等级→${patch.level}`) }
          if (patch.locationDesc && patch.locationDesc.trim() && patch.locationDesc.trim() !== c.locationDesc) { c.locationDesc = patch.locationDesc.trim(); edits.push("位置描述") }
          if (patch.minor && patch.minor !== c.type.minor) {
            const std = t.stds.find(x => x.minor === patch.minor && x.status === "启用")
            if (std) { c.type = { category: std.major, major: std.major, minor: std.minor }; edits.push(`类型→${std.minor}`) }
          }
          if (edits.length) addTrace(c, t, s.webAccountId, "核定立案信息", edits.join(" / "))
        }
        const m = matchDispatchRule(t, c.source, c.type, c.spatialUnit)
        const path: LoopPath = m.status === "MATCHED" && m.org === orgId ? m.path : "大循环"
        const chosenHandler = patch?.handlerId ? t.accounts.find(a => a.id === patch.handlerId && a.status === "启用") : undefined
        c.orgId = orgId; c.postId = patch?.postId; c.path = path
        c.acceptClaimedAt = undefined; c.isReflow = undefined; c.reflowLabel = undefined
        if (chosenHandler) {
          c.dispatchMode = "DIRECT_USER"
          c.handlerId = chosenHandler.id
          c.assigneeOrgId = chosenHandler.orgId
          c.status = "PENDING_DISPOSE"; c.subStage = "DISPOSE_DOING"
        } else {
          c.dispatchMode = "ORG_POOL"
          c.handlerId = undefined
          c.assigneeOrgId = undefined
          c.status = "PENDING_DISPOSE"; c.subStage = "DISPOSE_WAIT_CLAIM"
        }
        if (!c.sla.some(x => x.kind === "处置" && x.end === null)) openSeg(c, "处置", `处置轮次${c.rounds.length + 1}`)
        const orgLabel = t.orgs.find(o => o.id === orgId)?.name ?? orgId
        const targetLabel = chosenHandler
          ? `${orgLabel} · 指定处置人：${chosenHandler.name}`
          : `${orgLabel}`
        const noteTail = patch?.note?.trim() ? `（派发备注：${patch.note.trim()}）` : ""
        addTrace(c, t, s.webAccountId, path === "小循环" ? "快速办理派发" : "确认立案并派发", `${targetLabel}${noteTail}`)
      })
    },

    /** 单位/部门主管在待处置环节直接指派或改派本单位（含下属社区/班组）具体经办人 */
    assignDisposeHandler(caseId: string, handlerId: string, byId?: string) {
      mut(s => {
        const t = T(s), c = caseOf(t, caseId)
        const actorId = byId ?? s.webAccountId
        const worker = t.accounts.find(a => a.id === handlerId && a.status === "启用")
        if (!c || c.status !== "PENDING_DISPOSE" || !worker) return
        c.handlerId = worker.id
        c.assigneeOrgId = worker.orgId
        c.dispatchMode = "DIRECT_USER"
        c.subStage = "DISPOSE_DOING"
        const workerOrg = t.orgs.find(o => o.id === worker.orgId)?.name ?? ""
        addTrace(c, t, actorId, "单位主管内部指派经办人", `已指派 ${worker.name}${workerOrg ? `（${workerOrg}）` : ""} 直接办理`)
      })
    },

    /** App 端监督员（外场核查角色）主动巡查上报事件 */
    appSupervisorReport(input: {
      minor?: string
      level: CaseRec["level"]
      locationDesc: string
      spatialUnit: string
      desc: string
      imgs: string[]
      hasCoords?: boolean
    }): string {
      let createdId = ""
      mut(s => {
        const t = T(s)
        const byId = s.appAccountId
        const acc = t.accounts.find(a => a.id === byId)
        const cleanMinor = (input.minor ?? "").trim()
        const std = cleanMinor ? t.stds.find(st => st.minor === cleanMinor) : undefined
        const type = cleanMinor
          ? {
              category: std?.category ?? "市容环境",
              major: std?.major ?? "市容环境",
              minor: cleanMinor,
            }
          : {
              category: "待中心核定",
              major: "待中心核定",
              minor: "未指定类型（待中心核定）",
            }
        const unit = t.meta.hasSubArea === false ? t.meta.rootArea : (input.spatialUnit || t.meta.rootArea)
        const m = matchDispatchRule(t, "监督员上报", type, unit)
        const cid = takeCaseNo(t)
        const c = blankCase(cid, t, "监督员上报", type, input.level, input.locationDesc.trim(), unit, m, input.imgs)
        c.hasCoords = input.hasCoords !== false
        c.sceneState = "发生中"
        c.reporterAccountId = byId
        c.sources[0].reporter = acc ? `${acc.name}（监督员）` : "巡查监督员"
        c.sources[0].desc = input.desc.trim()
        applyMatch(c, m, t)
        addTrace(c, t, byId, "App 监督员巡查上报", `${type.minor} · ${input.locationDesc.trim()}`)
        t.cases.unshift(c)
        createdId = cid
      })
      return createdId
    },

    /** App 端预警中心「掌上立案派发」（两级级联：默认派入本单位动态认领池，或可选指定本单位及下属社区处置人） */
    appWarnDispatch(targetId: string, targetOrgOrPostId: string, note?: string, handlerId?: string): { ok: boolean; caseId?: string; reason?: string } {
      let res: { ok: boolean; caseId?: string; reason?: string } = { ok: false, reason: "派发失败" }
      mut(s => {
        const t = T(s)
        const byId = s.appAccountId
        if (!can(t, byId, "app:warn_dispatch")) {
          res = { ok: false, reason: "当前账号无掌上预警派发权限" }
          return
        }
        const directOrg = t.orgs.find(o => o.id === targetOrgOrPostId)
        const legacyPost = !directOrg ? t.posts.find(p => p.id === targetOrgOrPostId) : undefined
        const org = directOrg ?? t.orgs.find(o => o.id === legacyPost?.orgId)
        if (!org) {
          res = { ok: false, reason: "未找到目标责任单位" }
          return
        }
        const worker = handlerId ? t.accounts.find(a => a.id === handlerId && a.status === "启用") : undefined
        const targetText = worker ? `${org.name} · 指定经办人：${worker.name}` : `${org.name} · 单位动态认领池`
        // 支持对「待审线索 CL-*」或「未派出的待受理案件」直接发起属地掌上立案派发
        const clue = t.clues.find(cl => cl.id === targetId)
        if (clue) {
          if (clue.sceneState === "已消散") {
            res = { ok: false, reason: "该预警现场已自然消散，无需派发处置" }
            return
          }
          if (clue.status !== "待审核") {
            res = { ok: false, reason: "该预警已被处理，请勿重复派发" }
            return
          }
          const cid = takeCaseNo(t)
          const type = { category: clue.category, major: clue.major, minor: clue.minor }
          const m = matchDispatchRule(t, "摄像头识别", type, clue.spatialUnit)
          const c = blankCase(cid, t, "摄像头识别", type, "一般", clue.locationDesc, clue.spatialUnit, m, clue.imgs)
          c.camera = clue.camera
          c.hasCoords = true
          c.sceneState = "发生中"
          c.path = "小循环"
          c.status = "PENDING_DISPOSE"
          c.subStage = worker ? "DISPOSE_DOING" : "DISPOSE_WAIT_CLAIM"
          c.dispatchMode = worker ? "DIRECT_USER" : "ORG_POOL"
          c.handlerId = worker?.id
          c.assigneeOrgId = worker?.orgId
          c.acceptorId = byId
          c.orgId = org.id
          openSeg(c, "处置", "处置轮次1")
          addTrace(c, t, byId, "App 预警掌上立案派发", `属地小循环派发至 ${targetText}${note?.trim() ? `（要求：${note.trim()}）` : ""}`)
          if (note?.trim()) {
            c.coordNotes.push({ id: uid("cn"), by: byId, org: org.name, note: `掌上派发要求：${note.trim()}`, at: Date.now() })
          }
          clue.status = "有效"
          clue.caseId = cid
          clue.reason = "已由属地负责人在 App 预警中心掌上立案派发"
          t.cases.unshift(c)
          res = { ok: true, caseId: cid }
          return
        }

        const c = caseOf(t, targetId)
        if (!c) {
          res = { ok: false, reason: "未找到对应预警事件" }
          return
        }
        if (c.sceneState === "已消散") {
          res = { ok: false, reason: "该事件现场已自然消散，无需派发处置" }
          return
        }
        if (c.status !== "PENDING_ACCEPT") {
          res = { ok: false, reason: "该事件已进入处置流转，无需重复派发" }
          return
        }
        c.path = "小循环"
        c.status = "PENDING_DISPOSE"
        c.subStage = worker ? "DISPOSE_DOING" : "DISPOSE_WAIT_CLAIM"
        c.dispatchMode = worker ? "DIRECT_USER" : "ORG_POOL"
        c.handlerId = worker?.id
        c.assigneeOrgId = worker?.orgId
        c.acceptorId = byId
        c.acceptClaimedAt = undefined
        c.orgId = org.id
        openSeg(c, "处置", "处置轮次1")
        addTrace(c, t, byId, "App 预警掌上立案派发", `属地小循环派发至 ${targetText}${note?.trim() ? `（要求：${note.trim()}）` : ""}`)
        if (note?.trim()) {
          c.coordNotes.push({ id: uid("cn"), by: byId, org: org.name, note: `掌上派发要求：${note.trim()}`, at: Date.now() })
        }
        res = { ok: true, caseId: c.id }
      })
      return res
    },

    registerCase(input: RegisterInput): RegisterResult | undefined {
      let out: RegisterResult | undefined
      mut(s => {
        const t = T(s)
        if (input.sourceNo?.trim()) {
          const no = input.sourceNo.trim()
          const hit = t.cases.find(c => c.sources.some(x => x.source === input.source && x.sourceNo === no))
          const target = hit?.mergedInto ? t.cases.find(x => x.id === hit.mergedInto) ?? hit : hit
          if (target) {
            const card = target.sources.find(x => x.source === input.source && x.sourceNo === no)
            if (card) {
              for (const im of input.imgs) if (!card.imgs.includes(im)) card.imgs.push(im)
              const add = input.desc?.trim()
              if (add && !(card.desc ?? "").includes(add)) card.desc = card.desc ? `${card.desc}；补充：${add}` : add
              if (!card.reporter && input.reporter) card.reporter = input.reporter
              addTrace(target, t, s.webAccountId, "重复登记拦截", `同渠道（${input.source}）同源单号 ${no}，材料已并入原事件`)
              out = { kind: "duplicate", caseId: target.id, message: "已存在相同源单号，材料已并入原事件" }
              return
            }
          }
        }
        const m = matchDispatchRule(t, input.source, input.type, input.spatialUnit)
        const cid = takeCaseNo(t)
        const c = blankCase(cid, t, input.source, input.type, input.level, input.locationDesc, input.spatialUnit, m, input.imgs)
        c.sources[0].reporter = input.reporter
        c.sources[0].desc = input.desc
        if (input.sourceNo?.trim()) c.sources[0].sourceNo = input.sourceNo.trim()
        applyMatch(c, m, t)
        t.cases.push(c)
        addTrace(c, t, s.webAccountId, "登记接入", `${input.source} · ${input.type.minor}`)
        out = { kind: "created", caseId: cid, message: "登记成功，已进入流转池" }
      })
      return out
    },

    /* —— 待处置（实操仅在 App 端；Web 端仅保留退回/作废/升级调度） —— */
    claimDispose(caseId: string, byId: string) {
      mut(s => {
        const t = T(s), c = caseOf(t, caseId)
        if (!c || c.subStage !== "DISPOSE_WAIT_CLAIM" || !can(t, byId, "dispose:execute")) return
        const worker = t.accounts.find(a => a.id === byId)
        c.handlerId = byId; c.assigneeOrgId = worker?.orgId; c.subStage = "DISPOSE_DOING"
        addTrace(c, t, byId, "App 认领任务", `单位动态认领池抢单成功${worker ? `（${t.orgs.find(o => o.id === worker.orgId)?.name ?? ""}）` : ""}`)
      })
    },
    cancelDisposeClaim(caseId: string, byId: string) {
      mut(s => {
        const t = T(s), c = caseOf(t, caseId)
        if (!c || c.subStage !== "DISPOSE_DOING" || c.handlerId !== byId) return
        if (c.dispatchMode === "DIRECT_USER") return
        c.handlerId = undefined; c.assigneeOrgId = undefined; c.subStage = "DISPOSE_WAIT_CLAIM"
        addTrace(c, t, byId, "取消认领", "放回本单位动态认领池")
      })
    },
    addCoord(caseId: string, byId: string, note: string) {
      mut(s => {
        const t = T(s), c = caseOf(t, caseId)
        if (!c || c.status !== "PENDING_DISPOSE" || !note.trim()) return
        const acc = t.accounts.find(a => a.id === byId)
        c.coordNotes.push({ id: uid("cn"), by: byId, org: t.orgs.find(o => o.id === acc?.orgId)?.name ?? "", note: note.trim(), at: Date.now() })
        addTrace(c, t, byId, "添加协同调度备注", note.trim())
      })
    },
    /** App 端提交现场处置反馈（支持未认领的同单位任务一键认领并提交） */
    submitDispose(caseId: string, byId: string, note: string, imgs: string[], aiDrafted?: boolean) {
      mut(s => {
        const t = T(s), c = caseOf(t, caseId)
        if (!c || !["DISPOSE_DOING", "DISPOSE_WAIT_CLAIM"].includes(c.subStage) || !can(t, byId, "dispose:execute")) return
        if (!note.trim() || imgs.length === 0) return
        c.handlerId = byId
        const round: DisposeRound = { round: c.rounds.length + 1, handlerId: byId, at: Date.now(), note: note.trim(), imgs, aiDrafted }
        c.rounds.push(round)
        c.disposeRounds = c.rounds.length
        closeOpenSegs(c)
        addTrace(c, t, byId, "App 现场处置反馈", `第 ${round.round} 轮处置：${note.trim()}`)
        const wfs = getWorkflowProfiles(t)
        const mainWf = wfs.find(w => w.loopPath === "大循环") ?? wfs[0]
        const fastWf = wfs.find(w => w.loopPath === "小循环")
        if (c.path === "小循环") {
          if (fastWf?.verifyLevel === "zero") {
            c.status = "ENDED"; c.subStage = "ENDED_ARCHIVE"; c.result = "LOCAL_CLOSED"
            c.endedAt = Date.now(); c.endedById = byId
            addTrace(c, t, byId, `处置提交自动结案（进档案·${t.meta.localClosedLabel}）`, "")
          } else {
            c.status = "PENDING_VERIFY"; c.subStage = "VERIFY_LOCAL_LOOP"
          }
        } else if (
          mainWf?.verifyLevel === "two_stage_strict" &&
          tenantHasSelfCheck(t) &&
          c.orgId &&
          t.accounts.some(a => orgSubtree(t.orgs, c.orgId!).has(a.orgId) && can(t, a.id, "verify:self_check"))
        ) {
          c.status = "PENDING_VERIFY"; c.subStage = "VERIFY_UNIT_SELF"
          openSeg(c, "核查", "单位自核")
        } else {
          // 进入中心 Agent 待核查池（未认领状态，等核查坐席向 Agent 认领）
          c.status = "PENDING_VERIFY"; c.subStage = "VERIFY_DISTRICT_CLOSE"
          c.verifyReviewerId = undefined; c.verifyClaimedAt = undefined
          openSeg(c, "核查", "结案审核")
          addTrace(c, t, "agent", "进入 Agent 待核查池", "已完成处置前后影像聚合，等待核查坐席认领")
        }
      })
    },
    returnAccept(caseId: string, byId: string, reason?: string) {
      mut(s => {
        const t = T(s), c = caseOf(t, caseId)
        if (!c || c.path === "小循环" || !["DISPOSE_DOING", "DISPOSE_WAIT_CLAIM"].includes(c.subStage)) return
        if (!can(t, byId, "dispose:return_accept")) return
        closeOpenSegs(c)
        c.status = "PENDING_ACCEPT"; c.subStage = "ACCEPT_POOL"
        c.acceptorId = undefined; c.acceptClaimedAt = undefined; c.orgId = undefined; c.postId = undefined; c.handlerId = undefined
        c.returnedCount++
        addTrace(c, t, byId, "不在辖区退回", reason?.trim() ? `${reason.trim()}（退回 Agent 待受理池重派）` : "退回 Agent 待受理池重派")
      })
    },
    disposeVoidApply(caseId: string, byId: string, reason: string, repeatMainNo?: string) {
      mut(s => {
        const t = T(s), c = caseOf(t, caseId)
        if (!c || c.path === "小循环" || !["DISPOSE_DOING", "DISPOSE_WAIT_CLAIM"].includes(c.subStage) || !reason.trim()) return
        if (!can(t, byId, "dispose:void_apply")) return
        closeOpenSegs(c)
        const mainWf = getWorkflowProfiles(t).find(w => w.loopPath === "大循环") ?? getWorkflowProfiles(t)[0]
        c.voidOrigin = repeatMainNo?.trim() ? "FROM_REPEAT" : "FROM_DISPOSE"
        c.voidApplicantId = byId; c.voidReason = reason
        c.voidReviewerId = undefined; c.voidClaimedAt = undefined
        if (repeatMainNo?.trim()) c.repeatMainNo = repeatMainNo.trim()
        if (mainWf?.enableStrictVoid === false) {
          c.status = "ENDED"; c.subStage = "ENDED_ARCHIVE"; c.result = "VOIDED"
          c.endedAt = Date.now(); c.endedById = byId
          addTrace(c, t, byId, "直接作废归档（进档案·作废）", reason.trim())
          return
        }
        const last = c.sla[c.sla.length - 1]
        if (last) last.pausedBy = "作废审核"
        c.status = "PENDING_VERIFY"; c.subStage = "VERIFY_VOID_REVIEW"
        addTrace(c, t, byId, "无法处置申请作废", `${reason.trim()}（暂停处置计时，进入 Agent 待作废审核池）`)
      })
    },
    escalate(caseId: string, byId: string, reason?: string) {
      mut(s => {
        const t = T(s), c = caseOf(t, caseId)
        if (!c || c.path !== "小循环" || !["DISPOSE_WAIT_CLAIM", "DISPOSE_DOING", "VERIFY_LOCAL_LOOP"].includes(c.subStage)) return
        if (!can(t, byId, "dispose:escalate")) return
        closeOpenSegs(c)
        c.path = "大循环"
        c.status = "PENDING_ACCEPT"; c.subStage = "ACCEPT_POOL"
        c.orgId = undefined; c.postId = undefined; c.handlerId = undefined; c.acceptorId = undefined
        addTrace(c, t, byId, "属地转上级协调", reason?.trim() ? `${reason.trim()}（进入中心待受理池）` : "进入中心待受理池（保留前段处置记录）")
      })
    },

    /* —— 核查与结案 —— */
    selfCheckPass(caseId: string, byId: string) {
      mut(s => {
        const t = T(s), c = caseOf(t, caseId)
        if (!c || c.subStage !== "VERIFY_UNIT_SELF" || !can(t, byId, "verify:self_check")) return
        c.selfCheckById = byId
        // 若当前账号同时具备申请结案权限，支持一步并提进入 Agent 待核查池
        if (can(t, byId, "verify:apply_close")) {
          c.subStage = "VERIFY_DISTRICT_CLOSE"
          c.verifyReviewerId = undefined; c.verifyClaimedAt = undefined
          if (!c.sla.some(x => x.kind === "核查" && x.end === null)) openSeg(c, "核查", "结案审核")
          addTrace(c, t, byId, "本单位自核通过并申请结案", "进入中心 Agent 待核查池")
        } else {
          c.subStage = "VERIFY_WAIT_APPLY_CLOSE"
          addTrace(c, t, byId, "自核通过", "待所属街道/部门主管申请结案")
        }
      })
    },
    selfCheckFail(caseId: string, byId: string, note: string) {
      mut(s => {
        const t = T(s), c = caseOf(t, caseId)
        if (!c || !note.trim()) return
        const okUnitSelf = c.subStage === "VERIFY_UNIT_SELF" && can(t, byId, "verify:self_check")
        const okApplyClose = c.subStage === "VERIFY_WAIT_APPLY_CLOSE" && can(t, byId, "verify:apply_close")
        if (!okUnitSelf && !okApplyClose) return
        closeOpenSegs(c)
        c.selfCheckById = undefined; c.handlerId = undefined; c.assigneeOrgId = undefined
        c.returnedCount++
        c.status = "PENDING_DISPOSE"; c.subStage = "DISPOSE_WAIT_CLAIM"
        openSeg(c, "处置", `处置轮次${c.rounds.length + 1}`)
        const stageLabel = okApplyClose ? "单位申结退回" : "本单位自核"
        addLog(c, Math.max(1, c.rounds.length), stageLabel, byId, aName(t, byId), "退回重做", { note: note.trim() })
        addTrace(c, t, byId, okApplyClose ? "单位审核不通过" : "自核不通过", `${note.trim()}（退回本单位待处置池重新认领）`)
      })
    },
    applyClose(caseId: string, byId: string) {
      mut(s => {
        const t = T(s), c = caseOf(t, caseId)
        if (!c || c.subStage !== "VERIFY_WAIT_APPLY_CLOSE" || !can(t, byId, "verify:apply_close")) return
        c.subStage = "VERIFY_DISTRICT_CLOSE"
        // 进入公共 Agent 待核查池，等待核查坐席向 Agent 批次认领！
        c.verifyReviewerId = undefined; c.verifyClaimedAt = undefined
        if (!c.sla.some(x => x.kind === "核查" && x.end === null)) openSeg(c, "核查", "结案审核")
        addTrace(c, t, byId, "申请结案", "提交中心 Agent 待核查池")
      })
    },
    closeApprove(caseId: string, note?: string) {
      mut(s => {
        const t = T(s), c = caseOf(t, caseId)
        if (!c || c.subStage !== "VERIFY_DISTRICT_CLOSE" || !can(t, s.webAccountId, "verify:approve_close")) return
        closeOpenSegs(c)
        c.status = "ENDED"; c.subStage = "ENDED_ARCHIVE"; c.result = "CLOSED"; c.closeKind = "核查结案"
        c.endedAt = Date.now(); c.endedById = s.webAccountId; c.verifyClaimedAt = undefined
        addLog(c, Math.max(1, c.rounds.length), "上级审核结案", s.webAccountId, aName(t, s.webAccountId), "结案通过", { note })
        addTrace(c, t, s.webAccountId, "核查通过并结案（进档案·结案）", note)
      })
    },
    closeRework(caseId: string, note: string) {
      mut(s => {
        const t = T(s), c = caseOf(t, caseId)
        if (!c || c.subStage !== "VERIFY_DISTRICT_CLOSE" || !can(t, s.webAccountId, "verify:approve_close") || !note.trim()) return
        closeOpenSegs(c)
        c.selfCheckById = undefined; c.verifyReviewerId = undefined; c.verifyClaimedAt = undefined; c.isReflow = undefined
        if (t.meta.template !== "light") c.handlerId = undefined
        c.status = "PENDING_DISPOSE"
        c.subStage = t.meta.template === "light" && c.handlerId ? "DISPOSE_DOING" : "DISPOSE_WAIT_CLAIM"
        c.returnedCount++
        openSeg(c, "处置", `处置轮次${c.rounds.length + 1}`)
        addLog(c, Math.max(1, c.rounds.length), "上级审核结案", s.webAccountId, aName(t, s.webAccountId), "退回重办", { note })
        addTrace(c, t, s.webAccountId, "核查退回重办", `${note}（流转回待处置）`)
      })
    },
    closeSupplement(caseId: string, note: string) {
      mut(s => {
        const t = T(s), c = caseOf(t, caseId)
        if (!c || c.subStage !== "VERIFY_DISTRICT_CLOSE" || !can(t, s.webAccountId, "verify:approve_close") || !note.trim()) return
        c.prevVerifyReviewerId = c.verifyReviewerId ?? s.webAccountId
        c.verifyClaimedAt = undefined
        c.subStage = "VERIFY_WAIT_SUPPLEMENT"
        c.supplementNote = note
        addLog(c, Math.max(1, c.rounds.length), "上级审核结案", s.webAccountId, aName(t, s.webAccountId), "退回补齐材料", { note })
        addTrace(c, t, s.webAccountId, "缺材料，退回补齐", `${note}（补齐后定向回流原核查人）`)
      })
    },
    closeAssignField(caseId: string, required: string) {
      mut(s => {
        const t = T(s), c = caseOf(t, caseId)
        if (!c || c.subStage !== "VERIFY_DISTRICT_CLOSE" || !can(t, s.webAccountId, "verify:approve_close") || !required.trim()) return
        closeOpenSegs(c)
        const last = c.sla[c.sla.length - 1]
        if (last) last.pausedBy = "外场核查"
        c.prevVerifyReviewerId = c.verifyReviewerId ?? s.webAccountId
        c.verifyClaimedAt = undefined
        c.subStage = "VERIFY_FIELD_CHECK"
        const fldUser = t.accounts.find(a => a.status === "启用" && can(t, a.id, "verify:field_feedback"))?.id
        c.fieldTask = { required: required.trim(), assignedById: s.webAccountId, assignedAt: Date.now(), assignedToId: fldUser }
        addTrace(c, t, s.webAccountId, "派发外场核查任务", `${required.trim()}（核查计时暂停，等待 App 端核查上报）`)
      })
    },
    submitSupplement(caseId: string, byId: string, note: string, imgs: string[]) {
      mut(s => {
        const t = T(s), c = caseOf(t, caseId)
        if (!c || c.subStage !== "VERIFY_WAIT_SUPPLEMENT" || !can(t, byId, "verify:supplement")) return
        if (!note.trim() || imgs.length === 0) return
        addLog(c, Math.max(1, c.rounds.length), "补齐材料", byId, aName(t, byId), "提交补齐材料", { note, imgs })
        // 追加最新补拍照片到最后一轮处置回传，便于核查同屏对比
        if (c.rounds.length > 0) {
          c.rounds[c.rounds.length - 1].imgs.push(...imgs)
        }
        c.supplementNote = undefined
        c.subStage = "VERIFY_DISTRICT_CLOSE"
        c.verifyReviewerId = c.prevVerifyReviewerId ?? findFinalReviewer(t)
        c.isReflow = true; c.reflowLabel = "补料回流"
        addTrace(c, t, byId, "提交补齐材料", `${note}（定向回流原核查人）`)
      })
    },
    /** App 端外场核查员执行「核查上报」：恢复核查计时，定向回流原核查人并更新三图比对结论 */
    fieldFeedback(caseId: string, byId: string, note: string, imgs: string[]) {
      mut(s => {
        const t = T(s), c = caseOf(t, caseId)
        if (!c || c.subStage !== "VERIFY_FIELD_CHECK" || !can(t, byId, "verify:field_feedback")) return
        if (!note.trim() || imgs.length === 0) return
        c.fieldReturns.push({ byId, byName: aName(t, byId), at: Date.now(), note: note.trim(), imgs })
        c.fieldTask = undefined
        c.subStage = "VERIFY_DISTRICT_CLOSE"
        c.verifyReviewerId = c.prevVerifyReviewerId ?? findFinalReviewer(t)
        c.isReflow = true; c.reflowLabel = "外场核查回流"
        c.aiVerdict = {
          text: `已接入外场核查员 ${aName(t, byId)} 实勘照片：与发生时原图、处置后上传图同点位复核一致（现场说明：${note.trim()}）。`,
          suggestion: "外场实勘证据齐备，建议核查通过并结案",
          at: Date.now(),
        }
        openSeg(c, "核查", "结案审核（外场回传后）")
        addLog(c, Math.max(1, c.rounds.length), "核查上报", byId, aName(t, byId), "App 现场核查上报", { note, imgs })
        addTrace(c, t, byId, "App 现场核查上报", `${note.trim()}（恢复核查计时，定向回流原核查人）`)
      })
    },

    /* —— 属地闭环核查（统一收口至 Web 端提交） —— */
    localConfirm(caseId: string, byId?: string) {
      mut(s => {
        const t = T(s), c = caseOf(t, caseId)
        const actorId = byId ?? s.webAccountId
        if (!c || c.subStage !== "VERIFY_LOCAL_LOOP" || !can(t, actorId, "verify:local_close")) return
        closeOpenSegs(c)
        c.status = "ENDED"; c.subStage = "ENDED_ARCHIVE"; c.result = "LOCAL_CLOSED"
        c.endedAt = Date.now(); c.endedById = actorId
        addTrace(c, t, actorId, `确认闭环（进档案·${t.meta.localClosedLabel}）`, "")
      })
    },
    localFail(caseId: string, note: string, byId?: string) {
      mut(s => {
        const t = T(s), c = caseOf(t, caseId)
        const actorId = byId ?? s.webAccountId
        if (!c || c.subStage !== "VERIFY_LOCAL_LOOP" || !can(t, actorId, "verify:local_close") || !note.trim()) return
        closeOpenSegs(c)
        c.handlerId = undefined; c.assigneeOrgId = undefined
        c.returnedCount++
        c.status = "PENDING_DISPOSE"; c.subStage = "DISPOSE_WAIT_CLAIM"
        openSeg(c, "处置", `处置轮次${c.rounds.length + 1}`)
        addLog(c, Math.max(1, c.rounds.length), "属地核查", actorId, aName(t, actorId), "核查退回", { note: note.trim() })
        addTrace(c, t, actorId, "属地核查不通过", `${note.trim()}（退回待处置一线）`)
      })
    },

    /* —— AI 智能体：高置信批量一键采纳（严格由人工确认触发，不越权自动改态） —— */
    batchAuditClues(clueIds: string[]): number {
      let count = 0
      mut(s => {
        const t = T(s)
        if (!can(t, s.webAccountId, "clue:audit")) return
        for (const id of clueIds) {
          const cl = t.clues.find(x => x.id === id && x.status === "待审核")
          if (!cl) continue
          if (cl.sceneState === "已消散") {
            cl.status = "无效"
            cl.reason = "AI 视觉复核确认已自然消散（一键批量采纳）"
            count++
          } else {
            cl.status = "有效"
            const type = { category: cl.category, major: cl.major, minor: cl.minor }
            const m = matchDispatchRule(t, "摄像头识别", type, cl.spatialUnit)
            const cid = takeCaseNo(t)
            const locFallback = cl.locationDesc?.trim() || cl.camera || t.meta.rootArea
            const c = blankCase(cid, t, "摄像头识别", type, "一般", locFallback, cl.spatialUnit, m, cl.imgs)
            c.camera = cl.camera; c.hasCoords = true; c.sceneState = "发生中"
            applyMatch(c, m, t)
            addTrace(c, t, s.webAccountId, "AI 高置信批量采纳判有效", `线索 ${cl.id} 经人工一键采纳 AI 初筛结论进入流转`)
            t.cases.unshift(c)
            cl.caseId = cid
            count++
          }
        }
      })
      return count
    },
    batchAcceptHighConfidence(caseIds: string[]): number {
      let count = 0
      mut(s => {
        const t = T(s)
        if (!can(t, s.webAccountId, "accept:dispatch")) return
        for (const id of caseIds) {
          const c = caseOf(t, id)
          if (!c || c.subStage !== "ACCEPT_HANDLING" || c.acceptorId !== s.webAccountId) continue
          const m = matchDispatchRule(t, c.source, c.type, c.spatialUnit)
          const targetOrg = m.org
          if (!targetOrg || targetOrg === "manual") continue
          const pool = resolveDynamicUnitPool(t, targetOrg, c.type, c.spatialUnit)
          c.orgId = targetOrg
          c.postId = undefined
          c.dispatchMode = "ORG_POOL"
          c.path = m.path
          c.acceptClaimedAt = undefined; c.isReflow = undefined; c.reflowLabel = undefined
          c.status = "PENDING_DISPOSE"; c.subStage = "DISPOSE_WAIT_CLAIM"
          if (!c.sla.some(x => x.kind === "处置" && x.end === null)) openSeg(c, "处置", `处置轮次${c.rounds.length + 1}`)
          addTrace(c, t, s.webAccountId, "AI 高置信批量采纳派发", `${t.orgs.find(o => o.id === targetOrg)?.name ?? targetOrg} · 单位动态认领池（${pool.eligibleWorkers.length}人可领）`)
          count++
        }
      })
      return count
    },
    batchApproveClose(caseIds: string[]): number {
      let count = 0
      mut(s => {
        const t = T(s)
        if (!can(t, s.webAccountId, "verify:approve_close")) return
        for (const id of caseIds) {
          const c = caseOf(t, id)
          if (!c || c.subStage !== "VERIFY_DISTRICT_CLOSE" || c.verifyReviewerId !== s.webAccountId) continue
          closeOpenSegs(c)
          c.status = "ENDED"; c.subStage = "ENDED_ARCHIVE"; c.result = "CLOSED"; c.closeKind = "核查结案"
          c.endedAt = Date.now(); c.endedById = s.webAccountId; c.verifyClaimedAt = undefined
          addLog(c, Math.max(1, c.rounds.length), "上级审核结案", s.webAccountId, aName(t, s.webAccountId), "AI 高置信批量采纳结案", { note: "视觉比对清除率≥95%，人工一键采纳结案" })
          addTrace(c, t, s.webAccountId, "AI 高置信批量采纳结案（进档案·结案）", "视觉大模型复核达标，人工确认批量办结")
          count++
        }
      })
      return count
    },

    /* —— 大屏明日预测 → 主动下发 AI 预置巡查指令至治理 App —— */
    sendAiDirective(input: { title: string; peakRange: string; targetAreas: string[]; issueSummary: string; advice: string }): string {
      let did = ""
      mut(s => {
        const t = T(s)
        did = uid("dir")
        const list = (t.aiDirectives ||= [])
        list.unshift({
          id: did,
          title: input.title,
          peakRange: input.peakRange,
          targetAreas: input.targetAreas,
          issueSummary: input.issueSummary,
          advice: input.advice,
          createdAt: Date.now(),
          createdBy: aName(t, s.webAccountId),
        })
      })
      return did
    },
    ackAiDirective(id: string) {
      mut(s => {
        const t = T(s)
        const d = t.aiDirectives?.find(x => x.id === id)
        if (!d || d.ackedAt) return
        d.ackedAt = Date.now()
        d.ackedBy = aName(t, s.appAccountId)
      })
    },
  }
}

/* ───────────────────────── 案号与构造 ───────────────────────── */

function takeCaseNo(t: TenantState): string {
  const p = t.meta.id === "dc" ? "DC" : t.meta.id === "jhs" ? "JHS" : "JN"
  t.seq += 1
  return `${p}-2026-${t.seq}`
}
function findFinalReviewer(t: TenantState): string | undefined {
  return t.accounts.find(a => a.status === "启用" && can(t, a.id, "verify:approve_close"))?.id
}
function defaultWebAccount(t: TenantState): string {
  return (
    t.accounts.find(a => a.status === "启用" && resolveAccountRole(t, a)?.menus.includes("config"))?.id ??
    t.accounts.find(a => a.status === "启用" && can(t, a.id, "accept:dispatch"))?.id ??
    t.accounts.find(a => a.status === "启用")?.id ??
    t.accounts[0]?.id ??
    ""
  )
}
function defaultAppAccount(t: TenantState): string {
  return t.accounts.find(a => a.status === "启用" && can(t, a.id, "dispose:execute"))?.id ?? t.accounts[0]?.id ?? ""
}

function blankCase(
  id: string, t: TenantState, source: CaseRec["source"],
  type: CaseRec["type"], level: CaseRec["level"], locationDesc: string, spatialUnit: string,
  m: MatchResult, imgs: string[],
): CaseRec {
  const stem = spatialUnit.replace(/(街道|片区)$/, "")
  return {
    id,
    sources: [{ source, sourceNo: `SRC-${String(Math.floor(Math.random() * 900) + 100)}`, imgs, at: Date.now() }],
    source, type, level, locationDesc, spatialUnit,
    gridName: t.meta.hasSubArea !== false && t.meta.hasGridMap ? `${stem}-01网格` : undefined,
    path: m.status === "MATCHED" ? m.path : "大循环",
    status: "PENDING_ACCEPT", subStage: "ACCEPT_POOL",
    createdAt: Date.now(),
    disposeRounds: 0, returnedCount: 0, rounds: [], fieldReturns: [], verifyLogs: [], timeline: [], coordNotes: [], sla: [],
  }
}
function applyMatch(c: CaseRec, m: MatchResult, t: TenantState) {
  c.ruleNote = m.ruleSummary
  if (m.status === "MATCHED" && m.path === "小循环" && m.org && m.org !== "manual") {
    c.orgId = m.org; c.dispatchMode = "ORG_POOL"
    c.status = "PENDING_DISPOSE"; c.subStage = "DISPOSE_WAIT_CLAIM"
    openSeg(c, "处置", "处置轮次1")
    c.timeline.push({ id: uid("tr"), at: Date.now(), actorId: "sys", actorName: "分流引擎", action: "快速办理派发", detail: `${t.orgs.find(o => o.id === m.org)?.name ?? m.org} · 单位动态认领池` })
  } else {
    c.status = "PENDING_ACCEPT"; c.subStage = "ACCEPT_POOL"
    openSeg(c, "处置", "处置轮次1")
    c.timeline.push({ id: uid("tr"), at: Date.now(), actorId: "sys", actorName: "分流引擎", action: "进入 Agent 待受理池", detail: m.ruleSummary })
  }
}

export function draftDisposeNote(c: CaseRec): string {
  const map: Record<string, string> = {
    "垃圾满溢": "已安排清运车辆到场，桶内满溢垃圾全部清运，桶身复位并冲洗地面，周边散落垃圾一并清理。",
    "生活垃圾": "已组织保洁人员清扫袋装及散落生活垃圾，路面恢复洁净无残留。",
    "废弃家具设备": "已调度大件清运专车将弃置旧家具装车清离，人行道恢复畅通。",
    "店外经营": "已现场劝导商户收回外摆货物与经营设施，门前三包区域恢复整洁通行。",
    "流动摊贩": "已对流动摊贩进行劝离，占道物品全部清离现场，路面恢复通行。",
    "共享单车占道": "已协调运营维护人员清运淤积单车并规整入框，盲道与通行空间恢复畅通。",
    "消防通道堵塞": "已联系车主挪移占道车辆并清运堆放杂物，消防通道恢复畅通，现场已拍照留档。",
    "机动车乱停放": "已联系车主驶离违停车辆，并上报交管部门加强该点位巡查。",
    "绿地脏乱": "已对绿地内垃圾与暴露渣土进行清理，绿地恢复整洁。",
    "枯枝落叶堆积": "已组织班组清理枯枝落叶并装袋清运，游道恢复畅通。",
    "栈道护栏破损": "已设置临时围挡警示，安排维修班组紧固更换受损立柱，护栏恢复牢固。",
  }
  return map[c.type.minor] ?? "已到场完成处置，问题点位已恢复整洁，现场照片已回传留档。"
}

/* ───────────────────────── Provider（内置 10s 自动回收巡检器） ───────────────────────── */

export const STORE_KEY = "seetime_v20_release_20261222_v3"

function loadInitial(): V20State {
  try {
    const raw = localStorage.getItem(STORE_KEY)
    if (raw) {
      const parsed = JSON.parse(raw) as V20State
      if (parsed && parsed.tenants && parsed.rev) return appendDchAdd01(parsed)
    }
  } catch { /* ignore */ }
  return buildInitialState()
}

export interface V20Ctx {
  s: V20State
  t: TenantState
  me?: Account
  appMe?: Account
  myRole?: RoleDef
  appRole?: RoleDef
  act: ReturnType<typeof makeActions>
}

const Ctx = createContext<V20Ctx | null>(null)

export function V20Provider({ children }: { children: React.ReactNode }) {
  const [s, setS] = useState<V20State>(loadInitial)
  const mut = useCallback<Mut>(fn => {
    setS(prev => {
      const next: V20State = structuredClone(prev)
      fn(next)
      next.rev = prev.rev + 1
      return next
    })
  }, [])

  // 每 10 秒自动巡检三池认领是否超过配置的 T 分钟未处理，到期自动收回 Agent 待分配池
  useEffect(() => {
    const timer = window.setInterval(() => {
      setS(prev => {
        const curT = prev.tenants[prev.currentTenantId]
        if (!curT) return prev
        const probe: TenantState = structuredClone(curT)
        const n = sweepExpiredClaimsInTenant(probe, Date.now())
        if (n === 0) return prev
        return {
          ...prev,
          rev: prev.rev + 1,
          tenants: { ...prev.tenants, [prev.currentTenantId]: probe },
        }
      })
    }, 10_000)
    return () => window.clearInterval(timer)
  }, [])

  useEffect(() => {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(s)) } catch { /* ignore */ }
  }, [s])

  const t = s.tenants[s.currentTenantId]
  const value = useMemo<V20Ctx>(() => ({
    s, t,
    me: t.accounts.find(a => a.id === s.webAccountId),
    appMe: t.accounts.find(a => a.id === s.appAccountId),
    myRole: accountRole(t, s.webAccountId),
    appRole: accountRole(t, s.appAccountId),
    act: makeActions(mut),
  }), [s, t, mut])
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export function useV20(): V20Ctx {
  const v = useContext(Ctx)
  if (!v) throw new Error("useV20 必须在 V20Provider 内使用")
  return v
}

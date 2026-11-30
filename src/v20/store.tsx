// V2.0 全局响应式 Store：Web 六模块与右侧治理 App 仿真器实时共享同一份状态。
// 状态机严格对照《01-状态机与14项动作交互规格》回退落点真值表实现。
import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react"
import type {
  Account, ActionCode, CaseRec, CloseResult, DisposeRound, LoopPath, MainStatus,
  MatchResult, Post, RoleDef, SlaSegment, SourceRec, TenantState, TenantTemplate, VerifyLog,
} from "./types"
import { buildInitialState, buildTenant } from "./seed"
import { matchDispatchRule, orgSubtree, resolvePost } from "./matching"

/* ───────────────────────── 基础工具 ───────────────────────── */

let _uid = 0
const uid = (p: string) => `${p}-${Date.now().toString(36)}${(++_uid).toString(36)}`
const aName = (t: TenantState, id?: string) => t.accounts.find(a => a.id === id)?.name ?? "系统"
const H = 3600_000

function addTrace(c: CaseRec, t: TenantState, actorId: string, action: string, detail?: string) {
  c.timeline.push({ id: uid("tr"), at: Date.now(), actorId, actorName: aName(t, actorId), action, detail })
}
function addLog(c: CaseRec, round: number, stage: string, actorId: string, actorName: string, action: string, extra?: Partial<VerifyLog>) {
  c.verifyLogs.push({ id: uid("vl"), round, stage, actorId, actorName, action, at: Date.now(), ...extra })
}
/** 关闭案件中所有未闭合计时段 */
function closeOpenSegs(c: CaseRec, at = Date.now()) {
  for (const s of c.sla) if (s.end === null) s.end = at
}
/** 打开一段计时（自动闭合同 kind 已开段） */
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
  return { disposal: row ? num(row.disposal) : null, check: row ? num(row.check) : null }
}

/** 当前阶段是否超时（处置阶段看 disposal，核查阶段看 check） */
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

/** 总自然历时（ms） */
export function naturalMs(c: CaseRec): number {
  return Math.max(0, (c.endedAt ?? Date.now()) - c.createdAt)
}
/** 有效办理耗时 = 总自然历时 − 作废审核/外场核查暂停段 */
export function effectiveMs(c: CaseRec): number {
  let paused = 0
  for (const s of c.sla) if (s.pausedBy && s.end != null) paused += s.end - s.start
  return Math.max(0, naturalMs(c) - paused)
}
export function fmtDur(ms: number): string {
  const m = Math.round(ms / 60000)
  if (m < 60) return `${m} 分钟`
  const h = Math.floor(m / 60), mm = m % 60
  if (h < 48) return mm ? `${h} 小时 ${mm} 分` : `${h} 小时`
  return `${Math.floor(h / 24)} 天 ${h % 24} 小时`
}

/* ───────────────────────── 权限与可见域 ───────────────────────── */

export function accountRole(t: TenantState, accountId: string | undefined): RoleDef | undefined {
  const acc = t.accounts.find(a => a.id === accountId)
  if (!acc) return undefined
  const post = t.posts.find(p => p.id === acc.postId)
  return t.roles.find(r => r.id === post?.roleId)
}
export function accountPost(t: TenantState, accountId: string | undefined): Post | undefined {
  const acc = t.accounts.find(a => a.id === accountId)
  return t.posts.find(p => p.id === acc?.postId)
}
export function accountOrgLabel(t: TenantState, accountId: string | undefined): string {
  const acc = t.accounts.find(a => a.id === accountId)
  return t.orgs.find(o => o.id === acc?.orgId)?.name ?? ""
}
export function accountTag(t: TenantState, accountId: string | undefined): string {
  const acc = t.accounts.find(a => a.id === accountId)
  if (!acc) return ""
  return `${accountOrgLabel(t, accountId)} · ${accountPost(t, accountId)?.name ?? ""} · ${accountRole(t, accountId)?.name ?? ""}`
}
export function can(t: TenantState, accountId: string | undefined, code: ActionCode): boolean {
  return accountRole(t, accountId)?.actions.includes(code) ?? false
}
/** 租户是否具备某原子动作能力的角色（如江宁无 accept:review → 自动隐藏转值班长按钮） */
export function tenantHasAction(t: TenantState, code: ActionCode): boolean {
  return t.roles.some(r => r.actions.includes(code))
}
/** 租户是否有"本单位自核"环节 */
export function tenantHasSelfCheck(t: TenantState): boolean {
  return t.roles.some(r => r.actions.includes("verify:self_check"))
}

/** 区级全见判定：根组织、区/运营中心、根直属单位、根直属科室 */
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
  if (isOrgWide(t, acc.orgId)) return true
  return orgSubtree(t.orgs, acc.orgId).has(c.orgId ?? "")
}
export const inStatus = (c: CaseRec, st: MainStatus) => c.status === st && !c.mergedInto

/* ───────────────────────── 列表过滤与统计 ───────────────────────── */

export function agentPool(t: TenantState, accountId: string) {
  const cs = t.cases.filter(c => !c.mergedInto && c.status !== "ENDED" && caseVisibleTo(t, accountId, c))
  const g = (f: (c: CaseRec) => boolean) => cs.filter(f)
  const accept = g(c => c.status === "PENDING_ACCEPT")
  const dispose = g(c => c.status === "PENDING_DISPOSE")
  const verify = g(c => c.status === "PENDING_VERIFY" && !["VERIFY_FIELD_CHECK", "VERIFY_VOID_REVIEW"].includes(c.subStage))
  const field = g(c => c.subStage === "VERIFY_FIELD_CHECK")
  const voiding = g(c => c.subStage === "VERIFY_VOID_REVIEW" || c.subStage === "ACCEPT_VOID_REVIEW")
  const acc = t.accounts.find(a => a.id === accountId)
  const mine = g(c =>
    (c.subStage === "ACCEPT_HANDLING" && c.acceptorId === accountId) ||
    (c.subStage === "DISPOSE_DOING" && c.handlerId === accountId) ||
    (c.subStage === "VERIFY_WAIT_SUPPLEMENT" && !!acc && c.orgId === acc.orgId) ||
    (c.subStage === "VERIFY_DISTRICT_CLOSE" && c.verifyReviewerId === accountId))
  const claimable =
    g(c => c.subStage === "ACCEPT_POOL" && can(t, accountId, "accept:dispatch")).length +
    g(c => c.subStage === "DISPOSE_WAIT_CLAIM" && can(t, accountId, "dispose:execute") && caseVisibleTo(t, accountId, c)).length
  const cnt = (arr: CaseRec[]) => ({ total: arr.length, overdue: arr.filter(c => isOverdue(t, c)).length })
  return {
    all: cs,
    mineCount: mine.length,
    claimableCount: claimable,
    groups: [
      { key: "accept", label: "等待受理", ...cnt(accept), cases: accept },
      { key: "dispose", label: "等待单位处置", sub: "含待认领 / 处置中", ...cnt(dispose), cases: dispose },
      { key: "verify", label: "等待核查", sub: "含自核 / 区级终审 / 待补齐", ...cnt(verify), cases: verify },
      { key: "field", label: "等待外场核查", ...cnt(field), cases: field },
      { key: "void", label: "等待作废审核", ...cnt(voiding), cases: voiding },
    ],
  }
}

/** 治理质量统计口径：合案从属单不计；街道/属地闭环单列，不入区级立案考核分母 */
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

export interface RegisterInput {
  source: CaseRec["source"]
  type: { category: string; major: string; minor: string }
  level: CaseRec["level"]
  locationDesc: string
  spatialUnit: string
  imgs: string[]
  reporter?: string
  desc?: string
}

type Mut = (fn: (s: V20State) => void) => void
import type { V20State } from "./types"

function makeActions(mut: Mut) {
  const T = (s: V20State) => s.tenants[s.currentTenantId]
  const caseOf = (t: TenantState, id: string) => t.cases.find(c => c.id === id)

  return {
    /* —— 顶栏控制器 —— */
    switchTenant(id: string) { mut(s => { s.currentTenantId = id; s.webAccountId = defaultWebAccount(s.tenants[id]); s.appAccountId = defaultAppAccount(s.tenants[id]) }) },
    switchWeb(id: string) { mut(s => { s.webAccountId = id }) },
    switchApp(id: string) { mut(s => { s.appAccountId = id }) },
    toggleApp(v?: boolean) { mut(s => { s.appOpen = v ?? !s.appOpen }) },
    resetAll() {
      try { localStorage.removeItem(STORE_KEY) } catch { /* ignore */ }
      mut(s => { Object.assign(s, buildInitialState()) })
    },

    /** 平台超管开户：按行业模板克隆种子租户，返回新租户 id（可直接 switchTenant 切入体验） */
    createCustomer(name: string, template: TenantTemplate): string {
      let newId = ""
      mut(s => {
        const id = `t${Date.now().toString(36)}${Math.floor(Math.random() * 1000)}`
        s.tenants[id] = buildTenant(template, id, name)
        const sup = s.tenants["seetime"]
        if (sup) sup.customers = [...(sup.customers ?? []), { id, name, template, createdAt: Date.now() }]
        newId = id
      })
      return newId
    },

    /** 治理配置通用写入：配置页对 t.orgs/posts/roles/accounts/rules/slas/claims/stds 的增删改 */
    editConfig(fn: (t: TenantState) => void) { mut(s => { fn(T(s)) }) },

    /* —— 全量识别 —— */
    clueValid(clueId: string) {
      mut(s => {
        const t = T(s), cl = t.clues.find(x => x.id === clueId)
        if (!cl || cl.status !== "待审核") return
        const m = matchDispatchRule(t, "摄像头识别", { category: cl.category, major: cl.major, minor: cl.minor }, cl.spatialUnit)
        const id = takeCaseNo(t)
        const c = blankCase(id, t, "摄像头识别", { category: cl.category, major: cl.major, minor: cl.minor }, "一般", cl.locationDesc, cl.spatialUnit, m, cl.imgs)
        applyMatch(c, m, t)
        t.cases.push(c)
        cl.status = "有效"; cl.caseId = id
      })
    },
    clueInvalid(clueId: string, reason: string) {
      mut(s => {
        const t = T(s), cl = t.clues.find(x => x.id === clueId)
        if (!cl || cl.status !== "待审核" || !reason.trim()) return
        const id = takeCaseNo(t)
        const c = blankCase(id, t, "摄像头识别", { category: cl.category, major: cl.major, minor: cl.minor }, "一般", cl.locationDesc, cl.spatialUnit,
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

    /* —— 待受理 —— */
    /** 批次领取：读取配置上限；上一批未清禁领；返回领取数 */
    claimAcceptBatch(): number {
      let got = 0
      mut(s => {
        const t = T(s), me = s.webAccountId
        if (!can(t, me, "accept:dispatch")) return
        const busy = t.cases.some(c => c.status === "PENDING_ACCEPT" && c.subStage === "ACCEPT_HANDLING" && c.acceptorId === me)
        if (busy) return
        const limit = t.claims.find(x => x.id === "accept")?.count ?? 5
        const pool = t.cases.filter(c => c.subStage === "ACCEPT_POOL" && !c.mergedInto).slice(0, limit)
        for (const c of pool) {
          c.acceptorId = me; c.subStage = "ACCEPT_HANDLING"
          addTrace(c, t, me, "领取受理", "")
          got++
        }
      })
      return got
    },
    acceptCancelClaim(caseId: string) {
      mut(s => {
        const t = T(s), c = caseOf(t, caseId)
        if (!c || c.subStage !== "ACCEPT_HANDLING") return
        c.subStage = "ACCEPT_POOL"; c.acceptorId = undefined
        addTrace(c, t, s.webAccountId, "取消认领", "放回待受理池")
      })
    },
    acceptInvalid(caseId: string, reason: string) {
      mut(s => {
        const t = T(s), c = caseOf(t, caseId)
        if (!c || c.status !== "PENDING_ACCEPT" || !reason.trim()) return
        c.status = "ENDED"; c.subStage = "ENDED_ARCHIVE"; c.result = "INVALID"
        c.endedAt = Date.now(); c.endedById = s.webAccountId
        closeOpenSegs(c)
        addTrace(c, t, s.webAccountId, "不立案（进档案·无效）", reason)
      })
    },
    acceptSpecialNoIssue(caseId: string) {
      mut(s => {
        const t = T(s), c = caseOf(t, caseId)
        if (!c || c.source !== "专项点位" || c.status !== "PENDING_ACCEPT") return
        c.status = "ENDED"; c.subStage = "ENDED_ARCHIVE"; c.result = "SPECIAL_NO_ISSUE"
        c.endedAt = Date.now(); c.endedById = s.webAccountId
        closeOpenSegs(c)
        addTrace(c, t, s.webAccountId, "专项到点无问题（进档案）", "")
      })
    },
    acceptDutyReview(caseId: string) {
      mut(s => {
        const t = T(s), c = caseOf(t, caseId)
        if (!c || c.subStage !== "ACCEPT_HANDLING" || !tenantHasAction(t, "accept:review")) return
        c.subStage = "ACCEPT_DUTY_REVIEW"
        addTrace(c, t, s.webAccountId, "转值班长审核", "")
      })
    },
    dutyDecide(caseId: string, pass: boolean, note: string) {
      mut(s => {
        const t = T(s), c = caseOf(t, caseId)
        if (!c || c.subStage !== "ACCEPT_DUTY_REVIEW" || !can(t, s.webAccountId, "accept:review")) return
        c.subStage = "ACCEPT_HANDLING"
        addTrace(c, t, s.webAccountId, pass ? "值班长复核通过" : "值班长复核驳回", note)
      })
    },
    /** 受理时申请作废 → ⑤（对外状态仍停在待受理） */
    acceptVoidApply(caseId: string, reason: string) {
      mut(s => {
        const t = T(s), c = caseOf(t, caseId)
        if (!c || c.status !== "PENDING_ACCEPT" || !reason.trim() || !can(t, s.webAccountId, "accept:void_apply")) return
        c.voidOrigin = "FROM_ACCEPT"; c.voidApplicantId = s.webAccountId; c.voidReason = reason
        c.subStage = "ACCEPT_VOID_REVIEW"
        addTrace(c, t, s.webAccountId, "受理时申请作废", `${reason}（状态保持待受理，转⑤审核）`)
      })
    },
    /** ④ 审结案阶段审核人发起作废申请 → ⑤（仍留待核查，核查计时暂停） */
    closeVoidApply(caseId: string, byId: string, reason: string) {
      mut(s => {
        const t = T(s), c = caseOf(t, caseId)
        if (!c || c.status !== "PENDING_VERIFY" || c.subStage !== "VERIFY_DISTRICT_CLOSE" || !reason.trim()) return
        c.subStage = "VERIFY_VOID_REVIEW"
        c.voidOrigin = "FROM_CLOSE_REVIEW"; c.voidApplicantId = byId; c.voidReason = reason
        const seg = c.sla.find(x => x.kind === "核查" && !x.end)
        if (seg) seg.pausedBy = "作废审核"
        addTrace(c, t, byId, "申请作废（审结案阶段，转⑤审核）", reason)
      })
    },
    /** 批准作废（强制校验：申请人本人不可自审） */
    voidApprove(caseId: string) {
      mut(s => {
        const t = T(s), c = caseOf(t, caseId)
        if (!c || !can(t, s.webAccountId, "verify:approve_void")) return
        if (!c.voidApplicantId || c.voidApplicantId === s.webAccountId) return
        if (c.subStage !== "ACCEPT_VOID_REVIEW" && c.subStage !== "VERIFY_VOID_REVIEW") return
        c.status = "ENDED"; c.subStage = "ENDED_ARCHIVE"; c.result = "VOIDED"
        c.endedAt = Date.now(); c.endedById = s.webAccountId
        closeOpenSegs(c)
        addTrace(c, t, s.webAccountId, "批准作废（进档案·作废）", c.voidReason)
      })
    },
    /** 驳回作废：受理源回①；处置源回③原承办人继续且恢复处置计时（不重走②）；审结案源回④ */
    voidReject(caseId: string) {
      mut(s => {
        const t = T(s), c = caseOf(t, caseId)
        if (!c || !can(t, s.webAccountId, "verify:approve_void")) return
        if (!c.voidApplicantId || c.voidApplicantId === s.webAccountId) return
        const origin = c.voidOrigin
        const applicant = c.voidApplicantId
        c.voidOrigin = undefined; c.voidApplicantId = undefined; c.voidReason = undefined
        if (c.subStage === "ACCEPT_VOID_REVIEW" && origin === "FROM_ACCEPT") {
          c.status = "PENDING_ACCEPT"; c.subStage = "ACCEPT_HANDLING"
          c.acceptorId = applicant ?? c.acceptorId
          addTrace(c, t, s.webAccountId, "驳回作废", "恢复①受理办理")
        } else if (c.subStage === "VERIFY_VOID_REVIEW" && origin === "FROM_DISPOSE") {
          c.status = "PENDING_DISPOSE"; c.subStage = "DISPOSE_DOING"
          openSeg(c, "处置", `处置轮次${Math.max(1, c.rounds.length)}（续）`)
          addTrace(c, t, s.webAccountId, "驳回作废", "回③原承办人继续处置，恢复处置计时")
        } else if (c.subStage === "VERIFY_VOID_REVIEW" && origin === "FROM_CLOSE_REVIEW") {
          c.status = "PENDING_VERIFY"; c.subStage = "VERIFY_DISTRICT_CLOSE"
          openSeg(c, "核查", "结案审核（作废驳回后）")
          addTrace(c, t, s.webAccountId, "驳回作废", "恢复④结案审核")
        }
      })
    },
    /** 受理详情：真实修改并保存事件等级 / 位置描述 / 事件小类 */
    acceptUpdate(caseId: string, patch: { level?: CaseRec["level"]; locationDesc?: string; minor?: string }) {
      mut(s => {
        const t = T(s), c = caseOf(t, caseId)
        if (!c || c.status !== "PENDING_ACCEPT") return
        const parts: string[] = []
        if (patch.level && patch.level !== c.level) { c.level = patch.level; parts.push(`等级→${patch.level}`) }
        if (patch.locationDesc && patch.locationDesc.trim() && patch.locationDesc.trim() !== c.locationDesc) { c.locationDesc = patch.locationDesc.trim(); parts.push("位置描述") }
        const minor = patch.minor?.trim()
        if (minor && minor !== c.type.minor) {
          const std = t.stds.find(x => x.minor === minor && x.status === "启用")
          if (std) { c.type = { category: std.category, major: std.major, minor: std.minor }; parts.push(`小类→${minor}`) }
        }
        if (parts.length) addTrace(c, t, s.webAccountId, "修改受理信息", parts.join(" / "))
      })
    },
    /** 多源同案关联：从属单并入主案，主案保留多份来源卡片，总办件只计 1 */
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
    /** 确认并派发给一个单位（规则预填或人工单选）→ ② */
    dispatchCase(caseId: string, orgId: string) {
      mut(s => {
        const t = T(s), c = caseOf(t, caseId)
        if (!c || c.status !== "PENDING_ACCEPT" || !orgId || orgId === "manual") return
        const m = matchDispatchRule(t, c.source, c.type, c.spatialUnit)
        const { post, postId } = resolvePost(t, orgId)
        const path: LoopPath = m.status === "MATCHED" && m.org === orgId ? m.path : "大循环"
        c.orgId = orgId; c.postId = postId; c.path = path
        c.status = "PENDING_DISPOSE"; c.subStage = "DISPOSE_WAIT_CLAIM"
        if (!c.sla.some(x => x.kind === "处置" && x.end === null)) openSeg(c, "处置", `处置轮次${c.rounds.length + 1}`)
        addTrace(c, t, s.webAccountId, path === "小循环" ? "直派小循环" : "受理派发", `${t.orgs.find(o => o.id === orgId)?.name ?? orgId} · ${post}`)
      })
    },

    /* —— 中心登记 / 模拟接入 —— */
    registerCase(input: RegisterInput): string | undefined {
      let id: string | undefined
      mut(s => {
        const t = T(s)
        const m = matchDispatchRule(t, input.source, input.type, input.spatialUnit)
        const cid = takeCaseNo(t)
        const c = blankCase(cid, t, input.source, input.type, input.level, input.locationDesc, input.spatialUnit, m, input.imgs)
        c.sources[0].reporter = input.reporter
        c.sources[0].desc = input.desc
        applyMatch(c, m, t)
        t.cases.push(c)
        addTrace(c, t, s.webAccountId, "中心登记接入", `${input.source} · ${input.type.minor}`)
        id = cid
      })
      return id
    },

    /* —— 待处置 —— */
    /** 岗位认领（并发唯一：认领后其他同岗成员该单消失） */
    claimDispose(caseId: string, byId: string) {
      mut(s => {
        const t = T(s), c = caseOf(t, caseId)
        if (!c || c.subStage !== "DISPOSE_WAIT_CLAIM" || !can(t, byId, "dispose:execute")) return
        c.handlerId = byId; c.subStage = "DISPOSE_DOING"
        addTrace(c, t, byId, "认领处置", "处置中")
      })
    },
    cancelDisposeClaim(caseId: string, byId: string) {
      mut(s => {
        const t = T(s), c = caseOf(t, caseId)
        if (!c || c.subStage !== "DISPOSE_DOING" || c.handlerId !== byId) return
        c.handlerId = undefined; c.subStage = "DISPOSE_WAIT_CLAIM"
        addTrace(c, t, byId, "取消认领", "放回本单位待认领池")
      })
    },
    addCoord(caseId: string, byId: string, note: string) {
      mut(s => {
        const t = T(s), c = caseOf(t, caseId)
        if (!c || c.status !== "PENDING_DISPOSE" || !note.trim()) return
        const acc = t.accounts.find(a => a.id === byId)
        c.coordNotes.push({ id: uid("cn"), by: byId, org: t.orgs.find(o => o.id === acc?.orgId)?.name ?? "", note: note.trim(), at: Date.now() })
        addTrace(c, t, byId, "添加协同部门备注", note.trim())
      })
    },
    /** App 提交处置结果：大循环→本单位自核（轻量客户跳过→④）；小循环→负责人核查 */
    submitDispose(caseId: string, byId: string, note: string, imgs: string[], aiDrafted?: boolean) {
      mut(s => {
        const t = T(s), c = caseOf(t, caseId)
        if (!c || c.subStage !== "DISPOSE_DOING" || c.handlerId !== byId || !can(t, byId, "dispose:execute")) return
        if (!note.trim() || imgs.length === 0) return
        const round: DisposeRound = { round: c.rounds.length + 1, handlerId: byId, at: Date.now(), note: note.trim(), imgs, aiDrafted }
        c.rounds.push(round)
        c.disposeRounds = c.rounds.length
        closeOpenSegs(c)
        addTrace(c, t, byId, "提交处置回传", `第 ${round.round} 轮处置`)
        if (c.path === "小循环") {
          c.status = "PENDING_VERIFY"; c.subStage = "VERIFY_LOCAL_LOOP"
        } else if (tenantHasSelfCheck(t) && can(t, byId, "verify:self_check")) {
          c.status = "PENDING_VERIFY"; c.subStage = "VERIFY_UNIT_SELF"
          openSeg(c, "核查", "单位自核")
        } else {
          c.status = "PENDING_VERIFY"; c.subStage = "VERIFY_DISTRICT_CLOSE"
          c.verifyReviewerId = findFinalReviewer(t)
          openSeg(c, "核查", "结案审核")
          addTrace(c, t, byId, "自动跳过自核", "轻量客户直进④区级审核")
        }
      })
    },
    /** 不在辖区退回 → ①（回待受理） */
    returnAccept(caseId: string, byId: string) {
      mut(s => {
        const t = T(s), c = caseOf(t, caseId)
        if (!c || !["DISPOSE_DOING", "DISPOSE_WAIT_CLAIM"].includes(c.subStage)) return
        if (!can(t, byId, "dispose:return_accept")) return
        closeOpenSegs(c)
        c.status = "PENDING_ACCEPT"; c.subStage = "ACCEPT_POOL"
        c.acceptorId = undefined; c.orgId = undefined; c.postId = undefined; c.handlerId = undefined
        c.returnedCount++
        addTrace(c, t, byId, "不在辖区退回", "回①待受理")
      })
    },
    /** 无法处置申请作废 → ⑤（暂停处置计时，进待核查交区级；社区角色无此权限） */
    disposeVoidApply(caseId: string, byId: string, reason: string) {
      mut(s => {
        const t = T(s), c = caseOf(t, caseId)
        if (!c || !["DISPOSE_DOING", "DISPOSE_WAIT_CLAIM"].includes(c.subStage) || !reason.trim()) return
        if (!can(t, byId, "dispose:void_apply")) return
        closeOpenSegs(c)
        const last = c.sla[c.sla.length - 1]
        if (last) last.pausedBy = "作废审核"
        c.status = "PENDING_VERIFY"; c.subStage = "VERIFY_VOID_REVIEW"
        c.voidOrigin = "FROM_DISPOSE"; c.voidApplicantId = byId; c.voidReason = reason
        addTrace(c, t, byId, "无法处置申请作废", `${reason}（暂停处置计时，转⑤区级审核）`)
      })
    },
    /** 小循环街道/片区负责人：转上级大循环（进①待受理，保留前段记录） */
    escalate(caseId: string, byId: string) {
      mut(s => {
        const t = T(s), c = caseOf(t, caseId)
        if (!c || c.path !== "小循环" || !["DISPOSE_WAIT_CLAIM", "DISPOSE_DOING", "VERIFY_LOCAL_LOOP"].includes(c.subStage)) return
        if (!can(t, byId, "dispose:escalate")) return
        closeOpenSegs(c)
        c.path = "大循环"
        c.status = "PENDING_ACCEPT"; c.subStage = "ACCEPT_POOL"
        c.orgId = undefined; c.postId = undefined; c.handlerId = undefined; c.acceptorId = undefined
        addTrace(c, t, byId, "转上级大循环", "进①待受理（保留前段处置记录）")
      })
    },
    /* —— 核查 —— */
    selfCheckPass(caseId: string, byId: string) {
      mut(s => {
        const t = T(s), c = caseOf(t, caseId)
        if (!c || c.subStage !== "VERIFY_UNIT_SELF" || !can(t, byId, "verify:self_check")) return
        c.selfCheckById = byId; c.subStage = "VERIFY_WAIT_APPLY_CLOSE"
        addTrace(c, t, byId, "自核通过", "待所属街道/部门申请结案")
      })
    },
    /** 自核不通过：→ ② 回待处置池，清空原认领人 */
    selfCheckFail(caseId: string, byId: string, note: string) {
      mut(s => {
        const t = T(s), c = caseOf(t, caseId)
        if (!c || c.subStage !== "VERIFY_UNIT_SELF" || !can(t, byId, "verify:self_check") || !note.trim()) return
        closeOpenSegs(c)
        c.selfCheckById = undefined; c.handlerId = undefined
        c.status = "PENDING_DISPOSE"; c.subStage = "DISPOSE_WAIT_CLAIM"
        addLog(c, Math.max(1, c.rounds.length), "本单位自核", byId, aName(t, byId), "自核不通过", { note })
        addTrace(c, t, byId, "自核不通过", `${note}（回待处置池重新认领）`)
      })
    },
    /** 自核通过后，街道/委办局审核人申请结案 → ④ */
    applyClose(caseId: string, byId: string) {
      mut(s => {
        const t = T(s), c = caseOf(t, caseId)
        if (!c || c.subStage !== "VERIFY_WAIT_APPLY_CLOSE" || !can(t, byId, "verify:apply_close")) return
        c.subStage = "VERIFY_DISTRICT_CLOSE"
        c.verifyReviewerId = findFinalReviewer(t)
        if (!c.sla.some(x => x.kind === "核查" && x.end === null)) openSeg(c, "核查", "结案审核")
        addTrace(c, t, byId, "申请结案", "提交区级审核")
      })
    },
    /** ④ 结案通过（进档案·结案） */
    closeApprove(caseId: string, note?: string) {
      mut(s => {
        const t = T(s), c = caseOf(t, caseId)
        if (!c || c.subStage !== "VERIFY_DISTRICT_CLOSE" || !can(t, s.webAccountId, "verify:approve_close")) return
        closeOpenSegs(c)
        c.status = "ENDED"; c.subStage = "ENDED_ARCHIVE"; c.result = "CLOSED"
        c.endedAt = Date.now(); c.endedById = s.webAccountId
        addLog(c, Math.max(1, c.rounds.length), "区级审核结案", s.webAccountId, aName(t, s.webAccountId), "结案通过", { note })
        addTrace(c, t, s.webAccountId, "结案通过（进档案·结案）", note)
      })
    },
    /** 没办好，退回重办：原单位重新认领 → ② 回待处置池 */
    closeRework(caseId: string, note: string) {
      mut(s => {
        const t = T(s), c = caseOf(t, caseId)
        if (!c || c.subStage !== "VERIFY_DISTRICT_CLOSE" || !can(t, s.webAccountId, "verify:approve_close") || !note.trim()) return
        closeOpenSegs(c)
        c.selfCheckById = undefined; c.handlerId = undefined; c.verifyReviewerId = undefined
        c.status = "PENDING_DISPOSE"; c.subStage = "DISPOSE_WAIT_CLAIM"
        c.returnedCount++
        openSeg(c, "处置", `处置轮次${c.rounds.length + 1}`)
        addLog(c, Math.max(1, c.rounds.length), "区级审核结案", s.webAccountId, aName(t, s.webAccountId), "没办好，退回重办", { note })
        addTrace(c, t, s.webAccountId, "没办好，退回重办", `${note}（原单位重新认领）`)
      })
    },
    /** 缺材料，退回补齐：状态保持待核查，原单位补齐后直回 ④ */
    closeSupplement(caseId: string, note: string) {
      mut(s => {
        const t = T(s), c = caseOf(t, caseId)
        if (!c || c.subStage !== "VERIFY_DISTRICT_CLOSE" || !can(t, s.webAccountId, "verify:approve_close") || !note.trim()) return
        c.subStage = "VERIFY_WAIT_SUPPLEMENT"
        c.supplementNote = note
        addLog(c, Math.max(1, c.rounds.length), "区级审核结案", s.webAccountId, aName(t, s.webAccountId), "缺材料，退回补齐", { note })
        addTrace(c, t, s.webAccountId, "缺材料，退回补齐", `${note}（状态保持待核查）`)
      })
    },
    /** ④ 按需派外场：进入外场待回传，核查计时暂停 */
    closeAssignField(caseId: string, required: string) {
      mut(s => {
        const t = T(s), c = caseOf(t, caseId)
        if (!c || c.subStage !== "VERIFY_DISTRICT_CLOSE" || !can(t, s.webAccountId, "verify:approve_close") || !required.trim()) return
        closeOpenSegs(c)
        const last = c.sla[c.sla.length - 1]
        if (last) last.pausedBy = "外场核查"
        c.subStage = "VERIFY_FIELD_CHECK"
        c.fieldTask = { required: required.trim(), assignedById: s.webAccountId, assignedAt: Date.now() }
        addTrace(c, t, s.webAccountId, "按需派外场", `${required}（核查计时暂停）`)
      })
    },
    /** 原单位补齐材料（Web 审核岗或 App 经办人）→ 直回 ④ */
    submitSupplement(caseId: string, byId: string, note: string, imgs: string[]) {
      mut(s => {
        const t = T(s), c = caseOf(t, caseId)
        if (!c || c.subStage !== "VERIFY_WAIT_SUPPLEMENT" || !can(t, byId, "verify:supplement")) return
        if (!note.trim() || imgs.length === 0) return
        addLog(c, Math.max(1, c.rounds.length), "补齐材料", byId, aName(t, byId), "提交补齐材料", { note, imgs })
        addTrace(c, t, byId, "提交补齐材料", `${note}（直回④区级审核）`)
        c.supplementNote = undefined
        c.subStage = "VERIFY_DISTRICT_CLOSE"
        c.verifyReviewerId = findFinalReviewer(t)
      })
    },
    /** 外场核查员回传（App）：恢复核查计时，回 ④ 并展示外场核查图 */
    fieldFeedback(caseId: string, byId: string, note: string, imgs: string[]) {
      mut(s => {
        const t = T(s), c = caseOf(t, caseId)
        if (!c || c.subStage !== "VERIFY_FIELD_CHECK" || !can(t, byId, "verify:field_feedback")) return
        if (!note.trim() || imgs.length === 0) return
        c.fieldReturns.push({ byId, byName: aName(t, byId), at: Date.now(), note: note.trim(), imgs })
        c.fieldTask = undefined
        c.subStage = "VERIFY_DISTRICT_CLOSE"
        c.verifyReviewerId = findFinalReviewer(t)
        openSeg(c, "核查", "结案审核（外场后）")
        addLog(c, Math.max(1, c.rounds.length), "外场核查", byId, aName(t, byId), "回传现场结果", { note, imgs })
        addTrace(c, t, byId, "回传现场结果", `${note}（恢复核查计时）`)
      })
    },
    /** ④ 待核查批次领取（读取配置上限） */
    claimVerifyBatch(): number {
      let got = 0
      mut(s => {
        const t = T(s), me = s.webAccountId
        if (!can(t, me, "verify:approve_close")) return
        const limit = t.claims.find(x => x.id === "check")?.count ?? 4
        const pool = t.cases.filter(c => c.subStage === "VERIFY_DISTRICT_CLOSE" && !c.verifyReviewerId && !c.mergedInto).slice(0, limit)
        for (const c of pool) { c.verifyReviewerId = me; addTrace(c, t, me, "领取核查", ""); got++ }
      })
      return got
    },

    /* —— 小循环负责人核查 —— */
    localConfirm(caseId: string) {
      mut(s => {
        const t = T(s), c = caseOf(t, caseId)
        if (!c || c.subStage !== "VERIFY_LOCAL_LOOP" || !can(t, s.webAccountId, "verify:local_close")) return
        closeOpenSegs(c)
        c.status = "ENDED"; c.subStage = "ENDED_ARCHIVE"; c.result = "LOCAL_CLOSED"
        c.endedAt = Date.now(); c.endedById = s.webAccountId
        addTrace(c, t, s.webAccountId, `确认闭环（进档案·${t.meta.localClosedLabel}）`, "")
      })
    },
    /** 核查不通过（说明原因或缺料）→ 回②待处置一线 */
    localFail(caseId: string, note: string) {
      mut(s => {
        const t = T(s), c = caseOf(t, caseId)
        if (!c || c.subStage !== "VERIFY_LOCAL_LOOP" || !can(t, s.webAccountId, "verify:local_close") || !note.trim()) return
        closeOpenSegs(c)
        c.handlerId = undefined
        c.status = "PENDING_DISPOSE"; c.subStage = "DISPOSE_WAIT_CLAIM"
        openSeg(c, "处置", `处置轮次${c.rounds.length + 1}`)
        addLog(c, Math.max(1, c.rounds.length), "负责人核查", s.webAccountId, aName(t, s.webAccountId), "核查不通过", { note })
        addTrace(c, t, s.webAccountId, "核查不通过", `${note}（回待处置一线）`)
      })
    },
  }
}

/* ───────────────────────── 案号与构造 ───────────────────────── */

/** 生成案号（按租户前缀自增，同时推进 seq） */
function takeCaseNo(t: TenantState): string {
  const p = t.meta.id === "dc" ? "DC" : t.meta.id === "jhs" ? "JHS" : "JN"
  t.seq += 1
  return `${p}-2026-${t.seq}`
}
function findFinalReviewer(t: TenantState): string | undefined {
  return t.accounts.find(a => a.status === "启用" && can(t, a.id, "verify:approve_close"))?.id
}
function defaultWebAccount(t: TenantState): string {
  return t.accounts.find(a => a.status === "启用" && can(t, a.id, "accept:dispatch"))?.id ?? t.accounts[0]?.id ?? ""
}
function defaultAppAccount(t: TenantState): string {
  return t.accounts.find(a => a.status === "启用" && can(t, a.id, "dispose:execute"))?.id ?? t.accounts[0]?.id ?? ""
}

function blankCase(
  id: string, t: TenantState, source: CaseRec["source"],
  type: CaseRec["type"], level: CaseRec["level"], locationDesc: string, spatialUnit: string,
  m: MatchResult, imgs: string[],
): CaseRec {
  return {
    id,
    sources: [{ source, sourceNo: `SRC-${String(Math.floor(Math.random() * 900) + 100)}`, imgs, at: Date.now() }],
    source, type, level, locationDesc, spatialUnit,
    path: m.status === "MATCHED" ? m.path : "大循环",
    status: "PENDING_ACCEPT", subStage: "ACCEPT_POOL",
    createdAt: Date.now(),
    disposeRounds: 0, returnedCount: 0, rounds: [], fieldReturns: [], verifyLogs: [], timeline: [], coordNotes: [], sla: [],
  }
}
/** 命中小循环规则直派②；否则进入大循环①待受理 */
function applyMatch(c: CaseRec, m: MatchResult, t: TenantState) {
  c.ruleNote = m.ruleSummary
  if (m.status === "MATCHED" && m.path === "小循环" && m.org && m.org !== "manual") {
    const { post, postId } = resolvePost(t, m.org)
    c.orgId = m.org; c.postId = postId
    c.status = "PENDING_DISPOSE"; c.subStage = "DISPOSE_WAIT_CLAIM"
    openSeg(c, "处置", "处置轮次1")
    c.timeline.push({ id: uid("tr"), at: Date.now(), actorId: "sys", actorName: "规则引擎", action: "直派小循环", detail: `${t.orgs.find(o => o.id === m.org)?.name} · ${post}` })
  } else {
    c.status = "PENDING_ACCEPT"; c.subStage = "ACCEPT_POOL"
    openSeg(c, "处置", "处置轮次1")
    c.timeline.push({ id: uid("tr"), at: Date.now(), actorId: "sys", actorName: "规则引擎", action: "进入大循环待受理", detail: m.ruleSummary })
  }
}

/** AI 辅助起草处置说明（贴合事件类型的规范反馈文案，可手动编辑） */
export function draftDisposeNote(c: CaseRec): string {
  const map: Record<string, string> = {
    "垃圾满溢": "已安排清运车辆到场，桶内满溢垃圾全部清运，桶身复位并冲洗地面，周边散落垃圾一并清理。",
    "店外经营": "已现场劝导商户收回外摆货物与经营设施，门前三包区域恢复整洁通行。",
    "流动摊贩": "已对流动摊贩进行劝离，占道物品全部清离现场，路面恢复通行。",
    "消防通道堵塞": "已联系车主挪移占道车辆并清运堆放杂物，消防通道恢复畅通，现场已拍照留档。",
    "机动车乱停放": "已联系车主驶离违停车辆，并上报交管部门加强该点位巡查。",
    "绿地脏乱": "已对绿地内垃圾与暴露渣土进行清理，绿地恢复整洁。",
    "枯枝落叶堆积": "已组织班组清理枯枝落叶并装袋清运，游道恢复畅通。",
    "栈道护栏破损": "已设置临时围挡警示，安排维修班组紧固更换受损立柱，护栏恢复牢固。",
  }
  return map[c.type.minor] ?? "已到场完成处置，问题点位已恢复整洁，现场照片已回传留档。"
}

/* ───────────────────────── Provider ───────────────────────── */

export const STORE_KEY = "seetime_v20_store_rev1"

function loadInitial(): V20State {
  try {
    const raw = localStorage.getItem(STORE_KEY)
    if (raw) {
      const parsed = JSON.parse(raw) as V20State
      if (parsed && parsed.tenants && parsed.rev) return parsed
    }
  } catch { /* ignore */ }
  return buildInitialState()
}

export interface V20Ctx {
  s: V20State
  /** 当前租户 */
  t: TenantState
  /** Web 当前登录账号 */
  me?: Account
  /** 手机仿真器当前登录账号 */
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

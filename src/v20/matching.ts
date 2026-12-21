// V2.0 派发规则演算：来源 × 事件(小类 > 大类 > 全部事件) × 空间(具体街道/片区 > 全区域 > 不限)
// 支持单条规则多选大类/小类（Rule.events），并支持 org = "auto_spatial"（按事件空间自动匹配属地街道/片区）。
import type { Account, ActionCode, EventRef, LoopPath, MatchResult, OrgNode, Post, RoleDef, RoutingGates, Rule, StdRow, TenantState, WorkflowProfile } from "./types"

/** 兼容解析账号绑定的角色（优先读取账号直接绑定的 roleId，兼容旧种子 postId） */
export function resolveAccountRole(t: TenantState, acc?: Account): RoleDef | undefined {
  if (!acc) return undefined
  if (acc.roleId) return t.roles.find(r => r.id === acc.roleId)
  const post = acc.postId ? t.posts.find(p => p.id === acc.postId) : undefined
  return post ? t.roles.find(r => r.id === post.roleId) : undefined
}

/** 解析账号可选的事件收缩范围（未设或空表示全部事件） */
export function resolveAccountEvents(t: TenantState, acc?: Account): EventRef[] {
  if (!acc) return []
  if (acc.allowedEvents && acc.allowedEvents.length > 0) return acc.allowedEvents
  const post = acc.postId ? t.posts.find(p => p.id === acc.postId) : undefined
  return post?.events ?? []
}

/** 解析账号可选的空间收缩范围（未设或空表示继承所属组织辖区） */
export function resolveAccountAreas(t: TenantState, acc?: Account): string[] {
  if (!acc) return []
  if (acc.allowedAreas && acc.allowedAreas.length > 0) return acc.allowedAreas
  const post = acc.postId ? t.posts.find(p => p.id === acc.postId) : undefined
  return post?.areas ?? []
}

export function accountCoversEvent(t: TenantState, acc: Account, type?: { category: string; major: string; minor: string }): boolean {
  if (!type) return true
  const evs = resolveAccountEvents(t, acc)
  if (evs.length === 0) return true
  return evs.some(e => eventMatch(e, type.category, type.major, type.minor))
}

export function accountCoversArea(t: TenantState, acc: Account, spatialUnit?: string): boolean {
  if (t.meta.hasSubArea === false || !spatialUnit) return true
  const areas = resolveAccountAreas(t, acc)
  if (areas.length === 0) return true
  return areas.includes("不限") || areas.includes(t.meta.rootArea) || areas.includes(spatialUnit)
}

/** 获取租户当前生效的三积木处置流程卡列表（若未初始化则按行业模板生成标准默认项） */
export function getWorkflowProfiles(t: TenantState): WorkflowProfile[] {
  if (t.workflows && t.workflows.length > 0) return t.workflows
  if (t.meta.template === "scenic") {
    return [
      {
        id: "wf-scenic-fast",
        name: "部门日常快处",
        loopPath: "小循环",
        entryMode: "auto_dispatch",
        verifyLevel: "local_single",
        kpiScope: "global_kpi",
        enabled: true,
      },
      {
        id: "wf-scenic-center",
        name: "中心重点督办",
        loopPath: "大循环",
        entryMode: "center_accept",
        enableDutyReview: false,
        verifyLevel: "center_single",
        enableFieldCheck: false,
        enableStrictVoid: false,
        kpiScope: "global_kpi",
        enabled: true,
      },
      {
        id: "wf-scenic-zero",
        name: "保洁即处即结（旺季预留）",
        loopPath: "小循环",
        entryMode: "auto_dispatch",
        verifyLevel: "zero",
        kpiScope: "global_kpi",
        enabled: false,
      },
    ]
  }
  if (t.meta.template === "light") {
    return [
      {
        id: "wf-light-center",
        name: "标准中心办理",
        loopPath: "大循环",
        entryMode: "center_accept",
        enableDutyReview: false,
        verifyLevel: "center_single",
        enableFieldCheck: false,
        enableStrictVoid: false,
        kpiScope: "global_kpi",
        enabled: true,
      },
    ]
  }
  return [
    {
      id: "wf-city-big",
      name: "区级大循环",
      loopPath: "大循环",
      entryMode: "center_accept",
      enableDutyReview: true,
      verifyLevel: "two_stage_strict",
      enableFieldCheck: true,
      enableStrictVoid: true,
      kpiScope: "global_kpi",
      enabled: true,
    },
    {
      id: "wf-city-small",
      name: "街道小循环",
      loopPath: "小循环",
      entryMode: "auto_dispatch",
      verifyLevel: "local_single",
      kpiScope: "local_only",
      enabled: true,
    },
  ]
}

/** 根据当前已启用的三积木流程，计算角色编辑页需要展示的原子动作编码集合（动态藏废项） */
export function visibleActionCodesForTenant(t: TenantState): Set<ActionCode> {
  const wfs = getWorkflowProfiles(t).filter(w => w.enabled)
  const set = new Set<ActionCode>(["clue:audit", "dispose:execute", "app:report", "app:dispose_supplement"])
  const hasCenterAccept = wfs.some(w => w.entryMode === "center_accept") || wfs.length === 0
  if (hasCenterAccept) set.add("accept:dispatch")
  if (wfs.some(w => w.enableDutyReview)) set.add("accept:review")
  if (wfs.some(w => w.verifyLevel === "two_stage_strict")) {
    set.add("verify:self_check")
    set.add("verify:apply_close")
    set.add("verify:supplement")
    set.add("app:verify_self_check")
    set.add("app:verify_apply_close")
  }
  if (wfs.some(w => w.verifyLevel === "center_single" || w.verifyLevel === "two_stage_strict")) {
    set.add("verify:approve_close")
    set.add("dispose:return_accept")
  }
  if (wfs.some(w => w.enableFieldCheck) || t.roles.some(r => r.actions.includes("verify:field_feedback"))) {
    set.add("verify:field_feedback")
  }
  if (wfs.some(w => w.enableStrictVoid)) {
    set.add("accept:void_apply")
    set.add("dispose:void_apply")
    set.add("app:dispose_void_apply")
    set.add("verify:approve_void")
  }
  if (wfs.some(w => w.loopPath === "小循环" || w.verifyLevel === "local_single")) {
    set.add("verify:local_close")
    set.add("app:verify_local_close")
    set.add("dispose:escalate")
    set.add("app:warn_dispatch")
  }
  return set
}

/** 获取租户两道全局确定性 AND 分流门控（enabledFastLoopAreas 统一存储已开通快速办理的责任单位名称，兼容属地街道/片区与委办局/职能部门） */
export function getRoutingGates(t: TenantState): RoutingGates {
  const deptNames = t.orgs
    .filter(o => o.parentId !== null && o.type !== "社区" && o.type !== "一线班组" && o.type !== "科室")
    .map(o => o.name)
  if (t.routingGates) {
    if (t.routingGates.enabledFastLoopAreas.includes(t.meta.rootArea)) {
      return {
        ...t.routingGates,
        enabledFastLoopAreas: deptNames,
      }
    }
    return t.routingGates
  }
  if (t.meta.template === "scenic") {
    return {
      forceCenterSources: ["游客投诉上报", "监督员上报"],
      enabledFastLoopAreas: deptNames,
    }
  }
  if (t.meta.template === "light") {
    return {
      forceCenterSources: ["监督员上报", "群众上报", "消防上报"],
      enabledFastLoopAreas: [],
    }
  }
  // 从现有小循环规则反推已开通小循环的试点单位（如永外街道）
  const fastAreas = Array.from(
    new Set(
      t.rules
        .filter(r => r.path === "小循环" && r.area && r.area !== "不限" && r.area !== t.meta.rootArea)
        .map(r => r.area),
    ),
  )
  return {
    forceCenterSources: ["监督员上报", "群众上报", "消防上报", "专项点位"],
    enabledFastLoopAreas: fastAreas.length > 0 ? fastAreas : ["永外街道"],
  }
}

/** 获取某条事件标准的默认办理路径与默认责任归属（若未显式设置则从存量规则智能推导） */
export function resolveStdRouting(t: TenantState, std: StdRow): { defaultPath: LoopPath; defaultOrgSpec: string } {
  if (std.defaultPath && std.defaultOrgSpec) {
    return { defaultPath: std.defaultPath, defaultOrgSpec: std.defaultOrgSpec }
  }
  // 从现有规则推导
  const hitSmall = t.rules.find(r => r.path === "小循环" && ruleEventsOf(r).some(e => eventMatch(e, std.category, std.major, std.minor)))
  const hitAny = t.rules.find(r => ruleEventsOf(r).some(e => eventMatch(e, std.category, std.major, std.minor)))
  if (t.meta.template === "scenic") {
    const defaultOrg = hitSmall?.org ?? hitAny?.org ?? (t.orgs.find(o => o.parentId !== null)?.id ?? "manual")
    const isMajorHazard = std.minor.includes("护栏") || std.minor.includes("消防") || std.minor.includes("投诉")
    return {
      defaultPath: std.defaultPath ?? (hitSmall ? "小循环" : isMajorHazard ? "大循环" : "小循环"),
      defaultOrgSpec: std.defaultOrgSpec ?? defaultOrg,
    }
  }
  if (t.meta.template === "light") {
    return {
      defaultPath: std.defaultPath ?? "大循环",
      defaultOrgSpec: std.defaultOrgSpec ?? (hitAny?.org ?? "auto_spatial"),
    }
  }
  const isSeriousOrDept = std.minor.includes("消防") || std.minor.includes("渣土") || std.minor.includes("违建")
  return {
    defaultPath: std.defaultPath ?? (hitSmall && !isSeriousOrDept ? "小循环" : "大循环"),
    defaultOrgSpec: std.defaultOrgSpec ?? (hitSmall?.org ?? hitAny?.org ?? "auto_spatial"),
  }
}

/** 单位动态认领池实时计算（替代原三级岗位漏斗）：目标组织子树 ∩ 启用账号 ∩ 角色含处置权限 ∩ 事件与空间收缩范围 */
export interface DynamicUnitPoolResult {
  eligibleWorkers: Account[]
  managers: Account[]
  allUnitWorkers: Account[]
  totalEnabledInSubtree: number
  mismatchWarning?: string
}

export function resolveDynamicUnitPool(
  t: TenantState,
  orgId: string,
  type?: { category: string; major: string; minor: string },
  spatialUnit?: string,
): DynamicUnitPoolResult {
  if (!orgId || orgId === "manual") {
    return { eligibleWorkers: [], managers: [], allUnitWorkers: [], totalEnabledInSubtree: 0 }
  }
  const org = t.orgs.find(o => o.id === orgId)
  const tree = orgSubtree(t.orgs, orgId)
  const inTreeEnabled = t.accounts.filter(a => a.status === "启用" && tree.has(a.orgId))
  const allUnitWorkers = inTreeEnabled.filter(a => resolveAccountRole(t, a)?.actions.includes("dispose:execute"))
  const eligibleWorkers = allUnitWorkers.filter(
    a => accountCoversEvent(t, a, type) && accountCoversArea(t, a, spatialUnit),
  )
  const managers = inTreeEnabled.filter(a => {
    const acts = resolveAccountRole(t, a)?.actions ?? []
    return (
      acts.includes("verify:local_close") ||
      acts.includes("verify:apply_close") ||
      acts.includes("dispose:return_accept") ||
      acts.includes("verify:self_check")
    )
  })
  let mismatchWarning: string | undefined
  if (inTreeEnabled.length === 0) {
    mismatchWarning = `「${org?.name ?? "所选单位"}」及其下属组织暂无启用账号，请先补齐人员账号后再派发。`
  } else if (allUnitWorkers.length > 0 && eligibleWorkers.length === 0 && type) {
    mismatchWarning = `「${org?.name ?? "所选单位"}」下属处置账号的事件/空间范围未覆盖当前「${type.minor}」，请核实责任单位。`
  }
  return {
    eligibleWorkers,
    managers,
    allUnitWorkers,
    totalEnabledInSubtree: inTreeEnabled.length,
    mismatchWarning,
  }
}

/** 获取规则关联的全部事件引用（兼容旧单值 event 与新多选 events） */
export function ruleEventsOf(r: Rule): EventRef[] {
  if (r.events && r.events.length > 0) return r.events
  return [r.event]
}

/** 事件引用匹配优先级：小类 3 > 大类 2 > 分类 1 > 全部/不限 0 */
export function eventPriority(e: EventRef): number {
  if (e.level === "minor") return 3
  if (e.level === "major") return 2
  if (e.level === "category") return 1
  return 0
}

/** 单个事件引用是否命中：all / none 在规则中均视为不限事件通配 */
export function eventMatch(rule: EventRef, category: string, major: string, minor: string): boolean {
  if (rule.level === "all" || rule.level === "none") return true
  if (rule.level === "minor") return rule.value === minor
  if (rule.level === "major") return rule.value === major
  if (rule.level === "category") return rule.value === category || rule.value === major
  return false
}

/** 一条规则在当前事件上的最高匹配权重（未命中返回 -1） */
export function ruleEventMatchPriority(r: Rule, type: { category: string; major: string; minor: string }): { hit: boolean; priority: number; matchedRef?: EventRef } {
  const refs = ruleEventsOf(r)
  let best = -1
  let matchedRef: EventRef | undefined
  for (const ref of refs) {
    if (eventMatch(ref, type.category, type.major, type.minor)) {
      const p = eventPriority(ref)
      if (p > best) {
        best = p
        matchedRef = ref
      }
    }
  }
  return { hit: best >= 0, priority: best, matchedRef }
}

/** 空间匹配优先级：具体街道/片区 2 > 根区域（全区/全山） 1 > 不限 0 */
function areaPriority(area: string, rootArea: string): number {
  if (area === "不限") return 0
  if (area === rootArea) return 1
  return 2
}

/** 事件引用展示文案（全平台统一两级：大类 / 小类 / 全部事件） */
export function eventLabel(e: EventRef): string {
  if (e.level === "all" || e.level === "none") return "全部事件"
  if (e.level === "major") return `大类·${e.value}`
  if (e.level === "minor") return e.value
  return e.value
}

/** 规则事件集合展示文案 */
export function ruleEventsLabel(r: Rule): string {
  const refs = ruleEventsOf(r)
  if (refs.some(e => e.level === "all" || e.level === "none")) return "全部事件"
  return refs.map(eventLabel).join("、")
}

/** 将规则上的 org（含 "auto_spatial"）解析为实际组织 id 或 "manual" */
export function resolveRuleOrg(t: TenantState, orgSpec: string, spatialUnit: string): string {
  if (!orgSpec || orgSpec === "manual") return "manual"
  if (orgSpec === "auto_spatial") {
    const exact = t.orgs.find(o => o.name === spatialUnit)
    if (exact) return exact.id
    // 若空间是根区域或子片区，尝试前缀匹配下属街道/片区
    const fuzzy = t.orgs.find(o => o.parentId !== null && (spatialUnit.includes(o.name) || o.name.includes(spatialUnit)))
    return fuzzy ? fuzzy.id : "manual"
  }
  return orgSpec
}

/** 规则默认责任单位展示文案 */
export function ruleOrgDisplay(t: TenantState, orgSpec: string): string {
  if (orgSpec === "auto_spatial") return "自动匹配事件所在属地"
  if (!orgSpec || orgSpec === "manual") return "交由受理员人工指定"
  return t.orgs.find(o => o.id === orgSpec)?.name ?? "—"
}

/**
 * 演算一条事件的派发去向：
 * - 命中唯一最高优先级规则 → MATCHED
 * - 同优先级多条规则同时命中 → CONFLICT（转人工派发，落受理岗）
 * - 无规则命中 → UNMATCHED（默认经中心受理人工指定）
 */
export function matchDispatchRule(
  t: TenantState,
  source: string,
  type: { category: string; major: string; minor: string },
  spatialUnit: string,
): MatchResult {
  const std = t.stds.find(s => s.status === "启用" && s.minor === type.minor)
  const gates = getRoutingGates(t)
  const wfs = getWorkflowProfiles(t).filter(w => w.enabled)
  const hasFastWf = wfs.some(w => w.loopPath === "小循环")

  // 1. 优先匹配高优先级「特殊区域 / 特定来源例外规则」（对应底层 event_dispatch_rule 精确匹配 > 全局默认基线）
  const overrideHits: { r: Rule; score: number; matchedRef?: EventRef }[] = []
  for (const r of t.rules) {
    const isSpecificSource = r.source !== "不限来源"
    const isSpecificArea = r.area !== "不限" && r.area !== t.meta.rootArea
    if (!isSpecificSource && !isSpecificArea) continue
    if (isSpecificSource && r.source !== source) continue
    if (t.meta.hasSubArea !== false && isSpecificArea && r.area !== spatialUnit) continue
    const em = ruleEventMatchPriority(r, type)
    if (!em.hit) continue
    // 优先级：指定区域+指定来源(30) > 指定区域(20) > 指定来源(10)
    const specificity = (isSpecificArea ? 20 : 0) + (isSpecificSource ? 10 : 0)
    overrideHits.push({ r, score: specificity * 10 + em.priority, matchedRef: em.matchedRef })
  }
  if (overrideHits.length > 0) {
    overrideHits.sort((a, b) => b.score - a.score)
    const { r, matchedRef } = overrideHits[0]
    const resolvedOrg = resolveRuleOrg(t, r.org, spatialUnit)
    const orgText = resolvedOrg === "manual"
      ? "待中心人工定责"
      : (t.orgs.find(o => o.id === resolvedOrg)?.name ?? "—")
    const pool = resolvedOrg !== "manual" ? resolveDynamicUnitPool(t, resolvedOrg, type, spatialUnit) : undefined
    const poolLabel = pool
      ? (pool.eligibleWorkers.length > 0 ? `单位动态认领池（${pool.eligibleWorkers.length}人可领）` : pool.managers.length > 0 ? "单位主管内部指派" : "待补充人员")
      : "中心受理核定"
    const effectivePath: LoopPath = r.path === "小循环" && hasFastWf && resolvedOrg !== "manual" ? "小循环" : "大循环"
    const evText = matchedRef ? eventLabel(matchedRef) : ruleEventsLabel(r)
    return {
      status: resolvedOrg === "manual" ? "UNMATCHED" : "MATCHED",
      path: effectivePath,
      org: resolvedOrg,
      post: poolLabel,
      ruleId: r.id,
      ruleSummary: `命中例外规则：${r.source} × ${evText} × ${r.area} → ${orgText}（${effectivePath === "小循环" ? "快速直派" : "中心受理"}）`,
    }
  }

  // 2. 匹配「事件全局默认规则（ALL + ALL 基线） + 快速办理全局 AND 门控」
  if (std) {
    const { defaultPath, defaultOrgSpec } = resolveStdRouting(t, std)
    const resolvedOrg = resolveRuleOrg(t, defaultOrgSpec, spatialUnit)
    const orgText = resolvedOrg === "manual"
      ? "待中心人工定责"
      : (t.orgs.find(o => o.id === resolvedOrg)?.name ?? "—")
    const pool = resolvedOrg !== "manual" ? resolveDynamicUnitPool(t, resolvedOrg, type, spatialUnit) : undefined
    const poolLabel = pool
      ? (pool.eligibleWorkers.length > 0 ? `单位动态认领池（${pool.eligibleWorkers.length}人可领）` : pool.managers.length > 0 ? "单位主管内部指派" : "待补充人员")
      : "中心受理核定"

    const isForcedCenterSource = gates.forceCenterSources.includes(source)
    // 统一按解析出的目标责任单位（兼容属地街道/片区、委办局及景区职能部门）判断是否已开通快速办理
    const isOrgFastEnabled =
      resolvedOrg !== "manual" &&
      (gates.enabledFastLoopAreas.includes(orgText) ||
        (t.meta.hasSubArea !== false && gates.enabledFastLoopAreas.includes(spatialUnit)))

    if (hasFastWf && defaultPath === "小循环" && isOrgFastEnabled && !isForcedCenterSource && resolvedOrg !== "manual") {
      return {
        status: "MATCHED",
        path: "小循环",
        org: resolvedOrg,
        post: poolLabel,
        ruleId: std.id,
        ruleSummary: `确定性分流：事件「${type.minor}」快速办理 ∧ 责任单位「${orgText}」已开通快速办理 ∧ 允许来源 → 直派 ${orgText}`,
      }
    }

    const fallbackReason = !hasFastWf || defaultPath === "大循环"
      ? `事件「${type.minor}」设为仅中心受理`
      : isForcedCenterSource
        ? `来源「${source}」未开启直派`
        : !isOrgFastEnabled
          ? `目标责任单位「${orgText}」未开通快速办理，自动转为中心受理`
          : "需人工核定唯一责任单位"

    return {
      status: resolvedOrg === "manual" ? "UNMATCHED" : "MATCHED",
      path: "大循环",
      org: resolvedOrg,
      post: poolLabel,
      ruleId: std.id,
      ruleSummary: `${fallbackReason} → 进中心待受理（推荐承办：${orgText}）`,
    }
  }

  // 2. 兜底兼容存量例外规则表
  const hits: { r: Rule; score: number; matchedRef?: EventRef }[] = []
  for (const r of t.rules) {
    if (r.source !== source && r.source !== "不限来源") continue
    if (t.meta.hasSubArea !== false && !(r.area === "不限" || r.area === spatialUnit || r.area === t.meta.rootArea)) continue
    const em = ruleEventMatchPriority(r, type)
    if (!em.hit) continue
    const score = em.priority * 10 + (t.meta.hasSubArea === false ? 1 : areaPriority(r.area, t.meta.rootArea))
    hits.push({ r, score, matchedRef: em.matchedRef })
  }
  if (hits.length === 0) {
    return {
      status: "UNMATCHED", path: "大循环", org: "manual", post: "受理岗",
      ruleSummary: "未命中派发规则 → 进待受理池由人工研判指定责任单位",
    }
  }
  let best = -1
  let top: typeof hits = []
  for (const h of hits) {
    if (h.score > best) { best = h.score; top = [h] }
    else if (h.score === best) top.push(h)
  }
  if (top.length > 1) {
    return {
      status: "CONFLICT", path: "大循环", org: "manual", post: "受理岗",
      ruleSummary: `命中多条同优先级规则（${top.map(x => x.r.id).join("、")}），转待受理人工指定`,
    }
  }
  const { r, matchedRef } = top[0]
  const resolvedOrg = resolveRuleOrg(t, r.org, spatialUnit)
  const { post, postId } = resolvePost(t, resolvedOrg, type, spatialUnit)
  const orgText = resolvedOrg === "manual"
    ? "人工指定责任单位"
    : (t.orgs.find(o => o.id === resolvedOrg)?.name ?? "—")
  const evText = matchedRef ? eventLabel(matchedRef) : ruleEventsLabel(r)
  return {
    status: "MATCHED",
    path: r.path,
    org: resolvedOrg,
    post,
    postId,
    ruleId: r.id,
    ruleSummary: `命中规则：${r.source} × ${evText} × ${r.area} → 默认承办：${orgText}（${r.path === "小循环" ? "快速办理" : "中心受理派发"}）`,
  }
}

/** 岗位是否覆盖某事件（空或含 all 视为全部事件） */
export function postCoversEvent(p: Post, type?: { category: string; major: string; minor: string }): boolean {
  if (!type || p.events.length === 0) return true
  return p.events.some(e => eventMatch(e, type.category, type.major, type.minor))
}

/** 岗位是否覆盖某空间单元 */
export function postCoversArea(t: TenantState, p: Post, spatialUnit?: string): boolean {
  if (t.meta.hasSubArea === false) return true
  if (!spatialUnit || p.areas.length === 0) return true
  return p.areas.includes("不限") || p.areas.includes(t.meta.rootArea) || p.areas.includes(spatialUnit)
}

export interface ResolvedPostCandidate {
  postId: string
  postName: string
  roleId: string
  roleName: string
  tier: "exec" | "coord"
  coversEvent: boolean
  coversArea: boolean
  activeUserCount: number
  score: number
  matchReason: string
}

export interface PostResolutionResult {
  defaultPost?: ResolvedPostCandidate
  candidates: ResolvedPostCandidate[]
  mismatchWarning?: string
  crossAreaNotice?: string
}

function postEventScore(p: Post, type?: { category: string; major: string; minor: string }): { ok: boolean; score: number; label: string } {
  if (!type || p.events.length === 0) return { ok: true, score: 10, label: "负责全部事件" }
  let best = -1
  let label = ""
  for (const e of p.events) {
    if (!eventMatch(e, type.category, type.major, type.minor)) continue
    const s = e.level === "minor" ? 40 : e.level === "major" ? 25 : 10
    if (s > best) {
      best = s
      label = e.level === "minor" ? `专职小类「${e.value}」` : e.level === "major" ? `负责大类「${e.value}」` : "负责全部事件"
    }
  }
  return { ok: best >= 0, score: Math.max(0, best), label }
}

function postAreaScore(t: TenantState, p: Post, spatialUnit?: string): { ok: boolean; score: number } {
  if (t.meta.hasSubArea === false) return { ok: true, score: 15 }
  if (!spatialUnit || p.areas.length === 0) return { ok: true, score: 10 }
  if (p.areas.includes(spatialUnit)) return { ok: true, score: 20 }
  if (p.areas.includes(t.meta.rootArea) || p.areas.includes("不限")) return { ok: true, score: 10 }
  return { ok: false, score: 0 }
}

/**
 * 三级漏斗解析「责任单位 → 默认承接岗位与角色」：
 * 1) 筛选该单位下具备「现场处置执行」的一线作业岗，无一线岗时回退至「单位统筹/自核」岗；
 * 2) 校验岗位是否有启用账号，并对「事件范围 × 空间范围」打分（小类专岗 > 大类岗 > 通用全量岗）；
 * 3) 若该单位下所有岗位均不覆盖当前事件/空间，返回 mismatchWarning 供界面橙色防呆提示。
 */
export function resolveReceivingPosts(
  t: TenantState,
  orgId: string,
  type?: { category: string; major: string; minor: string },
  spatialUnit?: string,
): PostResolutionResult {
  if (!orgId || orgId === "manual") return { candidates: [] }
  const org = t.orgs.find(o => o.id === orgId)
  // 先取直属岗位；若该单位为片区/街道容器且作业岗位挂在唯一下属班组，则纳入直属下级岗位兜底
  let rawPosts = t.posts.filter(p => p.orgId === orgId)
  if (rawPosts.length === 0) {
    const childOrgIds = new Set(t.orgs.filter(o => o.parentId === orgId).map(o => o.id))
    rawPosts = t.posts.filter(p => childOrgIds.has(p.orgId))
  }

  const allScored: ResolvedPostCandidate[] = []
  for (const p of rawPosts) {
    const role = t.roles.find(r => r.id === p.roleId)
    if (!role) continue
    const isExec = role.actions.includes("dispose:execute")
    const isCoord =
      role.actions.includes("dispose:return_accept") ||
      role.actions.includes("verify:self_check") ||
      role.actions.includes("verify:apply_close")
    if (!isExec && !isCoord) continue
    const ev = postEventScore(p, type)
    const ar = postAreaScore(t, p, spatialUnit)
    const activeUsers = t.accounts.filter(a => a.postId === p.id && a.status === "启用").length
    const tierBonus = isExec ? 100 : 30
    const userBonus = activeUsers > 0 ? 15 : 0
    allScored.push({
      postId: p.id,
      postName: p.name,
      roleId: role.id,
      roleName: role.name,
      tier: isExec ? "exec" : "coord",
      coversEvent: ev.ok,
      coversArea: ar.ok,
      activeUserCount: activeUsers,
      score: tierBonus + userBonus + ev.score + ar.score,
      matchReason: ev.ok && ar.ok
        ? `${ev.label} · 空间匹配`
        : ev.ok
          ? `${ev.label} · 跨辖区承接`
          : ar.ok
            ? "事件类型未覆盖 · 空间匹配"
            : "职责范围未覆盖",
    })
  }

  allScored.sort((a, b) => b.score - a.score)
  const validCandidates = allScored.filter(c => c.coversEvent && c.coversArea)

  if (validCandidates.length > 0) {
    // 若同时存在一线处置岗与主管审核岗，默认优先展示一线处置岗候选（主管岗作为同单位可选兜底）
    const execValid = validCandidates.filter(c => c.tier === "exec")
    return {
      defaultPost: execValid[0] ?? validCandidates[0],
      candidates: validCandidates,
    }
  }

  // 事件类型覆盖但仅辖区不匹配：属于跨辖区人工改派，不报事件类型错误，保留承接岗并给出柔和跨辖区提示
  const eventValidCandidates = allScored.filter(c => c.coversEvent)
  if (eventValidCandidates.length > 0) {
    const execEventValid = eventValidCandidates.filter(c => c.tier === "exec")
    const chosen = execEventValid[0] ?? eventValidCandidates[0]
    const samplePost = rawPosts.find(p => p.id === chosen.postId)
    const areas = samplePost && samplePost.areas.length > 0 ? samplePost.areas.join("、") : "其他辖区"
    return {
      defaultPost: chosen,
      candidates: eventValidCandidates,
      crossAreaNotice: `跨辖区派发提示：本案位于「${spatialUnit ?? "当前辖区"}」，「${org?.name ?? "所选单位"} · ${chosen.postName}」默认负责「${areas}」，确认跨区改派请填写派发备注`,
    }
  }

  if (allScored.length > 0 && type) {
    const samplePost = rawPosts.find(p => p.id === allScored[0].postId)
    const scopeDesc = samplePost && samplePost.events.length > 0
      ? samplePost.events.map(eventLabel).join("、")
      : "特定范围"
    return {
      defaultPost: allScored[0],
      candidates: allScored,
      mismatchWarning: `「${org?.name ?? "所选单位"}」下属岗位（${allScored[0].postName}）仅负责「${scopeDesc}」，未覆盖当前「${type.minor}」，请核实责任单位或调整岗位配置。`,
    }
  }

  return {
    candidates: [],
    mismatchWarning: `「${org?.name ?? "所选单位"}」暂未配置可承接处置或调度的岗位，请核实责任单位。`,
  }
}

/** 组织 → 落到默认承接岗位 */
export function resolvePost(
  t: TenantState,
  orgId: string,
  type?: { category: string; major: string; minor: string },
  spatialUnit?: string,
): { post: string; postId?: string } {
  if (!orgId || orgId === "manual") return { post: "受理岗" }
  const res = resolveReceivingPosts(t, orgId, type, spatialUnit)
  if (res.defaultPost) return { post: res.defaultPost.postName, postId: res.defaultPost.postId }
  const fallback = t.posts.find(p => p.orgId === orgId)
  return { post: fallback?.name ?? "（该单位无可承接岗位）", postId: fallback?.id }
}

/** 组织树中单位子树（含自身）id 集合 */
export function orgSubtree(orgs: OrgNode[], orgId: string): Set<string> {
  const set = new Set<string>([orgId])
  let changed = true
  while (changed) {
    changed = false
    for (const o of orgs) {
      if (o.parentId && set.has(o.parentId) && !set.has(o.id)) { set.add(o.id); changed = true }
    }
  }
  return set
}

/** 岗位是否可认领处置（dispose:execute） */
export function postCanExecute(t: TenantState, postId: string): boolean {
  const p = t.posts.find(x => x.id === postId)
  if (!p) return false
  return t.roles.find(r => r.id === p.roleId)?.actions.includes("dispose:execute") ?? false
}

/** 供规则体检展示：所有启用事件小类 × 空间单元枚举 */
export function enumDestScenarios(t: TenantState): { source: string; type: { category: string; major: string; minor: string }; area: string }[] {
  const sources = Array.from(new Set(["摄像头识别", ...t.rules.map(r => r.source)]))
  const areas = Array.from(new Set([t.meta.rootArea, ...t.posts.flatMap(p => p.areas), "不限"]))
    .filter(a => a !== "不限" || t.rules.some(r => r.area === "不限"))
  const types = t.stds
    .filter(s => s.status === "启用")
    .map(s => ({ category: s.major, major: s.major, minor: s.minor }))
  const out: { source: string; type: { category: string; major: string; minor: string }; area: string }[] = []
  for (const source of sources)
    for (const type of types)
      for (const area of areas)
        out.push({ source, type, area })
  return out
}

// V2.0 派发规则演算：来源 × 事件(小类 > 大类 > 全部事件) × 空间(具体街道/片区 > 全区域 > 不限)
// 支持单条规则多选大类/小类（Rule.events），并支持 org = "auto_spatial"（按事件空间自动匹配属地街道/片区）。
import type { EventRef, MatchResult, OrgNode, Post, Rule, TenantState } from "./types"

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

/** 规则默认承办单位展示文案 */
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
  const hits: { r: Rule; score: number; matchedRef?: EventRef }[] = []
  for (const r of t.rules) {
    if (r.source !== source && r.source !== "不限来源") continue
    if (!(r.area === "不限" || r.area === spatialUnit || r.area === t.meta.rootArea)) continue
    const em = ruleEventMatchPriority(r, type)
    if (!em.hit) continue
    const score = em.priority * 10 + areaPriority(r.area, t.meta.rootArea)
    hits.push({ r, score, matchedRef: em.matchedRef })
  }
  if (hits.length === 0) {
    return {
      status: "UNMATCHED", path: "大循环", org: "manual", post: "受理岗",
      ruleSummary: "未命中派发规则 → 进待受理池由人工研判指定承办单位",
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
    ? "人工指定承办单位"
    : (t.orgs.find(o => o.id === resolvedOrg)?.name ?? "—")
  const evText = matchedRef ? eventLabel(matchedRef) : ruleEventsLabel(r)
  return {
    status: "MATCHED",
    path: r.path,
    org: resolvedOrg,
    post,
    postId,
    ruleId: r.id,
    ruleSummary: `命中规则：${r.source} × ${evText} × ${r.area} → 默认承办：${orgText}（${r.path === "小循环" ? "属地直派闭环" : "中心受理派发"}）`,
  }
}

/** 岗位是否覆盖某事件（空或含 all 视为全部事件） */
export function postCoversEvent(p: Post, type?: { category: string; major: string; minor: string }): boolean {
  if (!type || p.events.length === 0) return true
  return p.events.some(e => eventMatch(e, type.category, type.major, type.minor))
}

/** 岗位是否覆盖某空间单元 */
export function postCoversArea(t: TenantState, p: Post, spatialUnit?: string): boolean {
  if (!spatialUnit || p.areas.length === 0) return true
  return p.areas.includes("不限") || p.areas.includes(t.meta.rootArea) || p.areas.includes(spatialUnit)
}

/** 组织 → 落到岗位：优先匹配事件+空间均覆盖且含 dispose:execute 权限的岗位 */
export function resolvePost(
  t: TenantState,
  orgId: string,
  type?: { category: string; major: string; minor: string },
  spatialUnit?: string,
): { post: string; postId?: string } {
  if (!orgId || orgId === "manual") return { post: "受理岗" }
  const posts = t.posts.filter(p => p.orgId === orgId)
  const execPosts = posts.filter(p => t.roles.find(r => r.id === p.roleId)?.actions.includes("dispose:execute"))
  const exact = execPosts.find(p => postCoversEvent(p, type) && postCoversArea(t, p, spatialUnit))
  if (exact) return { post: exact.name, postId: exact.id }
  if (execPosts[0]) return { post: execPosts[0].name, postId: execPosts[0].id }
  return { post: posts[0]?.name ?? "（该单位无可处置岗位）" }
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

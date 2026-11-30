// V2.0 派发规则演算：来源 × 事件(小类>大类>分类>不限) × 空间(具体街道/片区>全区域>不限)
// 供「派发规则-去向」「全量识别判有效」「中心登记」三处共用，保证演算口径唯一。
import type { EventRef, MatchResult, OrgNode, Post, Rule, TenantState } from "./types"

/** 事件引用匹配优先级：小类 3 > 大类 2 > 分类 1 > 不限 0；none 不参与命中 */
function eventPriority(e: EventRef): number {
  if (e.level === "minor") return 3
  if (e.level === "major") return 2
  if (e.level === "category") return 1
  return 0
}

/** 规则事件维度是否命中：不限(level all)通配 */
export function eventMatch(rule: EventRef, category: string, major: string, minor: string): boolean {
  if (rule.level === "all") return true
  if (rule.level === "category") return rule.value === category
  if (rule.level === "major") return rule.value === major
  if (rule.level === "minor") return rule.value === minor
  return false // none：仅表示"不限定事件"，不作为可命中条件
}

/** 空间匹配优先级：具体街道/片区 2 > 根区域（全区/全山） 1 > 不限 0 */
function areaPriority(area: string, rootArea: string): number {
  if (area === "不限") return 0
  if (area === rootArea) return 1
  return 2
}

/** 事件引用展示文案 */
export function eventLabel(e: EventRef): string {
  if (e.level === "all") return "不限"
  if (e.level === "none") return "—"
  return e.value
}

/**
 * 演算一条事件的派发去向。
 * - 命中唯一最高优先级规则 → MATCHED
 * - 同优先级多条规则同时命中（条件完全相同重复） → CONFLICT（转人工派发，落受理岗）
 * - 无规则命中 → UNMATCHED（默认走大循环待人工派发，落受理岗）
 */
export function matchDispatchRule(
  t: TenantState,
  source: string,
  type: { category: string; major: string; minor: string },
  spatialUnit: string,
): MatchResult {
  const enabled = t.rules // 规则即启用集（停用规则从 rules 中移除）
  const hits = enabled.filter(
    r => r.source === source
      && eventMatch(r.event, type.category, type.major, type.minor)
      && (r.area === "不限" || r.area === spatialUnit || r.area === t.meta.rootArea),
  )
  if (hits.length === 0) {
    return {
      status: "UNMATCHED", path: "大循环", org: "manual", post: "受理岗",
      ruleSummary: "未命中规则，默认大循环 · 待人工派发",
    }
  }
  // 取事件×空间综合优先级最高的一组
  let best = -1
  let top: Rule[] = []
  for (const r of hits) {
    const p = eventPriority(r.event) * 10 + areaPriority(r.area, t.meta.rootArea)
    if (p > best) { best = p; top = [r] }
    else if (p === best) top.push(r)
  }
  if (top.length > 1) {
    return {
      status: "CONFLICT", path: "大循环", org: "manual", post: "受理岗",
      ruleSummary: `规则重复（${top.map(r => r.id).join("、")}），转人工派发`,
    }
  }
  const r = top[0]
  const { post, postId } = resolvePost(t, r.org)
  return {
    status: "MATCHED", path: r.path, org: r.org, post, postId, ruleId: r.id,
    ruleSummary: `命中规则：${r.source} × ${eventLabel(r.event)} × ${r.area} → ${r.path}`,
  }
}

/** 组织 → 落到岗位：取该组织下第一个含 dispose:execute 权限的启用岗位；无则回落"待岗位认领（缺权限岗位）" */
export function resolvePost(t: TenantState, orgId: string): { post: string; postId?: string } {
  if (orgId === "manual") return { post: "受理岗" }
  const posts = t.posts.filter(p => p.orgId === orgId)
  const ok = posts.find(p => {
    const role = t.roles.find(r => r.id === p.roleId)
    return role?.actions.includes("dispose:execute")
  })
  if (ok) return { post: ok.name, postId: ok.id }
  return { post: posts[0]?.name ?? "（该单位无可认领岗位）" }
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

/** 供去向页演算展示：所有启用事件小类 × 空间单元枚举 */
export function enumDestScenarios(t: TenantState): { source: string; type: { category: string; major: string; minor: string }; area: string }[] {
  const sources = Array.from(new Set(["摄像头识别", ...t.rules.map(r => r.source)]))
  const areas = Array.from(new Set([t.meta.rootArea, ...t.posts.flatMap(p => p.areas), "不限"]))
    .filter(a => a !== "不限" || t.rules.some(r => r.area === "不限"))
  const types: { category: string; major: string; minor: string }[] = t.stds
    .filter(s => s.status === "启用")
    .map(s => ({ category: s.category, major: s.major, minor: s.minor }))
  const out: { source: string; type: { category: string; major: string; minor: string }; area: string }[] = []
  for (const source of sources)
    for (const type of types)
      for (const area of areas)
        out.push({ source, type, area })
  return out
}

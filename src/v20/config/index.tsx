import React, { useMemo, useState } from "react"
import { useV20, refCheck } from "../store"
import { ACTION_DEFS, FIELD_LOCKED_ACTIONS, spatialTierOf } from "../types"
import type {
  ActionCode,
  AppModuleId,
  ClaimRow,
  ConfigPageId,
  CustomerRec,
  EventRef,
  LiveTabId,
  LoopPath,
  MenuId,
  OrgNode,
  OrgType,
  RoleDef,
  SlaRow,
  SpatialTier,
  StatTabId,
  StdRow,
  TenantState,
  TenantTemplate,
  WorkflowInitPreset,
  WorkflowProfile,
} from "../types"
import {
  enumDestScenarios,
  eventLabel,
  getRoutingGates,
  getWorkflowProfiles,
  matchDispatchRule,
  orgSubtree,
  resolveAccountAreas,
  resolveAccountEvents,
  resolveAccountRole,
  resolveDynamicUnitPool,
  resolveRuleOrg,
  resolveStdRouting,
  ruleEventsLabel,
  ruleEventsOf,
  ruleOrgDisplay,
  visibleActionCodesForTenant,
} from "../matching"
import { S, Chip, ConfirmModal, Drawer, Switch } from "../../modules/gc/engine"

/* ───────────────────────── 通用工具与标签 ───────────────────────── */

let uid = 1000
const nid = () => `cf-${Date.now().toString(36)}-${uid++}`

const ORG_TYPE_BY_TPL: Record<TenantTemplate, OrgType[]> = {
  city: ["区", "街道", "委办局", "社区", "科室"],
  scenic: ["运营中心", "游览片区", "专业部门", "一线班组"],
  light: ["区", "直属单位"],
}

const SOURCE_OPTIONS = ["摄像头识别", "群众上报", "消防上报", "监督员上报", "专项点位", "片区日常巡检", "游客投诉上报"]
const sourceOptionsForTenant = (t: TenantState) =>
  spatialTierOf(t.meta) === "flat"
    ? SOURCE_OPTIONS
    : SOURCE_OPTIONS.filter((s) => s !== "游客投诉上报")

function templateLabel(x: TenantTemplate) {
  return x === "city" ? "城市治理" : x === "scenic" ? "智慧景区" : "轻量直派"
}

function fmtEventRefs(refs: EventRef[]): string {
  if (!refs || refs.length === 0) return "全部事件"
  if (refs.some((e) => e.level === "all" || e.level === "none")) return "全部事件"
  return refs.map((e) => eventLabel(e)).join("、")
}

function chipOf(text: string, fg: string, bg: string, border?: string) {
  return (
    <span
      style={{
        display: "inline-flex",
        alignItems: "center",
        padding: "2px 8px",
        borderRadius: "999px",
        fontSize: "11px",
        fontWeight: 600,
        backgroundColor: bg,
        color: fg,
        border: border ? `1px solid ${border}` : "none",
        whiteSpace: "nowrap",
      }}
    >
      {text}
    </span>
  )
}

const TYPE_CHIP = { fg: "var(--muted-foreground)", bg: "rgba(110,129,151,0.14)" }

function orgTypeChip(type: OrgType) {
  if (type === "区" || type === "运营中心") return chipOf(type, "var(--primary)", "rgba(50,109,255,0.12)")
  if (type === "街道" || type === "游览片区") return chipOf(type, "var(--ai-deep, #0B9289)", "rgba(36,214,210,0.14)")
  if (type === "委办局" || type === "专业部门") return chipOf(type, "var(--purple)", "rgba(117,104,216,0.13)")
  if (type === "社区" || type === "一线班组") return chipOf(type, "var(--green)", "rgba(53,185,133,0.13)")
  return chipOf(type, TYPE_CHIP.fg, TYPE_CHIP.bg)
}

function platformBadge(p: "Web" | "App" | "双端") {
  if (p === "App") return chipOf("App端", "#0B9289", "rgba(36,214,210,0.14)")
  if (p === "双端") return chipOf("Web+App", "var(--purple)", "rgba(117,104,216,0.13)")
  return chipOf("Web端", "var(--primary)", "rgba(50,109,255,0.11)")
}

function CfgSelect(p: React.SelectHTMLAttributes<HTMLSelectElement>) {
  const { style, children, ...rest } = p
  return (
    <div style={{ position: "relative", display: "flex", alignItems: "center", width: "100%", flex: style?.flex }}>
      <select
        {...rest}
        style={{
          ...S.input,
          backgroundColor: "var(--control-bg)",
          border: "1px solid var(--border-strong)",
          paddingRight: 28,
          appearance: "none",
          WebkitAppearance: "none",
          cursor: rest.disabled ? "not-allowed" : "pointer",
          ...style,
        }}
      >
        {children}
      </select>
      <svg
        width="12"
        height="12"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
        style={{ position: "absolute", right: 9, pointerEvents: "none", color: "var(--muted-foreground)", opacity: 0.75 }}
      >
        <path d="M6 9l6 6 6-6" />
      </svg>
    </div>
  )
}

function Field({ label, hint, err, children }: { label: string; hint?: string; err?: string; children: React.ReactNode }) {
  return (
    <div>
      <label style={S.fieldLabel}>
        <span style={{ fontWeight: 600, color: "var(--foreground)" }}>{label}</span>
        {hint ? <span style={{ color: "var(--muted-foreground)", fontWeight: 400 }}> · {hint}</span> : ""}
      </label>
      {children}
      {err ? <div style={{ fontSize: "11px", color: "var(--red)", marginTop: "4px" }}>{err}</div> : null}
    </div>
  )
}

function GuardLink({ check, onGuarded, children }: { check: { ok: boolean; reason?: string }; onGuarded: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      disabled={!check.ok}
      title={check.reason ?? ""}
      onClick={check.ok ? onGuarded : undefined}
      style={{ ...S.btnLinkDanger, ...(check.ok ? {} : { opacity: 0.45, cursor: "not-allowed" }) }}
    >
      {children}
    </button>
  )
}

function GuardDangerBtn({ check, onGuarded, children }: { check: { ok: boolean; reason?: string }; onGuarded: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      disabled={!check.ok}
      title={check.reason ?? ""}
      onClick={check.ok ? onGuarded : undefined}
      style={{
        height: "30px",
        padding: "0 12px",
        fontSize: "12px",
        fontWeight: 500,
        borderRadius: "6px",
        border: "1px solid rgba(228,94,88,0.38)",
        backgroundColor: "rgba(228,94,88,0.07)",
        color: "var(--red)",
        cursor: check.ok ? "pointer" : "not-allowed",
        opacity: check.ok ? 1 : 0.42,
        whiteSpace: "nowrap",
      }}
    >
      {children}
    </button>
  )
}

function FormStack({ children }: { children: React.ReactNode }) {
  return <div style={{ display: "flex", flexDirection: "column", gap: "14px" }}>{children}</div>
}

/* ───────────────────────── 全平台统一组件：事件「大类 → 小类」多选器 & 空间多选器 ───────────────────────── */

/** 将任意 EventRef[] 展开为已选小类集合（便于树形多选交互） */
function expandRefsToMinors(t: TenantState, refs: EventRef[]): { isAll: boolean; minors: string[] } {
  const enabledStds = t.stds.filter((s) => s.status === "启用")
  if (refs.some((e) => e.level === "all" || e.level === "none")) {
    return { isAll: true, minors: enabledStds.map((s) => s.minor) }
  }
  const set = new Set<string>()
  for (const e of refs) {
    if (e.level === "minor") set.add(e.value)
    else if (e.level === "major" || e.level === "category") {
      enabledStds.filter((s) => s.major === e.value || s.category === e.value).forEach((s) => set.add(s.minor))
    }
  }
  return { isAll: false, minors: Array.from(set) }
}

/** 将已选小类集合压缩回紧凑 EventRef[]（若某大类下全部小类均被选且无冲突锁定项，可折叠为 major 或保持精准 minor） */
function minorsToEventRefs(isAll: boolean, minors: string[]): EventRef[] {
  if (isAll) return [{ level: "all" }]
  return minors.map((m) => ({ level: "minor", value: m }))
}

function EventTreeMultiPicker({
  t,
  isAll,
  selectedMinors,
  allowAll,
  occupiedMap,
  onChange,
}: {
  t: TenantState
  isAll: boolean
  selectedMinors: string[]
  allowAll?: boolean
  /** 小类名 -> 已被哪条规则/时限占用的说明（置灰防冲突） */
  occupiedMap?: Map<string, string>
  onChange: (nextAll: boolean, nextMinors: string[]) => void
}) {
  const enabledStds = useMemo(() => t.stds.filter((s) => s.status === "启用"), [t.stds])
  const groups = useMemo(() => {
    const map = new Map<string, StdRow[]>()
    for (const s of enabledStds) {
      const list = map.get(s.major) ?? []
      list.push(s)
      map.set(s.major, list)
    }
    return Array.from(map.entries())
  }, [enabledStds])

  const toggleMinor = (minor: string) => {
    if (occupiedMap?.has(minor)) return
    const next = selectedMinors.includes(minor)
      ? selectedMinors.filter((x) => x !== minor)
      : [...selectedMinors, minor]
    onChange(false, next)
  }

  const toggleMajor = (rows: StdRow[]) => {
    const freeMinors = rows.map((r) => r.minor).filter((m) => !occupiedMap?.has(m))
    if (freeMinors.length === 0) return
    const allChecked = freeMinors.every((m) => selectedMinors.includes(m))
    const next = allChecked
      ? selectedMinors.filter((m) => !freeMinors.includes(m))
      : Array.from(new Set([...selectedMinors, ...freeMinors]))
    onChange(false, next)
  }

  return (
    <div
      style={{
        border: "1px solid var(--border)",
        borderRadius: "9px",
        backgroundColor: "var(--card-2)",
        padding: "10px",
        display: "flex",
        flexDirection: "column",
        gap: "8px",
      }}
    >
      {allowAll && (
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            paddingBottom: "8px",
            borderBottom: "1px dashed var(--border)",
          }}
        >
          <label style={{ display: "inline-flex", alignItems: "center", gap: "7px", fontSize: "12px", fontWeight: 700, cursor: "pointer", color: "var(--foreground)" }}>
            <input
              type="checkbox"
              checked={isAll}
              onChange={(e) => onChange(e.target.checked, e.target.checked ? enabledStds.map((s) => s.minor) : [])}
            />
            <span>全部事件（不限大类/小类）</span>
          </label>
          <span style={{ fontSize: "11px", color: "var(--muted-foreground)" }}>
            {isAll ? "通配全部启用标准" : `已选 ${selectedMinors.length} 个小类`}
          </span>
        </div>
      )}

      {!isAll && (
        <div style={{ display: "flex", flexDirection: "column", gap: "8px", maxHeight: "230px", overflowY: "auto", paddingRight: "2px" }}>
          {groups.map(([major, rows]) => {
            const freeMinors = rows.map((r) => r.minor).filter((m) => !occupiedMap?.has(m))
            const checkedCount = rows.filter((r) => selectedMinors.includes(r.minor)).length
            const allFreeChecked = freeMinors.length > 0 && freeMinors.every((m) => selectedMinors.includes(m))
            return (
              <div
                key={major}
                style={{
                  borderRadius: "8px",
                  border: "1px solid var(--border)",
                  backgroundColor: "var(--control-bg)",
                  padding: "8px 10px",
                }}
              >
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "6px" }}>
                  <label
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: "6px",
                      fontSize: "12px",
                      fontWeight: 700,
                      color: "var(--foreground)",
                      cursor: freeMinors.length > 0 ? "pointer" : "not-allowed",
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={allFreeChecked}
                      disabled={freeMinors.length === 0}
                      onChange={() => toggleMajor(rows)}
                    />
                    <span>大类：{major}</span>
                  </label>
                  <span style={{ fontSize: "10.5px", color: "var(--muted-foreground)" }}>
                    {checkedCount}/{rows.length} 小类
                  </span>
                </div>
                <div style={{ display: "flex", flexWrap: "wrap", gap: "6px" }}>
                  {rows.map((r) => {
                    const occ = occupiedMap?.get(r.minor)
                    const checked = !occ && selectedMinors.includes(r.minor)
                    return (
                      <label
                        key={r.id}
                        title={occ ? `不可重复勾选：${occ}` : r.criteria}
                        style={{
                          display: "inline-flex",
                          alignItems: "center",
                          gap: "5px",
                          padding: "4px 9px",
                          borderRadius: "6px",
                          fontSize: "11.5px",
                          cursor: occ ? "not-allowed" : "pointer",
                          border: checked
                            ? "1px solid var(--primary)"
                            : "1px solid var(--border)",
                          backgroundColor: occ
                            ? "rgba(110,129,151,0.08)"
                            : checked
                              ? "rgba(50,109,255,0.11)"
                              : "transparent",
                          color: occ ? "var(--muted-foreground)" : checked ? "var(--primary)" : "var(--foreground)",
                          fontWeight: checked ? 600 : 400,
                          opacity: occ ? 0.68 : 1,
                        }}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          disabled={!!occ}
                          onChange={() => toggleMinor(r.minor)}
                          style={{ margin: 0 }}
                        />
                        <span>{r.minor}</span>
                        {occ && (
                          <span style={{ fontSize: "10px", color: "var(--amber)", marginLeft: "2px" }}>
                            ({occ})
                          </span>
                        )}
                      </label>
                    )
                  })}
                </div>
              </div>
            )
          })}
          {groups.length === 0 && (
            <div style={{ fontSize: "12px", color: "var(--muted-foreground)", padding: "8px", textAlign: "center" }}>
              暂无启用中的事件标准
            </div>
          )}
        </div>
      )}
    </div>
  )
}

function tenantSpatialOptions(t: TenantState): string[] {
  if (t.meta.hasSubArea === false) return [t.meta.rootArea]
  const subUnits = t.orgs
    .filter((o) => o.type === "街道" || o.type === "游览片区" || o.type === "社区")
    .map((o) => o.name)
  return Array.from(new Set([t.meta.rootArea, ...subUnits]))
}

function SpatialMultiPicker({
  t,
  selected,
  onChange,
}: {
  t: TenantState
  selected: string[]
  onChange: (next: string[]) => void
}) {
  const options = useMemo(() => tenantSpatialOptions(t), [t])
  const root = t.meta.rootArea
  if (t.meta.hasSubArea === false) {
    return (
      <div
        style={{
          border: "1px solid var(--border)",
          borderRadius: "9px",
          backgroundColor: "var(--card-2)",
          padding: "10px 12px",
          fontSize: "12px",
          color: "var(--muted-foreground)",
        }}
      >
        <strong style={{ color: "var(--foreground)" }}>全域通用：{root}</strong>
        <span style={{ marginLeft: 8 }}>（当前租户未划分地理片区，岗位职责直接按「所属部门 + 负责事件」分工）</span>
      </div>
    )
  }
  const isRootChecked = selected.includes(root)
  const subOptions = options.filter((x) => x !== root)

  const toggleRoot = (checked: boolean) => {
    onChange(checked ? [root] : subOptions.slice(0, 1))
  }

  const toggleSub = (area: string) => {
    const clean = selected.filter((x) => x !== root)
    const next = clean.includes(area) ? clean.filter((x) => x !== area) : [...clean, area]
    onChange(next)
  }

  return (
    <div
      style={{
        border: "1px solid var(--border)",
        borderRadius: "9px",
        backgroundColor: "var(--card-2)",
        padding: "10px",
        display: "flex",
        flexDirection: "column",
        gap: "8px",
      }}
    >
      <label style={{ display: "inline-flex", alignItems: "center", gap: "7px", fontSize: "12px", fontWeight: 700, cursor: "pointer", color: "var(--foreground)" }}>
        <input type="checkbox" checked={isRootChecked} onChange={(e) => toggleRoot(e.target.checked)} />
        <span>全域范围：{root}（覆盖本租户全部街道/片区）</span>
      </label>
      {!isRootChecked && subOptions.length > 0 && (
        <div style={{ display: "flex", flexWrap: "wrap", gap: "6px", paddingTop: "6px", borderTop: "1px dashed var(--border)" }}>
          {subOptions.map((area) => {
            const on = selected.includes(area)
            return (
              <label
                key={area}
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "5px",
                  padding: "4px 10px",
                  borderRadius: "6px",
                  fontSize: "12px",
                  cursor: "pointer",
                  border: on ? "1px solid var(--primary)" : "1px solid var(--border)",
                  backgroundColor: on ? "rgba(50,109,255,0.11)" : "var(--control-bg)",
                  color: on ? "var(--primary)" : "var(--foreground)",
                  fontWeight: on ? 600 : 400,
                }}
              >
                <input type="checkbox" checked={on} onChange={() => toggleSub(area)} style={{ margin: 0 }} />
                <span>{area}</span>
              </label>
            )
          })}
        </div>
      )}
    </div>
  )
}

/* ───────────────────────── 侧栏导航（通高一体式，移除令人困惑的独立「派发去向演算」菜单） ───────────────────────── */

type NavItem = { k: string; label: string; count?: number }
type NavGroup = { title: string; items: NavItem[] }

function NavBtn({ label, count, active, onClick }: { label: string; count?: number; active: boolean; onClick: () => void }) {
  const [hover, setHover] = useState(false)
  return (
    <button
      type="button"
      onClick={onClick}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        width: "100%",
        textAlign: "left",
        cursor: "pointer",
        userSelect: "none",
        padding: "8px 11px",
        borderRadius: "8px",
        fontSize: "12.5px",
        fontWeight: active ? 700 : 500,
        background: active ? "var(--sidebar-active-bg, rgba(50,109,255,0.11))" : hover ? "var(--card-2)" : "transparent",
        border: active ? "1px solid rgba(50,109,255,0.28)" : "1px solid transparent",
        color: active ? "var(--primary)" : "var(--foreground)",
      }}
    >
      <span>{label}</span>
      {count !== undefined && (
        <span
          style={{
            fontSize: "10.5px",
            fontWeight: 600,
            padding: "0 6px",
            borderRadius: "999px",
            backgroundColor: active ? "rgba(50,109,255,0.16)" : "var(--card-2)",
            color: active ? "var(--primary)" : "var(--muted-foreground)",
          }}
        >
          {count}
        </span>
      )}
    </button>
  )
}

function Sidebar({ menu, onNav, groups }: { menu: string; onNav: (k: string) => void; groups: NavGroup[] }) {
  const { s, t, act } = useV20()
  const isSuper = s.currentTenantId === "seetime"
  return (
    <aside
      aria-label="治理配置模块导航"
      style={{
        width: "244px",
        minWidth: "244px",
        height: "100%",
        borderRight: "1px solid var(--border)",
        backgroundColor: "var(--sidebar-bg)",
        padding: "14px 12px",
        display: "flex",
        flexDirection: "column",
        gap: "4px",
        overflowY: "auto",
      }}
    >
      <div style={{ padding: "2px 8px 12px", borderBottom: "1px solid var(--border)", marginBottom: "6px" }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "6px" }}>
          <span style={{ fontSize: "14px", fontWeight: 800, color: "var(--foreground)" }}>
            {isSuper ? "平台超管配置" : "治理配置"}
          </span>
          {isSuper
            ? chipOf("SaaS 超管", "#7C3AED", "rgba(124,58,237,0.13)")
            : chipOf(templateLabel(t.meta.template), "var(--primary)", "rgba(50,109,255,0.12)")}
        </div>
        <div style={{ fontSize: "11px", color: "var(--muted-foreground)", marginTop: "4px", lineHeight: 1.5 }}>
          {t.meta.name}
        </div>
      </div>

      {groups.map((g) => (
        <div key={g.title} style={{ marginBottom: "8px" }}>
          <div style={{ fontSize: "10.5px", color: "var(--muted-foreground)", fontWeight: 700, letterSpacing: "0.05em", padding: "4px 8px 5px" }}>
            {g.title}
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: "2px" }}>
            {g.items.map((it) => (
              <NavBtn key={it.k} label={it.label} count={it.count} active={menu === it.k} onClick={() => onNav(it.k)} />
            ))}
          </div>
        </div>
      ))}

      <div
        style={{
          marginTop: "auto",
          display: "flex",
          flexDirection: "column",
          gap: "8px",
        }}
      >
        <button
          type="button"
          onClick={() => {
            if (isSuper) {
              const firstActive = (s.tenants["seetime"]?.customers ?? []).find((c) => c.status !== "停用")?.id ?? "dc"
              act.switchTenant(firstActive)
            } else {
              act.switchTenant("seetime")
            }
          }}
          style={{
            width: "100%",
            padding: "8px 10px",
            borderRadius: "8px",
            border: "1px solid rgba(124,58,237,0.32)",
            backgroundColor: "rgba(124,58,237,0.07)",
            color: "#7C3AED",
            fontSize: "11.5px",
            fontWeight: 700,
            cursor: "pointer",
            textAlign: "center",
          }}
        >
          {isSuper ? "← 返回客户侧治理配置" : "⇄ 演示切至：客户管理"}
        </button>
      </div>
    </aside>
  )
}

function OrgSectionHeader({ active, onNav }: { active: "org" | "post" | "role" | "account"; onNav: (k: string) => void }) {
  const { t } = useV20()
  const tabs: { k: "org" | "role" | "account"; label: string; n: number }[] = [
    { k: "org", label: "组织与空间", n: t.orgs.length },
    { k: "role", label: "角色权限", n: t.roles.length },
    { k: "account", label: "人员账号", n: t.accounts.length },
  ]
  return (
    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "12px", flexWrap: "wrap", marginBottom: "12px" }}>
      <div>
        <div style={{ fontSize: "16px", fontWeight: 800, color: "var(--foreground)" }}>组织机构与权限台账</div>
        <div style={{ fontSize: "11.5px", color: "var(--muted-foreground)", marginTop: "2px" }}>
          零冲击兼容既有「组织 — 角色 — 账号」体系 · 单位动态认领池按所属组织树与角色权限实时计算
        </div>
      </div>
      <div
        style={{
          display: "inline-flex",
          alignItems: "center",
          gap: "3px",
          padding: "3px",
          borderRadius: "10px",
          backgroundColor: "var(--card-2)",
          border: "1px solid var(--border)",
        }}
      >
        {tabs.map((tb) => {
          const on = active === tb.k
          return (
            <button
              key={tb.k}
              type="button"
              onClick={() => onNav(tb.k)}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "5px",
                padding: "5px 12px",
                borderRadius: "7px",
                border: "none",
                cursor: "pointer",
                fontSize: "12px",
                fontWeight: on ? 700 : 500,
                backgroundColor: on ? "var(--primary)" : "transparent",
                color: on ? "#FFFFFF" : "var(--muted-foreground)",
                boxShadow: on ? "0 2px 8px rgba(50,109,255,0.28)" : "none",
              }}
            >
              <span>{tb.label}</span>
              <span
                style={{
                  fontSize: "10px",
                  padding: "0 5px",
                  borderRadius: "999px",
                  backgroundColor: on ? "rgba(255,255,255,0.22)" : "rgba(110,129,151,0.14)",
                  color: on ? "#FFFFFF" : "var(--muted-foreground)",
                }}
              >
                {tb.n}
              </span>
            </button>
          )
        })}
      </div>
    </div>
  )
}

/* ───────────────────────── 1. 组织 ───────────────────────── */

function OrgTreeRow({
  node,
  depth,
  selected,
  expanded,
  visibleIds,
  onSelect,
  onToggle,
}: {
  node: OrgNode
  depth: number
  selected: string | null
  expanded: Set<string>
  visibleIds: Set<string> | null
  onSelect: (id: string) => void
  onToggle: (id: string) => void
}) {
  const { t } = useV20()
  if (visibleIds && !visibleIds.has(node.id)) return null
  const children = t.orgs.filter((x) => x.parentId === node.id).sort((a, b) => a.name.localeCompare(b.name))
  const hasKids = children.length > 0
  const open = visibleIds ? true : expanded.has(node.id)
  const isSel = selected === node.id
  return (
    <div>
      <div
        onClick={() => onSelect(node.id)}
        style={{
          display: "flex",
          alignItems: "center",
          gap: "7px",
          cursor: "pointer",
          userSelect: "none",
          padding: "7px 9px",
          borderRadius: "8px",
          background: isSel ? "rgba(50,109,255,0.11)" : "transparent",
          border: isSel ? "1px solid rgba(50,109,255,0.25)" : "1px solid transparent",
          color: isSel ? "var(--primary)" : "var(--foreground)",
        }}
      >
        {hasKids ? (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation()
              onToggle(node.id)
            }}
            style={{
              width: "18px",
              height: "18px",
              padding: 0,
              border: "none",
              background: "transparent",
              flex: "none",
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
              color: isSel ? "var(--primary)" : "var(--muted-foreground)",
              cursor: "pointer",
            }}
            aria-label={open ? "收起下级" : "展开下级"}
          >
            <svg
              width="12"
              height="12"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeLinejoin="round"
              style={{ transform: open ? "rotate(90deg)" : "rotate(0deg)", transition: "transform 0.16s ease" }}
            >
              <path d="M9 6l6 6-6 6" />
            </svg>
          </button>
        ) : (
          <span style={{ width: "18px", height: "18px", flex: "none", display: "inline-flex", alignItems: "center", justifyContent: "center" }}>
            <span style={{ width: 4, height: 4, borderRadius: "50%", backgroundColor: "var(--border-strong)" }} />
          </span>
        )}
        <span
          title={node.name}
          style={{
            flex: 1,
            minWidth: 0,
            fontSize: "12.5px",
            fontWeight: isSel ? 700 : 500,
            overflow: "hidden",
            textOverflow: "ellipsis",
            whiteSpace: "nowrap",
          }}
        >
          {node.name}
        </span>
        {hasKids && <span style={{ fontSize: "10.5px", color: "var(--muted-foreground)", flexShrink: 0 }}>({children.length})</span>}
        <span style={{ flexShrink: 0 }}>{orgTypeChip(node.type)}</span>
      </div>
      {hasKids && open ? (
        <div
          style={{
            marginLeft: "17px",
            paddingLeft: "8px",
            marginTop: "2px",
            borderLeft: "1.5px solid var(--border)",
            display: "flex",
            flexDirection: "column",
            gap: "2px",
          }}
        >
          {children.map((c) => (
            <OrgTreeRow
              key={c.id}
              node={c}
              depth={depth + 1}
              selected={selected}
              expanded={expanded}
              visibleIds={visibleIds}
              onSelect={onSelect}
              onToggle={onToggle}
            />
          ))}
        </div>
      ) : null}
    </div>
  )
}

function OrgDrawer({ mode, parentId, id, onClose }: { mode: "add" | "edit"; parentId: string | null; id?: string; onClose: () => void }) {
  const { t, act } = useV20()
  const editing = mode === "edit" && id ? t.orgs.find((o) => o.id === id) ?? null : null
  const [name, setName] = useState(editing?.name ?? "")
  const [type, setType] = useState<OrgType>(editing?.type ?? ORG_TYPE_BY_TPL[t.meta.template][0])
  const [parent, setParent] = useState<string>(mode === "add" ? (parentId ?? "") : editing?.parentId ?? "")
  const [err, setErr] = useState("")
  const isRootAdd = mode === "add" && parentId === null
  const candidates = t.orgs.filter((o) => o.id !== id && !(editing && orgSubtree(t.orgs, editing.id).has(o.id) && o.id !== editing.id))
  const save = () => {
    if (!name.trim()) {
      setErr("请填写组织名称")
      return
    }
    act.editConfig((tt) => {
      if (mode === "edit" && editing) {
        const org = tt.orgs.find((o) => o.id === editing.id)
        if (org) {
          org.name = name.trim()
          org.type = type
          if (!isRootAdd) org.parentId = parent || null
        }
      } else {
        tt.orgs.push({ id: nid(), name: name.trim(), type, parentId: isRootAdd ? null : parent || null })
      }
    })
    onClose()
  }
  return (
    <Drawer
      title={mode === "edit" ? "编辑组织" : isRootAdd ? "新增根组织" : "新增下级组织"}
      onClose={onClose}
      foot={
        <>
          <button type="button" style={S.btnSecondary} onClick={onClose}>
            取消
          </button>
          <button type="button" style={S.btnPrimary} onClick={save}>
            保存
          </button>
        </>
      }
    >
      <FormStack>
        <Field label="组织名称" err={err}>
          <input style={S.input} value={name} onChange={(e) => { setName(e.target.value); setErr("") }} placeholder="请输入组织名称" />
        </Field>
        <Field label="组织类型">
          <CfgSelect value={type} onChange={(e) => setType(e.target.value as OrgType)}>
            {ORG_TYPE_BY_TPL[t.meta.template].map((x) => (
              <option key={x} value={x}>
                {x}
              </option>
            ))}
          </CfgSelect>
        </Field>
        <Field label="上级组织">
          {isRootAdd ? (
            <div style={{ fontSize: "12px", color: "var(--muted-foreground)", padding: "6px 0" }}>根组织（无上级）</div>
          ) : (
            <CfgSelect value={parent} onChange={(e) => setParent(e.target.value)}>
              {candidates.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.name}
                </option>
              ))}
            </CfgSelect>
          )}
        </Field>
      </FormStack>
    </Drawer>
  )
}

function OrgPage({ goTo }: { goTo: (k: string) => void }) {
  const { t, act } = useV20()
  const [kw, setKw] = useState("")
  const [selected, setSelected] = useState<string | null>(t.orgs[0]?.id ?? null)
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set(t.orgs.filter((o) => t.orgs.some((x) => x.parentId === o.id)).map((o) => o.id)))
  const [drawer, setDrawer] = useState<null | { mode: "add" | "edit"; parentId: string | null; id?: string }>(null)
  const [confirmDel, setConfirmDel] = useState(false)
  const sel = selected ? t.orgs.find((o) => o.id === selected) ?? t.orgs[0] ?? null : t.orgs[0] ?? null
  const visibleIds = useMemo(() => {
    const q = kw.trim()
    if (!q) return null
    const hit = new Set(t.orgs.filter((o) => o.name.includes(q)).map((o) => o.id))
    let grew = true
    while (grew) {
      grew = false
      for (const o of t.orgs) {
        if (hit.has(o.id) && o.parentId && !hit.has(o.parentId)) {
          hit.add(o.parentId)
          grew = true
        }
      }
    }
    return hit
  }, [kw, t.orgs])
  const toggle = (id: string) =>
    setExpanded((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  const orgRef = sel ? refCheck(t, "org", sel.id) : { ok: false }
  const parentName = sel ? (sel.parentId ? t.orgs.find((o) => o.id === sel.parentId)?.name ?? "—" : "根组织（最高层级）") : ""
  const subOrgs = sel ? t.orgs.filter((o) => o.parentId === sel.id) : []
  const subCount = subOrgs.length
  const posts = sel ? t.posts.filter((p) => p.orgId === sel.id) : []
  const accs = sel ? t.accounts.filter((a) => a.orgId === sel.id) : []
  const delOrg = () => {
    if (!sel) return
    const fallback = sel.parentId ?? t.orgs.find((o) => o.id !== sel.id && o.parentId === null)?.id ?? null
    act.editConfig((tt) => {
      const kids = orgSubtree(tt.orgs, sel.id)
      tt.orgs = tt.orgs.filter((o) => !kids.has(o.id))
      tt.posts = tt.posts.filter((p) => p.orgId !== sel.id && !kids.has(p.orgId))
      tt.accounts = tt.accounts.filter((a) => a.orgId !== sel.id && !kids.has(a.orgId))
    })
    setSelected(fallback)
    setConfirmDel(false)
  }
  const roleName = (roleId: string) => t.roles.find((r) => r.id === roleId)?.name ?? "—"
  const [subTab, setSubTab] = useState<"tree" | "space">("tree")
  const tier = spatialTierOf(t.meta)
  const unitTerm = t.meta.unitTerm ?? (t.meta.template === "scenic" ? "片区" : "街道")
  const spatialSummary =
    tier === "grid"
      ? "按责任网格"
      : tier === "subarea"
        ? `按${unitTerm}（无网格）`
        : "全域统一管理"

  return (
    <div style={{ display: "flex", flexDirection: "column", flex: 1, minHeight: 0 }}>
      {/* 组织机构 / 空间与地图 并列二级页签栏 */}
      <div
        style={{
          ...S.card,
          padding: "9px 14px",
          marginBottom: "12px",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: "12px",
          flexWrap: "wrap",
        }}
      >
        <div style={{ display: "inline-flex", gap: "4px", padding: "3px", borderRadius: "8px", backgroundColor: "var(--card-2)", border: "1px solid var(--border)" }}>
          <button
            type="button"
            onClick={() => setSubTab("tree")}
            style={{
              padding: "5px 14px",
              borderRadius: "6px",
              border: "none",
              cursor: "pointer",
              fontSize: "12px",
              fontWeight: subTab === "tree" ? 700 : 500,
              backgroundColor: subTab === "tree" ? "var(--card)" : "transparent",
              color: subTab === "tree" ? "var(--primary)" : "var(--muted-foreground)",
              boxShadow: subTab === "tree" ? "0 1px 4px rgba(15,23,42,0.08)" : "none",
            }}
          >
            组织机构（{t.orgs.length}）
          </button>
          <button
            type="button"
            onClick={() => setSubTab("space")}
            style={{
              padding: "5px 14px",
              borderRadius: "6px",
              border: "none",
              cursor: "pointer",
              fontSize: "12px",
              fontWeight: subTab === "space" ? 700 : 500,
              backgroundColor: subTab === "space" ? "var(--card)" : "transparent",
              color: subTab === "space" ? "var(--primary)" : "var(--muted-foreground)",
              boxShadow: subTab === "space" ? "0 1px 4px rgba(15,23,42,0.08)" : "none",
            }}
          >
            空间与地图模式
          </button>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: "8px", fontSize: "12px" }}>
          <span style={{ color: "var(--muted-foreground)" }}>
            空间模式：<strong style={{ color: "var(--foreground)" }}>{spatialSummary}</strong>
          </span>
        </div>
      </div>

      {subTab === "space" ? (
        <SpaceModePage onGoEvents={() => goTo("events")} />
      ) : (
      <div style={{ display: "grid", gridTemplateColumns: "310px minmax(0, 1fr)", gap: "16px", alignItems: "stretch", flex: 1 }}>
        <div style={{ ...S.card, padding: "14px", display: "flex", flexDirection: "column", minHeight: "520px" }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "10px" }}>
            <span style={{ fontSize: "13px", fontWeight: 700, color: "var(--foreground)" }}>组织架构树</span>
            <button
              type="button"
              style={{ ...S.btnSecondary, height: "26px", padding: "0 10px", fontSize: "11.5px" }}
              onClick={() => setDrawer({ mode: "add", parentId: null })}
            >
              + 根节点
            </button>
          </div>
          <div style={{ position: "relative", display: "flex", alignItems: "center", width: "100%" }}>
            <svg
              width="13"
              height="13"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              style={{ position: "absolute", left: 10, color: "var(--muted-foreground)", opacity: 0.7, pointerEvents: "none" }}
            >
              <circle cx="11" cy="11" r="7" />
              <path d="M20 20l-3.5-3.5" />
            </svg>
            <input
              style={{ ...S.search, width: "100%", maxWidth: "100%", height: "32px", paddingLeft: "30px", backgroundColor: "var(--control-bg)" }}
              placeholder="搜索组织单元名称…"
              value={kw}
              onChange={(e) => setKw(e.target.value)}
            />
          </div>
          <div style={{ marginTop: "10px", display: "flex", flexDirection: "column", gap: "2px", flex: 1, overflowY: "auto" }}>
            {t.orgs
              .filter((o) => o.parentId === null)
              .sort((a, b) => a.name.localeCompare(b.name))
              .map((o) => (
                <OrgTreeRow key={o.id} node={o} depth={0} selected={sel?.id ?? null} expanded={expanded} visibleIds={visibleIds} onSelect={setSelected} onToggle={toggle} />
              ))}
            {t.orgs.length === 0 ? <div style={S.empty}>暂无组织</div> : null}
          </div>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: "14px", minWidth: 0 }}>
          {sel ? (
            <div style={S.card}>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "12px", padding: "14px 16px 12px", flexWrap: "wrap" }}>
                <div style={{ display: "flex", alignItems: "center", gap: "10px", minWidth: 0 }}>
                  <span style={{ fontSize: "16px", fontWeight: 800, color: "var(--foreground)" }}>{sel.name}</span>
                  {orgTypeChip(sel.type)}
                  <Chip status="启用" />
                </div>
                <div style={{ display: "flex", gap: "8px", flex: "none", alignItems: "center" }}>
                  <button type="button" style={S.btnPrimary} onClick={() => setDrawer({ mode: "add", parentId: sel.id })}>
                    + 新增下级
                  </button>
                  <button type="button" style={S.btnSecondary} onClick={() => setDrawer({ mode: "edit", parentId: sel.parentId, id: sel.id })}>
                    编辑
                  </button>
                  <GuardDangerBtn check={orgRef} onGuarded={() => setConfirmDel(true)}>
                    删除
                  </GuardDangerBtn>
                </div>
              </div>
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(4, minmax(0, 1fr))",
                  gap: "12px",
                  margin: "0 16px 16px",
                  padding: "12px 14px",
                  borderRadius: "10px",
                  backgroundColor: "var(--card-2)",
                  border: "1px solid var(--border)",
                }}
              >
                <div>
                  <div style={{ fontSize: "11px", color: "var(--muted-foreground)" }}>组织类型</div>
                  <div style={{ marginTop: "4px" }}>{orgTypeChip(sel.type)}</div>
                </div>
                <div>
                  <div style={{ fontSize: "11px", color: "var(--muted-foreground)" }}>上级组织</div>
                  <div style={{ fontSize: "13px", fontWeight: 600, color: "var(--foreground)", marginTop: "4px", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                    {parentName}
                  </div>
                </div>
                <div>
                  <div style={{ fontSize: "11px", color: "var(--muted-foreground)" }}>下级组织</div>
                  <div style={{ fontSize: "13px", fontWeight: 700, color: "var(--foreground)", marginTop: "4px" }}>{subCount} 个</div>
                </div>
                <div>
                  <div style={{ fontSize: "11px", color: "var(--muted-foreground)" }}>组织人数</div>
                  <div style={{ fontSize: "13px", fontWeight: 700, color: "var(--primary)", marginTop: "4px" }}>
                    直属 {accs.length} 人 · 含下级 {resolveDynamicUnitPool(t, sel.id).totalEnabledInSubtree} 人
                  </div>
                </div>
              </div>
            </div>
          ) : (
            <div style={S.card}>
              <div style={S.empty}>请在左侧选择组织，或新增根组织</div>
            </div>
          )}

          {subOrgs.length > 0 && (
            <div style={S.card}>
              <div style={{ ...S.cardHead, justifyContent: "space-between" }}>
                <div style={{ display: "flex", alignItems: "baseline", gap: "8px" }}>
                  <div style={S.cardTitle}>下级组织（{subOrgs.length}）</div>
                </div>
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(210px, 1fr))", gap: "10px", padding: "12px 16px" }}>
                {subOrgs.map((child) => {
                  const childAccs = t.accounts.filter((a) => a.orgId === child.id).length
                  const childPool = resolveDynamicUnitPool(t, child.id).allUnitWorkers.length
                  return (
                    <div
                      key={child.id}
                      onClick={() => setSelected(child.id)}
                      style={{
                        padding: "10px 12px",
                        borderRadius: "9px",
                        border: "1px solid var(--border)",
                        backgroundColor: "var(--control-bg)",
                        cursor: "pointer",
                        display: "flex",
                        flexDirection: "column",
                        gap: "6px",
                      }}
                    >
                      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "6px" }}>
                        <span style={{ fontSize: "12.5px", fontWeight: 700, color: "var(--foreground)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                          {child.name}
                        </span>
                        {orgTypeChip(child.type)}
                      </div>
                      <div style={{ fontSize: "11px", color: "var(--muted-foreground)" }}>
                        直属成员 {childAccs} · 可处置 {childPool}
                      </div>
                    </div>
                  )
                })}
              </div>
            </div>
          )}

          <div style={S.card}>
            <div style={{ ...S.cardHead, justifyContent: "space-between" }}>
              <div style={{ display: "flex", alignItems: "baseline", gap: "8px" }}>
                <div style={S.cardTitle}>本组织人员（{accs.length}）</div>
              </div>
              <button type="button" style={S.btnLink} onClick={() => goTo("account")}>
                账号管理 ›
              </button>
            </div>
            <div style={{ overflowX: "auto" }}>
              <table style={S.table}>
                <thead>
                  <tr>
                    <th style={S.th}>姓名</th>
                    <th style={S.th}>手机号</th>
                    <th style={S.th}>绑定角色</th>
                    <th style={S.th}>负责范围</th>
                    <th style={S.th}>状态</th>
                  </tr>
                </thead>
                <tbody>
                  {accs.map((a) => {
                    const r = resolveAccountRole(t, a)
                    const evs = resolveAccountEvents(t, a)
                    const ars = resolveAccountAreas(t, a)
                    const areaText = t.meta.hasSubArea === false ? "" : ars.length > 0 && !ars.includes(t.meta.rootArea) ? ` · 限 ${ars.join("/")}` : ""
                    return (
                      <tr key={a.id}>
                        <td style={{ ...S.td, ...S.tdName, whiteSpace: "nowrap" }}>{a.name}</td>
                        <td style={{ ...S.td, fontFamily: "JetBrains Mono, monospace", whiteSpace: "nowrap" }}>{a.phone}</td>
                        <td style={{ ...S.td, whiteSpace: "nowrap" }}>
                          {r ? chipOf(r.name, "var(--primary)", "rgba(50,109,255,0.10)") : "—"}
                        </td>
                        <td style={{ ...S.td, fontSize: "11.5px", color: "var(--muted-foreground)" }}>
                          {fmtEventRefs(evs)}{areaText}
                        </td>
                        <td style={S.td}>
                          <Chip status={a.status} />
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
              {accs.length === 0 ? <div style={S.empty}>该组织下暂无直属账号</div> : null}
            </div>
          </div>
        </div>
      </div>
      )}
      {drawer ? <OrgDrawer mode={drawer.mode} parentId={drawer.parentId} id={drawer.id} onClose={() => setDrawer(null)} /> : null}
      {confirmDel && sel ? (
        <ConfirmModal
          title="删除组织"
          body={`确认删除组织「${sel.name}」？${subCount > 0 ? `其下 ${subCount} 个下级组织将一并删除。` : ""}删除后不可恢复。`}
          confirmText="删除"
          onConfirm={delOrg}
          onClose={() => setConfirmDel(false)}
        />
      ) : null}
    </div>
  )
}

/* ───────────────────────── 2. 岗位（结构化事件多选 + 空间多选 + 角色能力继承预览） ───────────────────────── */

const ALL_MENUS: { k: MenuId; label: string }[] = [
  { k: "dashboard", label: "治理大屏" },
  { k: "realtime", label: "AI实时治理" },
  { k: "archive", label: "事件档案" },
  { k: "statistics", label: "AI统计" },
  { k: "workbench", label: "AI工作台" },
  { k: "config", label: "治理配置" },
]

const LIVE_TABS: { k: LiveTabId; label: string; hint: string }[] = [
  { k: "recognition", label: "全量识别", hint: "相机识别线索池" },
  { k: "accept", label: "待受理", hint: "认领受理与立案派发" },
  { k: "dispose", label: "待处置", hint: "单位在途调度/退回/报作废" },
  { k: "verify", label: "待核查", hint: "认领核查/单位自核" },
  { k: "voidreview", label: "待作废审核", hint: "认领作废裁定" },
]

const STAT_TABS: { k: StatTabId; label: string }[] = [
  { k: "overview", label: "综合态势" },
  { k: "events", label: "事件发生" },
  { k: "process", label: "流程运行" },
  { k: "quality", label: "治理质量与AI成效" },
]

const CFG_SUB_PAGES: { k: ConfigPageId; label: string }[] = [
  { k: "org", label: "组织与空间" },
  { k: "role", label: "角色权限" },
  { k: "account", label: "人员账号" },
  { k: "workflow", label: "办理流程" },
  { k: "events", label: "事件办理规则" },
  { k: "claim", label: "认领与回收" },
]

const APP_MODULES: { k: AppModuleId; label: string; shortLabel: string; desc: string }[] = [
  { k: "app_home", label: "态势首页", shortLabel: "首页", desc: "AI 压力评估与最新事件" },
  { k: "app_warn", label: "预警中心", shortLabel: "预警", desc: "实时发生中/已消散流（可配派发处置）" },
  { k: "app_chat", label: "Chat", shortLabel: "Chat✦", desc: "语音/文字问态势与出日报" },
  { k: "app_stats", label: "统计", shortLabel: "统计", desc: "AI 看板解读与 24h 趋势" },
  { k: "app_overview", label: "概览", shortLabel: "概览", desc: "个人待办/已办工作台与快速上报入口" },
  { k: "app_task", label: "任务", shortLabel: "任务", desc: "事件上报、事件处置、事件核查与后续专项任务" },
]

function fmtRoleMenuTag(r: RoleDef, m: MenuId, strictVoidOn = true): { text: string; tip?: string } {
  const base = ALL_MENUS.find((x) => x.k === m)?.label ?? m
  if (m === "realtime") {
    const avail = LIVE_TABS.filter((tb) => strictVoidOn || tb.k !== "voidreview")
    const picked = avail.filter((tb) => (r.liveTabs ?? []).includes(tb.k))
    if (picked.length === 0) return { text: base }
    if (picked.length >= avail.length) return { text: `${base} (全部)`, tip: picked.map((x) => x.label).join("、") }
    if (picked.length <= 2) return { text: `${base} (${picked.map((x) => x.label).join("/")})`, tip: picked.map((x) => x.label).join("、") }
    return { text: `${base} (${picked.length}/${avail.length})`, tip: picked.map((x) => x.label).join("、") }
  }
  if (m === "statistics") {
    const raw = r.statTabs ?? STAT_TABS.map((x) => x.k)
    const picked = STAT_TABS.filter((tb) => raw.includes(tb.k))
    if (picked.length === 0 || picked.length >= STAT_TABS.length) {
      return { text: `${base} (全部)`, tip: STAT_TABS.map((x) => x.label).join("、") }
    }
    if (picked.length <= 2) return { text: `${base} (${picked.map((x) => x.label).join("/")})`, tip: picked.map((x) => x.label).join("、") }
    return { text: `${base} (${picked.length}/${STAT_TABS.length})`, tip: picked.map((x) => x.label).join("、") }
  }
  if (m === "config") {
    const validCfg = CFG_SUB_PAGES.filter((p) => (r.configPages ?? []).includes(p.k))
    if (validCfg.length > 0 && validCfg.length < CFG_SUB_PAGES.length) {
      return { text: `${base} (${validCfg.length}/${CFG_SUB_PAGES.length})`, tip: validCfg.map((x) => x.label).join("、") }
    }
  }
  return { text: base }
}

const APP_FIXED_5TAB: AppModuleId[] = ["app_home", "app_warn", "app_chat", "app_stats"]
const APP_FIXED_3TAB: AppModuleId[] = ["app_overview", "app_task"]

function detectAppMode(mods?: AppModuleId[]): "none" | "5tab" | "3tab" {
  if (!mods || mods.length === 0) return "none"
  const hasSitu = mods.some((m) => m === "app_home" || m === "app_warn" || m === "app_chat" || m === "app_stats")
  if (hasSitu) return "5tab"
  if (mods.includes("app_overview") || mods.includes("app_task")) return "3tab"
  return "none"
}

function appModeSummary(mods?: AppModuleId[], acts?: ActionCode[]): { badge: React.ReactNode; desc: string } {
  const mode = detectAppMode(mods)
  const list = acts ?? []
  if (mode === "none") {
    return {
      badge: chipOf("App：未开通", "var(--muted-foreground)", "var(--control-bg)"),
      desc: "纯 Web 角色（未开通移动端）",
    }
  }
  if (mode === "3tab") {
    const caps: string[] = []
    if (list.includes("app:report")) caps.push("上报")
    if (list.includes("dispose:execute") || list.includes("app:dispose_supplement") || list.includes("app:dispose_void_apply")) caps.push("处置")
    if (list.includes("verify:field_feedback")) caps.push("外场核查")
    const capText = caps.length > 0 ? `（${caps.join(" / ")}）` : ""
    return {
      badge: chipOf(`3 Tab 作业版${capText}`, "#0B9289", "rgba(36,214,210,0.14)"),
      desc: "固定底栏：概览 / 任务 / 我的",
    }
  }
  const caps: string[] = []
  if (list.includes("app:event_view")) caps.push("查看")
  if (list.includes("app:warn_dispatch")) caps.push("派发")
  if (list.includes("dispose:execute") || list.includes("app:dispose_supplement") || list.includes("app:dispose_void_apply")) caps.push("处置")
  const capText = caps.length > 0 ? `（${caps.join(" / ")}）` : ""
  return {
    badge: chipOf(`5 Tab 态势版${capText}`, "var(--primary)", "rgba(50,109,255,0.12)"),
    desc: "固定底栏：首页 / 预警 / Chat✦ / 统计 / 我的",
  }
}

function InheritedRolePreview({ role }: { role?: RoleDef }) {
  if (!role) return null
  const appInfo = appModeSummary(role.appModules, role.actions)
  const actDefs = ACTION_DEFS.filter((a) => role.actions.includes(a.code))
  return (
    <div
      style={{
        padding: "10px 12px",
        borderRadius: "9px",
        border: "1px dashed rgba(50,109,255,0.32)",
        backgroundColor: "rgba(50,109,255,0.05)",
        display: "flex",
        flexDirection: "column",
        gap: "7px",
      }}
    >
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px", flexWrap: "wrap" }}>
        <span style={{ fontSize: "11.5px", fontWeight: 700, color: "var(--primary)" }}>
          自动继承角色「{role.name}」的端侧功能与操作权限
        </span>
        {appInfo.badge}
      </div>
      <div style={{ fontSize: "11px", color: "var(--muted-foreground)", lineHeight: 1.5 }}>
        Web 菜单：{role.menus.map((m) => fmtRoleMenuTag(role, m).text).join("、") || "无"}
      </div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: "5px" }}>
        {actDefs.length > 0 ? (
          actDefs.map((a) => (
            <span
              key={a.code}
              style={{
                fontSize: "10.5px",
                padding: "2px 7px",
                borderRadius: "5px",
                backgroundColor: "var(--control-bg)",
                border: "1px solid var(--border)",
                color: "var(--foreground)",
              }}
            >
              {a.name} · <span style={{ color: "var(--muted-foreground)" }}>{a.platform}</span>
            </span>
          ))
        ) : (
          <span style={{ fontSize: "11px", color: "var(--muted-foreground)" }}>纯管理/查看角色（不含案件办理动作）</span>
        )}
      </div>
    </div>
  )
}

function PostDrawer({ id, onClose }: { id: string | null; onClose: () => void }) {
  const { t, act } = useV20()
  const editing = id ? t.posts.find((p) => p.id === id) ?? null : null
  const [name, setName] = useState(editing?.name ?? "")
  const [orgId, setOrgId] = useState(editing?.orgId ?? t.orgs[0]?.id ?? "")
  const [roleId, setRoleId] = useState(editing?.roleId ?? t.roles[0]?.id ?? "")

  const initEv = useMemo(() => expandRefsToMinors(t, editing?.events ?? [{ level: "all" }]), [t, editing])
  const [evAll, setEvAll] = useState<boolean>(initEv.isAll)
  const [evMinors, setEvMinors] = useState<string[]>(initEv.minors)
  const [areas, setAreas] = useState<string[]>(editing?.areas && editing.areas.length > 0 ? editing.areas : [t.meta.rootArea])
  const [err, setErr] = useState("")

  const boundRole = t.roles.find((r) => r.id === roleId)

  const save = () => {
    if (!name.trim()) {
      setErr("请填写岗位名称")
      return
    }
    if (!evAll && evMinors.length === 0) {
      setErr("请至少勾选 1 个负责事件小类，或勾选「全部事件」")
      return
    }
    if (areas.length === 0) {
      setErr("请至少勾选 1 个负责的空间单元")
      return
    }
    const nextEvents = minorsToEventRefs(evAll, evMinors)
    act.editConfig((tt) => {
      if (editing) {
        const p = tt.posts.find((x) => x.id === editing.id)
        if (p) {
          p.name = name.trim()
          p.orgId = orgId
          p.roleId = roleId
          p.events = nextEvents
          p.areas = areas
        }
      } else {
        tt.posts.push({
          id: nid(),
          name: name.trim(),
          orgId,
          roleId,
          events: nextEvents,
          areas,
        })
      }
    })
    onClose()
  }

  return (
    <Drawer
      title={editing ? "编辑岗位" : "新建岗位"}
      onClose={onClose}
      foot={
        <>
          <button type="button" style={S.btnSecondary} onClick={onClose}>
            取消
          </button>
          <button type="button" style={S.btnPrimary} onClick={save}>
            保存
          </button>
        </>
      }
    >
      <FormStack>
        <Field label="岗位名称" err={err}>
          <input style={S.input} value={name} onChange={(e) => { setName(e.target.value); setErr("") }} placeholder="如：街道处置岗 / 结案终审岗" />
        </Field>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px" }}>
          <Field label="所属组织">
            <CfgSelect value={orgId} onChange={(e) => setOrgId(e.target.value)}>
              {t.orgs.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.name}
                </option>
              ))}
            </CfgSelect>
          </Field>
          <Field label="绑定角色" hint="岗位操作权限由角色提供">
            <CfgSelect value={roleId} onChange={(e) => setRoleId(e.target.value)}>
              {t.roles.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </CfgSelect>
          </Field>
        </div>

        <InheritedRolePreview role={boundRole} />

        <Field label="负责的事件范围" hint="从事件标准（大类/小类）结构化多选">
          <EventTreeMultiPicker
            t={t}
            allowAll
            isAll={evAll}
            selectedMinors={evMinors}
            onChange={(nextAll, nextMinors) => {
              setEvAll(nextAll)
              setEvMinors(nextMinors)
              setErr("")
            }}
          />
        </Field>

        <Field label="负责的空间单元" hint="从本租户空间列表勾选，决定数据与认领范围">
          <SpatialMultiPicker
            t={t}
            selected={areas}
            onChange={(next) => {
              setAreas(next)
              setErr("")
            }}
          />
        </Field>
      </FormStack>
    </Drawer>
  )
}

function PostPage({ goTo }: { goTo: (k: string) => void }) {
  const { t, act } = useV20()
  const [kw, setKw] = useState("")
  const [openId, setOpenId] = useState<string | null>(null)
  const [delId, setDelId] = useState<string | null>(null)
  const rows = t.posts.filter((p) => {
    const q = kw.trim()
    if (!q) return true
    const org = t.orgs.find((o) => o.id === p.orgId)?.name ?? ""
    const role = t.roles.find((r) => r.id === p.roleId)?.name ?? ""
    return p.name.includes(q) || org.includes(q) || role.includes(q)
  })
  const del = delId ? t.posts.find((p) => p.id === delId) ?? null : null
  return (
    <div>
      <OrgSectionHeader active="post" onNav={goTo} />
      <div style={S.card}>
        <div style={S.cardHead}>
          <div style={S.cardTitle}>岗位列表</div>
          <div style={S.cardNote}>岗位将「角色操作权限」绑定到具体的「所属组织 + 负责事件 + 负责空间单元」</div>
        </div>
        <div style={{ ...S.toolbar, justifyContent: "space-between" }}>
          <input style={S.search} placeholder="搜索岗位 / 组织 / 角色" value={kw} onChange={(e) => setKw(e.target.value)} />
          <button type="button" style={S.btnPrimary} onClick={() => setOpenId("")}>
            + 新建岗位
          </button>
        </div>
        <div style={{ overflowX: "auto" }}>
          <table style={S.table}>
            <thead>
              <tr>
                <th style={S.th}>岗位名称</th>
                <th style={S.th}>所属组织</th>
                <th style={S.th}>绑定角色与继承能力</th>
                <th style={S.th}>负责事件</th>
                <th style={S.th}>负责空间单元</th>
                <th style={S.th}>在岗人员</th>
                <th style={{ ...S.th, textAlign: "right" }}>台账管理</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((p) => {
                const ref = refCheck(t, "post", p.id)
                const role = t.roles.find((r) => r.id === p.roleId)
                const actCount = role?.actions.length ?? 0
                return (
                  <tr key={p.id}>
                    <td style={{ ...S.td, ...S.tdName, whiteSpace: "nowrap" }}>{p.name}</td>
                    <td style={{ ...S.td, whiteSpace: "nowrap" }}>{t.orgs.find((o) => o.id === p.orgId)?.name ?? "—"}</td>
                    <td style={S.td}>
                      <div style={{ display: "flex", alignItems: "center", gap: "6px", flexWrap: "wrap" }}>
                        <span style={{ fontWeight: 600 }}>{role?.name ?? "—"}</span>
                        {role ? chipOf(`${actCount} 项动作`, "var(--primary)", "rgba(50,109,255,0.10)") : null}
                      </div>
                    </td>
                    <td style={{ ...S.td, maxWidth: "240px" }}>{fmtEventRefs(p.events)}</td>
                    <td style={S.td}>{p.areas.join("、") || "不限"}</td>
                    <td style={S.td}>{t.accounts.filter((a) => a.postId === p.id).map((a) => a.name).join("、") || "—"}</td>
                    <td style={{ ...S.td, ...S.tdActions }}>
                      <button type="button" style={S.btnLink} onClick={() => setOpenId(p.id)}>
                        编辑
                      </button>
                      <GuardLink check={ref} onGuarded={() => setDelId(p.id)}>
                        删除
                      </GuardLink>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
          {rows.length === 0 ? <div style={S.empty}>暂无岗位</div> : null}
        </div>
        {openId !== null ? <PostDrawer id={openId || null} onClose={() => setOpenId(null)} /> : null}
        {del ? (
          <ConfirmModal
            title="删除岗位"
            body={`确认删除岗位「${del.name}」？删除后不可恢复。`}
            confirmText="删除"
            onConfirm={() => {
              act.editConfig((tt) => {
                tt.posts = tt.posts.filter((x) => x.id !== del.id)
                tt.accounts.forEach((a) => {
                  if (a.postId === del.id) a.postId = ""
                })
              })
              setDelId(null)
            }}
            onClose={() => setDelId(null)}
          />
        ) : null}
      </div>
    </div>
  )
}

/* ───────────────────────── 3. 角色（菜单-权限合一树：Web + App 所见即所得） ───────────────────────── */

function RoleDrawer({ id, onClose }: { id: string | null; onClose: () => void }) {
  const { s, t, act } = useV20()
  const editing = id ? t.roles.find((r) => r.id === id) ?? null : null
  const mainWf = getWorkflowProfiles(t).find((w) => w.loopPath === "大循环") ?? getWorkflowProfiles(t)[0]
  const strictVoidOn = mainWf?.enableStrictVoid !== false
  const visibleSet = useMemo(() => visibleActionCodesForTenant(t), [t])
  const availLiveTabs = useMemo(
    () => LIVE_TABS.filter((tb) => strictVoidOn || tb.k !== "voidreview"),
    [strictVoidOn],
  )
  const custRec = s.tenants["seetime"]?.customers?.find((c) => c.id === s.currentTenantId)
  const availMenus = useMemo(() => {
    const allowed = custRec?.enabledMenus && custRec.enabledMenus.length > 0 ? custRec.enabledMenus : ALL_MENUS.map((m) => m.k)
    return ALL_MENUS.filter((m) => allowed.includes(m.k))
  }, [custRec])

  const [name, setName] = useState(editing?.name ?? "")
  const [desc, setDesc] = useState(editing?.desc ?? "")
  const [menus, setMenus] = useState<MenuId[]>(editing?.menus ?? ["realtime"])
  const [liveTabs, setLiveTabs] = useState<LiveTabId[]>(
    editing ? editing.liveTabs.filter((k) => strictVoidOn || k !== "voidreview") : ["accept"],
  )
  const [statTabs, setStatTabs] = useState<StatTabId[]>(() => {
    if (!editing) return []
    if (editing.statTabs && editing.statTabs.length > 0) return editing.statTabs
    return editing.menus.includes("statistics") ? STAT_TABS.map((x) => x.k) : []
  })
  const [configPages, setConfigPages] = useState<ConfigPageId[]>(() => {
    if (!editing) return []
    const valid = CFG_SUB_PAGES.map((x) => x.k).filter((k) => (editing.configPages ?? []).includes(k))
    if (valid.length > 0) return valid
    return editing.menus.includes("config") ? CFG_SUB_PAGES.map((x) => x.k) : []
  })
  const [appModules, setAppModules] = useState<AppModuleId[]>(
    editing?.appModules && editing.appModules.length > 0
      ? editing.appModules
      : ["app_home", "app_warn", "app_chat", "app_stats"],
  )
  const [actions, setActions] = useState<ActionCode[]>(editing?.actions ?? ["accept:dispatch", "accept:void_apply"])
  const [err, setErr] = useState("")

  const hasFieldReport = actions.includes("verify:field_feedback")
  const hasFinalClose = actions.some((a) => FIELD_LOCKED_ACTIONS.includes(a))
  const hasDisposeExecute = actions.includes("dispose:execute")

  // 各 Web 页签对应的操作权限映射
  const disposeBundleCodes: ActionCode[] = (["dispose:return_accept", "dispose:void_apply", "dispose:escalate"] as ActionCode[]).filter((c) =>
    visibleSet.has(c),
  )
  const unitVerifyBundleCodes: ActionCode[] = (["verify:self_check", "verify:apply_close", "verify:supplement"] as ActionCode[]).filter((c) =>
    visibleSet.has(c),
  )

  const addCodes = (prev: ActionCode[], codes: ActionCode[]): ActionCode[] => {
    const next = [...prev]
    for (const c of codes) {
      if (!visibleSet.has(c)) continue
      if (FIELD_LOCKED_ACTIONS.includes(c) && prev.includes("verify:field_feedback")) continue
      if (c === "verify:field_feedback" && prev.some((x) => FIELD_LOCKED_ACTIONS.includes(x))) continue
      if (!next.includes(c)) next.push(c)
    }
    return next
  }

  const removeCodes = (prev: ActionCode[], codes: ActionCode[]): ActionCode[] =>
    prev.filter((c) => !codes.includes(c))

  const clearTabActions = (prev: ActionCode[], tab: LiveTabId): ActionCode[] => {
    const keepVoidForApp = prev.includes("dispose:execute")
    const keepSuppForApp = prev.includes("dispose:execute")
    if (tab === "recognition") return removeCodes(prev, ["clue:audit"])
    if (tab === "accept") return removeCodes(prev, ["accept:dispatch", "accept:review", "accept:void_apply"])
    if (tab === "dispose") {
      return removeCodes(
        prev,
        keepVoidForApp ? ["dispose:return_accept", "dispose:escalate"] : ["dispose:return_accept", "dispose:void_apply", "dispose:escalate"],
      )
    }
    if (tab === "verify") {
      return removeCodes(
        prev,
        keepSuppForApp
          ? ["verify:self_check", "verify:apply_close", "verify:local_close", "verify:approve_close"]
          : ["verify:self_check", "verify:apply_close", "verify:supplement", "verify:local_close", "verify:approve_close"],
      )
    }
    if (tab === "voidreview") return removeCodes(prev, ["verify:approve_void"])
    return prev
  }

  const isTabWritable = (tab: LiveTabId): boolean => {
    if (tab === "recognition") return actions.includes("clue:audit")
    if (tab === "accept") return actions.some((a) => a === "accept:dispatch" || a === "accept:review" || a === "accept:void_apply")
    if (tab === "dispose") return actions.some((a) => a === "dispose:return_accept" || a === "dispose:escalate" || (!hasDisposeExecute && a === "dispose:void_apply"))
    if (tab === "verify") {
      return actions.some((a) => a === "verify:self_check" || a === "verify:apply_close" || a === "verify:local_close" || a === "verify:approve_close")
    }
    if (tab === "voidreview") return actions.includes("verify:approve_void")
    return false
  }

  const setTabWritable = (tab: LiveTabId, writable: boolean) => {
    if (!writable) {
      setActions((prev) => clearTabActions(prev, tab))
      return
    }
    setActions((prev) => {
      if (tab === "recognition") return addCodes(prev, ["clue:audit"])
      if (tab === "accept") return addCodes(prev, ["accept:dispatch", "accept:void_apply"])
      if (tab === "dispose") return addCodes(prev, disposeBundleCodes)
      if (tab === "verify") {
        // 默认优先赋予中心终审（若未与外场互斥）或单位自核与申结
        if (!prev.includes("verify:field_feedback") && visibleSet.has("verify:approve_close")) {
          return addCodes(prev, ["verify:approve_close"])
        }
        if (unitVerifyBundleCodes.length > 0) return addCodes(prev, unitVerifyBundleCodes)
        if (!prev.includes("verify:field_feedback") && visibleSet.has("verify:local_close")) {
          return addCodes(prev, ["verify:local_close"])
        }
        return prev
      }
      if (tab === "voidreview") return addCodes(prev, ["verify:approve_void"])
      return prev
    })
  }

  const toggleMenu = (k: MenuId) => {
    const isOn = menus.includes(k)
    if (isOn) {
      setMenus((prev) => prev.filter((x) => x !== k))
      if (k === "realtime") {
        setLiveTabs([])
        setActions((prev) => {
          let next = prev
          for (const tb of availLiveTabs) next = clearTabActions(next, tb.k)
          return next
        })
      }
      if (k === "statistics") setStatTabs([])
      if (k === "config") setConfigPages([])
    } else {
      setMenus((prev) => [...prev, k])
      if (k === "realtime" && liveTabs.length === 0) setLiveTabs(availLiveTabs.map((x) => x.k))
      if (k === "statistics" && statTabs.length === 0) setStatTabs(STAT_TABS.map((x) => x.k))
      if (k === "config" && configPages.length === 0) setConfigPages(CFG_SUB_PAGES.map((x) => x.k))
    }
  }

  const toggleLiveTab = (k: LiveTabId) => {
    const exists = liveTabs.includes(k)
    const next = exists ? liveTabs.filter((x) => x !== k) : [...liveTabs, k]
    setLiveTabs(next)
    if (exists) {
      setActions((prev) => clearTabActions(prev, k))
    }
    if (next.length > 0 && !menus.includes("realtime")) {
      setMenus((prev) => [...prev, "realtime"])
    } else if (next.length === 0 && menus.includes("realtime")) {
      setMenus((prev) => prev.filter((x) => x !== "realtime"))
    }
  }

  const toggleStatTab = (k: StatTabId) => {
    const exists = statTabs.includes(k)
    const next = exists ? statTabs.filter((x) => x !== k) : [...statTabs, k]
    setStatTabs(next)
    if (next.length > 0 && !menus.includes("statistics")) {
      setMenus((prev) => [...prev, "statistics"])
    } else if (next.length === 0 && menus.includes("statistics")) {
      setMenus((prev) => prev.filter((x) => x !== "statistics"))
    }
  }

  const toggleCfgPage = (k: ConfigPageId) => {
    const exists = configPages.includes(k)
    const next = exists ? configPages.filter((x) => x !== k) : [...configPages, k]
    setConfigPages(next)
    if (next.length > 0 && !menus.includes("config")) {
      setMenus((prev) => [...prev, "config"])
    } else if (next.length === 0 && menus.includes("config")) {
      setMenus((prev) => prev.filter((x) => x !== "config"))
    }
  }

  const toggleSingleAction = (code: ActionCode) => {
    if (code === "verify:field_feedback" && !hasFieldReport && hasFinalClose) return
    if (FIELD_LOCKED_ACTIONS.includes(code) && !actions.includes(code) && hasFieldReport) return
    setActions((prev) => (prev.includes(code) ? prev.filter((x) => x !== code) : [...prev, code]))
  }

  const APP_DISPOSE_CODES: ActionCode[] = ["dispose:execute", "app:dispose_supplement", "app:dispose_void_apply"]
  const APP_5TAB_ONLY_CODES: ActionCode[] = ["app:event_view", "app:warn_dispatch"]
  const APP_3TAB_ONLY_CODES: ActionCode[] = ["app:report", "verify:field_feedback"]

  const appMode = detectAppMode(appModules)
  const hasAppEventView = actions.includes("app:event_view")
  const hasAppWarnDispatch = actions.includes("app:warn_dispatch")
  const hasAppReport = actions.includes("app:report")
  const hasAppDispose = APP_DISPOSE_CODES.some((c) => actions.includes(c))
  const hasAppFieldVerify = actions.includes("verify:field_feedback")

  const switchAppMode = (nextMode: "none" | "5tab" | "3tab") => {
    setErr("")
    if (nextMode === "none") {
      setAppModules([])
      setActions((p) => removeCodes(p, [...APP_5TAB_ONLY_CODES, ...APP_3TAB_ONLY_CODES, ...APP_DISPOSE_CODES]))
      return
    }
    if (nextMode === "5tab") {
      setAppModules([...APP_FIXED_5TAB])
      setActions((p) => {
        const cleaned = removeCodes(p, APP_3TAB_ONLY_CODES)
        return cleaned.includes("app:event_view") ? cleaned : [...cleaned, "app:event_view"]
      })
      return
    }
    setAppModules([...APP_FIXED_3TAB])
    setActions((p) => removeCodes(p, APP_5TAB_ONLY_CODES))
  }

  // 一键常用角色预设模板（按当前租户已启用流程自动裁剪）
  const applyPreset = (key: "accept" | "street_mgr" | "worker" | "field" | "final_verify" | "leader") => {
    const keepMenus = (want: MenuId[]) => want.filter((m) => availMenus.some((a) => a.k === m))
    const keepTabs = (want: LiveTabId[]) => want.filter((tb) => availLiveTabs.some((a) => a.k === tb))
    const keepActs = (want: ActionCode[]) => want.filter((c) => visibleSet.has(c))

    if (key === "accept") {
      if (!name.trim()) setName("中心受理员")
      setMenus(keepMenus(["realtime", "archive"]))
      setLiveTabs(keepTabs(["recognition", "accept"]))
      setStatTabs([])
      setConfigPages([])
      setAppModules([...APP_FIXED_5TAB])
      setActions(keepActs(["clue:audit", "accept:dispatch", "accept:void_apply", "app:event_view"]))
    } else if (key === "street_mgr") {
      if (!name.trim()) setName(`${t.meta.unitTerm ?? "街道"}主管`)
      setMenus(keepMenus(["realtime", "archive", "statistics"]))
      setLiveTabs(keepTabs(["dispose", "verify"]))
      setStatTabs(STAT_TABS.map((x) => x.k))
      setConfigPages([])
      setAppModules([...APP_FIXED_5TAB])
      setActions(
        keepActs([
          "dispose:return_accept",
          "dispose:void_apply",
          "dispose:escalate",
          "verify:self_check",
          "verify:apply_close",
          "verify:supplement",
          "verify:local_close",
          "app:event_view",
          "app:warn_dispatch",
        ]),
      )
    } else if (key === "worker") {
      if (!name.trim()) setName("一线处置员")
      setMenus([])
      setLiveTabs([])
      setStatTabs([])
      setConfigPages([])
      setAppModules([...APP_FIXED_3TAB])
      setActions(keepActs(["dispose:execute", "app:dispose_supplement", "app:dispose_void_apply"]))
    } else if (key === "field") {
      if (!name.trim()) setName("外场监督员")
      setMenus([])
      setLiveTabs([])
      setStatTabs([])
      setConfigPages([])
      setAppModules([...APP_FIXED_3TAB])
      setActions(keepActs(["app:report", "verify:field_feedback"]))
    } else if (key === "final_verify") {
      if (!name.trim()) setName("中心终审员")
      setMenus(keepMenus(["realtime", "archive"]))
      setLiveTabs(keepTabs(["verify", "voidreview"]))
      setStatTabs([])
      setConfigPages([])
      setAppModules([...APP_FIXED_5TAB])
      setActions(keepActs(["verify:approve_close", "verify:approve_void", "app:event_view"]))
    } else if (key === "leader") {
      if (!name.trim()) setName("领导/只读督导")
      setMenus(keepMenus(["dashboard", "realtime", "archive", "statistics", "workspace"]))
      setLiveTabs(availLiveTabs.map((x) => x.k))
      setStatTabs(STAT_TABS.map((x) => x.k))
      setConfigPages([])
      setAppModules([...APP_FIXED_5TAB])
      setActions(keepActs(["app:event_view"]))
    }
  }

  const save = () => {
    if (!name.trim()) {
      setErr("请填写角色名称")
      return
    }
    if (appMode === "3tab" && !hasAppReport && !hasAppDispose && !hasAppFieldVerify) {
      setErr("3 Tab 一线作业版请至少勾选 1 项作业权限（事件上报 / 事件处置 / 外场核查）")
      return
    }
    const finalLive = menus.includes("realtime") ? (liveTabs.length > 0 ? liveTabs : [availLiveTabs[0]?.k ?? "accept"]) : []
    const finalStat = menus.includes("statistics") ? (statTabs.length > 0 ? statTabs : STAT_TABS.map((x) => x.k)) : []
    const finalCfg = menus.includes("config") ? (configPages.length > 0 ? configPages : CFG_SUB_PAGES.map((x) => x.k)) : []
    const finalAppMods = appMode === "5tab" ? [...APP_FIXED_5TAB] : appMode === "3tab" ? [...APP_FIXED_3TAB] : []
    act.editConfig((tt) => {
      if (editing) {
        const r = tt.roles.find((x) => x.id === editing.id)
        if (r) {
          r.name = name.trim()
          r.desc = desc.trim() || undefined
          r.menus = menus
          r.liveTabs = finalLive
          r.statTabs = finalStat
          r.configPages = finalCfg
          r.appModules = finalAppMods
          r.actions = actions
        }
      } else {
        tt.roles.push({
          id: nid(),
          name: name.trim(),
          desc: desc.trim() || undefined,
          menus,
          liveTabs: finalLive,
          statTabs: finalStat,
          appModules: finalAppMods,
          configPages: finalCfg,
          actions,
        })
      }
    })
    onClose()
  }

  const appPreview = appModeSummary(appModules, actions)

  const sectionCard: React.CSSProperties = {
    border: "1px solid var(--border)",
    borderRadius: "10px",
    backgroundColor: "var(--card-2)",
    padding: "12px 14px",
    display: "flex",
    flexDirection: "column",
    gap: "10px",
  }

  const segBtn = (active: boolean, tone: "view" | "edit" = "edit"): React.CSSProperties => ({
    padding: "2px 9px",
    borderRadius: "5px",
    fontSize: "11px",
    fontWeight: active ? 700 : 500,
    cursor: "pointer",
    border: "none",
    backgroundColor: active ? (tone === "edit" ? "var(--primary)" : "var(--card)") : "transparent",
    color: active ? (tone === "edit" ? "#fff" : "var(--foreground)") : "var(--muted-foreground)",
    boxShadow: active && tone === "view" ? "0 1px 2px rgba(15,23,42,0.08)" : "none",
    transition: "all 0.14s ease",
  })

  const webMenuCount = menus.filter((m) => availMenus.some((x) => x.k === m)).length
  const visibleActCount = actions.filter((c) => visibleSet.has(c)).length

  return (
    <>
      <div style={S.scrim} onClick={onClose} />
      <div
        role="dialog"
        aria-label={editing ? "编辑角色" : "新建角色"}
        style={{ ...S.drawer, width: "680px", maxWidth: "96vw" }}
      >
        <div style={S.drawerHead}>
          <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
            <span style={{ fontSize: "14px", fontWeight: 800, color: "var(--foreground)" }}>
              {editing ? `编辑角色 · ${editing.name}` : "新建角色"}
            </span>
            <span
              style={{
                fontSize: "10.5px",
                fontWeight: 600,
                padding: "1px 7px",
                borderRadius: "99px",
                backgroundColor: "rgba(50,109,255,0.10)",
                color: "var(--primary)",
              }}
            >
              菜单与操作权限合一配置
            </span>
          </div>
          <button type="button" style={{ ...S.btnLink, color: "var(--muted-foreground)", fontSize: "16px" }} onClick={onClose}>
            ✕
          </button>
        </div>

        <div style={S.drawerBody}>
          <FormStack>
            {/* 分区 1：角色名称与一键模板 */}
            <div style={sectionCard}>
              <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                <span style={{ width: 4, height: 14, borderRadius: 2, backgroundColor: "var(--primary)" }} />
                <span style={{ fontSize: "12.5px", fontWeight: 800, color: "var(--foreground)" }}>1. 基本信息与快速模板</span>
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "190px 1fr", gap: "10px" }}>
                <Field label="角色名称" err={err}>
                  <input style={S.input} value={name} onChange={(e) => { setName(e.target.value); setErr("") }} placeholder="如：街道主管 / 一线处置员" />
                </Field>
                <Field label="职责简述">
                  <input style={S.input} value={desc} onChange={(e) => setDesc(e.target.value)} placeholder="选填，简述岗位适用范围" />
                </Field>
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: "6px", flexWrap: "wrap", paddingTop: "2px" }}>
                <span style={{ fontSize: "11px", color: "var(--muted-foreground)", fontWeight: 600 }}>常用模板：</span>
                {(
                  [
                    { k: "accept", label: "中心受理员" },
                    { k: "street_mgr", label: `${t.meta.unitTerm ?? "街道"}主管` },
                    { k: "worker", label: "一线处置员" },
                    ...(visibleSet.has("verify:field_feedback") ? [{ k: "field", label: "外场监督员" }] : []),
                    { k: "final_verify", label: "中心终审员" },
                    { k: "leader", label: "领导/只读督导" },
                  ] as { k: "accept" | "street_mgr" | "worker" | "field" | "final_verify" | "leader"; label: string }[]
                ).map((p) => (
                  <button
                    key={p.k}
                    type="button"
                    onClick={() => applyPreset(p.k)}
                    style={{
                      padding: "3px 9px",
                      borderRadius: "99px",
                      fontSize: "11px",
                      fontWeight: 600,
                      cursor: "pointer",
                      border: "1px solid var(--border)",
                      backgroundColor: "var(--card)",
                      color: "var(--foreground)",
                    }}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            </div>

            {/* 分区 2：Web 端菜单与操作权限（菜单即容器，权限随页签配置） */}
            <div style={sectionCard}>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px", flexWrap: "wrap" }}>
                <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                  <span style={{ width: 4, height: 14, borderRadius: 2, backgroundColor: "var(--primary)" }} />
                  <span style={{ fontSize: "12.5px", fontWeight: 800, color: "var(--foreground)" }}>2. Web 端功能与操作权限</span>
                  {platformBadge("Web")}
                </div>
                <span style={{ fontSize: "11.5px", color: "var(--muted-foreground)" }}>
                  已开 <strong style={{ color: "var(--primary)" }}>{webMenuCount}</strong> 项菜单（作业页签支持切「仅查看 / 可办理」）
                </span>
              </div>

              {/* Web 顶部导航仿真预览条 */}
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: "5px",
                  padding: "6px 10px",
                  borderRadius: "8px",
                  background: "var(--card)",
                  border: "1px solid var(--border)",
                  flexWrap: "wrap",
                }}
              >
                <span style={{ fontSize: "11px", fontWeight: 800, color: "var(--foreground)", marginRight: "4px" }}>
                  城运AI
                </span>
                {availMenus.map((m) => {
                  const on = menus.includes(m.k)
                  return (
                    <button
                      key={m.k}
                      type="button"
                      onClick={() => toggleMenu(m.k)}
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: "4px",
                        padding: "3px 9px",
                        borderRadius: "6px",
                        fontSize: "11px",
                        fontWeight: on ? 700 : 500,
                        cursor: "pointer",
                        border: on ? "1px solid var(--primary)" : "1px dashed var(--border-strong)",
                        backgroundColor: on ? "var(--primary)" : "transparent",
                        color: on ? "#fff" : "var(--muted-foreground)",
                        opacity: on ? 1 : 0.6,
                      }}
                    >
                      <span>{m.label}</span>
                    </button>
                  )
                })}
              </div>

              {/* Web 菜单-权限合一树 */}
              <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
                {availMenus.map((m) => {
                  const on = menus.includes(m.k)
                  const isRealtime = m.k === "realtime"
                  const isStat = m.k === "statistics"
                  const isCfg = m.k === "config"
                  const pickedLiveCount = liveTabs.filter((k) => availLiveTabs.some((a) => a.k === k)).length
                  const partial =
                    (isRealtime && on && pickedLiveCount > 0 && pickedLiveCount < availLiveTabs.length) ||
                    (isStat && on && statTabs.length > 0 && statTabs.length < STAT_TABS.length) ||
                    (isCfg && on && configPages.length > 0 && configPages.length < CFG_SUB_PAGES.length)

                  return (
                    <div
                      key={m.k}
                      style={{
                        borderRadius: "8px",
                        border: on ? "1px solid rgba(50,109,255,0.32)" : "1px solid var(--border)",
                        backgroundColor: on ? "rgba(50,109,255,0.03)" : "var(--card)",
                        padding: "8px 10px",
                        display: "flex",
                        flexDirection: "column",
                        gap: "7px",
                      }}
                    >
                      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px" }}>
                        <label
                          style={{
                            display: "inline-flex",
                            alignItems: "center",
                            gap: "7px",
                            cursor: "pointer",
                            fontSize: "12.5px",
                            fontWeight: on ? 700 : 500,
                            color: on ? "var(--primary)" : "var(--foreground)",
                          }}
                        >
                          <input
                            type="checkbox"
                            checked={on}
                            ref={(el) => {
                              if (el) el.indeterminate = partial
                            }}
                            onChange={() => toggleMenu(m.k)}
                            style={{ margin: 0 }}
                          />
                          <span>{m.label}</span>
                        </label>

                        {!isRealtime && !isStat && !isCfg && (
                          <span style={{ fontSize: "11px", color: "var(--muted-foreground)" }}>
                            {on ? "已开放访问" : "未开放"}
                          </span>
                        )}

                        {isRealtime && (
                          <div style={{ display: "inline-flex", alignItems: "center", gap: "8px" }}>
                            <span style={{ fontSize: "11px", color: "var(--muted-foreground)" }}>
                              已开 {pickedLiveCount}/{availLiveTabs.length} 个页签
                            </span>
                            {pickedLiveCount < availLiveTabs.length && (
                              <button
                                type="button"
                                style={{ ...S.btnLink, fontSize: "11px" }}
                                onClick={() => {
                                  if (!menus.includes("realtime")) setMenus((p) => [...p, "realtime"])
                                  setLiveTabs(availLiveTabs.map((x) => x.k))
                                }}
                              >
                                全选页签
                              </button>
                            )}
                          </div>
                        )}

                        {isStat && (
                          <div style={{ display: "inline-flex", alignItems: "center", gap: "8px" }}>
                            <span style={{ fontSize: "11px", color: "var(--muted-foreground)" }}>
                              二级页签 {statTabs.length}/{STAT_TABS.length}
                            </span>
                            {statTabs.length < STAT_TABS.length && (
                              <button
                                type="button"
                                style={{ ...S.btnLink, fontSize: "11px" }}
                                onClick={() => {
                                  if (!menus.includes("statistics")) setMenus((p) => [...p, "statistics"])
                                  setStatTabs(STAT_TABS.map((x) => x.k))
                                }}
                              >
                                全选
                              </button>
                            )}
                          </div>
                        )}

                        {isCfg && on && (
                          <div style={{ display: "inline-flex", alignItems: "center", gap: "8px" }}>
                            <span style={{ fontSize: "11px", color: "var(--muted-foreground)" }}>
                              二级菜单 {configPages.length}/{CFG_SUB_PAGES.length}
                            </span>
                            {configPages.length < CFG_SUB_PAGES.length && (
                              <button
                                type="button"
                                style={{ ...S.btnLink, fontSize: "11px" }}
                                onClick={() => setConfigPages(CFG_SUB_PAGES.map((x) => x.k))}
                              >
                                全选
                              </button>
                            )}
                          </div>
                        )}
                      </div>

                      {/* AI 实时治理：每个二级页签直接挂载「仅查看 / 可办理」及对应业务动作 */}
                      {isRealtime && (
                        <div
                          style={{
                            marginLeft: "8px",
                            paddingLeft: "10px",
                            borderLeft: on ? "2px solid rgba(50,109,255,0.35)" : "2px solid var(--border)",
                            display: "flex",
                            flexDirection: "column",
                            gap: "6px",
                          }}
                        >
                          {availLiveTabs.map((tb) => {
                            const subOn = on && liveTabs.includes(tb.k)
                            const writable = subOn && isTabWritable(tb.k)
                            const voidLocked = tb.k === "voidreview" && hasFieldReport && !actions.includes("verify:approve_void")

                            return (
                              <div
                                key={tb.k}
                                style={{
                                  borderRadius: "7px",
                                  border: subOn ? "1px solid rgba(50,109,255,0.28)" : "1px solid var(--border)",
                                  backgroundColor: subOn ? "var(--card)" : "var(--control-bg)",
                                  padding: "6px 10px",
                                  display: "flex",
                                  flexDirection: "column",
                                  gap: "6px",
                                }}
                              >
                                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px", flexWrap: "wrap" }}>
                                  <label
                                    style={{
                                      display: "inline-flex",
                                      alignItems: "center",
                                      gap: "6px",
                                      cursor: "pointer",
                                      fontSize: "12px",
                                      fontWeight: subOn ? 700 : 500,
                                      color: subOn ? "var(--foreground)" : "var(--muted-foreground)",
                                    }}
                                  >
                                    <input
                                      type="checkbox"
                                      checked={subOn}
                                      onChange={() => toggleLiveTab(tb.k)}
                                      style={{ margin: 0 }}
                                    />
                                    <span>{tb.label}</span>
                                  </label>

                                  {subOn && (
                                    <div
                                      style={{
                                        display: "inline-flex",
                                        alignItems: "center",
                                        gap: "2px",
                                        padding: "2px",
                                        borderRadius: "6px",
                                        backgroundColor: "var(--control-bg)",
                                        border: "1px solid var(--border)",
                                      }}
                                    >
                                      <button
                                        type="button"
                                        style={segBtn(!writable, "view")}
                                        onClick={() => setTabWritable(tb.k, false)}
                                      >
                                        仅查看
                                      </button>
                                      <button
                                        type="button"
                                        disabled={voidLocked}
                                        title={voidLocked ? "已勾选外场核查上报，不可兼任审批作废" : undefined}
                                        style={{
                                          ...segBtn(writable, "edit"),
                                          opacity: voidLocked ? 0.45 : 1,
                                          cursor: voidLocked ? "not-allowed" : "pointer",
                                        }}
                                        onClick={() => setTabWritable(tb.k, true)}
                                      >
                                        可办理
                                      </button>
                                    </div>
                                  )}
                                </div>

                                {/* 可办理时的就地业务操作配置（名称与 AI 实时治理页面按钮完全一致） */}
                                {subOn && writable && (
                                  <div
                                    style={{
                                      paddingTop: "5px",
                                      borderTop: "1px dashed var(--border)",
                                      display: "flex",
                                      alignItems: "center",
                                      gap: "12px",
                                      flexWrap: "wrap",
                                    }}
                                  >
                                    {tb.k === "recognition" && (
                                      <div style={{ fontSize: "11.5px", color: "var(--primary)", fontWeight: 600 }}>
                                        ✓ 判有效 / 判无效
                                      </div>
                                    )}

                                    {tb.k === "accept" && (
                                      <>
                                        <label style={{ display: "inline-flex", alignItems: "center", gap: "5px", fontSize: "11.5px", cursor: "pointer", fontWeight: 600, color: "var(--foreground)" }}>
                                          <input
                                            type="checkbox"
                                            checked={actions.includes("accept:dispatch")}
                                            onChange={() => toggleSingleAction("accept:dispatch")}
                                            style={{ margin: 0 }}
                                          />
                                          <span>确认立案并派发</span>
                                        </label>
                                        {visibleSet.has("accept:void_apply") && (
                                          <label style={{ display: "inline-flex", alignItems: "center", gap: "5px", fontSize: "11.5px", cursor: "pointer", fontWeight: 600, color: "var(--foreground)" }}>
                                            <input
                                              type="checkbox"
                                              checked={actions.includes("accept:void_apply")}
                                              onChange={() => toggleSingleAction("accept:void_apply")}
                                              style={{ margin: 0 }}
                                            />
                                            <span>申请作废</span>
                                          </label>
                                        )}
                                        {visibleSet.has("accept:review") && (
                                          <label style={{ display: "inline-flex", alignItems: "center", gap: "5px", fontSize: "11.5px", cursor: "pointer", fontWeight: 600, color: "var(--foreground)" }}>
                                            <input
                                              type="checkbox"
                                              checked={actions.includes("accept:review")}
                                              onChange={() => toggleSingleAction("accept:review")}
                                              style={{ margin: 0 }}
                                            />
                                            <span>值班长复核</span>
                                          </label>
                                        )}
                                      </>
                                    )}

                                    {tb.k === "dispose" && (
                                      <>
                                        {visibleSet.has("dispose:return_accept") && (
                                          <label style={{ display: "inline-flex", alignItems: "center", gap: "5px", fontSize: "11.5px", cursor: "pointer", fontWeight: 600, color: "var(--foreground)" }}>
                                            <input
                                              type="checkbox"
                                              checked={actions.includes("dispose:return_accept")}
                                              onChange={() => toggleSingleAction("dispose:return_accept")}
                                              style={{ margin: 0 }}
                                            />
                                            <span>退回改派</span>
                                          </label>
                                        )}
                                        {visibleSet.has("dispose:void_apply") && (
                                          <label style={{ display: "inline-flex", alignItems: "center", gap: "5px", fontSize: "11.5px", cursor: "pointer", fontWeight: 600, color: "var(--foreground)" }}>
                                            <input
                                              type="checkbox"
                                              checked={actions.includes("dispose:void_apply")}
                                              onChange={() => toggleSingleAction("dispose:void_apply")}
                                              style={{ margin: 0 }}
                                            />
                                            <span>申请作废</span>
                                          </label>
                                        )}
                                        {visibleSet.has("dispose:escalate") && (
                                          <label style={{ display: "inline-flex", alignItems: "center", gap: "5px", fontSize: "11.5px", cursor: "pointer", fontWeight: 600, color: "var(--foreground)" }}>
                                            <input
                                              type="checkbox"
                                              checked={actions.includes("dispose:escalate")}
                                              onChange={() => toggleSingleAction("dispose:escalate")}
                                              style={{ margin: 0 }}
                                            />
                                            <span>转区级办理</span>
                                          </label>
                                        )}
                                      </>
                                    )}

                                    {tb.k === "verify" && (
                                      <>
                                        {visibleSet.has("verify:self_check") && (
                                          <label style={{ display: "inline-flex", alignItems: "center", gap: "5px", fontSize: "11.5px", cursor: "pointer", fontWeight: 600, color: "var(--foreground)" }}>
                                            <input
                                              type="checkbox"
                                              checked={actions.includes("verify:self_check")}
                                              onChange={() => toggleSingleAction("verify:self_check")}
                                              style={{ margin: 0 }}
                                            />
                                            <span>自核通过 / 退回重做</span>
                                          </label>
                                        )}
                                        {visibleSet.has("verify:apply_close") && (
                                          <label style={{ display: "inline-flex", alignItems: "center", gap: "5px", fontSize: "11.5px", cursor: "pointer", fontWeight: 600, color: "var(--foreground)" }}>
                                            <input
                                              type="checkbox"
                                              checked={actions.includes("verify:apply_close")}
                                              onChange={() => toggleSingleAction("verify:apply_close")}
                                              style={{ margin: 0 }}
                                            />
                                            <span>提交结案申请</span>
                                          </label>
                                        )}
                                        {visibleSet.has("verify:supplement") && (
                                          <label style={{ display: "inline-flex", alignItems: "center", gap: "5px", fontSize: "11.5px", cursor: "pointer", fontWeight: 600, color: "var(--foreground)" }}>
                                            <input
                                              type="checkbox"
                                              checked={actions.includes("verify:supplement")}
                                              onChange={() => toggleSingleAction("verify:supplement")}
                                              style={{ margin: 0 }}
                                            />
                                            <span>提交补齐材料</span>
                                          </label>
                                        )}
                                        {visibleSet.has("verify:local_close") && (
                                          <label
                                            title={hasFieldReport ? "已勾选外场核查上报，不可兼任确认属地闭环" : "快速办理确认属地闭环 / 退回重做（仅 Web 端生效）"}
                                            style={{
                                              display: "inline-flex",
                                              alignItems: "center",
                                              gap: "5px",
                                              fontSize: "11.5px",
                                              cursor: hasFieldReport ? "not-allowed" : "pointer",
                                              fontWeight: 600,
                                              color: "var(--foreground)",
                                              opacity: hasFieldReport ? 0.45 : 1,
                                            }}
                                          >
                                            <input
                                              type="checkbox"
                                              checked={actions.includes("verify:local_close")}
                                              disabled={hasFieldReport}
                                              onChange={() => toggleSingleAction("verify:local_close")}
                                              style={{ margin: 0 }}
                                            />
                                            <span>确认闭环</span>
                                          </label>
                                        )}
                                        {visibleSet.has("verify:approve_close") && (
                                          <label
                                            title={hasFieldReport ? "已勾选现场核查上报，不可兼任确认完成并结案" : "含确认完成并结案、未完成退回重做、派发外场核查、缺材料要求补拍"}
                                            style={{
                                              display: "inline-flex",
                                              alignItems: "center",
                                              gap: "5px",
                                              fontSize: "11.5px",
                                              cursor: hasFieldReport ? "not-allowed" : "pointer",
                                              fontWeight: 600,
                                              color: "var(--foreground)",
                                              opacity: hasFieldReport ? 0.45 : 1,
                                            }}
                                          >
                                            <input
                                              type="checkbox"
                                              checked={actions.includes("verify:approve_close")}
                                              disabled={hasFieldReport}
                                              onChange={() => toggleSingleAction("verify:approve_close")}
                                              style={{ margin: 0 }}
                                            />
                                            <span>确认完成并结案</span>
                                          </label>
                                        )}
                                      </>
                                    )}

                                    {tb.k === "voidreview" && (
                                      <div style={{ fontSize: "11.5px", color: "var(--primary)", fontWeight: 600 }}>
                                        ✓ 批准作废 / 驳回作废申请
                                      </div>
                                    )}
                                  </div>
                                )}
                              </div>
                            )
                          })}
                        </div>
                      )}

                      {/* AI 统计：二级页签 */}
                      {isStat && (
                        <div
                          style={{
                            marginLeft: "8px",
                            paddingLeft: "10px",
                            borderLeft: on ? "2px solid rgba(50,109,255,0.35)" : "2px solid var(--border)",
                            display: "flex",
                            flexWrap: "wrap",
                            gap: "6px",
                          }}
                        >
                          {STAT_TABS.map((tb) => {
                            const subOn = on && statTabs.includes(tb.k)
                            return (
                              <label
                                key={tb.k}
                                style={{
                                  display: "inline-flex",
                                  alignItems: "center",
                                  gap: "5px",
                                  padding: "3px 9px",
                                  borderRadius: "6px",
                                  fontSize: "11.5px",
                                  cursor: "pointer",
                                  border: subOn ? "1px solid var(--primary)" : "1px solid var(--border)",
                                  backgroundColor: subOn ? "rgba(50,109,255,0.10)" : "var(--control-bg)",
                                  color: subOn ? "var(--primary)" : "var(--foreground)",
                                  fontWeight: subOn ? 600 : 400,
                                }}
                              >
                                <input
                                  type="checkbox"
                                  checked={subOn}
                                  onChange={() => toggleStatTab(tb.k)}
                                  style={{ margin: 0 }}
                                />
                                <span>{tb.label}</span>
                              </label>
                            )
                          })}
                        </div>
                      )}

                      {/* 治理配置：二级菜单 */}
                      {isCfg && on && (
                        <div
                          style={{
                            marginLeft: "8px",
                            paddingLeft: "10px",
                            borderLeft: "2px solid rgba(50,109,255,0.35)",
                            display: "flex",
                            flexWrap: "wrap",
                            gap: "6px",
                          }}
                        >
                          {CFG_SUB_PAGES.map((pg) => {
                            const subOn = configPages.includes(pg.k)
                            return (
                              <label
                                key={pg.k}
                                style={{
                                  display: "inline-flex",
                                  alignItems: "center",
                                  gap: "5px",
                                  padding: "3px 9px",
                                  borderRadius: "6px",
                                  fontSize: "11.5px",
                                  cursor: "pointer",
                                  border: subOn ? "1px solid var(--primary)" : "1px solid var(--border)",
                                  backgroundColor: subOn ? "rgba(50,109,255,0.10)" : "var(--control-bg)",
                                  color: subOn ? "var(--primary)" : "var(--foreground)",
                                  fontWeight: subOn ? 600 : 400,
                                }}
                              >
                                <input
                                  type="checkbox"
                                  checked={subOn}
                                  onChange={() => toggleCfgPage(pg.k)}
                                  style={{ margin: 0 }}
                                />
                                <span>{pg.label}</span>
                              </label>
                            )
                          })}
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
            </div>

            {/* 分区 3：治理 App 端配置（总开关 + 2 套固定独立导航形态二选一 + 形态专属扩展权限） */}
            <div style={sectionCard}>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px", flexWrap: "wrap" }}>
                <div style={{ display: "inline-flex", alignItems: "center", gap: "8px" }}>
                  <span style={{ width: 4, height: 14, borderRadius: 2, backgroundColor: "#0B9289" }} />
                  <span style={{ fontSize: "12.5px", fontWeight: 800, color: "var(--foreground)" }}>3. 治理 App 端配置</span>
                  {platformBadge("App")}
                  {appPreview.badge}
                </div>
                <label
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "6px",
                    fontSize: "12px",
                    fontWeight: 700,
                    color: appMode !== "none" ? "#0B9289" : "var(--muted-foreground)",
                    cursor: "pointer",
                  }}
                >
                  <input
                    type="checkbox"
                    checked={appMode !== "none"}
                    onChange={(e) => switchAppMode(e.target.checked ? "5tab" : "none")}
                    style={{ margin: 0 }}
                  />
                  <span>{appMode !== "none" ? "已开通 App 端" : "未开通 App 端"}</span>
                </label>
              </div>

              {appMode === "none" ? (
                <div
                  style={{
                    padding: "12px",
                    borderRadius: "8px",
                    border: "1px dashed var(--border-strong)",
                    backgroundColor: "var(--card)",
                    fontSize: "12px",
                    color: "var(--muted-foreground)",
                    textAlign: "center",
                  }}
                >
                  当前角色仅使用 Web 端；勾选右上角「已开通 App 端」即可选择 5 Tab 或 3 Tab 导航形态。
                </div>
              ) : (
                <>
                  {/* 第一步：2 套独立导航形态互斥单选卡 */}
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "8px" }}>
                    {[
                      {
                        k: "5tab" as const,
                        title: "5 Tab · 态势管理版",
                        accent: "var(--primary)",
                        bg: "rgba(50,109,255,0.06)",
                        border: "rgba(50,109,255,0.45)",
                        tabs: ["⌂ 首页", "⚡ 预警", "✦ Chat", "▤ 统计", "● 我的"],
                        hint: "适用于领导、调度与单位管理人员",
                      },
                      {
                        k: "3tab" as const,
                        title: "3 Tab · 一线作业版",
                        accent: "#0B9289",
                        bg: "rgba(36,214,210,0.07)",
                        border: "rgba(11,146,137,0.45)",
                        tabs: ["◫ 概览", "✓ 任务", "● 我的"],
                        hint: "适用于一线处置员、外场监督员",
                      },
                    ].map((opt) => {
                      const active = appMode === opt.k
                      return (
                        <button
                          key={opt.k}
                          type="button"
                          onClick={() => switchAppMode(opt.k)}
                          style={{
                            textAlign: "left",
                            padding: "10px 12px",
                            borderRadius: "9px",
                            cursor: "pointer",
                            border: active ? `1.5px solid ${opt.border}` : "1px solid var(--border)",
                            backgroundColor: active ? opt.bg : "var(--card)",
                            display: "flex",
                            flexDirection: "column",
                            gap: "6px",
                            transition: "all 120ms ease",
                          }}
                        >
                          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "6px" }}>
                            <span style={{ display: "inline-flex", alignItems: "center", gap: "6px", fontSize: "12.5px", fontWeight: 800, color: active ? opt.accent : "var(--foreground)" }}>
                              <span
                                style={{
                                  width: 14,
                                  height: 14,
                                  borderRadius: "50%",
                                  border: `1.5px solid ${active ? opt.accent : "var(--border-strong)"}`,
                                  display: "inline-flex",
                                  alignItems: "center",
                                  justifyContent: "center",
                                  flexShrink: 0,
                                }}
                              >
                                {active && <span style={{ width: 7, height: 7, borderRadius: "50%", backgroundColor: opt.accent }} />}
                              </span>
                              {opt.title}
                            </span>
                            <span style={{ fontSize: "10.5px", color: "var(--muted-foreground)" }}>固定底栏</span>
                          </div>
                          <div style={{ display: "flex", alignItems: "center", gap: "4px", flexWrap: "wrap" }}>
                            {opt.tabs.map((lb) => (
                              <span
                                key={lb}
                                style={{
                                  fontSize: "10.5px",
                                  padding: "2px 6px",
                                  borderRadius: "5px",
                                  fontWeight: active ? 700 : 500,
                                  backgroundColor: active ? "var(--card)" : "var(--control-bg)",
                                  border: active ? `1px solid ${opt.border}` : "1px solid var(--border)",
                                  color: active ? opt.accent : "var(--muted-foreground)",
                                }}
                              >
                                {lb}
                              </span>
                            ))}
                          </div>
                          <div style={{ fontSize: "11px", color: "var(--muted-foreground)" }}>{opt.hint}</div>
                        </button>
                      )
                    })}
                  </div>

                  {/* 第二步：当前形态扩展权限 */}
                  <div
                    style={{
                      borderRadius: "8px",
                      border: "1px solid var(--border)",
                      backgroundColor: "var(--card)",
                      padding: "10px 12px",
                      display: "flex",
                      flexDirection: "column",
                      gap: "7px",
                    }}
                  >
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px" }}>
                      <span style={{ fontSize: "11.5px", fontWeight: 800, color: "var(--foreground)" }}>
                        {appMode === "5tab" ? "5 Tab 形态扩展权限（可选补充）" : "3 Tab 形态作业权限（独立开关，至少选 1 项）"}
                      </span>
                      <span style={{ fontSize: "11px", color: "var(--muted-foreground)" }}>
                        {appMode === "5tab" ? "事件查看 / 事件派发 / 事件处置" : "事件上报 / 事件处置 / 外场核查"}
                      </span>
                    </div>

                    {appMode === "5tab" ? (
                      <>
                        {/* 5 Tab - 1：事件查看 */}
                        <div
                          style={{
                            borderRadius: "7px",
                            border: hasAppEventView ? "1px solid rgba(50,109,255,0.34)" : "1px solid var(--border)",
                            backgroundColor: hasAppEventView ? "rgba(50,109,255,0.04)" : "var(--control-bg)",
                            padding: "7px 10px",
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "space-between",
                            gap: "8px",
                            flexWrap: "wrap",
                          }}
                        >
                          <label style={{ display: "inline-flex", alignItems: "center", gap: "6px", cursor: "pointer", fontSize: "12px", fontWeight: hasAppEventView ? 700 : 500, color: hasAppEventView ? "var(--foreground)" : "var(--muted-foreground)" }}>
                            <input
                              type="checkbox"
                              checked={hasAppEventView}
                              onChange={() => {
                                if (hasAppEventView) {
                                  setActions((p) => removeCodes(p, ["app:event_view", "app:warn_dispatch"]))
                                } else {
                                  setActions((p) => addCodes(p, ["app:event_view"]))
                                }
                              }}
                              style={{ margin: 0 }}
                            />
                            <span>事件查看</span>
                          </label>
                          <span style={{ fontSize: "11px", color: hasAppEventView ? "var(--primary)" : "var(--muted-foreground)" }}>
                            {hasAppEventView ? "✓ 在预警与事件详情查看流转进展与现场影像" : "仅查看态势汇总，不可点开事件明细"}
                          </span>
                        </div>

                        {/* 5 Tab - 2：事件派发 */}
                        <div
                          style={{
                            borderRadius: "7px",
                            border: hasAppWarnDispatch ? "1px solid rgba(50,109,255,0.34)" : "1px solid var(--border)",
                            backgroundColor: hasAppWarnDispatch ? "rgba(50,109,255,0.04)" : "var(--control-bg)",
                            padding: "7px 10px",
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "space-between",
                            gap: "8px",
                            flexWrap: "wrap",
                          }}
                        >
                          <label style={{ display: "inline-flex", alignItems: "center", gap: "6px", cursor: "pointer", fontSize: "12px", fontWeight: hasAppWarnDispatch ? 700 : 500, color: hasAppWarnDispatch ? "var(--foreground)" : "var(--muted-foreground)" }}>
                            <input
                              type="checkbox"
                              checked={hasAppWarnDispatch}
                              onChange={() => {
                                if (hasAppWarnDispatch) {
                                  setActions((p) => removeCodes(p, ["app:warn_dispatch"]))
                                } else {
                                  setActions((p) => addCodes(p, ["app:event_view", "app:warn_dispatch"]))
                                }
                              }}
                              style={{ margin: 0 }}
                            />
                            <span>事件派发</span>
                          </label>
                          <span style={{ fontSize: "11px", color: hasAppWarnDispatch ? "var(--primary)" : "var(--muted-foreground)" }}>
                            {hasAppWarnDispatch ? "✓ 预警详情支持掌上派发至责任单位/经办人" : "勾选时自动联动开通「事件查看」"}
                          </span>
                        </div>

                        {/* 5 Tab - 3：事件处置 */}
                        <div
                          style={{
                            borderRadius: "7px",
                            border: hasAppDispose ? "1px solid rgba(50,109,255,0.34)" : "1px solid var(--border)",
                            backgroundColor: hasAppDispose ? "rgba(50,109,255,0.04)" : "var(--control-bg)",
                            padding: "7px 10px",
                            display: "flex",
                            flexDirection: "column",
                            gap: "6px",
                          }}
                        >
                          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px" }}>
                            <label style={{ display: "inline-flex", alignItems: "center", gap: "6px", cursor: "pointer", fontSize: "12px", fontWeight: hasAppDispose ? 700 : 500, color: hasAppDispose ? "var(--foreground)" : "var(--muted-foreground)" }}>
                              <input
                                type="checkbox"
                                checked={hasAppDispose}
                                onChange={() => {
                                  if (hasAppDispose) {
                                    setActions((p) => removeCodes(p, APP_DISPOSE_CODES))
                                  } else {
                                    const defaults = APP_DISPOSE_CODES.filter((c) => visibleSet.has(c))
                                    setActions((p) => addCodes(p, ["app:event_view", ...defaults]))
                                  }
                                }}
                                style={{ margin: 0 }}
                              />
                              <span>事件处置</span>
                            </label>
                            <span style={{ fontSize: "11px", color: hasAppDispose ? "var(--primary)" : "var(--muted-foreground)" }}>
                              {hasAppDispose ? "✓ 预警/详情页可直接认领并提交处置反馈" : "允许管理者在移动端直接参与现场处置"}
                            </span>
                          </div>

                          {hasAppDispose && (
                            <div style={{ paddingTop: "5px", borderTop: "1px dashed var(--border)", display: "flex", alignItems: "center", gap: "12px", flexWrap: "wrap" }}>
                              <label style={{ display: "inline-flex", alignItems: "center", gap: "5px", fontSize: "11.5px", cursor: "pointer", fontWeight: 600, color: "var(--foreground)" }}>
                                <input type="checkbox" checked={actions.includes("dispose:execute")} onChange={() => toggleSingleAction("dispose:execute")} style={{ margin: 0 }} />
                                <span>提交处置反馈</span>
                              </label>
                              {visibleSet.has("app:dispose_supplement") && (
                                <label style={{ display: "inline-flex", alignItems: "center", gap: "5px", fontSize: "11.5px", cursor: "pointer", fontWeight: 600, color: "var(--foreground)" }}>
                                  <input type="checkbox" checked={actions.includes("app:dispose_supplement")} onChange={() => toggleSingleAction("app:dispose_supplement")} style={{ margin: 0 }} />
                                  <span>提交补齐材料</span>
                                </label>
                              )}
                              {visibleSet.has("app:dispose_void_apply") && (
                                <label style={{ display: "inline-flex", alignItems: "center", gap: "5px", fontSize: "11.5px", cursor: "pointer", fontWeight: 600, color: "var(--foreground)" }}>
                                  <input type="checkbox" checked={actions.includes("app:dispose_void_apply")} onChange={() => toggleSingleAction("app:dispose_void_apply")} style={{ margin: 0 }} />
                                  <span>申请作废</span>
                                </label>
                              )}
                            </div>
                          )}
                        </div>
                      </>
                    ) : (
                      <>
                        {/* 3 Tab - 1：事件上报 */}
                        <div
                          style={{
                            borderRadius: "7px",
                            border: hasAppReport ? "1px solid rgba(11,146,137,0.34)" : "1px solid var(--border)",
                            backgroundColor: hasAppReport ? "rgba(36,214,210,0.05)" : "var(--control-bg)",
                            padding: "7px 10px",
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "space-between",
                            gap: "8px",
                            flexWrap: "wrap",
                          }}
                        >
                          <label style={{ display: "inline-flex", alignItems: "center", gap: "6px", cursor: "pointer", fontSize: "12px", fontWeight: hasAppReport ? 700 : 500, color: hasAppReport ? "var(--foreground)" : "var(--muted-foreground)" }}>
                            <input
                              type="checkbox"
                              checked={hasAppReport}
                              onChange={() => {
                                setErr("")
                                if (hasAppReport) setActions((p) => removeCodes(p, ["app:report"]))
                                else setActions((p) => addCodes(p, ["app:report"]))
                              }}
                              style={{ margin: 0 }}
                            />
                            <span>事件上报</span>
                          </label>
                          <span style={{ fontSize: "11px", color: hasAppReport ? "#0B9289" : "var(--muted-foreground)" }}>
                            {hasAppReport ? "✓ 概览页露出「快速上报」+ 我的上报进度" : "独立开关，开启后支持巡查拍照上报"}
                          </span>
                        </div>

                        {/* 3 Tab - 2：事件处置（与外场核查互斥） */}
                        {(() => {
                          const disposeDisabled = hasAppFieldVerify
                          return (
                            <div
                              title={disposeDisabled ? "已勾选外场核查，处置与外场核查互斥，不可同角色兼任" : undefined}
                              style={{
                                borderRadius: "7px",
                                border: hasAppDispose ? "1px solid rgba(11,146,137,0.34)" : "1px solid var(--border)",
                                backgroundColor: hasAppDispose ? "rgba(36,214,210,0.05)" : "var(--control-bg)",
                                padding: "7px 10px",
                                display: "flex",
                                flexDirection: "column",
                                gap: "6px",
                                opacity: disposeDisabled ? 0.48 : 1,
                              }}
                            >
                              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px" }}>
                                <label style={{ display: "inline-flex", alignItems: "center", gap: "6px", cursor: disposeDisabled ? "not-allowed" : "pointer", fontSize: "12px", fontWeight: hasAppDispose ? 700 : 500, color: hasAppDispose ? "var(--foreground)" : "var(--muted-foreground)" }}>
                                  <input
                                    type="checkbox"
                                    checked={hasAppDispose}
                                    disabled={disposeDisabled}
                                    onChange={() => {
                                      if (disposeDisabled) return
                                      setErr("")
                                      if (hasAppDispose) {
                                        setActions((p) => removeCodes(p, APP_DISPOSE_CODES))
                                      } else {
                                        const defaults = APP_DISPOSE_CODES.filter((c) => visibleSet.has(c))
                                        setActions((p) => addCodes(p, defaults))
                                      }
                                    }}
                                    style={{ margin: 0 }}
                                  />
                                  <span>事件处置</span>
                                </label>
                                <span style={{ fontSize: "11px", color: disposeDisabled ? "var(--amber)" : "var(--muted-foreground)" }}>
                                  {disposeDisabled ? "与外场核查互斥" : "一线处置员认领与现场反馈"}
                                </span>
                              </div>

                              {hasAppDispose && (
                                <div style={{ paddingTop: "5px", borderTop: "1px dashed var(--border)", display: "flex", alignItems: "center", gap: "12px", flexWrap: "wrap" }}>
                                  <label style={{ display: "inline-flex", alignItems: "center", gap: "5px", fontSize: "11.5px", cursor: "pointer", fontWeight: 600, color: "var(--foreground)" }}>
                                    <input type="checkbox" checked={actions.includes("dispose:execute")} onChange={() => toggleSingleAction("dispose:execute")} style={{ margin: 0 }} />
                                    <span>提交处置反馈</span>
                                  </label>
                                  {visibleSet.has("app:dispose_supplement") && (
                                    <label style={{ display: "inline-flex", alignItems: "center", gap: "5px", fontSize: "11.5px", cursor: "pointer", fontWeight: 600, color: "var(--foreground)" }}>
                                      <input type="checkbox" checked={actions.includes("app:dispose_supplement")} onChange={() => toggleSingleAction("app:dispose_supplement")} style={{ margin: 0 }} />
                                      <span>提交补齐材料</span>
                                    </label>
                                  )}
                                  {visibleSet.has("app:dispose_void_apply") && (
                                    <label style={{ display: "inline-flex", alignItems: "center", gap: "5px", fontSize: "11.5px", cursor: "pointer", fontWeight: 600, color: "var(--foreground)" }}>
                                      <input type="checkbox" checked={actions.includes("app:dispose_void_apply")} onChange={() => toggleSingleAction("app:dispose_void_apply")} style={{ margin: 0 }} />
                                      <span>申请作废</span>
                                    </label>
                                  )}
                                </div>
                              )}
                            </div>
                          )
                        })()}

                        {/* 3 Tab - 3：外场核查（与事件处置及 Web 端终审互斥） */}
                        {visibleSet.has("verify:field_feedback") && (() => {
                          const fieldDisabled = hasAppDispose || hasFinalClose
                          return (
                            <div
                              title={fieldDisabled ? "已勾选事件处置或 Web 端审核/终审权限，不可兼任外场核查" : "监督员承接外场核查任务并拍照提交核查上报"}
                              style={{
                                borderRadius: "7px",
                                border: hasAppFieldVerify ? "1px solid rgba(11,146,137,0.34)" : "1px solid var(--border)",
                                backgroundColor: hasAppFieldVerify ? "rgba(36,214,210,0.05)" : "var(--control-bg)",
                                padding: "7px 10px",
                                display: "flex",
                                alignItems: "center",
                                justifyContent: "space-between",
                                gap: "8px",
                                flexWrap: "wrap",
                                opacity: fieldDisabled ? 0.48 : 1,
                              }}
                            >
                              <label style={{ display: "inline-flex", alignItems: "center", gap: "6px", cursor: fieldDisabled ? "not-allowed" : "pointer", fontSize: "12px", fontWeight: hasAppFieldVerify ? 700 : 500, color: hasAppFieldVerify ? "var(--foreground)" : "var(--muted-foreground)" }}>
                                <input
                                  type="checkbox"
                                  checked={hasAppFieldVerify}
                                  disabled={fieldDisabled}
                                  onChange={() => {
                                    if (fieldDisabled) return
                                    setErr("")
                                    if (hasAppFieldVerify) setActions((p) => removeCodes(p, ["verify:field_feedback"]))
                                    else setActions((p) => addCodes(p, ["verify:field_feedback"]))
                                  }}
                                  style={{ margin: 0 }}
                                />
                                <span>外场核查</span>
                              </label>
                              <span style={{ fontSize: "11px", color: fieldDisabled ? "var(--amber)" : hasAppFieldVerify ? "#0B9289" : "var(--muted-foreground)" }}>
                                {fieldDisabled ? "与处置 / Web 审核互斥" : hasAppFieldVerify ? "✓ 承接外场核查任务并拍照上报" : "监督员外场实勘核查上报"}
                              </span>
                            </div>
                          )
                        })()}
                      </>
                    )}

                    <div style={{ fontSize: "11px", color: "var(--muted-foreground)", paddingTop: "3px", borderTop: "1px dashed var(--border)" }}>
                      说明：中心办理与快速办理的「事件审核（自核 / 申请结案 / 属地闭环）」已统一收口至 Web 端「AI 实时治理 → 待核查」，移动端不再提供审核操作。
                    </div>
                  </div>
                </>
              )}
            </div>
          </FormStack>
        </div>

        <div style={{ ...S.drawerFoot, justifyContent: "space-between" }}>
          <span style={{ fontSize: "11.5px", color: "var(--muted-foreground)" }}>
            Web <strong style={{ color: "var(--foreground)" }}>{webMenuCount}</strong> 项 · App <strong style={{ color: "var(--foreground)" }}>{appModules.length}</strong> 项 · 业务动作 <strong style={{ color: "var(--primary)" }}>{visibleActCount}</strong> 项
          </span>
          <div style={{ display: "inline-flex", gap: "8px" }}>
            <button type="button" style={S.btnSecondary} onClick={onClose}>
              取消
            </button>
            <button type="button" style={S.btnPrimary} onClick={save}>
              保存角色配置
            </button>
          </div>
        </div>
      </div>
    </>
  )
}

function RolePage({ goTo: _goTo }: { goTo: (k: string) => void }) {
  const { t, act } = useV20()
  const [kw, setKw] = useState("")
  const [openId, setOpenId] = useState<string | null>(null)
  const [delId, setDelId] = useState<string | null>(null)
  const rows = t.roles.filter((r) => !kw.trim() || r.name.includes(kw.trim()) || (r.desc ?? "").includes(kw.trim()))
  const del = delId ? t.roles.find((r) => r.id === delId) ?? null : null
  const mainWf = getWorkflowProfiles(t).find((w) => w.loopPath === "大循环") ?? getWorkflowProfiles(t)[0]
  const strictVoidOn = mainWf?.enableStrictVoid !== false
  return (
    <div>
      <div style={S.card}>
        <div style={{ ...S.cardHead, justifyContent: "space-between" }}>
          <div style={S.cardTitle}>角色权限（{t.roles.length}）</div>
          <button type="button" style={S.btnPrimary} onClick={() => setOpenId("")}>
            + 新建角色
          </button>
        </div>
        <div style={S.toolbar}>
          <input style={S.search} placeholder="搜索角色名称…" value={kw} onChange={(e) => setKw(e.target.value)} />
        </div>
        <div style={{ overflowX: "auto" }}>
          <table style={S.table}>
            <thead>
              <tr>
                <th style={{ ...S.th, width: "160px" }}>角色名称</th>
                <th style={{ ...S.th, width: "280px" }}>Web 菜单与子页签</th>
                <th style={{ ...S.th, width: "150px" }}>App 形态</th>
                <th style={S.th}>业务操作权限</th>
                <th style={{ ...S.th, textAlign: "right", width: "100px" }}>操作</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const ref = refCheck(t, "role", r.id)
                const appInfo = appModeSummary(r.appModules, r.actions)
                const actList = ACTION_DEFS.filter((a) => r.actions.includes(a.code))
                return (
                  <tr key={r.id}>
                    <td style={S.td} title={r.desc}>
                      <div style={{ fontWeight: 700, fontSize: "13px", color: "var(--foreground)" }}>{r.name}</div>
                    </td>
                    <td style={S.td}>
                      <div style={{ display: "flex", flexWrap: "wrap", gap: "4px" }}>
                        {r.menus.map((m) => {
                          const tag = fmtRoleMenuTag(r, m, strictVoidOn)
                          return (
                            <span
                              key={m}
                              title={tag.tip}
                              style={{
                                fontSize: "11px",
                                padding: "2px 7px",
                                borderRadius: "5px",
                                backgroundColor: "rgba(50,109,255,0.09)",
                                color: "var(--primary)",
                                fontWeight: 600,
                              }}
                            >
                              {tag.text}
                            </span>
                          )
                        })}
                      </div>
                    </td>
                    <td style={S.td}>{appInfo.badge}</td>
                    <td style={S.td}>
                      {actList.length === 0 ? (
                        <span style={{ fontSize: "12px", color: "var(--muted-foreground)" }}>仅管理 / 查看</span>
                      ) : (
                        <div style={{ display: "flex", flexWrap: "wrap", gap: "5px" }}>
                          {actList.map((a) => (
                            <span
                              key={a.code}
                              style={{
                                display: "inline-flex",
                                alignItems: "center",
                                gap: "4px",
                                fontSize: "11px",
                                padding: "2px 8px",
                                borderRadius: "6px",
                                border: "1px solid var(--border)",
                                backgroundColor: "var(--control-bg)",
                                color: "var(--foreground)",
                              }}
                            >
                              <span style={{ fontWeight: 600 }}>{a.name}</span>
                            </span>
                          ))}
                        </div>
                      )}
                    </td>
                    <td style={{ ...S.td, ...S.tdActions }}>
                      <button type="button" style={S.btnLink} onClick={() => setOpenId(r.id)}>
                        编辑
                      </button>
                      <GuardLink check={ref} onGuarded={() => setDelId(r.id)}>
                        删除
                      </GuardLink>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
          {rows.length === 0 ? <div style={S.empty}>暂无角色</div> : null}
        </div>
        {openId !== null ? <RoleDrawer id={openId || null} onClose={() => setOpenId(null)} /> : null}
        {del ? (
          <ConfirmModal
            title="删除角色"
            body={`确认删除角色「${del.name}」？删除后不可恢复。`}
            confirmText="删除"
            onConfirm={() => {
              act.editConfig((tt) => {
                tt.roles = tt.roles.filter((x) => x.id !== del.id)
              })
              setDelId(null)
            }}
            onClose={() => setDelId(null)}
          />
        ) : null}
      </div>
    </div>
  )
}

/* ───────────────────────── 4. 账号（直接绑定 组织 + 角色 + 可选收缩范围，零岗位依赖） ───────────────────────── */

function AccountDrawer({ id, onClose }: { id: string | null; onClose: () => void }) {
  const { t, act } = useV20()
  const editing = id ? t.accounts.find((a) => a.id === id) ?? null : null
  const initRole = resolveAccountRole(t, editing ?? undefined)
  const initEvRefs = editing ? resolveAccountEvents(t, editing) : []
  const initEv = useMemo(() => expandRefsToMinors(t, initEvRefs.length > 0 ? initEvRefs : [{ level: "all" }]), [t, editing])
  const initAreas = editing ? resolveAccountAreas(t, editing) : []

  const [name, setName] = useState(editing?.name ?? "")
  const [phone, setPhone] = useState(editing?.phone ?? "")
  const [orgId, setOrgId] = useState(editing?.orgId ?? t.orgs[0]?.id ?? "")
  const [roleId, setRoleId] = useState(initRole?.id ?? t.roles[0]?.id ?? "")
  const [evAll, setEvAll] = useState(initEv.isAll)
  const [evMinors, setEvMinors] = useState<string[]>(initEv.minors)
  const [areas, setAreas] = useState<string[]>(initAreas.length > 0 ? initAreas : [t.meta.rootArea])
  const [scopeOpen, setScopeOpen] = useState(!initEv.isAll || (initAreas.length > 0 && !initAreas.includes(t.meta.rootArea)))
  const [status, setStatus] = useState(editing?.status ?? "启用")
  const [err, setErr] = useState("")

  const save = () => {
    if (!name.trim()) {
      setErr("请填写姓名")
      return
    }
    if (!/^1\d{10}$/.test(phone.trim())) {
      setErr("请填写 11 位手机号")
      return
    }
    if (t.accounts.some((a) => a.id !== editing?.id && a.phone === phone.trim())) {
      setErr("该手机号已被其他账号使用")
      return
    }
    if (!roleId) {
      setErr("请选择绑定角色")
      return
    }
    if (!evAll && evMinors.length === 0) {
      setErr("自定义承办事件范围时请至少勾选 1 个事件小类，或勾选「全部事件」")
      return
    }
    const nextEvents = evAll ? [] : minorsToEventRefs(false, evMinors)
    const nextAreas = t.meta.hasSubArea === false || areas.includes(t.meta.rootArea) ? [] : areas
    act.editConfig((tt) => {
      if (editing) {
        const a = tt.accounts.find((x) => x.id === editing.id)
        if (a) {
          a.name = name.trim()
          a.phone = phone.trim()
          a.orgId = orgId
          a.roleId = roleId
          a.allowedEvents = nextEvents
          a.allowedAreas = nextAreas
          a.status = status
        }
      } else {
        tt.accounts.push({
          id: nid(),
          name: name.trim(),
          phone: phone.trim(),
          orgId,
          roleId,
          allowedEvents: nextEvents,
          allowedAreas: nextAreas,
          status,
        })
      }
    })
    onClose()
  }
  return (
    <Drawer
      title={editing ? "编辑账号" : "新建账号"}
      onClose={onClose}
      foot={
        <>
          <button type="button" style={S.btnSecondary} onClick={onClose}>
            取消
          </button>
          <button type="button" style={S.btnPrimary} onClick={save}>
            保存
          </button>
        </>
      }
    >
      <FormStack>
        <Field label="姓名" err={err}>
          <input style={S.input} value={name} onChange={(e) => { setName(e.target.value); setErr("") }} placeholder="请输入姓名" />
        </Field>
        <Field label="手机号">
          <input style={S.input} value={phone} onChange={(e) => { setPhone(e.target.value); setErr("") }} placeholder="11 位手机号" />
        </Field>
        <Field label="所属组织">
          <CfgSelect value={orgId} onChange={(e) => setOrgId(e.target.value)}>
            {t.orgs.map((o) => (
              <option key={o.id} value={o.id}>
                {o.name}（{o.type}）
              </option>
            ))}
          </CfgSelect>
        </Field>
        <Field label="绑定角色">
          <CfgSelect value={roleId} onChange={(e) => setRoleId(e.target.value)}>
            <option value="">请选择角色</option>
            {t.roles.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </CfgSelect>
        </Field>

        <div
          style={{
            borderRadius: "10px",
            border: "1px solid var(--border)",
            backgroundColor: "var(--card-2)",
            padding: "10px 12px",
            display: "flex",
            flexDirection: "column",
            gap: "10px",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px" }}>
            <div style={{ fontSize: "12px", fontWeight: 700, color: "var(--foreground)" }}>
              负责范围 <span style={{ fontWeight: 400, color: "var(--muted-foreground)" }}>（默认本组织全部事件与区域）</span>
            </div>
            <button
              type="button"
              onClick={() => setScopeOpen((v) => !v)}
              style={{ ...S.btnSecondary, height: "26px", padding: "0 10px", fontSize: "11.5px", flexShrink: 0 }}
            >
              {scopeOpen ? "收起 ▴" : "自定义 ▾"}
            </button>
          </div>
          {scopeOpen && (
            <>
              <Field label="负责事件">
                <EventTreeMultiPicker
                  t={t}
                  isAll={evAll}
                  selectedMinors={evMinors}
                  allowAll
                  onChange={(nextAll, nextMinors) => {
                    setEvAll(nextAll)
                    setEvMinors(nextMinors)
                  }}
                />
              </Field>
              {t.meta.hasSubArea !== false && (
                <Field label="负责区域">
                  <SpatialMultiPicker t={t} selected={areas} onChange={setAreas} />
                </Field>
              )}
            </>
          )}
        </div>

        <Field label="状态">
          <Switch on={status === "启用"} onChange={(v) => setStatus(v ? "启用" : "停用")} label="启用" />
        </Field>
      </FormStack>
    </Drawer>
  )
}

function AccountPage({ goTo: _goTo }: { goTo: (k: string) => void }) {
  const { t, act } = useV20()
  const [kw, setKw] = useState("")
  const [openId, setOpenId] = useState<string | null>(null)
  const [delId, setDelId] = useState<string | null>(null)
  const rows = t.accounts.filter((a) => {
    const q = kw.trim()
    if (!q) return true
    const roleName = resolveAccountRole(t, a)?.name ?? ""
    const orgName = t.orgs.find((o) => o.id === a.orgId)?.name ?? ""
    return a.name.includes(q) || a.phone.includes(q) || roleName.includes(q) || orgName.includes(q)
  })
  const del = delId ? t.accounts.find((a) => a.id === delId) ?? null : null
  return (
    <div>
      <div style={S.card}>
        <div style={{ ...S.cardHead, justifyContent: "space-between" }}>
          <div style={S.cardTitle}>人员账号（{t.accounts.length}）</div>
          <button type="button" style={S.btnPrimary} onClick={() => setOpenId("")}>
            + 新建账号
          </button>
        </div>
        <div style={S.toolbar}>
          <input style={S.search} placeholder="搜索姓名 / 手机号 / 所属组织 / 角色" value={kw} onChange={(e) => setKw(e.target.value)} />
        </div>
        <div style={{ overflowX: "auto" }}>
          <table style={S.table}>
            <thead>
              <tr>
                <th style={S.th}>姓名</th>
                <th style={S.th}>手机号</th>
                <th style={S.th}>所属组织</th>
                <th style={S.th}>绑定角色</th>
                <th style={S.th}>负责范围</th>
                <th style={S.th}>状态</th>
                <th style={{ ...S.th, textAlign: "right" }}>操作</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((a) => {
                const role = resolveAccountRole(t, a)
                const evs = resolveAccountEvents(t, a)
                const ars = resolveAccountAreas(t, a)
                const evLabel = fmtEventRefs(evs)
                const arLabel =
                  t.meta.hasSubArea === false
                    ? "全景区通用"
                    : ars.length === 0 || ars.includes(t.meta.rootArea)
                      ? "继承组织辖区"
                      : ars.join("、")
                return (
                  <tr key={a.id}>
                    <td style={{ ...S.td, ...S.tdName }}>{a.name}</td>
                    <td style={{ ...S.td, fontFamily: "JetBrains Mono, monospace" }}>{a.phone}</td>
                    <td style={S.td}>{t.orgs.find((o) => o.id === a.orgId)?.name ?? "—"}</td>
                    <td style={S.td}>
                      {role ? chipOf(role.name, "var(--primary)", "rgba(50,109,255,0.10)") : "—"}
                    </td>
                    <td style={{ ...S.td, fontSize: "11.5px", color: "var(--muted-foreground)" }}>
                      <span>{evLabel}</span>
                      <span style={{ margin: "0 5px", opacity: 0.5 }}>·</span>
                      <span>{arLabel}</span>
                    </td>
                    <td style={S.td}>
                      <Chip status={a.status} />
                    </td>
                    <td style={{ ...S.td, ...S.tdActions }}>
                      <button type="button" style={S.btnLink} onClick={() => setOpenId(a.id)}>
                        编辑
                      </button>
                      <button type="button" style={S.btnLinkDanger} onClick={() => setDelId(a.id)}>
                        删除
                      </button>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
          {rows.length === 0 ? <div style={S.empty}>暂无账号</div> : null}
        </div>
        {openId !== null ? <AccountDrawer id={openId || null} onClose={() => setOpenId(null)} /> : null}
        {del ? (
          <ConfirmModal
            title="删除账号"
            body={`确认删除账号「${del.name}」？删除后不可恢复。`}
            confirmText="删除"
            onConfirm={() => {
              act.editConfig((tt) => {
                tt.accounts = tt.accounts.filter((x) => x.id !== del.id)
              })
              setDelId(null)
            }}
            onClose={() => setDelId(null)}
          />
        ) : null}
      </div>
    </div>
  )
}

/* ───────────────────────── 5. 派发规则（事件大类/小类多选 + 冲突置灰 + 清晰「默认责任单位」 + 试算抽屉合并） ───────────────────────── */

function RuleDrawer({ id, onClose }: { id: string | null; onClose: () => void }) {
  const { t, act } = useV20()
  const editing = id ? t.rules.find((r) => r.id === id) ?? null : null
  const [source, setSource] = useState(editing?.source ?? SOURCE_OPTIONS[0])

  const initEv = useMemo(() => expandRefsToMinors(t, editing ? ruleEventsOf(editing) : []), [t, editing])
  const [evAll, setEvAll] = useState<boolean>(editing ? initEv.isAll : false)
  const [evMinors, setEvMinors] = useState<string[]>(editing ? initEv.minors : [])

  const [area, setArea] = useState(editing?.area ?? t.meta.rootArea)
  const [path, setPath] = useState<LoopPath>(editing?.path ?? "大循环")
  const [orgMode, setOrgMode] = useState<"auto_spatial" | "fixed" | "manual">(() => {
    const raw = editing?.org ?? "auto_spatial"
    if (raw === "auto_spatial") return "auto_spatial"
    if (raw === "manual") return "manual"
    return "fixed"
  })
  const execOrgs = useMemo(
    () => t.orgs.filter((o) => o.parentId !== null || t.orgs.length === 1),
    [t.orgs],
  )
  const [fixedOrgId, setFixedOrgId] = useState<string>(() => {
    const raw = editing?.org ?? ""
    return raw && raw !== "auto_spatial" && raw !== "manual" ? raw : (execOrgs[0]?.id ?? "")
  })
  const [err, setErr] = useState("")

  // 计算同来源 + 同空间下已被其他规则占用的具体小类（直接置灰防局部重叠冲突！）
  const occupiedMap = useMemo(() => {
    const map = new Map<string, string>()
    for (const r of t.rules) {
      if (r.id === editing?.id) continue
      if (r.source !== source || r.area !== area) continue
      const refs = ruleEventsOf(r)
      if (refs.some((e) => e.level === "all" || e.level === "none")) continue
      const exp = expandRefsToMinors(t, refs)
      const targetLabel = ruleOrgDisplay(t, r.org)
      for (const m of exp.minors) {
        map.set(m, `已配：${targetLabel}`)
      }
    }
    return map
  }, [t, editing?.id, source, area])

  const hasAllDup = useMemo(() => {
    if (!evAll) return false
    return t.rules.some(
      (r) => r.id !== editing?.id && r.source === source && r.area === area && ruleEventsOf(r).some((e) => e.level === "all" || e.level === "none"),
    )
  }, [t.rules, editing?.id, evAll, source, area])

  const save = () => {
    if (!evAll && evMinors.length === 0) {
      setErr("请至少勾选 1 个适用事件小类，或勾选「全部事件」")
      return
    }
    if (hasAllDup) {
      setErr("当前来源与空间下已存在「全部事件」兜底规则，请勿重复创建")
      return
    }
    if (path === "小循环" && orgMode === "manual") {
      setErr("快速办理（免中心受理）必须指定默认责任单位或按属地自动匹配")
      return
    }
    const finalOrg = orgMode === "auto_spatial" ? "auto_spatial" : orgMode === "manual" ? "manual" : fixedOrgId
    const nextEvents = minorsToEventRefs(evAll, evMinors)
    act.editConfig((tt) => {
      if (editing) {
        const r = tt.rules.find((x) => x.id === editing.id)
        if (r) {
          r.source = source
          r.event = nextEvents[0]
          r.events = nextEvents
          r.area = area
          r.path = path
          r.org = finalOrg
        }
      } else {
        tt.rules.push({ id: nid(), source, event: nextEvents[0], events: nextEvents, area, path, org: finalOrg })
      }
    })
    onClose()
  }

  return (
    <Drawer
      title={editing ? "编辑派发规则" : "新建派发规则"}
      onClose={onClose}
      foot={
        <>
          <button type="button" style={S.btnSecondary} onClick={onClose}>
            取消
          </button>
          <button type="button" style={S.btnPrimary} onClick={save}>
            保存规则
          </button>
        </>
      }
    >
      <FormStack>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px" }}>
          <Field label="线索来源">
            <CfgSelect value={source} onChange={(e) => { setSource(e.target.value); setErr("") }}>
              {sourceOptionsForTenant(t).map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </CfgSelect>
          </Field>
          {t.meta.hasSubArea !== false ? (
            <Field label="适用空间单元">
              <CfgSelect value={area} onChange={(e) => { setArea(e.target.value); setErr("") }}>
                <option value="不限">不限（全域通配）</option>
                <option value={t.meta.rootArea}>{t.meta.rootArea}</option>
                {tenantSpatialOptions(t)
                  .filter((x) => x !== t.meta.rootArea)
                  .map((x) => (
                    <option key={x} value={x}>
                      {x}
                    </option>
                  ))}
              </CfgSelect>
            </Field>
          ) : (
            <Field label="适用范围（未划分片区）">
              <div style={{ ...S.input, display: "flex", alignItems: "center", color: "var(--muted-foreground)", backgroundColor: "var(--card-2)" }}>
                {t.meta.rootArea}（全域直管）
              </div>
            </Field>
          )}
        </div>

        <Field label="适用事件类型（支持多选大类 / 小类）" hint="同来源+同空间已配置的小类自动标灰防冲突">
          <EventTreeMultiPicker
            t={t}
            allowAll
            isAll={evAll}
            selectedMinors={evMinors}
            occupiedMap={occupiedMap}
            onChange={(nextAll, nextMinors) => {
              setEvAll(nextAll)
              setEvMinors(nextMinors)
              setErr("")
            }}
          />
        </Field>

        <Field label="流转办理模式">
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "8px" }}>
            <div
              onClick={() => setPath("大循环")}
              style={{
                padding: "9px 11px",
                borderRadius: "8px",
                cursor: "pointer",
                border: path === "大循环" ? "1.5px solid var(--primary)" : "1px solid var(--border)",
                backgroundColor: path === "大循环" ? "rgba(50,109,255,0.08)" : "var(--control-bg)",
              }}
            >
              <div style={{ fontSize: "12px", fontWeight: 700, color: path === "大循环" ? "var(--primary)" : "var(--foreground)" }}>
                经中心受理派发
              </div>
              <div style={{ fontSize: "10.5px", color: "var(--muted-foreground)", marginTop: "2px" }}>
                进中心待受理池，Agent 预填默认责任单位供人工核定
              </div>
            </div>
            <div
              onClick={() => {
                setPath("小循环")
                if (orgMode === "manual") setOrgMode("auto_spatial")
              }}
              style={{
                padding: "9px 11px",
                borderRadius: "8px",
                cursor: "pointer",
                border: path === "小循环" ? "1.5px solid #0B9289" : "1px solid var(--border)",
                backgroundColor: path === "小循环" ? "rgba(36,214,210,0.09)" : "var(--control-bg)",
              }}
            >
              <div style={{ fontSize: "12px", fontWeight: 700, color: path === "小循环" ? "#0B9289" : "var(--foreground)" }}>
                快速办理
              </div>
              <div style={{ fontSize: "10.5px", color: "var(--muted-foreground)", marginTop: "2px" }}>
                免中心受理，直接派达责任单位处置并由属地闭环核查
              </div>
            </div>
          </div>
        </Field>

        <Field label="默认责任单位（派发目标）" hint="决定命中规则后推荐或直派给哪个责任单位" err={err}>
          <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
            <CfgSelect
              value={t.meta.hasSubArea === false && orgMode === "auto_spatial" ? "fixed" : orgMode}
              onChange={(e) => {
                setOrgMode(e.target.value as "auto_spatial" | "fixed" | "manual")
                setErr("")
              }}
            >
              {t.meta.hasSubArea !== false && <option value="auto_spatial">按事件发生地自动匹配属地街道/片区</option>}
              <option value="fixed">指定固定责任部门 / 单位（如职能部门或委办局）</option>
              {path === "大循环" && <option value="manual">不预设（交由中心受理员人工研判指定）</option>}
            </CfgSelect>
            {orgMode === "fixed" && (
              <CfgSelect value={fixedOrgId} onChange={(e) => setFixedOrgId(e.target.value)}>
                {execOrgs.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name}（{o.type}）
                  </option>
                ))}
              </CfgSelect>
            )}
          </div>
        </Field>

        <div style={S.cardNote}>
          命中优先级：具体小类 &gt; 大类 &gt; 全部事件；具体街道/片区 &gt; 全域 &gt; 不限。
        </div>
      </FormStack>
    </Drawer>
  )
}

/** 派单验证抽屉（常驻在「事件办理规则」和「办理流程」右上角，直接输出大白话办理去向与原因） */
function RuleSimDrawer({ onClose, initialMinor }: { onClose: () => void; initialMinor?: string }) {
  const { t } = useV20()
  const enabledStds = t.stds.filter((s) => s.status === "启用")
  const hasSubArea = t.meta.hasSubArea !== false
  const unitTerm = t.meta.unitTerm ?? (t.meta.template === "scenic" ? "片区" : "街道")
  const subAreas = useMemo(
    () => (hasSubArea ? t.orgs.filter((o) => o.type === "街道" || o.type === "游览片区").map((o) => o.name) : [t.meta.rootArea]),
    [t, hasSubArea],
  )
  const workflows = useMemo(() => getWorkflowProfiles(t), [t])
  const mainWf = workflows.find((w) => w.loopPath === "大循环") ?? workflows[0]
  const fastWf = workflows.find((w) => w.loopPath === "小循环")
  const gates = useMemo(() => getRoutingGates(t), [t])

  const [dsrc, setDsrc] = useState(SOURCE_OPTIONS[0])
  const [dminor, setDminor] = useState(initialMinor && enabledStds.some((s) => s.minor === initialMinor) ? initialMinor : (enabledStds[0]?.minor ?? ""))
  const [darea, setDarea] = useState(subAreas[0] ?? t.meta.rootArea)

  const selStd = enabledStds.find((s) => s.minor === dminor) ?? enabledStds[0]
  const effArea = hasSubArea ? darea : t.meta.rootArea
  const result = matchDispatchRule(
    t,
    dsrc,
    { category: selStd?.major ?? "", major: selStd?.major ?? "", minor: selStd?.minor ?? "" },
    effArea,
  )
  const targetOrg = result.org && result.org !== "manual" ? t.orgs.find((o) => o.id === result.org) : undefined
  const pool = targetOrg
    ? resolveDynamicUnitPool(t, targetOrg.id, { category: selStd?.major ?? "", major: selStd?.major ?? "", minor: selStd?.minor ?? "" }, effArea)
    : null

  const explainReason = (() => {
    if (!selStd) return ""
    const stdRt = resolveStdRouting(t, selStd)
    if (result.path === "小循环") {
      const closeDesc = fastWf?.verifyLevel === "zero" ? "处置员提交即自动结案（免审）" : "由责任单位主管审核结案"
      const kpiDesc = fastWf?.kpiScope === "global_kpi" ? "纳入正式绩效考核" : "仅记单位内部台账（不计入上级考核）"
      return `进入「${targetOrg?.name ?? "责任单位"}」待认领列表（当前 ${pool?.eligibleWorkers.length ?? 0} 人可认领），${closeDesc}，${kpiDesc}。`
    }
    let why = ""
    if (!fastWf?.enabled) why = "当前未开启「快速办理」通道，所有事件均由中心统一受理。"
    else if (stdRt.defaultPath !== "小循环") why = `「${selStd.minor}」的办理方式设为「中心受理」。`
    else if (hasSubArea && !gates.enabledFastLoopAreas.includes(effArea) && !gates.enabledFastLoopAreas.includes(t.meta.rootArea)) {
      why = `发生地「${effArea}」尚未勾选开通快速办理。`
    } else if (gates.forceCenterSources.includes(dsrc)) {
      why = `事件来源「${dsrc}」未勾选允许直接派发，需先由中心人工核实。`
    } else {
      why = "该事件未指定固定责任单位，需由中心受理员研判指派。"
    }
    const verifyDesc = mainWf?.verifyLevel === "two_stage_strict" ? "单位自审通过后由中心终审结案" : "单位处置后由中心直接审核结案"
    return `${why}${targetOrg ? `系统已预填推荐责任单位为「${targetOrg.name}」` : "由受理坐席人工选择责任单位"}；后续${verifyDesc}。`
  })()

  // 体检：检查是否有启用事件指向了 0 处置人员的固定单位
  const warnings = useMemo(() => {
    const list: string[] = []
    for (const s of enabledStds) {
      const rt = resolveStdRouting(t, s)
      if (rt.defaultOrgSpec && rt.defaultOrgSpec !== "manual" && rt.defaultOrgSpec !== "auto_spatial") {
        const o = t.orgs.find((x) => x.id === rt.defaultOrgSpec)
        const p = resolveDynamicUnitPool(t, rt.defaultOrgSpec, { category: s.category, major: s.major, minor: s.minor })
        if (o && p.eligibleWorkers.length === 0) {
          list.push(`事件「${s.minor}」指定给「${o.name}」，但该单位下暂无具备处置权限的启用账号`)
        }
      }
    }
    return list
  }, [t, enabledStds])

  return (
    <Drawer
      title="派单验证（模拟真实事件分流去向）"
      onClose={onClose}
      foot={
        <button type="button" style={S.btnPrimary} onClick={onClose}>
          关闭
        </button>
      }
    >
      <FormStack>
        <div style={{ fontSize: "12px", color: "var(--muted-foreground)", lineHeight: 1.6 }}>
          选择任意事件类型、发生位置与上报来源，实时验证系统将自动直派给哪个单位，还是进入中心待受理。
        </div>
        <Field label="事件类型">
          <CfgSelect value={dminor} onChange={(e) => setDminor(e.target.value)}>
            {enabledStds.map((s) => (
              <option key={s.id} value={s.minor}>
                {s.major} · {s.minor}
              </option>
            ))}
          </CfgSelect>
        </Field>
        {hasSubArea && (
          <Field label={`发生${unitTerm}`}>
            <CfgSelect value={darea} onChange={(e) => setDarea(e.target.value)}>
              {subAreas.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </CfgSelect>
          </Field>
        )}
        <Field label="事件来源">
          <CfgSelect value={dsrc} onChange={(e) => setDsrc(e.target.value)}>
            {sourceOptionsForTenant(t).map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </CfgSelect>
        </Field>

        <div
          style={{
            padding: "14px 16px",
            borderRadius: "11px",
            border: result.path === "小循环" ? "1.5px solid rgba(11,146,137,0.45)" : "1.5px solid rgba(50,109,255,0.38)",
            backgroundColor: result.path === "小循环" ? "rgba(36,214,210,0.07)" : "rgba(50,109,255,0.06)",
            display: "flex",
            flexDirection: "column",
            gap: "8px",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
            {result.path === "小循环"
              ? chipOf("⚡ 直接派给责任单位（快速办理）", "#0B9289", "rgba(36,214,210,0.16)")
              : chipOf("🏛️ 进入中心待受理（中心办理）", "var(--primary)", "rgba(50,109,255,0.14)")}
          </div>
          <div style={{ fontSize: "14px", fontWeight: 800, color: "var(--foreground)" }}>
            {result.path === "小循环"
              ? `将直接派给：${targetOrg?.name ?? "责任单位"}`
              : `将进入中心待受理${targetOrg ? `（推荐责任单位：${targetOrg.name}）` : ""}`}
          </div>
          <div style={{ fontSize: "12.5px", color: "var(--foreground)", lineHeight: 1.6 }}>
            {explainReason}
          </div>
        </div>

        <div style={{ paddingTop: "8px", borderTop: "1px solid var(--border)" }}>
          <div style={{ fontSize: "12px", fontWeight: 700, color: "var(--foreground)", marginBottom: "6px" }}>
            配置完整性检查（{warnings.length === 0 ? "全部正常" : `${warnings.length} 项提示`}）
          </div>
          {warnings.length === 0 ? (
            <div style={{ fontSize: "11.5px", color: "var(--green)", padding: "8px 10px", borderRadius: "8px", backgroundColor: "rgba(53,185,133,0.08)" }}>
              ✓ 当前所有事件的默认责任单位与人员配置完整，无派单黑洞风险。
            </div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
              {warnings.map((w, idx) => (
                <div key={idx} style={{ fontSize: "11.5px", padding: "8px 10px", borderRadius: "7px", backgroundColor: "rgba(255,122,66,0.09)", color: "var(--amber)" }}>
                  ⚠️ {w}
                </div>
              ))}
            </div>
          )}
        </div>
      </FormStack>
    </Drawer>
  )
}

interface RuleEvolutionSuggestion {
  id: string
  tag: string
  impact: string
  summary: string
  rule: {
    source: string
    minor: string
    area: string
    path: LoopPath
    org: string
    orgLabel: string
  }
}

function buildRuleEvolutionSuggestions(t: TenantState): RuleEvolutionSuggestion[] {
  const findOrg = (id: string, fallbackName: string) => {
    const o = t.orgs.find((x) => x.id === id) ?? t.orgs.find((x) => x.name.includes(fallbackName)) ?? t.orgs.find((x) => x.parentId !== null) ?? t.orgs[0]
    return { id: o?.id ?? "auto_spatial", name: o?.name ?? fallbackName }
  }

  if (t.meta.id === "dc") {
    const yw = findOrg("o-yw", "永外街道")
    const dhs = findOrg("o-dhs", "东花市街道")
    return [
      {
        id: "evo-dc-1",
        tag: "快速办理沉淀",
        impact: "预计减少 18% 受理耗时",
        summary: `近 14 天有 6 起「群众上报 · 永外街道 · 店外经营」经受理员手工改派至${yw.name}，建议一键沉淀为属地小循环规则，预计减少 18% 受理耗时。`,
        rule: { source: "群众上报", minor: "店外经营", area: "永外街道", path: "小循环", org: yw.id, orgLabel: yw.name },
      },
      {
        id: "evo-dc-2",
        tag: "人工改派收敛",
        impact: "预计缩短 24% 响应时长",
        summary: `近 14 天有 8 起「监督员上报 · 东花市街道 · 共享单车占道」均由人工指定派发至${dhs.name}，建议一键沉淀为快速办理规则，预计缩短 24% 响应时长。`,
        rule: { source: "监督员上报", minor: "共享单车占道", area: "东花市街道", path: "小循环", org: dhs.id, orgLabel: dhs.name },
      },
    ]
  }

  if (t.meta.id === "jhs") {
    const hw = findOrg("o-j-hw", "环卫保洁部")
    const zx = findOrg("o-j-zx", "旅游秩序部")
    return [
      {
        id: "evo-jhs-1",
        tag: "高频改派沉淀",
        impact: "预计减少 22% 调度耗时",
        summary: `近 14 天有 5 起「游客投诉上报 · 枯枝落叶堆积」由人工改派至${hw.name}，建议一键沉淀自动派发规则，预计减少 22% 调度耗时。`,
        rule: { source: "游客投诉上报", minor: "枯枝落叶堆积", area: t.meta.rootArea, path: "小循环", org: hw.id, orgLabel: hw.name },
      },
      {
        id: "evo-jhs-2",
        tag: "部门直派提速",
        impact: "预计缩短 19% 闭环耗时",
        summary: `近 14 天有 7 起「片区日常巡检 · 店外经营」持续由中心手工转发至${zx.name}，建议一键沉淀为部门自闭环规则，预计缩短 19% 闭环耗时。`,
        rule: { source: "片区日常巡检", minor: "店外经营", area: t.meta.rootArea, path: "小循环", org: zx.id, orgLabel: zx.name },
      },
    ]
  }

  if (t.meta.id === "jn") {
    const hw = findOrg("o-n-hw", "江宁环卫集团")
    const ml = findOrg("o-n-ml", "秣陵街道")
    return [
      {
        id: "evo-jn-1",
        tag: "专项直派优化",
        impact: "预计减少 21% 受理耗时",
        summary: `近 14 天有 9 起「摄像头识别 · 东山街道 · 垃圾满溢」经受理员手工改派至${hw.name}，建议一键沉淀专项直派规则，预计减少 21% 受理耗时。`,
        rule: { source: "摄像头识别", minor: "垃圾满溢", area: "东山街道", path: "小循环", org: hw.id, orgLabel: hw.name },
      },
      {
        id: "evo-jn-2",
        tag: "快速办理沉淀",
        impact: "预计缩短 17% 派单时长",
        summary: `近 14 天有 6 起「群众上报 · 秣陵街道 · 店外经营」连续由人工派发至${ml.name}，建议一键沉淀为属地小循环规则，预计缩短 17% 派单时长。`,
        rule: { source: "群众上报", minor: "店外经营", area: "秣陵街道", path: "小循环", org: ml.id, orgLabel: ml.name },
      },
    ]
  }

  // 其他新建租户动态生成 2 条贴合当前组织与事件标准的优化建议
  const enabledStds = t.stds.filter((s) => s.status === "启用")
  const execOrgs = t.orgs.filter((o) => o.parentId !== null)
  const org1 = execOrgs[0] ?? t.orgs[0]
  const org2 = execOrgs[1] ?? org1
  const minor1 = enabledStds[0]?.minor ?? "垃圾满溢"
  const minor2 = enabledStds[1]?.minor ?? enabledStds[0]?.minor ?? "店外经营"
  const subAreas = tenantSpatialOptions(t).filter((x) => x !== t.meta.rootArea)
  const area1 = subAreas[0] ?? t.meta.rootArea
  const area2 = subAreas[1] ?? area1
  return [
    {
      id: `evo-${t.meta.id}-1`,
      tag: "快速办理沉淀",
      impact: "预计减少 18% 受理耗时",
      summary: `近 14 天有 6 起「群众上报 · ${area1} · ${minor1}」经受理员手工改派至${org1?.name ?? "属地单位"}，建议一键沉淀为属地小循环规则。`,
      rule: { source: "群众上报", minor: minor1, area: area1, path: "小循环", org: org1?.id ?? "auto_spatial", orgLabel: org1?.name ?? "按属地自动匹配" },
    },
    {
      id: `evo-${t.meta.id}-2`,
      tag: "高频改派收敛",
      impact: "预计缩短 20% 响应时长",
      summary: `近 14 天有 5 起「监督员上报 · ${area2} · ${minor2}」均由人工指定派发至${org2?.name ?? "责任部门"}，建议一键沉淀为自动派发规则。`,
      rule: { source: "监督员上报", minor: minor2, area: area2, path: "小循环", org: org2?.id ?? "auto_spatial", orgLabel: org2?.name ?? "按属地自动匹配" },
    },
  ]
}

/* ───────────────────────── 5A. 事件办理规则（四合一唯一业务表：立案标准 + 责任单位 + 办理方式 + 时限） ───────────────────────── */

function getStdSla(t: TenantState, minor: string, major: string): { disposal: string; check: string } {
  const exact = t.slas.find((r) => r.events.some((e) => e.level === "minor" && e.value === minor))
  if (exact) return { disposal: exact.disposal ?? "", check: exact.check ?? "" }
  const byMajor = t.slas.find((r) => r.events.some((e) => (e.level === "major" || e.level === "category") && e.value === major))
  if (byMajor) return { disposal: byMajor.disposal ?? "", check: byMajor.check ?? "" }
  const byAll = t.slas.find((r) => r.events.some((e) => e.level === "all"))
  if (byAll) return { disposal: byAll.disposal ?? "", check: byAll.check ?? "" }
  return { disposal: t.defaultSla?.disposal ?? "4", check: t.defaultSla?.check ?? "2" }
}

function upsertStdSla(tt: TenantState, minor: string, disposal: string, check: string) {
  // 先从已有 SlaRow 中移除该 minor，防止同一小类命中两条时限
  for (const row of tt.slas) {
    row.events = row.events.filter((e) => !(e.level === "minor" && e.value === minor))
  }
  tt.slas = tt.slas.filter((r) => r.events.length > 0)
  if (disposal.trim() || check.trim()) {
    tt.slas.push({
      id: nid(),
      events: [{ level: "minor", value: minor }],
      disposal: disposal.trim(),
      check: check.trim(),
    })
  }
}

/** 平台标准订阅事件字典（用于「新增事件办理规则」时大类→小类二级联动下拉选择及默认立案标准自动带出） */
const PLATFORM_EVENT_CATALOG: { major: string; minor: string; criteria: string; materials: string }[] = [
  { major: "市容环境", minor: "垃圾满溢", criteria: "桶站垃圾满溢外溢超过桶容量 1/3，或散落地面超过 2㎡", materials: "清运前、清运后同角度照片" },
  { major: "市容环境", minor: "生活垃圾", criteria: "道路、胡同及公共区域散落袋装或暴露生活垃圾", materials: "清理前、清理后同角度照片" },
  { major: "市容环境", minor: "绿地脏乱", criteria: "绿地内垃圾滞留、暴露渣土未及时清理", materials: "清理前、清理后现场照片" },
  { major: "市容环境", minor: "废弃家具设备", criteria: "公共空间违规弃置大件旧家具、床垫或废弃设备", materials: "清运前、清运后同角度照片" },
  { major: "市容环境", minor: "建筑垃圾", criteria: "街面或公共空间违规倾倒装修渣土、废弃建材", materials: "清运前、清运后同角度照片" },
  { major: "市容环境", minor: "道路不洁", criteria: "路面明显泥沙遗撒、油污或大面积散落废弃物", materials: "清扫冲洗前后同角度照片" },
  { major: "市容环境", minor: "沿街晾挂", criteria: "临街主次干道护栏、树木或店外违规晾晒衣物杂物", materials: "劝导收整前后对比照片" },
  { major: "街面秩序", minor: "店外经营", criteria: "沿街商铺超出门前经营线摆放商品或经营设施", materials: "整改前、整改后同角度照片" },
  { major: "街面秩序", minor: "流动摊贩", criteria: "占用城市道路、广场等公共空间无照流动经营", materials: "劝离前、劝离后现场照片" },
  { major: "街面秩序", minor: "共享单车占道", criteria: "共享单车无序淤积占用盲道、人行道或路口通道", materials: "规整清运前后对比照片" },
  { major: "街面秩序", minor: "非机动车乱停", criteria: "非机动车在禁停区或盲道外无序停放阻碍通行", materials: "规整摆顺前后对比照片" },
  { major: "街面秩序", minor: "违规户外广告", criteria: "未经审批擅自设置灯箱牌匾、占道广告牌或拉横幅", materials: "拆除清理前后同角度照片" },
  { major: "街面秩序", minor: "道路施工", criteria: "占道施工未设规范围挡警示或超期超范围占道作业", materials: "现场核实与整改后照片" },
  { major: "道路与安全", minor: "消防通道堵塞", criteria: "消防通道、疏散通道被车辆或杂物完全阻断", materials: "清理前、清理后现场照片" },
  { major: "道路与安全", minor: "机动车乱停放", criteria: "机动车未按规定停放，占压人行道或消防通道", materials: "违停取证照、整改后照片" },
  { major: "道路与安全", minor: "道路积水", criteria: "降雨或管网外溢导致路面大面积积水影响车辆行人通行", materials: "抽排前、抽排后路面照片" },
  { major: "景区环卫", minor: "枯枝落叶堆积", criteria: "枯枝落叶堆积超 5㎡ 或阻塞游道", materials: "清理前、清理后照片" },
  { major: "设施安全", minor: "栈道护栏破损", criteria: "栈道、护栏松动破损存在坠落风险", materials: "围挡警示照、修复后照片" },
  { major: "公共秩序", minor: "人员聚集", criteria: "重点区域或通道出现异常人员扎堆滞留存在秩序风险", materials: "疏导前、疏导后现场照片" },
]

function EventRuleDrawer({
  id,
  onClose,
  onGoFastScope,
}: {
  id: string | null
  onClose: () => void
  onGoFastScope: () => void
}) {
  const { s, t, act } = useV20()
  const editing: StdRow | null = id ? t.stds.find((x) => x.id === id) ?? null : null
  const hasSubArea = t.meta.hasSubArea !== false
  const unitTerm = t.meta.unitTerm ?? (t.meta.template === "scenic" ? "片区" : "街道")
  const workflows = useMemo(() => getWorkflowProfiles(t), [t])
  const fastWf = workflows.find((w) => w.loopPath === "小循环")
  const fastEnabled = Boolean(fastWf?.enabled)
  const gates = useMemo(() => getRoutingGates(t), [t])

  const candidateOrgs = useMemo(
    () => t.orgs.filter((o) => o.parentId !== null && o.type !== "社区" && o.type !== "一线班组" && o.type !== "科室"),
    [t.orgs],
  )
  const deptOptions = useMemo(
    () => (candidateOrgs.length > 0 ? candidateOrgs : t.orgs.filter((o) => o.parentId !== null)),
    [candidateOrgs, t.orgs],
  )

  // 从该客户的「订阅事件包」+ 已有事件中构建二级联动下拉候选集（防止自由手填导致与算法事件编码不匹配）
  const customerSubMinors = useMemo(() => {
    const cust = s.tenants["seetime"]?.customers?.find((c) => c.id === t.meta.id)
    const set = new Set<string>(cust?.subscribedMinors ?? [])
    for (const row of t.stds) set.add(row.minor)
    if (set.size === 0) {
      for (const item of PLATFORM_EVENT_CATALOG) set.add(item.minor)
    }
    return set
  }, [s.tenants, t.meta.id, t.stds])

  const catalogItems = useMemo(() => {
    const map = new Map<string, { major: string; minor: string; criteria: string; materials: string }>()
    const isScenic = t.meta.template === "scenic"
    for (const item of PLATFORM_EVENT_CATALOG) {
      if (!customerSubMinors.has(item.minor)) continue
      const adaptedMajor =
        isScenic && item.major === "市容环境"
          ? "景区环卫"
          : isScenic && item.major === "街面秩序"
            ? "游览秩序"
            : isScenic && item.major === "道路与安全"
              ? "设施安全"
              : item.major
      map.set(item.minor, { ...item, major: adaptedMajor })
    }
    for (const row of t.stds) {
      if (!map.has(row.minor)) {
        map.set(row.minor, { major: row.major, minor: row.minor, criteria: row.criteria, materials: row.materials })
      } else {
        const cur = map.get(row.minor)!
        map.set(row.minor, { ...cur, major: row.major })
      }
    }
    return Array.from(map.values())
  }, [customerSubMinors, t.meta.template, t.stds])

  const configuredMinorSet = useMemo(
    () => new Set(t.stds.filter((x) => x.id !== editing?.id).map((x) => x.minor)),
    [t.stds, editing?.id],
  )

  const majorOptions = useMemo(
    () => Array.from(new Set(catalogItems.map((x) => x.major))),
    [catalogItems],
  )

  const defaultNewItem = useMemo(
    () => catalogItems.find((x) => !configuredMinorSet.has(x.minor)) ?? catalogItems[0],
    [catalogItems, configuredMinorSet],
  )

  const initRoute = useMemo(
    () =>
      editing
        ? resolveStdRouting(t, editing)
        : {
            defaultPath: (fastEnabled ? "小循环" : "大循环") as LoopPath,
            defaultOrgSpec: hasSubArea ? "auto_spatial" : (deptOptions[0]?.id ?? "manual"),
          },
    [t, editing, fastEnabled, hasSubArea, deptOptions],
  )
  const initSla = useMemo(
    () => (editing ? getStdSla(t, editing.minor, editing.major) : { disposal: "4", check: "2" }),
    [t, editing],
  )

  const [major, setMajor] = useState(editing?.major ?? defaultNewItem?.major ?? majorOptions[0] ?? "")
  const [minor, setMinor] = useState(editing?.minor ?? defaultNewItem?.minor ?? "")
  const [criteria, setCriteria] = useState(editing?.criteria ?? defaultNewItem?.criteria ?? "")
  const [materials, setMaterials] = useState(editing?.materials ?? defaultNewItem?.materials ?? "")
  const [orgMode, setOrgMode] = useState<"auto_spatial" | "fixed" | "manual">(
    hasSubArea && initRoute.defaultOrgSpec === "auto_spatial"
      ? "auto_spatial"
      : initRoute.defaultOrgSpec === "manual" || (!hasSubArea && initRoute.defaultOrgSpec === "auto_spatial")
        ? "manual"
        : "fixed",
  )
  const [fixedOrgId, setFixedOrgId] = useState<string>(
    initRoute.defaultOrgSpec !== "auto_spatial" && initRoute.defaultOrgSpec !== "manual"
      ? initRoute.defaultOrgSpec
      : (deptOptions[0]?.id ?? ""),
  )
  const [defaultPath, setDefaultPath] = useState<LoopPath>(initRoute.defaultPath)
  const [disposalH, setDisposalH] = useState(initSla.disposal)
  const [checkH, setCheckH] = useState(initSla.check)
  const [excOpen, setExcOpen] = useState(false)
  const [openExcRuleId, setOpenExcRuleId] = useState<string | null>(null)
  const [err, setErr] = useState("")

  // 关联到当前小类的特殊例外规则
  const relatedExceptions = useMemo(() => {
    if (!minor.trim()) return []
    return t.rules.filter((r) => ruleEventsOf(r).some((e) => e.level === "minor" && e.value === minor.trim()))
  }, [t.rules, minor])

  const effectiveOrgSpec =
    orgMode === "auto_spatial" && hasSubArea ? "auto_spatial" : orgMode === "fixed" ? fixedOrgId : "manual"

  const previewText = useMemo(() => {
    const mn = minor.trim() || "该类事件"
    const orgDesc =
      effectiveOrgSpec === "auto_spatial"
        ? `事发地所属${unitTerm}`
        : effectiveOrgSpec === "manual"
          ? "中心受理坐席人工指定的单位"
          : (t.orgs.find((o) => o.id === effectiveOrgSpec)?.name ?? "指定单位")
    if (fastEnabled && defaultPath === "小循环" && effectiveOrgSpec !== "manual") {
      const allowedSrc = sourceOptionsForTenant(t).filter((s) => !gates.forceCenterSources.includes(s)).join("、") || "快速办理来源"
      const closeDesc = fastWf?.verifyLevel === "zero" ? "处置提交即结案" : "由单位主管审核结案"
      const kpiDesc = fastWf?.kpiScope === "global_kpi" ? "计入正式绩效考核" : "仅记内部台账"
      return hasSubArea
        ? `当「${allowedSrc}」在已开通快速办理的${unitTerm}发现「${mn}」时，直接派给${orgDesc}（限 ${disposalH || "—"} 小时处置），${closeDesc}，${kpiDesc}；其他情况由中心受理。`
        : `当「${allowedSrc}」发现「${mn}」时，直接派给${orgDesc}（限 ${disposalH || "—"} 小时处置），${closeDesc}，${kpiDesc}；其他来源由中心受理。`
    }
    return `发生「${mn}」时统一进入中心待受理${effectiveOrgSpec !== "manual" ? `（自动预填推荐单位：${orgDesc}）` : ""}，派发后限 ${disposalH || "—"} 小时处置${checkH ? `、${checkH} 小时核查` : ""}。`
  }, [minor, effectiveOrgSpec, unitTerm, t.orgs, fastEnabled, defaultPath, gates, fastWf, hasSubArea, disposalH, checkH])

  const save = () => {
    if (!major.trim() || !minor.trim()) {
      setErr("请填写事件大类与事件名称")
      return
    }
    if (!criteria.trim()) {
      setErr("请填写立案标准")
      return
    }
    if ((disposalH.trim() && !/^\d+(\.\d+)?$/.test(disposalH.trim())) || (checkH.trim() && !/^\d+(\.\d+)?$/.test(checkH.trim()))) {
      setErr("处置时限与核查时限需填写正数（单位：小时）")
      return
    }
    act.editConfig((tt) => {
      const mj = major.trim()
      const mn = minor.trim()
      if (editing) {
        const row = tt.stds.find((x) => x.id === editing.id)
        if (row) {
          row.category = mj
          row.major = mj
          row.minor = mn
          row.criteria = criteria.trim()
          row.materials = materials.trim()
          row.defaultOrgSpec = effectiveOrgSpec
          row.defaultPath = effectiveOrgSpec === "manual" ? "大循环" : defaultPath
        }
      } else {
        tt.stds.push({
          id: nid(),
          category: mj,
          major: mj,
          minor: mn,
          criteria: criteria.trim(),
          materials: materials.trim(),
          defaultOrgSpec: effectiveOrgSpec,
          defaultPath: effectiveOrgSpec === "manual" ? "大循环" : defaultPath,
          status: "启用",
        })
      }
      upsertStdSla(tt, mn, disposalH, checkH)
    })
    onClose()
  }

  const sectionBox: React.CSSProperties = {
    padding: "12px 14px",
    borderRadius: "10px",
    border: "1px solid var(--border)",
    backgroundColor: "var(--card-2)",
    display: "flex",
    flexDirection: "column",
    gap: "10px",
  }

  return (
    <Drawer
      title={editing ? `编辑事件规则 · ${editing.minor}` : "新增事件办理规则"}
      onClose={onClose}
      foot={
        <>
          <button type="button" style={S.btnSecondary} onClick={onClose}>
            取消
          </button>
          <button type="button" style={S.btnPrimary} onClick={save}>
            保存
          </button>
        </>
      }
    >
      <FormStack>
        {/* 一、立案与取证 */}
        <div style={sectionBox}>
          <div style={{ fontSize: "12.5px", fontWeight: 800, color: "var(--foreground)" }}>一、立案与取证</div>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px" }}>
            <Field label="事件大类">
              <CfgSelect
                value={major}
                disabled={Boolean(editing)}
                onChange={(e) => {
                  const nextMajor = e.target.value
                  setMajor(nextMajor)
                  const minorsInMajor = catalogItems.filter((x) => x.major === nextMajor)
                  const pick = minorsInMajor.find((x) => !configuredMinorSet.has(x.minor)) ?? minorsInMajor[0]
                  if (pick) {
                    setMinor(pick.minor)
                    setCriteria(pick.criteria)
                    setMaterials(pick.materials)
                  } else {
                    setMinor("")
                  }
                  setErr("")
                }}
              >
                {majorOptions.map((m) => (
                  <option key={m} value={m}>{m}</option>
                ))}
              </CfgSelect>
            </Field>
            <Field label="事件名称（小类）">
              <CfgSelect
                value={minor}
                disabled={Boolean(editing)}
                onChange={(e) => {
                  const nextMinor = e.target.value
                  setMinor(nextMinor)
                  const found = catalogItems.find((x) => x.minor === nextMinor)
                  if (found) {
                    setCriteria(found.criteria)
                    setMaterials(found.materials)
                  }
                  setErr("")
                }}
              >
                {catalogItems
                  .filter((x) => x.major === major)
                  .map((x) => {
                    const used = configuredMinorSet.has(x.minor)
                    return (
                      <option key={x.minor} value={x.minor} disabled={used}>
                        {x.minor}{used ? "（已配置）" : ""}
                      </option>
                    )
                  })}
              </CfgSelect>
            </Field>
          </div>
          <Field label="立案标准">
            <textarea style={S.textarea} rows={2} value={criteria} onChange={(e) => setCriteria(e.target.value)} placeholder="描述现场达到何种程度予以立案…" />
          </Field>
          <Field label="处置取证要求">
            <input style={S.input} value={materials} onChange={(e) => setMaterials(e.target.value)} placeholder="如 清运前、清运后同角度照片" />
          </Field>
        </div>

        {/* 二、默认责任单位 */}
        <div style={sectionBox}>
          <div style={{ fontSize: "12.5px", fontWeight: 800, color: "var(--foreground)" }}>二、默认责任单位</div>
          <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
            {hasSubArea && (
              <label style={{ display: "flex", alignItems: "center", gap: "8px", cursor: "pointer", fontSize: "12.5px" }}>
                <input
                  type="radio"
                  name="ev-org-mode"
                  checked={orgMode === "auto_spatial"}
                  onChange={() => setOrgMode("auto_spatial")}
                />
                <span style={{ fontWeight: 700, color: "var(--foreground)" }}>事发地所属{unitTerm}</span>
              </label>
            )}
            <label style={{ display: "flex", alignItems: "flex-start", gap: "8px", cursor: "pointer", fontSize: "12.5px" }}>
              <input
                type="radio"
                name="ev-org-mode"
                checked={orgMode === "fixed"}
                onChange={() => setOrgMode("fixed")}
                style={{ marginTop: "3px" }}
              />
              <div style={{ flex: 1 }}>
                <div style={{ fontWeight: 700, color: "var(--foreground)" }}>指定固定责任单位</div>
                {orgMode === "fixed" && (
                  <div style={{ marginTop: "6px" }}>
                    <CfgSelect value={fixedOrgId} onChange={(e) => setFixedOrgId(e.target.value)}>
                      {deptOptions.map((o) => (
                        <option key={o.id} value={o.id}>{o.name}（{o.type}）</option>
                      ))}
                    </CfgSelect>
                  </div>
                )}
              </div>
            </label>
            <label style={{ display: "flex", alignItems: "center", gap: "8px", cursor: "pointer", fontSize: "12.5px" }}>
              <input
                type="radio"
                name="ev-org-mode"
                checked={orgMode === "manual"}
                onChange={() => setOrgMode("manual")}
              />
              <span style={{ fontWeight: 700, color: "var(--foreground)" }}>不预设（由中心人工指定）</span>
            </label>
          </div>
        </div>

        {/* 三、派发方式 */}
        {fastEnabled && (
          <div style={sectionBox}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
              <span style={{ fontSize: "12.5px", fontWeight: 800, color: "var(--foreground)" }}>三、派发方式</span>
              <button type="button" style={S.btnLink} onClick={() => { onClose(); onGoFastScope() }}>
                快处范围设置 ›
              </button>
            </div>
            {orgMode === "manual" ? (
              <div style={{ fontSize: "12px", color: "var(--muted-foreground)" }}>
                未预设责任单位，固定进入「中心受理」。
              </div>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
                <label style={{ display: "flex", alignItems: "center", gap: "8px", cursor: "pointer", fontSize: "12.5px" }}>
                  <input
                    type="radio"
                    name="ev-path-mode"
                    checked={defaultPath === "大循环"}
                    onChange={() => setDefaultPath("大循环")}
                  />
                  <span style={{ fontWeight: 700, color: "var(--foreground)" }}>仅中心受理</span>
                </label>
                <label style={{ display: "flex", alignItems: "center", gap: "8px", cursor: "pointer", fontSize: "12.5px", flexWrap: "wrap" }}>
                  <input
                    type="radio"
                    name="ev-path-mode"
                    checked={defaultPath === "小循环"}
                    onChange={() => setDefaultPath("小循环")}
                  />
                  <span style={{ fontWeight: 700, color: "#0B9289" }}>允许快速办理</span>
                  <span style={{ fontSize: "11px", color: "var(--muted-foreground)" }}>（不满足快处范围时自动转中心）</span>
                </label>
              </div>
            )}
          </div>
        )}

        {/* 四、办理时限 */}
        <div style={sectionBox}>
          <div style={{ fontSize: "12.5px", fontWeight: 800, color: "var(--foreground)" }}>
            {fastEnabled ? "四" : "三"}、办理时限
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px" }}>
            <Field label="处置时限（小时）">
              <input style={S.input} value={disposalH} onChange={(e) => setDisposalH(e.target.value)} placeholder="如 4" />
            </Field>
            <Field label="核查时限（小时）">
              <input style={S.input} value={checkH} onChange={(e) => setCheckH(e.target.value)} placeholder="不填则不限时" />
            </Field>
          </div>
        </div>

        {/* 例外规则 */}
        <div style={{ ...sectionBox, backgroundColor: "transparent" }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px" }}>
            <span style={{ fontSize: "12px", fontWeight: 700, color: "var(--foreground)" }}>
              例外规则（{relatedExceptions.length}）
            </span>
            <button type="button" style={S.btnLink} onClick={() => setExcOpen((v) => !v)}>
              {excOpen ? "收起 ▴" : "展开 ▾"}
            </button>
          </div>
          {excOpen && (
            <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
              {relatedExceptions.map((r) => (
                <div
                  key={r.id}
                  style={{
                    padding: "7px 10px",
                    borderRadius: "7px",
                    backgroundColor: "var(--card-2)",
                    border: "1px solid var(--border)",
                    fontSize: "11.5px",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: "8px",
                  }}
                >
                  <span>
                    {r.source} · {r.area} → <strong>{ruleOrgDisplay(t, r.org)}</strong>（{r.path === "小循环" ? "快速办理" : "中心受理"}）
                  </span>
                  <button type="button" style={S.btnLink} onClick={() => setOpenExcRuleId(r.id)}>
                    编辑
                  </button>
                </div>
              ))}
              {relatedExceptions.length === 0 && (
                <div style={{ fontSize: "11.5px", color: "var(--muted-foreground)" }}>暂无特定区域或来源例外。</div>
              )}
              <div>
                <button type="button" style={{ ...S.btnSecondary, height: "27px", padding: "0 10px", fontSize: "11.5px" }} onClick={() => setOpenExcRuleId("")}>
                  + 添加例外规则
                </button>
              </div>
            </div>
          )}
        </div>

        {err ? <div style={{ fontSize: "11.5px", color: "var(--red)" }}>{err}</div> : null}
      </FormStack>

      {openExcRuleId !== null && (
        <RuleDrawer id={openExcRuleId || null} onClose={() => setOpenExcRuleId(null)} />
      )}
    </Drawer>
  )
}

function EventRulesPage({ goTo }: { goTo: (k: string) => void }) {
  const { t, act } = useV20()
  const [kw, setKw] = useState("")
  const [majorFilter, setMajorFilter] = useState("all")
  const [pathFilter, setPathFilter] = useState<"all" | "fast" | "center">("all")
  const [selectedIds, setSelectedIds] = useState<string[]>([])
  const [drawerId, setDrawerId] = useState<string | null>(null)
  const [delId, setDelId] = useState<string | null>(null)
  const [verifyMinor, setVerifyMinor] = useState<string | null>(null)
  const [batchModal, setBatchModal] = useState<null | "org" | "path" | "sla">(null)

  const hasSubArea = t.meta.hasSubArea !== false
  const unitTerm = t.meta.unitTerm ?? (t.meta.template === "scenic" ? "片区" : "街道")
  const workflows = useMemo(() => getWorkflowProfiles(t), [t])
  const fastWf = workflows.find((w) => w.loopPath === "小循环")
  const fastEnabled = Boolean(fastWf?.enabled)
  const gates = useMemo(() => getRoutingGates(t), [t])

  const candidateOrgs = useMemo(
    () => t.orgs.filter((o) => o.parentId !== null && o.type !== "社区" && o.type !== "一线班组" && o.type !== "科室"),
    [t.orgs],
  )
  const deptOptions = useMemo(
    () => (candidateOrgs.length > 0 ? candidateOrgs : t.orgs.filter((o) => o.parentId !== null)),
    [candidateOrgs, t.orgs],
  )

  const [batchOrg, setBatchOrg] = useState<string>(hasSubArea ? "auto_spatial" : (deptOptions[0]?.id ?? "manual"))
  const [batchPath, setBatchPath] = useState<LoopPath>("小循环")
  const [batchDispH, setBatchDispH] = useState("4")
  const [batchChkH, setBatchChkH] = useState("2")

  const majors = useMemo(() => Array.from(new Set(t.stds.map((s) => s.major))), [t.stds])

  const rows = useMemo(() => {
    const q = kw.trim()
    return t.stds.filter((s) => {
      if (majorFilter !== "all" && s.major !== majorFilter) return false
      const rt = resolveStdRouting(t, s)
      if (fastEnabled && pathFilter !== "all") {
        if (pathFilter === "fast" && rt.defaultPath !== "小循环") return false
        if (pathFilter === "center" && rt.defaultPath !== "大循环") return false
      }
      if (!q) return true
      return s.major.includes(q) || s.minor.includes(q) || s.criteria.includes(q) || ruleOrgDisplay(t, rt.defaultOrgSpec).includes(q)
    })
  }, [t, kw, majorFilter, pathFilter, fastEnabled])

  const allChecked = rows.length > 0 && rows.every((r) => selectedIds.includes(r.id))
  const toggleAll = () => {
    if (allChecked) setSelectedIds([])
    else setSelectedIds(rows.map((r) => r.id))
  }
  const toggleOne = (id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]))
  }

  const updateInlineOrg = (std: StdRow, nextOrgSpec: string) => {
    act.editConfig((tt) => {
      const row = tt.stds.find((x) => x.id === std.id)
      if (!row) return
      const cur = resolveStdRouting(tt, row)
      row.defaultOrgSpec = nextOrgSpec
      row.defaultPath = nextOrgSpec === "manual" ? "大循环" : cur.defaultPath
    })
  }

  const updateInlinePath = (std: StdRow, nextPath: LoopPath) => {
    act.editConfig((tt) => {
      const row = tt.stds.find((x) => x.id === std.id)
      if (!row) return
      const cur = resolveStdRouting(tt, row)
      row.defaultOrgSpec = cur.defaultOrgSpec
      row.defaultPath = nextPath
    })
  }

  const updateInlineSla = (std: StdRow, nextDisp: string, nextChk: string) => {
    if ((nextDisp.trim() && !/^\d+(\.\d+)?$/.test(nextDisp.trim())) || (nextChk.trim() && !/^\d+(\.\d+)?$/.test(nextChk.trim()))) {
      return
    }
    act.editConfig((tt) => {
      upsertStdSla(tt, std.minor, nextDisp, nextChk)
    })
  }

  const applyBatch = () => {
    if (selectedIds.length === 0 || !batchModal) return
    act.editConfig((tt) => {
      for (const id of selectedIds) {
        const row = tt.stds.find((x) => x.id === id)
        if (!row) continue
        const cur = resolveStdRouting(tt, row)
        if (batchModal === "org") {
          row.defaultOrgSpec = batchOrg
          row.defaultPath = batchOrg === "manual" ? "大循环" : cur.defaultPath
        } else if (batchModal === "path") {
          row.defaultOrgSpec = cur.defaultOrgSpec
          row.defaultPath = cur.defaultOrgSpec === "manual" ? "大循环" : batchPath
        } else if (batchModal === "sla") {
          upsertStdSla(tt, row.minor, batchDispH, batchChkH)
        }
      }
    })
    setBatchModal(null)
    setSelectedIds([])
  }

  const allowedFastSources = sourceOptionsForTenant(t).filter((s) => !gates.forceCenterSources.includes(s))
  const delStd = delId ? t.stds.find((x) => x.id === delId) ?? null : null

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
      {/* 顶部当前机制一句话状态条（让管理员一眼清楚直派适用范围，并可一键跳去调整） */}
      <div
        style={{
          ...S.card,
          padding: "11px 16px",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: "12px",
          flexWrap: "wrap",
          backgroundColor: fastEnabled ? "rgba(36,214,210,0.06)" : "var(--card-2)",
          border: fastEnabled ? "1px solid rgba(11,146,137,0.28)" : "1px solid var(--border)",
        }}
      >
        <div style={{ fontSize: "12.5px", color: "var(--foreground)", lineHeight: 1.5 }}>
          {fastEnabled ? (
            <>
              <strong style={{ color: "#0B9289" }}>⚡ 快速办理已开启：</strong>
              <span>
                已开通 <strong>{gates.enabledFastLoopAreas.length}</strong> 个单位（{gates.enabledFastLoopAreas.join("、") || "无"}）
                {" · "}直派来源：<strong>{allowedFastSources.join("、") || "无"}</strong>
              </span>
            </>
          ) : (
            <>
              <strong>快速办理未开启：</strong>全部事件统一由中心受理派发。
            </>
          )}
        </div>
        <button type="button" style={S.btnLink} onClick={() => goTo("workflow")}>
          流程设置 ›
        </button>
      </div>

      {/* 主表卡片 */}
      <div style={S.card}>
        <div style={{ ...S.cardHead, justifyContent: "space-between", flexWrap: "wrap", gap: "10px" }}>
          <div style={S.cardTitle}>事件办理规则（{t.stds.length}）</div>
          <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
            <button type="button" style={S.btnPrimary} onClick={() => setDrawerId("")}>
              + 新增事件
            </button>
          </div>
        </div>

        {/* 筛选栏 + 勾选后的批量操作条 */}
        <div style={{ ...S.toolbar, justifyContent: "space-between", flexWrap: "wrap", gap: "10px" }}>
          <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
            <input
              style={{ ...S.search, width: "220px" }}
              placeholder="搜索事件名称 / 立案标准…"
              value={kw}
              onChange={(e) => setKw(e.target.value)}
            />
            <div style={{ width: "142px" }}>
              <CfgSelect value={majorFilter} onChange={(e) => setMajorFilter(e.target.value)}>
                <option value="all">全部事件分类</option>
                {majors.map((m) => <option key={m} value={m}>{m}</option>)}
              </CfgSelect>
            </div>
            {fastEnabled && (
              <div style={{ width: "146px" }}>
                <CfgSelect value={pathFilter} onChange={(e) => setPathFilter(e.target.value as "all" | "fast" | "center")}>
                  <option value="all">全部办理方式</option>
                  <option value="fast">⚡ 快速办理</option>
                  <option value="center">🏛️ 中心受理</option>
                </CfgSelect>
              </div>
            )}
          </div>

          {selectedIds.length > 0 && (
            <div
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "8px",
                padding: "4px 10px",
                borderRadius: "8px",
                backgroundColor: "rgba(50,109,255,0.08)",
                border: "1px solid rgba(50,109,255,0.24)",
                fontSize: "12px",
              }}
            >
              <span style={{ fontWeight: 700, color: "var(--primary)" }}>已选 {selectedIds.length} 项：</span>
              <button type="button" style={S.btnLink} onClick={() => setBatchModal("org")}>批量改责任单位</button>
              {fastEnabled && (
                <button type="button" style={S.btnLink} onClick={() => setBatchModal("path")}>批量改办理方式</button>
              )}
              <button type="button" style={S.btnLink} onClick={() => setBatchModal("sla")}>批量改时限</button>
            </div>
          )}
        </div>

        {/* 事件规则四合一主表格 */}
        <div style={{ overflowX: "auto" }}>
          <table style={{ ...S.table, minWidth: "1060px" }}>
            <thead>
              <tr>
                <th style={{ ...S.th, width: "36px" }}>
                  <input type="checkbox" checked={allChecked} onChange={toggleAll} />
                </th>
                <th style={{ ...S.th, width: "200px" }}>事件名称</th>
                <th style={{ ...S.th, minWidth: "200px" }}>立案标准</th>
                <th style={{ ...S.th, width: "220px" }}>默认责任单位</th>
                {fastEnabled && <th style={{ ...S.th, width: "195px" }}>办理方式</th>}
                <th style={{ ...S.th, width: "120px" }}>处置时限</th>
                <th style={{ ...S.th, width: "120px" }}>核查时限</th>
                <th style={{ ...S.th, textAlign: "right", width: "110px" }}>操作</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((std) => {
                const rt = resolveStdRouting(t, std)
                const sla = getStdSla(t, std.minor, std.major)
                const isAutoSpatial = hasSubArea && rt.defaultOrgSpec === "auto_spatial"
                const fixedOrg = !isAutoSpatial && rt.defaultOrgSpec !== "manual" ? t.orgs.find((o) => o.id === rt.defaultOrgSpec) : undefined
                const selectOrgVal = isAutoSpatial ? "auto_spatial" : fixedOrg ? fixedOrg.id : "manual"
                const excCount = t.rules.filter((r) => ruleEventsOf(r).some((e) => e.level === "minor" && e.value === std.minor)).length
                const checked = selectedIds.includes(std.id)

                return (
                  <tr key={std.id} style={checked ? { backgroundColor: "rgba(50,109,255,0.04)" } : undefined}>
                    <td style={S.td}>
                      <input type="checkbox" checked={checked} onChange={() => toggleOne(std.id)} />
                    </td>
                    <td style={S.td}>
                      <div style={{ display: "flex", alignItems: "center", gap: "6px", flexWrap: "wrap" }}>
                        {chipOf(std.major, "var(--primary)", "rgba(50,109,255,0.10)")}
                        <span style={{ fontWeight: 700, fontSize: "13px", color: "var(--foreground)" }}>{std.minor}</span>
                        {std.status === "停用" && chipOf("已停用", "var(--muted-foreground)", "rgba(110,129,151,0.15)")}
                        {excCount > 0 && chipOf(`例外 ${excCount}`, "#7C3AED", "rgba(124,58,237,0.12)")}
                      </div>
                    </td>
                    <td style={S.td} title={std.criteria}>
                      <div
                        style={{
                          fontSize: "12px",
                          color: "var(--muted-foreground)",
                          maxWidth: "280px",
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                          whiteSpace: "nowrap",
                        }}
                      >
                        {std.criteria}
                      </div>
                    </td>
                    <td style={S.td}>
                      <CfgSelect value={selectOrgVal} onChange={(e) => updateInlineOrg(std, e.target.value)}>
                        {hasSubArea && <option value="auto_spatial">📍 事发地所属{unitTerm}</option>}
                        {deptOptions.map((o) => (
                          <option key={o.id} value={o.id}>🏛️ {o.name}</option>
                        ))}
                        <option value="manual">👤 待中心人工指定</option>
                      </CfgSelect>
                    </td>
                    {fastEnabled && (
                      <td style={S.td}>
                        {selectOrgVal === "manual" ? (
                          <span style={{ fontSize: "11.5px", color: "var(--muted-foreground)" }}>人工定责 · 固定中心受理</span>
                        ) : (
                          <div
                            style={{
                              display: "inline-flex",
                              padding: "2px",
                              borderRadius: "7px",
                              backgroundColor: "var(--card-2)",
                              border: "1px solid var(--border)",
                              gap: "2px",
                            }}
                          >
                            <button
                              type="button"
                              onClick={() => updateInlinePath(std, "小循环")}
                              style={{
                                padding: "4px 9px",
                                borderRadius: "5px",
                                border: "none",
                                fontSize: "11.5px",
                                fontWeight: rt.defaultPath === "小循环" ? 700 : 500,
                                cursor: "pointer",
                                backgroundColor: rt.defaultPath === "小循环" ? "rgba(11,146,137,0.14)" : "transparent",
                                color: rt.defaultPath === "小循环" ? "#0B9289" : "var(--muted-foreground)",
                              }}
                            >
                              ⚡ 快速办理
                            </button>
                            <button
                              type="button"
                              onClick={() => updateInlinePath(std, "大循环")}
                              style={{
                                padding: "4px 9px",
                                borderRadius: "5px",
                                border: "none",
                                fontSize: "11.5px",
                                fontWeight: rt.defaultPath === "大循环" ? 700 : 500,
                                cursor: "pointer",
                                backgroundColor: rt.defaultPath === "大循环" ? "rgba(50,109,255,0.13)" : "transparent",
                                color: rt.defaultPath === "大循环" ? "var(--primary)" : "var(--muted-foreground)",
                              }}
                            >
                              🏛️ 中心受理
                            </button>
                          </div>
                        )}
                      </td>
                    )}
                    <td style={S.td}>
                      <div style={{ display: "inline-flex", alignItems: "center", gap: "5px" }}>
                        <input
                          type="number"
                          min={0.5}
                          step={0.5}
                          value={sla.disposal}
                          onChange={(e) => updateInlineSla(std, e.target.value, sla.check)}
                          style={{ ...S.input, width: "64px", height: "28px", textAlign: "center", fontWeight: 700, padding: "0 4px" }}
                        />
                        <span style={{ fontSize: "11.5px", color: "var(--muted-foreground)" }}>小时</span>
                      </div>
                    </td>
                    <td style={S.td}>
                      <div style={{ display: "inline-flex", alignItems: "center", gap: "5px" }}>
                        <input
                          type="number"
                          min={0}
                          step={0.5}
                          value={sla.check}
                          placeholder="—"
                          onChange={(e) => updateInlineSla(std, sla.disposal, e.target.value)}
                          style={{ ...S.input, width: "64px", height: "28px", textAlign: "center", fontWeight: 700, padding: "0 4px" }}
                        />
                        <span style={{ fontSize: "11.5px", color: "var(--muted-foreground)" }}>小时</span>
                      </div>
                    </td>
                    <td style={{ ...S.td, ...S.tdActions, whiteSpace: "nowrap" }}>
                      <button type="button" style={S.btnLink} onClick={() => setDrawerId(std.id)}>
                        编辑
                      </button>
                      <GuardLink check={refCheck(t, "standard", std.id)} onGuarded={() => setDelId(std.id)}>
                        删除
                      </GuardLink>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
          {rows.length === 0 ? <div style={S.empty}>暂无匹配的事件办理规则</div> : null}
        </div>
      </div>

      {/* 批量设置轻量弹窗 */}
      {batchModal && (
        <Drawer
          title={
            batchModal === "org"
              ? `批量设置责任单位（已选 ${selectedIds.length} 类事件）`
              : batchModal === "path"
                ? `批量设置办理方式（已选 ${selectedIds.length} 类事件）`
                : `批量设置办理时限（已选 ${selectedIds.length} 类事件）`
          }
          onClose={() => setBatchModal(null)}
          foot={
            <>
              <button type="button" style={S.btnSecondary} onClick={() => setBatchModal(null)}>取消</button>
              <button type="button" style={S.btnPrimary} onClick={applyBatch}>确认批量应用</button>
            </>
          }
        >
          <FormStack>
            {batchModal === "org" && (
              <Field label="统一将默认责任单位设为">
                <CfgSelect value={batchOrg} onChange={(e) => setBatchOrg(e.target.value)}>
                  {hasSubArea && <option value="auto_spatial">📍 事发地所属{unitTerm}</option>}
                  {deptOptions.map((o) => <option key={o.id} value={o.id}>🏛️ {o.name}</option>)}
                  <option value="manual">👤 待中心人工指定</option>
                </CfgSelect>
              </Field>
            )}
            {batchModal === "path" && (
              <Field label="统一将办理方式设为">
                <CfgSelect value={batchPath} onChange={(e) => setBatchPath(e.target.value as LoopPath)}>
                  <option value="小循环">⚡ 快速办理（符合快速办理范围时直接交给责任单位）</option>
                  <option value="大循环">🏛️ 中心受理（一律进入中心待受理）</option>
                </CfgSelect>
              </Field>
            )}
            {batchModal === "sla" && (
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "12px" }}>
                <Field label="处置时限（小时）">
                  <input style={S.input} value={batchDispH} onChange={(e) => setBatchDispH(e.target.value)} />
                </Field>
                <Field label="核查时限（小时）">
                  <input style={S.input} value={batchChkH} onChange={(e) => setBatchChkH(e.target.value)} />
                </Field>
              </div>
            )}
          </FormStack>
        </Drawer>
      )}

      {drawerId !== null && (
        <EventRuleDrawer
          id={drawerId || null}
          onClose={() => setDrawerId(null)}
          onGoFastScope={() => goTo("workflow")}
        />
      )}
      {verifyMinor !== null && (
        <RuleSimDrawer initialMinor={verifyMinor || undefined} onClose={() => setVerifyMinor(null)} />
      )}
      {delStd && (
        <ConfirmModal
          title="删除事件规则"
          body={`确认删除事件「${delStd.major} / ${delStd.minor}」？删除后不可恢复。`}
          confirmText="删除"
          onConfirm={() => {
            act.editConfig((tt) => {
              tt.stds = tt.stds.filter((x) => x.id !== delStd.id)
            })
            setDelId(null)
          }}
          onClose={() => setDelId(null)}
        />
      )}
    </div>
  )
}

/* ───────────────────────── 5B. 办理流程（双页签问答式配置：中心办理 / 快速办理） ───────────────────────── */

function WorkflowMechanismPage({ goTo }: { goTo: (k: string) => void }) {
  const { t, act } = useV20()
  const workflows = useMemo(() => getWorkflowProfiles(t), [t])
  const mainWf = workflows.find((w) => w.loopPath === "大循环") ?? workflows[0]
  const fastWf = workflows.find((w) => w.loopPath === "小循环")
  const gates = useMemo(() => getRoutingGates(t), [t])
  const hasSubArea = t.meta.hasSubArea !== false
  const unitTerm = t.meta.unitTerm ?? (t.meta.template === "scenic" ? "片区" : "街道")

  const [tab, setTab] = useState<"center" | "fast">("center")
  const [unitPickerOpen, setUnitPickerOpen] = useState(false)
  const [unitSearch, setUnitSearch] = useState("")
  const [eventPickerOpen, setEventPickerOpen] = useState(false)

  // 从「组织与空间 → 组织机构」读取两类可承办组织：属地街道/片区 + 委办局/职能部门
  const streetOrgs = useMemo(
    () => t.orgs.filter((o) => o.parentId !== null && (o.type === "街道" || o.type === "游览片区")),
    [t.orgs],
  )
  const deptOrgs = useMemo(
    () =>
      t.orgs.filter(
        (o) =>
          o.parentId !== null &&
          o.type !== "街道" &&
          o.type !== "游览片区" &&
          o.type !== "社区" &&
          o.type !== "一线班组" &&
          o.type !== "科室",
      ),
    [t.orgs],
  )
  const allCandidateUnitNames = useMemo(
    () => [...streetOrgs.map((o) => o.name), ...deptOrgs.map((o) => o.name)],
    [streetOrgs, deptOrgs],
  )

  const enabledStds = useMemo(() => t.stds.filter((s) => s.status === "启用"), [t.stds])
  const fastStds = useMemo(
    () => enabledStds.filter((s) => resolveStdRouting(t, s).defaultPath === "小循环"),
    [enabledStds, t],
  )
  const fastStdsCount = fastStds.length

  const ensureWorkflowsMutable = (tt: TenantState) => {
    if (!tt.workflows || tt.workflows.length === 0) {
      tt.workflows = getWorkflowProfiles(tt).map((x) => ({ ...x }))
    }
    if (!tt.workflows.some((w) => w.loopPath === "小循环")) {
      tt.workflows.push({
        id: "wf-fast-auto",
        name: hasSubArea ? `${unitTerm}小循环` : "部门日常快处",
        loopPath: "小循环",
        entryMode: "auto_dispatch",
        verifyLevel: "local_single",
        kpiScope: t.meta.template === "scenic" ? "global_kpi" : "local_only",
        enabled: false,
      })
    }
  }

  const mutateMain = (fn: (w: WorkflowProfile) => void) => {
    act.editConfig((tt) => {
      ensureWorkflowsMutable(tt)
      const w = tt.workflows!.find((x) => x.loopPath === "大循环") ?? tt.workflows![0]
      if (w) fn(w)
    })
  }

  const mutateFast = (fn: (w: WorkflowProfile) => void) => {
    act.editConfig((tt) => {
      ensureWorkflowsMutable(tt)
      const w = tt.workflows!.find((x) => x.loopPath === "小循环")
      if (w) fn(w)
    })
  }

  const toggleFastArea = (area: string) => {
    act.editConfig((tt) => {
      const cur = getRoutingGates(tt)
      const exists = cur.enabledFastLoopAreas.includes(area)
      tt.routingGates = {
        ...cur,
        enabledFastLoopAreas: exists ? cur.enabledFastLoopAreas.filter((x) => x !== area) : [...cur.enabledFastLoopAreas, area],
      }
    })
  }

  const toggleAllowedSource = (src: string) => {
    act.editConfig((tt) => {
      const cur = getRoutingGates(tt)
      const isForced = cur.forceCenterSources.includes(src)
      tt.routingGates = {
        ...cur,
        forceCenterSources: isForced ? cur.forceCenterSources.filter((x) => x !== src) : [...cur.forceCenterSources, src],
      }
    })
  }

  const toggleFastStd = (stdId: string) => {
    act.editConfig((tt) => {
      const row = tt.stds.find((s) => s.id === stdId)
      if (!row) return
      const cur = resolveStdRouting(tt, row)
      row.defaultOrgSpec = cur.defaultOrgSpec
      row.defaultPath = cur.defaultPath === "小循环" ? "大循环" : "小循环"
    })
  }

  // 自动生成的顶部当前路径摘要（严格按事件流转顺序展示，纯解释作用）
  const centerChain = [
    "中心受理",
    ...(mainWf?.enableDutyReview ? ["值班长复核（按需）"] : []),
    "责任单位处置",
    ...(mainWf?.enableFieldCheck ? ["外场核查（按需）"] : []),
    ...(mainWf?.verifyLevel === "two_stage_strict" ? ["单位自审", "中心终审结案"] : ["中心直接审核结案"]),
  ].join(" → ")

  const fastLabel = hasSubArea ? `${unitTerm}快速办理` : "部门快速办理"
  const fastChain = fastWf?.enabled
    ? [
        "自动直派已开通责任单位",
        "一线处置",
        fastWf.verifyLevel === "zero" ? "处置提交即结案（免审）" : "单位主管审核结案",
      ].join(" → ") + (fastWf.kpiScope === "global_kpi" ? "（纳入正式考核）" : "（仅记内部台账）")
    : "未开启（当前所有事件均由中心统一受理）"

  const radioCard = (on: boolean, accent: "blue" | "teal" = "blue"): React.CSSProperties => ({
    padding: "12px 14px",
    borderRadius: "10px",
    cursor: "pointer",
    border: on
      ? accent === "teal"
        ? "1.5px solid #0B9289"
        : "1.5px solid var(--primary)"
      : "1px solid var(--border)",
    backgroundColor: on
      ? accent === "teal"
        ? "rgba(36,214,210,0.09)"
        : "rgba(50,109,255,0.07)"
      : "var(--control-bg)",
    display: "flex",
    alignItems: "flex-start",
    gap: "10px",
  })

  const rowItem: React.CSSProperties = {
    padding: "14px 16px",
    borderBottom: "1px solid var(--border)",
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: "16px",
    flexWrap: "wrap",
  }

  const removableTagStyle: React.CSSProperties = {
    display: "inline-flex",
    alignItems: "center",
    gap: "6px",
    padding: "5px 11px",
    borderRadius: "8px",
    fontSize: "12px",
    fontWeight: 700,
    border: "1px solid rgba(11,146,137,0.35)",
    backgroundColor: "rgba(36,214,210,0.12)",
    color: "#0B9289",
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
      {/* 顶部实时路径总览卡 */}
      <div style={S.card}>
        <div style={{ ...S.cardHead, justifyContent: "space-between", flexWrap: "wrap", gap: "10px" }}>
          <div style={S.cardTitle}>办理流程</div>
          <span style={{ fontSize: "11.5px", color: "var(--muted-foreground)" }}>修改仅对新产生事件生效</span>
        </div>

        <div
          style={{
            padding: "12px 16px",
            backgroundColor: "var(--card-2)",
            display: "flex",
            flexDirection: "column",
            gap: "6px",
            fontSize: "12.5px",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "10px", flexWrap: "wrap" }}>
            {chipOf("中心办理", "var(--primary)", "rgba(50,109,255,0.12)")}
            <span style={{ fontWeight: 600, color: "var(--foreground)" }}>{centerChain}</span>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: "10px", flexWrap: "wrap" }}>
            {fastWf?.enabled
              ? chipOf(`快速办理`, "#0B9289", "rgba(36,214,210,0.15)")
              : chipOf("快速办理", "var(--muted-foreground)", "rgba(110,129,151,0.14)")}
            <span style={{ fontWeight: fastWf?.enabled ? 600 : 400, color: fastWf?.enabled ? "var(--foreground)" : "var(--muted-foreground)" }}>
              {fastChain}
            </span>
          </div>
        </div>
      </div>

      {/* 双页签切换 */}
      <div style={S.card}>
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: "4px",
            padding: "10px 16px 0",
            borderBottom: "1px solid var(--border)",
          }}
        >
          <button
            type="button"
            onClick={() => setTab("center")}
            style={{
              padding: "9px 18px",
              border: "none",
              borderBottom: tab === "center" ? "2.5px solid var(--primary)" : "2.5px solid transparent",
              backgroundColor: "transparent",
              color: tab === "center" ? "var(--primary)" : "var(--muted-foreground)",
              fontSize: "13.5px",
              fontWeight: tab === "center" ? 800 : 600,
              cursor: "pointer",
            }}
          >
            中心办理
          </button>
          <button
            type="button"
            onClick={() => setTab("fast")}
            style={{
              padding: "9px 18px",
              border: "none",
              borderBottom: tab === "fast" ? "2.5px solid #0B9289" : "2.5px solid transparent",
              backgroundColor: "transparent",
              color: tab === "fast" ? "#0B9289" : "var(--muted-foreground)",
              fontSize: "13.5px",
              fontWeight: tab === "fast" ? 800 : 600,
              cursor: "pointer",
              display: "inline-flex",
              alignItems: "center",
              gap: "6px",
            }}
          >
            <span>快速办理</span>
            {fastWf?.enabled
              ? chipOf("已开启", "#0B9289", "rgba(36,214,210,0.15)")
              : chipOf("未开启", "var(--muted-foreground)", "rgba(110,129,151,0.14)")}
          </button>
        </div>

        {tab === "center" && mainWf && (
          <div>
            {/* 1. 受理派发阶段 */}
            <div style={rowItem}>
              <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                {chipOf("1. 受理阶段", "var(--primary)", "rgba(50,109,255,0.10)")}
                <span style={{ fontSize: "13px", fontWeight: 700, color: "var(--foreground)" }}>
                  派发前允许转交「值班长复核」
                </span>
              </div>
              <Switch
                on={!!mainWf.enableDutyReview}
                onChange={(v) => mutateMain((w) => { w.enableDutyReview = v })}
                label={mainWf.enableDutyReview ? "已开启" : "已关闭"}
              />
            </div>

            {/* 2. 处置后核查阶段 */}
            <div style={rowItem}>
              <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                {chipOf("2. 核查阶段", "var(--primary)", "rgba(50,109,255,0.10)")}
                <span style={{ fontSize: "13px", fontWeight: 700, color: "var(--foreground)" }}>
                  核查时允许指派外场人员「外场核查」
                </span>
              </div>
              <Switch
                on={!!mainWf.enableFieldCheck}
                onChange={(v) => mutateMain((w) => { w.enableFieldCheck = v })}
                label={mainWf.enableFieldCheck ? "已开启" : "已关闭"}
              />
            </div>

            {/* 3. 结案审核阶段 */}
            <div style={{ padding: "16px", borderBottom: "1px solid var(--border)" }}>
              <div style={{ display: "flex", alignItems: "center", gap: "8px", marginBottom: "10px" }}>
                {chipOf("3. 结案阶段", "var(--primary)", "rgba(50,109,255,0.10)")}
                <span style={{ fontSize: "13px", fontWeight: 800, color: "var(--foreground)" }}>
                  处置完成后由谁审核结案？
                </span>
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))", gap: "10px" }}>
                <div
                  onClick={() => mutateMain((w) => { w.verifyLevel = "center_single" })}
                  style={radioCard(mainWf.verifyLevel === "center_single")}
                >
                  <input type="radio" checked={mainWf.verifyLevel === "center_single"} readOnly style={{ marginTop: "3px" }} />
                  <div>
                    <div style={{ fontSize: "13px", fontWeight: 700, color: "var(--foreground)" }}>中心直接审核结案</div>
                    <div style={{ fontSize: "11.5px", color: "var(--muted-foreground)", marginTop: "2px" }}>
                      责任单位提交处置结果后，直接由中心审核结案
                    </div>
                  </div>
                </div>
                <div
                  onClick={() => mutateMain((w) => { w.verifyLevel = "two_stage_strict" })}
                  style={radioCard(mainWf.verifyLevel === "two_stage_strict")}
                >
                  <input type="radio" checked={mainWf.verifyLevel === "two_stage_strict"} readOnly style={{ marginTop: "3px" }} />
                  <div>
                    <div style={{ fontSize: "13px", fontWeight: 700, color: "var(--foreground)" }}>责任单位自审后，中心终审</div>
                    <div style={{ fontSize: "11.5px", color: "var(--muted-foreground)", marginTop: "2px" }}>
                      单位主管先自查并申请结案，通过后再提交中心终审
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* 4. 全局异常作废规则 */}
            <div style={{ ...rowItem, borderBottom: "none" }}>
              <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                {chipOf("4. 作废规则", "var(--muted-foreground)", "rgba(110,129,151,0.14)")}
                <span style={{ fontSize: "13px", fontWeight: 700, color: "var(--foreground)" }}>
                  申请作废需经上级专岗审批
                </span>
              </div>
              <Switch
                on={!!mainWf.enableStrictVoid}
                onChange={(v) => mutateMain((w) => { w.enableStrictVoid = v })}
                label={mainWf.enableStrictVoid ? "已开启" : "已关闭"}
              />
            </div>
          </div>
        )}

        {tab === "fast" && (
          <div>
            {/* 总开关 */}
            <div style={{ ...rowItem, backgroundColor: fastWf?.enabled ? "rgba(36,214,210,0.05)" : "transparent" }}>
              <div>
                <div style={{ fontSize: "13.5px", fontWeight: 800, color: "var(--foreground)" }}>
                  启用快速办理
                </div>
                <div style={{ fontSize: "11.5px", color: "var(--muted-foreground)", marginTop: "2px" }}>
                  符合下方范围的事件跳过中心受理，直接派给责任单位
                </div>
              </div>
              <Switch
                on={Boolean(fastWf?.enabled)}
                onChange={(v) => mutateFast((w) => { w.enabled = v })}
                label={fastWf?.enabled ? "已开启" : "未开启"}
              />
            </div>

            {!fastWf?.enabled ? (
              <div style={{ padding: "20px 18px", fontSize: "12.5px", color: "var(--muted-foreground)" }}>
                未开启快速办理，当前所有事件均由中心统一受理。
              </div>
            ) : (
              <div>
                {/* 第一部分：自动直派适用范围 */}
                <div style={{ padding: "16px", borderBottom: "1px solid var(--border)", display: "flex", flexDirection: "column", gap: "12px" }}>
                  <div style={{ fontSize: "13px", fontWeight: 800, color: "var(--foreground)" }}>
                    一、自动直派适用范围
                  </div>

                  {/* 1. 开通单位 */}
                  <div style={{ padding: "12px 14px", borderRadius: "9px", backgroundColor: "var(--card-2)", border: "1px solid var(--border)" }}>
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "10px", flexWrap: "wrap", gap: "8px" }}>
                      <div style={{ fontSize: "12.5px", fontWeight: 700, color: "var(--foreground)" }}>
                        1. 开通快速办理的责任单位（已选 <strong style={{ color: "#0B9289" }}>{gates.enabledFastLoopAreas.length}</strong> 个）
                      </div>
                      <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                        <button type="button" style={S.btnLink} onClick={() => goTo("org")}>
                          组织机构维护 ›
                        </button>
                        <button type="button" style={S.btnSecondary} onClick={() => { setUnitSearch(""); setUnitPickerOpen(true) }}>
                          + 添加开通单位
                        </button>
                      </div>
                    </div>

                    {gates.enabledFastLoopAreas.length === 0 ? (
                      <div style={{ fontSize: "12px", color: "var(--muted-foreground)" }}>
                        暂未选择开通单位
                      </div>
                    ) : (
                      <div style={{ display: "flex", flexWrap: "wrap", gap: "8px" }}>
                        {gates.enabledFastLoopAreas.map((unitName) => {
                          const orgObj = t.orgs.find((o) => o.name === unitName)
                          return (
                            <span key={unitName} style={removableTagStyle}>
                              <span>{unitName}</span>
                              {orgObj && (
                                <span style={{ fontSize: "10.5px", fontWeight: 500, opacity: 0.78 }}>
                                  ({orgObj.type})
                                </span>
                              )}
                              <button
                                type="button"
                                title="移除"
                                onClick={() => toggleFastArea(unitName)}
                                style={{
                                  border: "none",
                                  background: "transparent",
                                  color: "#0B9289",
                                  cursor: "pointer",
                                  fontWeight: 800,
                                  fontSize: "13px",
                                  lineHeight: 1,
                                  padding: "0 2px",
                                }}
                              >
                                ×
                              </button>
                            </span>
                          )
                        })}
                      </div>
                    )}
                  </div>

                  {/* 2. 允许来源 */}
                  <div style={{ padding: "12px 14px", borderRadius: "9px", backgroundColor: "var(--card-2)", border: "1px solid var(--border)" }}>
                    <div style={{ fontSize: "12.5px", fontWeight: 700, color: "var(--foreground)", marginBottom: "8px" }}>
                      2. 允许直接派发的事件来源
                    </div>
                    <div style={{ display: "flex", flexWrap: "wrap", gap: "8px" }}>
                      {sourceOptionsForTenant(t).map((src) => {
                        const allowed = !gates.forceCenterSources.includes(src)
                        return (
                          <label
                            key={src}
                            style={{
                              display: "inline-flex",
                              alignItems: "center",
                              gap: "6px",
                              padding: "6px 12px",
                              borderRadius: "8px",
                              fontSize: "12px",
                              fontWeight: allowed ? 700 : 500,
                              cursor: "pointer",
                              border: allowed ? "1.5px solid #0B9289" : "1px solid var(--border)",
                              backgroundColor: allowed ? "rgba(36,214,210,0.12)" : "var(--control-bg)",
                              color: allowed ? "#0B9289" : "var(--foreground)",
                            }}
                          >
                            <input type="checkbox" checked={allowed} onChange={() => toggleAllowedSource(src)} style={{ margin: 0 }} />
                            <span>{src}</span>
                          </label>
                        )
                      })}
                    </div>
                  </div>

                  {/* 3. 允许事件 */}
                  <div style={{ padding: "12px 14px", borderRadius: "9px", backgroundColor: "var(--card-2)", border: "1px solid var(--border)" }}>
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "10px", flexWrap: "wrap", gap: "8px" }}>
                      <div style={{ fontSize: "12.5px", fontWeight: 700, color: "var(--foreground)" }}>
                        3. 允许直接派发的事件类型（已选 <strong style={{ color: "#0B9289" }}>{fastStdsCount}</strong> / {enabledStds.length} 类）
                      </div>
                      <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                        <button type="button" style={S.btnLink} onClick={() => goTo("events")}>
                          事件办理规则 ›
                        </button>
                        <button type="button" style={S.btnSecondary} onClick={() => setEventPickerOpen(true)}>
                          + 选择直派事件
                        </button>
                      </div>
                    </div>

                    {fastStds.length === 0 ? (
                      <div style={{ fontSize: "12px", color: "var(--muted-foreground)" }}>
                        暂未选择直派事件
                      </div>
                    ) : (
                      <div style={{ display: "flex", flexWrap: "wrap", gap: "8px" }}>
                        {fastStds.map((s) => (
                          <span key={s.id} style={removableTagStyle}>
                            <span>{s.minor}</span>
                            <button
                              type="button"
                              title="移除"
                              onClick={() => toggleFastStd(s.id)}
                              style={{
                                border: "none",
                                background: "transparent",
                                color: "#0B9289",
                                cursor: "pointer",
                                fontWeight: 800,
                                fontSize: "13px",
                                lineHeight: 1,
                                padding: "0 2px",
                              }}
                            >
                              ×
                            </button>
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                {/* 第二部分：结案与考核方式 */}
                <div style={{ padding: "16px", display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))", gap: "16px" }}>
                  <div>
                    <div style={{ fontSize: "12.5px", fontWeight: 800, color: "var(--foreground)", marginBottom: "8px" }}>
                      二、直派事件结案方式
                    </div>
                    <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
                      <div
                        onClick={() => mutateFast((w) => { w.verifyLevel = "local_single" })}
                        style={{ ...radioCard(fastWf.verifyLevel === "local_single", "teal"), alignItems: "center", padding: "10px 12px" }}
                      >
                        <input type="radio" checked={fastWf.verifyLevel === "local_single"} readOnly style={{ margin: 0 }} />
                        <span style={{ fontSize: "13px", fontWeight: 700, color: "var(--foreground)" }}>责任单位主管审核后结案</span>
                      </div>
                      <div
                        onClick={() => mutateFast((w) => { w.verifyLevel = "zero" })}
                        style={{ ...radioCard(fastWf.verifyLevel === "zero", "teal"), alignItems: "center", padding: "10px 12px" }}
                      >
                        <input type="radio" checked={fastWf.verifyLevel === "zero"} readOnly style={{ margin: 0 }} />
                        <span style={{ fontSize: "13px", fontWeight: 700, color: "var(--foreground)" }}>处置提交即结案（免审）</span>
                      </div>
                    </div>
                  </div>

                  <div>
                    <div style={{ fontSize: "12.5px", fontWeight: 800, color: "var(--foreground)", marginBottom: "8px" }}>
                      三、绩效统计归属
                    </div>
                    <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
                      <div
                        onClick={() => mutateFast((w) => { w.kpiScope = "local_only" })}
                        style={{ ...radioCard(fastWf.kpiScope === "local_only", "teal"), alignItems: "center", padding: "10px 12px" }}
                      >
                        <input type="radio" checked={fastWf.kpiScope === "local_only"} readOnly style={{ margin: 0 }} />
                        <span style={{ fontSize: "13px", fontWeight: 700, color: "var(--foreground)" }}>仅记内部台账（不计入上级考核）</span>
                      </div>
                      <div
                        onClick={() => mutateFast((w) => { w.kpiScope = "global_kpi" })}
                        style={{ ...radioCard(fastWf.kpiScope === "global_kpi", "teal"), alignItems: "center", padding: "10px 12px" }}
                      >
                        <input type="radio" checked={fastWf.kpiScope === "global_kpi"} readOnly style={{ margin: 0 }} />
                        <span style={{ fontSize: "13px", fontWeight: 700, color: "var(--foreground)" }}>纳入正式绩效考核</span>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* 选择开通快速办理的责任单位抽屉 */}
      {unitPickerOpen && (
        <Drawer
          title="选择开通快速办理的责任单位"
          onClose={() => setUnitPickerOpen(false)}
          foot={
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", width: "100%", gap: "10px" }}>
              <button
                type="button"
                style={S.btnLink}
                onClick={() => {
                  setUnitPickerOpen(false)
                  goTo("org")
                }}
              >
                去「组织机构」新增单位 ›
              </button>
              <button type="button" style={S.btnPrimary} onClick={() => setUnitPickerOpen(false)}>
                确定（已选 {gates.enabledFastLoopAreas.length} 个）
              </button>
            </div>
          }
        >
          <FormStack>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px" }}>
              <input
                style={{ ...S.search, flex: 1 }}
                placeholder="搜索街道或委办局/部门名称…"
                value={unitSearch}
                onChange={(e) => setUnitSearch(e.target.value)}
              />
              {gates.enabledFastLoopAreas.length > 0 && (
                <button
                  type="button"
                  style={S.btnLink}
                  onClick={() =>
                    act.editConfig((tt) => {
                      tt.routingGates = { ...getRoutingGates(tt), enabledFastLoopAreas: [] }
                    })
                  }
                >
                  清空已选
                </button>
              )}
            </div>

            {streetOrgs.length > 0 && (
              <div
                style={{
                  padding: "11px 13px",
                  borderRadius: "9px",
                  border: "1px solid var(--border)",
                  backgroundColor: "var(--card-2)",
                  display: "flex",
                  flexDirection: "column",
                  gap: "8px",
                }}
              >
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                  <span style={{ fontSize: "12.5px", fontWeight: 800, color: "var(--foreground)" }}>
                    属地{unitTerm}（共 {streetOrgs.length} 个）
                  </span>
                  <button
                    type="button"
                    style={S.btnLink}
                    onClick={() =>
                      act.editConfig((tt) => {
                        const cur = getRoutingGates(tt)
                        const merged = Array.from(new Set([...cur.enabledFastLoopAreas, ...streetOrgs.map((o) => o.name)]))
                        tt.routingGates = { ...cur, enabledFastLoopAreas: merged }
                      })
                    }
                  >
                    全选全部{unitTerm}
                  </button>
                </div>
                <div style={{ display: "flex", flexWrap: "wrap", gap: "8px" }}>
                  {streetOrgs
                    .filter((o) => !unitSearch.trim() || o.name.includes(unitSearch.trim()))
                    .map((o) => {
                      const on = gates.enabledFastLoopAreas.includes(o.name)
                      return (
                        <label
                          key={o.id}
                          style={{
                            display: "inline-flex",
                            alignItems: "center",
                            gap: "6px",
                            padding: "6px 11px",
                            borderRadius: "7px",
                            fontSize: "12px",
                            fontWeight: on ? 700 : 500,
                            cursor: "pointer",
                            border: on ? "1.5px solid #0B9289" : "1px solid var(--border)",
                            backgroundColor: on ? "rgba(36,214,210,0.12)" : "var(--control-bg)",
                            color: on ? "#0B9289" : "var(--foreground)",
                          }}
                        >
                          <input type="checkbox" checked={on} onChange={() => toggleFastArea(o.name)} style={{ margin: 0 }} />
                          <span>{o.name}</span>
                        </label>
                      )
                    })}
                </div>
              </div>
            )}

            {deptOrgs.length > 0 && (
              <div
                style={{
                  padding: "11px 13px",
                  borderRadius: "9px",
                  border: "1px solid var(--border)",
                  backgroundColor: "var(--card-2)",
                  display: "flex",
                  flexDirection: "column",
                  gap: "8px",
                }}
              >
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                  <span style={{ fontSize: "12.5px", fontWeight: 800, color: "var(--foreground)" }}>
                    委办局 / 职能部门（共 {deptOrgs.length} 个）
                  </span>
                  <button
                    type="button"
                    style={S.btnLink}
                    onClick={() =>
                      act.editConfig((tt) => {
                        const cur = getRoutingGates(tt)
                        const merged = Array.from(new Set([...cur.enabledFastLoopAreas, ...deptOrgs.map((o) => o.name)]))
                        tt.routingGates = { ...cur, enabledFastLoopAreas: merged }
                      })
                    }
                  >
                    全选全部部门
                  </button>
                </div>
                <div style={{ display: "flex", flexWrap: "wrap", gap: "8px" }}>
                  {deptOrgs
                    .filter((o) => !unitSearch.trim() || o.name.includes(unitSearch.trim()))
                    .map((o) => {
                      const on = gates.enabledFastLoopAreas.includes(o.name)
                      return (
                        <label
                          key={o.id}
                          style={{
                            display: "inline-flex",
                            alignItems: "center",
                            gap: "6px",
                            padding: "6px 11px",
                            borderRadius: "7px",
                            fontSize: "12px",
                            fontWeight: on ? 700 : 500,
                            cursor: "pointer",
                            border: on ? "1.5px solid #0B9289" : "1px solid var(--border)",
                            backgroundColor: on ? "rgba(36,214,210,0.12)" : "var(--control-bg)",
                            color: on ? "#0B9289" : "var(--foreground)",
                          }}
                        >
                          <input type="checkbox" checked={on} onChange={() => toggleFastArea(o.name)} style={{ margin: 0 }} />
                          <span>{o.name}</span>
                        </label>
                      )
                    })}
                </div>
              </div>
            )}

            {allCandidateUnitNames.length === 0 && (
              <div style={S.empty}>当前尚未创建街道或职能部门，请先前往「组织与空间 → 组织机构」创建。</div>
            )}
          </FormStack>
        </Drawer>
      )}

      {/* 批量勾选快速办理事件抽屉（与事件办理规则表读写同一字段） */}
      {eventPickerOpen && (
        <Drawer
          title="选择允许直接派发的事件类型"
          onClose={() => setEventPickerOpen(false)}
          foot={
            <button type="button" style={S.btnPrimary} onClick={() => setEventPickerOpen(false)}>
              确定
            </button>
          }
        >
          <FormStack>
            {Array.from(new Set(enabledStds.map((s) => s.major))).map((mj) => (
              <div
                key={mj}
                style={{
                  padding: "10px 12px",
                  borderRadius: "9px",
                  border: "1px solid var(--border)",
                  backgroundColor: "var(--card-2)",
                  display: "flex",
                  flexDirection: "column",
                  gap: "8px",
                }}
              >
                <div style={{ fontSize: "12.5px", fontWeight: 800, color: "var(--foreground)" }}>{mj}</div>
                <div style={{ display: "flex", flexWrap: "wrap", gap: "8px" }}>
                  {enabledStds
                    .filter((s) => s.major === mj)
                    .map((s) => {
                      const rt = resolveStdRouting(t, s)
                      const on = rt.defaultPath === "小循环"
                      return (
                        <label
                          key={s.id}
                          style={{
                            display: "inline-flex",
                            alignItems: "center",
                            gap: "6px",
                            padding: "5px 11px",
                            borderRadius: "7px",
                            fontSize: "12px",
                            fontWeight: on ? 700 : 500,
                            cursor: "pointer",
                            border: on ? "1.5px solid #0B9289" : "1px solid var(--border)",
                            backgroundColor: on ? "rgba(36,214,210,0.12)" : "var(--control-bg)",
                            color: on ? "#0B9289" : "var(--foreground)",
                          }}
                        >
                          <input type="checkbox" checked={on} onChange={() => toggleFastStd(s.id)} style={{ margin: 0 }} />
                          <span>{s.minor}</span>
                        </label>
                      )
                    })}
                </div>
              </div>
            ))}
          </FormStack>
        </Drawer>
      )}
    </div>
  )
}

/* ───────────────────────── 6. 时限配置（两级事件多选统一 + 未配置影响透明说明 + 全局兜底开关） ───────────────────────── */

function SlaDrawer({ id, onClose }: { id: string | null; onClose: () => void }) {
  const { t, act } = useV20()
  const editing: SlaRow | null = id ? t.slas.find((x) => x.id === id) ?? null : null
  const initEv = useMemo(() => expandRefsToMinors(t, editing?.events ?? []), [t, editing])
  const [pickedMinors, setPickedMinors] = useState<string[]>(initEv.minors)
  const [disposal, setDisposal] = useState(editing?.disposal ?? "")
  const [check, setCheck] = useState(editing?.check ?? "")
  const [err, setErr] = useState("")

  // 已被其他时限规则占用的小类自动置灰，防止同一事件配出两条矛盾时限
  const occupiedMap = useMemo(() => {
    const map = new Map<string, string>()
    for (const row of t.slas) {
      if (row.id === editing?.id) continue
      const exp = expandRefsToMinors(t, row.events)
      for (const m of exp.minors) {
        map.set(m, `已设 ${row.disposal || "—"}h/${row.check || "—"}h`)
      }
    }
    return map
  }, [t, editing?.id])

  const save = () => {
    if (pickedMinors.length === 0) {
      setErr("请至少勾选 1 个适用事件小类")
      return
    }
    const dv = disposal.trim()
    const cv = check.trim()
    if (!dv && !cv) {
      setErr("处置时限与核查时限至少填写一项")
      return
    }
    if ((dv && !/^\d+(\.\d+)?$/.test(dv)) || (cv && !/^\d+(\.\d+)?$/.test(cv))) {
      setErr("时限需为正数（单位：小时）")
      return
    }
    const events = minorsToEventRefs(false, pickedMinors)
    act.editConfig((tt) => {
      if (editing) {
        const row = tt.slas.find((x) => x.id === editing.id)
        if (row) {
          row.events = events
          row.disposal = dv
          row.check = cv
        }
      } else {
        tt.slas.push({ id: nid(), events, disposal: dv, check: cv })
      }
    })
    onClose()
  }

  return (
    <Drawer
      title={editing ? "编辑时限配置" : "新增时限配置"}
      onClose={onClose}
      foot={
        <>
          <button type="button" style={S.btnSecondary} onClick={onClose}>
            取消
          </button>
          <button type="button" style={S.btnPrimary} onClick={save}>
            保存
          </button>
        </>
      }
    >
      <FormStack>
        <Field label="适用事件（大类 / 小类统一多选）" hint="与岗位、派发规则共用两级事件体系">
          <EventTreeMultiPicker
            t={t}
            allowAll={false}
            isAll={false}
            selectedMinors={pickedMinors}
            occupiedMap={occupiedMap}
            onChange={(_, nextMinors) => {
              setPickedMinors(nextMinors)
              setErr("")
            }}
          />
        </Field>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "12px" }}>
          <Field label="处置时限（小时）" hint="留空表示该环节不限时">
            <input style={S.input} value={disposal} onChange={(e) => setDisposal(e.target.value)} placeholder="如 4" />
          </Field>
          <Field label="核查时限（小时）" hint="留空表示该环节不限时">
            <input style={S.input} value={check} onChange={(e) => setCheck(e.target.value)} placeholder="如 2" />
          </Field>
        </div>
        {err ? <div style={{ fontSize: "11px", color: "var(--red)" }}>{err}</div> : null}
      </FormStack>
    </Drawer>
  )
}

function SlaPage() {
  const { t, act } = useV20()
  const [kw, setKw] = useState("")
  const [openId, setOpenId] = useState<string | null>(null)
  const [delId, setDelId] = useState<string | null>(null)
  const defSla = t.defaultSla ?? { enabled: false, disposal: "24", check: "12" }

  const rows = t.slas.filter((x) => {
    const q = kw.trim()
    if (!q) return true
    return fmtEventRefs(x.events).includes(q) || x.disposal.includes(q) || x.check.includes(q)
  })
  const del = delId ? t.slas.find((x) => x.id === delId) ?? null : null

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
      {/* 未配置时限影响说明 + 全局默认兜底时限开关 */}
      <div style={S.card}>
        <div style={{ padding: "14px 16px", display: "flex", alignItems: "center", justifyContent: "space-between", gap: "16px", flexWrap: "wrap" }}>
          <div style={{ flex: 1, minWidth: "280px" }}>
            <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
              <span style={{ fontSize: "13.5px", fontWeight: 800, color: "var(--foreground)" }}>未单独配置时限的事件处理规则</span>
              {defSla.enabled
                ? chipOf(`已开启全局兜底（处置 ${defSla.disposal}h / 核查 ${defSla.check}h）`, "var(--primary)", "rgba(50,109,255,0.12)")
                : chipOf("未配置项默认：不限时", "var(--muted-foreground)", "rgba(110,129,151,0.14)")}
            </div>
            <div style={{ fontSize: "11.5px", color: "var(--muted-foreground)", marginTop: "4px", lineHeight: 1.6 }}>
              若某事件小类未在下方单独配置时限：<strong>案件正常流转不受任何阻断</strong>。关闭兜底时，列表与详情显示「<strong>不限时</strong>」（仅如实记录实际有效耗时，不触发临期预警，也不计入超时案件考核）；开启兜底时，未单独配置的事件统一按右侧默认时限考核。
            </div>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: "10px", flexWrap: "wrap", padding: "8px 12px", borderRadius: "9px", backgroundColor: "var(--card-2)", border: "1px solid var(--border)" }}>
            <Switch
              on={defSla.enabled}
              onChange={(v) =>
                act.editConfig((tt) => {
                  tt.defaultSla = { ...(tt.defaultSla ?? defSla), enabled: v }
                })
              }
              label="全局兜底时限"
            />
            {defSla.enabled && (
              <>
                <span style={{ fontSize: "11.5px", color: "var(--muted-foreground)" }}>处置</span>
                <input
                  style={{ ...S.input, width: "58px", height: "28px", textAlign: "center" }}
                  value={defSla.disposal}
                  onChange={(e) =>
                    act.editConfig((tt) => {
                      tt.defaultSla = { ...(tt.defaultSla ?? defSla), disposal: e.target.value }
                    })
                  }
                />
                <span style={{ fontSize: "11.5px", color: "var(--muted-foreground)" }}>h · 核查</span>
                <input
                  style={{ ...S.input, width: "58px", height: "28px", textAlign: "center" }}
                  value={defSla.check}
                  onChange={(e) =>
                    act.editConfig((tt) => {
                      tt.defaultSla = { ...(tt.defaultSla ?? defSla), check: e.target.value }
                    })
                  }
                />
                <span style={{ fontSize: "11.5px", color: "var(--muted-foreground)" }}>h</span>
              </>
            )}
          </div>
        </div>
      </div>

      <div style={S.card}>
        <div style={S.cardHead}>
          <div style={S.cardTitle}>分类时限矩阵</div>
          <div style={S.cardNote}>按「事件大类 / 小类」配置处置与核查考核时限（作废待审与外场核查期间自动暂停扣除计时）</div>
        </div>
        <div style={{ ...S.toolbar, justifyContent: "space-between" }}>
          <input style={S.search} placeholder="搜索事件小类或时限…" value={kw} onChange={(e) => setKw(e.target.value)} />
          <button type="button" style={S.btnPrimary} onClick={() => setOpenId("")}>
            + 新增时限配置
          </button>
        </div>
        <div style={{ overflowX: "auto" }}>
          <table style={S.table}>
            <thead>
              <tr>
                <th style={S.th}>适用事件（大类 / 小类）</th>
                <th style={S.th}>处置时限</th>
                <th style={S.th}>核查时限</th>
                <th style={{ ...S.th, textAlign: "right" }}>操作</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((x) => (
                <tr key={x.id}>
                  <td style={{ ...S.td, ...S.tdName }}>
                    <div style={{ display: "flex", flexWrap: "wrap", gap: "5px" }}>
                      {x.events.map((ev, i) => {
                        const std = ev.level === "minor" ? t.stds.find((s) => s.minor === ev.value) : undefined
                        return (
                          <span
                            key={i}
                            style={{
                              fontSize: "11.5px",
                              padding: "2px 8px",
                              borderRadius: "6px",
                              backgroundColor: "var(--card-2)",
                              border: "1px solid var(--border)",
                            }}
                          >
                            {std ? <span style={{ color: "var(--muted-foreground)" }}>{std.major} / </span> : null}
                            <strong>{eventLabel(ev)}</strong>
                          </span>
                        )
                      })}
                    </div>
                  </td>
                  <td style={S.td}>{x.disposal ? `${x.disposal} 小时` : <span style={{ color: "var(--muted-foreground)" }}>不限时</span>}</td>
                  <td style={S.td}>{x.check ? `${x.check} 小时` : <span style={{ color: "var(--muted-foreground)" }}>不限时</span>}</td>
                  <td style={{ ...S.td, ...S.tdActions }}>
                    <button type="button" style={S.btnLink} onClick={() => setOpenId(x.id)}>
                      编辑
                    </button>
                    <button type="button" style={S.btnLinkDanger} onClick={() => setDelId(x.id)}>
                      删除
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {rows.length === 0 ? <div style={S.empty}>暂无单独配置的时限</div> : null}
        </div>
        {openId !== null ? <SlaDrawer id={openId || null} onClose={() => setOpenId(null)} /> : null}
        {del ? (
          <ConfirmModal
            title="删除时限配置"
            body={`确认删除「${fmtEventRefs(del.events)}」的时限配置？删除后该类案件将按「未单独配置规则（不限时或全局兜底）」运行。`}
            confirmText="删除"
            onConfirm={() => {
              act.editConfig((tt) => {
                tt.slas = tt.slas.filter((x) => x.id !== del.id)
              })
              setDelId(null)
            }}
            onClose={() => setDelId(null)}
          />
        ) : null}
      </div>
    </div>
  )
}

/* ───────────────────────── 7. Agent 认领与超时回收规则（覆盖待受理 / 待核查 / 待作废审核三池） ───────────────────────── */

function ClaimPage() {
  const { t, act } = useV20()
  const [rows, setRows] = useState<ClaimRow[]>(() => t.claims.map((c) => ({ ...c })))
  const [savedToast, setSavedToast] = useState(false)
  const mainWf = useMemo(() => getWorkflowProfiles(t).find((w) => w.loopPath === "大循环") ?? getWorkflowProfiles(t)[0], [t])
  const visibleRows = rows.filter((r) => (r.id === "void" ? Boolean(mainWf?.enableStrictVoid) : true))

  const updateRow = (id: ClaimRow["id"], patch: Partial<ClaimRow>) => {
    setRows((prev) => prev.map((r) => (r.id === id ? { ...r, ...patch } : r)))
    setSavedToast(false)
  }

  const save = () => {
    act.editConfig((tt) => {
      tt.claims = rows.map((r) => ({
        ...r,
        count: Math.max(1, Math.floor(Number(r.count) || 1)),
        reclaimMinutes: Math.max(1, Math.floor(Number(r.reclaimMinutes) || 30)),
      }))
    })
    setSavedToast(true)
    window.setTimeout(() => setSavedToast(false), 2600)
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
      <div style={S.card}>
        <div style={{ ...S.cardHead, justifyContent: "space-between", flexWrap: "wrap" }}>
          <div style={S.cardTitle}>认领与回收</div>
          {savedToast && chipOf("✓ 已保存", "var(--green)", "rgba(53,185,133,0.14)")}
        </div>

        <div style={{ overflowX: "auto" }}>
          <table style={S.table}>
            <thead>
              <tr>
                <th style={S.th}>工作类型</th>
                <th style={S.th}>适用角色</th>
                <th style={{ ...S.th, width: "180px" }}>单次最多认领</th>
                <th style={{ ...S.th, width: "220px" }}>超时自动回收</th>
                <th style={{ ...S.th, width: "160px" }}>回收开关</th>
              </tr>
            </thead>
            <tbody>
              {visibleRows.map((r) => (
                <tr key={r.id}>
                  <td style={{ ...S.td, ...S.tdName }}>{r.todo}</td>
                  <td style={S.td}>
                    {chipOf(r.roleHint ?? (r.id === "accept" ? "受理与派发" : r.id === "check" ? "上级审核结案" : "上级审核作废"), "var(--primary)", "rgba(50,109,255,0.10)")}
                  </td>
                  <td style={S.td}>
                    <div style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}>
                      <input
                        type="number"
                        min={1}
                        max={50}
                        style={{ ...S.input, width: "84px", textAlign: "center", fontWeight: 700 }}
                        value={r.count}
                        onChange={(e) => updateRow(r.id, { count: Math.max(1, Math.floor(Number(e.target.value) || 1)) })}
                      />
                      <span style={{ fontSize: "12px", color: "var(--muted-foreground)" }}>件 / 次</span>
                    </div>
                  </td>
                  <td style={S.td}>
                    <div style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}>
                      <input
                        type="number"
                        min={1}
                        max={1440}
                        disabled={!r.autoReclaim}
                        style={{
                          ...S.input,
                          width: "84px",
                          textAlign: "center",
                          fontWeight: 700,
                          opacity: r.autoReclaim ? 1 : 0.45,
                        }}
                        value={r.reclaimMinutes}
                        onChange={(e) => updateRow(r.id, { reclaimMinutes: Math.max(1, Math.floor(Number(e.target.value) || 1)) })}
                      />
                      <span style={{ fontSize: "12px", color: "var(--muted-foreground)" }}>分钟</span>
                    </div>
                  </td>
                  <td style={S.td}>
                    <Switch on={r.autoReclaim} onChange={(v) => updateRow(r.id, { autoReclaim: v })} label="自动回收" />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div
          style={{
            padding: "12px 16px",
            borderTop: "1px solid var(--border)",
            backgroundColor: "var(--card-2)",
            display: "flex",
            alignItems: "center",
            justifyContent: "flex-end",
          }}
        >
          <button type="button" style={S.btnPrimary} onClick={save}>
            保存配置
          </button>
        </div>
      </div>
    </div>
  )
}

/* ───────────────────────── 8. 事件标准（全平台统一「大类 + 小类」两级） ───────────────────────── */

function StdDrawer({ id, onClose }: { id: string | null; onClose: () => void }) {
  const { t, act } = useV20()
  const editing: StdRow | null = id ? t.stds.find((x) => x.id === id) ?? null : null
  const existingMajors = useMemo(() => Array.from(new Set(t.stds.map((s) => s.major))), [t.stds])
  const initRoute = useMemo(
    () => (editing ? resolveStdRouting(t, editing) : { defaultPath: "小循环" as LoopPath, defaultOrgSpec: t.meta.hasSubArea === false ? (t.orgs.find((o) => o.parentId !== null)?.id ?? "manual") : "auto_spatial" }),
    [t, editing],
  )
  const [major, setMajor] = useState(editing?.major ?? existingMajors[0] ?? "")
  const [minor, setMinor] = useState(editing?.minor ?? "")
  const [criteria, setCriteria] = useState(editing?.criteria ?? "")
  const [materials, setMaterials] = useState(editing?.materials ?? "")
  const [defaultPath, setDefaultPath] = useState<LoopPath>(initRoute.defaultPath)
  const [defaultOrgSpec, setDefaultOrgSpec] = useState<string>(initRoute.defaultOrgSpec)
  const [err, setErr] = useState("")
  const [confirmDisable, setConfirmDisable] = useState(false)
  const ref = editing ? refCheck(t, "standard", editing.id) : { ok: true }

  const stBtn = (on: boolean): React.CSSProperties => ({
    padding: "6px 16px",
    borderRadius: "7px",
    fontSize: "12px",
    cursor: "pointer",
    border: on ? "1px solid var(--primary)" : "1px solid var(--border)",
    background: on ? "rgba(50,109,255,0.10)" : "transparent",
    color: on ? "var(--primary)" : "var(--muted-foreground)",
  })

  const enable = () => {
    if (!editing) return
    act.editConfig((tt) => {
      const row = tt.stds.find((x) => x.id === editing.id)
      if (row) row.status = "启用"
    })
    onClose()
  }

  const save = () => {
    if (!major.trim() || !minor.trim()) {
      setErr("请填写事件大类与事件小类")
      return
    }
    if (!criteria.trim()) {
      setErr("请填写立案标准")
      return
    }
    act.editConfig((tt) => {
      const mj = major.trim()
      const mn = minor.trim()
      if (editing) {
        const row = tt.stds.find((x) => x.id === editing.id)
        if (row) {
          row.category = mj
          row.major = mj
          row.minor = mn
          row.criteria = criteria.trim()
          row.materials = materials.trim()
          row.defaultPath = defaultPath
          row.defaultOrgSpec = defaultOrgSpec
        }
      } else {
        tt.stds.push({
          id: nid(),
          category: mj,
          major: mj,
          minor: mn,
          criteria: criteria.trim(),
          materials: materials.trim(),
          defaultPath,
          defaultOrgSpec,
          status: "启用",
        })
      }
    })
    onClose()
  }

  return (
    <Drawer
      title={editing ? "编辑事件标准" : "新增事件标准"}
      onClose={onClose}
      foot={
        <>
          <button type="button" style={S.btnSecondary} onClick={onClose}>
            取消
          </button>
          <button type="button" style={S.btnPrimary} onClick={save}>
            保存
          </button>
        </>
      }
    >
      <FormStack>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "12px" }}>
          <Field label="事件大类" hint="可输入新大类或复用既有大类">
            <input
              list="v20-std-majors"
              style={S.input}
              value={major}
              onChange={(e) => { setMajor(e.target.value); setErr("") }}
              placeholder="如 市容环境"
            />
            <datalist id="v20-std-majors">
              {existingMajors.map((m) => (
                <option key={m} value={m} />
              ))}
            </datalist>
          </Field>
          <Field label="事件小类">
            <input style={S.input} value={minor} onChange={(e) => { setMinor(e.target.value); setErr("") }} placeholder="如 垃圾满溢" />
          </Field>
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "12px" }}>
          <Field label="首选办理路径" hint="配合分流门控确定性判定">
            <CfgSelect value={defaultPath} onChange={(e) => setDefaultPath(e.target.value as LoopPath)}>
              <option value="小循环">优先属地/部门快处（满足门控直入待处置）</option>
              <option value="大循环">仅走中心统筹（一律进中心待受理）</option>
            </CfgSelect>
          </Field>
          <Field label="默认责任归属" hint="自动直派或待受理推荐单位">
            <CfgSelect value={defaultOrgSpec} onChange={(e) => setDefaultOrgSpec(e.target.value)}>
              {t.meta.hasSubArea !== false && <option value="auto_spatial">按发生地自动匹配属地单位</option>}
              <option value="manual">待中心人工研判定责</option>
              {t.orgs
                .filter((o) => o.parentId !== null)
                .map((o) => (
                  <option key={o.id} value={o.id}>
                    固定指定：{o.name}
                  </option>
                ))}
            </CfgSelect>
          </Field>
        </div>
        <Field label="立案判定标准">
          <textarea style={S.textarea} rows={3} value={criteria} onChange={(e) => setCriteria(e.target.value)} placeholder="描述何种现场情形予以立案（供 Agent 辅助研判与受理员参考）" />
        </Field>
        <Field label="处置与核查取证要求">
          <textarea style={S.textarea} rows={2} value={materials} onChange={(e) => setMaterials(e.target.value)} placeholder="如 清运前、清运后同角度实景照片" />
        </Field>
        {editing ? (
          <Field label="状态" hint="被规则/时限引用或存在在途案件时禁止停用">
            <div style={{ display: "flex", gap: "8px" }}>
              {editing.status === "启用" ? (
                <button type="button" style={stBtn(true)}>启用</button>
              ) : (
                <button type="button" style={stBtn(false)} onClick={enable}>启用</button>
              )}
              {editing.status === "启用" ? (
                <button
                  type="button"
                  title={ref.ok ? "" : ref.reason ?? ""}
                  disabled={!ref.ok}
                  onClick={ref.ok ? () => setConfirmDisable(true) : undefined}
                  style={{ ...stBtn(false), ...(ref.ok ? {} : { opacity: 0.45, cursor: "not-allowed" }) }}
                >
                  停用
                </button>
              ) : (
                <button type="button" style={stBtn(true)}>停用</button>
              )}
            </div>
          </Field>
        ) : null}
        {err ? <div style={{ fontSize: "11px", color: "var(--red)" }}>{err}</div> : null}
      </FormStack>
      {confirmDisable && editing ? (
        <ConfirmModal
          title="停用事件标准"
          body={`确认停用事件标准「${minor || editing.minor}」？停用后新增案件不再按该标准立案。`}
          confirmText="停用"
          onConfirm={() => {
            act.editConfig((tt) => {
              const row = tt.stds.find((x) => x.id === editing.id)
              if (row) row.status = "停用"
            })
            setConfirmDisable(false)
            onClose()
          }}
          onClose={() => setConfirmDisable(false)}
        />
      ) : null}
    </Drawer>
  )
}

function StdPage() {
  const { t, act } = useV20()
  const [kw, setKw] = useState("")
  const [openId, setOpenId] = useState<string | null>(null)
  const [delId, setDelId] = useState<string | null>(null)
  const rows = t.stds.filter((x) => {
    const q = kw.trim()
    if (!q) return true
    return x.major.includes(q) || x.minor.includes(q) || x.criteria.includes(q)
  })
  const del = delId ? t.stds.find((x) => x.id === delId) ?? null : null
  return (
    <div style={S.card}>
      <div style={S.cardHead}>
        <div style={S.cardTitle}>事件标准（两级字典 + 默认办理路径与责任归属）</div>
        <div style={S.cardNote}>统一采用「事件大类 → 事件小类」两级结构，并直接绑定首选办理路径与默认责任归属，配合「流程与分流」门控实现零冲突路由</div>
      </div>
      <div style={{ ...S.toolbar, justifyContent: "space-between" }}>
        <input style={S.search} placeholder="搜索事件大类 / 小类 / 立案标准…" value={kw} onChange={(e) => setKw(e.target.value)} />
        <button type="button" style={S.btnPrimary} onClick={() => setOpenId("")}>
          + 新增事件标准
        </button>
      </div>
      <div style={{ overflowX: "auto" }}>
        <table style={S.table}>
          <thead>
            <tr>
              <th style={S.th}>事件大类</th>
              <th style={S.th}>事件小类</th>
              <th style={S.th}>首选办理路径</th>
              <th style={S.th}>默认责任归属</th>
              <th style={S.th}>立案判定标准</th>
              <th style={S.th}>取证要求</th>
              <th style={S.th}>状态</th>
              <th style={{ ...S.th, textAlign: "right" }}>操作</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((x) => {
              const rt = resolveStdRouting(t, x)
              return (
                <tr key={x.id}>
                  <td style={{ ...S.td, whiteSpace: "nowrap" }}>
                    {chipOf(x.major, "var(--primary)", "rgba(50,109,255,0.10)")}
                  </td>
                  <td style={{ ...S.td, ...S.tdName, whiteSpace: "nowrap" }}>{x.minor}</td>
                  <td style={{ ...S.td, whiteSpace: "nowrap" }}>
                    {rt.defaultPath === "小循环"
                      ? chipOf("优先属地/部门快处", "#0B9289", "rgba(36,214,210,0.14)")
                      : chipOf("仅走中心统筹", "var(--primary)", "rgba(50,109,255,0.10)")}
                  </td>
                  <td style={{ ...S.td, whiteSpace: "nowrap", fontWeight: 600 }}>
                    {ruleOrgDisplay(t, rt.defaultOrgSpec)}
                  </td>
                  <td style={{ ...S.td, maxWidth: "280px" }}>{x.criteria}</td>
                  <td style={S.td}>{x.materials || "—"}</td>
                  <td style={S.td}>
                    <Chip status={x.status} />
                  </td>
                  <td style={{ ...S.td, ...S.tdActions }}>
                    <button type="button" style={S.btnLink} onClick={() => setOpenId(x.id)}>
                      编辑
                    </button>
                    <GuardLink check={refCheck(t, "standard", x.id)} onGuarded={() => setDelId(x.id)}>
                      删除
                    </GuardLink>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
        {rows.length === 0 ? <div style={S.empty}>暂无事件标准</div> : null}
      </div>
      {openId !== null ? <StdDrawer id={openId || null} onClose={() => setOpenId(null)} /> : null}
      {del ? (
        <ConfirmModal
          title="删除事件标准"
          body={`确认删除事件标准「${del.major} / ${del.minor}」？删除后不可恢复。`}
          confirmText="删除"
          onConfirm={() => {
            act.editConfig((tt) => {
              tt.stds = tt.stds.filter((x) => x.id !== del.id)
            })
            setDelId(null)
          }}
          onClose={() => setDelId(null)}
        />
      ) : null}
    </div>
  )
}

/* ───────────────────────── 平台超管：客户管理（100% 对齐 emcc-qa 现网界面 + V2.0 开户初始方案） ───────────────────────── */

const EVENT_PACK_GROUPS: { group: string; minors: string[] }[] = [
  { group: "执法管控", minors: ["店外经营", "流动摊贩", "共享单车占道", "非机动车乱停", "机动车乱停放", "违规户外广告", "道路施工", "消防通道堵塞"] },
  { group: "市容环境", minors: ["垃圾满溢", "生活垃圾", "绿地脏乱", "废弃家具设备", "建筑垃圾", "道路不洁", "沿街晾挂", "枯枝落叶堆积"] },
  { group: "应急处置与公共秩序", minors: ["栈道护栏破损", "道路积水", "人员聚集"] },
]

const ALL_PACK_MINORS = EVENT_PACK_GROUPS.flatMap((g) => g.minors)

const CUSTOMER_MENU_TREE: { id: MenuId; label: string; children?: string[] }[] = [
  { id: "dashboard", label: "治理大屏" },
  { id: "realtime", label: "AI 实时治理" },
  { id: "archive", label: "事件档案" },
  { id: "statistics", label: "AI 统计" },
  { id: "workbench", label: "AI 工作台" },
  { id: "config", label: "治理配置" },
]

function presetDisplay(p?: WorkflowInitPreset): string {
  if (p === "city_dual") return "统一受理 + 快速办理"
  if (p === "scenic_dual") return "统一受理 + 部门快处"
  return "统一受理"
}

function spatialDisplay(m?: SpatialTier): string {
  if (m === "grid") return "按责任网格"
  if (m === "flat") return "全域无片区"
  return "按街道(无网格)"
}

function CustomerDrawer({ editing, onClose }: { editing: CustomerRec | null; onClose: () => void }) {
  const { act } = useV20()
  const [name, setName] = useState(editing?.name ?? "")
  const [contactName, setContactName] = useState(editing?.contactName ?? "")
  const [contactPhone, setContactPhone] = useState(editing?.contactPhone ?? "")
  const [expireDate, setExpireDate] = useState(editing?.expireDate ?? "2027-12-31")
  const [city, setCity] = useState(editing?.city ?? "北京市")
  const [cameraSource, setCameraSource] = useState(editing?.cameraSource ?? "政务视频专网接入（GB28181）")
  const [cameraScope, setCameraScope] = useState(editing?.cameraScope ?? "")
  const [spatialMode, setSpatialMode] = useState<SpatialTier>(editing?.spatialMode ?? "grid")
  const [workflowPreset, setWorkflowPreset] = useState<WorkflowInitPreset>(editing?.workflowPreset ?? "city_dual")
  const [subscribedMinors, setSubscribedMinors] = useState<string[]>(
    editing?.subscribedMinors ?? ["垃圾满溢", "生活垃圾", "店外经营", "共享单车占道", "消防通道堵塞"],
  )
  const [enabledMenus, setEnabledMenus] = useState<MenuId[]>(
    editing?.enabledMenus ?? ["dashboard", "realtime", "archive", "statistics", "workbench", "config"],
  )
  const [err, setErr] = useState("")

  const toggleMinor = (m: string) => {
    setSubscribedMinors((prev) => (prev.includes(m) ? prev.filter((x) => x !== m) : [...prev, m]))
  }

  const toggleMenu = (m: MenuId) => {
    setEnabledMenus((prev) => (prev.includes(m) ? prev.filter((x) => x !== m) : [...prev, m]))
  }

  const save = (enterNow: boolean) => {
    if (!name.trim()) {
      setErr("请填写客户名称")
      return
    }
    if (!contactName.trim()) {
      setErr("请填写客户联系人姓名")
      return
    }
    const tpl: TenantTemplate =
      spatialMode === "flat" || workflowPreset === "scenic_dual"
        ? "scenic"
        : workflowPreset === "single_center"
          ? "light"
          : "city"
    const payload: Partial<CustomerRec> = {
      name: name.trim(),
      template: tpl,
      contactName: contactName.trim(),
      contactPhone: contactPhone.trim(),
      expireDate: expireDate.trim() || "未设置",
      city: city.trim(),
      cameraSource: cameraSource.trim(),
      cameraScope: cameraScope.trim() || `${city}全域`,
      adminName: contactName.trim(),
      spatialMode,
      workflowPreset,
      subscribedMinors,
      enabledMenus,
    }
    if (editing) {
      act.updateCustomer(editing.id, payload)
      if (enterNow) act.switchTenant(editing.id)
    } else {
      const newId = act.createCustomer(name.trim(), tpl, payload)
      if (enterNow) act.switchTenant(newId)
    }
    onClose()
  }

  const secBox: React.CSSProperties = {
    padding: "12px 14px",
    borderRadius: "10px",
    border: "1px solid var(--border)",
    backgroundColor: "var(--card-2)",
    display: "flex",
    flexDirection: "column",
    gap: "10px",
  }

  return (
    <Drawer
      title={editing ? `编辑客户信息 · ${editing.name}` : "创建客户信息"}
      onClose={onClose}
      foot={
        <>
          <button type="button" style={S.btnSecondary} onClick={onClose}>
            取消
          </button>
          <button type="button" style={S.btnSecondary} onClick={() => save(false)}>
            提交客户配置
          </button>
          <button type="button" style={S.btnPrimary} onClick={() => save(true)}>
            提交并切入该客户配置 ›
          </button>
        </>
      }
    >
      <FormStack>
        {/* 1. 基本信息（对齐 emcc-qa 截图 2） */}
        <div style={secBox}>
          <div style={{ fontSize: "12.5px", fontWeight: 800, color: "var(--foreground)" }}>基本信息</div>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px" }}>
            <Field label="* 客户名称">
              <input style={S.input} value={name} onChange={(e) => { setName(e.target.value); setErr("") }} placeholder="请输入客户名称" />
            </Field>
            <Field label="* 客户联系人姓名">
              <input style={S.input} value={contactName} onChange={(e) => { setContactName(e.target.value); setErr("") }} placeholder="请输入姓名" />
            </Field>
            <Field label="联系电话">
              <input style={S.input} value={contactPhone} onChange={(e) => setContactPhone(e.target.value)} placeholder="请输入联系电话" />
            </Field>
            <Field label="服务到期时间 (SaaS)">
              <input type="date" style={S.input} value={expireDate} onChange={(e) => setExpireDate(e.target.value)} />
            </Field>
          </div>
        </div>

        {/* 2. 相机资源配置 */}
        <div style={secBox}>
          <div style={{ fontSize: "12.5px", fontWeight: 800, color: "var(--foreground)" }}>相机资源配置</div>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px" }}>
            <Field label="* 所在城市">
              <CfgSelect value={city} onChange={(e) => setCity(e.target.value)}>
                <option value="北京市">北京市</option>
                <option value="南京市">江苏省 / 南京市</option>
                <option value="池州市">安徽省 / 池州市</option>
                <option value="杭州市">浙江省 / 杭州市</option>
                <option value="成都市">四川省 / 成都市</option>
              </CfgSelect>
            </Field>
            <Field label="* 相机来源">
              <CfgSelect value={cameraSource} onChange={(e) => setCameraSource(e.target.value)}>
                <option value="政务视频专网接入（GB28181）">政务视频专网接入（GB28181）</option>
                <option value="雪亮工程共享平台">雪亮工程共享平台</option>
                <option value="景区自有监控平台">景区自有监控平台</option>
                <option value="天翼视联云网接入">天翼视联云网接入</option>
              </CfgSelect>
            </Field>
          </div>
          <Field label="* 相机权限分配">
            <input
              style={S.input}
              value={cameraScope}
              onChange={(e) => setCameraScope(e.target.value)}
              placeholder={`请选择或输入区域相机范围`}
            />
          </Field>
        </div>

        {/* 3. 空间与初始办理方案 */}
        <div style={{ ...secBox, border: "1.5px solid rgba(50,109,255,0.28)", backgroundColor: "rgba(50,109,255,0.04)" }}>
          <div style={{ fontSize: "12.5px", fontWeight: 800, color: "var(--primary)" }}>
            空间与初始办理方案
          </div>

          <Field label="空间管理方式">
            <div style={{ display: "grid", gridTemplateColumns: "1fr", gap: "6px" }}>
              {([
                { k: "grid" as const, t: "按责任网格管理" },
                { k: "subarea" as const, t: "按街道/片区管理（无责任网格）" },
                { k: "flat" as const, t: "全域统一管理（无片区无网格）" },
              ]).map((item) => {
                const on = spatialMode === item.k
                return (
                  <label
                    key={item.k}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: "8px",
                      padding: "8px 10px",
                      borderRadius: "8px",
                      cursor: "pointer",
                      border: on ? "1.5px solid var(--primary)" : "1px solid var(--border)",
                      backgroundColor: on ? "var(--card)" : "var(--control-bg)",
                    }}
                  >
                    <input
                      type="radio"
                      checked={on}
                      onChange={() => {
                        setSpatialMode(item.k)
                        if (item.k === "flat" && workflowPreset === "city_dual") setWorkflowPreset("scenic_dual")
                      }}
                    />
                    <span style={{ fontSize: "12.5px", fontWeight: 700, color: "var(--foreground)" }}>{item.t}</span>
                  </label>
                )
              })}
            </div>
          </Field>

          <Field label="初始办理方案">
            <div style={{ display: "grid", gridTemplateColumns: "1fr", gap: "6px" }}>
              {([
                { k: "single_center" as const, t: "中心统一受理" },
                { k: "city_dual" as const, t: "统一受理 + 快速办理" },
                { k: "scenic_dual" as const, t: "统一受理 + 部门快处" },
              ]).map((item) => {
                const on = workflowPreset === item.k
                return (
                  <label
                    key={item.k}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: "8px",
                      padding: "8px 10px",
                      borderRadius: "8px",
                      cursor: "pointer",
                      border: on ? "1.5px solid var(--primary)" : "1px solid var(--border)",
                      backgroundColor: on ? "var(--card)" : "var(--control-bg)",
                    }}
                  >
                    <input type="radio" checked={on} onChange={() => setWorkflowPreset(item.k)} />
                    <span style={{ fontSize: "12.5px", fontWeight: 700, color: "var(--foreground)" }}>{item.t}</span>
                  </label>
                )
              })}
            </div>
          </Field>
        </div>

        {/* 4. 订阅事件包 */}
        <div style={secBox}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
            <span style={{ fontSize: "12.5px", fontWeight: 800, color: "var(--foreground)" }}>订阅事件包</span>
            <div style={{ display: "flex", gap: "10px" }}>
              <button type="button" style={S.btnLink} onClick={() => setSubscribedMinors([...ALL_PACK_MINORS])}>全选</button>
              <button type="button" style={S.btnLink} onClick={() => setSubscribedMinors([])}>清空</button>
            </div>
          </div>
          {EVENT_PACK_GROUPS.map((grp) => (
            <div key={grp.group} style={{ padding: "9px 11px", borderRadius: "8px", backgroundColor: "var(--card)", border: "1px solid var(--border)" }}>
              <div style={{ fontSize: "11.5px", fontWeight: 700, color: "var(--foreground)", marginBottom: "7px" }}>{grp.group}</div>
              <div style={{ display: "flex", flexWrap: "wrap", gap: "10px" }}>
                {grp.minors.map((m) => {
                  const on = subscribedMinors.includes(m)
                  return (
                    <label key={m} style={{ display: "inline-flex", alignItems: "center", gap: "5px", fontSize: "12px", cursor: "pointer" }}>
                      <input type="checkbox" checked={on} onChange={() => toggleMinor(m)} style={{ margin: 0 }} />
                      <span style={{ fontWeight: on ? 600 : 400, color: on ? "var(--primary)" : "var(--foreground)" }}>{m}</span>
                    </label>
                  )
                })}
              </div>
            </div>
          ))}
        </div>

        {/* 5. 客户可配置菜单 */}
        <div style={secBox}>
          <div style={{ fontSize: "12.5px", fontWeight: 800, color: "var(--foreground)" }}>客户可配置菜单</div>
          <div style={{ padding: "10px 12px", borderRadius: "8px", backgroundColor: "var(--card)", border: "1px solid var(--border)", display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: "8px" }}>
            {CUSTOMER_MENU_TREE.map((m) => {
              const on = enabledMenus.includes(m.id)
              return (
                <label key={m.id} style={{ display: "inline-flex", alignItems: "center", gap: "6px", fontSize: "12px", fontWeight: 600, cursor: "pointer" }}>
                  <input type="checkbox" checked={on} onChange={() => toggleMenu(m.id)} style={{ margin: 0 }} />
                  <span>{m.label}</span>
                </label>
              )
            })}
          </div>
        </div>

        {err ? <div style={{ fontSize: "11.5px", color: "var(--red)" }}>{err}</div> : null}
      </FormStack>
    </Drawer>
  )
}

function CustomersPage() {
  const { s, t, act } = useV20()
  const [kw, setKw] = useState("")
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [editingCustomer, setEditingCustomer] = useState<CustomerRec | null>(null)

  const list = t.customers ?? []
  const filtered = list.filter((c) => {
    const q = kw.trim()
    if (!q) return true
    return c.name.includes(q) || (c.contactName ?? "").includes(q) || (c.city ?? "").includes(q)
  })
  const activeCount = list.filter((c) => c.status !== "停用").length

  return (
    <div style={S.card}>
      <div style={{ ...S.cardHead, justifyContent: "space-between", flexWrap: "wrap", gap: "10px" }}>
        <div style={S.cardTitle}>客户（{list.length}）</div>
        <button
          type="button"
          style={S.btnPrimary}
          onClick={() => {
            setEditingCustomer(null)
            setDrawerOpen(true)
          }}
        >
          + 增加客户
        </button>
      </div>

      <div style={{ ...S.toolbar, justifyContent: "space-between", flexWrap: "wrap", gap: "10px" }}>
        <div style={{ display: "flex", alignItems: "center", gap: "10px", flexWrap: "wrap" }}>
          <input
            style={{ ...S.search, width: "240px" }}
            placeholder="搜索客户名称或联系人…"
            value={kw}
            onChange={(e) => setKw(e.target.value)}
          />
          <span style={{ fontSize: "12px", color: "var(--muted-foreground)" }}>
            启用 <strong>{activeCount}</strong> 家
          </span>
        </div>
      </div>

        <div style={{ overflowX: "auto" }}>
          <table style={S.table}>
            <thead>
              <tr>
                <th style={S.th}>客户名称</th>
                <th style={S.th}>联系人</th>
                <th style={S.th}>所属城市</th>
                <th style={S.th}>相机权限</th>
                <th style={S.th}>订阅事件类型</th>
                <th style={S.th}>空间与初始方案</th>
                <th style={S.th}>服务到期</th>
                <th style={S.th}>客户管理员</th>
                <th style={S.th}>启用账号数</th>
                <th style={S.th}>状态</th>
                <th style={{ ...S.th, textAlign: "right" }}>操作</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((c) => {
                const ten = s.tenants[c.id]
                const enabledAccCount = ten ? ten.accounts.filter((a) => a.status === "启用").length : 1
                const st = c.status ?? "启用"
                const subs = c.subscribedMinors && c.subscribedMinors.length > 0
                  ? c.subscribedMinors
                  : (ten ? ten.stds.map((x) => x.minor) : [])
                return (
                  <tr key={c.id}>
                    <td style={{ ...S.td, ...S.tdName, whiteSpace: "nowrap" }}>{c.name}</td>
                    <td style={{ ...S.td, whiteSpace: "nowrap" }}>
                      <div style={{ fontWeight: 600 }}>{c.contactName || "—"}</div>
                      {c.contactPhone && (
                        <div style={{ fontSize: "11px", color: "var(--muted-foreground)", fontFamily: "JetBrains Mono, monospace" }}>
                          {c.contactPhone}
                        </div>
                      )}
                    </td>
                    <td style={{ ...S.td, whiteSpace: "nowrap" }}>{c.city || "—"}</td>
                    <td style={{ ...S.td, maxWidth: "180px", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={c.cameraScope}>
                      {c.cameraScope || "—"}
                    </td>
                    <td style={{ ...S.td, maxWidth: "200px", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={subs.join("、")}>
                      {subs.length > 0 ? `${subs.slice(0, 3).join("、")}${subs.length > 3 ? ` 等${subs.length}类` : ""}` : "—"}
                    </td>
                    <td style={{ ...S.td, whiteSpace: "nowrap" }}>
                      <div style={{ display: "flex", flexDirection: "column", gap: "3px", alignItems: "flex-start" }}>
                        {chipOf(spatialDisplay(c.spatialMode), "var(--primary)", "rgba(50,109,255,0.10)")}
                        {chipOf(presetDisplay(c.workflowPreset), "#0B9289", "rgba(36,214,210,0.14)")}
                      </div>
                    </td>
                    <td style={{ ...S.td, whiteSpace: "nowrap", fontSize: "12px" }}>{c.expireDate || "未设置"}</td>
                    <td style={{ ...S.td, whiteSpace: "nowrap" }}>{c.adminName || c.contactName || "—"}</td>
                    <td style={{ ...S.td, whiteSpace: "nowrap", fontWeight: 700 }}>{enabledAccCount}</td>
                    <td style={S.td}>
                      <Chip status={st} />
                    </td>
                    <td style={{ ...S.td, ...S.tdActions, whiteSpace: "nowrap" }}>
                      <button
                        type="button"
                        style={{ ...S.btnLink, fontWeight: 700 }}
                        disabled={st === "停用"}
                        onClick={() => act.switchTenant(c.id)}
                      >
                        切入配置
                      </button>
                      <button
                        type="button"
                        style={S.btnLink}
                        onClick={() => {
                          setEditingCustomer(c)
                          setDrawerOpen(true)
                        }}
                      >
                        编辑
                      </button>
                      <button
                        type="button"
                        style={st === "启用" ? S.btnLinkDanger : S.btnLink}
                        onClick={() => act.toggleCustomerStatus(c.id)}
                      >
                        {st === "启用" ? "停用" : "启用"}
                      </button>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
          {filtered.length === 0 ? <div style={S.empty}>暂无客户，点击右上角「+ 增加客户」创建</div> : null}
        </div>

        {drawerOpen && (
          <CustomerDrawer
            editing={editingCustomer}
            onClose={() => {
              setDrawerOpen(false)
              setEditingCustomer(null)
            }}
          />
        )}
    </div>
  )
}

interface EvalRow {
  id: string
  dim: string
  score: number
  enabled: boolean
}
type TenantWithEvals = TenantState & { evals?: EvalRow[] }

const DEFAULT_EVALS: EvalRow[] = [
  { id: "ev-1", dim: "发现与受理及时", score: 30, enabled: true },
  { id: "ev-2", dim: "处置质效", score: 40, enabled: true },
  { id: "ev-3", dim: "核查规范", score: 20, enabled: true },
  { id: "ev-4", dim: "群众满意度", score: 10, enabled: true },
]

function EvalPage() {
  const { t } = useV20()
  const rows = (t as TenantWithEvals).evals ?? DEFAULT_EVALS
  const total = rows.filter((r) => r.enabled).reduce((a, b) => a + b.score, 0)
  return (
    <div style={S.card}>
      <div style={S.cardHead}>
        <div style={S.cardTitle}>治理评价标准</div>
        <div style={S.cardNote}>评价维度与权重 · 启用维度合计 {total} 分</div>
      </div>
      <div style={{ overflowX: "auto" }}>
        <table style={S.table}>
          <thead>
            <tr>
              <th style={S.th}>评价维度</th>
              <th style={S.th}>权重分值</th>
              <th style={S.th}>状态</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id}>
                <td style={{ ...S.td, ...S.tdName }}>{r.dim}</td>
                <td style={S.td}>{r.score}</td>
                <td style={S.td}>
                  {r.enabled ? chipOf("启用", "var(--green)", "rgba(53,185,133,0.12)") : chipOf("停用", "var(--muted-foreground)", "rgba(110,129,151,0.14)")}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}

/* ───────────────────────── 空间与地图模式（三档空间能力自适应总开关） ───────────────────────── */

function SpaceModePage({ onGoEvents }: { onGoEvents?: () => void }) {
  const { t, act } = useV20()
  const tier = spatialTierOf(t.meta)
  const hasSubArea = t.meta.hasSubArea !== false
  const unitTerm = t.meta.unitTerm ?? (t.meta.template === "scenic" ? "片区" : "街道")
  const spatialBoundCount = useMemo(
    () => t.stds.filter((s) => s.status === "启用" && resolveStdRouting(t, s).defaultOrgSpec === "auto_spatial").length,
    [t],
  )

  const applyTier = (nextTier: "grid" | "subarea" | "flat") => {
    act.editConfig((tt) => {
      if (nextTier === "grid") {
        tt.meta.hasSubArea = true
        tt.meta.hasGridMap = true
        if (!tt.meta.unitTerm) tt.meta.unitTerm = "街道"
      } else if (nextTier === "subarea") {
        tt.meta.hasSubArea = true
        tt.meta.hasGridMap = false
      } else {
        tt.meta.hasSubArea = false
        tt.meta.hasGridMap = false
      }
    })
  }

  const cards: { k: "grid" | "subarea" | "flat"; title: string; desc: string }[] = [
    {
      k: "grid",
      title: "按责任网格管理",
      desc: `启用${unitTerm}与责任网格图层，支持按网格统计与落格核验`,
    },
    {
      k: "subarea",
      title: `按${unitTerm}管理（无网格）`,
      desc: `相机绑定至${unitTerm}，地图与统计按${unitTerm}及采集相机呈现`,
    },
    {
      k: "flat",
      title: "全域统一管理（无片区无网格）",
      desc: "不划分地理片区，按采集相机点位与职能部门直管",
    },
  ]

  return (
    <div style={S.card}>
      {tier === "flat" && spatialBoundCount > 0 && (
        <div
          style={{
            margin: "14px 18px 0",
            padding: "10px 14px",
            borderRadius: "8px",
            backgroundColor: "rgba(245,158,11,0.10)",
            border: "1px solid rgba(245,158,11,0.34)",
            fontSize: "12px",
            color: "var(--foreground)",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "10px",
            flexWrap: "wrap",
          }}
        >
          <span>
            ⚠️ 有 <strong>{spatialBoundCount}</strong> 类事件原默认责任单位为「事发地所属街道」，请指定固定承办部门。
          </span>
          {onGoEvents && (
            <button type="button" style={S.btnLink} onClick={onGoEvents}>
              去调整 ›
            </button>
          )}
        </div>
      )}
      <div style={S.cardHead}>
        <div style={S.cardTitle}>空间与地图模式</div>
      </div>

      <div style={{ padding: "16px 18px", display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 12 }}>
        {cards.map((c) => {
          const active = tier === c.k
          return (
            <div
              key={c.k}
              onClick={() => applyTier(c.k)}
              style={{
                padding: "14px 16px",
                borderRadius: 10,
                cursor: "pointer",
                border: active ? "2px solid var(--primary)" : "1px solid var(--border)",
                backgroundColor: active ? "rgba(50,109,255,0.07)" : "var(--card-2)",
                display: "flex",
                flexDirection: "column",
                gap: 6,
                transition: "all 0.16s ease",
              }}
            >
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6 }}>
                <span style={{ fontSize: 13.5, fontWeight: 700, color: "var(--foreground)" }}>{c.title}</span>
                <span
                  style={{
                    width: 15,
                    height: 15,
                    flexShrink: 0,
                    borderRadius: "50%",
                    border: active ? "4.5px solid var(--primary)" : "1.5px solid var(--border-strong)",
                  }}
                />
              </div>
              <div style={{ fontSize: 12, color: "var(--muted-foreground)", lineHeight: 1.5 }}>{c.desc}</div>
            </div>
          )
        })}
      </div>

      {hasSubArea && (
        <div style={{ padding: "0 18px 16px", display: "flex", alignItems: "center", gap: 10 }}>
          <span style={{ fontSize: 12, color: "var(--muted-foreground)" }}>一级辖区称谓：</span>
          {(["街道", "片区"] as const).map((term) => (
            <button
              key={term}
              type="button"
              onClick={() => act.editConfig((tt) => { tt.meta.unitTerm = term })}
              style={{
                padding: "3px 12px",
                borderRadius: 6,
                fontSize: 12,
                fontWeight: unitTerm === term ? 700 : 500,
                cursor: "pointer",
                border: unitTerm === term ? "1px solid var(--primary)" : "1px solid var(--border)",
                backgroundColor: unitTerm === term ? "rgba(50,109,255,0.11)" : "var(--control-bg)",
                color: unitTerm === term ? "var(--primary)" : "var(--foreground)",
              }}
            >
              {term}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

/* ═════════════════════ 默认导出：V20Config ═════════════════════ */

export default function V20Config() {
  const { s, t, myRole } = useV20()
  const isSuper = s.currentTenantId === "seetime"
  const [menu, setMenu] = useState(isSuper ? "customers" : "org")
  const mainWf = getWorkflowProfiles(t).find((w) => w.loopPath === "大循环") ?? getWorkflowProfiles(t)[0]
  const activeClaimsCount = t.claims.filter((c) => (c.id === "void" ? Boolean(mainWf?.enableStrictVoid) : true)).length

  const validCfgFilter = useMemo(() => {
    if (isSuper || !myRole?.configPages || myRole.configPages.length === 0) return null
    const known = new Set<string>(CFG_SUB_PAGES.map((p) => p.k))
    const matched = myRole.configPages.filter((k) => known.has(k))
    return matched.length > 0 ? new Set(matched) : null
  }, [isSuper, myRole])

  const rawGroups: NavGroup[] = isSuper
    ? [
        {
          title: "平台",
          items: [
            { k: "customers", label: "客户", count: (t.customers ?? []).length },
            { k: "eval", label: "治理评价标准" },
          ],
        },
      ]
    : [
        {
          title: "组织与权限",
          items: [
            { k: "org", label: "组织与空间", count: t.orgs.length },
            { k: "role", label: "角色权限", count: t.roles.length },
            { k: "account", label: "人员账号", count: t.accounts.length },
          ],
        },
        {
          title: "业务配置",
          items: [
            { k: "workflow", label: "办理流程", count: getWorkflowProfiles(t).filter((w) => w.enabled).length },
            { k: "events", label: "事件办理规则", count: t.stds.filter((x) => x.status === "启用").length },
            { k: "claim", label: "认领与回收", count: activeClaimsCount },
          ],
        },
      ]

  const groups: NavGroup[] = validCfgFilter
    ? rawGroups
        .map((g) => ({ ...g, items: g.items.filter((i) => validCfgFilter.has(i.k)) }))
        .filter((g) => g.items.length > 0)
    : rawGroups

  const keys = groups.flatMap((g) => g.items.map((i) => i.k))
  const cur = keys.includes(menu) ? menu : keys[0]
  return (
    <div style={{ height: "100%", display: "flex", overflow: "hidden", backgroundColor: "var(--background)" }}>
      <Sidebar menu={cur} onNav={setMenu} groups={groups} />
      <div style={{ flex: 1, minWidth: 0, height: "100%", overflowY: "auto", padding: "18px 22px", display: "flex", flexDirection: "column" }}>
        {cur === "events" ? <EventRulesPage goTo={setMenu} /> : null}
        {cur === "workflow" ? <WorkflowMechanismPage goTo={setMenu} /> : null}
        {cur === "claim" ? <ClaimPage /> : null}
        {cur === "org" ? <OrgPage goTo={setMenu} /> : null}
        {cur === "role" ? <RolePage goTo={setMenu} /> : null}
        {cur === "account" ? <AccountPage goTo={setMenu} /> : null}
        {cur === "customers" ? <CustomersPage /> : null}
        {cur === "eval" ? <EvalPage /> : null}
      </div>
    </div>
  )
}

import React, { useMemo, useState } from "react"
import { useV20, refCheck } from "../store"
import { ACTION_DEFS, FIELD_LOCKED_ACTIONS, spatialTierOf } from "../types"
import type {
  ActionCode,
  AppModuleId,
  ClaimRow,
  EventRef,
  LiveTabId,
  LoopPath,
  MenuId,
  OrgNode,
  OrgType,
  RoleDef,
  SlaRow,
  StdRow,
  TenantState,
  TenantTemplate,
} from "../types"
import {
  enumDestScenarios,
  eventLabel,
  matchDispatchRule,
  orgSubtree,
  ruleEventsLabel,
  ruleEventsOf,
  ruleOrgDisplay,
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
  const { t } = useV20()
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
          <span style={{ fontSize: "14px", fontWeight: 800, color: "var(--foreground)" }}>治理配置</span>
          {chipOf(templateLabel(t.meta.template), "var(--primary)", "rgba(50,109,255,0.12)")}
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
          padding: "10px 11px",
          borderRadius: "10px",
          border: "1px dashed var(--border)",
          backgroundColor: "var(--card-2)",
          fontSize: "11px",
          color: "var(--muted-foreground)",
          lineHeight: 1.6,
        }}
      >
        <div style={{ fontWeight: 700, color: "var(--foreground)", marginBottom: "3px" }}>三层标准权限模型</div>
        <div>组织定层级 · 角色定双端功能与动作 · 岗位绑负责事件与空间，保存立即生效。</div>
      </div>
    </aside>
  )
}

function OrgSectionHeader({ active, onNav }: { active: "org" | "post" | "role" | "account"; onNav: (k: string) => void }) {
  const { t } = useV20()
  const tabs: { k: "org" | "post" | "role" | "account"; label: string; n: number }[] = [
    { k: "org", label: "组织", n: t.orgs.length },
    { k: "post", label: "岗位", n: t.posts.length },
    { k: "role", label: "角色", n: t.roles.length },
    { k: "account", label: "账号", n: t.accounts.length },
  ]
  return (
    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "12px", flexWrap: "wrap", marginBottom: "12px" }}>
      <div>
        <div style={{ fontSize: "16px", fontWeight: 800, color: "var(--foreground)" }}>组织机构与权限台账</div>
        <div style={{ fontSize: "11.5px", color: "var(--muted-foreground)", marginTop: "2px" }}>
          维护本租户组织树、业务岗位（事件+空间多选）、双端角色权限模板与人员账号映射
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
  return (
    <div style={{ display: "flex", flexDirection: "column", flex: 1, minHeight: 0 }}>
      <OrgSectionHeader active="org" onNav={goTo} />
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
                  <div style={{ fontSize: "11px", color: "var(--muted-foreground)" }}>直属下级单元</div>
                  <div style={{ fontSize: "13px", fontWeight: 700, color: "var(--foreground)", marginTop: "4px" }}>{subCount} 个</div>
                </div>
                <div>
                  <div style={{ fontSize: "11px", color: "var(--muted-foreground)" }}>挂载岗位 / 账号</div>
                  <div style={{ fontSize: "13px", fontWeight: 700, color: "var(--primary)", marginTop: "4px" }}>
                    {posts.length} 岗 · {accs.length} 人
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
                  <div style={S.cardTitle}>直属下级组织</div>
                  <div style={S.cardNote}>共 {subOrgs.length} 个单元 · 点击可快速下钻查看</div>
                </div>
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(210px, 1fr))", gap: "10px", padding: "12px 16px" }}>
                {subOrgs.map((child) => {
                  const childPosts = t.posts.filter((p) => p.orgId === child.id).length
                  const childAccs = t.accounts.filter((a) => a.orgId === child.id).length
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
                        岗位 {childPosts} · 成员 {childAccs}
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
                <div style={S.cardTitle}>本组织挂载岗位</div>
                <div style={S.cardNote}>共 {posts.length} 个</div>
              </div>
              <button type="button" style={S.btnLink} onClick={() => goTo("post")}>
                前往岗位管理 ›
              </button>
            </div>
            <div style={{ overflowX: "auto" }}>
              <table style={S.table}>
                <thead>
                  <tr>
                    <th style={S.th}>岗位名称</th>
                    <th style={S.th}>绑定角色</th>
                    <th style={S.th}>负责事件</th>
                    <th style={S.th}>负责空间单元</th>
                    <th style={S.th}>在岗人员</th>
                  </tr>
                </thead>
                <tbody>
                  {posts.map((p) => (
                    <tr key={p.id}>
                      <td style={{ ...S.td, ...S.tdName, whiteSpace: "nowrap" }}>{p.name}</td>
                      <td style={{ ...S.td, whiteSpace: "nowrap" }}>{roleName(p.roleId)}</td>
                      <td style={S.td}>{fmtEventRefs(p.events)}</td>
                      <td style={S.td}>{p.areas.join("、") || "不限"}</td>
                      <td style={S.td}>{t.accounts.filter((a) => a.postId === p.id).map((a) => a.name).join("、") || "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {posts.length === 0 ? <div style={S.empty}>该组织下暂无直属岗位</div> : null}
            </div>
          </div>

          <div style={S.card}>
            <div style={{ ...S.cardHead, justifyContent: "space-between" }}>
              <div style={{ display: "flex", alignItems: "baseline", gap: "8px" }}>
                <div style={S.cardTitle}>本组织直属账号</div>
                <div style={S.cardNote}>共 {accs.length} 人</div>
              </div>
              <button type="button" style={S.btnLink} onClick={() => goTo("account")}>
                前往账号管理 ›
              </button>
            </div>
            <div style={{ overflowX: "auto" }}>
              <table style={S.table}>
                <thead>
                  <tr>
                    <th style={S.th}>姓名</th>
                    <th style={S.th}>手机号</th>
                    <th style={S.th}>所属岗位</th>
                    <th style={S.th}>状态</th>
                  </tr>
                </thead>
                <tbody>
                  {accs.map((a) => (
                    <tr key={a.id}>
                      <td style={{ ...S.td, ...S.tdName, whiteSpace: "nowrap" }}>{a.name}</td>
                      <td style={{ ...S.td, fontFamily: "JetBrains Mono, monospace", whiteSpace: "nowrap" }}>{a.phone}</td>
                      <td style={{ ...S.td, whiteSpace: "nowrap" }}>{t.posts.find((p) => p.id === a.postId)?.name ?? "—"}</td>
                      <td style={S.td}>
                        <Chip status={a.status} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {accs.length === 0 ? <div style={S.empty}>该组织下暂无直属账号</div> : null}
            </div>
          </div>
        </div>
      </div>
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
  { k: "accept", label: "待受理", hint: "向 Agent 认领受理" },
  { k: "dispose", label: "待处置(单位调度)", hint: "仅单位退回/报作废调度" },
  { k: "verify", label: "待核查", hint: "向 Agent 认领核查/单位自核" },
  { k: "voidreview", label: "待作废审核", hint: "向 Agent 认领作废裁定" },
]

const APP_MODULES: { k: AppModuleId; label: string; desc: string }[] = [
  { k: "app_home", label: "态势首页", desc: "AI 压力评估与最新事件" },
  { k: "app_warn", label: "预警中心", desc: "实时发生中/已消散流" },
  { k: "app_chat", label: "AI 对话 (Chat✦)", desc: "语音/文字问态势与出日报" },
  { k: "app_stats", label: "统计 (运行看板)", desc: "AI 看板解读与 24h 趋势" },
  { k: "app_task", label: "任务办理模块", desc: "任务概览、现场处置反馈、核查上报" },
]

function appModeSummary(mods?: AppModuleId[]): { badge: React.ReactNode; desc: string } {
  const list = mods && mods.length > 0 ? mods : ["app_home", "app_warn", "app_chat", "app_stats"]
  const hasTask = list.includes("app_task")
  const hasSitu = list.some((m) => m !== "app_task")
  if (hasTask && !hasSitu) {
    return {
      badge: chipOf("App：3 Tab 一线作业态", "#0B9289", "rgba(36,214,210,0.14)"),
      desc: "底栏呈现「概览 | 任务 | 我的」，聚焦现场处置反馈或核查上报",
    }
  }
  if (hasTask && hasSitu) {
    return {
      badge: chipOf("App：5 Tab 复合主管态", "var(--purple)", "rgba(117,104,216,0.13)"),
      desc: "底栏保留完整 5 Tab，且在态势首页顶部浮现「事件处理」快捷任务卡",
    }
  }
  return {
    badge: chipOf("App：5 Tab 管理态势态", "var(--primary)", "rgba(50,109,255,0.12)"),
    desc: "底栏呈现「首页 | 预警中心 | Chat✦ | 统计 | 我的」",
  }
}

function InheritedRolePreview({ role }: { role?: RoleDef }) {
  if (!role) return null
  const appInfo = appModeSummary(role.appModules)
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
        Web 菜单：{role.menus.map((m) => ALL_MENUS.find((x) => x.k === m)?.label ?? m).join("、") || "无"}
        {role.liveTabs.length > 0 ? `（实时治理：${role.liveTabs.map((x) => LIVE_TABS.find((t) => t.k === x)?.label ?? x).join(" / ")}）` : ""}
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

/* ───────────────────────── 3. 角色（Web + 治理 App 双端配置 + 核查上报权限 + 高辨识度分区美化） ───────────────────────── */

function RoleDrawer({ id, onClose }: { id: string | null; onClose: () => void }) {
  const { t, act } = useV20()
  const editing = id ? t.roles.find((r) => r.id === id) ?? null : null
  const [name, setName] = useState(editing?.name ?? "")
  const [desc, setDesc] = useState(editing?.desc ?? "")
  const [menus, setMenus] = useState<MenuId[]>(editing?.menus ?? ["realtime"])
  const [liveTabs, setLiveTabs] = useState<LiveTabId[]>(editing?.liveTabs ?? ["accept"])
  const [appModules, setAppModules] = useState<AppModuleId[]>(
    editing?.appModules && editing.appModules.length > 0
      ? editing.appModules
      : ["app_home", "app_warn", "app_chat", "app_stats"],
  )
  const [actions, setActions] = useState<ActionCode[]>(editing?.actions ?? ["accept:dispatch"])
  const [err, setErr] = useState("")

  const hasFieldReport = actions.includes("verify:field_feedback")
  const hasFinalClose = actions.some((a) => FIELD_LOCKED_ACTIONS.includes(a))

  const toggleAction = (code: ActionCode) => {
    if (code === "verify:field_feedback" && !hasFieldReport && hasFinalClose) return
    if (FIELD_LOCKED_ACTIONS.includes(code) && !actions.includes(code) && hasFieldReport) return
    setActions((prev) => {
      const next = prev.includes(code) ? prev.filter((x) => x !== code) : [...prev, code]
      // 勾选「现场处置反馈」或「核查上报」时自动确保开启 App 任务办理模块
      if ((code === "dispose:execute" || code === "verify:field_feedback") && next.includes(code) && !appModules.includes("app_task")) {
        setAppModules((m) => [...m, "app_task"])
      }
      return next
    })
  }

  const toggleAppMod = (k: AppModuleId) => {
    setAppModules((prev) => {
      const next = prev.includes(k) ? prev.filter((x) => x !== k) : [...prev, k]
      return next.length === 0 ? [k] : next
    })
  }

  const save = () => {
    if (!name.trim()) {
      setErr("请填写角色名称")
      return
    }
    act.editConfig((tt) => {
      if (editing) {
        const r = tt.roles.find((x) => x.id === editing.id)
        if (r) {
          r.name = name.trim()
          r.desc = desc.trim() || undefined
          r.menus = menus
          r.liveTabs = liveTabs
          r.appModules = appModules
          r.actions = actions
        }
      } else {
        tt.roles.push({
          id: nid(),
          name: name.trim(),
          desc: desc.trim() || undefined,
          menus,
          liveTabs,
          appModules,
          configPages: [],
          actions,
        })
      }
    })
    onClose()
  }

  const groups: { key: "受理" | "处置" | "核查" | "跨级"; title: string }[] = [
    { key: "受理", title: "线索审核与立案派发" },
    { key: "处置", title: "现场处置与单位调度" },
    { key: "核查", title: "核查上报、终审结案与作废裁定" },
    { key: "跨级", title: "跨层级升级协调" },
  ]
  const appPreview = appModeSummary(appModules)

  const sectionCard: React.CSSProperties = {
    border: "1px solid var(--border)",
    borderRadius: "10px",
    backgroundColor: "var(--card-2)",
    padding: "12px",
    display: "flex",
    flexDirection: "column",
    gap: "10px",
  }

  return (
    <>
      <div style={S.scrim} onClick={onClose} />
      <div
        role="dialog"
        aria-label={editing ? "编辑角色" : "新建角色"}
        style={{ ...S.drawer, width: "540px", maxWidth: "94vw" }}
      >
        <div style={S.drawerHead}>
          <div>
            <div style={{ fontSize: "14px", fontWeight: 800, color: "var(--foreground)" }}>
              {editing ? `编辑角色 · ${editing.name}` : "新建角色权限模板"}
            </div>
            <div style={{ fontSize: "11px", color: "var(--muted-foreground)", marginTop: "2px" }}>
              统一配置 Web 端功能菜单、治理 App 端模块与双端业务操作权限
            </div>
          </div>
          <button type="button" style={{ ...S.btnLink, color: "var(--muted-foreground)", fontSize: "16px" }} onClick={onClose}>
            ✕
          </button>
        </div>

        <div style={S.drawerBody}>
          <FormStack>
            {/* 分区 1：角色身份标识 */}
            <div style={sectionCard}>
              <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                <span style={{ width: 4, height: 14, borderRadius: 2, backgroundColor: "var(--primary)" }} />
                <span style={{ fontSize: "12.5px", fontWeight: 800, color: "var(--foreground)" }}>1. 角色名称与职责说明</span>
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "180px 1fr", gap: "10px" }}>
                <Field label="角色名称" err={err}>
                  <input style={S.input} value={name} onChange={(e) => { setName(e.target.value); setErr("") }} placeholder="如：外场核查员" />
                </Field>
                <Field label="职责简述">
                  <input style={S.input} value={desc} onChange={(e) => setDesc(e.target.value)} placeholder="选填，说明该角色的作业场景" />
                </Field>
              </div>
            </div>

            {/* 分区 2：Web 端与治理 App 端功能权限 */}
            <div style={sectionCard}>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px", flexWrap: "wrap" }}>
                <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                  <span style={{ width: 4, height: 14, borderRadius: 2, backgroundColor: "#0B9289" }} />
                  <span style={{ fontSize: "12.5px", fontWeight: 800, color: "var(--foreground)" }}>2. 功能菜单权限（Web 端 + 治理 App 端）</span>
                </div>
                {appPreview.badge}
              </div>

              {/* Web 端 */}
              <div style={{ padding: "10px", borderRadius: "8px", backgroundColor: "var(--control-bg)", border: "1px solid var(--border)" }}>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "8px" }}>
                  <span style={{ fontSize: "12px", fontWeight: 700, color: "var(--foreground)" }}>Web 平台一级菜单</span>
                  {platformBadge("Web")}
                </div>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: "6px" }}>
                  {ALL_MENUS.map((m) => {
                    const on = menus.includes(m.k)
                    return (
                      <label
                        key={m.k}
                        style={{
                          display: "flex",
                          alignItems: "center",
                          gap: "6px",
                          padding: "6px 8px",
                          borderRadius: "7px",
                          fontSize: "12px",
                          fontWeight: on ? 700 : 500,
                          cursor: "pointer",
                          border: on ? "1px solid var(--primary)" : "1px solid var(--border)",
                          backgroundColor: on ? "rgba(50,109,255,0.10)" : "transparent",
                          color: on ? "var(--primary)" : "var(--foreground)",
                        }}
                      >
                        <input
                          type="checkbox"
                          checked={on}
                          onChange={() => setMenus((prev) => (prev.includes(m.k) ? prev.filter((x) => x !== m.k) : [...prev, m.k]))}
                          style={{ margin: 0 }}
                        />
                        <span>{m.label}</span>
                      </label>
                    )
                  })}
                </div>

                {menus.includes("realtime") && (
                  <div style={{ marginTop: "10px", paddingTop: "8px", borderTop: "1px dashed var(--border)" }}>
                    <div style={{ fontSize: "11px", fontWeight: 700, color: "var(--muted-foreground)", marginBottom: "6px" }}>
                      AI 实时治理可见工作台页签
                    </div>
                    <div style={{ display: "flex", flexWrap: "wrap", gap: "6px" }}>
                      {LIVE_TABS.map((tb) => {
                        const on = liveTabs.includes(tb.k)
                        return (
                          <label
                            key={tb.k}
                            title={tb.hint}
                            style={{
                              display: "inline-flex",
                              alignItems: "center",
                              gap: "5px",
                              padding: "4px 9px",
                              borderRadius: "6px",
                              fontSize: "11.5px",
                              cursor: "pointer",
                              border: on ? "1px solid var(--primary)" : "1px solid var(--border)",
                              backgroundColor: on ? "rgba(50,109,255,0.09)" : "transparent",
                              color: on ? "var(--primary)" : "var(--foreground)",
                              fontWeight: on ? 600 : 400,
                            }}
                          >
                            <input
                              type="checkbox"
                              checked={on}
                              onChange={() => setLiveTabs((prev) => (prev.includes(tb.k) ? prev.filter((x) => x !== tb.k) : [...prev, tb.k]))}
                              style={{ margin: 0 }}
                            />
                            <span>{tb.label}</span>
                          </label>
                        )
                      })}
                    </div>
                  </div>
                )}
              </div>

              {/* 治理 App 端 */}
              <div style={{ padding: "10px", borderRadius: "8px", backgroundColor: "var(--control-bg)", border: "1px solid var(--border)" }}>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "4px" }}>
                  <span style={{ fontSize: "12px", fontWeight: 700, color: "var(--foreground)" }}>治理 App 端功能模块</span>
                  {platformBadge("App")}
                </div>
                <div style={{ fontSize: "11px", color: "var(--muted-foreground)", marginBottom: "8px" }}>
                  {appPreview.desc}
                </div>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(2, 1fr)", gap: "6px" }}>
                  {APP_MODULES.map((m) => {
                    const on = appModules.includes(m.k)
                    return (
                      <label
                        key={m.k}
                        style={{
                          display: "flex",
                          alignItems: "flex-start",
                          gap: "7px",
                          padding: "7px 9px",
                          borderRadius: "7px",
                          cursor: "pointer",
                          border: on ? "1px solid #0B9289" : "1px solid var(--border)",
                          backgroundColor: on ? "rgba(36,214,210,0.09)" : "transparent",
                        }}
                      >
                        <input
                          type="checkbox"
                          checked={on}
                          onChange={() => toggleAppMod(m.k)}
                          style={{ marginTop: 2 }}
                        />
                        <div>
                          <div style={{ fontSize: "12px", fontWeight: 700, color: on ? "#0B9289" : "var(--foreground)" }}>{m.label}</div>
                          <div style={{ fontSize: "10.5px", color: "var(--muted-foreground)", marginTop: "1px" }}>{m.desc}</div>
                        </div>
                      </label>
                    )
                  })}
                </div>
              </div>
            </div>

            {/* 分区 3：业务操作权限矩阵 */}
            <div style={sectionCard}>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px", flexWrap: "wrap" }}>
                <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                  <span style={{ width: 4, height: 14, borderRadius: 2, backgroundColor: "var(--purple)" }} />
                  <span style={{ fontSize: "12.5px", fontWeight: 800, color: "var(--foreground)" }}>
                    3. 业务操作权限（已选 {actions.length} 项）
                  </span>
                </div>
                <span style={{ fontSize: "10.5px", color: "var(--muted-foreground)" }}>
                  外场「核查上报」与「终审结案/作废」互斥防自审
                </span>
              </div>

              {groups.map((g) => (
                <div key={g.key} style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
                  <div style={{ fontSize: "11px", fontWeight: 700, color: "var(--muted-foreground)" }}>{g.title}</div>
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(2, 1fr)", gap: "6px" }}>
                    {ACTION_DEFS.filter((a) => a.group === g.key).map((a) => {
                      const on = actions.includes(a.code)
                      const locked =
                        (a.code === "verify:field_feedback" && !on && hasFinalClose) ||
                        (FIELD_LOCKED_ACTIONS.includes(a.code) && !on && hasFieldReport)
                      return (
                        <label
                          key={a.code}
                          title={locked ? "防自审互斥：外场核查上报角色不可兼任终审结案或批准作废" : a.desc}
                          style={{
                            display: "flex",
                            flexDirection: "column",
                            gap: "4px",
                            padding: "8px 10px",
                            borderRadius: "8px",
                            cursor: locked ? "not-allowed" : "pointer",
                            border: on ? "1px solid var(--primary)" : "1px solid var(--border)",
                            backgroundColor: on ? "rgba(50,109,255,0.09)" : "var(--control-bg)",
                            opacity: locked ? 0.45 : 1,
                          }}
                        >
                          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "6px" }}>
                            <span style={{ display: "inline-flex", alignItems: "center", gap: "6px", fontSize: "12px", fontWeight: 700, color: on ? "var(--primary)" : "var(--foreground)" }}>
                              <input type="checkbox" checked={on} disabled={locked} onChange={() => toggleAction(a.code)} style={{ margin: 0 }} />
                              <span>{a.name}</span>
                            </span>
                            {platformBadge(a.platform)}
                          </div>
                          <div style={{ fontSize: "10.5px", color: "var(--muted-foreground)", paddingLeft: "18px", lineHeight: 1.4 }}>
                            {a.desc}
                          </div>
                        </label>
                      )
                    })}
                  </div>
                </div>
              ))}
            </div>
          </FormStack>
        </div>

        <div style={S.drawerFoot}>
          <button type="button" style={S.btnSecondary} onClick={onClose}>
            取消
          </button>
          <button type="button" style={S.btnPrimary} onClick={save}>
            保存角色配置
          </button>
        </div>
      </div>
    </>
  )
}

function RolePage({ goTo }: { goTo: (k: string) => void }) {
  const { t, act } = useV20()
  const [kw, setKw] = useState("")
  const [openId, setOpenId] = useState<string | null>(null)
  const [delId, setDelId] = useState<string | null>(null)
  const rows = t.roles.filter((r) => !kw.trim() || r.name.includes(kw.trim()) || (r.desc ?? "").includes(kw.trim()))
  const del = delId ? t.roles.find((r) => r.id === delId) ?? null : null
  return (
    <div>
      <OrgSectionHeader active="role" onNav={goTo} />
      <div style={S.card}>
        <div style={S.cardHead}>
          <div style={S.cardTitle}>角色权限模板</div>
          <div style={S.cardNote}>统一管理 Web 端与治理 App 端功能模块、以及 15 项业务操作权限（含核查上报）</div>
        </div>
        <div style={{ ...S.toolbar, justifyContent: "space-between" }}>
          <input style={S.search} placeholder="搜索角色名称或职责说明…" value={kw} onChange={(e) => setKw(e.target.value)} />
          <button type="button" style={S.btnPrimary} onClick={() => setOpenId("")}>
            + 新建角色
          </button>
        </div>
        <div style={{ overflowX: "auto" }}>
          <table style={S.table}>
            <thead>
              <tr>
                <th style={{ ...S.th, width: "180px" }}>角色名称</th>
                <th style={{ ...S.th, width: "220px" }}>Web 功能权限</th>
                <th style={{ ...S.th, width: "200px" }}>治理 App 端形态</th>
                <th style={S.th}>业务操作权限</th>
                <th style={{ ...S.th, textAlign: "right", width: "100px" }}>操作</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const ref = refCheck(t, "role", r.id)
                const appInfo = appModeSummary(r.appModules)
                const actList = ACTION_DEFS.filter((a) => r.actions.includes(a.code))
                return (
                  <tr key={r.id}>
                    <td style={S.td}>
                      <div style={{ fontWeight: 700, fontSize: "13px", color: "var(--foreground)" }}>{r.name}</div>
                      {r.desc && <div style={{ fontSize: "11px", color: "var(--muted-foreground)", marginTop: "3px", lineHeight: 1.45 }}>{r.desc}</div>}
                    </td>
                    <td style={S.td}>
                      <div style={{ display: "flex", flexWrap: "wrap", gap: "4px" }}>
                        {r.menus.map((m) => (
                          <span
                            key={m}
                            style={{
                              fontSize: "11px",
                              padding: "2px 7px",
                              borderRadius: "5px",
                              backgroundColor: "rgba(50,109,255,0.09)",
                              color: "var(--primary)",
                              fontWeight: 600,
                            }}
                          >
                            {ALL_MENUS.find((x) => x.k === m)?.label ?? m}
                          </span>
                        ))}
                      </div>
                      {r.liveTabs.length > 0 && (
                        <div style={{ fontSize: "10.5px", color: "var(--muted-foreground)", marginTop: "4px" }}>
                          页签：{r.liveTabs.map((x) => LIVE_TABS.find((tb) => tb.k === x)?.label ?? x).join(" / ")}
                        </div>
                      )}
                    </td>
                    <td style={S.td}>
                      <div>{appInfo.badge}</div>
                      <div style={{ fontSize: "10.5px", color: "var(--muted-foreground)", marginTop: "4px" }}>
                        {(r.appModules && r.appModules.length > 0 ? r.appModules : ["app_home", "app_warn", "app_chat", "app_stats"])
                          .map((m) => APP_MODULES.find((x) => x.k === m)?.label.replace(/ \(.*\)/, "") ?? m)
                          .join(" · ")}
                      </div>
                    </td>
                    <td style={S.td}>
                      {actList.length === 0 ? (
                        <span style={{ fontSize: "11.5px", color: "var(--muted-foreground)" }}>纯管理/只读查看（不参与办案操作）</span>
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
                              <span style={{ fontSize: "10px", color: a.platform === "App" ? "#0B9289" : "var(--muted-foreground)" }}>
                                [{a.platform}]
                              </span>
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

/* ───────────────────────── 4. 账号 ───────────────────────── */

function AccountDrawer({ id, onClose }: { id: string | null; onClose: () => void }) {
  const { t, act } = useV20()
  const editing = id ? t.accounts.find((a) => a.id === id) ?? null : null
  const [name, setName] = useState(editing?.name ?? "")
  const [phone, setPhone] = useState(editing?.phone ?? "")
  const [orgId, setOrgId] = useState(editing?.orgId ?? t.orgs[0]?.id ?? "")
  const [postId, setPostId] = useState(editing?.postId ?? "")
  const [status, setStatus] = useState(editing?.status ?? "启用")
  const [err, setErr] = useState("")
  const orgPosts = t.posts.filter((p) => p.orgId === orgId)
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
    if (!postId) {
      setErr("请选择所属岗位")
      return
    }
    act.editConfig((tt) => {
      if (editing) {
        const a = tt.accounts.find((x) => x.id === editing.id)
        if (a) {
          a.name = name.trim()
          a.phone = phone.trim()
          a.orgId = orgId
          a.postId = postId
          a.status = status
        }
      } else {
        tt.accounts.push({ id: nid(), name: name.trim(), phone: phone.trim(), orgId, postId, status })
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
        <Field label="手机号" hint="Web / App 统一登录凭据，租户内唯一">
          <input style={S.input} value={phone} onChange={(e) => { setPhone(e.target.value); setErr("") }} placeholder="11 位手机号" />
        </Field>
        <Field label="所属组织">
          <CfgSelect
            value={orgId}
            onChange={(e) => {
              setOrgId(e.target.value)
              setPostId("")
            }}
          >
            {t.orgs.map((o) => (
              <option key={o.id} value={o.id}>
                {o.name}
              </option>
            ))}
          </CfgSelect>
        </Field>
        <Field label="所属岗位">
          <CfgSelect value={postId} onChange={(e) => setPostId(e.target.value)}>
            <option value="">请选择岗位</option>
            {orgPosts.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </CfgSelect>
        </Field>
        <Field label="状态">
          <Switch on={status === "启用"} onChange={(v) => setStatus(v ? "启用" : "停用")} label="启用" />
        </Field>
        {status === "停用" ? (
          <div style={S.cardNote}>停用后该账号名下已认领未办结的公共池案件将立即由 Agent 自动释放回池。</div>
        ) : null}
      </FormStack>
    </Drawer>
  )
}

function AccountPage({ goTo }: { goTo: (k: string) => void }) {
  const { t, act } = useV20()
  const [kw, setKw] = useState("")
  const [openId, setOpenId] = useState<string | null>(null)
  const [delId, setDelId] = useState<string | null>(null)
  const rows = t.accounts.filter((a) => {
    const q = kw.trim()
    if (!q) return true
    const post = t.posts.find((p) => p.id === a.postId)?.name ?? ""
    return a.name.includes(q) || a.phone.includes(q) || post.includes(q)
  })
  const del = delId ? t.accounts.find((a) => a.id === delId) ?? null : null
  return (
    <div>
      <OrgSectionHeader active="account" onNav={goTo} />
      <div style={S.card}>
        <div style={S.cardHead}>
          <div style={S.cardTitle}>人员账号</div>
          <div style={S.cardNote}>账号隶属于岗位，登录后自动继承岗位负责辖区与双端角色权限</div>
        </div>
        <div style={{ ...S.toolbar, justifyContent: "space-between" }}>
          <input style={S.search} placeholder="搜索姓名 / 手机号 / 岗位" value={kw} onChange={(e) => setKw(e.target.value)} />
          <button type="button" style={S.btnPrimary} onClick={() => setOpenId("")}>
            + 新建账号
          </button>
        </div>
        <div style={{ overflowX: "auto" }}>
          <table style={S.table}>
            <thead>
              <tr>
                <th style={S.th}>姓名</th>
                <th style={S.th}>手机号</th>
                <th style={S.th}>所属组织</th>
                <th style={S.th}>岗位</th>
                <th style={S.th}>绑定角色</th>
                <th style={S.th}>状态</th>
                <th style={{ ...S.th, textAlign: "right" }}>操作</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((a) => {
                const post = t.posts.find((p) => p.id === a.postId)
                return (
                  <tr key={a.id}>
                    <td style={{ ...S.td, ...S.tdName }}>{a.name}</td>
                    <td style={{ ...S.td, fontFamily: "JetBrains Mono, monospace" }}>{a.phone}</td>
                    <td style={S.td}>{t.orgs.find((o) => o.id === a.orgId)?.name ?? "—"}</td>
                    <td style={S.td}>{post?.name ?? "—"}</td>
                    <td style={S.td}>{t.roles.find((r) => r.id === post?.roleId)?.name ?? "—"}</td>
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

/* ───────────────────────── 5. 派发规则（事件大类/小类多选 + 冲突置灰 + 清晰「默认承办单位」 + 试算抽屉合并） ───────────────────────── */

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
      setErr("属地直派闭环（免中心受理）必须指定默认承办单位或按属地自动匹配")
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
              {SOURCE_OPTIONS.map((s) => (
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
                进中心待受理池，Agent 预填默认承办单位供人工核定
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
                属地直派闭环
              </div>
              <div style={{ fontSize: "10.5px", color: "var(--muted-foreground)", marginTop: "2px" }}>
                免中心受理，直接派达承办单位处置并由属地闭环核查
              </div>
            </div>
          </div>
        </Field>

        <Field label="默认承办单位（派发目标）" hint="决定命中规则后推荐或直派给哪个责任单位" err={err}>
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

/** 规则命中试算与完整性体检抽屉（合入派发规则页右上角工具按钮，不再单占左侧导航） */
function RuleSimDrawer({ onClose }: { onClose: () => void }) {
  const { t } = useV20()
  const enabledStds = t.stds.filter((s) => s.status === "启用")
  const [dsrc, setDsrc] = useState(SOURCE_OPTIONS[0])
  const [dminor, setDminor] = useState(enabledStds[0]?.minor ?? "")
  const [darea, setDarea] = useState(tenantSpatialOptions(t)[1] ?? t.meta.rootArea)

  const selStd = enabledStds.find((s) => s.minor === dminor) ?? enabledStds[0]
  const result = matchDispatchRule(
    t,
    dsrc,
    { category: selStd?.major ?? "", major: selStd?.major ?? "", minor: selStd?.minor ?? "" },
    darea,
  )
  const matched = result.status === "MATCHED"

  const anomalies = useMemo(() => {
    const out: { title: string; reason: string }[] = []
    for (const sc of enumDestScenarios(t)) {
      const m = matchDispatchRule(t, sc.source, sc.type, sc.area)
      if (m.status === "CONFLICT") {
        out.push({ title: `${sc.source} × ${sc.type.minor} × ${sc.area}`, reason: m.ruleSummary })
      } else if (m.status === "MATCHED" && m.org !== "manual" && !m.postId) {
        out.push({ title: `${sc.source} × ${sc.type.minor} × ${sc.area}`, reason: `承办单位下缺少具备「现场处置反馈」权限的岗位` })
      }
    }
    return out
  }, [t])

  return (
    <Drawer
      title="派发规则命中试算与冲突体检"
      onClose={onClose}
      foot={
        <button type="button" style={S.btnPrimary} onClick={onClose}>
          关闭
        </button>
      }
    >
      <FormStack>
        <div style={{ fontSize: "12px", color: "var(--muted-foreground)", lineHeight: 1.6 }}>
          本工具用于模拟「当某渠道在某片区上报某类事件时，系统会命中哪条派发规则、默认推荐给哪个单位与岗位」，不产生真实案件数据。
        </div>
        <Field label="模拟线索来源">
          <CfgSelect value={dsrc} onChange={(e) => setDsrc(e.target.value)}>
            {SOURCE_OPTIONS.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </CfgSelect>
        </Field>
        <Field label="模拟事件（大类 / 小类）">
          <CfgSelect value={dminor} onChange={(e) => setDminor(e.target.value)}>
            {enabledStds.map((s) => (
              <option key={s.id} value={s.minor}>
                {s.major} / {s.minor}
              </option>
            ))}
          </CfgSelect>
        </Field>
        <Field label="模拟发生空间单元">
          <CfgSelect value={darea} onChange={(e) => setDarea(e.target.value)}>
            {tenantSpatialOptions(t).map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </CfgSelect>
        </Field>

        <div
          style={{
            padding: "12px 14px",
            borderRadius: "10px",
            border: "1px solid var(--border)",
            backgroundColor: "var(--card-2)",
            display: "flex",
            flexDirection: "column",
            gap: "8px",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
            {matched
              ? chipOf("命中规则", "var(--green)", "rgba(53,185,133,0.12)")
              : result.status === "CONFLICT"
                ? chipOf("规则冲突", "var(--amber)", "rgba(255,122,66,0.12)")
                : chipOf("未命中 · 走人工指定", "var(--muted-foreground)", "rgba(110,129,151,0.14)")}
            {chipOf(result.path === "小循环" ? "属地直派闭环" : "经中心受理派发", "var(--primary)", "rgba(50,109,255,0.10)")}
          </div>
          <div style={{ fontSize: "12px", color: "var(--foreground)", fontWeight: 600 }}>
            默认承办单位：{result.org === "manual" ? "交由中心受理员人工指定" : (t.orgs.find((o) => o.id === result.org)?.name ?? "—")}
          </div>
          <div style={{ fontSize: "12px", color: "var(--foreground)" }}>
            承接岗位：{result.post}
          </div>
          <div style={{ fontSize: "11px", color: "var(--muted-foreground)", lineHeight: 1.5 }}>{result.ruleSummary}</div>
        </div>

        <div style={{ paddingTop: "8px", borderTop: "1px solid var(--border)" }}>
          <div style={{ fontSize: "12px", fontWeight: 700, color: "var(--foreground)", marginBottom: "6px" }}>
            全量配置冲突与缺岗体检（{anomalies.length === 0 ? "0 项异常" : `${anomalies.length} 项需关注`}）
          </div>
          {anomalies.length === 0 ? (
            <div style={{ fontSize: "11.5px", color: "var(--green)", padding: "8px 10px", borderRadius: "8px", backgroundColor: "rgba(53,185,133,0.08)" }}>
              ✓ 当前所有启用规则与承办单位岗位映射完整，无优先级冲突。
            </div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
              {anomalies.slice(0, 8).map((a, idx) => (
                <div key={idx} style={{ fontSize: "11.5px", padding: "8px 10px", borderRadius: "7px", backgroundColor: "rgba(255,122,66,0.08)", color: "var(--amber)" }}>
                  <div style={{ fontWeight: 700 }}>{a.title}</div>
                  <div style={{ marginTop: "2px", color: "var(--muted-foreground)" }}>{a.reason}</div>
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
        tag: "属地直派沉淀",
        impact: "预计减少 18% 受理耗时",
        summary: `近 14 天有 6 起「群众上报 · 永外街道 · 店外经营」经受理员手工改派至${yw.name}，建议一键沉淀为属地小循环规则，预计减少 18% 受理耗时。`,
        rule: { source: "群众上报", minor: "店外经营", area: "永外街道", path: "小循环", org: yw.id, orgLabel: yw.name },
      },
      {
        id: "evo-dc-2",
        tag: "人工改派收敛",
        impact: "预计缩短 24% 响应时长",
        summary: `近 14 天有 8 起「监督员上报 · 东花市街道 · 共享单车占道」均由人工指定派发至${dhs.name}，建议一键沉淀为属地直派小循环规则，预计缩短 24% 响应时长。`,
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
        tag: "属地直派沉淀",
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
      tag: "属地直派沉淀",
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

function RulePage() {
  const { t, act } = useV20()
  const [kw, setKw] = useState("")
  const [openId, setOpenId] = useState<string | null>(null)
  const [simOpen, setSimOpen] = useState(false)
  const [delId, setDelId] = useState<string | null>(null)
  const [insightCollapsed, setInsightCollapsed] = useState(false)
  const [adoptedIds, setAdoptedIds] = useState<string[]>([])
  const [aiGeneratedRuleIds, setAiGeneratedRuleIds] = useState<string[]>([])

  const suggestions = useMemo(() => buildRuleEvolutionSuggestions(t), [t])

  const isSuggestionAdopted = (sug: RuleEvolutionSuggestion) => {
    if (adoptedIds.includes(sug.id)) return true
    return t.rules.some(
      (r) =>
        r.source === sug.rule.source &&
        r.area === sug.rule.area &&
        r.path === sug.rule.path &&
        r.org === sug.rule.org &&
        ruleEventsOf(r).some((e) => e.level === "minor" && e.value === sug.rule.minor),
    )
  }

  const adoptSuggestion = (sug: RuleEvolutionSuggestion) => {
    if (isSuggestionAdopted(sug)) return
    const newId = nid()
    const ev: EventRef = { level: "minor", value: sug.rule.minor }
    act.editConfig((tt) => {
      tt.rules.unshift({
        id: newId,
        source: sug.rule.source,
        event: ev,
        events: [ev],
        area: sug.rule.area,
        path: sug.rule.path,
        org: sug.rule.org,
      })
    })
    setAdoptedIds((prev) => (prev.includes(sug.id) ? prev : [...prev, sug.id]))
    setAiGeneratedRuleIds((prev) => [newId, ...prev])
  }

  const pendingCount = suggestions.filter((sug) => !isSuggestionAdopted(sug)).length

  const rows = t.rules.filter((r) => {
    const q = kw.trim()
    if (!q) return true
    return r.source.includes(q) || r.area.includes(q) || ruleEventsLabel(r).includes(q) || ruleOrgDisplay(t, r.org).includes(q)
  })
  const del = delId ? t.rules.find((r) => r.id === delId) ?? null : null
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
      {/* ✦ AI 运行洞察 · 规则自进化建议卡 */}
      <div
        style={{
          borderRadius: "12px",
          border: "1px solid rgba(50,109,255,0.26)",
          background: "linear-gradient(135deg, rgba(50,109,255,0.08) 0%, rgba(16,185,129,0.08) 52%, rgba(139,92,246,0.07) 100%)",
          boxShadow: "0 4px 18px rgba(50,109,255,0.07)",
          overflow: "hidden",
        }}
      >
        <div
          style={{
            padding: "12px 16px",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "10px",
            flexWrap: "wrap",
            borderBottom: insightCollapsed ? "none" : "1px solid rgba(50,109,255,0.14)",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
            <span
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "5px",
                fontSize: "13.5px",
                fontWeight: 800,
                color: "var(--foreground)",
              }}
            >
              <span style={{ color: "var(--primary)" }}>✦</span>
              <span>AI 运行洞察 · 规则自进化建议</span>
            </span>
            {pendingCount > 0
              ? chipOf(`发现 ${pendingCount} 条可沉淀规则`, "var(--primary)", "rgba(50,109,255,0.12)", "rgba(50,109,255,0.25)")
              : chipOf("✓ 本期建议已全部采纳生效", "#059669", "rgba(16,185,129,0.14)", "rgba(16,185,129,0.32)")}
            <span style={{ fontSize: "11.5px", color: "var(--muted-foreground)" }}>
              基于「{t.meta.name}」近 14 天人工改派与办结耗时样本自动提炼
            </span>
          </div>
          <button
            type="button"
            onClick={() => setInsightCollapsed((v) => !v)}
            style={{
              padding: "4px 10px",
              borderRadius: "6px",
              border: "1px solid var(--border)",
              backgroundColor: "var(--card)",
              color: "var(--muted-foreground)",
              fontSize: "11.5px",
              fontWeight: 600,
              cursor: "pointer",
            }}
          >
            {insightCollapsed ? "展开建议 ▾" : "收起 ▴"}
          </button>
        </div>

        {!insightCollapsed && (
          <div style={{ padding: "12px 16px", display: "flex", flexDirection: "column", gap: "10px" }}>
            {suggestions.map((sug) => {
              const adopted = isSuggestionAdopted(sug)
              return (
                <div
                  key={sug.id}
                  style={{
                    padding: "11px 14px",
                    borderRadius: "10px",
                    backgroundColor: "var(--card)",
                    border: adopted ? "1px solid rgba(16,185,129,0.38)" : "1px solid var(--border)",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: "14px",
                    flexWrap: "wrap",
                  }}
                >
                  <div style={{ flex: 1, minWidth: "260px", display: "flex", flexDirection: "column", gap: "5px" }}>
                    <div style={{ display: "flex", alignItems: "center", gap: "6px", flexWrap: "wrap" }}>
                      {chipOf(sug.tag, "var(--primary)", "rgba(50,109,255,0.10)")}
                      {chipOf(sug.impact, "#059669", "rgba(16,185,129,0.12)")}
                      <span style={{ fontSize: "11px", color: "var(--muted-foreground)" }}>
                        拟生成：{sug.rule.source} × {sug.rule.minor} × {sug.rule.area} → {sug.rule.path === "小循环" ? "属地直派闭环" : "经中心受理派发"}（{sug.rule.orgLabel}）
                      </span>
                    </div>
                    <div style={{ fontSize: "12.5px", color: "var(--foreground)", lineHeight: 1.55, fontWeight: 500 }}>
                      {sug.summary}
                    </div>
                  </div>
                  <div style={{ flexShrink: 0 }}>
                    {adopted ? (
                      <span
                        style={{
                          display: "inline-flex",
                          alignItems: "center",
                          gap: "5px",
                          padding: "7px 13px",
                          borderRadius: "8px",
                          fontSize: "12px",
                          fontWeight: 700,
                          color: "#059669",
                          backgroundColor: "rgba(16,185,129,0.12)",
                          border: "1px solid rgba(16,185,129,0.34)",
                          whiteSpace: "nowrap",
                        }}
                      >
                        ✓ 已采纳并生效
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => adoptSuggestion(sug)}
                        style={{
                          display: "inline-flex",
                          alignItems: "center",
                          gap: "5px",
                          padding: "7px 14px",
                          borderRadius: "8px",
                          border: "none",
                          background: "linear-gradient(135deg, #326DFF 0%, #0EA5E9 100%)",
                          color: "#FFFFFF",
                          fontSize: "12px",
                          fontWeight: 700,
                          cursor: "pointer",
                          boxShadow: "0 4px 12px rgba(50,109,255,0.28)",
                          whiteSpace: "nowrap",
                        }}
                      >
                        ✦ 一键采纳并生成规则
                      </button>
                    )}
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </div>

      <div style={S.card}>
        <div style={{ ...S.cardHead, justifyContent: "space-between", flexWrap: "wrap" }}>
          <div style={{ display: "flex", alignItems: "baseline", gap: "10px", flexWrap: "wrap" }}>
            <div style={S.cardTitle}>派发规则</div>
            <div style={S.cardNote}>支持按「来源 × 多选事件大类/小类 × 空间单元」配置流转模式与默认承办单位（更具体者优先命中）</div>
          </div>
        </div>
        <div style={{ ...S.toolbar, justifyContent: "space-between", flexWrap: "wrap", paddingRight: "48px" }}>
          <input style={S.search} placeholder="搜索来源 / 事件 / 空间 / 默认承办单位…" value={kw} onChange={(e) => setKw(e.target.value)} />
          <div style={{ display: "flex", gap: "8px" }}>
            <button type="button" style={S.btnSecondary} onClick={() => setSimOpen(true)}>
              规则命中试算 / 体检
            </button>
            <button type="button" style={S.btnPrimary} onClick={() => setOpenId("")}>
              + 新建派发规则
            </button>
          </div>
        </div>
        <div style={{ overflowX: "auto" }}>
          <table style={S.table}>
            <thead>
              <tr>
                <th style={S.th}>线索来源</th>
                <th style={S.th}>适用事件（大类/小类）</th>
                <th style={S.th}>适用空间单元</th>
                <th style={S.th}>流转模式</th>
                <th style={S.th}>默认承办单位（派发目标）</th>
                <th style={{ ...S.th, textAlign: "right" }}>操作</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const isAiNew = aiGeneratedRuleIds.includes(r.id)
                return (
                  <tr key={r.id} style={isAiNew ? { backgroundColor: "rgba(16,185,129,0.06)" } : undefined}>
                    <td style={{ ...S.td, ...S.tdName, whiteSpace: "nowrap" }}>
                      <span>{r.source}</span>
                      {isAiNew && (
                        <span style={{ marginLeft: "6px" }}>
                          {chipOf("✦ AI 采纳新增", "#059669", "rgba(16,185,129,0.14)")}
                        </span>
                      )}
                    </td>
                    <td style={{ ...S.td, maxWidth: "300px" }}>{ruleEventsLabel(r)}</td>
                    <td style={{ ...S.td, whiteSpace: "nowrap" }}>{r.area}</td>
                    <td style={{ ...S.td, whiteSpace: "nowrap" }}>
                      {r.path === "小循环"
                        ? chipOf("属地直派闭环", "#0B9289", "rgba(36,214,210,0.14)")
                        : chipOf("经中心受理派发", "var(--primary)", "rgba(50,109,255,0.10)")}
                    </td>
                    <td style={S.td}>
                      <span style={{ fontWeight: r.org === "manual" ? 400 : 600, color: r.org === "manual" ? "var(--muted-foreground)" : "var(--foreground)" }}>
                        {ruleOrgDisplay(t, r.org)}
                      </span>
                    </td>
                    <td style={{ ...S.td, ...S.tdActions }}>
                      <button type="button" style={S.btnLink} onClick={() => setOpenId(r.id)}>
                        编辑
                      </button>
                      <button type="button" style={S.btnLinkDanger} onClick={() => setDelId(r.id)}>
                        删除
                      </button>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
          {rows.length === 0 ? <div style={S.empty}>暂无派发规则</div> : null}
        </div>
        {openId !== null ? <RuleDrawer id={openId || null} onClose={() => setOpenId(null)} /> : null}
        {simOpen ? <RuleSimDrawer onClose={() => setSimOpen(false)} /> : null}
        {del ? (
          <ConfirmModal
            title="删除派发规则"
            body="确认删除该派发规则？删除后相关事件将进入中心待受理池由人工研判指定。"
            confirmText="删除"
            onConfirm={() => {
              act.editConfig((tt) => {
                tt.rules = tt.rules.filter((x) => x.id !== del.id)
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
          <div>
            <div style={S.cardTitle}>Agent 认领与超时回收规则</div>
            <div style={{ ...S.cardNote, marginTop: "3px" }}>
              配置「待受理、待核查、待作废审核」三大公共坐席池的单次认领件数上限与超时未处理自动收回时长 T（保存后实时联动 AI 实时治理工作台）
            </div>
          </div>
          {savedToast && chipOf("✓ 已保存并实时生效", "var(--green)", "rgba(53,185,133,0.14)")}
        </div>

        <div style={{ overflowX: "auto" }}>
          <table style={S.table}>
            <thead>
              <tr>
                <th style={S.th}>待办认领池</th>
                <th style={S.th}>面向角色能力</th>
                <th style={{ ...S.th, width: "180px" }}>每次向 Agent 认领上限</th>
                <th style={{ ...S.th, width: "220px" }}>超时未处理自动收回时长 (T)</th>
                <th style={{ ...S.th, width: "160px" }}>超时自动回收</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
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
                      <span style={{ fontSize: "12px", color: "var(--muted-foreground)" }}>分钟后收回重分</span>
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
            justifyContent: "space-between",
            gap: "12px",
            flexWrap: "wrap",
          }}
        >
          <div style={{ fontSize: "11.5px", color: "var(--muted-foreground)", lineHeight: 1.6 }}>
            说明：① 公共池新单默认留在 Agent 池中，坐席点击「向 Agent 认领」按上限拉取，超 T 分钟未办自动回池供在岗同事认领；② 复核退回、补齐材料回传、外场核查回传等<strong>回流件</strong>与<strong>本单位唯一主管自核件</strong>定向直达对应经办人，免重复认领且不被回收到公共池。
          </div>
          <button type="button" style={S.btnPrimary} onClick={save}>
            保存认领与回收配置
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
  const [major, setMajor] = useState(editing?.major ?? existingMajors[0] ?? "")
  const [minor, setMinor] = useState(editing?.minor ?? "")
  const [criteria, setCriteria] = useState(editing?.criteria ?? "")
  const [materials, setMaterials] = useState(editing?.materials ?? "")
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
        }
      } else {
        tt.stds.push({ id: nid(), category: mj, major: mj, minor: mn, criteria: criteria.trim(), materials: materials.trim(), status: "启用" })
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
        <div style={S.cardTitle}>事件标准（两级统一标准字典）</div>
        <div style={S.cardNote}>全平台统一采用「事件大类 → 事件小类」两级结构，供岗位范围、派发规则、时限配置与 AI 识别统一引用</div>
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
              <th style={S.th}>立案判定标准</th>
              <th style={S.th}>取证要求</th>
              <th style={S.th}>状态</th>
              <th style={{ ...S.th, textAlign: "right" }}>操作</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((x) => (
              <tr key={x.id}>
                <td style={{ ...S.td, whiteSpace: "nowrap" }}>
                  {chipOf(x.major, "var(--primary)", "rgba(50,109,255,0.10)")}
                </td>
                <td style={{ ...S.td, ...S.tdName, whiteSpace: "nowrap" }}>{x.minor}</td>
                <td style={{ ...S.td, maxWidth: "320px" }}>{x.criteria}</td>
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
            ))}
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

/* ───────────────────────── 客户管理与评价标准（平台超管） ───────────────────────── */

const TPLS: { tpl: TenantTemplate; name: string; desc: string }[] = [
  { tpl: "city", name: "城市治理", desc: "区 / 街道 / 委办局 / 社区 / 科室 五级组织，中心受理与属地闭环协同" },
  { tpl: "scenic", name: "智慧景区", desc: "运营中心 / 游览片区 / 专业部门 / 一线班组，兼容景区电子地图" },
  { tpl: "light", name: "轻量直派", desc: "区 / 直属单位 两级组织，精简高效直派闭环" },
]

function CustomerDrawer({ onClose }: { onClose: () => void }) {
  const { act } = useV20()
  const [name, setName] = useState("")
  const [tpl, setTpl] = useState<TenantTemplate>("city")
  const [err, setErr] = useState("")
  const save = () => {
    if (!name.trim()) {
      setErr("请填写客户名称")
      return
    }
    const id = act.createCustomer(name.trim(), tpl)
    act.switchTenant(id)
    onClose()
  }
  return (
    <Drawer
      title="新建客户"
      onClose={onClose}
      foot={
        <>
          <button type="button" style={S.btnSecondary} onClick={onClose}>
            取消
          </button>
          <button type="button" style={S.btnPrimary} onClick={save}>
            创建并切入
          </button>
        </>
      }
    >
      <FormStack>
        <Field label="客户名称">
          <input style={S.input} value={name} onChange={(e) => setName(e.target.value)} placeholder="如 江宁区城市治理中心" />
        </Field>
        <Field label="行业模板">
          <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
            {TPLS.map((x) => {
              const on = tpl === x.tpl
              return (
                <div
                  key={x.tpl}
                  onClick={() => setTpl(x.tpl)}
                  style={{
                    display: "flex",
                    alignItems: "flex-start",
                    gap: "10px",
                    padding: "12px 14px",
                    borderRadius: "8px",
                    cursor: "pointer",
                    border: on ? "1px solid var(--primary)" : "1px solid var(--border)",
                    background: on ? "rgba(50,109,255,0.06)" : "transparent",
                  }}
                >
                  <span style={{ width: "14px", height: "14px", borderRadius: "999px", flex: "none", marginTop: "2px", border: on ? "4px solid var(--primary)" : "1px solid var(--muted-foreground)" }} />
                  <span style={{ minWidth: 0 }}>
                    <span style={{ display: "block", fontSize: "13px", fontWeight: 600 }}>{x.name}</span>
                    <span style={{ display: "block", fontSize: "11px", color: "var(--muted-foreground)", marginTop: "2px" }}>{x.desc}</span>
                  </span>
                </div>
              )
            })}
          </div>
        </Field>
        {err ? <div style={{ fontSize: "11px", color: "var(--red)" }}>{err}</div> : null}
      </FormStack>
    </Drawer>
  )
}

function CustomersPage() {
  const { t, act } = useV20()
  const [open, setOpen] = useState(false)
  const list = t.customers ?? []
  return (
    <div style={S.card}>
      <div style={S.cardHead}>
        <div style={S.cardTitle}>客户管理</div>
        <div style={S.cardNote}>平台超管为客户开户，按行业模板初始化治理配置</div>
      </div>
      <div style={{ ...S.toolbar, justifyContent: "space-between" }}>
        <div style={{ fontSize: "12px", color: "var(--muted-foreground)" }}>共 {list.length} 家客户</div>
        <button type="button" style={S.btnPrimary} onClick={() => setOpen(true)}>
          + 新建客户
        </button>
      </div>
      <div style={{ overflowX: "auto" }}>
        <table style={S.table}>
          <thead>
            <tr>
              <th style={S.th}>客户名称</th>
              <th style={S.th}>行业模板</th>
              <th style={S.th}>租户标识</th>
              <th style={{ ...S.th, textAlign: "right" }}>操作</th>
            </tr>
          </thead>
          <tbody>
            {list.map((c) => (
              <tr key={c.id}>
                <td style={{ ...S.td, ...S.tdName }}>{c.name}</td>
                <td style={S.td}>{templateLabel(c.template)}</td>
                <td style={S.td}>{c.id}</td>
                <td style={{ ...S.td, ...S.tdActions }}>
                  <button type="button" style={S.btnLink} onClick={() => act.switchTenant(c.id)}>
                    切入
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {list.length === 0 ? <div style={S.empty}>暂无客户，点击右上角新建</div> : null}
      </div>
      {open ? <CustomerDrawer onClose={() => setOpen(false)} /> : null}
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

function SpaceModePage() {
  const { t, act } = useV20()
  const tier = spatialTierOf(t.meta)
  const hasSubArea = t.meta.hasSubArea !== false
  const hasGridMap = !!t.meta.hasGridMap && hasSubArea
  const unitTerm = t.meta.unitTerm ?? (t.meta.template === "scenic" ? "片区" : "街道")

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

  const cards: { k: "grid" | "subarea" | "flat"; badge: string; title: string; scene: string; desc: string }[] = [
    {
      k: "grid",
      badge: "档位 1 · 高精 GIS 网格底座",
      title: `有${unitTerm} + 有责任网格 + 有街巷`,
      scene: "代表客户：东城区城指",
      desc: "具备区/街道边界、责任网格多边形与街巷图层；大屏展示高发网格，待立案叠加网格边界核验，统计与报告输出街道/街巷/网格三级剖析。",
    },
    {
      k: "subarea",
      badge: "档位 2 · 标准行政区划底座",
      title: `有${unitTerm}（相机绑定） + 无网格无街巷`,
      scene: "代表客户：江宁政数局 / 新建区县",
      desc: `相机绑定行政区划最小粒度至「${unitTerm}」；地图仅展示真实相机经纬度点，大屏与统计移除网格/街巷，降维至「${unitTerm} + 高频告警相机 + 承办单位」。`,
    },
    {
      k: "flat",
      badge: "档位 3 · 全域直管无片区底座",
      title: "无地理片区 + 无网格（仅相机坐标 + 职能部门）",
      scene: "代表客户：九华山景区（无片区模式）",
      desc: "相机直接挂全景区根节点，不划分地理片区；全平台隐藏片区与网格字段，派发按「事件类型→职能部门」，大屏/统计/问答/日报统一聚焦「高频告警相机 + 承办部门」。",
    },
  ]

  const previewRows = [
    {
      mod: "治理大屏",
      val:
        tier === "grid"
          ? `高发${unitTerm} + 高发网格 TOP 5 + 网格矢量面热力`
          : tier === "subarea"
            ? `高发${unitTerm} + 高频告警相机 TOP 5 + 纯相机坐标热力云`
            : "全景区态势（隐藏地理片区筛选）+ 高频告警相机 TOP 5 + 纯相机坐标热力云",
    },
    {
      mod: "待立案与地图",
      val:
        tier === "grid"
          ? `地图叠加${unitTerm}/网格多边形；表单展示所属${unitTerm} + 所属网格`
          : tier === "subarea"
            ? `纯相机经纬度 Pin 针地图（无朝向扇形/无网格开关）；表单仅展示所属${unitTerm}（隐藏网格）`
            : "纯相机经纬度 Pin 针地图（无朝向扇形/无片区网格）；表单同时隐藏片区与网格，直接按事件匹配职能部门",
    },
    {
      mod: "AI 统计",
      val:
        tier === "grid"
          ? `分布：[${unitTerm} | 网格 | 街巷] · 效率：网格处置用时/待处置 · 质效：未匹配网格`
          : tier === "subarea"
            ? `分布：[按${unitTerm} | 按采集相机]（移除网格与街巷）· 效率：承办单位用时/待处置 · 质效：单位推荐采纳率`
            : "分布：[按采集相机 | 按承办部门]（防单柱退化）· 效率：承办部门用时/待处置 · 质效：部门推荐采纳率",
    },
    {
      mod: "AI 工作台问答与报告",
      val:
        tier === "grid"
          ? `支持${unitTerm}/网格/街巷问数；日报输出「${unitTerm} + 街巷 + 网格」三级高发剖析`
          : tier === "subarea"
            ? `问及网格/街巷时自动降级说明；日报输出「高发${unitTerm} Top3 + 高频告警相机 Top5 + 承办单位负荷」`
            : "问及片区/街道/网格时说明全域直管模式；日报输出「高频告警相机 Top5 + 职能承办部门受理与积压对比」",
    },
  ]

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <div style={S.card}>
        <div style={S.cardHead}>
          <div>
            <div style={S.cardTitle}>空间与地图兼容模式（当前租户：{t.meta.name}）</div>
            <div style={S.cardNote}>决定全平台大屏、待立案地图、AI统计、AI工作台问答与报告的空间维度策略，点击可实时切换体验</div>
          </div>
          {chipOf(
            tier === "grid" ? "当前：有网格城区" : tier === "subarea" ? `当前：到${unitTerm}·无网格` : "当前：无片区·无网格",
            "var(--primary)",
            "rgba(50,109,255,0.12)",
          )}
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
                  <span style={{ fontSize: 11, fontWeight: 700, color: active ? "var(--primary)" : "var(--muted-foreground)" }}>{c.badge}</span>
                  <span
                    style={{
                      width: 15,
                      height: 15,
                      borderRadius: "50%",
                      border: active ? "4.5px solid var(--primary)" : "1.5px solid var(--border-strong)",
                    }}
                  />
                </div>
                <div style={{ fontSize: 13.5, fontWeight: 700, color: "var(--foreground)" }}>{c.title}</div>
                <div style={{ fontSize: 11, fontWeight: 600, color: "#0B9289" }}>{c.scene}</div>
                <div style={{ fontSize: 11.5, color: "var(--muted-foreground)", lineHeight: 1.55 }}>{c.desc}</div>
              </div>
            )
          })}
        </div>

        <div style={{ padding: "0 18px 16px", display: "flex", alignItems: "center", gap: 18, flexWrap: "wrap" }}>
          <div style={{ display: "inline-flex", alignItems: "center", gap: 8, fontSize: 12 }}>
            <span style={{ color: "var(--muted-foreground)" }}>一级辖区称谓：</span>
            {(["街道", "片区"] as const).map((term) => (
              <button
                key={term}
                type="button"
                disabled={!hasSubArea}
                onClick={() => act.editConfig((tt) => { tt.meta.unitTerm = term })}
                style={{
                  padding: "3px 10px",
                  borderRadius: 6,
                  fontSize: 12,
                  fontWeight: unitTerm === term ? 700 : 500,
                  cursor: hasSubArea ? "pointer" : "not-allowed",
                  opacity: hasSubArea ? 1 : 0.45,
                  border: unitTerm === term ? "1px solid var(--primary)" : "1px solid var(--border)",
                  backgroundColor: unitTerm === term ? "rgba(50,109,255,0.11)" : "var(--control-bg)",
                  color: unitTerm === term ? "var(--primary)" : "var(--foreground)",
                }}
              >
                {term}
              </button>
            ))}
          </div>
          <span style={{ fontSize: 11.5, color: "var(--muted-foreground)" }}>
            状态摘要：一级分区 {hasSubArea ? `已启用（按${unitTerm}）` : "未启用（全域直管）"} · 网格/街巷图层 {hasGridMap ? "已接入" : "未接入（仅相机经纬度点）"}
          </span>
        </div>
      </div>

      <div style={S.card}>
        <div style={S.cardHead}>
          <div style={S.cardTitle}>当前模式下全平台自适应联动表现</div>
          <div style={S.cardNote}>切换上方模式或切换顶栏租户后，以下四大模块实时按此规格渲染</div>
        </div>
        <table style={S.table}>
          <thead>
            <tr>
              <th style={{ ...S.th, width: 170 }}>功能模块</th>
              <th style={S.th}>当前生效展示与交互规则</th>
            </tr>
          </thead>
          <tbody>
            {previewRows.map((r) => (
              <tr key={r.mod}>
                <td style={{ ...S.td, ...S.tdName }}>{r.mod}</td>
                <td style={S.td}>{r.val}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}

/* ═════════════════════ 默认导出：V20Config ═════════════════════ */

export default function V20Config() {
  const { s, t } = useV20()
  const isSuper = s.currentTenantId === "seetime"
  const [menu, setMenu] = useState(isSuper ? "customers" : "org")
  const groups: NavGroup[] = [
    {
      title: "组织与权限",
      items: [
        { k: "org", label: "组织机构", count: t.orgs.length },
        { k: "post", label: "岗位管理", count: t.posts.length },
        { k: "role", label: "角色权限", count: t.roles.length },
        { k: "account", label: "人员账号", count: t.accounts.length },
      ],
    },
    {
      title: "流转与认领策略",
      items: [
        { k: "rule", label: "派发规则", count: t.rules.length },
        { k: "sla", label: "时限配置", count: t.slas.length },
        { k: "claim", label: "认领与回收规则", count: t.claims.length },
      ],
    },
    {
      title: "标准与空间底座",
      items: [
        { k: "std", label: "事件标准", count: t.stds.length },
        { k: "space", label: "空间与地图模式" },
      ],
    },
  ]
  if (isSuper) {
    groups.push({
      title: "平台管理",
      items: [
        { k: "customers", label: "客户管理", count: (t.customers ?? []).length },
        { k: "eval", label: "治理评价标准" },
      ],
    })
  }
  const keys = groups.flatMap((g) => g.items.map((i) => i.k))
  const cur = keys.includes(menu) ? menu : keys[0]
  return (
    <div style={{ height: "100%", display: "flex", overflow: "hidden", backgroundColor: "var(--background)" }}>
      <Sidebar menu={cur} onNav={setMenu} groups={groups} />
      <div style={{ flex: 1, minWidth: 0, height: "100%", overflowY: "auto", padding: "18px 22px", display: "flex", flexDirection: "column" }}>
        {cur === "org" ? <OrgPage goTo={setMenu} /> : null}
        {cur === "post" ? <PostPage goTo={setMenu} /> : null}
        {cur === "role" ? <RolePage goTo={setMenu} /> : null}
        {cur === "account" ? <AccountPage goTo={setMenu} /> : null}
        {cur === "rule" ? <RulePage /> : null}
        {cur === "sla" ? <SlaPage /> : null}
        {cur === "claim" ? <ClaimPage /> : null}
        {cur === "std" ? <StdPage /> : null}
        {cur === "space" ? <SpaceModePage /> : null}
        {cur === "customers" ? <CustomersPage /> : null}
        {cur === "eval" ? <EvalPage /> : null}
      </div>
    </div>
  )
}

import React, { useMemo, useState } from "react"
import { useV20, refCheck } from "../store"
import { ACTION_DEFS, FIELD_LOCKED_ACTIONS } from "../types"
import type {
  Account,
  ActionCode,
  ClaimRow,
  EventRef,
  LiveTabId,
  MenuId,
  LoopPath,
  OrgNode,
  OrgType,
  Post,
  RoleDef,
  Rule,
  SlaRow,
  StdRow,
  TenantState,
  TenantTemplate,
} from "../types"
import { eventLabel, matchDispatchRule, orgSubtree } from "../matching"
import { S, Chip, ConfirmModal, Drawer, Switch } from "../../modules/gc/engine"

/* ───────────────────────── 通用工具 ───────────────────────── */

let uid = 1000
const nid = () => `cf-${Date.now().toString(36)}-${uid++}`

const ORG_TYPE_BY_TPL: Record<TenantTemplate, OrgType[]> = {
  city: ["区", "街道", "委办局", "社区", "科室"],
  scenic: ["运营中心", "游览片区", "专业部门", "一线班组"],
  light: ["区", "直属单位"],
}

const SOURCE_OPTIONS = ["摄像头识别", "群众上报", "巡查上报", "专项点位"]

function templateLabel(x: TenantTemplate) {
  return x === "city" ? "城市治理" : x === "scenic" ? "智慧景区" : "轻量直派"
}

function uniqueValues(t: TenantState): string[] {
  return Array.from(new Set(t.stds.map((s) => s.category)))
}

function eventRefLevelLabel(x: EventRef): string {
  return x.level === "all" ? "全部事件" : x.level === "none" ? "不限" : x.level === "category" ? "分类" : x.level === "major" ? "大类" : "小类"
}

function fmtEventRef(x: EventRef): string {
  if (x.level === "all") return "全部事件"
  if (x.level === "none") return "不限"
  return `${eventRefLevelLabel(x)}：${eventLabel(x)}`
}

function chipOf(text: string, fg: string, bg: string) {
  return (
    <span
      style={{
        display: "inline-block",
        padding: "2px 8px",
        borderRadius: "999px",
        fontSize: "11px",
        backgroundColor: bg,
        color: fg,
        whiteSpace: "nowrap",
      }}
    >
      {text}
    </span>
  )
}

const TYPE_CHIP = { fg: "var(--muted-foreground)", bg: "rgba(110,129,151,0.14)" }
const PATH_CHIP = { fg: "var(--primary)", bg: "rgba(50,109,255,0.10)" }

function orgTypeChip(type: OrgType) {
  if (type === "区" || type === "运营中心") return chipOf(type, "var(--primary)", "rgba(50,109,255,0.12)")
  if (type === "街道" || type === "游览片区") return chipOf(type, "var(--ai-deep, #0B9289)", "rgba(36,214,210,0.14)")
  if (type === "委办局" || type === "专业部门") return chipOf(type, "var(--purple)", "rgba(117,104,216,0.13)")
  if (type === "社区" || type === "一线班组") return chipOf(type, "var(--green)", "rgba(53,185,133,0.13)")
  return chipOf(type, TYPE_CHIP.fg, TYPE_CHIP.bg)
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
        {label}
        {hint ? `（${hint}）` : ""}
      </label>
      {children}
      {err ? (
        <div style={{ fontSize: "11px", color: "var(--red)", marginTop: "4px" }}>{err}</div>
      ) : null}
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

/** 卡片头部专用幽灵危险按钮（与 新增下级 / 编辑 等高带描边，杜绝悬浮裸红字） */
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

/* ───────────────────────── 侧栏导航（通高一体式，对齐 V1.3 GovernanceConfigNative） ───────────────────────── */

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
        <div>组织定层级 · 角色定动作模板 · 岗位绑空间与人员，保存实时生效。</div>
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
          维护本租户组织树、业务岗位、纯能力角色模板与人员账号映射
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

/* ───────────────────────── 组织 ───────────────────────── */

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
          <span
            style={{
              width: "18px",
              height: "18px",
              flex: "none",
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
            }}
          >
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
        {hasKids && (
          <span style={{ fontSize: "10.5px", color: "var(--muted-foreground)", flexShrink: 0 }}>
            ({children.length})
          </span>
        )}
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
        {/* 左栏：通高组织树 */}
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

        {/* 右栏：选中组织详情 + 直属下级 + 岗位与账号台账 */}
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
              {/* 4 列紧凑属性指标条（替代原空洞两行或长灰圆管） */}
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

          {/* 直属下级单元速览（有下级时展示，点击直接下钻切换） */}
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
                    <th style={S.th}>关联角色</th>
                    <th style={S.th}>事件范围</th>
                    <th style={S.th}>责任区域</th>
                    <th style={S.th}>在岗人员</th>
                  </tr>
                </thead>
                <tbody>
                  {posts.map((p) => (
                    <tr key={p.id}>
                      <td style={{ ...S.td, ...S.tdName, whiteSpace: "nowrap" }}>{p.name}</td>
                      <td style={{ ...S.td, whiteSpace: "nowrap" }}>{roleName(p.roleId)}</td>
                      <td style={S.td}>{p.events.map((x) => fmtEventRef(x)).join(" / ") || "不限"}</td>
                      <td style={S.td}>{p.areas.join(" / ") || "不限"}</td>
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

/* ───────────────────────── 岗位 ───────────────────────── */

function PostDrawer({ id, onClose }: { id: string | null; onClose: () => void }) {
  const { t, act } = useV20()
  const editing = id ? t.posts.find((p) => p.id === id) ?? null : null
  const [name, setName] = useState(editing?.name ?? "")
  const [orgId, setOrgId] = useState(editing?.orgId ?? t.orgs[0]?.id ?? "")
  const [roleId, setRoleId] = useState(editing?.roleId ?? t.roles[0]?.id ?? "")
  const [events, setEvents] = useState((editing?.events ?? [{ level: "all" } as EventRef]).map((x) => fmtEventRef(x)).join("、"))
  const [areas, setAreas] = useState((editing?.areas ?? [t.meta.rootArea]).join("、"))
  const [err, setErr] = useState("")
  const save = () => {
    if (!name.trim()) {
      setErr("请填写岗位名称")
      return
    }
    act.editConfig((tt) => {
      if (editing) {
        const p = tt.posts.find((x) => x.id === editing.id)
        if (p) {
          p.name = name.trim()
          p.orgId = orgId
          p.roleId = roleId
          p.events = parseEventInput(events)
          p.areas = areas.split(/[、,，]/).map((s) => s.trim()).filter(Boolean)
        }
      } else {
        tt.posts.push({
          id: nid(),
          name: name.trim(),
          orgId,
          roleId,
          events: parseEventInput(events),
          areas: areas.split(/[、,，]/).map((s) => s.trim()).filter(Boolean),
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
          <input style={S.input} value={name} onChange={(e) => { setName(e.target.value); setErr("") }} placeholder="如：网格巡查员" />
        </Field>
        <Field label="所属组织">
          <CfgSelect value={orgId} onChange={(e) => setOrgId(e.target.value)}>
            {t.orgs.map((o) => (
              <option key={o.id} value={o.id}>
                {o.name}
              </option>
            ))}
          </CfgSelect>
        </Field>
        <Field label="绑定角色">
          <CfgSelect value={roleId} onChange={(e) => setRoleId(e.target.value)}>
            {t.roles.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </CfgSelect>
        </Field>
        <Field label="负责的事件" hint="顿号分隔，留空表示不限">
          <textarea style={S.textarea} value={events} onChange={(e) => setEvents(e.target.value)} placeholder="如：小类：占道经营、大类：市容环境" />
        </Field>
        <Field label="负责的空间单元" hint="顿号分隔">
          <textarea style={S.textarea} value={areas} onChange={(e) => setAreas(e.target.value)} placeholder="如：东华门街道" />
        </Field>
      </FormStack>
    </Drawer>
  )
}

function parseEventInput(text: string): EventRef[] {
  const parts = text.split(/[、,，]/).map((s) => s.trim()).filter(Boolean)
  if (parts.length === 0) return [{ level: "all" }]
  const out: EventRef[] = []
  for (const p of parts) {
    if (p === "全部事件") {
      out.push({ level: "all" })
      continue
    }
    if (p.startsWith("小类：")) out.push({ level: "minor", value: p.slice(3) })
    else if (p.startsWith("大类：")) out.push({ level: "major", value: p.slice(3) })
    else if (p.startsWith("分类：")) out.push({ level: "category", value: p.slice(3) })
    else out.push({ level: "minor", value: p })
  }
  return out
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
          <div style={S.cardNote}>岗位绑定角色与负责事件范围，账号隶属于岗位</div>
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
              <th style={S.th}>关联角色</th>
              <th style={S.th}>事件范围</th>
              <th style={S.th}>责任区域</th>
              <th style={S.th}>在岗人员</th>
              <th style={S.th}>操作</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((p) => {
              const ref = refCheck(t, "post", p.id)
              return (
                <tr key={p.id}>
                  <td style={{ ...S.td, ...S.tdName }}>{p.name}</td>
                  <td style={S.td}>{t.orgs.find((o) => o.id === p.orgId)?.name ?? "—"}</td>
                  <td style={S.td}>{t.roles.find((r) => r.id === p.roleId)?.name ?? "—"}</td>
                  <td style={S.td}>{p.events.map((x) => fmtEventRef(x)).join(" / ") || "不限"}</td>
                  <td style={S.td}>{p.areas.join(" / ") || "不限"}</td>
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

/* ───────────────────────── 角色 ───────────────────────── */

const ALL_MENUS: { k: MenuId; label: string }[] = [
  { k: "dashboard", label: "治理驾驶舱" },
  { k: "realtime", label: "AI实时治理" },
  { k: "archive", label: "档案中心" },
  { k: "statistics", label: "统计看板" },
  { k: "workbench", label: "我的工作台" },
]

const LIVE_TABS: { k: LiveTabId; label: string }[] = [
  { k: "recognition", label: "智能识别" },
  { k: "accept", label: "受理工单" },
  { k: "dispose", label: "处置工单" },
  { k: "verify", label: "核查工单" },
]

function RoleDrawer({ id, onClose }: { id: string | null; onClose: () => void }) {
  const { t, act } = useV20()
  const editing = id ? t.roles.find((r) => r.id === id) ?? null : null
  const [name, setName] = useState(editing?.name ?? "")
  const [menus, setMenus] = useState<string[]>(editing?.menus ?? ["realtime"])
  const [liveTabs, setLiveTabs] = useState<string[]>(editing?.liveTabs ?? ["recognition", "accept", "dispose", "verify"])
  const [actions, setActions] = useState<ActionCode[]>(editing?.actions ?? ["accept:dispatch"])
  const [err, setErr] = useState("")
  const hasField = actions.some((a) => FIELD_LOCKED_ACTIONS.includes(a))
  const toggleAction = (code: ActionCode) => {
    if (FIELD_LOCKED_ACTIONS.includes(code) && !actions.includes(code) && !hasField) return
    setActions((prev) => (prev.includes(code) ? prev.filter((x) => x !== code) : [...prev, code]))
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
          r.menus = menus as RoleDef["menus"]
          r.liveTabs = liveTabs as RoleDef["liveTabs"]
          r.actions = actions
        }
      } else {
        tt.roles.push({ id: nid(), name: name.trim(), menus: menus as RoleDef["menus"], liveTabs: liveTabs as RoleDef["liveTabs"], configPages: [], actions })
      }
    })
    onClose()
  }
  const groups = Array.from(new Set(ACTION_DEFS.map((a) => a.group)))
  return (
    <Drawer
      title={editing ? "编辑角色" : "新建角色"}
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
        <Field label="角色名称" err={err}>
          <input style={S.input} value={name} onChange={(e) => { setName(e.target.value); setErr("") }} placeholder="如：网格巡查员" />
        </Field>
        <Field label="功能权限">
          <div style={{ display: "grid", gridTemplateColumns: "repeat(2, 1fr)", gap: "6px" }}>
            {ALL_MENUS.map((m) => (
              <label key={m.k} style={{ display: "flex", alignItems: "center", gap: "8px", fontSize: "12px", cursor: "pointer" }}>
                <input
                  type="checkbox"
                  checked={menus.includes(m.k)}
                  onChange={() => setMenus((prev) => (prev.includes(m.k) ? prev.filter((x) => x !== m.k) : [...prev, m.k]))}
                />
                {m.label}
              </label>
            ))}
          </div>
        </Field>
        <Field label="AI实时治理页签">
          <div style={{ display: "grid", gridTemplateColumns: "repeat(2, 1fr)", gap: "6px" }}>
            {LIVE_TABS.map((m) => (
              <label key={m.k} style={{ display: "flex", alignItems: "center", gap: "8px", fontSize: "12px", cursor: "pointer" }}>
                <input
                  type="checkbox"
                  checked={liveTabs.includes(m.k)}
                  onChange={() => setLiveTabs((prev) => (prev.includes(m.k) ? prev.filter((x) => x !== m.k) : [...prev, m.k]))}
                />
                {m.label}
              </label>
            ))}
          </div>
        </Field>
        <Field label="操作权限" hint={hasField ? "已开启带字段记录，处置相关权限自动锁定" : undefined}>
          <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
            {groups.map((g) => (
              <div key={g}>
                <div style={{ ...S.fieldLabel, marginBottom: "6px" }}>{g}</div>
                <div style={{ display: "flex", flexWrap: "wrap", gap: "10px" }}>
                  {ACTION_DEFS.filter((a) => a.group === g).map((a) => {
                    const locked = FIELD_LOCKED_ACTIONS.includes(a.code) && !actions.includes(a.code) && !hasField
                    return (
                      <label
                        key={a.code}
                        style={{ display: "flex", alignItems: "center", gap: "6px", fontSize: "12px", cursor: locked ? "not-allowed" : "pointer", color: locked ? "var(--muted-foreground)" : "var(--foreground)" }}
                        title={locked ? "需先勾选任一带字段记录的核查权限" : undefined}
                      >
                        <input type="checkbox" checked={actions.includes(a.code)} disabled={locked} onChange={() => toggleAction(a.code)} />
                        {a.name}
                      </label>
                    )
                  })}
                </div>
              </div>
            ))}
          </div>
        </Field>
      </FormStack>
    </Drawer>
  )
}

function RolePage({ goTo }: { goTo: (k: string) => void }) {
  const { t, act } = useV20()
  const [kw, setKw] = useState("")
  const [openId, setOpenId] = useState<string | null>(null)
  const [delId, setDelId] = useState<string | null>(null)
  const rows = t.roles.filter((r) => !kw.trim() || r.name.includes(kw.trim()))
  const del = delId ? t.roles.find((r) => r.id === delId) ?? null : null
  return (
    <div>
      <OrgSectionHeader active="role" onNav={goTo} />
      <div style={S.card}>
        <div style={S.cardHead}>
          <div style={S.cardTitle}>角色模板</div>
          <div style={S.cardNote}>纯能力模板（0~14 项原子动作），不直接绑定具体组织与事件</div>
        </div>
        <div style={{ ...S.toolbar, justifyContent: "space-between" }}>
          <input style={S.search} placeholder="搜索角色名称" value={kw} onChange={(e) => setKw(e.target.value)} />
          <button type="button" style={S.btnPrimary} onClick={() => setOpenId("")}>
            + 新建角色
          </button>
        </div>
      <div style={{ overflowX: "auto" }}>
        <table style={S.table}>
          <thead>
            <tr>
              <th style={S.th}>角色名称</th>
              <th style={S.th}>功能权限</th>
              <th style={S.th}>实时治理页签</th>
              <th style={S.th}>操作权限数</th>
              <th style={S.th}>操作</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const ref = refCheck(t, "role", r.id)
              return (
                <tr key={r.id}>
                  <td style={{ ...S.td, ...S.tdName }}>{r.name}</td>
                  <td style={S.td}>{r.menus.map((m) => ALL_MENUS.find((x) => x.k === m)?.label ?? m).join("、") || "—"}</td>
                  <td style={S.td}>{r.liveTabs.map((m) => LIVE_TABS.find((x) => x.k === m)?.label ?? m).join("、") || "—"}</td>
                  <td style={S.td}>{r.actions.length} 项</td>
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

/* ───────────────────────── 账号 ───────────────────────── */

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
        <Field label="手机号" hint="登录凭据，租户内唯一">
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
        {status === "停用" ? <div style={S.cardNote}>停用后该账号不可登录领取与办理案件</div> : null}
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
          <div style={S.cardNote}>账号隶属于岗位，登录后自动继承岗位辖区与角色动作权限</div>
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
              <th style={S.th}>角色</th>
              <th style={S.th}>状态</th>
              <th style={S.th}>操作</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((a) => {
              const post = t.posts.find((p) => p.id === a.postId)
              return (
                <tr key={a.id}>
                  <td style={{ ...S.td, ...S.tdName }}>{a.name}</td>
                  <td style={S.td}>{a.phone}</td>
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

/* ───────────────────────── 派发规则 ───────────────────────── */

function RuleDrawer({ id, onClose }: { id: string | null; onClose: () => void }) {
  const { t, act } = useV20()
  const editing = id ? t.rules.find((r) => r.id === id) ?? null : null
  const [source, setSource] = useState(editing?.source ?? SOURCE_OPTIONS[0])
  const [level, setLevel] = useState<"none" | "all" | "category" | "major" | "minor">(editing?.event.level === "all" ? "all" : editing?.event.level === "none" ? "none" : editing?.event.level ?? "none")
  const [value, setValue] = useState(editing && editing.event.level !== "all" && editing.event.level !== "none" ? editing.event.value : "")
  const [area, setArea] = useState(editing?.area ?? t.meta.rootArea)
  const [path, setPath] = useState<LoopPath>(editing?.path ?? "大循环")
  const [org, setOrg] = useState(editing?.org ?? "manual")
  const [err, setErr] = useState("")
  const majors = Array.from(new Set(t.stds.map((s) => s.major)))
  const minors = Array.from(new Set(t.stds.map((s) => s.minor)))
  const draftEvent: EventRef = level === "none" ? { level: "none" } : level === "all" ? { level: "all" } : { level, value }
  const dup = t.rules.some((r) => r.id !== editing?.id && r.source === source && r.area === area && fmtEventRef(r.event) === fmtEventRef(draftEvent))
  const save = () => {
    if (dup) {
      setErr("已存在同来源、同事件、同空间的规则，请调整条件")
      return
    }
    act.editConfig((tt) => {
      const event: EventRef = level === "none" ? { level: "none" } : level === "all" ? { level: "all" } : { level, value }
      if (editing) {
        const r = tt.rules.find((x) => x.id === editing.id)
        if (r) {
          r.source = source
          r.event = event
          r.area = area
          r.path = path
          r.org = org
        }
      } else {
        tt.rules.push({ id: nid(), source, event, area, path, org })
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
            保存
          </button>
        </>
      }
    >
      <FormStack>
        <Field label="线索来源">
          <CfgSelect value={source} onChange={(e) => setSource(e.target.value)}>
            {SOURCE_OPTIONS.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </CfgSelect>
        </Field>
        <Field label="事件类型">
          <div style={{ display: "flex", gap: "8px" }}>
            <CfgSelect value={level} onChange={(e) => setLevel(e.target.value as typeof level)}>
              <option value="none">不限</option>
              <option value="all">全部事件</option>
              <option value="category">按分类</option>
              <option value="major">按大类</option>
              <option value="minor">按小类</option>
            </CfgSelect>
            {level === "category" ? (
              <CfgSelect value={value} onChange={(e) => setValue(e.target.value)}>
                <option value="">请选择</option>
                {uniqueValues(t).map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </CfgSelect>
            ) : null}
            {level === "major" ? (
              <CfgSelect value={value} onChange={(e) => setValue(e.target.value)}>
                <option value="">请选择</option>
                {majors.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </CfgSelect>
            ) : null}
            {level === "minor" ? (
              <CfgSelect value={value} onChange={(e) => setValue(e.target.value)}>
                <option value="">请选择</option>
                {minors.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </CfgSelect>
            ) : null}
          </div>
          {level === "all" ? <div style={S.cardNote}>规则适用全部事件类型</div> : null}
        </Field>
        <Field label="空间单元">
          <CfgSelect value={area} onChange={(e) => setArea(e.target.value)}>
            <option value="不限">不限</option>
            {t.orgs
              .filter((o) => o.type !== ORG_TYPE_BY_TPL[t.meta.template][0])
              .map((o) => (
                <option key={o.id} value={o.name}>
                  {o.name}
                </option>
              ))}
          </CfgSelect>
        </Field>
        <Field label="办理路径">
          <div style={{ display: "flex", gap: "8px" }}>
            <button type="button" style={path === "大循环" ? S.btnPrimary : S.btnSecondary} onClick={() => setPath("大循环")}>
              大循环
            </button>
            <button type="button" style={path === "小循环" ? S.btnPrimary : S.btnSecondary} onClick={() => setPath("小循环")}>
              小循环
            </button>
          </div>
        </Field>
        {path === "小循环" ? (
          <Field label="去向组织">
            <CfgSelect value={org} onChange={(e) => setOrg(e.target.value)}>
              <option value="manual">待人工派发</option>
              {t.orgs
                .filter((o) => o.type !== ORG_TYPE_BY_TPL[t.meta.template][0])
                .map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name}
                  </option>
                ))}
            </CfgSelect>
          </Field>
        ) : null}
        {dup ? <div style={{ fontSize: "12px", color: "var(--red)" }}>已存在同来源、同事件、同空间的规则，保存将被拦截</div> : null}
        <div style={S.cardNote}>更具体的规则优先命中；路径为大循环时按组织树逐级流转</div>
      </FormStack>
    </Drawer>
  )
}

function RulePage() {
  const { t, act } = useV20()
  const [kw, setKw] = useState("")
  const [openId, setOpenId] = useState<string | null>(null)
  const [delId, setDelId] = useState<string | null>(null)
  const rows = t.rules.filter((r) => {
    const q = kw.trim()
    if (!q) return true
    return r.source.includes(q) || r.area.includes(q) || fmtEventRef(r.event).includes(q)
  })
  const del = delId ? t.rules.find((r) => r.id === delId) ?? null : null
  const orgName = (x: string) => (x === "manual" ? "待人工派发" : t.orgs.find((o) => o.id === x)?.name ?? "—")
  return (
    <div style={S.card}>
      <div style={S.cardHead}>
        <div style={S.cardTitle}>派发规则</div>
        <div style={S.cardNote}>来源 × 事件 × 空间 组合唯一，更具体者优先命中</div>
      </div>
      <div style={{ ...S.toolbar, justifyContent: "space-between" }}>
        <input style={S.search} placeholder="搜索来源 / 事件 / 空间" value={kw} onChange={(e) => setKw(e.target.value)} />
        <button type="button" style={S.btnPrimary} onClick={() => setOpenId("")}>
          + 新建规则
        </button>
      </div>
      <div style={{ overflowX: "auto" }}>
        <table style={S.table}>
          <thead>
            <tr>
              <th style={S.th}>来源</th>
              <th style={S.th}>事件类型</th>
              <th style={S.th}>空间单元</th>
              <th style={S.th}>办理路径</th>
              <th style={S.th}>去向组织</th>
              <th style={S.th}>操作</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id}>
                <td style={{ ...S.td, ...S.tdName }}>{r.source}</td>
                <td style={S.td}>{fmtEventRef(r.event)}</td>
                <td style={S.td}>{r.area}</td>
                <td style={S.td}>
                  {chipOf(r.path, PATH_CHIP.fg, PATH_CHIP.bg)}
                </td>
                <td style={S.td}>{r.path === "大循环" ? "按组织树逐级流转" : t.orgs.find((o) => o.id === r.org)?.name ?? "—"}</td>
                <td style={{ ...S.td, ...S.tdActions }}>
                  <button type="button" style={S.btnLink} onClick={() => setOpenId(r.id)}>
                    编辑
                  </button>
                  <button type="button" style={S.btnLinkDanger} onClick={() => setDelId(r.id)}>
                    删除
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {rows.length === 0 ? <div style={S.empty}>暂无派发规则</div> : null}
      </div>
      {openId !== null ? <RuleDrawer id={openId || null} onClose={() => setOpenId(null)} /> : null}
      {del ? (
        <ConfirmModal
          title="删除派发规则"
          body={`确认删除该派发规则？删除后相关线索将回落到兜底流转。`}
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
  )
}

/* ───────────────────────── 派发去向 ───────────────────────── */

function DestAuditDrawer({ onClose }: { onClose: () => void }) {
  const { t } = useV20()
  const issues: { level: "错误" | "警告"; title: string; detail: string }[] = []
  for (const r of t.rules) {
    if (r.path === "小循环" && r.org !== "manual" && !t.orgs.some((o) => o.id === r.org)) {
      issues.push({ level: "错误", title: `规则「${r.source} · ${fmtEventRef(r.event)}」去向组织不存在`, detail: "小循环规则指向的组织已被删除，请重新配置去向组织。" })
    }
  }
  for (const s of t.slas) {
    if (!s.disposal && !s.check) {
      issues.push({ level: "错误", title: `时限配置「${s.events.map((x) => eventLabel(x)).join("、") || "兜底"}」处置与核查均为空`, detail: "至少填写处置或核查时限，否则案件流转无时限约束。" })
    }
  }
  for (const p of t.posts) {
    if (!t.roles.some((r) => r.id === p.roleId)) {
      issues.push({ level: "警告", title: `岗位「${p.name}」绑定的角色不存在`, detail: "该岗位引用的角色已被删除，请重新绑定角色。" })
    }
  }
  for (const r of t.roles) {
    if (!r.actions.some((a) => a.startsWith("dispose:"))) {
      issues.push({ level: "警告", title: `角色「${r.name}」缺少处置类操作权限`, detail: "所属岗位无法被派发处置，请补授处置权限。" })
    }
  }
  const usedInRule = new Set(t.rules.flatMap((r) => (r.event.level === "minor" ? [r.event.value] : [])))
  for (const s of t.stds) {
    if (s.status === "启用" && usedInRule.has(s.minor)) {
      issues.push({ level: "警告", title: `事件标准「${s.minor}」与派发规则条件重叠`, detail: "该小类已单独配置派发规则，请核对规则条件，避免同一事件重复匹配。" })
    }
  }
  for (const a of t.accounts) {
    if (!t.posts.some((p) => p.id === a.postId)) {
      issues.push({ level: "警告", title: `账号「${a.name}」未挂到有效岗位`, detail: "该账号无法领取与办理案件，请补挂岗位。" })
    }
  }
  return (
    <Drawer
      title="配置完整性体检"
      onClose={onClose}
      foot={
        <>
          <button type="button" style={S.btnSecondary} onClick={onClose}>
            知道了
          </button>
        </>
      }
    >
      {issues.length === 0 ? (
        <div style={{ display: "flex", alignItems: "center", gap: "8px", padding: "6px 0" }}>
          {chipOf("体检通过", "var(--green)", "rgba(53,185,133,0.12)")}
          <span style={{ fontSize: "12px", color: "var(--muted-foreground)" }}>组织、规则、时限、标准与账号配置完整，无阻断项。</span>
        </div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column" }}>
          {issues.map((x, i) => (
            <div key={i} style={{ display: "flex", flexDirection: "column", gap: "4px", padding: "10px 0", borderBottom: "1px solid var(--border)" }}>
              <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                {chipOf(x.level, x.level === "错误" ? "var(--red)" : "var(--amber)", x.level === "错误" ? "rgba(228,94,88,0.12)" : "rgba(255,122,66,0.12)")}
                <span style={{ fontSize: "12px", fontWeight: 600 }}>{x.title}</span>
              </div>
              <span style={{ fontSize: "11px", color: "var(--muted-foreground)", paddingLeft: "2px" }}>{x.detail}</span>
            </div>
          ))}
        </div>
      )}
    </Drawer>
  )
}

function DestPage() {
  const { t } = useV20()
  const [dsrc, setDsrc] = useState(SOURCE_OPTIONS[0])
  const [dcat, setDcat] = useState("不限")
  const [dmaj, setDmaj] = useState("不限")
  const [dmin, setDmin] = useState("不限")
  const [darea, setDarea] = useState(t.meta.rootArea)
  const [audit, setAudit] = useState(false)
  const result = matchDispatchRule(
    t,
    dsrc,
    { category: dcat === "不限" ? "" : dcat, major: dmaj === "不限" ? "" : dmaj, minor: dmin === "不限" ? "" : dmin },
    darea,
  )
  const matched = result.status === "MATCHED"
  const hitPost = result.postId ? t.posts.find((p) => p.id === result.postId) ?? null : null
  const majors = Array.from(new Set(t.stds.map((s) => s.major)))
  const minors = Array.from(new Set(t.stds.map((s) => s.minor)))
  const statusChip = matched
    ? chipOf("命中", "var(--green)", "rgba(53,185,133,0.12)")
    : result.status === "CONFLICT"
      ? chipOf("规则冲突", "var(--amber)", "rgba(255,122,66,0.12)")
      : chipOf("未命中", "var(--muted-foreground)", "rgba(110,129,151,0.14)")
  return (
    <div style={S.card}>
      <div style={S.cardHead}>
        <div style={S.cardTitle}>派发去向</div>
        <div style={S.cardNote}>按来源 × 事件 × 空间实时演算派发落位</div>
      </div>
      <div style={{ ...S.toolbar, justifyContent: "space-between" }}>
        <div style={{ fontSize: "12px", color: "var(--muted-foreground)" }}>选择条件后自动演算，无需保存</div>
        <button type="button" style={S.btnSecondary} onClick={() => setAudit(true)}>
          配置完整性体检
        </button>
      </div>
      <div style={{ padding: "16px" }}>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: "12px" }}>
          <Field label="线索来源">
            <CfgSelect value={dsrc} onChange={(e) => setDsrc(e.target.value)}>
              {SOURCE_OPTIONS.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </CfgSelect>
          </Field>
          <Field label="事件分类">
            <CfgSelect
              value={dcat}
              onChange={(e) => {
                setDcat(e.target.value)
                setDmaj("不限")
                setDmin("不限")
              }}
            >
              <option value="不限">不限</option>
              {uniqueValues(t).map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </CfgSelect>
          </Field>
          <Field label="事件大类">
            <CfgSelect
              value={dmaj}
              onChange={(e) => {
                setDmaj(e.target.value)
                setDmin("不限")
              }}
            >
              <option value="不限">不限</option>
              {majors.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </CfgSelect>
          </Field>
          <Field label="事件小类">
            <CfgSelect value={dmin} onChange={(e) => setDmin(e.target.value)}>
              <option value="不限">不限</option>
              {minors.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </CfgSelect>
          </Field>
          <Field label="空间单元">
            <CfgSelect value={darea} onChange={(e) => setDarea(e.target.value)}>
              {Array.from(new Set([t.meta.rootArea, ...t.orgs.map((o) => o.name)])).map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </CfgSelect>
          </Field>
        </div>
        <div style={{ marginTop: "16px", paddingTop: "14px", borderTop: "1px solid var(--border)", display: "flex", alignItems: "center", gap: "10px", flexWrap: "wrap" }}>
          {statusChip}
          {chipOf(result.path, PATH_CHIP.fg, PATH_CHIP.bg)}
        </div>
        <div style={{ fontSize: "11px", color: "var(--muted-foreground)", marginTop: "8px" }}>{result.ruleSummary}</div>
        <div style={{ marginTop: "14px", display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: "12px" }}>
          <div>
            <span style={S.fieldLabel}>落到组织</span>
            <div style={{ fontSize: "13px" }}>{matched ? (result.org === "manual" ? "待人工派发" : t.orgs.find((o) => o.id === result.org)?.name ?? "—") : "—"}</div>
          </div>
          <div>
            <span style={S.fieldLabel}>落到岗位</span>
            <div style={{ fontSize: "13px" }}>{matched ? result.post : "—"}</div>
          </div>
          <div>
            <span style={S.fieldLabel}>命中组织下负责空间</span>
            <div style={{ fontSize: "13px" }}>{hitPost && hitPost.areas.length > 0 ? hitPost.areas.join("、") : "—"}</div>
          </div>
        </div>
      </div>
      {audit ? <DestAuditDrawer onClose={() => setAudit(false)} /> : null}
    </div>
  )
}

/* ───────────────────────── 办理时限 ───────────────────────── */

function SlaDrawer({ id, onClose }: { id: string | null; onClose: () => void }) {
  const { t, act } = useV20()
  const editing: SlaRow | null = id ? t.slas.find((x) => x.id === id) ?? null : null
  const stds = t.stds.filter((s) => s.status === "启用")
  const [picked, setPicked] = useState<string[]>(() => {
    if (!editing) return []
    const vals = new Set(editing.events.map((e) => (e.level === "minor" || e.level === "major" ? e.value : "")))
    return stds.filter((s) => vals.has(s.minor) || vals.has(s.major)).map((s) => s.minor)
  })
  const [disposal, setDisposal] = useState(editing?.disposal ?? "")
  const [check, setCheck] = useState(editing?.check ?? "")
  const [err, setErr] = useState("")
  const togglePick = (m: string) => setPicked((prev) => (prev.includes(m) ? prev.filter((x) => x !== m) : [...prev, m]))
  const save = () => {
    if (picked.length === 0) {
      setErr("请至少勾选一个事件")
      return
    }
    const dv = disposal.trim()
    const cv = check.trim()
    if (!dv && !cv) {
      setErr("处置时限与核查时限至少填写一项")
      return
    }
    if ((dv && !/^\d+$/.test(dv)) || (cv && !/^\d+$/.test(cv))) {
      setErr("时限需为非负整数（小时）")
      return
    }
    act.editConfig((tt) => {
      const events: EventRef[] = picked.map((m) => ({ level: "minor", value: m }))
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
        <Field label="适用事件" hint="勾选启用中的事件标准小类">
          <div style={{ display: "flex", flexDirection: "column", gap: "2px", maxHeight: "220px", overflowY: "auto", padding: "6px", border: "1px solid var(--border)", borderRadius: "8px" }}>
            {stds.map((s) => (
              <label key={s.id} style={{ display: "flex", alignItems: "center", gap: "8px", padding: "5px 8px", borderRadius: "6px", cursor: "pointer", fontSize: "12px" }}>
                <input type="checkbox" checked={picked.includes(s.minor)} onChange={() => togglePick(s.minor)} />
                <span style={{ color: "var(--muted-foreground)" }}>
                  {s.category} / {s.major}
                </span>
                <span style={{ fontWeight: 500 }}>{s.minor}</span>
              </label>
            ))}
            {stds.length === 0 ? <div style={{ fontSize: "12px", color: "var(--muted-foreground)", padding: "6px" }}>暂无启用中的事件标准</div> : null}
          </div>
        </Field>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "12px" }}>
          <Field label="处置时限（小时）" hint="未填表示不限定">
            <input style={S.input} value={disposal} onChange={(e) => setDisposal(e.target.value)} placeholder="如 4" />
          </Field>
          <Field label="核查时限（小时）" hint="未填表示不限定">
            <input style={S.input} value={check} onChange={(e) => setCheck(e.target.value)} placeholder="如 2" />
          </Field>
        </div>
        {err ? <div style={{ fontSize: "11px", color: "var(--red)", marginTop: "-4px" }}>{err}</div> : null}
      </FormStack>
    </Drawer>
  )
}

function SlaPage() {
  const { t, act } = useV20()
  const [kw, setKw] = useState("")
  const [openId, setOpenId] = useState<string | null>(null)
  const [delId, setDelId] = useState<string | null>(null)
  const rows = t.slas.filter((x) => {
    const q = kw.trim()
    if (!q) return true
    return x.events.some((e) => (e.level === "minor" || e.level === "major" ? e.value.includes(q) : false)) || x.disposal.includes(q) || x.check.includes(q)
  })
  const del = delId ? t.slas.find((x) => x.id === delId) ?? null : null
  return (
    <div style={S.card}>
      <div style={S.cardHead}>
        <div style={S.cardTitle}>时限配置</div>
        <div style={S.cardNote}>按事件小类配置处置与核查时限，超时自动预警</div>
      </div>
      <div style={{ ...S.toolbar, justifyContent: "space-between" }}>
        <input style={S.search} placeholder="搜索事件 / 时限" value={kw} onChange={(e) => setKw(e.target.value)} />
        <button type="button" style={S.btnPrimary} onClick={() => setOpenId("")}>
          + 新增时限
        </button>
      </div>
      <div style={{ overflowX: "auto" }}>
        <table style={S.table}>
          <thead>
            <tr>
              <th style={S.th}>事件范围</th>
              <th style={S.th}>处置时限（小时）</th>
              <th style={S.th}>核查时限（小时）</th>
              <th style={S.th}>操作</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((x) => (
              <tr key={x.id}>
                <td style={{ ...S.td, ...S.tdName }}>{x.events.map((e) => eventLabel(e)).join("、") || "—"}</td>
                <td style={S.td}>{x.disposal || "—"}</td>
                <td style={S.td}>{x.check || "—"}</td>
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
        {rows.length === 0 ? <div style={S.empty}>暂无时限配置</div> : null}
      </div>
      {openId !== null ? <SlaDrawer id={openId || null} onClose={() => setOpenId(null)} /> : null}
      {del ? (
        <ConfirmModal
          title="删除时限配置"
          body={`确认删除事件「${del.events.map((e) => eventLabel(e)).join("、")}」的时限配置？删除后该类案件流转将不受时限约束。`}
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
  )
}

function ClaimPage() {
  const { t, act } = useV20()
  const [draft, setDraft] = useState<Record<string, number>>(() => Object.fromEntries(t.claims.map((c) => [c.id, c.count])))
  const save = () => {
    act.editConfig((tt) => {
      tt.claims = tt.claims.map((c: ClaimRow) => ({ ...c, count: draft[c.id] ?? c.count }))
    })
  }
  return (
    <div style={S.card}>
      <div style={S.cardHead}>
        <div style={S.cardTitle}>领取规则</div>
        <div style={S.cardNote}>受理与核查人员每次领取工单的数量上限</div>
      </div>
      <div style={{ padding: "16px", display: "flex", flexDirection: "column", gap: "12px" }}>
        {t.claims.map((c) => (
          <div key={c.id} style={{ display: "grid", gridTemplateColumns: "1fr 160px", gap: "12px", alignItems: "center" }}>
            <div style={{ fontSize: "13px" }}>{c.todo}</div>
            <input
              type="number"
              min={1}
              style={S.input}
              value={draft[c.id] ?? c.count}
              onChange={(e) => setDraft((prev) => ({ ...prev, [c.id]: Math.max(1, Math.floor(Number(e.target.value) || 1)) }))}
            />
          </div>
        ))}
        {t.claims.length === 0 ? <div style={S.empty}>暂无可配置的领取规则</div> : null}
      </div>
      {t.claims.length > 0 ? (
        <div style={{ display: "flex", justifyContent: "flex-end", padding: "12px 16px", borderTop: "1px solid var(--border)" }}>
          <button type="button" style={S.btnPrimary} onClick={save}>
            保存
          </button>
        </div>
      ) : null}
    </div>
  )
}

/* ───────────────────────── 事件标准 ───────────────────────── */

function StdDrawer({ id, onClose }: { id: string | null; onClose: () => void }) {
  const { t, act } = useV20()
  const editing: StdRow | null = id ? t.stds.find((x) => x.id === id) ?? null : null
  const [category, setCategory] = useState(editing?.category ?? "")
  const [major, setMajor] = useState(editing?.major ?? "")
  const [minor, setMinor] = useState(editing?.minor ?? "")
  const [criteria, setCriteria] = useState(editing?.criteria ?? "")
  const [materials, setMaterials] = useState(editing?.materials ?? "")
  const [err, setErr] = useState("")
  const [confirmDisable, setConfirmDisable] = useState(false)
  const ref: { ok: boolean; reason?: string } = editing ? refCheck(t, "standard", editing.id) : { ok: true }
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
    if (!category.trim() || !major.trim() || !minor.trim()) {
      setErr("请填写分类、大类与小类")
      return
    }
    if (!criteria.trim()) {
      setErr("请填写立案标准")
      return
    }
    act.editConfig((tt) => {
      if (editing) {
        const row = tt.stds.find((x) => x.id === editing.id)
        if (row) {
          row.category = category.trim()
          row.major = major.trim()
          row.minor = minor.trim()
          row.criteria = criteria.trim()
          row.materials = materials.trim()
        }
      } else {
        tt.stds.push({ id: nid(), category: category.trim(), major: major.trim(), minor: minor.trim(), criteria: criteria.trim(), materials: materials.trim(), status: "启用" })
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
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: "12px" }}>
          <Field label="分类">
            <input style={S.input} value={category} onChange={(e) => setCategory(e.target.value)} placeholder="如 市容环境" />
          </Field>
          <Field label="大类">
            <input style={S.input} value={major} onChange={(e) => setMajor(e.target.value)} placeholder="如 垃圾管理" />
          </Field>
          <Field label="小类">
            <input style={S.input} value={minor} onChange={(e) => setMinor(e.target.value)} placeholder="如 垃圾满溢" />
          </Field>
        </div>
        <Field label="立案标准">
          <textarea style={S.textarea} rows={3} value={criteria} onChange={(e) => setCriteria(e.target.value)} placeholder="描述何种情形予以立案" />
        </Field>
        <Field label="取证材料">
          <textarea style={S.textarea} rows={2} value={materials} onChange={(e) => setMaterials(e.target.value)} placeholder="如 整改前后同角度照片" />
        </Field>
        {editing ? (
          <Field label="状态" hint="被派发规则引用或存在在途案件时禁止停用">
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
        {err ? <div style={{ fontSize: "11px", color: "var(--red)", marginTop: "-4px" }}>{err}</div> : null}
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
    return x.category.includes(q) || x.major.includes(q) || x.minor.includes(q) || x.criteria.includes(q)
  })
  const del = delId ? t.stds.find((x) => x.id === delId) ?? null : null
  return (
    <div style={S.card}>
      <div style={S.cardHead}>
        <div style={S.cardTitle}>事件标准</div>
        <div style={S.cardNote}>立案标准与取证口径，供全量识别与派发规则引用</div>
      </div>
      <div style={{ ...S.toolbar, justifyContent: "space-between" }}>
        <input style={S.search} placeholder="搜索分类 / 大类 / 小类" value={kw} onChange={(e) => setKw(e.target.value)} />
        <button type="button" style={S.btnPrimary} onClick={() => setOpenId("")}>
          + 新增标准
        </button>
      </div>
      <div style={{ overflowX: "auto" }}>
        <table style={S.table}>
          <thead>
            <tr>
              <th style={S.th}>分类</th>
              <th style={S.th}>大类</th>
              <th style={S.th}>小类</th>
              <th style={S.th}>立案标准</th>
              <th style={S.th}>取证材料</th>
              <th style={S.th}>状态</th>
              <th style={S.th}>操作</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((x) => (
              <tr key={x.id}>
                <td style={S.td}>{x.category}</td>
                <td style={S.td}>{x.major}</td>
                <td style={{ ...S.td, ...S.tdName }}>{x.minor}</td>
                <td style={{ ...S.td, maxWidth: "260px" }}>{x.criteria}</td>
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
          body={`确认删除事件标准「${del.minor}」？删除后不可恢复。`}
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

/* ───────────────────────── 客户管理 ───────────────────────── */

const TPLS: { tpl: TenantTemplate; name: string; desc: string }[] = [
  { tpl: "city", name: "城市治理", desc: "区 / 街道 / 委办局 / 社区 / 科室 五级组织，大循环逐级流转" },
  { tpl: "scenic", name: "智慧景区", desc: "运营中心 / 游览片区 / 专业部门 / 一线班组，属地闭环核查" },
  { tpl: "light", name: "轻量直派", desc: "区 / 直属单位 两级组织，规则直派到岗办理" },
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
        {err ? <div style={{ fontSize: "11px", color: "var(--red)", marginTop: "-4px" }}>{err}</div> : null}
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
      <div style={S.toolbar}>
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
              <th style={S.th}>操作</th>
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

/* ───────────────────────── 治理评价标准 ───────────────────────── */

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

function EvalDrawer({ id, onClose }: { id: string | null; onClose: () => void }) {
  const { t, act } = useV20()
  const cur = (t as TenantWithEvals).evals ?? DEFAULT_EVALS
  const editing = id ? cur.find((r) => r.id === id) ?? null : null
  const [dim, setDim] = useState(editing?.dim ?? "")
  const [score, setScore] = useState(editing ? String(editing.score) : "")
  const [enabled, setEnabled] = useState(editing?.enabled ?? true)
  const [err, setErr] = useState("")
  const save = () => {
    if (!dim.trim()) {
      setErr("请填写评价维度")
      return
    }
    if (!/^\d+$/.test(score) || Number(score) <= 0) {
      setErr("分值需为正整数")
      return
    }
    act.editConfig((tt) => {
      const box = tt as TenantWithEvals
      const list: EvalRow[] = box.evals ? [...box.evals] : DEFAULT_EVALS.map((x) => ({ ...x }))
      if (editing) {
        const row = list.find((x) => x.id === editing.id)
        if (row) {
          row.dim = dim.trim()
          row.score = Number(score)
          row.enabled = enabled
        }
      } else {
        list.push({ id: nid(), dim: dim.trim(), score: Number(score), enabled })
      }
      box.evals = list
    })
    onClose()
  }
  return (
    <Drawer
      title={editing ? "编辑评价维度" : "新增评价维度"}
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
        <Field label="评价维度">
          <input style={S.input} value={dim} onChange={(e) => setDim(e.target.value)} placeholder="如 处置质效" />
        </Field>
        <Field label="分值" hint="启用维度的分值合计建议为 100 分">
          <input style={S.input} value={score} onChange={(e) => setScore(e.target.value)} placeholder="如 40" />
        </Field>
        <Field label="状态">
          <Switch on={enabled} onChange={setEnabled} label="启用" />
        </Field>
        {err ? <div style={{ fontSize: "11px", color: "var(--red)", marginTop: "-4px" }}>{err}</div> : null}
      </FormStack>
    </Drawer>
  )
}

function EvalPage() {
  const { t, act } = useV20()
  const [openId, setOpenId] = useState<string | null>(null)
  const [delId, setDelId] = useState<string | null>(null)
  const rows = (t as TenantWithEvals).evals ?? DEFAULT_EVALS
  const total = rows.filter((r) => r.enabled).reduce((a, b) => a + b.score, 0)
  const del = delId ? rows.find((r) => r.id === delId) ?? null : null
  return (
    <div style={S.card}>
      <div style={S.cardHead}>
        <div style={S.cardTitle}>治理评价标准</div>
        <div style={S.cardNote}>评价维度与权重，供治理驾驶舱评分口径使用 · 启用维度合计 {total} 分</div>
      </div>
      <div style={S.toolbar}>
        <div style={{ fontSize: "12px", color: "var(--muted-foreground)" }}>共 {rows.length} 个维度</div>
        <button type="button" style={S.btnPrimary} onClick={() => setOpenId("")}>
          + 新增维度
        </button>
      </div>
      <div style={{ overflowX: "auto" }}>
        <table style={S.table}>
          <thead>
            <tr>
              <th style={S.th}>评价维度</th>
              <th style={S.th}>分值</th>
              <th style={S.th}>状态</th>
              <th style={S.th}>操作</th>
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
                <td style={{ ...S.td, ...S.tdActions }}>
                  <button type="button" style={S.btnLink} onClick={() => setOpenId(r.id)}>
                    编辑
                  </button>
                  <button type="button" style={S.btnLinkDanger} onClick={() => setDelId(r.id)}>
                    删除
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {rows.length === 0 ? <div style={S.empty}>暂无评价维度</div> : null}
      </div>
      {openId !== null ? <EvalDrawer id={openId || null} onClose={() => setOpenId(null)} /> : null}
      {del ? (
        <ConfirmModal
          title="删除评价维度"
          body={`确认删除评价维度「${del.dim}」？删除后评分口径不再统计该维度。`}
          confirmText="删除"
          onConfirm={() => {
            act.editConfig((tt) => {
              const box = tt as TenantWithEvals
              box.evals = (box.evals ?? DEFAULT_EVALS.map((x) => ({ ...x }))).filter((x) => x.id !== del.id)
            })
            setDelId(null)
          }}
          onClose={() => setDelId(null)}
        />
      ) : null}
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
      title: "组织机构",
      items: [
        { k: "org", label: "组织", count: t.orgs.length },
        { k: "post", label: "岗位", count: t.posts.length },
        { k: "role", label: "角色", count: t.roles.length },
        { k: "account", label: "账号", count: t.accounts.length },
      ],
    },
    {
      title: "派发规则",
      items: [
        { k: "rule", label: "派发规则", count: t.rules.length },
        { k: "dest", label: "派发去向演算" },
      ],
    },
    {
      title: "办理时限",
      items: [
        { k: "sla", label: "时限配置", count: t.slas.length },
        { k: "claim", label: "领取规则", count: t.claims.length },
      ],
    },
    {
      title: "基础标准",
      items: [{ k: "std", label: "事件标准", count: t.stds.length }],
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
        {cur === "dest" ? <DestPage /> : null}
        {cur === "sla" ? <SlaPage /> : null}
        {cur === "claim" ? <ClaimPage /> : null}
        {cur === "std" ? <StdPage /> : null}
        {cur === "customers" ? <CustomersPage /> : null}
        {cur === "eval" ? <EvalPage /> : null}
      </div>
    </div>
  )
}
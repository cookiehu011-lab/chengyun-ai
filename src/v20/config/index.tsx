// V2.0 治理配置页：四模块 · 组织树 / 派发规则 / 办理时限 / 事件标准
// 纯函数式 · 所有写入走 act.editConfig(fn) 包装不可变修改。
import React, { useMemo, useState } from "react"
import { useV20 } from "../store"
import {
  Btn, Card, Drawer, Field, Modal, PageHead, SearchBox, SectionTitle, Select, Table, Td, Tag, TextArea, TextInput, inputStyle,
} from "../ui"
import { ACTION_DEFS, FIELD_LOCKED_ACTIONS } from "../types"
import type {
  Account, ActionCode, ClaimRow, CustomerRec, EventRef, LoopPath, OrgNode, OrgType, Post, RoleDef, Rule, SlaRow,
  StdRow, TenantTemplate,
} from "../types"
import { eventLabel, matchDispatchRule, orgSubtree, resolvePost } from "../matching"

/* ═════════════════════ 通用工具 ═════════════════════ */

let _idc = 0
const nid = (p: string) => `${p}-${Date.now().toString(36)}${(++_idc).toString(36)}`

/** 模板 → 可选组织类型（中文标签） */
const ORG_TYPE_BY_TPL: Record<TenantTemplate, { type: OrgType; label: string }[]> = {
  city: [
    { type: "区", label: "区" },
    { type: "街道", label: "街道" },
    { type: "委办局", label: "委办局" },
    { type: "社区", label: "社区" },
    { type: "科室", label: "科室" },
  ],
  scenic: [
    { type: "运营中心", label: "运营中心" },
    { type: "游览片区", label: "游览片区" },
    { type: "专业部门", label: "专业部门" },
    { type: "一线班组", label: "一线班组" },
  ],
  light: [
    { type: "区", label: "局" },
    { type: "科室", label: "科" },
    { type: "直属单位", label: "岗" },
  ],
}

const SOURCE_OPTIONS = ["摄像头识别", "消防上报", "群众上报", "监督员上报", "中心登记", "专项点位", "街道自行发现", "片区日常巡检", "游客投诉上报"]

/** 事件小类去重（按 status=启用） */
function uniqueValues(t: ReturnType<typeof useV20>["t"]) {
  const allEvents = new Set<string>()
  const enabledStds = t.stds.filter(s => s.status === "启用")
  enabledStds.forEach(s => { allEvents.add(s.minor) })
  return Array.from(allEvents)
}

function eventRefLevelLabel(level: EventRef["level"]): string {
  return level === "all" ? "不限" : level === "none" ? "—" : level === "category" ? "类" : level === "major" ? "大" : "小"
}

function fmtEventRef(e: EventRef): string {
  if (e.level === "all") return "不限"
  if (e.level === "none") return "—"
  const tag = eventRefLevelLabel(e.level)
  return `${tag}：${e.value}`
}

/* ═════════════════════ 1. 平台超管 · 客户列表 ═════════════════════ */

function SuperAdminCustomers() {
  const { s, act } = useV20()
  const sup = s.tenants["seetime"]
  const customers = sup?.customers ?? []
  const [creating, setCreating] = useState(false)

  return (
    <div>
      <PageHead
        title="客户管理（平台运营超管）"
        right={<Btn v="primary" onClick={() => setCreating(true)}>+ 新建客户</Btn>}
        tabs={[{ k: "customers", label: `客户列表 (${customers.length})` }]}
        tab="customers"
      />
      <Card>
        <div style={{ display: "grid", gap: 12 }}>
          {customers.length === 0 && <div style={{ color: "var(--muted-foreground)", textAlign: "center", padding: 24 }}>尚未创建任何客户</div>}
          {customers.map(c => (
            <div key={c.id} style={{
              display: "flex", alignItems: "center", justifyContent: "space-between",
              padding: "12px 14px", border: "1px solid var(--border)", borderRadius: 10, background: "var(--background-soft)",
            }}>
              <div>
                <div style={{ fontSize: 14, fontWeight: 700 }}>{c.name}</div>
                <div style={{ fontSize: 12, color: "var(--muted-foreground)", marginTop: 2 }}>
                  {templateLabel(c.template)} · id: {c.id}
                </div>
              </div>
              <Btn onClick={() => act.switchTenant(c.id)}>切入</Btn>
            </div>
          ))}
        </div>
      </Card>

      {creating && <CreateCustomerModal onClose={() => setCreating(false)} />}
    </div>
  )
}

function templateLabel(tpl: TenantTemplate): string {
  return tpl === "city" ? "城市治理标准版" : tpl === "scenic" ? "智慧景区标准版" : "轻量个人直派版"
}

function CreateCustomerModal({ onClose }: { onClose: () => void }) {
  const { act } = useV20()
  const [name, setName] = useState("")
  const [tpl, setTpl] = useState<TenantTemplate>("city")
  const templates: { k: TenantTemplate; name: string; desc: string }[] = [
    { k: "city", name: "城市治理标准版", desc: "城管·区/街道/委办局/社区/科室 五级组织 · 大循环为主" },
    { k: "scenic", name: "智慧景区标准版", desc: "景区·运营中心/游览片区/专业部门/一线班组 · 大小循环混合" },
    { k: "light", name: "轻量个人直派版", desc: "局/科/岗 扁平组织 · 直派为主，无自核环节" },
  ]
  const ok = name.trim().length > 0
  return (
    <Modal w={720} onClose={onClose} title="新建客户" footer={
      <>
        <Btn onClick={onClose}>取消</Btn>
        <Btn v="primary" disabled={!ok} onClick={() => {
          const id = act.createCustomer(name.trim(), tpl)
          act.switchTenant(id)
          onClose()
        }}>创建并切入</Btn>
      </>
    }>
      <div style={{ display: "grid", gap: 18 }}>
        <Field label="客户名称" required w={360}>
          <TextInput value={name} onChange={e => setName(e.target.value)} placeholder="如：东城区城市管理指挥中心" />
        </Field>
        <Field label="行业模板" required>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 10 }}>
            {templates.map(x => (
              <div key={x.k} onClick={() => setTpl(x.k)} style={{
                cursor: "pointer", padding: 14, borderRadius: 10, border: `1px solid ${tpl === x.k ? "var(--primary)" : "var(--border-strong)"}`,
                background: tpl === x.k ? "color-mix(in srgb, var(--primary) 8%, var(--card-solid))" : "var(--card-solid)",
                boxShadow: tpl === x.k ? "0 0 0 3px color-mix(in srgb, var(--primary) 18%, transparent)" : "none",
              }}>
                <div style={{ fontSize: 13, fontWeight: 700 }}>{x.name}</div>
                <div style={{ fontSize: 11, color: "var(--muted-foreground)", marginTop: 4 }}>{x.desc}</div>
              </div>
            ))}
          </div>
        </Field>
      </div>
    </Modal>
  )
}

/* ═════════════════════ 2. 组织机构 ═════════════════════ */

function OrgSection() {
  const { t, act } = useV20()
  const [tab, setTab] = useState("org")
  return (
    <div>
      <PageHead title="组织机构" tabs={[
        { k: "org", label: "组织" },
        { k: "post", label: "岗位" },
        { k: "role", label: "角色" },
        { k: "account", label: "账号" },
      ]} tab={tab} onTab={setTab} />
      {tab === "org" && <OrgTree />}
      {tab === "post" && <PostTable />}
      {tab === "role" && <RolePanel />}
      {tab === "account" && <AccountTable />}
    </div>
  )
}

/* —— 组织树 —— */

function OrgTree() {
  const { t, act } = useV20()
  const [kw, setKw] = useState("")
  const [selected, setSelected] = useState<string | null>(t.orgs[0]?.id ?? null)
  const [modal, setModal] = useState<null | { mode: "add" | "edit"; parentId: string | null; id?: string }>(null)

  const selectedOrg = selected ? t.orgs.find(o => o.id === selected) : undefined
  const parentsOf = useMemo(() => {
    const m = new Map<string, string | null>()
    for (const o of t.orgs) m.set(o.id, o.parentId)
    return m
  }, [t.orgs])

  /** 一个组织是否被引用（岗位/账号引用 or 存在子节点）—— 删除禁止判定 */
  const usageOf = (id: string) => {
    const postCount = t.posts.filter(p => p.orgId === id).length
    const accCount = t.accounts.filter(a => a.orgId === id).length
    const subCount = t.orgs.filter(o => o.parentId === id).length
    return { postCount, accCount, subCount }
  }

  const filteredTree = useMemo(() => {
    const visibleIds = new Set<string>()
    if (!kw.trim()) {
      for (const o of t.orgs) visibleIds.add(o.id)
      return { visibleIds }
    }
    // 带关键词：若某节点名称命中或其任何子节点命中，则保留
    const matchSelfOrDescendant = (o: OrgNode): boolean => {
      if (o.name.includes(kw)) return true
      const subs = t.orgs.filter(x => x.parentId === o.id)
      return subs.some(matchSelfOrDescendant)
    }
    const walk = (pid: string | null) => {
      for (const o of t.orgs) {
        if (o.parentId === pid && matchSelfOrDescendant(o)) {
          visibleIds.add(o.id)
          walk(o.id)
        }
      }
    }
    walk(null)
    return { visibleIds }
  }, [t.orgs, kw])

  const treeLineStyle: React.CSSProperties = {
    position: "relative", paddingLeft: 18,
  }
  function renderNode(o: OrgNode, depth: number): React.ReactNode {
    if (!filteredTree.visibleIds.has(o.id)) return null
    const children = t.orgs.filter(x => x.parentId === o.id).sort((a, b) => a.name.localeCompare(b.name))
    const isSel = selected === o.id
    return (
      <div key={o.id}>
        <div onClick={() => setSelected(o.id)} style={{
          ...treeLineStyle, cursor: "pointer", userSelect: "none",
          padding: "5px 10px", borderRadius: 6,
          background: isSel ? "color-mix(in srgb, var(--primary) 10%, transparent)" : "transparent",
          color: isSel ? "var(--primary)" : "var(--foreground)",
          display: "flex", alignItems: "center", gap: 8,
        }}>
          <span style={{ fontSize: 11, color: "var(--muted-foreground)" }}>{o.type}</span>
          <span style={{ fontSize: 13 }}>{o.name}</span>
          {children.length > 0 && <span style={{ fontSize: 11, color: "var(--muted-foreground)" }}>({children.length})</span>}
        </div>
        {children.map(c => renderNode(c, depth + 1))}
      </div>
    )
  }

  return (
    <div style={{ display: "grid", gridTemplateColumns: "320px 1fr", gap: 14 }}>
      <Card style={{ display: "flex", flexDirection: "column", padding: 12 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
          <div style={{ fontSize: 13, fontWeight: 700 }}>组织树</div>
          <Btn v="ghost" sm onClick={() => setModal({ mode: "add", parentId: null })}>+ 根节点</Btn>
        </div>
        <SearchBox value={kw} onChange={setKw} placeholder="搜索组织…" />
        <div style={{ marginTop: 10, maxHeight: 420, overflow: "auto" }}>
          {t.orgs.filter(o => o.parentId === null).sort((a, b) => a.name.localeCompare(b.name)).map(r => renderNode(r, 0))}
        </div>
      </Card>
      <Card>
        {selectedOrg ? (() => {
          const u = usageOf(selectedOrg.id)
          const isRoot = selectedOrg.parentId === null
          const canDel = !isRoot && u.postCount === 0 && u.accCount === 0 && u.subCount === 0
          return (
            <div>
              <SectionTitle extra={
                <div style={{ display: "flex", gap: 8 }}>
                  <Btn v="ghost" onClick={() => setModal({ mode: "add", parentId: selectedOrg.id })}>+ 新增下级</Btn>
                  <Btn v="ghost" onClick={() => setModal({ mode: "edit", parentId: selectedOrg.parentId, id: selectedOrg.id })}>编辑</Btn>
                  <Btn v="danger" disabled={!canDel} title={!canDel ? "存在下级/岗位/账号，禁止删除" : "删除该组织"}
                    onClick={() => act.editConfig(tt => { tt.orgs = tt.orgs.filter(x => x.id !== selectedOrg.id); setSelected(null) })}
                  >删除</Btn>
                </div>
              }>{selectedOrg.name}</SectionTitle>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(2, 1fr)", gap: 14 }}>
                <Field label="名称"><div style={{ padding: "8px 10px", fontSize: 13 }}>{selectedOrg.name}</div></Field>
                <Field label="类型"><Tag c="var(--muted-foreground)">{selectedOrg.type}</Tag></Field>
                <Field label="上级">
                  <div style={{ padding: "8px 10px", fontSize: 13 }}>
                    {selectedOrg.parentId ? t.orgs.find(o => o.id === selectedOrg.parentId)?.name ?? "—" : "根组织"}
                  </div>
                </Field>
                <Field label="引用统计">
                  <div style={{ padding: "8px 10px", fontSize: 13, display: "flex", gap: 14 }}>
                    <Tag>岗位 {u.postCount}</Tag>
                    <Tag>账号 {u.accCount}</Tag>
                    <Tag>下级 {u.subCount}</Tag>
                  </div>
                </Field>
              </div>
            </div>
          )
        })() : <div style={{ color: "var(--muted-foreground)" }}>未选择组织</div>}
      </Card>
      {modal && <OrgModal {...modal} onClose={() => setModal(null)} />}
    </div>
  )
}

function OrgModal({ mode, parentId, id, onClose }: { mode: "add" | "edit"; parentId: string | null; id?: string; onClose: () => void }) {
  const { t, act } = useV20()
  const editing = mode === "edit" ? t.orgs.find(o => o.id === id) : undefined
  const [name, setName] = useState(editing?.name ?? "")
  const [type, setType] = useState<OrgType>(editing?.type ?? ORG_TYPE_BY_TPL[t.meta.template][0].type)
  const parentCandidates = parentId === null
    ? [{ id: "root", name: "(根)", type: "根" as OrgType }]
    : t.orgs.map(o => ({ id: o.id, name: o.name, type: o.type }))
  const [parent, setParent] = useState(parentId === null ? "root" : parentId)
  const [err, setErr] = useState<string | null>(null)

  const opts = ORG_TYPE_BY_TPL[t.meta.template]

  return (
    <Modal w={480} onClose={onClose} title={mode === "add" ? "新增组织" : "编辑组织"} footer={
      <>
        <Btn onClick={onClose}>取消</Btn>
        <Btn v="primary" onClick={() => {
          if (!name.trim()) { setErr("名称必填"); return }
          const p = parent === "root" ? null : parent
          if (mode === "add") {
            act.editConfig(tt => { tt.orgs.push({ id: nid("o"), name: name.trim(), type, parentId: p }) })
          } else if (id) {
            act.editConfig(tt => { const o = tt.orgs.find(x => x.id === id); if (o) { o.name = name.trim(); o.type = type; o.parentId = p } })
          }
          onClose()
        }}>保存</Btn>
      </>
    }>
      <div style={{ display: "grid", gap: 14 }}>
        <Field label="名称" required err={err ?? undefined}>
          <TextInput err={!!err} value={name} onChange={e => { setName(e.target.value); if (err) setErr(null) }} />
        </Field>
        <Field label="类型" required>
          <Select value={type} onChange={e => setType(e.target.value as OrgType)}>
            {opts.map(x => <option key={x.type} value={x.type}>{x.label}</option>)}
          </Select>
        </Field>
        <Field label="上级">
          {mode === "add" && parentId === null ? (
            <Tag>根组织</Tag>
          ) : (
            <Select value={parent} onChange={e => setParent(e.target.value)}>
              {mode === "add" && parentId === null && <option value="root">(根)</option>}
              {mode === "add" ? parentCandidates.map(p => <option key={p.id} value={p.id}>{p.name} · {p.type}</option>)
                : t.orgs.filter(o => o.id !== id).map(p => <option key={p.id} value={p.id}>{p.name} · {p.type}</option>)}
            </Select>
          )}
        </Field>
      </div>
    </Modal>
  )
}

/* —— 岗位表 —— */

function PostTable() {
  const { t, act } = useV20()
  const [open, setOpen] = useState<Post | null>(null)

  const cols = [
    { k: "name", label: "岗位", w: 150 },
    { k: "org", label: "组织", w: 160 },
    { k: "role", label: "角色", w: 140 },
    { k: "events", label: "负责的事件", w: 200 },
    { k: "areas", label: "负责的空间单元", w: 180 },
    { k: "people", label: "人员（自动聚合）", w: 160 },
  ]

  return (
    <div>
      <Card>
        <SectionTitle extra={<Btn v="ghost" onClick={() => setOpen({ id: "", name: "", orgId: t.orgs[0]?.id ?? "", roleId: t.roles[0]?.id ?? "", events: [{ level: "all" }], areas: [t.meta.rootArea] })}>+ 新建岗位</Btn>}>岗位</SectionTitle>
        <Table cols={cols} empty="暂无岗位">
          {t.posts.map(p => {
            const org = t.orgs.find(o => o.id === p.orgId)?.name ?? "—"
            const role = t.roles.find(r => r.id === p.roleId)?.name ?? "—"
            const people = t.accounts.filter(a => a.postId === p.id)
            return (
              <tr key={p.id} onClick={() => setOpen(p)} style={{ cursor: "pointer" }}>
                <Td>{p.name}</Td>
                <Td>{org}</Td>
                <Td>{role}</Td>
                <Td>{p.events.map(fmtEventRef).join(" / ") || "不限"}</Td>
                <Td>{p.areas.join(" / ") || "不限"}</Td>
                <Td>{people.length ? people.map(a => a.name).join("、") : <span style={{ color: "var(--muted-foreground)" }}>—</span>}</Td>
              </tr>
            )
          })}
        </Table>
      </Card>
      {open && <PostDrawer post={open} onClose={() => setOpen(null)} />}
    </div>
  )
}

function PostDrawer({ post, onClose }: { post: Post; onClose: () => void }) {
  const { t, act } = useV20()
  const isEdit = !!post.id
  const [draft, setDraft] = useState<Post>(post)
  const [eventsText, setEventsText] = useState<string>(post.events.map(fmtEventRef).join("\n") || "不限")
  const [areasText, setAreasText] = useState<string>(post.areas.join("\n") || t.meta.rootArea)
  const [errs, setErrs] = useState<Record<string, string>>({})

  const parseEvents = (txt: string): EventRef[] => {
    const lines = txt.split("\n").map(s => s.trim()).filter(Boolean)
    if (lines.length === 0 || (lines.length === 1 && lines[0] === "不限")) return [{ level: "all" }]
    return lines.map(line => {
      if (line === "不限") return { level: "all" }
      if (line.startsWith("小类：") || line.startsWith("小：")) return { level: "minor", value: line.replace(/^(小类[:：]|小[:：])/, "").trim() }
      if (line.startsWith("大类：") || line.startsWith("大：")) return { level: "major", value: line.replace(/^(大类[:：]|大[:：])/, "").trim() }
      if (line.startsWith("类：") || line.startsWith("分类：")) return { level: "category", value: line.replace(/^(分类[:：]|类[:：])/, "").trim() }
      return { level: "minor", value: line }
    })
  }

  const save = () => {
    const errs: Record<string, string> = {}
    if (!draft.name.trim()) errs.name = "岗位必填"
    if (!draft.orgId) errs.org = "组织必填"
    if (!draft.roleId) errs.role = "角色必填"
    setErrs(errs)
    if (Object.keys(errs).length > 0) return
    const events = parseEvents(eventsText)
    const areas = areasText.split("\n").map(s => s.trim()).filter(Boolean)
    if (isEdit) {
      act.editConfig(tt => { const p = tt.posts.find(x => x.id === post.id); if (p) Object.assign(p, { name: draft.name.trim(), orgId: draft.orgId, roleId: draft.roleId, events, areas }) })
    } else {
      act.editConfig(tt => { tt.posts.push({ id: nid("p"), name: draft.name.trim(), orgId: draft.orgId, roleId: draft.roleId, events, areas }) })
    }
    onClose()
  }

  const people = t.accounts.filter(a => a.postId === post.id)

  return (
    <Drawer w={560} onClose={onClose} title={isEdit ? `岗位 · ${post.name}` : "新建岗位"} footer={
      <>
        {isEdit && <Btn v="danger" onClick={() => {
          if (people.length > 0) { alert(`该岗位有 ${people.length} 个账号，禁止删除`); return }
          act.editConfig(tt => { tt.posts = tt.posts.filter(x => x.id !== post.id) }); onClose()
        }} disabled={people.length > 0}>删除</Btn>}
        <Btn onClick={onClose}>取消</Btn>
        <Btn v="primary" onClick={save}>保存</Btn>
      </>
    }>
      <div style={{ display: "grid", gap: 14 }}>
        <Field label="岗位名称" required err={errs.name}>
          <TextInput err={!!errs.name} value={draft.name} onChange={e => setDraft({ ...draft, name: e.target.value })} />
        </Field>
        <Field label="所属组织" required err={errs.org}>
          <Select err={!!errs.org} value={draft.orgId} onChange={e => setDraft({ ...draft, orgId: e.target.value })}>
            {t.orgs.map(o => <option key={o.id} value={o.id}>{o.name} · {o.type}</option>)}
          </Select>
        </Field>
        <Field label="绑定角色" required err={errs.role}>
          <Select err={!!errs.role} value={draft.roleId} onChange={e => setDraft({ ...draft, roleId: e.target.value })}>
            {t.roles.map(r => <option key={r.id} value={r.id}>{r.name}</option>)}
          </Select>
        </Field>
        <Field label="负责的事件（每行一条，支持 小类：xxx / 大类：xxx / 类：xxx / 不限）">
          <TextArea value={eventsText} onChange={e => setEventsText(e.target.value)} />
        </Field>
        <Field label="负责的空间单元（每行一条具体街道/片区/根区域；根区域已预置）">
          <TextArea value={areasText} onChange={e => setAreasText(e.target.value)} />
        </Field>
      </div>
    </Drawer>
  )
}

/* —— 角色 —— */

const ALL_MENUS = [
  { k: "dashboard", label: "工作台" },
  { k: "realtime", label: "AI 实时治理" },
  { k: "archive", label: "事件档案" },
  { k: "statistics", label: "效率统计" },
  { k: "workbench", label: "治理工作台" },
  { k: "config", label: "治理配置" },
] as const

const LIVE_TABS = [
  { k: "recognition", label: "全量识别" },
  { k: "accept", label: "待受理" },
  { k: "dispose", label: "待处置" },
  { k: "verify", label: "待核查" },
] as const

function RolePanel() {
  const { t, act } = useV20()
  const [open, setOpen] = useState<RoleDef | null>(null)

  return (
    <div>
      <Card>
        <SectionTitle extra={<Btn v="ghost" onClick={() => setOpen({ id: "", name: "", menus: [], liveTabs: [], configPages: [], actions: [] })}>+ 新建角色</Btn>}>角色</SectionTitle>
        <Table cols={[
          { k: "name", label: "角色", w: 180 },
          { k: "menus", label: "功能权限", w: 240 },
          { k: "liveTabs", label: "AI 实时治理页签", w: 220 },
          { k: "actions", label: "操作权限（原子动作数）", w: 200 },
        ]} empty="暂无角色">
          {t.roles.map(r => (
            <tr key={r.id} onClick={() => setOpen(r)} style={{ cursor: "pointer" }}>
              <Td>{r.name}</Td>
              <Td>{r.menus.map(m => ALL_MENUS.find(x => x.k === m)?.label ?? m).join(" / ") || "—"}</Td>
              <Td>{r.liveTabs.map(x => LIVE_TABS.find(l => l.k === x)?.label ?? x).join(" / ") || "—"}</Td>
              <Td><Tag>{r.actions.length} 项</Tag></Td>
            </tr>
          ))}
        </Table>
      </Card>
      {open && <RoleDrawer role={open} onClose={() => setOpen(null)} />}
    </div>
  )
}

function RoleDrawer({ role, onClose }: { role: RoleDef; onClose: () => void }) {
  const { t, act } = useV20()
  const isEdit = !!role.id
  const [draft, setDraft] = useState<RoleDef>(role)
  const [err, setErr] = useState<string | null>(null)

  const toggle = <K extends keyof RoleDef>(k: K, v: RoleDef[K] extends (infer U)[] ? U : never) => {
    const arr = (draft[k] as unknown as any) as unknown[]
    const next = arr.includes(v) ? arr.filter(x => x !== v) : [...arr, v]
    setDraft({ ...draft, [k]: next } as RoleDef)
  }
  const toggleAction = (code: ActionCode) => {
    const has = draft.actions.includes(code)
    if (has) {
      setDraft({ ...draft, actions: draft.actions.filter(a => a !== code) })
    } else {
      // 勾选 10（外场）时置灰 11/12/13，这里阻止手动勾选 11/12/13 当外场没选时，实际需求是选了 10 才不能直接操作 11/12/13
      setDraft({ ...draft, actions: [...draft.actions, code] })
    }
  }
  const hasField = draft.actions.includes("verify:field_feedback")
  const fieldLockedIds = new Set<string>(FIELD_LOCKED_ACTIONS)

  const save = () => {
    if (!draft.name.trim()) { setErr("角色名必填"); return }
    if (isEdit) {
      act.editConfig(tt => { const r = tt.roles.find(x => x.id === role.id); if (r) Object.assign(r, { name: draft.name.trim(), menus: draft.menus, liveTabs: draft.liveTabs, configPages: draft.configPages, actions: draft.actions }) })
    } else {
      act.editConfig(tt => { tt.roles.push({ id: nid("r"), name: draft.name.trim(), menus: draft.menus, liveTabs: draft.liveTabs, configPages: draft.configPages, actions: draft.actions }) })
    }
    onClose()
  }

  const postCount = isEdit ? t.posts.filter(p => p.roleId === role.id).length : 0

  const byGroup = (g: "受理" | "处置" | "核查" | "跨级") => ACTION_DEFS.filter(a => a.group === g)

  const checkboxRowStyle = (isLocked: boolean): React.CSSProperties => ({
    display: "flex", alignItems: "center", gap: 8, padding: "5px 0",
    color: isLocked ? "var(--muted-foreground)" : "var(--foreground)",
    cursor: isLocked ? "not-allowed" : "pointer",
  })

  return (
    <Drawer w={620} onClose={onClose} title={isEdit ? `角色 · ${role.name}` : "新建角色"} footer={
      <>
        {isEdit && <Btn v="danger" disabled={postCount > 0} title={postCount > 0 ? `有 ${postCount} 个岗位引用，禁止删除` : ""} onClick={() => {
          act.editConfig(tt => { tt.roles = tt.roles.filter(x => x.id !== role.id) }); onClose()
        }}>删除</Btn>}
        <Btn onClick={onClose}>取消</Btn>
        <Btn v="primary" onClick={save}>保存</Btn>
      </>
    }>
      <div style={{ display: "grid", gap: 18 }}>
        <Field label="角色名称" required err={err ?? undefined}>
          <TextInput err={!!err} value={draft.name} onChange={e => { setDraft({ ...draft, name: e.target.value }); if (err) setErr(null) }} />
        </Field>
        <div>
          <SectionTitle>功能权限（菜单勾选）</SectionTitle>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 8 }}>
            {ALL_MENUS.map(m => (
              <label key={m.k} style={checkboxRowStyle(false)}>
                <input type="checkbox" checked={draft.menus.includes(m.k)} onChange={() => toggle("menus", m.k as any)} />
                <span>{m.label}</span>
              </label>
            ))}
          </div>
        </div>
        <div>
          <SectionTitle>AI 实时治理 · 可见页签</SectionTitle>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 8 }}>
            {LIVE_TABS.map(tb => (
              <label key={tb.k} style={checkboxRowStyle(false)}>
                <input type="checkbox" checked={draft.liveTabs.includes(tb.k)} onChange={() => toggle("liveTabs", tb.k as any)} />
                <span>{tb.label}</span>
              </label>
            ))}
          </div>
        </div>
        <div>
          <SectionTitle extra={hasField ? <Tag c="var(--status-warning)">已选 外场核查回传 · 终审与闭环置灰</Tag> : undefined}>操作权限（原子动作）</SectionTitle>
          <div style={{ display: "grid", gap: 10 }}>
            {(["受理", "处置", "核查", "跨级"] as const).map(g => (
              <div key={g}>
                <div style={{ fontSize: 12, fontWeight: 700, color: "var(--muted-foreground)", marginBottom: 4 }}>{g}</div>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(2, 1fr)", gap: "4px 10px" }}>
                  {byGroup(g).map(a => {
                    const locked = hasField && fieldLockedIds.has(a.code)
                    return (
                      <label key={a.code} style={checkboxRowStyle(locked)} title={locked ? "外场核查回传已勾选，该动作置灰" : ""}>
                        <input type="checkbox" disabled={locked} checked={draft.actions.includes(a.code)} onChange={() => toggleAction(a.code)} />
                        <span>{a.name}</span>
                      </label>
                    )
                  })}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </Drawer>
  )
}

/* —— 账号表 —— */

function AccountTable() {
  const { t, act } = useV20()
  const [open, setOpen] = useState<Account | null>(null)

  const phoneUniq = (phone: string, id?: string) =>
    t.accounts.filter(a => a.phone === phone && (id ? a.id !== id : true)).length === 0

  const cols = [
    { k: "name", label: "姓名", w: 110 },
    { k: "phone", label: "手机号（11 位 · 租户唯一）", w: 180 },
    { k: "org", label: "组织", w: 160 },
    { k: "post", label: "岗位", w: 150 },
    { k: "status", label: "状态", w: 90 },
  ]

  return (
    <div>
      <Card>
        <SectionTitle extra={<Btn v="ghost" onClick={() => setOpen({ id: "", name: "", phone: "", orgId: t.orgs[0]?.id ?? "", postId: t.posts[0]?.id ?? "", status: "启用" })}>+ 新建账号</Btn>}>账号</SectionTitle>
        <Table cols={cols} empty="暂无账号">
          {t.accounts.map(a => {
            const org = t.orgs.find(o => o.id === a.orgId)?.name ?? "—"
            const post = t.posts.find(p => p.id === a.postId)?.name ?? "—"
            const phoneErr = a.phone.length !== 11 || !phoneUniq(a.phone, a.id)
            return (
              <tr key={a.id} onClick={() => setOpen(a)} style={{ cursor: "pointer" }}>
                <Td>{a.name}</Td>
                <Td><span style={{ color: phoneErr ? "var(--status-invalid)" : "var(--foreground)" }}>{a.phone || "—"}</span></Td>
                <Td>{org}</Td>
                <Td>{post}</Td>
                <Td>{a.status === "启用" ? <Tag c="var(--status-closed)">启用</Tag> : <Tag c="var(--muted-foreground)">停用</Tag>}</Td>
              </tr>
            )
          })}
        </Table>
      </Card>
      {open && <AccountDrawer account={open} onClose={() => setOpen(null)} />}
    </div>
  )
}

function AccountDrawer({ account, onClose }: { account: Account; onClose: () => void }) {
  const { t, act } = useV20()
  const isEdit = !!account.id
  const [draft, setDraft] = useState<Account>(account)
  const [errs, setErrs] = useState<Record<string, string>>({})

  const phoneUniq = (phone: string, id?: string) =>
    t.accounts.filter(a => a.phone === phone && (id ? a.id !== id : true)).length === 0

  const save = () => {
    const errs: Record<string, string> = {}
    if (!draft.name.trim()) errs.name = "姓名必填"
    if (!draft.phone.trim()) errs.phone = "手机号必填"
    else if (draft.phone.length !== 11) errs.phone = "必须 11 位"
    else if (!/^\d+$/.test(draft.phone)) errs.phone = "仅数字"
    else if (!phoneUniq(draft.phone, draft.id || undefined)) errs.phone = "手机号重复"
    if (!draft.orgId) errs.org = "组织必填"
    if (!draft.postId) errs.post = "岗位必填"
    setErrs(errs)
    if (Object.keys(errs).length > 0) return
    if (isEdit) {
      act.editConfig(tt => { const a = tt.accounts.find(x => x.id === account.id); if (a) Object.assign(a, draft) })
    } else {
      act.editConfig(tt => { tt.accounts.push({ ...draft, id: nid("a") }) })
    }
    onClose()
  }

  const toggleStatus = () => setDraft({ ...draft, status: draft.status === "启用" ? "停用" : "启用" })

  return (
    <Drawer w={520} onClose={onClose} title={isEdit ? `账号 · ${account.name}` : "新建账号"} footer={
      <>
        {isEdit && <Btn v="danger" onClick={() => {
          act.editConfig(tt => { tt.accounts = tt.accounts.filter(x => x.id !== account.id) }); onClose()
        }}>删除</Btn>}
        <Btn onClick={onClose}>取消</Btn>
        <Btn v="primary" onClick={save}>保存</Btn>
      </>
    }>
      <div style={{ display: "grid", gap: 14 }}>
        <Field label="姓名" required err={errs.name}>
          <TextInput err={!!errs.name} value={draft.name} onChange={e => setDraft({ ...draft, name: e.target.value })} />
        </Field>
        <Field label="手机号" required err={errs.phone} hint="11 位数字，租户内唯一">
          <TextInput err={!!errs.phone} maxLength={11} value={draft.phone} onChange={e => setDraft({ ...draft, phone: e.target.value.replace(/\D/g, "") })} />
        </Field>
        <Field label="组织" required err={errs.org}>
          <Select err={!!errs.org} value={draft.orgId} onChange={e => {
            const oid = e.target.value
            // 切组织后若岗位不在该组织下则清空
            const ps = t.posts.filter(p => p.orgId === oid)
            setDraft({ ...draft, orgId: oid, postId: ps.find(p => p.id === draft.postId)?.id ?? "" })
          }}>
            {t.orgs.map(o => <option key={o.id} value={o.id}>{o.name} · {o.type}</option>)}
          </Select>
        </Field>
        <Field label="岗位" required err={errs.post}>
          <Select err={!!errs.post} value={draft.postId} onChange={e => setDraft({ ...draft, postId: e.target.value })}>
            {t.posts.filter(p => p.orgId === draft.orgId).map(p => <option key={p.id} value={p.id}>{p.name} · {t.roles.find(r => r.id === p.roleId)?.name}</option>)}
          </Select>
        </Field>
        <Field label="状态">
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <Btn v={draft.status === "启用" ? "ok" : "ghost"} sm onClick={toggleStatus}>
              {draft.status === "启用" ? "启用" : "停用"}
            </Btn>
            {draft.status === "停用" && <Tag c="var(--muted-foreground)">停用状态下账号在列表不可领取</Tag>}
          </div>
        </Field>
      </div>
    </Drawer>
  )
}

/* ═════════════════════ 3. 派发规则 ═════════════════════ */

function DispatchSection() {
  const [tab, setTab] = useState("rule")
  return (
    <div>
      <PageHead title="派发规则" tabs={[
        { k: "rule", label: "规则" },
        { k: "dest", label: "去向" },
      ]} tab={tab} onTab={setTab} />
      {tab === "rule" && <RuleTable />}
      {tab === "dest" && <DestPanel />}
    </div>
  )
}

function RuleTable() {
  const { t, act } = useV20()
  const [open, setOpen] = useState<Rule | null>(null)

  /** 条件相同（source+event+area+path）视为重复 */
  const dupIds = useMemo(() => {
    const byKey = new Map<string, string[]>()
    for (const r of t.rules) {
      const key = `${r.source}||${eventLabel(r.event)}||${r.area}||${r.path}`
      const arr = byKey.get(key) ?? []; arr.push(r.id); byKey.set(key, arr)
    }
    const dup = new Set<string>()
    for (const [, arr] of byKey) if (arr.length > 1) arr.forEach(id => dup.add(id))
    return dup
  }, [t.rules])

  const cols = [
    { k: "source", label: "来源", w: 140 },
    { k: "event", label: "事件类型（小>大>类>不限）", w: 220 },
    { k: "area", label: "空间单元（具体>根>不限）", w: 200 },
    { k: "path", label: "办理路径", w: 100 },
    { k: "org", label: "组织", w: 160 },
  ]

  return (
    <Card>
      <SectionTitle extra={<Btn v="ghost" onClick={() => setOpen({ id: "", source: SOURCE_OPTIONS[0], event: { level: "all" }, area: t.meta.rootArea, path: "大循环", org: "manual" })}>+ 新建规则</Btn>}>规则</SectionTitle>
      <Table cols={cols} empty="暂无派发规则">
        {t.rules.map(r => {
          const dup = dupIds.has(r.id)
          return (
            <tr key={r.id} onClick={() => setOpen(r)} style={{ cursor: "pointer", background: dup ? "color-mix(in srgb, var(--status-invalid) 6%, transparent)" : "transparent" }}>
              <Td>{r.source}</Td>
              <Td>{fmtEventRef(r.event)}</Td>
              <Td>{r.area}</Td>
              <Td>{r.path}</Td>
              <Td>{r.org === "manual" ? <Tag c="var(--status-warning)">转人工</Tag> : t.orgs.find(o => o.id === r.org)?.name ?? r.org}</Td>
            </tr>
          )
        })}
      </Table>
      {dupIds.size > 0 && (
        <div style={{ marginTop: 10, padding: "10px 12px", borderRadius: 8, background: "color-mix(in srgb, var(--status-invalid) 10%, transparent)", color: "var(--status-invalid)", fontSize: 12 }}>
          ⚠ 检测到 {dupIds.size} 条规则条件重复（同来源 × 同事件 × 同空间 × 同路径），点击任一重复行编辑后删除冗余。
        </div>
      )}
      {open && <RuleDrawer rule={open} dupIds={dupIds} onClose={() => setOpen(null)} />}
    </Card>
  )
}

function RuleDrawer({ rule, dupIds, onClose }: { rule: Rule; dupIds: Set<string>; onClose: () => void }) {
  const { t, act } = useV20()
  const isEdit = !!rule.id
  const [draft, setDraft] = useState<Rule>(rule)
  const [eventLevel, setEventLevel] = useState<"all" | "minor" | "major" | "category" | "none">(() =>
    rule.event.level === "none" ? "none" : rule.event.level)
  const [eventValue, setEventValue] = useState<string>(() =>
    rule.event.level !== "none" && rule.event.level !== "all" ? (rule.event as any).value ?? "" : "")
  const [errs, setErrs] = useState<Record<string, string>>({})
  const events = uniqueValues(t)

  const save = () => {
    const errs: Record<string, string> = {}
    if (!draft.source.trim()) errs.source = "来源必填"
    const event: EventRef =
      eventLevel === "all" ? { level: "all" }
      : eventLevel === "none" ? { level: "none" }
      : (eventValue.trim() ? { level: eventLevel, value: eventValue.trim() } : { level: "all" })
    const area = draft.area || "不限"
    if (draft.org !== "manual" && !t.orgs.find(o => o.id === draft.org)) errs.org = "组织不存在"
    // 重复校验
    const others = t.rules.filter(r => r.id !== draft.id)
    const keyOf = (r: Rule) => `${r.source}||${eventLabel(r.event)}||${r.area}||${r.path}`
    const myKey = `${draft.source}||${eventLabel(event)}||${area}||${draft.path}`
    const collide = others.some(r => keyOf(r) === myKey)
    if (collide) errs.dup = "与已有规则条件完全相同，请调整事件/空间/路径任一维度"
    setErrs(errs)
    if (Object.keys(errs).length > 0) return
    if (isEdit) {
      act.editConfig(tt => { const r = tt.rules.find(x => x.id === rule.id); if (r) Object.assign(r, { source: draft.source, event, area, path: draft.path, org: draft.org }) })
    } else {
      act.editConfig(tt => { tt.rules.push({ id: nid("rl"), source: draft.source, event, area, path: draft.path, org: draft.org }) })
    }
    onClose()
  }

  const orgOptions: { id: string; name: string }[] = [
    { id: "manual", name: "转人工（受理岗）" },
    ...t.orgs.map(o => ({ id: o.id, name: `${o.name} · ${o.type}` })),
  ]

  return (
    <Drawer w={580} onClose={onClose} title={isEdit ? `规则 · ${rule.source}` : "新建派发规则"} footer={
      <>
        {isEdit && dupIds.has(rule.id) && <Btn v="danger" onClick={() => {
          act.editConfig(tt => { tt.rules = tt.rules.filter(x => x.id !== rule.id) }); onClose()
        }}>删除（重复）</Btn>}
        {isEdit && !dupIds.has(rule.id) && <Btn v="danger" onClick={() => {
          act.editConfig(tt => { tt.rules = tt.rules.filter(x => x.id !== rule.id) }); onClose()
        }}>删除</Btn>}
        <Btn onClick={onClose}>取消</Btn>
        <Btn v="primary" onClick={save}>保存</Btn>
      </>
    }>
      <div style={{ display: "grid", gap: 14 }}>
        <Field label="来源" required err={errs.source}>
          <Select err={!!errs.source} value={draft.source} onChange={e => setDraft({ ...draft, source: e.target.value })}>
            {SOURCE_OPTIONS.map(s => <option key={s} value={s}>{s}</option>)}
          </Select>
        </Field>
        <Field label="事件类型（小类 > 大类 > 分类 > 不限）">
          <div style={{ display: "grid", gridTemplateColumns: "140px 1fr", gap: 8 }}>
            <Select value={eventLevel} onChange={e => setEventLevel(e.target.value as any)}>
              <option value="all">不限</option>
              <option value="minor">小类</option>
              <option value="major">大类</option>
              <option value="category">分类</option>
            </Select>
            {eventLevel === "all" ? (
              <div style={{ padding: "8px 10px", fontSize: 13 }}>所有事件类型</div>
            ) : (
              <TextInput placeholder={eventLevel === "minor" ? "如：垃圾满溢" : eventLevel === "major" ? "如：占道经营" : "如：市容环境"} value={eventValue} onChange={e => setEventValue(e.target.value)} />
            )}
          </div>
        </Field>
        <Field label="空间单元（具体街道/片区 > 根区域 > 不限）">
          <Select value={draft.area} onChange={e => setDraft({ ...draft, area: e.target.value })}>
            <option value="不限">不限（任何空间都生效）</option>
            <option value={t.meta.rootArea}>{t.meta.rootArea}（根区域）</option>
            {Array.from(new Set([
              ...t.posts.flatMap(p => p.areas),
              ...t.orgs.filter(o => o.parentId !== null).map(o => o.name),
            ])).filter(x => x !== "不限" && x !== t.meta.rootArea).map(x => (
              <option key={x} value={x}>{x}</option>
            ))}
          </Select>
        </Field>
        <Field label="办理路径">
          <div style={{ display: "flex", gap: 8 }}>
            <Btn v={draft.path === "大循环" ? "primary" : "ghost"} onClick={() => setDraft({ ...draft, path: "大循环" })}>大循环</Btn>
            <Btn v={draft.path === "小循环" ? "primary" : "ghost"} onClick={() => setDraft({ ...draft, path: "小循环" })}>小循环</Btn>
          </div>
        </Field>
        <Field label="去向组织" required err={errs.org}>
          <Select err={!!errs.org} value={draft.org} onChange={e => setDraft({ ...draft, org: e.target.value })}>
            {orgOptions.map(o => <option key={o.id} value={o.id}>{o.name}</option>)}
          </Select>
        </Field>
        {errs.dup && <div style={{ padding: "8px 10px", border: "1px solid var(--status-invalid)", borderRadius: 8, color: "var(--status-invalid)", fontSize: 12 }}>{errs.dup}</div>}
        <div style={{ fontSize: 11, color: "var(--muted-foreground)" }}>提示：同一来源下，「事件更具体」且「空间更具体」的规则优先级更高；同优先级重复 → CONFLICT（转人工派发）。</div>
      </div>
    </Drawer>
  )
}

/* —— 去向（演算面板） —— */

function DestPanel() {
  const { t, act } = useV20()
  const [source, setSource] = useState<string>(SOURCE_OPTIONS[0])
  const [category, setCategory] = useState<string>(t.stds[0]?.category ?? "")
  const [major, setMajor] = useState<string>(t.stds[0]?.major ?? "")
  const [minor, setMinor] = useState<string>(t.stds[0]?.minor ?? "")
  const [area, setArea] = useState<string>(t.meta.rootArea)
  const [auditOpen, setAuditOpen] = useState(false)

  const categories = Array.from(new Set(t.stds.filter(s => s.status === "启用").map(s => s.category)))
  const majors = Array.from(new Set(t.stds.filter(s => s.status === "启用" && s.category === category).map(s => s.major)))
  const minors = Array.from(new Set(t.stds.filter(s => s.status === "启用" && s.major === major).map(s => s.minor)))

  const result = useMemo(() => {
    return matchDispatchRule(t, source, { category, major, minor }, area)
  }, [t, source, category, major, minor, area])

  const postInfo = result.postId
    ? (() => { const p = t.posts.find(x => x.id === result.postId); const org = p ? t.orgs.find(o => o.id === p.orgId) : undefined; const role = p ? t.roles.find(r => r.id === p.roleId) : undefined; return { p, org, role } })()
    : undefined

  const statusColor = result.status === "MATCHED" ? "var(--status-closed)"
    : result.status === "CONFLICT" ? "var(--status-warning)" : "var(--muted-foreground)"
  const statusText = result.status === "MATCHED" ? "已命中具体规则"
    : result.status === "CONFLICT" ? "规则冲突（多条同优先级）" : "未命中规则 · 走默认大循环"

  return (
    <div style={{ display: "grid", gap: 14 }}>
      <Card>
        <SectionTitle extra={<Btn v="ghost" onClick={() => setAuditOpen(true)}>配置完整性体检</Btn>}>去向演算（实时）</SectionTitle>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 12, marginBottom: 14 }}>
          <Field label="来源">
            <Select value={source} onChange={e => setSource(e.target.value)}>{SOURCE_OPTIONS.map(s => <option key={s} value={s}>{s}</option>)}</Select>
          </Field>
          <Field label="分类">
            <Select value={category} onChange={e => setCategory(e.target.value)}>{categories.map(c => <option key={c} value={c}>{c}</option>)}</Select>
          </Field>
          <Field label="大类">
            <Select value={major} onChange={e => setMajor(e.target.value)}>{majors.map(m => <option key={m} value={m}>{m}</option>)}</Select>
          </Field>
          <Field label="小类">
            <Select value={minor} onChange={e => setMinor(e.target.value)}>{minors.map(m => <option key={m} value={m}>{m}</option>)}</Select>
          </Field>
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(2, 1fr)", gap: 12 }}>
          <Field label="空间单元">
            <Select value={area} onChange={e => setArea(e.target.value)}>
              <option value="不限">不限</option>
              <option value={t.meta.rootArea}>{t.meta.rootArea}</option>
              {Array.from(new Set([
                ...t.posts.flatMap(p => p.areas),
                ...t.orgs.filter(o => o.parentId !== null).map(o => o.name),
              ])).filter(x => x !== "不限" && x !== t.meta.rootArea).map(x => (
                <option key={x} value={x}>{x}</option>
              ))}
            </Select>
          </Field>
        </div>
        <div style={{ marginTop: 14, padding: 14, borderRadius: 10, border: `1px solid ${statusColor}`, background: "color-mix(in srgb, " + statusColor + " 8%, transparent)" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 8 }}>
            <Tag c={statusColor}>{statusText}</Tag>
            <Tag>{result.path}</Tag>
            {result.ruleId && <span style={{ fontSize: 11, color: "var(--muted-foreground)" }}>ruleId = {result.ruleId}</span>}
          </div>
          <div style={{ fontSize: 12, color: "var(--muted-foreground)" }}>{result.ruleSummary}</div>
          <div style={{ marginTop: 10, display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 10 }}>
            <Field label="落到组织">
              <div style={{ padding: "8px 10px", fontSize: 13 }}>
                {result.org === "manual"
                  ? <Tag c="var(--status-warning)">转人工（受理岗）</Tag>
                  : t.orgs.find(o => o.id === result.org)?.name ?? result.org}
              </div>
            </Field>
            <Field label="落到岗位">
              <div style={{ padding: "8px 10px", fontSize: 13 }}>{postInfo?.p ? `${postInfo.p.name} · ${postInfo.role?.name ?? ""}` : result.post || "—"}</div>
            </Field>
            <Field label="命中组织下负责空间">
              <div style={{ padding: "8px 10px", fontSize: 13 }}>{postInfo?.p?.areas.join(" / ") || "—"}</div>
            </Field>
          </div>
        </div>
      </Card>
      {auditOpen && <DestAuditDrawer onClose={() => setAuditOpen(false)} />}
    </div>
  )
}

function DestAuditDrawer({ onClose }: { onClose: () => void }) {
  const { t } = useV20()
  const issues: { title: string; detail: string; severity: "warn" | "err" }[] = []

  if (t.rules.length === 0) issues.push({ severity: "err", title: "零规则", detail: "尚未配置任何派发规则，所有事件将走默认大循环（待人工派发）。" })
  if (t.stds.filter(s => s.status === "启用").length === 0) issues.push({ severity: "err", title: "零启用事件标准", detail: "派发规则的事件引用与 SLA 按事件类型匹配均无法生效。" })
  for (const p of t.posts) {
    const role = t.roles.find(r => r.id === p.roleId)
    if (!role) issues.push({ severity: "err", title: `岗位 ${p.name} 绑定了不存在的角色`, detail: `roleId=${p.roleId}` })
    else if (!role.actions.includes("dispose:execute")) issues.push({ severity: "warn", title: `岗位 ${p.name} 无处置认领权限`, detail: `角色 ${role.name} 缺少 dispose:execute，该岗位无法被派发` })
  }
  const manualMissing = t.rules.filter(r => r.org === "manual").length
  if (manualMissing === 0) issues.push({ severity: "warn", title: "转人工岗位缺失", detail: "建议至少存在一条转人工规则作为兜底。" })

  return (
    <Drawer w={560} onClose={onClose} title="配置完整性体检" footer={<Btn v="primary" onClick={onClose}>关闭</Btn>}>
      <div style={{ display: "grid", gap: 10 }}>
        {issues.length === 0 && <div style={{ color: "var(--status-closed)", padding: 18, borderRadius: 8, background: "color-mix(in srgb, var(--status-closed) 10%, transparent)", fontSize: 13 }}>所有检查通过 ✓</div>}
        {issues.map((x, i) => (
          <div key={i} style={{
            padding: 12, borderRadius: 8,
            border: `1px solid ${x.severity === "err" ? "var(--status-invalid)" : "var(--status-warning)"}`,
            background: `color-mix(in srgb, ${x.severity === "err" ? "var(--status-invalid)" : "var(--status-warning)"} 8%, transparent)`,
          }}>
            <div style={{ fontSize: 13, fontWeight: 700, display: "flex", gap: 8, alignItems: "center" }}>
              <Tag c={x.severity === "err" ? "var(--status-invalid)" : "var(--status-warning)"}>{x.severity === "err" ? "错误" : "警告"}</Tag>
              {x.title}
            </div>
            <div style={{ fontSize: 12, color: "var(--muted-foreground)", marginTop: 4 }}>{x.detail}</div>
          </div>
        ))}
      </div>
    </Drawer>
  )
}

/* ═════════════════════ 4. 办理时限 ═════════════════════ */

function SlaSection() {
  const [tab, setTab] = useState("sla")
  return (
    <div>
      <PageHead title="办理时限" tabs={[
        { k: "sla", label: "时限" },
        { k: "claim", label: "领取" },
      ]} tab={tab} onTab={setTab} />
      {tab === "sla" && <SlaTable />}
      {tab === "claim" && <ClaimPanel />}
    </div>
  )
}

function SlaTable() {
  const { t, act } = useV20()
  const [open, setOpen] = useState<SlaRow | null>(null)
  const events = uniqueValues(t)

  const cols = [
    { k: "events", label: "事件类型（多选，越具体越优先）", w: 260 },
    { k: "disposal", label: "处置时限（小时）", w: 140 },
    { k: "check", label: "核查时限（小时）", w: 140 },
  ]

  return (
    <div>
      <Card>
        <SectionTitle extra={<Btn v="ghost" onClick={() => setOpen({ id: "", events: [], disposal: "", check: "" })}>+ 新建时限</Btn>}>时限（处置 / 核查至少填一项）</SectionTitle>
        <Table cols={cols} empty="暂无时限配置">
          {t.slas.map(s => (
            <tr key={s.id} onClick={() => setOpen(s)} style={{ cursor: "pointer" }}>
              <Td>{s.events.length === 0 ? <Tag c="var(--muted-foreground)">兜底（全量识别优先链最后）</Tag> : s.events.map(fmtEventRef).join(" / ")}</Td>
              <Td>{s.disposal || <span style={{ color: "var(--muted-foreground)" }}>未填</span>}</Td>
              <Td>{s.check || <span style={{ color: "var(--muted-foreground)" }}>未填</span>}</Td>
            </tr>
          ))}
        </Table>
      </Card>
      {open && <SlaDrawer row={open} onClose={() => setOpen(null)} />}
    </div>
  )
}

function SlaDrawer({ row, onClose }: { row: SlaRow; onClose: () => void }) {
  const { t, act } = useV20()
  const isEdit = !!row.id
  const [draft, setDraft] = useState<SlaRow>(row)
  const [errs, setErrs] = useState<Record<string, string>>({})
  const events = uniqueValues(t)

  const toggleEvent = (minor: string) => {
    const has = draft.events.some(e => e.level === "minor" && e.value === minor)
    const next: EventRef[] = has
      ? draft.events.filter(e => !(e.level === "minor" && e.value === minor))
      : [...draft.events, { level: "minor" as const, value: minor }]
    setDraft({ ...draft, events: next })
  }

  const save = () => {
    const errs: Record<string, string> = {}
    if (!draft.disposal.trim() && !draft.check.trim()) errs.any = "处置 / 核查至少填一项"
    if (draft.disposal.trim() && isNaN(Number(draft.disposal))) errs.disposal = "必须是数字"
    if (draft.check.trim() && isNaN(Number(draft.check))) errs.check = "必须是数字"
    setErrs(errs)
    if (Object.keys(errs).length > 0) return
    if (isEdit) {
      act.editConfig(tt => { const r = tt.slas.find(x => x.id === row.id); if (r) Object.assign(r, draft) })
    } else {
      act.editConfig(tt => { tt.slas.push({ ...draft, id: nid("sl") }) })
    }
    onClose()
  }

  return (
    <Drawer w={560} onClose={onClose} title={isEdit ? "编辑时限" : "新建时限"} footer={
      <>
        {isEdit && <Btn v="danger" onClick={() => {
          act.editConfig(tt => { tt.slas = tt.slas.filter(x => x.id !== row.id) }); onClose()
        }}>删除</Btn>}
        <Btn onClick={onClose}>取消</Btn>
        <Btn v="primary" onClick={save}>保存</Btn>
      </>
    }>
      <div style={{ display: "grid", gap: 16 }}>
        <div>
          <SectionTitle>适用事件类型（多选；未选则为兜底）</SectionTitle>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 6, maxHeight: 240, overflow: "auto" }}>
            {events.map(ev => {
              const checked = draft.events.some(e => e.level === "minor" && e.value === ev)
              return (
                <label key={ev} style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 13, padding: "4px 6px", border: "1px solid var(--border)", borderRadius: 6, cursor: "pointer", background: checked ? "color-mix(in srgb, var(--primary) 8%, var(--card-solid))" : "var(--card-solid)" }}>
                  <input type="checkbox" checked={checked} onChange={() => toggleEvent(ev)} />
                  <span>{ev}</span>
                </label>
              )
            })}
            {events.length === 0 && <div style={{ color: "var(--muted-foreground)", fontSize: 12 }}>暂无可选事件（请先在事件标准中启用）</div>}
          </div>
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(2, 1fr)", gap: 14 }}>
          <Field label="处置时限（小时）" hint="可留空" err={errs.disposal ?? errs.any}>
            <TextInput err={!!errs.disposal || !!errs.any} value={draft.disposal} onChange={e => setDraft({ ...draft, disposal: e.target.value })} />
          </Field>
          <Field label="核查时限（小时）" hint="可留空">
            <TextInput value={draft.check} onChange={e => setDraft({ ...draft, check: e.target.value })} />
          </Field>
        </div>
      </div>
    </Drawer>
  )
}

function ClaimPanel() {
  const { t, act } = useV20()
  const rows: ClaimRow[] = t.claims.length ? t.claims : [
    { id: "accept", todo: "待受理每次领取上限（件）", count: 5 },
    { id: "check", todo: "待核查每次领取上限（件）", count: 4 },
  ]
  const [drafts, setDrafts] = useState<Record<string, { todo: string; count: number }>>(
    Object.fromEntries(rows.map(r => [r.id, { todo: r.todo, count: r.count }]))
  )

  const saveAll = () => {
    act.editConfig(tt => {
      tt.claims = Object.entries(drafts).map(([id, v]) => ({ id: id as ClaimRow["id"], todo: v.todo, count: v.count }))
    })
  }

  return (
    <Card>
      <SectionTitle extra={<Btn v="primary" onClick={saveAll}>保存领取上限</Btn>}>领取（固定两行）</SectionTitle>
      <div style={{ display: "grid", gap: 12 }}>
        {rows.map(r => (
          <div key={r.id} style={{ display: "grid", gridTemplateColumns: "1fr 180px", gap: 12, alignItems: "end", padding: 12, border: "1px solid var(--border)", borderRadius: 8 }}>
            <Field label="说明">
              <TextInput value={drafts[r.id]?.todo ?? r.todo} onChange={e => setDrafts({ ...drafts, [r.id]: { ...(drafts[r.id] ?? { todo: r.todo, count: r.count }), todo: e.target.value } })} />
            </Field>
            <Field label="上限（件）" required>
              <input type="number" min={1} value={drafts[r.id]?.count ?? r.count}
                style={inputStyle(false)}
                onChange={e => setDrafts({ ...drafts, [r.id]: { ...(drafts[r.id] ?? { todo: r.todo, count: r.count }), count: Math.max(1, Number(e.target.value) || 1) } })} />
            </Field>
          </div>
        ))}
      </div>
    </Card>
  )
}

/* ═════════════════════ 5. 事件标准 ═════════════════════ */

function StdSection() {
  const { t, act } = useV20()
  const [open, setOpen] = useState<StdRow | null>(null)

  const cols = [
    { k: "category", label: "分类", w: 140 },
    { k: "major", label: "大类", w: 140 },
    { k: "minor", label: "小类", w: 140 },
    { k: "criteria", label: "立案标准", w: 260 },
    { k: "materials", label: "办理材料", w: 200 },
    { k: "status", label: "状态（停用后派发与 SLA 引用置灰）", w: 200 },
  ]

  return (
    <Card>
      <SectionTitle extra={<Btn v="ghost" onClick={() => setOpen({ id: "", category: "", major: "", minor: "", criteria: "", materials: "", status: "启用" })}>+ 新建事件标准</Btn>}>事件标准</SectionTitle>
      <Table cols={cols} empty="暂无事件标准">
        {t.stds.map(s => (
          <tr key={s.id} onClick={() => setOpen(s)} style={{ cursor: "pointer", background: s.status !== "启用" ? "color-mix(in srgb, var(--muted-foreground) 8%, transparent)" : "transparent", opacity: s.status !== "启用" ? 0.72 : 1 }}>
            <Td>{s.category}</Td>
            <Td>{s.major}</Td>
            <Td>{s.minor}</Td>
            <Td>{s.criteria}</Td>
            <Td>{s.materials}</Td>
            <Td>{s.status === "启用" ? <Tag c="var(--status-closed)">启用</Tag> : <Tag c="var(--muted-foreground)">停用（置灰引用）</Tag>}</Td>
          </tr>
        ))}
      </Table>
      {open && <StdDrawer std={open} onClose={() => setOpen(null)} />}
    </Card>
  )
}

function StdDrawer({ std, onClose }: { std: StdRow; onClose: () => void }) {
  const { t, act } = useV20()
  const isEdit = !!std.id
  const [draft, setDraft] = useState<StdRow>(std)
  const [errs, setErrs] = useState<Record<string, string>>({})

  const save = () => {
    const errs: Record<string, string> = {}
    if (!draft.category.trim()) errs.category = "分类必填"
    if (!draft.major.trim()) errs.major = "大类必填"
    if (!draft.minor.trim()) errs.minor = "小类必填"
    setErrs(errs)
    if (Object.keys(errs).length > 0) return
    if (isEdit) {
      act.editConfig(tt => { const s = tt.stds.find(x => x.id === std.id); if (s) Object.assign(s, draft) })
    } else {
      act.editConfig(tt => { tt.stds.push({ ...draft, id: nid("std") }) })
    }
    onClose()
  }

  const usedInRule = t.rules.some(r =>
    (r.event.level === "minor" && r.event.value === draft.minor)
    || (r.event.level === "major" && r.event.value === draft.major)
    || (r.event.level === "category" && r.event.value === draft.category)
  )
  const usedInSla = t.slas.some(s =>
    s.events.some(e =>
      (e.level === "minor" && e.value === draft.minor)
      || (e.level === "major" && e.value === draft.major)
      || (e.level === "category" && e.value === draft.category)
    )
  )

  return (
    <Drawer w={620} onClose={onClose} title={isEdit ? `事件标准 · ${std.minor}` : "新建事件标准"} footer={
      <>
        {isEdit && <Btn v="danger" onClick={() => {
          act.editConfig(tt => { tt.stds = tt.stds.filter(x => x.id !== std.id) }); onClose()
        }} disabled={usedInRule || usedInSla} title={usedInRule || usedInSla ? "被派发规则或 SLA 引用，禁止删除。可先停用。" : ""}>删除</Btn>}
        <Btn onClick={onClose}>取消</Btn>
        <Btn v="primary" onClick={save}>保存</Btn>
      </>
    }>
      <div style={{ display: "grid", gap: 14 }}>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 12 }}>
          <Field label="分类" required err={errs.category}>
            <TextInput err={!!errs.category} value={draft.category} onChange={e => setDraft({ ...draft, category: e.target.value })} />
          </Field>
          <Field label="大类" required err={errs.major}>
            <TextInput err={!!errs.major} value={draft.major} onChange={e => setDraft({ ...draft, major: e.target.value })} />
          </Field>
          <Field label="小类" required err={errs.minor}>
            <TextInput err={!!errs.minor} value={draft.minor} onChange={e => setDraft({ ...draft, minor: e.target.value })} />
          </Field>
        </div>
        <Field label="立案标准">
          <TextArea rows={3} value={draft.criteria} onChange={e => setDraft({ ...draft, criteria: e.target.value })} />
        </Field>
        <Field label="办理材料">
          <TextArea rows={2} value={draft.materials} onChange={e => setDraft({ ...draft, materials: e.target.value })} />
        </Field>
        <Field label="状态">
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <Btn v={draft.status === "启用" ? "ok" : "ghost"} sm onClick={() => setDraft({ ...draft, status: "启用" })}>启用</Btn>
            <Btn v={draft.status === "停用" ? "warn" : "ghost"} sm onClick={() => setDraft({ ...draft, status: "停用" })}>停用</Btn>
            {draft.status !== "启用" && <Tag c="var(--muted-foreground)">停用后派发规则与 SLA 引用自动置灰不生效</Tag>}
          </div>
        </Field>
        {(usedInRule || usedInSla) && (
          <div style={{ padding: "8px 10px", borderRadius: 8, border: "1px solid var(--border)", background: "var(--background-soft)", fontSize: 12 }}>
            {usedInRule && <div>被派发规则引用 → 停用后该引用自动置灰（不改规则本身）</div>}
            {usedInSla && <div>被 SLA 时限引用 → 停用后该引用自动置灰</div>}
          </div>
        )}
      </div>
    </Drawer>
  )
}

/* ═════════════════════ 默认导出：V20Config ═════════════════════ */

export default function V20Config() {
  const { s, t } = useV20()
  const [menu, setMenu] = useState<string>("org")

  const isSuperAdmin = s.currentTenantId === "seetime"

  if (isSuperAdmin) {
    return <SuperAdminCustomers />
  }

  const menus = [
    { k: "org", label: "组织机构" },
    { k: "dispatch", label: "派发规则" },
    { k: "sla", label: "办理时限" },
    { k: "std", label: "事件标准" },
  ] as const

  const menuBtn = (active: boolean): React.CSSProperties => ({
    padding: "10px 14px", borderRadius: 8, cursor: "pointer", userSelect: "none", fontSize: 14, fontWeight: 600,
    background: active ? "var(--primary)" : "transparent",
    color: active ? "var(--primary-foreground)" : "var(--muted-foreground)",
    border: `1px solid ${active ? "var(--primary)" : "transparent"}`,
  })

  return (
    <div style={{ display: "grid", gridTemplateColumns: "200px 1fr", gap: 14 }}>
      <Card style={{ padding: 12, height: "fit-content", position: "sticky", top: 12 }}>
        <div style={{ fontSize: 12, fontWeight: 700, color: "var(--muted-foreground)", marginBottom: 8, paddingLeft: 4 }}>治理配置</div>
        <div style={{ display: "grid", gap: 4 }}>
          {menus.map(m => (
            <div key={m.k} onClick={() => setMenu(m.k)} style={menuBtn(menu === m.k)}>{m.label}</div>
          ))}
        </div>
        <div style={{ marginTop: 16, paddingTop: 12, borderTop: "1px solid var(--border)", fontSize: 11, color: "var(--muted-foreground)" }}>
          <div>当前租户</div>
          <div style={{ fontSize: 12, color: "var(--foreground)", fontWeight: 600, marginTop: 2 }}>{t.meta.name}</div>
          <div>{templateLabel(t.meta.template)}</div>
        </div>
      </Card>
      <div>
        {menu === "org" && <OrgSection />}
        {menu === "dispatch" && <DispatchSection />}
        {menu === "sla" && <SlaSection />}
        {menu === "std" && <StdSection />}
      </div>
    </div>
  )
}

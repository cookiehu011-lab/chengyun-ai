// V2.0 三租户种子数据：东城城指（城市治理·含网格地图）/ 九华山景区（智慧景区·无网格通用地图）/ 江宁政数局（轻量直派·无网格通用地图）
import type {
  V20State, TenantState, CaseRec, ClueRec, SourceRec, SlaSegment, TraceEntry, TenantTemplate,
  OrgNode, RoleDef, Post, Account, Rule, SlaRow, ClaimRow, StdRow, CustomerRec, AppModuleId, StatTabId,
} from "./types"
import { appendDchAdd01 } from "./data/dchAdd01"

const H = 3600_000
const now = () => Date.now()
const hAgo = (n: number) => now() - n * H

/** 事件图（public/event-images 静态样图，经 assetUrl 拼子路径） */
const img = (n: string) => `/event-images/${n}.png`
export const SAMPLE_IMGS = [
  img("trash-before"), img("trash-during"), img("trash-after"),
  img("stall-before"), img("stall-during"), img("stall-after"), img("stall-after2"),
  img("work-before"), img("work-during"), img("work-after"), img("work-after2"),
  img("bike-before"), img("bike-during"), img("bike-after"),
  img("furniture-before"), img("furniture-during"), img("furniture-after"),
  img("nonmotor-before"), img("nonmotor-during"), img("nonmotor-after"),
]

let uid = 0
const nid = (p: string) => `${p}-${++uid}`
const trace = (at: number, actorId: string, actorName: string, action: string, detail?: string): TraceEntry => ({
  id: nid("tr"), at, actorId, actorName, action, detail,
})
const seg = (kind: "处置" | "核查", label: string, start: number, end: number | null, pausedBy?: SlaSegment["pausedBy"]): SlaSegment => ({
  id: nid("seg"), kind, label, start, end, pausedBy,
})
const src = (source: SourceRec["source"], sourceNo: string, imgs: string[], at: number, reporter?: string, desc?: string): SourceRec => ({
  source, sourceNo, imgs, at, reporter, desc,
})

/* ═════════════════════ 通用角色集（双端菜单 + 原子动作正交模型） ═════════════════════ */

const M = {
  dash: "dashboard", rt: "realtime", arch: "archive", stat: "statistics", wb: "workbench", cfg: "config",
} as const

const APP_MGR: AppModuleId[] = ["app_home", "app_warn", "app_chat", "app_stats"]
const APP_TASK_ONLY: AppModuleId[] = ["app_overview", "app_task"]
const ALL_STAT_TABS: StatTabId[] = ["overview", "events", "process", "quality"]
const ALL_CFG_PAGES: string[] = ["org", "role", "account", "workflow", "events", "claim"]

function baseRoles(): RoleDef[] {
  return [
    {
      id: "r-acceptor", name: "区受理人", desc: "中心坐席：向 Agent 认领待受理件，核定立案信息并派发责任单位",
      menus: [M.rt, M.arch], liveTabs: ["accept"], statTabs: [], appModules: APP_MGR, configPages: [],
      actions: ["accept:dispatch", "accept:void_apply", "app:event_view"],
    },
    {
      id: "r-duty", name: "区值班长", desc: "中心值班主管：复核疑难受理工单、审批作废申请",
      menus: [M.dash, M.rt, M.arch, M.stat], liveTabs: ["accept", "voidreview"], statTabs: [...ALL_STAT_TABS], appModules: APP_MGR, configPages: [],
      actions: ["accept:dispatch", "accept:review", "verify:approve_void", "app:event_view"],
    },
    {
      id: "r-clue", name: "区有效审核人", desc: "中心坐席：审核全量识别线索有效性",
      menus: [M.rt, M.arch], liveTabs: ["recognition"], statTabs: [], appModules: APP_MGR, configPages: [],
      actions: ["clue:audit", "app:event_view"],
    },
    {
      id: "r-unit", name: "单位一线处置人", desc: "街道/部门外勤网格员：App 端现场拍照处置反馈，Web 端支持退回/报作废",
      menus: [M.rt], liveTabs: ["dispose"], statTabs: [], appModules: APP_TASK_ONLY, configPages: [],
      actions: ["dispose:execute", "app:dispose_supplement", "app:dispose_void_apply", "dispose:return_accept", "dispose:void_apply"],
    },
    {
      id: "r-unit-c", name: "社区一线处置人", desc: "社区外勤处置人员：App 端现场拍照处置反馈",
      menus: [M.rt], liveTabs: ["dispose"], statTabs: [], appModules: APP_TASK_ONLY, configPages: [],
      actions: ["dispose:execute", "app:dispose_supplement", "dispose:return_accept"],
    },
    {
      id: "r-leader", name: "街道负责人", desc: "街道综合主管：Web 端统筹在途调度与自核/属地闭环审核，App 端 5 Tab 看态势、查事件与掌上派发",
      menus: [M.dash, M.rt, M.arch, M.stat, M.wb], liveTabs: ["dispose", "verify"], statTabs: [...ALL_STAT_TABS], appModules: APP_MGR, configPages: [],
      actions: ["dispose:return_accept", "dispose:void_apply", "dispose:escalate", "verify:self_check", "verify:apply_close", "verify:supplement", "verify:local_close", "app:event_view", "app:warn_dispatch"],
    },
    {
      id: "r-final", name: "区终审审核人", desc: "中心核查坐席：向 Agent 认领待核查/待作废件，比对多源影像终审裁定",
      menus: [M.rt, M.arch, M.stat], liveTabs: ["verify", "voidreview"], statTabs: ["process", "quality"], appModules: APP_MGR, configPages: [],
      actions: ["verify:approve_close", "verify:approve_void", "app:event_view"],
    },
    {
      id: "r-field", name: "外场核查员", desc: "独立督察外勤：App 端外场核查上报及巡查快速上报",
      menus: [M.rt, M.arch], liveTabs: ["verify"], statTabs: [], appModules: APP_TASK_ONLY, configPages: [],
      actions: ["app:report", "verify:field_feedback"],
    },
    {
      id: "r-admin", name: "客户管理员", desc: "租户治理管理员：管理全量菜单、治理配置与态势督导（不直接参与办案闭环）",
      menus: [M.dash, M.rt, M.arch, M.stat, M.wb, M.cfg], liveTabs: ["recognition", "accept", "dispose", "verify", "voidreview"], statTabs: [...ALL_STAT_TABS], appModules: APP_MGR,
      configPages: [...ALL_CFG_PAGES], actions: ["app:event_view"],
    },
  ]
}

/** 全平台统一「大类 + 小类」两级事件标准（category 同步填充 major 保兼容） */
function stdRows(rows: [string, string, string, string][]): StdRow[] {
  return rows.map(([major, minor, criteria, materials]) => ({
    id: nid("std"), category: major, major, minor, criteria, materials, status: "启用" as const,
  }))
}

/* ═════════════════════ 1. 东城区城市管理指挥中心 ═════════════════════ */

export function seedDC(): TenantState {
  const roles = baseRoles()
  const orgs: OrgNode[] = [
    { id: "o-root", name: "东城区城市管理指挥中心", type: "区", parentId: null },
    { id: "o-accept", name: "区中心受理科", type: "科室", parentId: "o-root" },
    { id: "o-yw", name: "永外街道", type: "街道", parentId: "o-root" },
    { id: "o-dhs", name: "东花市街道", type: "街道", parentId: "o-root" },
    { id: "o-dhm", name: "东华门街道", type: "街道", parentId: "o-root" },
    { id: "o-bxq", name: "北新桥街道", type: "街道", parentId: "o-root" },
    { id: "o-hw", name: "区环卫中心", type: "委办局", parentId: "o-root" },
    { id: "o-cgw", name: "区城管委", type: "委办局", parentId: "o-root" },
    { id: "o-yl", name: "区园林绿化局", type: "委办局", parentId: "o-root" },
    { id: "o-dxs", name: "东晓市社区", type: "社区", parentId: "o-yw" },
  ]
  const posts: Post[] = [
    { id: "p-acc", name: "受理岗", orgId: "o-accept", roleId: "r-acceptor", events: [{ level: "all" }], areas: ["东城区"] },
    { id: "p-duty", name: "值班长岗", orgId: "o-accept", roleId: "r-duty", events: [{ level: "all" }], areas: ["东城区"] },
    { id: "p-clue", name: "有效审核岗", orgId: "o-accept", roleId: "r-clue", events: [{ level: "all" }], areas: ["东城区"] },
    { id: "p-yw", name: "街道处置岗", orgId: "o-yw", roleId: "r-unit", events: [{ level: "all" }], areas: ["永外街道"] },
    { id: "p-dhs", name: "街道处置岗", orgId: "o-dhs", roleId: "r-unit", events: [{ level: "all" }], areas: ["东花市街道"] },
    { id: "p-hw", name: "环卫清运岗", orgId: "o-hw", roleId: "r-unit", events: [{ level: "major", value: "市容环境" }], areas: ["东城区"] },
    { id: "p-dxs", name: "社区处置岗", orgId: "o-dxs", roleId: "r-unit-c", events: [{ level: "all" }], areas: ["永外街道"] },
    { id: "p-yw-l", name: "街道审核岗", orgId: "o-yw", roleId: "r-leader", events: [{ level: "all" }], areas: ["永外街道"] },
    { id: "p-fin", name: "结案终审岗", orgId: "o-accept", roleId: "r-final", events: [{ level: "all" }], areas: ["东城区"] },
    { id: "p-fld", name: "外场核查岗", orgId: "o-accept", roleId: "r-field", events: [{ level: "all" }], areas: ["东城区"] },
    { id: "p-adm", name: "客户管理岗", orgId: "o-root", roleId: "r-admin", events: [{ level: "all" }], areas: ["东城区"] },
  ]
  const accounts: Account[] = [
    { id: "u-zhaomin", name: "赵敏", phone: "13801000001", orgId: "o-accept", postId: "p-acc", status: "启用" },
    { id: "u-zhouning", name: "周宁", phone: "13801000002", orgId: "o-accept", postId: "p-duty", status: "启用" },
    { id: "u-sunyue", name: "孙悦", phone: "13801000003", orgId: "o-accept", postId: "p-clue", status: "启用" },
    { id: "u-wanglei", name: "王磊", phone: "13801000004", orgId: "o-yw", postId: "p-yw", status: "启用" },
    { id: "u-chenjing", name: "陈静", phone: "13801000005", orgId: "o-yw", postId: "p-yw-l", status: "启用" },
    { id: "u-chenchen", name: "陈晨", phone: "13801000006", orgId: "o-dxs", postId: "p-dxs", status: "启用" },
    { id: "u-liuyang", name: "刘洋", phone: "13801000010", orgId: "o-dhs", postId: "p-dhs", status: "启用" },
    { id: "u-linfeng", name: "林峰", phone: "13801000007", orgId: "o-accept", postId: "p-fin", status: "启用" },
    { id: "u-lichao", name: "李超", phone: "13801000008", orgId: "o-accept", postId: "p-fld", status: "启用" },
    { id: "u-wangqian", name: "王倩", phone: "13801000009", orgId: "o-root", postId: "p-adm", status: "启用" },
    { id: "u-zhangqiang", name: "张强", phone: "13801000011", orgId: "o-hw", roleId: "r-unit", status: "启用" },
  ]
  // 默认基线全部收敛至事件办理规则（stds），例外规则表（rules）默认 0 条，供阶段二按重点区域/来源按需添加覆盖
  const rules: Rule[] = []
  const slas: SlaRow[] = [
    { id: "sl-1", events: [{ level: "minor", value: "垃圾满溢" }, { level: "minor", value: "生活垃圾" }], disposal: "4", check: "2" },
    { id: "sl-2", events: [{ level: "minor", value: "店外经营" }, { level: "minor", value: "流动摊贩" }, { level: "minor", value: "共享单车占道" }], disposal: "4", check: "2" },
    { id: "sl-3", events: [{ level: "minor", value: "消防通道堵塞" }], disposal: "2", check: "1" },
    { id: "sl-4", events: [{ level: "minor", value: "机动车乱停放" }, { level: "minor", value: "废弃家具设备" }], disposal: "24", check: "8" },
    { id: "sl-5", events: [{ level: "minor", value: "绿地脏乱" }], disposal: "8", check: "" },
  ]
  const claims: ClaimRow[] = [
    { id: "accept", todo: "待受理（立案派发池）", roleHint: "受理立案与派发角色", count: 5, reclaimMinutes: 30, autoReclaim: true },
    { id: "check", todo: "待核查（结案终审池）", roleHint: "上级审核结案角色", count: 5, reclaimMinutes: 45, autoReclaim: true },
    { id: "void", todo: "待作废审核（作废裁定池）", roleHint: "上级审核作废角色", count: 3, reclaimMinutes: 60, autoReclaim: true },
  ]
  const stds: StdRow[] = stdRows([
    ["市容环境", "垃圾满溢", "桶站垃圾满溢外溢超过桶容量 1/3，或散落地面超过 2㎡", "清运前、清运后同角度照片"],
    ["市容环境", "生活垃圾", "道路、胡同及公共区域散落袋装或暴露生活垃圾", "清理前、清理后同角度照片"],
    ["市容环境", "绿地脏乱", "绿地内垃圾滞留、暴露渣土未及时清理", "清理前、清理后现场照片"],
    ["市容环境", "废弃家具设备", "公共空间违规弃置大件旧家具、床垫或废弃设备", "清运前、清运后同角度照片"],
    ["街面秩序", "店外经营", "沿街商铺超出门前经营线摆放商品或经营设施", "整改前、整改后同角度照片"],
    ["街面秩序", "流动摊贩", "占用城市道路、广场等公共空间无照流动经营", "劝离前、劝离后现场照片"],
    ["街面秩序", "共享单车占道", "共享单车无序淤积占用盲道、人行道或路口通道", "规整清运前后对比照片"],
    ["道路与安全", "消防通道堵塞", "消防通道、疏散通道被车辆或杂物完全阻断", "清理前、清理后现场照片"],
    ["道路与安全", "机动车乱停放", "机动车未按规定停放，占压人行道或消防通道", "违停取证照、整改后照片"],
  ]).map((s) => ({
    ...s,
    defaultOrgSpec: s.minor === "废弃家具设备" ? "o-hw" : "auto_spatial",
    defaultPath: s.minor === "消防通道堵塞" || s.minor === "机动车乱停放" || s.minor === "废弃家具设备" ? "大循环" : "小循环",
  }))

  /* —— 预置演示案件：公共池默认在 Agent 待分配池中，坐席点击「向 Agent 认领」后进个人列表 —— */
  const cases: CaseRec[] = []
  const mk = mkCase

  // DC-2026-8001 待受理池（Agent 已预填永外街道 + 严重等级，疑似同案 8009）
  {
    const t = hAgo(1.2)
    cases.push(mk({
      id: "DC-2026-8001",
      sources: [
        src("消防上报", "SRC-F071", [img("work-before"), img("work-during")], hAgo(1.3), "区消防支队推送", "沙子口路甲 8 号院消防通道被社会车辆完全阻断"),
      ],
      source: "消防上报", type: { category: "道路与安全", major: "道路与安全", minor: "消防通道堵塞" },
      level: "严重", locationDesc: "沙子口路甲 8 号院西门消防通道", spatialUnit: "永外街道", gridName: "永外-01网格", path: "大循环",
      status: "PENDING_ACCEPT", subStage: "ACCEPT_HANDLING", acceptorId: "u-zhaomin", acceptClaimedAt: Date.now(), createdAt: t,
      ruleNote: "命中规则：消防上报 × 全部事件 × 不限 → 默认责任单位：永外街道",
      suspectIds: ["DC-2026-8009"],
      sla: [seg("处置", "处置轮次1", t, null)],
      timeline: [
        trace(t, "sys", "消防系统", "案件接入 Agent 待受理池", "消防上报 SRC-F071 · Agent 完成空间落格与同案初筛"),
      ],
    }))
  }
  // DC-2026-8009 待受理池 · 群众上报（与 8001 同点位，供合案演示）
  {
    const t = hAgo(0.5)
    cases.push(mk({
      id: "DC-2026-8009",
      sources: [
        src("群众上报", "SRC-M093", [img("work-after2")], t, "市民 138****2211", "沙子口路甲 8 号院门口通道堆满杂物，消防车进不来"),
      ],
      source: "群众上报", type: { category: "道路与安全", major: "道路与安全", minor: "消防通道堵塞" },
      level: "较重", locationDesc: "沙子口路甲 8 号院门口通道", spatialUnit: "永外街道", gridName: "永外-01网格", path: "大循环",
      status: "PENDING_ACCEPT", subStage: "ACCEPT_POOL", createdAt: t,
      ruleNote: "命中规则：群众上报 × 全部事件 × 永外街道 → 默认责任单位：永外街道",
      suspectIds: ["DC-2026-8001"],
      sla: [seg("处置", "处置轮次1", t, null)],
      timeline: [trace(t, "sys", "市民热线", "案件接入 Agent 待受理池", "群众上报 SRC-M093")],
    }))
  }
  // DC-2026-8002 待受理池（相机识别，超时风险演示）
  {
    const t = hAgo(9)
    cases.push(mk({
      id: "DC-2026-8002", sources: [src("摄像头识别", "SRC-A337", [img("trash-before"), img("trash-during")], t)],
      source: "摄像头识别", type: { category: "市容环境", major: "市容环境", minor: "垃圾满溢" },
      level: "一般", locationDesc: "永外大街 42 号路边垃圾桶站", spatialUnit: "永外街道", gridName: "永外-02网格", path: "大循环",
      status: "PENDING_ACCEPT", subStage: "ACCEPT_POOL", createdAt: t,
      camera: "永外大街-东-03 相机",
      ruleNote: "命中规则：摄像头识别 × 垃圾满溢 × 永外街道 → 默认责任单位：永外街道",
      sla: [seg("处置", "处置轮次1", t, null)],
      timeline: [trace(t, "sys", "AI 相机", "识别上报入池", "垃圾满溢置信度 96%")],
    }))
  }
  // DC-2026-8006 待受理池 · 专项点位来源
  {
    const t = hAgo(2.2)
    cases.push(mk({
      id: "DC-2026-8006",
      sources: [
        src("专项点位", "SRC-Z205", [img("trash-before")], t, "专项检查组", "桶前值守专项检查到点核查：桶站满溢、散落垃圾未及时清理"),
      ],
      source: "专项点位", type: { category: "市容环境", major: "市容环境", minor: "垃圾满溢" },
      level: "一般", locationDesc: "安乐林路 12 号院桶站（专项点位）", spatialUnit: "永外街道", gridName: "永外-03网格", path: "大循环",
      status: "PENDING_ACCEPT", subStage: "ACCEPT_POOL", createdAt: t,
      specialTask: {
        name: "桶前值守专项检查",
        points: "安乐林路 12 号院桶站",
        scope: "检查桶站满溢、散落垃圾、桶身脏污与值守人员在位情况；问题点位须到点核查并回传现场照片",
      },
      ruleNote: "专项任务接入：桶前值守专项检查 · 指定点位 → 永外街道",
      sla: [seg("处置", "处置轮次1", t, null)],
      timeline: [trace(t, "sys", "专项任务", "案件接入 Agent 待受理池", "桶前值守专项检查 · SRC-Z205")],
    }))
  }
  // DC-2026-8003 ② 待 App 认领处置（永外街道处置岗）
  {
    const t = hAgo(6)
    cases.push(mk({
      id: "DC-2026-8003", sources: [src("摄像头识别", "SRC-A341", [img("stall-before"), img("stall-during")], t)],
      source: "摄像头识别", type: { category: "街面秩序", major: "街面秩序", minor: "店外经营" },
      level: "一般", locationDesc: "永外大街 101 号果蔬店门前", spatialUnit: "永外街道", gridName: "永外-01网格", path: "大循环",
      status: "PENDING_DISPOSE", subStage: "DISPOSE_WAIT_CLAIM", createdAt: t,
      acceptorId: "u-zhaomin", orgId: "o-yw", postId: "p-yw",
      camera: "永外大街-西-11 相机",
      sla: [seg("处置", "处置轮次1", hAgo(5.5), null)],
      timeline: [
        trace(t, "sys", "AI 相机", "识别上报", ""),
        trace(hAgo(5.5), "u-zhaomin", "赵敏", "受理派发", "按规则派发至 永外街道 · 街道处置岗"),
      ],
    }))
  }
  // DC-2026-8015 ③ 处置中（永外街道·王磊已认领，供治理 App 一键演示现场处置反馈）
  {
    const t = hAgo(2.4)
    cases.push(mk({
      id: "DC-2026-8015", sources: [src("摄像头识别", "SRC-A355", [img("stall-before"), img("stall-during")], t)],
      source: "摄像头识别", type: { category: "街面秩序", major: "街面秩序", minor: "流动摊贩" },
      level: "一般", locationDesc: "宝钞胡同与沙子口路交叉口西侧", spatialUnit: "永外街道", gridName: "永外-02网格", path: "大循环",
      status: "PENDING_DISPOSE", subStage: "DISPOSE_DOING", createdAt: t,
      acceptorId: "u-zhaomin", orgId: "o-yw", postId: "p-yw", handlerId: "u-wanglei",
      camera: "沙子口路-西-04 相机",
      sla: [seg("处置", "处置轮次1", hAgo(2.1), null)],
      timeline: [
        trace(t, "sys", "AI 相机", "识别上报", ""),
        trace(hAgo(2.1), "u-zhaomin", "赵敏", "受理派发", "派发至 永外街道 · 街道处置岗"),
        trace(hAgo(1.8), "u-wanglei", "王磊", "App 认领任务", "前往现场处置中"),
      ],
    }))
  }
  // DC-2026-8005 ③ 处置中（东花市街道·刘洋，第2轮退回重办，跨辖区隔离演示）
  {
    const t = hAgo(7.5)
    cases.push(mk({
      id: "DC-2026-8005", sources: [src("摄像头识别", "SRC-A347", [img("stall-before"), img("stall-during")], t)],
      source: "摄像头识别", type: { category: "街面秩序", major: "街面秩序", minor: "店外经营" },
      level: "较重", locationDesc: "东花市大街 5 号水果店门前", spatialUnit: "东花市街道", gridName: "东花市-01网格", path: "大循环",
      status: "PENDING_DISPOSE", subStage: "DISPOSE_DOING", createdAt: t,
      acceptorId: "u-zhaomin", orgId: "o-dhs", postId: "p-dhs", handlerId: "u-liuyang",
      camera: "东花市大街-南-06 相机",
      disposeRounds: 1, returnedCount: 1,
      rounds: [{ round: 1, handlerId: "u-liuyang", at: hAgo(5), note: "已劝离摊位，地面遗留纸箱待清。", imgs: [img("stall-after")], aiDrafted: true }],
      coordNotes: [{ id: nid("cn"), by: "u-liuyang", org: "东花市街道", note: "已联系区城管执法局支援，执法车 30 分钟内到场。", at: hAgo(4.2) }],
      sla: [
        seg("处置", "处置轮次1", hAgo(7), hAgo(5)),
        seg("核查", "结案审核", hAgo(5), hAgo(4.5)),
        seg("处置", "处置轮次2", hAgo(4), null),
      ],
      timeline: [
        trace(t, "sys", "AI 相机", "识别上报", ""),
        trace(hAgo(7), "u-zhaomin", "赵敏", "受理派发", "派发 东花市街道"),
        trace(hAgo(5), "u-liuyang", "刘洋", "提交处置回传", "第 1 轮处置"),
        trace(hAgo(4.5), "u-linfeng", "林峰", "审核退回重办", "货物仍未清离人行道"),
        trace(hAgo(4), "u-liuyang", "刘洋", "重新认领", "第 2 轮处置中"),
      ],
      verifyLogs: [
        { id: nid("vl"), round: 1, stage: "区级审核结案", actorId: "u-linfeng", actorName: "林峰", action: "没办好，退回重办", note: "货物仍未清离人行道，请重新处置。", at: hAgo(4.5) },
      ],
    }))
  }
  // DC-2026-8004 ④ 待结案核查池（AI 相机上报 + 经历 1 次退回重办的第 2 轮待审，供同机位卷帘滑块对比与多轮打回体验）
  {
    const t = hAgo(5.4)
    cases.push(mk({
      id: "DC-2026-8004", sources: [src("摄像头识别", "SRC-A344", [img("trash-during"), img("trash-before")], t)],
      source: "摄像头识别", type: { category: "市容环境", major: "市容环境", minor: "垃圾满溢" },
      level: "较重", locationDesc: "安乐林路 12 号院桶站", spatialUnit: "永外街道", gridName: "永外-03网格", path: "大循环",
      status: "PENDING_VERIFY", subStage: "VERIFY_DISTRICT_CLOSE", createdAt: t,
      acceptorId: "u-zhaomin", orgId: "o-yw", postId: "p-yw", handlerId: "u-wanglei",
      camera: "安乐林路-北-02 相机",
      disposeRounds: 2, returnedCount: 1,
      rounds: [
        { round: 1, handlerId: "u-wanglei", at: hAgo(4.6), note: "已安排清运车清掏主垃圾桶。", imgs: [img("trash-after")], aiDrafted: true },
        { round: 2, handlerId: "u-wanglei", at: hAgo(1.4), note: "已按退回要求二次清扫桶站右侧散落垃圾袋，高压水枪冲洗地面并复位桶盖。", imgs: [img("trash-after")], aiDrafted: true },
      ],
      selfCheckById: "u-wanglei",
      aiVerdict: { text: "同机位「发生中 vs 相机最新」能量比对：原识别框位置垃圾满溢与右侧散落物已完全消失，与第 2 轮重办上传图一致。", suggestion: "建议确认完成并结案（可拖动左侧滑块核验原识别框位置）", at: hAgo(1.1) },
      sla: [
        seg("处置", "处置轮次1", hAgo(5.1), hAgo(4.6)),
        seg("核查", "结案审核（第1轮）", hAgo(4.4), hAgo(3.9)),
        seg("处置", "处置轮次2", hAgo(3.9), hAgo(1.4)),
        seg("核查", "结案审核（第2轮）", hAgo(1.1), null),
      ],
      timeline: [
        trace(t, "sys", "AI 相机", "识别上报", ""),
        trace(hAgo(5.1), "u-zhaomin", "赵敏", "受理派发", "派发至 永外街道"),
        trace(hAgo(4.6), "u-wanglei", "王磊", "App 提交第 1 轮处置", "清掏主垃圾桶"),
        trace(hAgo(3.9), "u-linfeng", "林峰", "核查退回重做", "桶站右侧地面仍有散落白色垃圾袋未扫净，请彻底清扫冲洗后重传"),
        trace(hAgo(1.4), "u-wanglei", "王磊", "App 提交第 2 轮处置", "二次清扫右侧散落物并冲洗地面"),
        trace(hAgo(1.1), "u-chenjing", "陈静", "单位申请结案", "进入 Agent 待核查池"),
      ],
      verifyLogs: [
        { id: nid("vl"), round: 1, stage: "区级审核结案", actorId: "u-linfeng", actorName: "林峰", action: "未完成，退回重做", note: "桶站右侧地面仍有散落白色垃圾袋未扫净，请彻底清扫冲洗后重传。", at: hAgo(3.9) },
        { id: nid("vl"), round: 2, stage: "AI 复核", actorId: "sys", actorName: "AI 核查 Agent", action: "同机位复核完成", aiComment: "原识别框映射区域已净空，未见回潮。", at: hAgo(1.1) },
      ],
    }))
  }
  // DC-2026-8013 ④ 待结案核查池第 2 单（含外场核查回传记录，供三图对照完整体验）
  {
    const t = hAgo(6.2)
    cases.push(mk({
      id: "DC-2026-8013", sources: [src("群众上报", "SRC-M088", [img("furniture-before")], t, "市民 135****8801", "景泰东里小区北门人行道弃置旧床垫与破损沙发")],
      source: "群众上报", type: { category: "市容环境", major: "市容环境", minor: "废弃家具设备" },
      level: "一般", locationDesc: "景泰东里北门西侧人行道", spatialUnit: "永外街道", gridName: "永外-02网格", path: "大循环",
      status: "PENDING_VERIFY", subStage: "VERIFY_DISTRICT_CLOSE", createdAt: t,
      acceptorId: "u-zhaomin", orgId: "o-hw", postId: "p-hw", handlerId: "u-wanglei",
      disposeRounds: 1,
      rounds: [{ round: 1, handlerId: "u-wanglei", at: hAgo(3.2), note: "大件垃圾专车已到场装运完毕，人行道恢复畅通。", imgs: [img("furniture-after")], aiDrafted: true }],
      fieldReturns: [{ byId: "u-lichao", byName: "李超", at: hAgo(1.5), note: "外场到点实勘确认：旧床垫与破损沙发均已彻底清运，周边无残留。", imgs: [img("furniture-after")] }],
      aiVerdict: { text: "综合发生原图、处置后上传图与外场核查员实勘图比对：大件废弃物已全部清离，点位地貌吻合。", suggestion: "建议核查通过并结案", at: hAgo(1.5) },
      sla: [
        seg("处置", "处置轮次1", hAgo(5.8), hAgo(3.2)),
        seg("核查", "外场核查暂停", hAgo(2.8), hAgo(1.5), "外场核查"),
        seg("核查", "结案审核", hAgo(1.5), null),
      ],
      timeline: [
        trace(t, "sys", "市民热线", "案件接入", "群众上报 SRC-M088"),
        trace(hAgo(5.8), "u-zhaomin", "赵敏", "受理派发", "派发至 区环卫中心"),
        trace(hAgo(3.2), "u-wanglei", "王磊", "App 提交处置结果", "大件清运完成"),
        trace(hAgo(1.5), "u-lichao", "李超", "App 核查上报", "现场实勘确认已清离"),
      ],
    }))
  }
  // DC-2026-8014 待外场核查上报（同时作为李超·监督员历史上报在办件演示）
  {
    const t = hAgo(4.2)
    cases.push(mk({
      id: "DC-2026-8014", sources: [src("监督员上报", "SRC-S122", [img("bike-before")], t, "李超（监督员）", "永定门外地铁口 A 口共享单车淤积占压盲道")],
      source: "监督员上报", type: { category: "街面秩序", major: "街面秩序", minor: "共享单车占道" },
      level: "较重", locationDesc: "永定门外地铁站 A 口盲道", spatialUnit: "永外街道", gridName: "永外-01网格", path: "大循环",
      reporterAccountId: "u-lichao",
      status: "PENDING_VERIFY", subStage: "VERIFY_FIELD_CHECK", createdAt: t,
      acceptorId: "u-zhaomin", orgId: "o-yw", postId: "p-yw", handlerId: "u-wanglei",
      prevVerifyReviewerId: "u-linfeng",
      disposeRounds: 1,
      rounds: [{ round: 1, handlerId: "u-wanglei", at: hAgo(2.0), note: "已协调运营企业调运车辆 40 余辆，恢复盲道畅通。", imgs: [img("bike-after")], aiDrafted: true }],
      fieldTask: { required: "该点位无相机覆盖，请外场核查员到地铁 A 口核实晚高峰前盲道是否畅通并拍照上报", assignedById: "u-linfeng", assignedAt: hAgo(1.2), assignedToId: "u-lichao" },
      sla: [
        seg("处置", "处置轮次1", hAgo(3.8), hAgo(2.0)),
        seg("核查", "外场核查暂停中", hAgo(1.2), null, "外场核查"),
      ],
      timeline: [
        trace(t, "u-lichao", "李超", "App 监督员巡查上报", "SRC-S122 · 永定门外地铁口盲道占压"),
        trace(hAgo(2.0), "u-wanglei", "王磊", "App 提交处置结果", "清理淤积单车"),
        trace(hAgo(1.2), "u-linfeng", "林峰", "派发外场核查任务", "核查计时暂停，等待外场核查员 App 核查上报"),
      ],
    }))
  }
  // DC-2026-8019 档案：李超监督员历史上报已结案单（供 App 查看历史上报闭环结果演示）
  {
    const t = hAgo(20)
    cases.push(mk({
      id: "DC-2026-8019", sources: [src("监督员上报", "SRC-S108", [img("trash-during"), img("trash-before")], t, "李超（监督员）", "沙子口路南口人行道侧暴露建筑编织袋垃圾")],
      source: "监督员上报", type: { category: "市容环境", major: "市容环境", minor: "生活垃圾" },
      level: "一般", locationDesc: "沙子口路南口 16 号院墙外", spatialUnit: "永外街道", gridName: "永外-02网格", path: "大循环",
      reporterAccountId: "u-lichao",
      status: "ENDED", subStage: "ENDED_ARCHIVE", result: "CLOSED", closeKind: "核查结案",
      createdAt: t, endedAt: hAgo(16.5), endedById: "u-linfeng",
      acceptorId: "u-zhaomin", orgId: "o-yw", postId: "p-yw", handlerId: "u-wanglei", verifyReviewerId: "u-linfeng",
      disposeRounds: 1,
      rounds: [{ round: 1, handlerId: "u-wanglei", at: hAgo(17.2), note: "已安排保洁三轮车清运编织袋垃圾，清扫干净人行道。", imgs: [img("trash-after")], aiDrafted: true }],
      sla: [seg("处置", "处置轮次1", hAgo(19.5), hAgo(17.2)), seg("核查", "结案审核", hAgo(17.2), hAgo(16.5))],
      timeline: [
        trace(t, "u-lichao", "李超", "App 监督员巡查上报", "SRC-S108"),
        trace(hAgo(19.5), "u-zhaomin", "赵敏", "受理派发", "永外街道"),
        trace(hAgo(17.2), "u-wanglei", "王磊", "App 提交处置结果", "清运完成"),
        trace(hAgo(16.5), "u-linfeng", "林峰", "结案通过", "归档"),
      ],
    }))
  }
  // DC-2026-8010 ⑤ 待作废审核池（未认领，处置期陈静发起，处置计时暂停）
  {
    const t = hAgo(8)
    cases.push(mk({
      id: "DC-2026-8010", sources: [src("监督员上报", "SRC-S118", [img("trash-during")], t, "监督员 026")],
      source: "监督员上报", type: { category: "市容环境", major: "市容环境", minor: "绿地脏乱" },
      level: "一般", locationDesc: "南二环辅路绿地（市管养护界）", spatialUnit: "永外街道", gridName: "永外-03网格", path: "大循环",
      status: "PENDING_VERIFY", subStage: "VERIFY_VOID_REVIEW", createdAt: t,
      acceptorId: "u-zhaomin", orgId: "o-yw", postId: "p-yw", handlerId: "u-wanglei",
      voidOrigin: "FROM_DISPOSE", voidApplicantId: "u-chenjing",
      voidReason: "经现场核实，该点位为南二环辅路市属园林绿化局直管绿地，不属于区属及永外街道管辖范围。",
      sla: [seg("处置", "处置轮次1", hAgo(7), hAgo(6.5), "作废审核")],
      timeline: [
        trace(t, "sys", "监督员", "案件接入", ""),
        trace(hAgo(7), "u-zhaomin", "赵敏", "受理派发", "派发 永外街道"),
        trace(hAgo(6.5), "u-chenjing", "陈静", "处置期申请作废", "不属本辖区职权范围，进入 Agent 待作废审核池"),
      ],
    }))
  }
  // DC-2026-8011 ⑤ 待作废审核池 · 重复立案（关联保留主案 DC-2026-8002）
  {
    const t = hAgo(1.5)
    cases.push(mk({
      id: "DC-2026-8011", sources: [src("群众上报", "SRC-M095", [img("trash-during")], t, "市民 139****0577", "永外大街 42 号路边垃圾桶站垃圾满溢，长时间无人清运")],
      source: "群众上报", type: { category: "市容环境", major: "市容环境", minor: "垃圾满溢" },
      level: "一般", locationDesc: "永外大街 42 号路边垃圾桶站", spatialUnit: "永外街道", gridName: "永外-02网格", path: "大循环",
      status: "PENDING_ACCEPT", subStage: "ACCEPT_VOID_REVIEW", createdAt: t,
      acceptorId: "u-zhaomin",
      voidOrigin: "FROM_REPEAT", voidApplicantId: "u-zhaomin",
      voidReason: "重复立案（关联保留主案）：与在办主案 DC-2026-8002 同点位同问题，材料并入主案办理。",
      repeatMainNo: "DC-2026-8002",
      sla: [seg("处置", "处置轮次1", t, null, "作废审核")],
      timeline: [
        trace(t, "sys", "市民热线", "案件接入", "群众上报 SRC-M095"),
        trace(hAgo(0.6), "u-zhaomin", "赵敏", "受理时申请作废", "重复立案（关联主案 DC-2026-8002），进入 Agent 待作废审核池"),
      ],
    }))
  }
  // DC-2026-8007 小循环·本单位待负责人核查（定向直达永外街道负责人陈静，无需进公共认领池）
  {
    const t = hAgo(4)
    cases.push(mk({
      id: "DC-2026-8007", sources: [src("摄像头识别", "SRC-A352", [img("stall-during")], t)],
      source: "摄像头识别", type: { category: "街面秩序", major: "街面秩序", minor: "流动摊贩" },
      level: "一般", locationDesc: "东晓市街 3 号巷口", spatialUnit: "永外街道", gridName: "永外-01网格", path: "小循环",
      status: "PENDING_VERIFY", subStage: "VERIFY_LOCAL_LOOP", createdAt: t,
      orgId: "o-yw", postId: "p-dxs", handlerId: "u-chenchen",
      camera: "东晓市街-南-01 相机",
      disposeRounds: 1,
      rounds: [{ round: 1, handlerId: "u-chenchen", at: hAgo(3), note: "已现场劝离流动摊贩，巷口恢复通行。", imgs: [img("stall-after")], aiDrafted: true }],
      sla: [seg("处置", "处置轮次1", hAgo(3.5), hAgo(3))],
      timeline: [
        trace(t, "sys", "AI 相机", "识别上报", "命中属地小循环规则"),
        trace(hAgo(3.5), "sys", "规则引擎", "快速办理派发", "永外街道 · 社区处置岗"),
        trace(hAgo(3), "u-chenchen", "陈晨", "App 提交处置结果", "直达街道负责人核查"),
      ],
    }))
  }
  // DC-2026-8020 大循环·本单位待自核申结（供街道负责人陈静在 Web 或 App 双端体验「自核通过并申请结案 / 退回重做」）
  {
    const t = hAgo(5.2)
    cases.push(mk({
      id: "DC-2026-8020", sources: [src("摄像头识别", "SRC-A368", [img("trash-during"), img("trash-before")], t)],
      source: "摄像头识别", type: { category: "市容环境", major: "市容环境", minor: "生活垃圾" },
      level: "较重", locationDesc: "安乐林路 18 号社区南门垃圾投放点", spatialUnit: "永外街道", gridName: "永外-01网格", path: "大循环",
      status: "PENDING_VERIFY", subStage: "VERIFY_UNIT_SELF", createdAt: t,
      acceptorId: "u-zhaomin", orgId: "o-yw", postId: "p-yw", handlerId: "u-wanglei",
      camera: "安乐林路-南-03 相机",
      disposeRounds: 1,
      rounds: [{ round: 1, handlerId: "u-wanglei", at: hAgo(1.2), note: "已联系保洁清运车清理门前散落袋装生活垃圾并冲洗地面，现场恢复整洁。", imgs: [img("trash-after")], aiDrafted: true }],
      sla: [
        seg("处置", "处置轮次1", hAgo(4.2), hAgo(1.2)),
        seg("核查", "单位自核", hAgo(1.2), null),
      ],
      timeline: [
        trace(t, "sys", "AI 相机", "识别上报", "安乐林路-南-03 相机抓拍"),
        trace(hAgo(4.2), "u-zhaomin", "赵敏", "确认立案并派发", "派发责任单位：永外街道（进单位动态认领池）"),
        trace(hAgo(3.4), "u-wanglei", "王磊", "App 认领任务", "单位动态认领池抢单成功（永外街道）"),
        trace(hAgo(1.2), "u-wanglei", "王磊", "App 现场处置反馈", "第 1 轮处置完成，提交本单位自核"),
      ],
    }))
  }
  // DC-2026-8021 小循环·同事已认领处置中（陈晨已领，供王磊在 App 体验同事防撞只读隔离）
  {
    const t = hAgo(2.8)
    cases.push(mk({
      id: "DC-2026-8021", sources: [src("摄像头识别", "SRC-A371", [img("bike-before")], t)],
      source: "摄像头识别", type: { category: "街面秩序", major: "街面秩序", minor: "非机动车乱停" },
      level: "一般", locationDesc: "东晓市街北口人行横道东侧", spatialUnit: "永外街道", gridName: "永外-01网格", path: "小循环",
      status: "PENDING_DISPOSE", subStage: "DISPOSE_DOING", createdAt: t,
      orgId: "o-yw", postId: "p-dxs", handlerId: "u-chenchen", assigneeOrgId: "o-dxs",
      camera: "东晓市街-北-02 相机",
      sla: [seg("处置", "处置轮次1", hAgo(2.6), null)],
      timeline: [
        trace(t, "sys", "AI 相机", "识别上报", "命中属地小循环规则"),
        trace(hAgo(2.6), "sys", "规则引擎", "快速办理派发", "派发责任单位：永外街道"),
        trace(hAgo(1.9), "u-chenchen", "陈晨", "App 认领任务", "单位动态认领池抢单成功（东晓市社区）"),
      ],
    }))
  }
  // DC-2026-8022 小循环·属地核查退回重办（供王磊在 App 首屏体验「⚠️ 退回重做要求」高亮提醒卡）
  {
    const t = hAgo(6.5)
    cases.push(mk({
      id: "DC-2026-8022", sources: [src("摄像头识别", "SRC-A375", [img("trash-during")], t)],
      source: "摄像头识别", type: { category: "市容环境", major: "市容环境", minor: "垃圾满溢" },
      level: "一般", locationDesc: "景泰东里西门垃圾桶站旁", spatialUnit: "永外街道", gridName: "永外-02网格", path: "小循环",
      status: "PENDING_DISPOSE", subStage: "DISPOSE_WAIT_CLAIM", createdAt: t,
      orgId: "o-yw", postId: "p-yw", returnedCount: 1, disposeRounds: 1,
      camera: "景泰东里-西-01 相机",
      rounds: [{ round: 1, handlerId: "u-wanglei", at: hAgo(3.2), note: "已清运桶站周边主要垃圾袋。", imgs: [img("trash-after")], aiDrafted: false }],
      verifyLogs: [
        { id: "vl-8022-1", round: 1, stage: "属地核查", actorId: "u-chenjing", actorName: "陈静", action: "核查退回", at: hAgo(2.1), note: "桶站右侧墙角仍有散落纸箱与渗滤液未清理干净，请彻底清扫冲洗后重新拍全景照回传。" },
      ],
      sla: [
        seg("处置", "处置轮次1", hAgo(6.2), hAgo(3.2)),
        seg("处置", "处置轮次2", hAgo(2.1), null),
      ],
      timeline: [
        trace(t, "sys", "AI 相机", "识别上报", "命中属地小循环规则"),
        trace(hAgo(3.2), "u-wanglei", "王磊", "App 现场处置反馈", "第 1 轮处置提交属地核查"),
        trace(hAgo(2.1), "u-chenjing", "陈静", "属地核查不通过", "桶站右侧墙角仍有散落纸箱与渗滤液未清理干净，请彻底清扫冲洗后重新拍全景照回传。（退回待处置一线）"),
      ],
    }))
  }
  // DC-2026-8012 档案：结案
  {
    const t = hAgo(30)
    cases.push(mk({
      id: "DC-2026-8012", sources: [src("群众上报", "WX-20261130-092", [img("stall-before"), img("stall-after")], t, "市民（微信随手拍）", "景泰路 21 号门前流动摊贩占道经营")],
      source: "群众上报", type: { category: "街面秩序", major: "街面秩序", minor: "流动摊贩" },
      level: "一般", locationDesc: "景泰路 21 号人行道", spatialUnit: "永外街道", gridName: "永外-02网格", path: "大循环",
      status: "ENDED", subStage: "ENDED_ARCHIVE", result: "CLOSED", closeKind: "核查结案",
      createdAt: t, endedAt: hAgo(26), endedById: "u-linfeng",
      acceptorId: "u-zhaomin", orgId: "o-yw", postId: "p-yw", handlerId: "u-wanglei",
      disposeRounds: 1, verifyReviewerId: "u-linfeng",
      rounds: [{ round: 1, handlerId: "u-wanglei", at: hAgo(27.5), note: "已现场劝离流动摊贩，人行道恢复通行，遗留垃圾一并清理。", imgs: [img("stall-after")], aiDrafted: true }],
      sla: [
        seg("处置", "处置轮次1", hAgo(29.5), hAgo(27.5)),
        seg("核查", "结案审核", hAgo(27), hAgo(26)),
      ],
      timeline: [
        trace(t, "sys", "微信渠道", "案件接入", "群众上报 WX-20261130-092"),
        trace(hAgo(29.5), "u-zhaomin", "赵敏", "受理派发", "派发 永外街道"),
        trace(hAgo(27.5), "u-wanglei", "王磊", "提交处置回传", "第 1 轮处置"),
        trace(hAgo(27), "u-chenjing", "陈静", "申请结案", "提交区级审核"),
        trace(hAgo(26), "u-linfeng", "林峰", "结案通过", "归档"),
      ],
    }))
  }
  // DC-2026-8008 档案：结案（多轮完整账本）
  {
    const t = hAgo(50)
    cases.push(mk({
      id: "DC-2026-8008", sources: [src("摄像头识别", "SRC-A360", [img("trash-before")], t)],
      source: "摄像头识别", type: { category: "市容环境", major: "市容环境", minor: "垃圾满溢" },
      level: "较重", locationDesc: "景泰路 7 号院桶站", spatialUnit: "永外街道", gridName: "永外-03网格", path: "大循环",
      status: "ENDED", subStage: "ENDED_ARCHIVE", result: "CLOSED", closeKind: "核查结案",
      createdAt: t, endedAt: hAgo(41.5), endedById: "u-linfeng",
      acceptorId: "u-zhaomin", orgId: "o-yw", postId: "p-yw", handlerId: "u-wanglei",
      camera: "景泰路-中-05 相机",
      disposeRounds: 2, returnedCount: 1, verifyReviewerId: "u-linfeng", selfCheckById: "u-wanglei",
      rounds: [
        { round: 1, handlerId: "u-wanglei", at: hAgo(46), note: "已清运桶内满溢垃圾。", imgs: [img("trash-after")], aiDrafted: true },
        { round: 2, handlerId: "u-wanglei", at: hAgo(44), note: "重新清运并将散落垃圾一并清离，冲洗地面。", imgs: [img("trash-after")], aiDrafted: true },
      ],
      supplementNote: "补拍右盲区：散落垃圾已清离，地面冲洗完成。",
      sla: [
        seg("处置", "处置轮次1", hAgo(46.5), hAgo(46)),
        seg("核查", "结案审核（第1轮）", hAgo(46), hAgo(45)),
        seg("处置", "处置轮次2", hAgo(44.5), hAgo(44)),
        seg("核查", "结案审核（第2轮）", hAgo(43.2), hAgo(42.8)),
        seg("核查", "补齐材料", hAgo(42.8), hAgo(41.9)),
        seg("核查", "结案审核（补齐后）", hAgo(41.9), hAgo(41.5)),
      ],
      timeline: [
        trace(t, "sys", "AI 相机", "识别上报", ""),
        trace(hAgo(46.5), "u-zhaomin", "赵敏", "受理派发", ""),
        trace(hAgo(46), "u-wanglei", "王磊", "提交处置回传", "第 1 轮处置"),
        trace(hAgo(45), "u-linfeng", "林峰", "审核退回重办", "桶站后侧仍有散落垃圾"),
        trace(hAgo(44), "u-wanglei", "王磊", "提交处置回传", "第 2 轮处置"),
        trace(hAgo(42.8), "u-linfeng", "林峰", "缺材料，退回补齐", "请补拍右盲区照片"),
        trace(hAgo(41.9), "u-chenjing", "陈静", "提交补齐材料", "补拍完成"),
        trace(hAgo(41.5), "u-linfeng", "林峰", "结案通过", "归档"),
      ],
      verifyLogs: [
        { id: nid("vl"), round: 1, stage: "区级审核结案", actorId: "u-linfeng", actorName: "林峰", action: "没办好，退回重办", note: "桶站后侧仍有散落垃圾。", at: hAgo(45) },
        { id: nid("vl"), round: 2, stage: "补齐材料", actorId: "u-chenjing", actorName: "陈静", action: "提交补齐材料", note: "散落垃圾已清离，地面冲洗完成。", imgs: [img("trash-after")], at: hAgo(41.9) },
        { id: nid("vl"), round: 2, stage: "区级审核结案", actorId: "u-linfeng", actorName: "林峰", action: "结案通过", note: "补齐材料比对一致，同意结案。", at: hAgo(41.5) },
      ],
    }))
  }

  // 21. 街道闭环归档件 1（数据来源：街道自行发现 → 快速办理/街道小循环 → 街道负责人确认闭环）
  {
    const t = hAgo(20)
    cases.push(mkCase({
      id: "DC-2026-8023",
      sources: [src("街道自行发现", t, [img("trash-before")], "永外街道巡查员发现路边乱堆纸箱，走快速办理（街道小循环）直派本街道处置")],
      source: "街道自行发现", type: { category: "市容环境", major: "市容环境", minor: "生活垃圾" },
      level: "一般", locationDesc: "永外大街 18 号便民菜站南侧", spatialUnit: "永外街道", gridName: "永外-01网格", path: "小循环",
      status: "ENDED", subStage: "ENDED_ARCHIVE", result: "LOCAL_CLOSED", closeKind: "属地闭环",
      createdAt: t, endedAt: hAgo(18.2), endedById: "u-zhouming",
      orgId: "o-yw", postId: "p-yw", handlerId: "u-wanglei",
      disposeRounds: 1, returnedCount: 0,
      rounds: [
        { round: 1, handlerId: "u-wanglei", at: hAgo(18.8), note: "已联系保洁清运纸箱与散落垃圾，路面恢复整洁。", imgs: [img("trash-after")], aiDrafted: true },
      ],
      sla: [
        seg("处置", "属地处置", hAgo(19.9), hAgo(18.8)),
        seg("核查", "属地负责人闭环确认", hAgo(18.8), hAgo(18.2)),
      ],
      timeline: [
        trace(t, "u-zhouming", "周明", "街道自行发现", "命中快速办理（街道小循环）直派永外街道"),
        trace(hAgo(19.5), "u-wanglei", "王磊", "App 认领处置", ""),
        trace(hAgo(18.8), "u-wanglei", "王磊", "提交处置反馈", "已清运纸箱并清理地面"),
        trace(hAgo(18.2), "u-zhouming", "周明", "确认属地闭环", "归档至街道闭环（不计区考核）"),
      ],
      verifyLogs: [
        { id: nid("vl"), round: 1, stage: "属地负责人核查", actorId: "u-zhouming", actorName: "周明", action: "确认属地闭环", note: "现场已清理完毕，确认街道闭环。", at: hAgo(18.2) },
      ],
    }))
  }

  // 22. 街道闭环归档件 2（数据来源：摄像头识别命中永外街道小循环规则 → 街道快处闭环）
  {
    const t = hAgo(14)
    cases.push(mkCase({
      id: "DC-2026-8024",
      sources: [src("摄像头识别", t, [img("stall-before")], "AI 相机识别流动摊贩，命中永外街道快速办理（小循环）规则，免区受理直派街道")],
      source: "摄像头识别", type: { category: "街面秩序", major: "街面秩序", minor: "流动摊贩" },
      level: "一般", locationDesc: "安乐林路 36 号地铁口东侧", spatialUnit: "永外街道", gridName: "永外-02网格", path: "小循环",
      status: "ENDED", subStage: "ENDED_ARCHIVE", result: "LOCAL_CLOSED", closeKind: "属地闭环",
      createdAt: t, endedAt: hAgo(12.6), endedById: "u-zhouming",
      orgId: "o-yw", postId: "p-yw", handlerId: "u-chenjing",
      camera: "安乐林路-东-04 相机",
      disposeRounds: 1, returnedCount: 0,
      rounds: [
        { round: 1, handlerId: "u-chenjing", at: hAgo(13.0), note: "已劝离流动摊贩，地铁口通行恢复畅通。", imgs: [img("stall-after")], aiDrafted: true },
      ],
      sla: [
        seg("处置", "属地处置", hAgo(13.9), hAgo(13.0)),
        seg("核查", "属地负责人闭环确认", hAgo(13.0), hAgo(12.6)),
      ],
      timeline: [
        trace(t, "sys", "AI 相机", "识别上报", "命中永外街道小循环规则，自动直派责任单位"),
        trace(hAgo(13.6), "u-chenjing", "陈静", "App 认领处置", ""),
        trace(hAgo(13.0), "u-chenjing", "陈静", "提交处置反馈", "已劝离摊贩并拍照回传"),
        trace(hAgo(12.6), "u-zhouming", "周明", "确认属地闭环", "归档至街道闭环（不计区考核）"),
      ],
      verifyLogs: [
        { id: nid("vl"), round: 1, stage: "属地负责人核查", actorId: "u-zhouming", actorName: "周明", action: "确认属地闭环", note: "比对相机最新帧确认无占道，准予街道闭环。", at: hAgo(12.6) },
      ],
    }))
  }

  const clues: ClueRec[] = [
    { id: "CL-3301", camera: "东花市大街东口-01 相机", minor: "机动车乱停放", major: "道路与安全", category: "道路与安全", locationDesc: "东花市大街东口人行道", spatialUnit: "东花市街道", at: hAgo(0.6), imgs: [img("bike-before")], aiHint: "白色轿车占压人行道超过 30 分钟", status: "待审核", sceneState: "发生中" },
    { id: "CL-3302", camera: "安乐林路口-02 相机", minor: "流动摊贩", major: "街面秩序", category: "街面秩序", locationDesc: "安乐林路口西北角", spatialUnit: "永外街道", at: hAgo(1.1), imgs: [img("stall-before")], aiHint: "18:10 曾出现流动摊贩，最新相机复核显示摊贩已自行驶离消散", status: "待审核", sceneState: "已消散" },
    { id: "CL-3303", camera: "景泰路北段-03 相机", minor: "垃圾满溢", major: "市容环境", category: "市容环境", locationDesc: "永外街道景泰路北段 22 号桶站", spatialUnit: "永外街道", at: hAgo(0.3), imgs: [img("trash-during"), img("trash-before")], aiHint: "17:28 未发生；17:43 起人行道旁集中堆放多袋垃圾，当前仍在持续发生中", status: "待审核", sceneState: "发生中" },
    { id: "CL-3304", source: "群众上报", sourceNo: "SRC-M092", minor: "消防通道堵塞", major: "道路与安全", category: "道路与安全", locationDesc: "沙子口路甲 8 号院门口通道", spatialUnit: "永外街道", at: hAgo(0.4), imgs: [img("work-after2")], aiHint: "市民 138****2211 来电：门口通道堆满杂物，消防车进不来", status: "待审核", sceneState: "发生中" },
  ]

  return {
    meta: { id: "dc", name: "东城区城市管理指挥中心", template: "city", rootArea: "东城区", spatialLabel: "负责的行政区", localClosedLabel: "街道闭环", hasSubArea: true, unitTerm: "街道", hasGridMap: true },
    orgs, roles, posts, accounts, rules, slas,
    defaultSla: { enabled: false, disposal: "24", check: "12" },
    routingGates: {
      forceCenterSources: ["监督员上报", "群众上报", "消防上报", "专项点位"],
      enabledFastLoopAreas: ["永外街道", "东华门街道"],
    },
    claims, stds, cases, clues, seq: 8016,
  }
}

/* ═════════════════════ 2. 九华山风景区管委会（档位3：无片区信息、无网格、无街巷，全山直管 + 职能部门 + 采集相机） ═════════════════════ */

function mkCase(c: Partial<CaseRec> & Pick<CaseRec, "id" | "sources" | "source" | "type" | "level" | "locationDesc" | "spatialUnit" | "path" | "status" | "subStage" | "createdAt">): CaseRec {
  return { disposeRounds: 0, returnedCount: 0, rounds: [], fieldReturns: [], verifyLogs: [], timeline: [], coordNotes: [], sla: [], ...c }
}

export function seedJHS(): TenantState {
  const roles: RoleDef[] = [
    { id: "r-j-clue", name: "监控调度员", desc: "景区监控坐席：识别线索有效性初筛", menus: [M.dash, M.rt, M.arch], liveTabs: ["recognition"], statTabs: [], appModules: APP_MGR, configPages: [], actions: ["clue:audit", "app:event_view"] },
    { id: "r-j-acceptor", name: "中心调度受理人", desc: "景区指挥中心：向 Agent 认领待受理件并调度职能部门（全山无片区划分）", menus: [M.dash, M.rt, M.arch, M.stat, M.wb], liveTabs: ["accept", "voidreview"], statTabs: [...ALL_STAT_TABS], appModules: APP_MGR, configPages: [], actions: ["accept:dispatch", "accept:review", "verify:approve_void", "app:event_view"] },
    { id: "r-j-unit", name: "部门一线处置人", desc: "环卫/秩序/设施部门外勤：App 端现场处置反馈", menus: [M.rt], liveTabs: ["dispose"], statTabs: [], appModules: APP_TASK_ONLY, configPages: [], actions: ["dispose:execute", "app:dispose_supplement", "app:dispose_void_apply", "dispose:return_accept", "dispose:void_apply"] },
    { id: "r-j-leader", name: "部门主管", desc: "职能部门负责人：Web 端负责闭环审核，App 端 5 Tab 态势监控与预警派发", menus: [M.dash, M.rt, M.arch, M.stat, M.wb], liveTabs: ["dispose", "verify"], statTabs: [...ALL_STAT_TABS], appModules: APP_MGR, configPages: [], actions: ["dispose:return_accept", "dispose:void_apply", "dispose:escalate", "verify:self_check", "verify:apply_close", "verify:supplement", "verify:local_close", "app:event_view", "app:warn_dispatch"] },
    { id: "r-j-final", name: "中心终审审核人", desc: "管委会终审：向 Agent 认领待核查/待作废件", menus: [M.dash, M.rt, M.arch, M.stat, M.wb], liveTabs: ["verify", "voidreview"], statTabs: ["process", "quality"], appModules: APP_MGR, configPages: [], actions: ["verify:approve_close", "verify:approve_void", "app:event_view"] },
    { id: "r-j-field", name: "安全独立巡检员", desc: "景区独立巡检：App 端外场核查上报与快速上报", menus: [M.rt, M.arch], liveTabs: ["verify"], statTabs: [], appModules: APP_TASK_ONLY, configPages: [], actions: ["app:report", "verify:field_feedback"] },
    { id: "r-j-admin", name: "客户管理员", desc: "景区系统管理员（管理全量菜单与空间配置）", menus: [M.dash, M.rt, M.arch, M.stat, M.wb, M.cfg], liveTabs: ["recognition", "accept", "dispose", "verify", "voidreview"], statTabs: [...ALL_STAT_TABS], appModules: APP_MGR, configPages: [...ALL_CFG_PAGES], actions: ["app:event_view"] },
  ]
  const orgs: OrgNode[] = [
    { id: "o-j-root", name: "九华山风景区管委会", type: "运营中心", parentId: null },
    { id: "o-j-hw", name: "环卫保洁部", type: "专业部门", parentId: "o-j-root" },
    { id: "o-j-zx", name: "旅游秩序部", type: "专业部门", parentId: "o-j-root" },
    { id: "o-j-gc", name: "工程设施部", type: "专业部门", parentId: "o-j-root" },
  ]
  const posts: Post[] = [
    { id: "p-j-clue", name: "监控调度岗", orgId: "o-j-root", roleId: "r-j-clue", events: [{ level: "all" }], areas: ["九华山全山"] },
    { id: "p-j-acc", name: "中心调度岗", orgId: "o-j-root", roleId: "r-j-acceptor", events: [{ level: "all" }], areas: ["九华山全山"] },
    { id: "p-j-hw", name: "环卫清运处置岗", orgId: "o-j-hw", roleId: "r-j-unit", events: [{ level: "major", value: "景区环卫" }], areas: ["九华山全山"] },
    { id: "p-j-zx", name: "秩序巡查处置岗", orgId: "o-j-zx", roleId: "r-j-unit", events: [{ level: "major", value: "游览秩序" }], areas: ["九华山全山"] },
    { id: "p-j-gc", name: "设施抢修处置岗", orgId: "o-j-gc", roleId: "r-j-unit", events: [{ level: "major", value: "设施安全" }], areas: ["九华山全山"] },
    { id: "p-j-leader", name: "环卫部主管岗", orgId: "o-j-hw", roleId: "r-j-leader", events: [{ level: "major", value: "景区环卫" }], areas: ["九华山全山"] },
    { id: "p-j-fin", name: "中心终审岗", orgId: "o-j-root", roleId: "r-j-final", events: [{ level: "all" }], areas: ["九华山全山"] },
    { id: "p-j-fld", name: "安全巡检岗", orgId: "o-j-root", roleId: "r-j-field", events: [{ level: "all" }], areas: ["九华山全山"] },
    { id: "p-j-adm", name: "景区管理员岗", orgId: "o-j-root", roleId: "r-j-admin", events: [{ level: "all" }], areas: ["九华山全山"] },
  ]
  const accounts: Account[] = [
    { id: "u-j-wugang", name: "吴刚", phone: "13901000002", orgId: "o-j-root", postId: "p-j-acc", status: "启用" },
    { id: "u-j-zhoutao", name: "周涛", phone: "13901000000", orgId: "o-j-root", postId: "p-j-adm", status: "启用" },
    { id: "u-j-shentao", name: "沈涛", phone: "13901000001", orgId: "o-j-root", postId: "p-j-clue", status: "启用" },
    { id: "u-j-chengmin", name: "程敏", phone: "13901000003", orgId: "o-j-hw", postId: "p-j-leader", status: "启用" },
    { id: "u-j-hefang", name: "何芳", phone: "13901000004", orgId: "o-j-hw", postId: "p-j-hw", status: "启用" },
    { id: "u-j-xuqiang", name: "许强", phone: "13901000005", orgId: "o-j-gc", postId: "p-j-gc", status: "启用" },
    { id: "u-j-linan", name: "李楠", phone: "13901000007", orgId: "o-j-zx", postId: "p-j-zx", status: "启用" },
    { id: "u-j-hanlei", name: "韩磊", phone: "13901000008", orgId: "o-j-root", postId: "p-j-fin", status: "启用" },
    { id: "u-j-zhengkai", name: "郑凯", phone: "13901000006", orgId: "o-j-root", postId: "p-j-fld", status: "启用" },
  ]
  const rules: Rule[] = []
  const slas: SlaRow[] = [
    { id: "sl-j-1", events: [{ level: "minor", value: "垃圾满溢" }], disposal: "3", check: "1.5" },
    { id: "sl-j-2", events: [{ level: "major", value: "游览秩序" }], disposal: "6", check: "3" },
    { id: "sl-j-3", events: [{ level: "minor", value: "栈道护栏破损" }], disposal: "8", check: "4" },
    { id: "sl-j-4", events: [{ level: "minor", value: "枯枝落叶堆积" }], disposal: "5", check: "2" },
  ]
  const claims: ClaimRow[] = [
    { id: "accept", todo: "待受理（调度派发池）", roleHint: "中心调度受理角色", count: 4, reclaimMinutes: 30, autoReclaim: true },
    { id: "check", todo: "待核查（中心终审池）", roleHint: "中心终审审核角色", count: 3, reclaimMinutes: 45, autoReclaim: true },
    { id: "void", todo: "待作废审核（作废裁定池）", roleHint: "上级审核作废角色", count: 3, reclaimMinutes: 60, autoReclaim: true },
  ]
  const stds: StdRow[] = stdRows([
    ["景区环卫", "垃圾满溢", "游览线路垃圾桶满溢外溢，或散落影响通行", "清运前、清运后同角度照片"],
    ["景区环卫", "枯枝落叶堆积", "枯枝落叶堆积超 5㎡ 或阻塞游道", "清理前、清理后照片"],
    ["游览秩序", "店外经营", "景区商铺超出划定经营范围", "整改前、整改后照片"],
    ["设施安全", "栈道护栏破损", "栈道、护栏松动破损存在坠落风险", "围挡警示照、修复后照片"],
  ]).map((s) => ({
    ...s,
    defaultOrgSpec: s.major === "景区环卫" ? "o-j-hw" : s.major === "游览秩序" ? "o-j-zx" : "o-j-gc",
    defaultPath: s.minor === "栈道护栏破损" ? "大循环" : "小循环",
  }))
  const cases: CaseRec[] = [
    mkCase({
      id: "JHS-2026-1000", sources: [src("摄像头识别", "SRC-B198", [img("trash-during"), img("trash-before")], hAgo(0.8))],
      source: "摄像头识别", type: { category: "景区环卫", major: "景区环卫", minor: "垃圾满溢" },
      level: "较重", locationDesc: "祇园寺山门广场东侧垃圾收集点", spatialUnit: "九华山全山", path: "大循环",
      camera: "祇园寺入口-01 相机", hasCoords: true,
      ruleNote: "命中规则：摄像头识别 × 大类·景区环卫 → 默认责任单位：环卫保洁部（无片区直管）",
      status: "PENDING_ACCEPT", subStage: "ACCEPT_HANDLING", acceptorId: "u-j-wugang", acceptClaimedAt: Date.now(), createdAt: hAgo(0.8),
      sla: [seg("处置", "处置轮次1", hAgo(0.8), null)],
      timeline: [trace(hAgo(0.8), "sys", "AI 相机", "识别上报入池", "祇园寺入口-01 相机")],
    }),
    mkCase({
      id: "JHS-2026-1004", sources: [src("游客投诉上报", "SRC-B199", [img("work-before")], hAgo(1.1), "游客 138****6012", "肉身宝殿北侧石阶护栏松动（纯电话口述地址，无GPS经纬度）")],
      source: "游客投诉上报", type: { category: "设施安全", major: "设施安全", minor: "栈道护栏破损" },
      level: "较重", locationDesc: "肉身宝殿北侧石阶步道中段", spatialUnit: "九华山全山", path: "大循环",
      hasCoords: false,
      ruleNote: "命中规则：游客投诉上报 × 大类·设施安全 → 默认责任单位：工程设施部",
      status: "PENDING_ACCEPT", subStage: "ACCEPT_POOL", createdAt: hAgo(1.1),
      sla: [seg("处置", "处置轮次1", hAgo(1.1), null)],
      timeline: [trace(hAgo(1.1), "sys", "游客服务热线", "案件接入 Agent 待受理池", "SRC-B199 · 无经纬度口述上报")],
    }),
    mkCase({
      id: "JHS-2026-1001", sources: [src("摄像头识别", "SRC-B201", [img("trash-during"), img("trash-before")], hAgo(3))],
      source: "摄像头识别", type: { category: "景区环卫", major: "景区环卫", minor: "垃圾满溢" },
      level: "一般", locationDesc: "化城广场东侧观景平台桶站", spatialUnit: "九华山全山", path: "大循环",
      status: "PENDING_VERIFY", subStage: "VERIFY_DISTRICT_CLOSE", createdAt: hAgo(3),
      acceptorId: "u-j-wugang", orgId: "o-j-hw", postId: "p-j-hw", handlerId: "u-j-hefang",
      camera: "化城广场东侧-02 相机", hasCoords: true,
      disposeRounds: 1,
      rounds: [{ round: 1, handlerId: "u-j-hefang", at: hAgo(1.6), note: "已清运满溢垃圾并更换桶袋，冲洗地面油污。", imgs: [img("trash-after")], aiDrafted: true }],
      aiVerdict: { text: "同机位比对：化城广场东侧桶站满溢物已清运干净，地面无残留。", suggestion: "建议确认完成并结案", at: hAgo(1.5) },
      sla: [seg("处置", "处置轮次1", hAgo(2.8), hAgo(1.6)), seg("核查", "结案审核", hAgo(1.5), null)],
      timeline: [
        trace(hAgo(3), "sys", "AI 相机", "识别上报", "化城广场东侧-02 相机"),
        trace(hAgo(2.8), "u-j-wugang", "吴刚", "受理派发", "派发 环卫保洁部"),
        trace(hAgo(1.6), "u-j-hefang", "何芳", "App 提交处置结果", "进入中心待核查池"),
      ],
    }),
    mkCase({
      id: "JHS-2026-1002", sources: [src("摄像头识别", "SRC-B204", [img("work-before")], hAgo(1.5))],
      source: "摄像头识别", type: { category: "设施安全", major: "设施安全", minor: "栈道护栏破损" },
      level: "严重", locationDesc: "天台栈道观音峰段转折平台", spatialUnit: "九华山全山", path: "大循环",
      camera: "天台栈道转折点-04 相机", hasCoords: true,
      status: "PENDING_DISPOSE", subStage: "DISPOSE_WAIT_CLAIM", createdAt: hAgo(1.5),
      orgId: "o-j-gc", postId: "p-j-gc",
      sla: [seg("处置", "处置轮次1", hAgo(1.2), null)],
      timeline: [
        trace(hAgo(1.5), "sys", "AI 相机", "识别上报", ""),
        trace(hAgo(1.2), "u-j-wugang", "吴刚", "受理派发", "命中规则 → 工程设施部"),
      ],
    }),
    mkCase({
      id: "JHS-2026-1003", sources: [src("摄像头识别", "SRC-B207", [img("stall-during")], hAgo(5))],
      source: "摄像头识别", type: { category: "游览秩序", major: "游览秩序", minor: "店外经营" },
      level: "较重", locationDesc: "百岁宫索道下站商业步道口", spatialUnit: "九华山全山", path: "小循环",
      camera: "百岁宫索道下站-03 相机", hasCoords: true,
      status: "PENDING_DISPOSE", subStage: "DISPOSE_DOING", createdAt: hAgo(5),
      orgId: "o-j-zx", postId: "p-j-zx", handlerId: "u-j-linan",
      disposeRounds: 0,
      sla: [seg("处置", "处置轮次1", hAgo(4.5), null)],
      timeline: [
        trace(hAgo(5), "sys", "AI 相机", "识别上报", "百岁宫索道下站-03 相机"),
        trace(hAgo(4.5), "u-j-linan", "李楠", "认领处置", "处置中"),
      ],
    }),
    mkCase({
      id: "JHS-2026-0998", sources: [src("摄像头识别", "SRC-B180", [img("trash-before")], hAgo(22))],
      source: "摄像头识别", type: { category: "景区环卫", major: "景区环卫", minor: "垃圾满溢" },
      level: "一般", locationDesc: "祇园寺山门广场西侧桶站", spatialUnit: "九华山全山", path: "大循环",
      camera: "祇园寺入口-01 相机", hasCoords: true,
      status: "ENDED", subStage: "ENDED_ARCHIVE", result: "CLOSED", closeKind: "核查结案",
      createdAt: hAgo(22), endedAt: hAgo(19.5), endedById: "u-j-hanlei",
      acceptorId: "u-j-wugang", orgId: "o-j-hw", postId: "p-j-hw", handlerId: "u-j-hefang", verifyReviewerId: "u-j-hanlei",
      disposeRounds: 1,
      rounds: [{ round: 1, handlerId: "u-j-hefang", at: hAgo(20.2), note: "清运完毕并更换垃圾袋。", imgs: [img("trash-after")], aiDrafted: true }],
      sla: [seg("处置", "处置轮次1", hAgo(21.6), hAgo(20.2)), seg("核查", "结案审核", hAgo(20.2), hAgo(19.5))],
      timeline: [trace(hAgo(22), "sys", "AI 相机", "识别上报", ""), trace(hAgo(19.5), "u-j-hanlei", "韩磊", "结案归档", "")],
    }),
  ]
  const clues: ClueRec[] = [
    { id: "CL-J201", camera: "祇园寺入口-01 相机", minor: "店外经营", major: "游览秩序", category: "游览秩序", locationDesc: "祇园寺入口香烛商铺门前", spatialUnit: "九华山全山", at: hAgo(0.8), imgs: [img("stall-before")], aiHint: "商铺外摆超出经营线", status: "待审核" },
    { id: "CL-J202", camera: "百岁宫索道下站-03 相机", minor: "垃圾满溢", major: "景区环卫", category: "景区环卫", locationDesc: "百岁宫索道下站排队区桶站", spatialUnit: "九华山全山", at: hAgo(0.4), imgs: [img("trash-during")], aiHint: "桶站满溢且散落", status: "待审核" },
  ]
  return {
    meta: { id: "jhs", name: "九华山风景区管委会", template: "scenic", rootArea: "九华山全山", spatialLabel: "负责范围", localClosedLabel: "部门自闭环", hasSubArea: false, unitTerm: "片区", hasGridMap: false },
    orgs, roles, posts, accounts, rules, slas,
    defaultSla: { enabled: false, disposal: "12", check: "6" },
    claims, stds, cases, clues, seq: 1005,
  }
}

/* ═════════════════════ 3. 江宁区政务服务数据管理局（档位2：相机绑行政区划到街道，无网格、无街巷） ═════════════════════ */

export function seedJN(): TenantState {
  const roles: RoleDef[] = [
    { id: "r-n-acceptor", name: "中心受理员", desc: "向 Agent 认领待受理件，按相机所属行政街道派发责任单位（无网格图层）", menus: [M.dash, M.rt, M.arch, M.stat, M.wb], liveTabs: ["accept"], statTabs: [...ALL_STAT_TABS], appModules: APP_MGR, configPages: [], actions: ["accept:dispatch", "accept:void_apply", "app:event_view"] },
    { id: "r-n-unit", name: "街道综合处置员", desc: "街道外勤处置：App 端现场处置反馈", menus: [M.rt], liveTabs: ["dispose", "verify"], statTabs: [], appModules: APP_TASK_ONLY, configPages: [], actions: ["dispose:execute", "dispose:return_accept", "dispose:void_apply", "verify:supplement"] },
    { id: "r-n-final", name: "区核查终审员", desc: "向 Agent 认领待核查与作废审核件", menus: [M.dash, M.rt, M.arch, M.stat, M.wb], liveTabs: ["verify", "voidreview"], statTabs: ["process", "quality"], appModules: APP_MGR, configPages: [], actions: ["verify:approve_close", "verify:approve_void", "app:event_view"] },
    { id: "r-n-admin", name: "客户管理员", desc: "租户配置管理员", menus: [M.dash, M.rt, M.arch, M.stat, M.wb, M.cfg], liveTabs: ["recognition", "accept", "dispose", "verify", "voidreview"], statTabs: [...ALL_STAT_TABS], appModules: APP_MGR, configPages: [...ALL_CFG_PAGES], actions: ["app:event_view"] },
  ]
  const orgs: OrgNode[] = [
    { id: "o-n-root", name: "江宁区政务服务数据管理局", type: "区", parentId: null },
    { id: "o-n-ds", name: "东山街道", type: "街道", parentId: "o-n-root" },
    { id: "o-n-ml", name: "秣陵街道", type: "街道", parentId: "o-n-root" },
    { id: "o-n-ql", name: "麒麟街道", type: "街道", parentId: "o-n-root" },
    { id: "o-n-hw", name: "江宁环卫集团", type: "委办局", parentId: "o-n-root" },
  ]
  const posts: Post[] = [
    { id: "p-n-acc", name: "区受理岗", orgId: "o-n-root", roleId: "r-n-acceptor", events: [{ level: "all" }], areas: ["江宁区"] },
    { id: "p-n-ds", name: "东山综合处置岗", orgId: "o-n-ds", roleId: "r-n-unit", events: [{ level: "all" }], areas: ["东山街道"] },
    { id: "p-n-ml", name: "秣陵综合处置岗", orgId: "o-n-ml", roleId: "r-n-unit", events: [{ level: "all" }], areas: ["秣陵街道"] },
    { id: "p-n-ql", name: "麒麟综合处置岗", orgId: "o-n-ql", roleId: "r-n-unit", events: [{ level: "all" }], areas: ["麒麟街道"] },
    { id: "p-n-hw", name: "环卫直属清运岗", orgId: "o-n-hw", roleId: "r-n-unit", events: [{ level: "major", value: "市容环境" }], areas: ["江宁区"] },
    { id: "p-n-fin", name: "区核查终审岗", orgId: "o-n-root", roleId: "r-n-final", events: [{ level: "all" }], areas: ["江宁区"] },
    { id: "p-n-adm", name: "区管理员岗", orgId: "o-n-root", roleId: "r-n-admin", events: [{ level: "all" }], areas: ["江宁区"] },
  ]
  const accounts: Account[] = [
    { id: "u-n-liufang", name: "刘芳", phone: "13701000001", orgId: "o-n-root", postId: "p-n-acc", status: "启用" },
    { id: "u-n-sunlin", name: "孙琳", phone: "13701000000", orgId: "o-n-root", postId: "p-n-adm", status: "启用" },
    { id: "u-n-liujun", name: "刘俊", phone: "13701000002", orgId: "o-n-ds", postId: "p-n-ds", status: "启用" },
    { id: "u-n-zhangwei", name: "张伟", phone: "13701000004", orgId: "o-n-ml", postId: "p-n-ml", status: "启用" },
    { id: "u-n-zhaogang", name: "赵刚", phone: "13701000003", orgId: "o-n-root", postId: "p-n-fin", status: "启用" },
  ]
  const rules: Rule[] = [
    { id: "rl-n-1", source: "摄像头识别", event: { level: "all" }, events: [{ level: "all" }], area: "不限", path: "大循环", org: "auto_spatial" },
    { id: "rl-n-2", source: "消防上报", event: { level: "all" }, events: [{ level: "all" }], area: "江宁区", path: "大循环", org: "auto_spatial" },
  ]
  const slas: SlaRow[] = [
    { id: "sl-n-1", events: [{ level: "minor", value: "垃圾满溢" }], disposal: "4", check: "2" },
    { id: "sl-n-2", events: [{ level: "minor", value: "消防通道堵塞" }], disposal: "2", check: "1" },
  ]
  const claims: ClaimRow[] = [
    { id: "accept", todo: "待受理（立案派发池）", roleHint: "中心受理角色", count: 3, reclaimMinutes: 30, autoReclaim: true },
    { id: "check", todo: "待核查（终审结案池）", roleHint: "核查终审角色", count: 3, reclaimMinutes: 45, autoReclaim: true },
    { id: "void", todo: "待作废审核（作废裁定池）", roleHint: "核查终审角色", count: 3, reclaimMinutes: 60, autoReclaim: true },
  ]
  const stds = stdRows([
    ["市容环境", "垃圾满溢", "收集点垃圾满溢外溢未及时清运", "清运前、清运后照片"],
    ["街面秩序", "店外经营", "沿街店铺跨门占道外摆经营", "整改前、整改后照片"],
    ["道路与安全", "消防通道堵塞", "消防通道被车辆或杂物阻断", "清理前、清理后照片"],
  ])
  const cases: CaseRec[] = [
    mkCase({
      id: "JN-2026-3001", sources: [src("摄像头识别", "SRC-C401", [img("trash-during"), img("trash-before")], hAgo(1))],
      source: "摄像头识别", type: { category: "市容环境", major: "市容环境", minor: "垃圾满溢" },
      level: "一般", locationDesc: "双龙大道 1599 号小区西门收集点", spatialUnit: "秣陵街道", path: "大循环",
      status: "PENDING_ACCEPT", subStage: "ACCEPT_POOL", createdAt: hAgo(1),
      camera: "双龙大道-北-08 相机", hasCoords: true,
      ruleNote: "相机绑定行政区划：秣陵街道 → 自动预填承办：秣陵街道（无网格图层）",
      sla: [seg("处置", "处置轮次1", hAgo(1), null)],
      timeline: [trace(hAgo(1), "sys", "AI 相机", "识别上报入池", "相机归属：秣陵街道")],
    }),
    mkCase({
      id: "JN-2026-3003", sources: [src("摄像头识别", "SRC-C402", [img("work-before")], hAgo(0.7))],
      source: "摄像头识别", type: { category: "道路与安全", major: "道路与安全", minor: "消防通道堵塞" },
      level: "较重", locationDesc: "金箔路 188 号消防登高面通道", spatialUnit: "东山街道", path: "大循环",
      status: "PENDING_ACCEPT", subStage: "ACCEPT_POOL", createdAt: hAgo(0.7),
      camera: "金箔路-南-03 相机", hasCoords: true,
      ruleNote: "相机绑定行政区划：东山街道 → 自动预填承办：东山街道",
      sla: [seg("处置", "处置轮次1", hAgo(0.7), null)],
      timeline: [trace(hAgo(0.7), "sys", "AI 相机", "识别上报入池", "相机归属：东山街道")],
    }),
    mkCase({
      id: "JN-2026-3002", sources: [src("摄像头识别", "SRC-C404", [img("trash-during"), img("trash-before")], hAgo(3))],
      source: "摄像头识别", type: { category: "市容环境", major: "市容环境", minor: "垃圾满溢" },
      level: "一般", locationDesc: "东山街道金箔路 26 号商铺门前", spatialUnit: "东山街道", path: "大循环",
      status: "PENDING_VERIFY", subStage: "VERIFY_DISTRICT_CLOSE", createdAt: hAgo(3),
      acceptorId: "u-n-liufang", orgId: "o-n-ds", postId: "p-n-ds", handlerId: "u-n-liujun",
      camera: "金箔路-南-03 相机", hasCoords: true,
      disposeRounds: 1,
      rounds: [{ round: 1, handlerId: "u-n-liujun", at: hAgo(1.5), note: "已安排环卫清运完毕，门前恢复整洁。", imgs: [img("trash-after")], aiDrafted: true }],
      aiVerdict: { text: "同机位实时比对：金箔路 26 号门前垃圾已清离干净。", suggestion: "建议确认完成并结案", at: hAgo(1.4) },
      sla: [seg("处置", "处置轮次1", hAgo(2.5), hAgo(1.5)), seg("核查", "结案审核", hAgo(1.5), null)],
      timeline: [
        trace(hAgo(3), "sys", "AI 相机", "识别上报", ""),
        trace(hAgo(2.5), "u-n-liufang", "刘芳", "受理派发", "东山街道"),
        trace(hAgo(1.5), "u-n-liujun", "刘俊", "App 提交处置结果", "进入 Agent 待核查池"),
      ],
    }),
    mkCase({
      id: "JN-2026-3004", sources: [src("摄像头识别", "SRC-C409", [img("stall-during")], hAgo(2.2))],
      source: "摄像头识别", type: { category: "街面秩序", major: "街面秩序", minor: "店外经营" },
      level: "一般", locationDesc: "胜太路地铁口商业街南侧", spatialUnit: "秣陵街道", path: "大循环",
      status: "PENDING_DISPOSE", subStage: "DISPOSE_DOING", createdAt: hAgo(2.2),
      acceptorId: "u-n-liufang", orgId: "o-n-ml", postId: "p-n-ml", handlerId: "u-n-zhangwei",
      camera: "胜太路商业街-05 相机", hasCoords: true,
      sla: [seg("处置", "处置轮次1", hAgo(1.8), null)],
      timeline: [trace(hAgo(2.2), "sys", "AI 相机", "识别上报", ""), trace(hAgo(1.8), "u-n-liufang", "刘芳", "受理派发", "秣陵街道")],
    }),
  ]
  const clues: ClueRec[] = [
    { id: "CL-N401", camera: "东山北路点位-01 相机", minor: "消防通道堵塞", major: "道路与安全", category: "道路与安全", locationDesc: "东山北路地铁口消防通道", spatialUnit: "东山街道", at: hAgo(0.5), imgs: [img("work-before")], aiHint: "社会车辆违停阻断消防通道（相机绑定：东山街道）", status: "待审核" },
  ]
  return {
    meta: { id: "jn", name: "江宁区政务服务数据管理局", template: "city", rootArea: "江宁区", spatialLabel: "负责的行政区", localClosedLabel: "街道闭环", hasSubArea: true, unitTerm: "街道", hasGridMap: false },
    orgs, roles, posts, accounts, rules, slas,
    defaultSla: { enabled: false, disposal: "24", check: "12" },
    claims, stds, cases, clues, seq: 3005,
  }
}

/** 平台超管租户 */
function seedSuper(customers: CustomerRec[]): TenantState {
  return {
    meta: { id: "seetime", name: "SeeTime 平台运营（超管）", template: "city", rootArea: "平台", spatialLabel: "负责的行政区", localClosedLabel: "属地闭环", hasGridMap: false },
    orgs: [{ id: "o-super", name: "SeeTime 平台运营中心", type: "科室", parentId: null }],
    roles: [{ id: "r-super", name: "平台超管", menus: ["config"], liveTabs: [], appModules: APP_MGR, configPages: [], actions: [] }],
    posts: [{ id: "p-super", name: "平台超管岗", orgId: "o-super", roleId: "r-super", events: [], areas: [] }],
    accounts: [{ id: "u-super", name: "平台超管", phone: "13900000000", orgId: "o-super", postId: "p-super", status: "启用" }],
    rules: [], slas: [], claims: [], stds: [], cases: [], clues: [], seq: 1, customers,
  }
}

export function buildTenant(
  template: TenantTemplate,
  id: string,
  name: string,
  init?: Partial<CustomerRec>,
): TenantState {
  const base = template === "scenic" ? seedJHS() : template === "light" ? seedJN() : seedDC()
  const spatial = init?.spatialMode ?? (template === "scenic" ? "flat" : template === "light" ? "subarea" : "grid")
  const hasSubArea = spatial !== "flat"
  const hasGridMap = spatial === "grid"
  const preset = init?.workflowPreset ?? (template === "scenic" ? "scenic_dual" : template === "light" ? "single_center" : "city_dual")

  const workflows =
    preset === "city_dual"
      ? [
          {
            id: "wf-main",
            name: "中心办理（区级大循环）",
            loopPath: "大循环" as const,
            entryMode: "center_accept" as const,
            enableDutyReview: true,
            verifyLevel: "two_stage_strict" as const,
            enableFieldCheck: true,
            enableStrictVoid: true,
            kpiScope: "global_kpi" as const,
            enabled: true,
          },
          {
            id: "wf-fast",
            name: "快速办理（属地小循环）",
            loopPath: "小循环" as const,
            entryMode: "auto_dispatch" as const,
            verifyLevel: "local_single" as const,
            kpiScope: "local_only" as const,
            enabled: true,
          },
        ]
      : preset === "scenic_dual"
        ? [
            {
              id: "wf-main",
              name: "中心重点督办",
              loopPath: "大循环" as const,
              entryMode: "center_accept" as const,
              enableDutyReview: false,
              verifyLevel: "center_single" as const,
              enableFieldCheck: false,
              enableStrictVoid: false,
              kpiScope: "global_kpi" as const,
              enabled: true,
            },
            {
              id: "wf-fast",
              name: "部门日常快处",
              loopPath: "小循环" as const,
              entryMode: "auto_dispatch" as const,
              verifyLevel: "local_single" as const,
              kpiScope: "global_kpi" as const,
              enabled: true,
            },
          ]
        : [
            {
              id: "wf-main",
              name: "中心统一受理",
              loopPath: "大循环" as const,
              entryMode: "center_accept" as const,
              enableDutyReview: false,
              verifyLevel: "center_single" as const,
              enableFieldCheck: false,
              enableStrictVoid: false,
              kpiScope: "global_kpi" as const,
              enabled: true,
            },
            {
              id: "wf-fast",
              name: "快速办理",
              loopPath: "小循环" as const,
              entryMode: "auto_dispatch" as const,
              verifyLevel: "local_single" as const,
              kpiScope: "local_only" as const,
              enabled: false,
            },
          ]

  const allCatalog: [string, string, string, string][] = [
    ["市容环境", "垃圾满溢", "桶站垃圾满溢外溢超过桶容量 1/3，或散落地面超过 2㎡", "清运前、清运后同角度照片"],
    ["市容环境", "生活垃圾", "道路、胡同及公共区域散落袋装或暴露生活垃圾", "清理前、清理后同角度照片"],
    ["市容环境", "绿地脏乱", "绿地内垃圾滞留、暴露渣土未及时清理", "清理前、清理后现场照片"],
    ["市容环境", "废弃家具设备", "公共空间违规弃置大件旧家具、床垫或废弃设备", "清运前、清运后同角度照片"],
    ["街面秩序", "店外经营", "沿街商铺超出门前经营线摆放商品或经营设施", "整改前、整改后同角度照片"],
    ["街面秩序", "流动摊贩", "占用城市道路、广场等公共空间无照流动经营", "劝离前、劝离后现场照片"],
    ["街面秩序", "共享单车占道", "共享单车无序淤积占用盲道、人行道或路口通道", "规整清运前后对比照片"],
    ["道路与安全", "消防通道堵塞", "消防通道、疏散通道被车辆或杂物完全阻断", "清理前、清理后现场照片"],
    ["道路与安全", "机动车乱停放", "机动车未按规定停放，占压人行道或消防通道", "违停取证照、整改后照片"],
    ["景区环卫", "枯枝落叶堆积", "枯枝落叶堆积超 5㎡ 或阻塞游道", "清理前、清理后照片"],
    ["设施安全", "栈道护栏破损", "栈道、护栏松动破损存在坠落风险", "围挡警示照、修复后照片"],
  ]

  let nextStds = base.stds
  if (init?.subscribedMinors && init.subscribedMinors.length > 0) {
    const picked = allCatalog.filter(([, mn]) => init.subscribedMinors!.includes(mn))
    if (picked.length > 0) {
      const firstDept = base.orgs.find(o => o.parentId !== null)?.id ?? "manual"
      nextStds = stdRows(picked).map(s => ({
        ...s,
        defaultOrgSpec: hasSubArea ? "auto_spatial" : firstDept,
        defaultPath: s.minor.includes("消防") || s.minor.includes("护栏") ? "大循环" : (preset === "single_center" ? "大循环" : "小循环"),
      }))
    }
  }

  return {
    ...base,
    meta: {
      ...base.meta,
      id,
      name,
      rootArea: name.replace(/(城市管理指挥中心|政务服务数据管理局|管委会)$/, "") || base.meta.rootArea,
      hasSubArea,
      hasGridMap,
    },
    stds: nextStds,
    workflows,
  }
}

export function buildInitialState(): V20State {
  const customers: CustomerRec[] = [
    {
      id: "dc",
      name: "东城区城市管理指挥中心",
      template: "city",
      createdAt: hAgo(24 * 90),
      contactName: "王倩",
      contactPhone: "13801000009",
      city: "北京市",
      cameraSource: "东城政务视频专网（GB28181）",
      cameraScope: "北京市 / 东城区（全区 17 街道）",
      expireDate: "2027-12-31",
      adminName: "王倩",
      status: "启用",
      spatialMode: "grid",
      workflowPreset: "city_dual",
      subscribedMinors: [
        "垃圾满溢", "生活垃圾", "绿地脏乱", "废弃家具设备", "建筑垃圾", "道路不洁",
        "店外经营", "流动摊贩", "共享单车占道", "非机动车乱停", "违规户外广告", "道路施工",
        "消防通道堵塞", "机动车乱停放", "道路积水",
      ],
      enabledMenus: ["dashboard", "realtime", "archive", "statistics", "workbench", "config"],
    },
    {
      id: "jhs",
      name: "九华山风景区管委会",
      template: "scenic",
      createdAt: hAgo(24 * 45),
      contactName: "周涛",
      contactPhone: "13901000000",
      city: "池州市",
      cameraSource: "景区高点+游道监控平台",
      cameraScope: "安徽省 / 池州市 / 九华山风景区",
      expireDate: "2027-06-30",
      adminName: "周涛",
      status: "启用",
      spatialMode: "flat",
      workflowPreset: "scenic_dual",
      subscribedMinors: ["垃圾满溢", "枯枝落叶堆积", "生活垃圾", "店外经营", "流动摊贩", "栈道护栏破损", "人员聚集"],
      enabledMenus: ["dashboard", "realtime", "archive", "statistics", "workbench", "config"],
    },
    {
      id: "jn",
      name: "江宁区政务服务数据管理局",
      template: "light",
      createdAt: hAgo(24 * 20),
      contactName: "孙琳",
      contactPhone: "13701000000",
      city: "南京市",
      cameraSource: "江宁雪亮工程共享平台",
      cameraScope: "江苏省 / 南京市 / 江宁区",
      expireDate: "2027-09-30",
      adminName: "孙琳",
      status: "启用",
      spatialMode: "subarea",
      workflowPreset: "single_center",
      subscribedMinors: ["垃圾满溢", "店外经营", "消防通道堵塞"],
      enabledMenus: ["dashboard", "realtime", "archive", "statistics", "workbench", "config"],
    },
  ]
  return appendDchAdd01({
    rev: 1,
    tenants: { dc: seedDC(), jhs: seedJHS(), jn: seedJN(), seetime: seedSuper(customers) },
    currentTenantId: "dc",
    webAccountId: "u-wangqian",
    appAccountId: "u-wanglei",
    appOpen: false,
    appFocusCaseId: null,
  })
}

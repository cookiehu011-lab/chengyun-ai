// V2.0 核心领域模型：三层解耦配置、14+1 原子动作、双端功能权限、两级事件标准与 Agent 认领回收引擎
// 严格对照《01-状态机与14项动作交互规格.md》及最新对齐方案实现。

/* ───────────────────────── 租户与模板 ───────────────────────── */

export type TenantTemplate = "city" | "scenic" | "light"

export interface TenantMeta {
  id: string
  name: string
  template: TenantTemplate
  /** 空间根区域名称（东城区 / 九华山全山 / 江宁区） */
  rootArea: string
  /** 空间单元展示名（负责的行政区 / 负责的片区） */
  spatialLabel: string
  /** 结果「街道闭环」在景区下自适应显示为「属地闭环」 */
  localClosedLabel: string
  /** 是否启用一级地理管理辖区划分（城区为标准行政街道/乡镇，景区为游览片区；无片区景区设为 false，按全域+职能部门运行） */
  hasSubArea?: boolean
  /** 一级管理辖区称谓（如 "街道" | "片区"） */
  unitTerm?: string
  /** 是否具备责任网格与街巷 GIS 图层（仅 hasSubArea !== false 时有效，如东城区为 true） */
  hasGridMap?: boolean
}

export type SpatialTier = "grid" | "subarea" | "flat"

/** 解析租户当前所处的空间能力档位：grid(有网格+街道) | subarea(仅到街道/片区) | flat(无片区无网格·仅相机+承办部门) */
export function spatialTierOf(meta?: TenantMeta): SpatialTier {
  if (!meta) return "grid"
  if (meta.hasSubArea === false) return "flat"
  if (meta.hasGridMap) return "grid"
  return "subarea"
}

/* ───────────────────────── 三层解耦配置 ───────────────────────── */

/** 组织类型随模板自适应 */
export type OrgType =
  | "区" | "街道" | "委办局" | "社区" | "科室"           // 城市治理
  | "运营中心" | "游览片区" | "专业部门" | "一线班组"     // 智慧景区
  | "直属单位"                                          // 轻量直派

export interface OrgNode {
  id: string
  name: string
  type: OrgType
  parentId: string | null
}

/** 事件引用：全平台统一收敛为「全部事件 / 大类 / 小类」（保留 category/none 仅作历史兼容） */
export type EventRef =
  | { level: "all" }
  | { level: "none" }
  | { level: "category"; value: string }
  | { level: "major"; value: string }
  | { level: "minor"; value: string }

/** Web 一级功能菜单 */
export type MenuId = "dashboard" | "realtime" | "archive" | "statistics" | "workbench" | "config"
/** AI实时治理页签 */
export type LiveTabId = "recognition" | "accept" | "dispose" | "verify" | "voidreview"
/** AI统计二级页签 */
export type StatTabId = "overview" | "events" | "process" | "quality"
/** 治理配置二级页面 */
export type ConfigPageId = "org" | "role" | "account" | "workflow" | "events" | "claim"
/** 治理 App 端功能模块（态势类：首页/预警/Chat/统计；作业类：概览/任务） */
export type AppModuleId = "app_home" | "app_warn" | "app_chat" | "app_stats" | "app_overview" | "app_task"

/** 原子动作编码（Web 与 App 核查/处置独立开关） */
export type ActionCode =
  | "clue:audit"
  | "accept:dispatch"
  | "accept:review"
  | "accept:void_apply"
  | "dispose:execute"
  | "dispose:return_accept"
  | "dispose:void_apply"
  | "verify:self_check"
  | "verify:apply_close"
  | "verify:supplement"
  | "verify:field_feedback"
  | "verify:approve_close"
  | "verify:approve_void"
  | "verify:local_close"
  | "dispose:escalate"
  | "app:warn_dispatch"
  | "app:report"
  | "app:dispose_supplement"
  | "app:dispose_void_apply"
  | "app:verify_self_check"
  | "app:verify_apply_close"
  | "app:verify_local_close"

export interface ActionDef {
  code: ActionCode
  name: string
  desc: string
  /** 角色编辑抽屉中的分组 */
  group: "受理" | "处置" | "核查" | "跨级"
  /** 动作执行端侧标识 */
  platform: "Web" | "App" | "双端"
}

/** 纯能力角色模板：不绑组织、不绑事件、不绑区域 */
export interface RoleDef {
  id: string
  name: string
  desc?: string
  /** Web 功能权限：一级菜单勾选 */
  menus: MenuId[]
  /** Web 实时治理可见页签 */
  liveTabs: LiveTabId[]
  /** Web AI统计可见二级页签（未设默认全部） */
  statTabs?: StatTabId[]
  /** 治理 App 端可见功能模块 */
  appModules?: AppModuleId[]
  configPages: string[]
  /** 业务原子操作权限 */
  actions: ActionCode[]
}

export interface Post {
  id: string
  name: string
  orgId: string
  roleId: string
  /** 负责的事件（结构化大类/小类或全部事件） */
  events: EventRef[]
  /** 负责的空间单元（具体街道/片区或根区域），与组织树严格分开 */
  areas: string[]
}

export interface Account {
  id: string
  name: string
  /** 11 位手机号，租户内唯一 */
  phone: string
  orgId: string
  /** 现网兼容：账号直接绑定角色（兼容读取旧 postId 映射） */
  roleId?: string
  /** 旧字段仅保留作种子兼容，前台已去必建岗位化 */
  postId?: string
  /** 可选责任收缩：可承办事件范围（未设或含 all 视为全部事件） */
  allowedEvents?: EventRef[]
  /** 可选责任收缩：可承办空间/相机范围（未设视为继承所属组织辖区） */
  allowedAreas?: string[]
  status: "启用" | "停用"
}

/** 事件标准：全平台统一「大类 + 小类」两级，并直接绑定默认办理路径与默认责任归属 */
export interface StdRow {
  id: string
  category: string
  major: string
  minor: string
  criteria: string
  materials: string
  status: "启用" | "停用"
  /** 默认办理路径：大循环(仅走中心统筹/重点督办) | 小循环(优先属地/部门快处) */
  defaultPath?: LoopPath
  /** 默认责任归属："auto_spatial"(按发生地匹配属地单位) | "manual"(待中心人工定责) | 具体组织 id */
  defaultOrgSpec?: string
}

/** 三积木处置流程配置卡（城市与景区统一流程底座） */
export interface WorkflowProfile {
  id: string
  name: string
  loopPath: LoopPath
  /** 积木 1：入口方式 */
  entryMode: "auto_dispatch" | "center_accept"
  enableDutyReview?: boolean
  /** 积木 2：核查层级 */
  verifyLevel: "zero" | "local_single" | "center_single" | "two_stage_strict"
  enableFieldCheck?: boolean
  enableStrictVoid?: boolean
  /** 积木 3：考核统计归属 */
  kpiScope: "global_kpi" | "local_only"
  enabled: boolean
}

/** 两道全局确定性 AND 分流门控 */
export interface RoutingGates {
  /** 门控 1：强制进中心统筹审核的来源渠道 */
  forceCenterSources: string[]
  /** 门控 2：已开通属地快处（小循环）的一级辖区街道/片区名单（无片区景区默认全域开通） */
  enabledFastLoopAreas: string[]
}

export type LoopPath = "大循环" | "小循环"

/**
 * 派发规则：
 * - events 支持多选大类/小类（保留 event 字段作单值读取兼容）
 * - org 取值："auto_spatial"（自动匹配事件所在属地街道/片区） | "manual"（交由受理员人工指定） | 具体组织 id
 */
export interface Rule {
  id: string
  source: string
  event: EventRef
  events?: EventRef[]
  /** "不限" | 根区域 | 具体街道/片区 */
  area: string
  path: LoopPath
  /** 组织 id | "auto_spatial" | "manual" */
  org: string
}

export interface SlaRow {
  id: string
  events: EventRef[]
  /** 小时数，空串表示不限定 */
  disposal: string
  check: string
}

export interface DefaultSlaConfig {
  enabled: boolean
  disposal: string
  check: string
}

export interface ClaimRow {
  id: "accept" | "check" | "void"
  todo: string
  roleHint?: string
  /** 每次认领件数上限 */
  count: number
  /** 认领后超时未处理自动收回时长（分钟） */
  reclaimMinutes: number
  /** 是否启用超时自动回收 */
  autoReclaim: boolean
}

/* ───────────────────────── 案件状态机 ───────────────────────── */

/** 对外 4 个标准等待状态 + 线索池 */
export type MainStatus = "PENDING_ACCEPT" | "PENDING_DISPOSE" | "PENDING_VERIFY" | "ENDED" | "CLUE_POOL"

/** 内部子阶段（驱动按钮渲染与回退落点） */
export type SubStage =
  // 待受理
  | "ACCEPT_POOL"            // ① 待受理池（未领取）
  | "ACCEPT_HANDLING"        // ① 受理与派发办理中
  | "ACCEPT_DUTY_REVIEW"     // 转值班长审核
  | "ACCEPT_VOID_REVIEW"     // ①→⑤ 受理期审作废（对外仍为待受理）
  // 待处置
  | "DISPOSE_WAIT_CLAIM"     // ② 待岗位认领池
  | "DISPOSE_DOING"          // ③ 处置中
  // 待核查
  | "VERIFY_UNIT_SELF"           // 待本单位自核
  | "VERIFY_WAIT_APPLY_CLOSE"    // 自核通过待申请结案
  | "VERIFY_DISTRICT_CLOSE"      // ④ 区级审核结案
  | "VERIFY_WAIT_SUPPLEMENT"     // ④缺材料 → 原单位补齐（状态仍待核查）
  | "VERIFY_FIELD_CHECK"         // 外场核查（核查计时暂停）
  | "VERIFY_VOID_REVIEW"         // ③/④→⑤ 审作废（对外仍待核查）
  | "VERIFY_LOCAL_LOOP"          // 小循环·待负责人核查
  // 结束
  | "ENDED_ARCHIVE"

/** 已结束的 5 类结构化结果码 */
export type CloseResult = "CLOSED" | "VOIDED" | "INVALID" | "LOCAL_CLOSED" | "SPECIAL_NO_ISSUE"

/** 作废申请来源（决定驳回后的精准归位）；FROM_REPEAT 表示重复立案作废（关联保留主案） */
export type VoidOrigin = "FROM_ACCEPT" | "FROM_DISPOSE" | "FROM_CLOSE_REVIEW" | "FROM_REPEAT"

export const STATUS_LABEL: Record<MainStatus, string> = {
  PENDING_ACCEPT: "待受理",
  PENDING_DISPOSE: "待处置",
  PENDING_VERIFY: "待核查",
  ENDED: "已结束",
  CLUE_POOL: "全量识别",
}

export const SUBSTAGE_LABEL: Record<SubStage, string> = {
  ACCEPT_POOL: "待认领受理",
  ACCEPT_HANDLING: "待立案派发",
  ACCEPT_DUTY_REVIEW: "值班长复核",
  ACCEPT_VOID_REVIEW: "待作废审核",
  DISPOSE_WAIT_CLAIM: "待App认领",
  DISPOSE_DOING: "现场处置中",
  VERIFY_UNIT_SELF: "待本单位自核",
  VERIFY_WAIT_APPLY_CLOSE: "待申请结案",
  VERIFY_DISTRICT_CLOSE: "待结案核查",
  VERIFY_WAIT_SUPPLEMENT: "待补齐材料",
  VERIFY_FIELD_CHECK: "待核查上报",
  VERIFY_VOID_REVIEW: "待作废审核",
  VERIFY_LOCAL_LOOP: "待属地核查",
  ENDED_ARCHIVE: "已归档",
}

export const RESULT_LABEL: Record<CloseResult, string> = {
  CLOSED: "结案",
  VOIDED: "作废",
  INVALID: "无效",
  LOCAL_CLOSED: "街道闭环",
  SPECIAL_NO_ISSUE: "专项无问题",
}

export const ACTION_DEFS: ActionDef[] = [
  { code: "clue:audit", name: "判有效 / 判无效", desc: "全量识别线索判有效或判无效", group: "受理", platform: "Web" },
  { code: "accept:dispatch", name: "确认立案并派发", desc: "向 Agent 认领待受理件，核定信息并确认立案并派发（含不予立案、自然消散结案）", group: "受理", platform: "Web" },
  { code: "accept:review", name: "值班长复核", desc: "复核疑难受理工单并给出派发裁定", group: "受理", platform: "Web" },
  { code: "accept:void_apply", name: "申请作废（受理）", desc: "待受理阶段发起作废申请（含重复立案关联主案）", group: "受理", platform: "Web" },
  { code: "dispose:execute", name: "提交处置反馈", desc: "在治理 App 认领任务、现场拍照取证并提交处置反馈", group: "处置", platform: "App" },
  { code: "dispose:return_accept", name: "不在本辖区·退回改派", desc: "待处置核实非本辖区问题，申请退回中心改派", group: "处置", platform: "Web" },
  { code: "dispose:void_apply", name: "申请作废（处置）", desc: "客观无法处置时发起作废申请并暂停处置计时", group: "处置", platform: "双端" },
  { code: "verify:self_check", name: "自核通过 / 退回重做", desc: "待核查中本单位对一线处置回传执行自核通过或退回一线重做", group: "核查", platform: "双端" },
  { code: "verify:apply_close", name: "提交结案申请", desc: "本单位自核通过后正式向中心提交结案申请", group: "核查", platform: "双端" },
  { code: "verify:supplement", name: "提交补齐材料", desc: "承接中心缺材料要求，补传同角度照片并提交补齐材料", group: "核查", platform: "双端" },
  { code: "verify:field_feedback", name: "现场核查上报", desc: "在治理 App 执行外场实勘核查上报，并支持监督员巡查主动拍照上报", group: "核查", platform: "App" },
  { code: "verify:approve_close", name: "确认完成并结案", desc: "向 Agent 认领待核查件，比对影像后确认完成并结案（含退回重做、派发外场核查、要求补拍）", group: "核查", platform: "Web" },
  { code: "verify:approve_void", name: "批准作废 / 驳回作废申请", desc: "向 Agent 认领待作废件，审批批准作废或驳回作废申请（禁自审）", group: "核查", platform: "Web" },
  { code: "verify:local_close", name: "确认属地闭环", desc: "属地负责人核查确认属地闭环或退回重做（Web + App 双端生效）", group: "核查", platform: "双端" },
  { code: "dispose:escalate", name: "转上级中心协调", desc: "超出属地权限时转上级中心协调派发", group: "跨级", platform: "Web" },
  { code: "app:warn_dispatch", name: "派发处置（App预警）", desc: "在治理 App 预警详情对本辖区『发生中』事件弹窗配置派发处置", group: "受理", platform: "App" },
  { code: "app:report", name: "监督员上报（App）", desc: "在治理 App 发起快速上报并追踪我的上报进度", group: "受理", platform: "App" },
  { code: "app:dispose_supplement", name: "提交补齐材料（App）", desc: "在治理 App 补传同角度照片并提交补齐材料", group: "处置", platform: "App" },
  { code: "app:dispose_void_apply", name: "申请作废（App处置）", desc: "在治理 App 处置环节发起作废申请", group: "处置", platform: "App" },
  { code: "app:verify_self_check", name: "自核通过 / 退回重做（App）", desc: "在治理 App 对本单位处置回传执行自核通过或退回重做", group: "核查", platform: "App" },
  { code: "app:verify_apply_close", name: "提交结案申请（App）", desc: "在治理 App 向中心提交结案申请", group: "核查", platform: "App" },
  { code: "app:verify_local_close", name: "确认属地闭环（App）", desc: "在治理 App 对小循环件执行确认属地闭环或退回重做", group: "核查", platform: "App" },
]

/** 勾选 现场核查上报（外场实勘） 时自动置灰禁用的终审与主管审核动作（防自审闭环） */
export const FIELD_LOCKED_ACTIONS: ActionCode[] = [
  "verify:approve_close",
  "verify:approve_void",
  "verify:local_close",
  "app:verify_self_check",
  "app:verify_apply_close",
  "app:verify_local_close",
]

/* ───────────────────────── 案件与凭证 ───────────────────────── */

export type CaseSource =
  | "摄像头识别" | "消防上报" | "群众上报" | "监督员上报"
  | "中心登记" | "专项点位" | "街道自行发现" | "片区日常巡检" | "游客投诉上报"

/** 多源凭证：合案后主案保留多份来源卡片与各自源单号 */
export interface SourceRec {
  source: CaseSource
  /** 源单号（如 SRC-M092） */
  sourceNo: string
  reporter?: string
  at: number
  /** 发生中原图 */
  imgs: string[]
  desc?: string
}

/** 一轮处置回传（App 提交） */
export interface DisposeRound {
  round: number
  handlerId: string
  at: number
  note: string
  imgs: string[]
  aiDrafted?: boolean
}

/** 每轮独立的核查/AI 记录（不覆盖，全程留痕） */
export interface VerifyLog {
  id: string
  round: number
  stage: string
  actorId: string
  actorName: string
  action: string
  note?: string
  imgs?: string[]
  aiComment?: string
  at: number
}

/** 多部门协同备注 */
export interface CoordNote {
  id: string
  by: string
  org: string
  note: string
  at: number
}

/** SLA 计时账本分段 */
export interface SlaSegment {
  id: string
  kind: "处置" | "核查"
  label: string
  start: number
  end: number | null
  /** 暂停原因（作废审核 / 外场核查） */
  pausedBy?: "作废审核" | "外场核查"
}

/** 全程留痕时间线 */
export interface TraceEntry {
  id: string
  at: number
  actorId: string
  actorName: string
  action: string
  detail?: string
}

export interface FieldTask {
  required: string
  assignedById: string
  assignedAt: number
  assignedToId?: string
}

export interface CaseRec {
  id: string
  /** 多源凭证（合案后 ≥2） */
  sources: SourceRec[]
  source: CaseSource
  /** 本案被并入主案后的主案 id（合案从属单不再进入任何列表与统计） */
  mergedInto?: string
  type: { category: string; major: string; minor: string }
  level: "严重" | "较重" | "一般"
  locationDesc: string
  spatialUnit: string
  /** 所属网格名（仅开启网格地图的租户如东城区携带，如 永外-01网格） */
  gridName?: string
  path: LoopPath
  status: MainStatus
  subStage: SubStage
  result?: CloseResult
  createdAt: number
  endedAt?: number
  endedById?: string
  /** 受理认领与回流 */
  acceptorId?: string
  acceptClaimedAt?: number
  prevAcceptorId?: string
  /** 责任单位与旧岗位兼容字段 */
  orgId?: string
  postId?: string
  /** 派发方式：单位动态认领池 | 指定具体处置人 */
  dispatchMode?: "ORG_POOL" | "DIRECT_USER"
  /** 经办人接单时所属子组织快照（如具体社区/班组，后台自动快照供内部工作量统计） */
  assigneeOrgId?: string
  /** 处置 */
  handlerId?: string
  disposeRounds: number
  returnedCount: number
  rounds: DisposeRound[]
  /** 核查认领与回流 */
  selfCheckById?: string
  verifyReviewerId?: string
  verifyClaimedAt?: number
  prevVerifyReviewerId?: string
  supplementNote?: string
  fieldTask?: FieldTask
  fieldReturns: { byId: string; byName: string; at: number; note: string; imgs: string[] }[]
  /** 作废认领与来源 */
  voidOrigin?: VoidOrigin
  voidApplicantId?: string
  voidReason?: string
  voidReviewerId?: string
  voidClaimedAt?: number
  /** 定向回流标记（复核退回、补料回传、外场回传直达原经办人，免重领且免超时回池） */
  isReflow?: boolean
  reflowLabel?: string
  /** 当前 AI 核查比对卡 */
  aiVerdict?: { text: string; suggestion: string; at: number }
  /** 账本与留痕 */
  sla: SlaSegment[]
  verifyLogs: VerifyLog[]
  timeline: TraceEntry[]
  coordNotes: CoordNote[]
  /** 中心登记/线索判有效时的规则演算备注 */
  ruleNote?: string
  /** 疑似同案提示（待关联的其他在办案件 id） */
  suspectIds?: string[]
  /** 专项任务信息 */
  specialTask?: { name: string; points: string; scope: string }
  /** 绑定相机名称 */
  camera?: string
  /** 是否具备经纬度点坐标（AI 相机默认具备；人工上报无定位纯文字地址时为 false，隐藏地图入口） */
  hasCoords?: boolean
  /** 现场实时态势（发生中才允许在 App 预警详情发起掌上立案派发；已消散不予派发） */
  sceneState?: "发生中" | "已消散"
  /** 监督员主动上报人账号 ID（供 App 外场核查监督员查看「我的历史上报」） */
  reporterAccountId?: string
  /** 结案细分 */
  closeKind?: "核查结案" | "自然消散"
  /** 重复立案作废时关联的保留主案号 */
  repeatMainNo?: string
}

/** 全量识别线索池 */
export interface ClueRec {
  id: string
  source?: CaseSource
  sourceNo?: string
  camera?: string
  minor: string
  major: string
  category: string
  locationDesc: string
  spatialUnit: string
  at: number
  imgs: string[]
  aiHint: string
  status: "待审核" | "有效" | "无效"
  reason?: string
  caseId?: string
  mergedInto?: string
  mergedNote?: string
  sceneState?: "发生中" | "已消散"
}

/* ───────────────────────── 全局 Store ───────────────────────── */

export interface AiDirective {
  id: string
  title: string
  peakRange: string
  targetAreas: string[]
  issueSummary: string
  advice: string
  createdAt: number
  createdBy: string
  ackedAt?: number
  ackedBy?: string
}

export interface TenantState {
  meta: TenantMeta
  orgs: OrgNode[]
  roles: RoleDef[]
  posts: Post[]
  accounts: Account[]
  rules: Rule[]
  slas: SlaRow[]
  defaultSla?: DefaultSlaConfig
  claims: ClaimRow[]
  stds: StdRow[]
  cases: CaseRec[]
  clues: ClueRec[]
  seq: number
  customers?: CustomerRec[]
  /** 大屏 AI 预测一键下发至治理 App 的明日高峰预置巡查指令 */
  aiDirectives?: AiDirective[]
  /** 三积木处置流程配置卡列表 */
  workflows?: WorkflowProfile[]
  /** 两道全局确定性 AND 分流门控 */
  routingGates?: RoutingGates
}

export type WorkflowInitPreset = "single_center" | "city_dual" | "scenic_dual"

export interface CustomerRec {
  id: string
  name: string
  template: TenantTemplate
  createdAt: number
  contactName?: string
  contactPhone?: string
  city?: string
  cameraSource?: string
  cameraScope?: string
  expireDate?: string
  adminName?: string
  status?: "启用" | "停用"
  spatialMode?: SpatialTier
  workflowPreset?: WorkflowInitPreset
  subscribedMinors?: string[]
  enabledMenus?: MenuId[]
}

export interface V20State {
  rev: number
  tenants: Record<string, TenantState>
  currentTenantId: string
  webAccountId: string
  appAccountId: string
  appOpen: boolean
  /** Web 详情页唤起右侧 App 时自动定位的目标案号 */
  appFocusCaseId?: string | null
}

/* ───────────────────────── 派发规则演算 ───────────────────────── */

export type MatchStatus = "MATCHED" | "CONFLICT" | "UNMATCHED"

export interface MatchResult {
  status: MatchStatus
  path: LoopPath
  /** 解析后的实际组织 id / "manual" / "—" */
  org: string
  post: string
  postId?: string
  ruleSummary: string
  ruleId?: string
}

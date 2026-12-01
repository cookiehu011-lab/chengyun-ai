// V2.0 核心领域模型：三层解耦配置、14+1 原子动作、案件状态机与 SLA 计时账本
// 严格对照《01-状态机与14项动作交互规格.md》，禁止自行发明状态或合并回退落点。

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

/** 事件引用：全部事件（岗位）/ 不限（规则）/ 分类 / 大类 / 小类 */
export type EventRef =
  | { level: "all" }
  | { level: "none" }
  | { level: "category"; value: string }
  | { level: "major"; value: string }
  | { level: "minor"; value: string }

/** 一级功能菜单 */
export type MenuId = "dashboard" | "realtime" | "archive" | "statistics" | "workbench" | "config"
/** AI实时治理页签 */
export type LiveTabId = "recognition" | "accept" | "dispose" | "verify"

/** 0~14 共 15 项原子动作编码（见 01 文档第二节真值表） */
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

export interface ActionDef {
  code: ActionCode
  name: string
  /** 角色编辑抽屉中的分组 */
  group: "受理" | "处置" | "核查" | "跨级"
}

/** 纯能力角色模板：不绑组织、不绑事件、不绑区域 */
export interface RoleDef {
  id: string
  name: string
  /** 功能权限：一级/二级菜单勾选 */
  menus: MenuId[]
  liveTabs: LiveTabId[]
  configPages: string[]
  /** 操作权限：挂在 AI实时治理 下 */
  actions: ActionCode[]
}

export interface Post {
  id: string
  name: string
  orgId: string
  roleId: string
  /** 负责的事件 */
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
  postId: string
  status: "启用" | "停用"
}

export interface StdRow {
  id: string
  category: string
  major: string
  minor: string
  criteria: string
  materials: string
  status: "启用" | "停用"
}

export type LoopPath = "大循环" | "小循环"

export interface Rule {
  id: string
  source: string
  event: EventRef
  /** "不限" | 根区域 | 具体街道/片区 */
  area: string
  path: LoopPath
  /** 组织 id 或 "manual"（待人工派发） */
  org: string
}

export interface SlaRow {
  id: string
  events: EventRef[]
  /** 小时数，空串表示未填（至少填一项） */
  disposal: string
  check: string
}

export interface ClaimRow {
  id: "accept" | "check"
  todo: string
  count: number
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
  ACCEPT_POOL: "待领取受理",
  ACCEPT_HANDLING: "受理办理中",
  ACCEPT_DUTY_REVIEW: "待值班长复核",
  ACCEPT_VOID_REVIEW: "待审作废申请",
  DISPOSE_WAIT_CLAIM: "待岗位认领",
  DISPOSE_DOING: "处置中",
  VERIFY_UNIT_SELF: "待本单位自核",
  VERIFY_WAIT_APPLY_CLOSE: "自核通过·待申请结案",
  VERIFY_DISTRICT_CLOSE: "区级审核结案",
  VERIFY_WAIT_SUPPLEMENT: "待原单位补齐材料",
  VERIFY_FIELD_CHECK: "待外场核查回传",
  VERIFY_VOID_REVIEW: "待审作废申请",
  VERIFY_LOCAL_LOOP: "待负责人核查",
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
  { code: "clue:audit", name: "0. 线索有效性审核", group: "受理" },
  { code: "accept:dispatch", name: "1. 受理与派发", group: "受理" },
  { code: "accept:review", name: "2. 受理复核", group: "受理" },
  { code: "accept:void_apply", name: "3. 受理时申请作废", group: "受理" },
  { code: "dispose:execute", name: "4. 单位认领与处置", group: "处置" },
  { code: "dispose:return_accept", name: "5. 不在辖区退回", group: "处置" },
  { code: "dispose:void_apply", name: "6. 处置时申请作废", group: "处置" },
  { code: "verify:self_check", name: "7. 本单位自核查", group: "核查" },
  { code: "verify:apply_close", name: "8. 申请结案", group: "核查" },
  { code: "verify:supplement", name: "9. 退补材料提交", group: "核查" },
  { code: "verify:field_feedback", name: "10. 外场核查回传", group: "核查" },
  { code: "verify:approve_close", name: "11. 上级审核结案", group: "核查" },
  { code: "verify:approve_void", name: "12. 上级审核作废", group: "核查" },
  { code: "verify:local_close", name: "13. 属地闭环核查", group: "核查" },
  { code: "dispose:escalate", name: "14. 转上级大循环", group: "跨级" },
]

/** 勾选 10. 外场核查回传 时自动置灰禁用的终审与闭环动作 */
export const FIELD_LOCKED_ACTIONS: ActionCode[] = ["verify:approve_close", "verify:approve_void", "verify:local_close"]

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
  path: LoopPath
  status: MainStatus
  subStage: SubStage
  result?: CloseResult
  createdAt: number
  endedAt?: number
  endedById?: string
  /** 受理 */
  acceptorId?: string
  prevAcceptorId?: string
  /** 责任单位与命中岗位 */
  orgId?: string
  postId?: string
  /** 处置 */
  handlerId?: string
  disposeRounds: number
  returnedCount: number
  rounds: DisposeRound[]
  /** 核查 */
  selfCheckById?: string
  verifyReviewerId?: string
  supplementNote?: string
  fieldTask?: FieldTask
  fieldReturns: { byId: string; byName: string; at: number; note: string; imgs: string[] }[]
  /** 作废 */
  voidOrigin?: VoidOrigin
  voidApplicantId?: string
  voidReason?: string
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
  /** 专项任务信息（专项点位来源案件专用：任务名称/指定检查点位/检查范围要求） */
  specialTask?: { name: string; points: string; scope: string }
  /** 绑定相机名称（摄像头识别来源回填；消防/监督员/群众等人工上报案件无此字段） */
  camera?: string
  /** 结案细分（仅 result 为 CLOSED 时有意义）：核查结案 / 自然消散 */
  closeKind?: "核查结案" | "自然消散"
  /** 重复立案作废时关联的保留主案号 */
  repeatMainNo?: string
}

/** 全量识别线索池 */
export interface ClueRec {
  id: string
  /** 来源渠道（群众/监督员等人工上报线索无 camera 时必填；相机线索缺省为摄像头识别） */
  source?: CaseSource
  /** 外部源单号（如群众上报 SRC-M092）；未登记源单号的相机线索可省略 */
  sourceNo?: string
  /** 识别相机名称；群众/监督员等人工上报线索不设此字段 */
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
  /** 线索并入主案后的主案 id（并入后不再独立派单） */
  mergedInto?: string
  /** 并入时的备注（双方留痕） */
  mergedNote?: string
}

/* ───────────────────────── 全局 Store ───────────────────────── */

export interface TenantState {
  meta: TenantMeta
  orgs: OrgNode[]
  roles: RoleDef[]
  posts: Post[]
  accounts: Account[]
  rules: Rule[]
  slas: SlaRow[]
  claims: ClaimRow[]
  stds: StdRow[]
  cases: CaseRec[]
  clues: ClueRec[]
  /** 案号自增序号 */
  seq: number
  /** 平台超管：已创建客户 */
  customers?: CustomerRec[]
}

export interface CustomerRec {
  id: string
  name: string
  template: TenantTemplate
  createdAt: number
}

export interface V20State {
  rev: number
  tenants: Record<string, TenantState>
  currentTenantId: string
  webAccountId: string
  appAccountId: string
  appOpen: boolean
}

/* ───────────────────────── 派发规则演算 ───────────────────────── */

export type MatchStatus = "MATCHED" | "CONFLICT" | "UNMATCHED"

export interface MatchResult {
  status: MatchStatus
  path: LoopPath
  /** 组织 id / "manual" / "—" */
  org: string
  post: string
  postId?: string
  ruleSummary: string
  ruleId?: string
}

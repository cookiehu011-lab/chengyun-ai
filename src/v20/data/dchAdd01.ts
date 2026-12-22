// 东城城运 AI V2.0 · 增量事件数据批次 DCH-202612-ADD01
// 来源：附件 events.json + images/（仅追加至 dc 租户，按 case.id 幂等去重，不覆盖已有进度、账号或治理配置）
import type { CaseRec, SlaSegment, SourceRec, TraceEntry, V20State } from "../types"

export const DCH_ADD01_BATCH_ID = "DCH-202612-ADD01"

const MIN = 60_000
const imgPath = (sampleId: string, name: string) => `/event-images/dch-add/${sampleId}/${name}`

/** 解析 Asia/Shanghai 本地时间戳（精确到秒） */
function shTime(text: string): number {
  return new Date(`${text.replace(" ", "T")}+08:00`).getTime()
}

let _seq = 0
const nid = (p: string) => `${p}-dch01-${++_seq}`
const tr = (at: number, actorId: string, actorName: string, action: string, detail?: string): TraceEntry => ({
  id: nid("tr"), at, actorId, actorName, action, detail,
})
const seg = (kind: "处置" | "核查", label: string, start: number, end: number | null): SlaSegment => ({
  id: nid("seg"), kind, label, start, end,
})
const src = (sourceNo: string, imgs: string[], at: number, reporter: string, desc: string): SourceRec => ({
  source: "监督员上报", sourceNo, imgs, at, reporter, desc,
})

export interface DchSampleFeedbackAsset {
  sampleId: string
  imgs: string[]
  noteHint: string
}

/**
 * M01–M03 待用反馈素材：
 * 严禁加入全局 SAMPLE_IMGS，严禁写入 sources[0].imgs，确保处置前绝不提前展示。
 * 仅在 App 端打开「提交现场处置反馈」表单时按 sampleId 提供候选。
 */
export const DCH_ADD01_FEEDBACK_ASSETS: Record<string, DchSampleFeedbackAsset> = {
  M01: {
    sampleId: "M01",
    imgs: [imgPath("M01", "feedback-01.jpg")],
    noteHint: "桶前散落物已清理，附现场照片。",
  },
  M02: {
    sampleId: "M02",
    imgs: [imgPath("M02", "feedback-01.jpg")],
    noteHint: "桶盖及桶前地面已清理。",
  },
  M03: {
    sampleId: "M03",
    imgs: [imgPath("M03", "feedback-01.jpg")],
    noteHint: "桶内垃圾已清运，桶站已整理。",
  },
}

/** M01：App 巡查上报备选素材（不预建案，操作前无案号） */
export const DCH_ADD01_REPORT_MATERIAL = {
  sampleBatchId: DCH_ADD01_BATCH_ID,
  sampleId: "M01",
  label: "M01 · 管村26号院附近（垃圾满溢）",
  spatialUnit: "永外街道",
  minor: "垃圾满溢",
  level: "一般" as const,
  locationDesc: "管村社区 · 管村26号院附近",
  desc: "垃圾桶前地面有散落的白色废弃物，请清理桶站周边。",
  reportedImgs: [imgPath("M01", "reported-01.jpg"), imgPath("M01", "reported-02.jpg")],
}

/** A01–A03：AI 来源参考（无现场图、无相机编号，不写入 clues/cases/统计） */
export const DCH_ADD01_AI_REFERENCES = [
  {
    sampleBatchId: DCH_ADD01_BATCH_ID,
    sampleId: "A01",
    source: "AI视频监控(街道)",
    sourceNo: "EXT-DCH-A01",
    rawCategoryPath: "事件/垃圾分类/满冒脏污/桶站满冒及周边环境",
    spatialUnit: "永外街道",
    locationDesc: "永外街道 · 民北片区",
    reportedAt: "2026-12-01 08:44:59",
    status: "已办结",
    desc: "桶站出现垃圾满溢。",
    note: "仅保留东城业务参考记录，无现场图片、相机编号、模型输出或消散结论，不预建待审线索。",
  },
  {
    sampleBatchId: DCH_ADD01_BATCH_ID,
    sampleId: "A02",
    source: "AI视频监控(街道)",
    sourceNo: "EXT-DCH-A02",
    rawCategoryPath: "事件/市容环境/暴露垃圾/清运不及时",
    spatialUnit: "永外街道",
    locationDesc: "永外街道 · 定南小区附近",
    reportedAt: "2026-12-07 08:29:33",
    deadlineAt: "2026-12-08 09:09:42",
    status: "已办结",
    desc: "护栏旁有生活垃圾。",
    note: "仅保留东城业务参考记录，无现场图片、相机编号、模型输出或消散结论，不预建待审线索。",
  },
  {
    sampleBatchId: DCH_ADD01_BATCH_ID,
    sampleId: "A03",
    source: "AI视频监控",
    sourceNo: "EXT-DCH-A03",
    rawCategoryPath: "事件/街面秩序/共享单车/乱停放",
    spatialUnit: "东花市街道",
    locationDesc: "东花市街道 · 花市枣苑附近",
    reportedAt: "2026-12-17 15:45:11",
    deadlineAt: "2026-12-18 16:14:17",
    status: "已办结",
    desc: "现场有共享单车乱停放。",
    note: "原始记录为乱停放，无法证实占道；无现场图片、相机编号、模型输出或消散结论，不预建待审线索。",
  },
] as const

const BASE_TYPE = { category: "市容环境", major: "市容环境", minor: "垃圾满溢" }

function mkBase(c: Partial<CaseRec> & Pick<CaseRec, "id" | "sampleId" | "sources" | "source" | "type" | "level" | "locationDesc" | "spatialUnit" | "path" | "status" | "subStage" | "createdAt">): CaseRec {
  return {
    sampleBatchId: DCH_ADD01_BATCH_ID,
    disposeRounds: 0,
    returnedCount: 0,
    rounds: [],
    fieldReturns: [],
    verifyLogs: [],
    timeline: [],
    coordNotes: [],
    sla: [],
    ...c,
  }
}

/** 构造 5 条在途互动演示案件（M02–M06）+ 3 条只读真实历史归档案件（H01–H03） */
export function buildDchAdd01Cases(baseNow = Date.now()): CaseRec[] {
  const mAgo = (m: number) => baseNow - m * MIN

  // M02：Web 待受理（仅上报图，无处置图）
  const m02 = mkBase({
    id: "DCH-ADD-M02",
    sampleId: "M02",
    sources: [src("EXT-DCH-M02", [imgPath("M02", "reported-01.jpg")], mAgo(15), "李超（监督员）", "桶盖上堆有垃圾袋，地面有散落垃圾，请安排清运。")],
    source: "监督员上报",
    type: { ...BASE_TYPE },
    level: "一般",
    locationDesc: "彭庄社区 · 车站街附近",
    spatialUnit: "永外街道",
    path: "大循环",
    status: "PENDING_ACCEPT",
    subStage: "ACCEPT_POOL",
    createdAt: mAgo(15),
    reporterAccountId: "u-lichao",
    hasCoords: false,
    ruleNote: "批次 DCH-202612-ADD01 · 原分类：事件/垃圾分类/满冒脏污/桶站满冒及周边环境（演示回放）",
    sla: [seg("处置", "处置轮次1", mAgo(15), null)],
    timeline: [
      tr(mAgo(15), "u-lichao", "李超", "监督员上报", "EXT-DCH-M02 · 彭庄社区 · 车站街附近（模拟回放初始时间）"),
    ],
  })

  // M03：App 待认领（已派永外街道单位认领池；仅上报图，无处置图）
  const m03 = mkBase({
    id: "DCH-ADD-M03",
    sampleId: "M03",
    sources: [src("EXT-DCH-M03", [imgPath("M03", "reported-01.jpg")], mAgo(35), "李超（监督员）", "多只垃圾桶内垃圾超出桶口，请安排清运。")],
    source: "监督员上报",
    type: { ...BASE_TYPE },
    level: "一般",
    locationDesc: "管村社区 · 管村12号院附近",
    spatialUnit: "永外街道",
    path: "大循环",
    status: "PENDING_DISPOSE",
    subStage: "DISPOSE_WAIT_CLAIM",
    createdAt: mAgo(35),
    reporterAccountId: "u-lichao",
    acceptorId: "u-zhaomin",
    orgId: "o-yw",
    dispatchMode: "ORG_POOL",
    hasCoords: false,
    ruleNote: "批次 DCH-202612-ADD01 · 原分类：事件/垃圾分类/满冒脏污/桶站满冒及周边环境（演示回放）",
    sla: [seg("处置", "处置轮次1", mAgo(25), null)],
    timeline: [
      tr(mAgo(35), "u-lichao", "李超", "监督员上报", "EXT-DCH-M03 · 管村社区 · 管村12号院附近"),
      tr(mAgo(30), "u-zhaomin", "赵敏", "受理认领", "从待受理池认领"),
      tr(mAgo(25), "u-zhaomin", "赵敏", "确认派发", "派至永外街道单位动态认领池"),
    ],
  })

  // M04：App 单位自核（已有一轮处置反馈）
  const m04 = mkBase({
    id: "DCH-ADD-M04",
    sampleId: "M04",
    sources: [src("EXT-DCH-M04", [imgPath("M04", "reported-01.jpg"), imgPath("M04", "reported-02.jpg")], mAgo(60), "李超（监督员）", "绿网旁有黑色垃圾袋和散落废弃物，请清理地面。")],
    source: "监督员上报",
    type: { ...BASE_TYPE },
    level: "一般",
    locationDesc: "管村社区 · 管村26号院沿墙桶站",
    spatialUnit: "永外街道",
    path: "大循环",
    status: "PENDING_VERIFY",
    subStage: "VERIFY_UNIT_SELF",
    createdAt: mAgo(60),
    reporterAccountId: "u-lichao",
    acceptorId: "u-zhaomin",
    orgId: "o-yw",
    dispatchMode: "ORG_POOL",
    handlerId: "u-wanglei",
    disposeRounds: 1,
    hasCoords: false,
    rounds: [
      { round: 1, handlerId: "u-wanglei", at: mAgo(20), note: "垃圾袋和周边散落物已清走，绿网覆盖物仍在原处。", imgs: [imgPath("M04", "feedback-01.jpg")] },
    ],
    ruleNote: "批次 DCH-202612-ADD01 · 原分类：事件/垃圾分类/满冒脏污/桶站满冒及周边环境（演示回放）",
    sla: [
      seg("处置", "处置轮次1", mAgo(50), mAgo(20)),
      seg("核查", "单位自核", mAgo(20), null),
    ],
    timeline: [
      tr(mAgo(60), "u-lichao", "李超", "监督员上报", "EXT-DCH-M04 · 管村社区 · 管村26号院沿墙桶站"),
      tr(mAgo(55), "u-zhaomin", "赵敏", "受理认领", "从待受理池认领"),
      tr(mAgo(50), "u-zhaomin", "赵敏", "确认派发", "派至永外街道单位动态认领池"),
      tr(mAgo(45), "u-wanglei", "王磊", "认领任务", "前往现场处置"),
      tr(mAgo(20), "u-wanglei", "王磊", "反馈处置结果", "垃圾袋和周边散落物已清走，绿网覆盖物仍在原处。"),
    ],
  })

  // M05：App 主管申请结案（已自核通过）
  const m05 = mkBase({
    id: "DCH-ADD-M05",
    sampleId: "M05",
    sources: [src("EXT-DCH-M05", [imgPath("M05", "reported-01.jpg"), imgPath("M05", "reported-02.jpg")], mAgo(80), "李超（监督员）", "桶站旁雪地有卷起的废弃物，请核实并清理。")],
    source: "监督员上报",
    type: { ...BASE_TYPE },
    level: "一般",
    locationDesc: "中海紫御社区 · 永定门西滨河路附近",
    spatialUnit: "永外街道",
    path: "大循环",
    status: "PENDING_VERIFY",
    subStage: "VERIFY_WAIT_APPLY_CLOSE",
    createdAt: mAgo(80),
    reporterAccountId: "u-lichao",
    acceptorId: "u-zhaomin",
    orgId: "o-yw",
    dispatchMode: "ORG_POOL",
    handlerId: "u-wanglei",
    selfCheckById: "u-wanglei",
    disposeRounds: 1,
    hasCoords: false,
    rounds: [
      { round: 1, handlerId: "u-wanglei", at: mAgo(40), note: "桶站旁卷状废弃物已清走。", imgs: [imgPath("M05", "feedback-01.jpg")] },
    ],
    verifyLogs: [
      { id: nid("vl"), round: 1, stage: "单位自核", actorId: "u-wanglei", actorName: "王磊", action: "自核通过", note: "前后对比一致，交主管申请结案。", at: mAgo(30) },
    ],
    ruleNote: "批次 DCH-202612-ADD01 · 原分类：事件/垃圾分类/满冒脏污/桶站满冒及周边环境（演示回放）",
    sla: [
      seg("处置", "处置轮次1", mAgo(70), mAgo(40)),
      seg("核查", "单位自核与申请结案", mAgo(40), null),
    ],
    timeline: [
      tr(mAgo(80), "u-lichao", "李超", "监督员上报", "EXT-DCH-M05 · 中海紫御社区 · 永定门西滨河路附近"),
      tr(mAgo(75), "u-zhaomin", "赵敏", "受理认领", "从待受理池认领"),
      tr(mAgo(70), "u-zhaomin", "赵敏", "确认派发", "派至永外街道单位动态认领池"),
      tr(mAgo(65), "u-wanglei", "王磊", "认领任务", "前往现场处置"),
      tr(mAgo(40), "u-wanglei", "王磊", "反馈处置结果", "桶站旁卷状废弃物已清走。"),
      tr(mAgo(30), "u-wanglei", "王磊", "自核通过", "转交永外街道主管申请结案"),
    ],
  })

  // M06：Web 区级终审（东花市街道，不绑定虚构主管账号）
  const m06 = mkBase({
    id: "DCH-ADD-M06",
    sampleId: "M06",
    sources: [src("EXT-DCH-M06", [imgPath("M06", "reported-01.jpg"), imgPath("M06", "reported-02.jpg")], mAgo(90), "李超（监督员）", "桶站垃圾高出桶口，多只桶盖未能合上，请清运。")],
    source: "监督员上报",
    type: { ...BASE_TYPE },
    level: "一般",
    locationDesc: "忠实里社区 · 忠实里西区附近",
    spatialUnit: "东花市街道",
    path: "大循环",
    status: "PENDING_VERIFY",
    subStage: "VERIFY_DISTRICT_CLOSE",
    createdAt: mAgo(90),
    reporterAccountId: "u-lichao",
    acceptorId: "u-zhaomin",
    orgId: "o-dhs",
    dispatchMode: "ORG_POOL",
    handlerId: "u-liuyang",
    selfCheckById: "u-liuyang",
    disposeRounds: 1,
    hasCoords: false,
    rounds: [
      { round: 1, handlerId: "u-liuyang", at: mAgo(50), note: "已清运桶内垃圾，现场情况见反馈图。", imgs: [imgPath("M06", "feedback-01.jpg")] },
    ],
    verifyLogs: [
      { id: nid("vl"), round: 1, stage: "单位自核", actorId: "u-liuyang", actorName: "刘洋", action: "自核通过", note: "现场处置已完成。", at: mAgo(40) },
    ],
    ruleNote: "批次 DCH-202612-ADD01 · 东花市历史演示节点不绑定虚构主管，当前从区级终审队列认领",
    sla: [
      seg("处置", "处置轮次1", mAgo(80), mAgo(50)),
      seg("核查", "区级终审", mAgo(30), null),
    ],
    timeline: [
      tr(mAgo(90), "u-lichao", "李超", "监督员上报", "EXT-DCH-M06 · 忠实里社区 · 忠实里西区附近"),
      tr(mAgo(85), "u-zhaomin", "赵敏", "受理认领", "从待受理池认领"),
      tr(mAgo(80), "u-zhaomin", "赵敏", "确认派发", "派至东花市街道单位动态认领池"),
      tr(mAgo(75), "u-liuyang", "刘洋", "认领任务", "前往现场处置"),
      tr(mAgo(50), "u-liuyang", "刘洋", "反馈处置结果", "已清运桶内垃圾，现场情况见反馈图。"),
      tr(mAgo(40), "u-liuyang", "刘洋", "自核通过", "自核通过"),
      tr(mAgo(30), "sys", "东花市街道", "街道申请结案", "进入区级终审待认领池（未绑定虚构主管）"),
    ],
  })

  // H01：景山街道真实归档 · 跨日办理（不虚构认领/处置轮数/现场人员）
  const h01 = mkBase({
    id: "DCH-ADD-H01",
    sampleId: "H01",
    sources: [src("EXT-DCH-H01", [imgPath("H01", "reported-01.jpg"), imgPath("H01", "reported-02.jpg")], shTime("2026-12-05 10:22:15"), "监督员", "桶站旁墙边有袋装物和纸箱。")],
    source: "监督员上报",
    type: { ...BASE_TYPE },
    level: "一般",
    locationDesc: "魏家社区 · 南阳胡同附近",
    spatialUnit: "景山街道",
    path: "大循环",
    status: "ENDED",
    subStage: "ENDED_ARCHIVE",
    result: "CLOSED",
    closeKind: "核查结案",
    createdAt: shTime("2026-12-05 10:22:15"),
    endedAt: shTime("2026-12-06 09:45:43"),
    hasCoords: false,
    ruleNote: "历史只读归档 · 景山街道 · 原分类：事件/垃圾分类/满冒脏污/桶站满冒及周边环境",
    timeline: [
      tr(shTime("2026-12-05 10:22:15"), "sys", "监督员", "监督员登记"),
      tr(shTime("2026-12-05 10:22:15"), "sys", "区级系统", "系统自动立案"),
      tr(shTime("2026-12-05 10:21:25"), "sys", "区级系统", "自动派至景山街道", "原始时间早于立案 50 秒，按原始顺序保留"),
      tr(shTime("2026-12-06 09:10:09"), "sys", "景山街道", "街道申请自核查结案", "已处理"),
      tr(shTime("2026-12-06 09:45:43"), "sys", "城管事务处理中心", "城管事务处理中心同意结案", "问题已经处理完毕，同意结案。"),
    ],
    archiveEvidence: {
      readOnly: true,
      responsibleOrgName: "景山街道",
      feedbackImgs: [imgPath("H01", "feedback-01.jpg")],
      rawLastDisposeAtText: "2026-12-06 09:45:43",
      nodes: [
        { at: shTime("2026-12-05 10:22:15"), atText: "2026-12-05 10:22:15", action: "监督员登记", actorName: "监督员" },
        { at: shTime("2026-12-05 10:22:15"), atText: "2026-12-05 10:22:15", action: "系统自动立案", actorName: "区级系统" },
        { at: shTime("2026-12-05 10:21:25"), atText: "2026-12-05 10:21:25", action: "自动派至景山街道", actorName: "区级系统", detail: "原始派遣时刻早于立案 50 秒，保留原始顺序与时间，不计算该段派发用时。" },
        { at: shTime("2026-12-06 09:10:09"), atText: "2026-12-06 09:10:09", action: "街道申请自核查结案", actorName: "景山街道", detail: "已处理" },
        { at: shTime("2026-12-06 09:45:43"), atText: "2026-12-06 09:45:43", action: "城管事务处理中心同意结案", actorName: "城管事务处理中心", detail: "问题已经处理完毕，同意结案。" },
      ],
      notes: [
        "可用墙面、宣传牌和桶站比对位置；上报图中的地面袋装物在反馈图中已不见。",
        "反馈图为原始归档附件，未提供单独上传时刻，不推断处置轮数或现场人员。",
        "派遣时间早于立案 50 秒，申请结案不代表实际清运时刻，未提供原始 SLA 分段。",
      ],
    },
  })

  // H02：景山街道真实归档 · 当日办理（保留 15:48:01 与表内 15:48:04 双值）
  const h02 = mkBase({
    id: "DCH-ADD-H02",
    sampleId: "H02",
    sources: [src("EXT-DCH-H02", [imgPath("H02", "reported-01.jpg"), imgPath("H02", "reported-02.jpg")], shTime("2026-12-14 10:19:10"), "监督员", "桶站右侧堆有箱体及散落物。")],
    source: "监督员上报",
    type: { ...BASE_TYPE },
    level: "一般",
    locationDesc: "隆福寺社区 · 人民市场西巷附近",
    spatialUnit: "景山街道",
    path: "大循环",
    status: "ENDED",
    subStage: "ENDED_ARCHIVE",
    result: "CLOSED",
    closeKind: "核查结案",
    createdAt: shTime("2026-12-14 10:19:10"),
    endedAt: shTime("2026-12-14 15:48:01"),
    hasCoords: false,
    ruleNote: "历史只读归档 · 景山街道 · 原分类：事件/垃圾分类/满冒脏污/桶站满冒及周边环境",
    timeline: [
      tr(shTime("2026-12-14 10:19:10"), "sys", "监督员", "监督员登记"),
      tr(shTime("2026-12-14 10:19:10"), "sys", "区级系统", "系统自动立案"),
      tr(shTime("2026-12-14 10:18:12"), "sys", "区级系统", "自动派至景山街道", "原始时间早于立案 58 秒，按原始顺序保留"),
      tr(shTime("2026-12-14 15:47:28"), "sys", "景山街道", "街道申请自核查结案", "已处理"),
      tr(shTime("2026-12-14 15:48:01"), "sys", "城管事务处理中心", "城管事务处理中心同意结案", "问题已经处理完毕，同意结案。"),
    ],
    archiveEvidence: {
      readOnly: true,
      responsibleOrgName: "景山街道",
      feedbackImgs: [imgPath("H02", "feedback-01.jpg")],
      rawLastDisposeAtText: "2026-12-14 15:48:04",
      nodes: [
        { at: shTime("2026-12-14 10:19:10"), atText: "2026-12-14 10:19:10", action: "监督员登记", actorName: "监督员" },
        { at: shTime("2026-12-14 10:19:10"), atText: "2026-12-14 10:19:10", action: "系统自动立案", actorName: "区级系统" },
        { at: shTime("2026-12-14 10:18:12"), atText: "2026-12-14 10:18:12", action: "自动派至景山街道", actorName: "区级系统", detail: "原始派遣时刻早于立案 58 秒，保留原始顺序与时间，不计算该段派发用时。" },
        { at: shTime("2026-12-14 15:47:28"), atText: "2026-12-14 15:47:28", action: "街道申请自核查结案", actorName: "景山街道", detail: "已处理" },
        { at: shTime("2026-12-14 15:48:01"), atText: "2026-12-14 15:48:01", action: "城管事务处理中心同意结案", actorName: "城管事务处理中心", detail: "问题已经处理完毕，同意结案。" },
      ],
      notes: [
        "蓝、绿、黑三只桶及宣传牌可对照；反馈图中未见上报图右侧的箱体。",
        "时间并存：截图结案审批为 2026-12-14 15:48:01，表内最后一次处置时间为 2026-12-14 15:48:04，两值分别保留。",
        "派遣时间早于立案 58 秒，申请结案不代表实际清运时刻，未提供原始 SLA 分段。",
      ],
    },
  })

  // H03：景山街道真实归档 · 前后视角差异
  const h03 = mkBase({
    id: "DCH-ADD-H03",
    sampleId: "H03",
    sources: [src("EXT-DCH-H03", [imgPath("H03", "reported-01.jpg")], shTime("2026-12-12 10:13:51"), "监督员", "绿桶旁矮墙处有袋装物，地面有散落物。")],
    source: "监督员上报",
    type: { ...BASE_TYPE },
    level: "一般",
    locationDesc: "魏家社区 · 魏家胡同附近",
    spatialUnit: "景山街道",
    path: "大循环",
    status: "ENDED",
    subStage: "ENDED_ARCHIVE",
    result: "CLOSED",
    closeKind: "核查结案",
    createdAt: shTime("2026-12-12 10:13:51"),
    endedAt: shTime("2026-12-12 16:07:09"),
    hasCoords: false,
    ruleNote: "历史只读归档 · 景山街道 · 原分类：事件/垃圾分类/满冒脏污/桶站满冒及周边环境",
    timeline: [
      tr(shTime("2026-12-12 10:13:51"), "sys", "监督员", "监督员登记"),
      tr(shTime("2026-12-12 10:13:52"), "sys", "区级系统", "系统自动立案"),
      tr(shTime("2026-12-12 10:12:56"), "sys", "区级系统", "自动派至景山街道", "原始时间早于立案 56 秒，按原始顺序保留"),
      tr(shTime("2026-12-12 16:05:17"), "sys", "景山街道", "街道申请自核查结案", "已处理"),
      tr(shTime("2026-12-12 16:07:09"), "sys", "城管事务处理中心", "城管事务处理中心同意结案", "问题已经处理完毕，同意结案。"),
    ],
    archiveEvidence: {
      readOnly: true,
      responsibleOrgName: "景山街道",
      feedbackImgs: [imgPath("H03", "feedback-01.jpg")],
      rawLastDisposeAtText: "2026-12-12 16:07:09",
      nodes: [
        { at: shTime("2026-12-12 10:13:51"), atText: "2026-12-12 10:13:51", action: "监督员登记", actorName: "监督员" },
        { at: shTime("2026-12-12 10:13:52"), atText: "2026-12-12 10:13:52", action: "系统自动立案", actorName: "区级系统" },
        { at: shTime("2026-12-12 10:12:56"), atText: "2026-12-12 10:12:56", action: "自动派至景山街道", actorName: "区级系统", detail: "原始派遣时刻早于立案 56 秒，保留原始顺序与时间，不计算该段派发用时。" },
        { at: shTime("2026-12-12 16:05:17"), atText: "2026-12-12 16:05:17", action: "街道申请自核查结案", actorName: "景山街道", detail: "已处理" },
        { at: shTime("2026-12-12 16:07:09"), atText: "2026-12-12 16:07:09", action: "城管事务处理中心同意结案", actorName: "城管事务处理中心", detail: "问题已经处理完毕，同意结案。" },
      ],
      notes: [
        "前后视角差异提示：上报图拍到灰砖矮墙和绿桶，反馈图拍到成排垃圾桶、石墩和车辆。两图同属该案，单凭画面难以确认原问题点清理情况。",
        "反馈图为原始归档附件，未提供单独上传时刻，不推断处置轮数或现场人员。",
        "派遣时间早于立案 56 秒，申请结案不代表实际清运时刻，未提供原始 SLA 分段。",
      ],
    },
  })

  return [m02, m03, m04, m05, m06, h01, h02, h03]
}

/** 幂等增量追加：仅作用于东城租户 dc，已存在的 id 整条跳过，绝不复位已办理案件或改写配置 */
export function appendDchAdd01(s: V20State): V20State {
  const dc = s.tenants.dc
  if (!dc) return s
  const existing = new Set(dc.cases.map(c => c.id))
  const candidates = buildDchAdd01Cases(Date.now())
  for (const item of candidates) {
    if (existing.has(item.id)) continue
    dc.cases.push(item)
    existing.add(item.id)
  }
  return s
}

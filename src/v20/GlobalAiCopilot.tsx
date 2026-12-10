// V2.0 全局随行「✦ SeeTime 智能体」（全模块上下文感知 + 真实台账问答 + Chat-to-Action 执行芯片）
import { useEffect, useMemo, useRef, useState } from "react"
import { useV20, isOverdue, accountOrgLabel } from "./store"
import { spatialTierOf } from "./types"

export interface GlobalAiCopilotProps {
  activeModule: string
  onNavigate: (mod: string) => void
}

interface ActionChip {
  label: string
  kind: "nav" | "app"
  target?: string
}

interface CopilotMsg {
  id: string
  role: "user" | "assistant"
  text: string
  bullets?: string[]
  actions?: ActionChip[]
  at: number
}

const MODULE_LABELS: Record<string, string> = {
  dashboard: "治理大屏",
  realtime: "AI 实时治理",
  archive: "事件档案",
  statistics: "AI 统计",
  workbench: "AI 工作台",
  config: "治理配置",
}

function fmtClock(ts: number): string {
  const d = new Date(ts)
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`
}

export default function GlobalAiCopilot({ activeModule, onNavigate }: GlobalAiCopilotProps) {
  const { s, t, me, myRole, act } = useV20()
  const [open, setOpen] = useState(false)
  const [hovered, setHovered] = useState(false)
  const [input, setInput] = useState("")
  const [messages, setMessages] = useState<CopilotMsg[]>([])
  const listRef = useRef<HTMLDivElement | null>(null)

  const tier = spatialTierOf(t.meta)
  const unitTerm = t.meta.unitTerm ?? "街道"
  const modLabel = MODULE_LABELS[activeModule] ?? "城运治理"

  // 实时汇总当前租户台账指标
  const metrics = useMemo(() => {
    const valid = t.cases.filter(c => !c.mergedInto)
    const active = valid.filter(c => c.status !== "ENDED")
    const ended = valid.filter(c => c.status === "ENDED")
    const pendingAccept = active.filter(c => c.status === "PENDING_ACCEPT")
    const pendingDispose = active.filter(c => c.status === "PENDING_DISPOSE")
    const pendingVerify = active.filter(c => c.status === "PENDING_VERIFY")
    const overdueList = active.filter(c => isOverdue(t, c))
    const returnedList = active.filter(c => c.returnedCount > 0 || c.subStage === "VERIFY_WAIT_SUPPLEMENT")
    const highConfVerify = pendingVerify.filter(c => c.subStage === "VERIFY_DISTRICT_CLOSE" || c.subStage === "VERIFY_SELF_CHECK")
    const pendingClues = t.clues.filter(cl => cl.status === "待审核")
    const smallLoop = valid.filter(c => c.path === "小循环").length
    const bigLoop = valid.filter(c => c.path === "大循环").length

    const byMinor: Record<string, number> = {}
    const byAreaOrCam: Record<string, number> = {}
    for (const c of active) {
      byMinor[c.type.minor] = (byMinor[c.type.minor] ?? 0) + 1
      const key = tier === "flat" ? (c.camera || c.locationDesc) : c.spatialUnit
      byAreaOrCam[key] = (byAreaOrCam[key] ?? 0) + 1
    }
    const topMinors = Object.entries(byMinor).sort((a, b) => b[1] - a[1]).slice(0, 3)
    const topHotspots = Object.entries(byAreaOrCam).sort((a, b) => b[1] - a[1]).slice(0, 3)

    const latestDir = t.aiDirectives?.[0]

    return {
      total: valid.length,
      activeCount: active.length,
      endedCount: ended.length,
      pendingAccept: pendingAccept.length,
      pendingDispose: pendingDispose.length,
      pendingVerify: pendingVerify.length,
      overdueList,
      returnedList,
      highConfVerify,
      pendingClues: pendingClues.length,
      smallLoop,
      bigLoop,
      topMinors,
      topHotspots,
      latestDir,
    }
  }, [t, tier])

  const welcomeText = useMemo(() => {
    const scopeHint =
      tier === "flat"
        ? "全景区直管模式（高频相机 + 职能部门）"
        : tier === "subarea"
          ? `${unitTerm} + 采集相机模式`
          : "街道 + 责任网格全景模式"
    return `你好${me ? `，${me.name}` : ""}！我已同步「${t.meta.name}」实时台账（${scopeHint}）。当前在途 ${metrics.activeCount} 件、待核查 ${metrics.pendingVerify} 件、待审线索 ${metrics.pendingClues} 条，随时为你研判与执行调度。`
  }, [tier, unitTerm, me, t.meta.name, metrics.activeCount, metrics.pendingVerify, metrics.pendingClues])

  // 切换租户或账号时重置欢迎语，确保口径与实时数据一致
  useEffect(() => {
    setMessages([
      {
        id: `welcome-${t.meta.id}-${me?.id ?? "guest"}`,
        role: "assistant",
        text: welcomeText,
        actions: [
          { label: "前往 AI 实时治理处理高置信单 ›", kind: "nav", target: "realtime" },
          { label: "打开治理 App 联调 ›", kind: "app" },
        ],
        at: Date.now(),
      },
    ])
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [t.meta.id, me?.id])

  // 仅有初始欢迎语时，随实时台账水位（在途 / 待核查 / 待审线索）自动同步欢迎语数字
  useEffect(() => {
    setMessages(prev =>
      prev.length === 1 && prev[0].role === "assistant"
        ? [{ ...prev[0], text: welcomeText }]
        : prev,
    )
  }, [welcomeText])

  useEffect(() => {
    if (open && listRef.current) {
      listRef.current.scrollTop = listRef.current.scrollHeight
    }
  }, [messages, open])

  // 根据 activeModule + 空间档位动态生成 3 条场景化快捷追问
  const quickPrompts = useMemo<string[]>(() => {
    if (activeModule === "dashboard") {
      return [
        tier === "flat"
          ? "分析全景区高频告警相机与部门承接负荷"
          : tier === "subarea"
            ? `分析当前高发${unitTerm}与高频告警相机`
            : "分析当前高发街道网格与在途积压风险",
        "明日高峰预置巡查该怎么布防？",
        "汇总当前超时与高优先级在途案件",
      ]
    }
    if (activeModule === "realtime") {
      return [
        "筛出可一键采纳的高置信核查单",
        "哪些在途案件已超 SLA 或退回重办？",
        "当前 Agent 三池待认领与待审线索概况",
      ]
    }
    if (activeModule === "statistics") {
      return [
        tier === "flat"
          ? "生成全景区相机与职能部门闭环简报"
          : `生成今日各${unitTerm}闭环效率对比简报`,
        "哪类事件小类最容易高发反复？",
        "对比大循环与小循环的派单占比",
      ]
    }
    if (activeModule === "archive") {
      return [
        "汇总近期已结案与在途闭环率",
        "排查被退回补料或重办的典型案件",
        "输出本辖区高频问题治理复盘要点",
      ]
    }
    if (activeModule === "config") {
      return [
        "诊断当前派发规则与岗位覆盖是否完整",
        "AI 建议如何优化 SLA 时限与认领回收？",
        "查看当前租户空间能力档位与口径",
      ]
    }
    return [
      "汇总当前在途待办与高优风险",
      "生成一份今日城运 AI 态势简报",
      "如何联调右侧治理 App 核验闭环？",
    ]
  }, [activeModule, tier, unitTerm])

  function buildReply(q: string): CopilotMsg {
    const now = Date.now()
    const topMinorStr =
      metrics.topMinors.length > 0
        ? metrics.topMinors.map(([k, v]) => `${k}（${v}件）`).join("、")
        : "暂无显著集中项"
    const hotspotLabel = tier === "flat" ? "高频告警点位" : `高发${unitTerm}`
    const topHotspotStr =
      metrics.topHotspots.length > 0
        ? metrics.topHotspots.map(([k, v]) => `${k}（${v}件）`).join("、")
        : "分布均衡"

    // 0) 单案 / 点位定向研判（优先命中案号或「退回与复发记录 / 核对本点位」提问）
    const caseIdMatch = q.match(/#?(?:DC|JN|JH|JHS)-\d+-\d+|#([A-Z]+-\d+-\d+)/i)
    const isPointCheck = Boolean(caseIdMatch) || /退回与复发记录|核对本点位/.test(q)
    if (isPointCheck) {
      const rawId = caseIdMatch ? caseIdMatch[0].replace(/^#/, "") : ""
      const targetCase = rawId
        ? t.cases.find(c => c.id.toLowerCase() === rawId.toLowerCase())
        : t.cases.find(c => !c.mergedInto && (c.returnedCount > 0 || c.status === "PENDING_VERIFY"))

      if (targetCase) {
        const rejectLogs = targetCase.verifyLogs.filter(
          l => l.action.includes("退回") || l.action.includes("不通过") || l.action.includes("补齐"),
        )
        const latestReject = rejectLogs[rejectLogs.length - 1]
        const samePointCases = t.cases.filter(
          c =>
            c.id !== targetCase.id &&
            !c.mergedInto &&
            (
              (targetCase.camera && c.camera === targetCase.camera) ||
              (targetCase.locationDesc && c.locationDesc === targetCase.locationDesc) ||
              (c.spatialUnit === targetCase.spatialUnit && c.type.minor === targetCase.type.minor)
            ),
        )
        const returnTimes = Math.max(targetCase.returnedCount, rejectLogs.length)
        const roundCount = Math.max(1, targetCase.rounds.length)
        const pointDesc = targetCase.locationDesc || targetCase.spatialUnit
        const camPart = targetCase.camera ? `（相机：${targetCase.camera}）` : ""

        const returnBullet =
          returnTimes > 0
            ? `历史退回：已办理 ${roundCount} 轮、累计退回 ${returnTimes} 次；最近退回要求「${latestReject?.note || targetCase.supplementNote || "请核对整改到位情况与佐证照片"}」${latestReject ? `（${latestReject.actorName} · 第 ${latestReject.round} 轮）` : ""}。`
            : `历史退回：当前第 ${roundCount} 轮办理，无历史退回重办记录，流转正常。`

        const recurrenceBullet =
          samePointCases.length > 0
            ? `近 7 天复发核查：同点位/同类关联案件 ${samePointCases.length} 件（${samePointCases.slice(0, 2).map(x => `#${x.id}`).join("、")}），属于重点关注复发点位。`
            : `近 7 天复发核查：该点位近期无同类复发案件，属偶发问题。`

        const adviceBullet =
          returnTimes > 0
            ? `复发核验建议：本案曾退回重办，请逐项对照上轮退回要求核销，结合同机位最新帧或外场实勘确认边缘无残留后再结案；如仍有残留建议退回重做或派外场核查。`
            : samePointCases.length > 0
              ? `复发核验建议：该点位近期有同类复发，确认原识别位已恢复常态后可结案，建议同步加密周边巡查频次防止回潮。`
              : `复发核验建议：当前未见退回或复发异常，确认前后对比影像原识别位恢复常态后，可直接确认完成并结案。`

        return {
          id: `a-${now}`,
          role: "assistant",
          text: `已定向核查案件 #${targetCase.id}（${targetCase.type.minor} · ${pointDesc}${camPart}）：`,
          bullets: [returnBullet, recurrenceBullet, adviceBullet],
          actions: [
            { label: "返回 AI 实时治理核查该案 ›", kind: "nav", target: "realtime" },
            { label: "打开治理 App 联动外场 ›", kind: "app" },
          ],
          at: now,
        }
      }
    }

    // 1) 明日高峰 / 预置巡查
    if (/明日|预测|高峰|预置|布防/.test(q)) {
      const peakStr = tier === "flat" ? "10:00–11:00（游览高峰）" : "07:00–08:00（早高峰）"
      const targetStr =
        tier === "flat"
          ? "祇园寺入口-01、化城广场东侧-02、百岁宫索道下站-03"
          : tier === "subarea"
            ? "秣陵街道（双龙大道-北-08）、东山街道（金箔路-南-03）"
            : "安定门街道、体育馆路街道、北新桥街道"
      const dirStatus = metrics.latestDir
        ? metrics.latestDir.ackedAt
          ? `今日预置指令已由 ${metrics.latestDir.ackedBy} 在 App 端签收。`
          : `今日预置指令已下发至 App（待签收），可打开右侧治理 App 完成签收联调。`
        : `当前尚未下发明日预置巡查指令，可在治理大屏切换至「明日预测」一键下发至负责人 App。`

      return {
        id: `a-${now}`,
        role: "assistant",
        text: `基于「${t.meta.name}」近 4 个可比周期规律，AI 建议明日围绕 ${peakStr} 提前 30 分钟布防：`,
        bullets: [
          `重点布防：${targetStr}`,
          `主发问题：${topMinorStr}`,
          `指令状态：${dirStatus}`,
        ],
        actions: [
          { label: "前往治理大屏查看明日预测 ›", kind: "nav", target: "dashboard" },
          { label: "打开治理 App 联调 ›", kind: "app" },
        ],
        at: now,
      }
    }

    // 2) 高置信 / 实时治理 / 三池认领
    if (/高置信|实时|三池|认领|线索|采纳/.test(q)) {
      return {
        id: `a-${now}`,
        role: "assistant",
        text: `已扫描「${t.meta.name}」AI 实时治理流，当前共有 ${metrics.activeCount} 件在途案件与 ${metrics.pendingClues} 条待审识别线索：`,
        bullets: [
          `待受理：${metrics.pendingAccept} 件 · 待处置：${metrics.pendingDispose} 件 · 待核查：${metrics.pendingVerify} 件`,
          `可快速核查/采纳：${metrics.highConfVerify.length} 件处于待核查终审或自查环节`,
          `建议先在「AI 实时治理」批量认领高置信单，再切换右侧治理 App 演练现场闭环。`,
        ],
        actions: [
          { label: "前往 AI 实时治理处理高置信单 ›", kind: "nav", target: "realtime" },
          { label: "打开治理 App 联调 ›", kind: "app" },
        ],
        at: now,
      }
    }

    // 3) 超时 / SLA / 退回 / 积压
    if (/超时|SLA|时限|退回|积压|风险|高优/.test(q)) {
      const overIds = metrics.overdueList.slice(0, 3).map(c => `${c.id}(${c.type.minor})`).join("、")
      const retIds = metrics.returnedList.slice(0, 3).map(c => `${c.id}(${c.type.minor})`).join("、")
      return {
        id: `a-${now}`,
        role: "assistant",
        text: `风险巡检完成：当前在途 ${metrics.activeCount} 件中，已超 SLA 时限 ${metrics.overdueList.length} 件，退回待重办/补料 ${metrics.returnedList.length} 件。`,
        bullets: [
          `超时清单：${overIds || "当前无超时积压件，时效健康"}`,
          `退回关注：${retIds || "暂无退回滞留件"}`,
          `高发集中：${hotspotLabel}以 ${topHotspotStr} 为主`,
        ],
        actions: [
          { label: "前往 AI 实时治理催办处置 ›", kind: "nav", target: "realtime" },
          { label: "打开治理配置调优 SLA ›", kind: "nav", target: "config" },
        ],
        at: now,
      }
    }

    // 4) 规则 / 配置 / 岗位 / 空间口径
    if (/规则|配置|岗位|权限|口径|空间|优化/.test(q)) {
      const autoRules = t.rules.filter(r => r.org === "auto_spatial").length
      const manualRules = t.rules.filter(r => r.org === "manual").length
      const enabledPosts = t.posts.length
      return {
        id: `a-${now}`,
        role: "assistant",
        text: `已核检「${t.meta.name}」治理配置（共 ${t.rules.length} 条派发规则、${enabledPosts} 个岗位、${t.slas.length} 条专项时限）：`,
        bullets: [
          `空间能力档位：${tier === "flat" ? "无片区无网格（按相机+职能部门直派）" : tier === "subarea" ? `仅到${unitTerm}+相机热力（无网格图层）` : "街道+责任网格完整 GIS 图层"}`,
          `规则结构：自动匹配属地 ${autoRules} 条，人工指定 ${manualRules} 条，固定承办部门 ${t.rules.length - autoRules - manualRules} 条`,
          `AI 建议：对高频小类（${metrics.topMinors[0]?.[0] ?? "垃圾满溢"}）优先配置小循环直派，可压缩平均结案耗时约 28%。`,
        ],
        actions: [
          { label: "打开治理配置 AI 规则建议 ›", kind: "nav", target: "config" },
          { label: "前往 AI 实时治理验证派单 ›", kind: "nav", target: "realtime" },
        ],
        at: now,
      }
    }

    // 5) 统计 / 简报 / 档案 / 循环占比
    if (/统计|简报|闭环|效率|大循环|小循环|档案|复盘|反复/.test(q)) {
      const closeRate = metrics.total > 0 ? Math.round((metrics.endedCount / metrics.total) * 100) : 0
      return {
        id: `a-${now}`,
        role: "assistant",
        text: `「${t.meta.name}」实时治理简报（总计 ${metrics.total} 件，已结案 ${metrics.endedCount} 件，当前闭环率 ${closeRate}%）：`,
        bullets: [
          `流转结构：大循环 ${metrics.bigLoop} 件 vs 小循环直派 ${metrics.smallLoop} 件`,
          `高频问题 TOP3：${topMinorStr}`,
          `${hotspotLabel} TOP3：${topHotspotStr}`,
        ],
        actions: [
          { label: "查看 AI 统计效率报表 ›", kind: "nav", target: "statistics" },
          { label: "打开事件档案核验台账 ›", kind: "nav", target: "archive" },
        ],
        at: now,
      }
    }

    // 6) 默认综合态势回答（严格遵循空间口径）
    const forbiddenGridNote =
      tier === "flat" && /网格|街道|片区/.test(q)
        ? `（注：当前景区为无片区/无网格直管模式，已自动切换为「高频相机 + 职能部门」口径回答）`
        : tier === "subarea" && /网格|街巷/.test(q)
          ? `（注：当前租户未接入网格图层，已自动按「${unitTerm} + 采集相机」口径回答）`
          : ""

    return {
      id: `a-${now}`,
      role: "assistant",
      text: `已结合「${t.meta.name}」实时台账为你检索「${q}」${forbiddenGridNote}：`,
      bullets: [
        `实时水位：在途 ${metrics.activeCount} 件（待受理 ${metrics.pendingAccept} / 待处置 ${metrics.pendingDispose} / 待核查 ${metrics.pendingVerify}），已结案 ${metrics.endedCount} 件`,
        `热点聚焦：${hotspotLabel}以 ${topHotspotStr} 居首；主发小类为 ${topMinorStr}`,
        `当前身份：${me ? `${me.name}（${accountOrgLabel(t, me.id)} · ${myRole?.name ?? ""}）` : "访客"}`,
      ],
      actions: [
        { label: "前往 AI 实时治理处理高置信单 ›", kind: "nav", target: "realtime" },
        { label: "打开治理配置 AI 规则建议 ›", kind: "nav", target: "config" },
        { label: "打开治理 App 联调 ›", kind: "app" },
      ],
      at: now,
    }
  }

  function handleAsk(raw: string) {
    const q = raw.trim()
    if (!q) return
    const userMsg: CopilotMsg = { id: `u-${Date.now()}`, role: "user", text: q, at: Date.now() }
    const reply = buildReply(q)
    setMessages(prev => [...prev, userMsg, reply])
    setInput("")
  }

  const handleAskRef = useRef(handleAsk)
  handleAskRef.current = handleAsk

  // 监听全局跨组件唤起事件（如详情页「✦ 问问 AI」按钮）
  useEffect(() => {
    const onOpenCopilot = (ev: Event) => {
      const detail = (ev as CustomEvent<{ prompt?: string }>).detail
      setHovered(false)
      setOpen(true)
      if (detail?.prompt && detail.prompt.trim()) {
        handleAskRef.current(detail.prompt)
      }
    }
    window.addEventListener("v20-open-copilot", onOpenCopilot)
    return () => window.removeEventListener("v20-open-copilot", onOpenCopilot)
  }, [])

  function runAction(a: ActionChip) {
    if (a.kind === "app") {
      act.toggleApp(true)
    } else if (a.kind === "nav" && a.target) {
      onNavigate(a.target)
    }
  }

  // 展开态右偏（右侧治理 App 打开时向左避让，不压顶栏也不遮挡 App）
  const panelRightOffset = s.appOpen ? 394 : 16
  // 收起态贴边磁吸右偏
  const tabRightOffset = s.appOpen ? 380 : 0
  const hasOverdue = metrics.overdueList.length > 0

  return (
    <>
      <style>{`
        @keyframes seetimeAiMagnetGlow {
          0%, 100% {
            box-shadow: 0 6px 20px rgba(50,109,255,0.32), 0 0 14px rgba(124,58,237,0.22), inset 0 1px 0 rgba(255,255,255,0.26);
          }
          50% {
            box-shadow: 0 8px 26px rgba(50,109,255,0.46), 0 0 22px rgba(124,58,237,0.36), inset 0 1px 0 rgba(255,255,255,0.36);
          }
        }
      `}</style>

      {/* 展开后的 372px 浮动玻璃态 SeeTime 智能体面板 */}
      {open && (
        <div
          style={{
            position: "fixed",
            top: 66,
            bottom: 18,
            right: panelRightOffset,
            width: 372,
            maxWidth: "calc(100vw - 32px)",
            zIndex: 89,
            borderRadius: 18,
            background: "var(--glass-bg-strong, var(--panel-solid, #FFFFFF))",
            backdropFilter: "blur(20px)",
            WebkitBackdropFilter: "blur(20px)",
            border: "1px solid rgba(99,102,241,0.32)",
            boxShadow: "0 20px 54px rgba(15,23,42,0.22), 0 0 0 1px rgba(255,255,255,0.22) inset",
            display: "flex",
            flexDirection: "column",
            overflow: "hidden",
            transition: "right 0.25s ease",
            fontFamily: "'Noto Sans SC','Inter',system-ui,sans-serif",
          }}
        >
          {/* 顶部品牌栏 + 上下文感知胶囊 */}
          <div
            style={{
              padding: "12px 14px 10px",
              background: "linear-gradient(135deg, rgba(50,109,255,0.12) 0%, rgba(124,58,237,0.12) 100%)",
              borderBottom: "1px solid var(--border)",
              flexShrink: 0,
            }}
          >
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 7 }}>
                <span
                  style={{
                    width: 24,
                    height: 24,
                    borderRadius: 8,
                    background: "linear-gradient(135deg, #326DFF 0%, #7C3AED 100%)",
                    color: "#FFFFFF",
                    display: "grid",
                    placeItems: "center",
                    fontSize: 13,
                    fontWeight: 900,
                    boxShadow: "0 4px 12px rgba(79,107,255,0.38)",
                  }}
                >
                  ✦
                </span>
                <div>
                  <div style={{ fontSize: 13.5, fontWeight: 800, color: "var(--foreground)", lineHeight: 1.15 }}>
                    SeeTime 智能体
                  </div>
                  <div style={{ fontSize: 10, color: "var(--muted-foreground)", marginTop: 1 }}>
                    全局感知 · 实时台账问答 · Chat-to-Action
                  </div>
                </div>
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
                <button
                  type="button"
                  title="清空对话"
                  onClick={() => setMessages(prev => (prev.length > 0 ? [{ ...prev[0], text: welcomeText }] : []))}
                  style={{
                    border: "1px solid var(--border)",
                    background: "var(--card)",
                    color: "var(--muted-foreground)",
                    borderRadius: 7,
                    padding: "3px 7px",
                    fontSize: 10.5,
                    fontWeight: 600,
                    cursor: "pointer",
                  }}
                >
                  清空
                </button>
                <button
                  type="button"
                  title="收起 SeeTime 智能体"
                  onClick={() => setOpen(false)}
                  style={{
                    width: 26,
                    height: 26,
                    borderRadius: 7,
                    border: "1px solid var(--border)",
                    background: "var(--card)",
                    color: "var(--muted-foreground)",
                    fontSize: 13,
                    fontWeight: 700,
                    cursor: "pointer",
                    display: "grid",
                    placeItems: "center",
                  }}
                >
                  ✕
                </button>
              </div>
            </div>

            {/* 当前上下文感知标签 */}
            <div
              style={{
                marginTop: 9,
                display: "flex",
                alignItems: "center",
                gap: 6,
                padding: "5px 9px",
                borderRadius: 9,
                backgroundColor: "var(--card)",
                border: "1px solid rgba(50,109,255,0.22)",
                fontSize: 11,
                fontWeight: 700,
                color: "var(--foreground)",
              }}
            >
              <span
                style={{
                  width: 6,
                  height: 6,
                  borderRadius: "50%",
                  backgroundColor: "#10B981",
                  boxShadow: "0 0 8px rgba(16,185,129,0.7)",
                  flexShrink: 0,
                }}
              />
              <span style={{ whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                当前感知：{modLabel} · {t.meta.name} · 在途 {metrics.activeCount} 件
              </span>
            </div>
          </div>

          {/* 场景化快捷追问（随 activeModule 动态切换） */}
          <div
            style={{
              padding: "8px 12px",
              borderBottom: "1px solid var(--border)",
              backgroundColor: "var(--row-bg, rgba(15,23,42,0.02))",
              display: "flex",
              flexDirection: "column",
              gap: 5,
              flexShrink: 0,
            }}
          >
            <div style={{ fontSize: 10, fontWeight: 700, color: "var(--muted-foreground)", letterSpacing: "0.04em" }}>
              ✦ {modLabel}场景快捷追问
            </div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 5 }}>
              {quickPrompts.map(qp => (
                <button
                  key={qp}
                  type="button"
                  onClick={() => handleAsk(qp)}
                  style={{
                    border: "1px solid rgba(99,102,241,0.24)",
                    background: "var(--card)",
                    color: "var(--foreground)",
                    borderRadius: 999,
                    padding: "4px 9px",
                    fontSize: 11,
                    fontWeight: 600,
                    cursor: "pointer",
                    textAlign: "left",
                    lineHeight: 1.3,
                  }}
                >
                  {qp}
                </button>
              ))}
            </div>
          </div>

          {/* 对话消息流 */}
          <div
            ref={listRef}
            style={{
              flex: 1,
              overflowY: "auto",
              padding: "10px 12px",
              display: "flex",
              flexDirection: "column",
              gap: 10,
              minHeight: 0,
            }}
          >
            {messages.map(m => (
              <div
                key={m.id}
                style={{
                  display: "flex",
                  flexDirection: "column",
                  alignItems: m.role === "user" ? "flex-end" : "flex-start",
                  gap: 6,
                }}
              >
                <div
                  style={{
                    maxWidth: "92%",
                    padding: "9px 11px",
                    borderRadius: m.role === "user" ? "13px 13px 4px 13px" : "13px 13px 13px 4px",
                    background:
                      m.role === "user"
                        ? "linear-gradient(135deg, #326DFF 0%, #6366F1 100%)"
                        : "var(--card)",
                    border: m.role === "user" ? "none" : "1px solid var(--border)",
                    color: m.role === "user" ? "#FFFFFF" : "var(--foreground)",
                    fontSize: 12,
                    lineHeight: 1.58,
                    boxShadow: m.role === "user" ? "0 4px 12px rgba(50,109,255,0.24)" : "var(--shadow)",
                  }}
                >
                  <div style={{ fontWeight: m.role === "user" ? 600 : 500 }}>{m.text}</div>
                  {m.bullets && m.bullets.length > 0 && (
                    <ul style={{ margin: "6px 0 0", paddingLeft: 16, display: "flex", flexDirection: "column", gap: 3 }}>
                      {m.bullets.map((b, i) => (
                        <li key={i} style={{ fontSize: 11.5, color: "var(--text-sub, var(--foreground))" }}>
                          {b}
                        </li>
                      ))}
                    </ul>
                  )}
                  <div
                    style={{
                      marginTop: 4,
                      fontSize: 9.5,
                      opacity: 0.65,
                      textAlign: m.role === "user" ? "right" : "left",
                    }}
                  >
                    {m.role === "assistant" ? "✦ SeeTime 智能体 · " : ""}
                    {fmtClock(m.at)}
                  </div>
                </div>

                {/* Chat-to-Action 可执行动作芯片 */}
                {m.actions && m.actions.length > 0 && (
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 6, maxWidth: "96%" }}>
                    {m.actions.map((ac, idx) => (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => runAction(ac)}
                        style={{
                          border: "1px solid rgba(50,109,255,0.34)",
                          background: "rgba(50,109,255,0.09)",
                          color: "var(--primary, #326DFF)",
                          borderRadius: 999,
                          padding: "4px 10px",
                          fontSize: 11,
                          fontWeight: 700,
                          cursor: "pointer",
                          display: "inline-flex",
                          alignItems: "center",
                          gap: 4,
                        }}
                      >
                        {ac.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>

          {/* 底部自由提问输入栏 */}
          <div
            style={{
              padding: "9px 11px",
              borderTop: "1px solid var(--border)",
              backgroundColor: "var(--card)",
              display: "flex",
              alignItems: "center",
              gap: 7,
              flexShrink: 0,
            }}
          >
            <input
              value={input}
              onChange={e => setInput(e.target.value)}
              onKeyDown={e => {
                if (e.key === "Enter") handleAsk(input)
              }}
              placeholder="提问态势、查案号或下达指令…"
              style={{
                flex: 1,
                height: 34,
                borderRadius: 999,
                border: "1px solid var(--border)",
                backgroundColor: "var(--row-bg, transparent)",
                color: "var(--foreground)",
                padding: "0 12px",
                fontSize: 12,
                outline: "none",
                minWidth: 0,
              }}
            />
            <button
              type="button"
              onClick={() => handleAsk(input)}
              disabled={!input.trim()}
              style={{
                height: 34,
                padding: "0 13px",
                borderRadius: 999,
                border: "none",
                background: input.trim()
                  ? "linear-gradient(135deg, #326DFF 0%, #7C3AED 100%)"
                  : "var(--card-2, #E2E8F0)",
                color: input.trim() ? "#FFFFFF" : "var(--muted-foreground)",
                fontSize: 12,
                fontWeight: 800,
                cursor: input.trim() ? "pointer" : "not-allowed",
                flexShrink: 0,
              }}
            >
              发送
            </button>
          </div>
        </div>
      )}

      {/* 右侧边缘中段磁吸迷你光球（平时仅 ✦ + 极简角标约 40px，悬停平滑展开「问 AI」，绝不遮挡大屏底部时间轴） */}
      {!open && (
        <button
          type="button"
          onClick={() => {
            setHovered(false)
            setOpen(true)
          }}
          onMouseEnter={() => setHovered(true)}
          onMouseLeave={() => setHovered(false)}
          title={`问 SeeTime 智能体（当前在途 ${metrics.activeCount} 件）`}
          style={{
            position: "fixed",
            right: tabRightOffset,
            top: "52%",
            transform: "translateY(-50%)",
            zIndex: 45,
            minWidth: 40,
            padding: "10px 10px 10px 13px",
            borderRadius: "22px 0 0 22px",
            border: "1px solid rgba(165,180,252,0.52)",
            borderRight: "none",
            background:
              "linear-gradient(135deg, rgba(50,109,255,0.90) 0%, rgba(99,102,241,0.90) 55%, rgba(124,58,237,0.90) 100%)",
            backdropFilter: "blur(14px)",
            WebkitBackdropFilter: "blur(14px)",
            color: "#FFFFFF",
            fontSize: 12.5,
            fontWeight: 800,
            letterSpacing: "0.02em",
            cursor: "pointer",
            display: "inline-flex",
            alignItems: "center",
            justifyContent: "center",
            animation: hovered ? "none" : "seetimeAiMagnetGlow 3.2s ease-in-out infinite",
            boxShadow:
              "0 8px 26px rgba(50,109,255,0.46), 0 0 20px rgba(124,58,237,0.34), inset 0 1px 0 rgba(255,255,255,0.32)",
            transition: "right 0.25s ease, box-shadow 0.2s ease, background 0.2s ease",
            fontFamily: "'Noto Sans SC','Inter',system-ui,sans-serif",
          }}
        >
          <span
            style={{
              position: "relative",
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
              fontSize: 15,
              lineHeight: 1,
              flexShrink: 0,
            }}
          >
            ✦
            {metrics.activeCount > 0 && (
              <span
                style={{
                  position: "absolute",
                  top: -3,
                  right: -4,
                  width: 6,
                  height: 6,
                  borderRadius: "50%",
                  backgroundColor: hasOverdue ? "#FB7185" : "#22D3EE",
                  border: "1px solid rgba(255,255,255,0.9)",
                  boxShadow: hasOverdue
                    ? "0 0 6px rgba(251,113,133,0.9)"
                    : "0 0 6px rgba(34,211,238,0.9)",
                }}
              />
            )}
          </span>
          <span
            style={{
              display: "inline-block",
              maxWidth: hovered ? 44 : 0,
              opacity: hovered ? 1 : 0,
              marginLeft: hovered ? 6 : 0,
              overflow: "hidden",
              whiteSpace: "nowrap",
              transition: "max-width 0.22s ease, opacity 0.18s ease, margin-left 0.22s ease",
            }}
          >
            问 AI
          </span>
        </button>
      )}
    </>
  )
}

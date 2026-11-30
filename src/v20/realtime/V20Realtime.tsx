// AI 实时治理页面主组件：顶部 Agent 处理池 + 四个工作页签 + 详情 Modal
import React, { useState, useMemo } from "react"
import type { CaseRec, LiveTabId } from "../types"
import { useV20 } from "../store"
import { PageHead } from "../ui"
import AgentPool from "./AgentPool"
import RecognitionTab from "./RecognitionTab"
import AcceptTab from "./AcceptTab"
import DisposeTab from "./DisposeTab"
import VerifyTab from "./VerifyTab"
import CaseDetail from "./CaseDetail"

const TAB_DEFS: { k: LiveTabId; label: string }[] = [
  { k: "recognition", label: "全量识别" },
  { k: "accept", label: "待受理" },
  { k: "dispose", label: "待处置" },
  { k: "verify", label: "待核查" },
]

export default function V20Realtime() {
  const ctx = useV20()
  const { t, me, myRole } = ctx

  const [tab, setTab] = useState<LiveTabId>("accept")
  const [search, setSearch] = useState("")
  const [openedCase, setOpenedCase] = useState<CaseRec | null>(null)

  /** 按 myRole.liveTabs 过滤可显示页签；admin 全开 */
  const visibleTabs = useMemo(() => {
    const allowed = myRole?.liveTabs ?? TAB_DEFS.map(t => t.k)
    return TAB_DEFS.filter(def => allowed.includes(def.k))
  }, [myRole])

  /** tab 不在列表则定位到第一个 */
  const effectiveTab = visibleTabs.some(v => v.k === tab) ? tab : visibleTabs[0]?.k ?? "accept"

  /** 顶部卡片 key → tab 映射 */
  const keyToTab: Record<string, LiveTabId> = {
    accept: "accept",
    dispose: "dispose",
    verify: "verify",
    field: "verify",
    void: "accept", // 作废审核主入口在待受理页签（ACCEPT_VOID_REVIEW）或待核查（VERIFY_VOID_REVIEW）——默认先进 accept，详情内再展示
  }

  const handleGroupClick = (k: string) => {
    const t = keyToTab[k]
    if (t && visibleTabs.some(v => v.k === t)) setTab(t)
  }

  return (
    <div style={{ padding: 14, fontFamily: "inherit" }}>
      <PageHead
        title="AI 实时治理"
        tabs={visibleTabs.map(v => ({ k: v.k, label: v.label }))}
        tab={effectiveTab}
        onTab={k => setTab(k as LiveTabId)}
      />

      <AgentPool
        t={t}
        accountId={me?.id ?? ""}
        onGroupClick={handleGroupClick}
        search={search}
        onSearch={setSearch}
      />

      {effectiveTab === "recognition" && <RecognitionTab ctx={ctx} />}
      {effectiveTab === "accept" && <AcceptTab ctx={ctx} search={search} onCaseClick={setOpenedCase} />}
      {effectiveTab === "dispose" && <DisposeTab ctx={ctx} search={search} onCaseClick={setOpenedCase} />}
      {effectiveTab === "verify" && <VerifyTab ctx={ctx} search={search} onCaseClick={setOpenedCase} />}

      <CaseDetail ctx={ctx} c={openedCase} onClose={() => setOpenedCase(null)} />
    </div>
  )
}

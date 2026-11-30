// 顶部 Agent 处理池：5 张分组卡片 + 存续合计 + 搜索
import React, { useMemo, useState } from "react"
import type { CaseRec, TenantState } from "../types"
import { useAgentPool, stageGroupKey, fmtDur } from "./shared"
import { isOverdue, accountTag, agentPool } from "../store"
import { Card, Tag, SearchBox, ImgThumb } from "../ui"

interface Props {
  t: TenantState
  accountId: string
  onGroupClick: (key: string) => void
  onCaseClick?: (c: CaseRec) => void
  /** 外部搜索值（父组件控制） */
  search: string
  onSearch: (v: string) => void
}

/** 存续合计 KPI 条 */
function KpiBar({ t, accountId }: { t: TenantState; accountId: string }) {
  const p = useAgentPool(t, accountId)
  const items: { label: string; value: number; hint?: string; accent?: boolean }[] = [
    { label: "存续合计", value: p.all.length, accent: true },
    { label: "待我办理", value: p.mineCount },
    { label: "其他在办", value: p.all.length - p.mineCount },
    { label: "待领取", value: p.claimableCount, hint: "可领数" },
  ]
  return (
    <div style={{ display: "flex", gap: 16, flexWrap: "wrap", padding: "12px 14px", background: "var(--card)", border: "1px solid var(--border)", borderRadius: "var(--radius)", marginBottom: 10 }}>
      {items.map(it => (
        <div key={it.label} style={{ display: "flex", flexDirection: "column", gap: 2 }}>
          <div style={{ fontSize: 11, color: "var(--muted-foreground)", fontWeight: 600 }}>{it.label}</div>
          <div style={{ fontSize: 22, fontWeight: 800, color: it.accent ? "var(--primary)" : "var(--foreground)", lineHeight: 1.1 }}>{it.value}</div>
          {it.hint && <div style={{ fontSize: 10, color: "var(--muted-foreground)" }}>{it.hint}</div>}
        </div>
      ))}
    </div>
  )
}

/** 单张分组卡片 */
function GroupCard({
  label, sub, total, overdue, accent, onClick,
}: {
  label: string; sub?: string; total: number; overdue: number; accent?: string; onClick?: () => void
}) {
  return (
    <Card onClick={onClick} style={{ cursor: onClick ? "pointer" : "default", padding: 12 }}>
      <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", marginBottom: 4 }}>
        <div style={{ fontSize: 13, fontWeight: 700, color: "var(--foreground)" }}>{label}</div>
        {sub && <div style={{ fontSize: 10, color: "var(--muted-foreground)" }}>{sub}</div>}
      </div>
      <div style={{ display: "flex", alignItems: "baseline", gap: 10 }}>
        <div style={{ fontSize: 28, fontWeight: 800, color: accent ?? "var(--primary)", lineHeight: 1 }}>{total}</div>
        {overdue > 0 && (
          <Tag c="var(--status-invalid)">超时 {overdue}</Tag>
        )}
      </div>
    </Card>
  )
}

export default function AgentPool({ t, accountId, onGroupClick, search, onSearch }: Props) {
  const pool = useAgentPool(t, accountId)

  return (
    <div style={{ marginBottom: 14 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", marginBottom: 8 }}>
        <div style={{ fontSize: 14, fontWeight: 700, color: "var(--foreground)" }}>Agent 处理池</div>
        <div style={{ fontSize: 11, color: "var(--muted-foreground)" }}>租户：{t.meta.name} · {t.meta.template === "city" ? "城市" : t.meta.template === "scenic" ? "景区" : "轻量直派"}</div>
        <div style={{ flex: 1 }} />
        <SearchBox value={search} onChange={onSearch} placeholder="搜索 编号 / 类型 / 来源" />
      </div>

      <KpiBar t={t} accountId={accountId} />

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: 10 }}>
        {pool.groups.map(g => (
          <GroupCard
            key={g.key}
            label={g.label}
            sub={(g as any).sub}
            total={g.total}
            overdue={g.overdue}
            onClick={() => onGroupClick(g.key)}
          />
        ))}
      </div>
    </div>
  )
}

// V2.0 四大模块组件：Dashboard / Archive / Stats / Workbench
// 严格复用 store.tsx 纯函数、ui.tsx 基础件、types.ts 类型。
// 绝对不修改 store.tsx / types.ts。图片统一走 assetUrl()，严禁硬编码根路径。
import React, { useState } from "react"
import {
  useV20, naturalMs, effectiveMs, fmtDur,
  casesInScope, workbenchGuard, slaSummary, accountOrgLabel, isOrgWide,
} from "./store"
import {
  Btn, Tag, Card, SectionTitle, Drawer, Field, TextInput,
  Table, Td, ImgThumb, ImgViewer, PageHead, assetUrl, fmtTime,
} from "./ui"
import type { CaseRec, CloseResult, TenantState } from "./types"
import { RESULT_LABEL, SUBSTAGE_LABEL, spatialTierOf } from "./types"

/* ─────────────────────── 颜色映射 ─────────────────────── */

const resultColor: Record<CloseResult, string> = {
  CLOSED: "#35B985",
  LOCAL_CLOSED: "#35B985",
  VOIDED: "#6E8197",
  INVALID: "#E45E58",
  SPECIAL_NO_ISSUE: "#E45E58",
}

/* ─────────────────────── 范围隔离（P0-1）共用 ─────────────────────── */

/** 浅灰口径注记（对齐 V1.3 engine S.cardNote：11px / muted） */
const noteStyle: React.CSSProperties = { fontSize: 11, color: "var(--muted-foreground)" }

/** 当前账号数据范围文案：区级/超管=全区，其余=所属组织（街道/单位） */
function scopeRangeLabel(t: TenantState, accountId: string | undefined): string {
  const acc = t.accounts.find(a => a.id === accountId)
  if (acc && !isOrgWide(t, acc.orgId)) return accountOrgLabel(t, accountId) || "本单位"
  return t.meta.rootArea || "全域"
}

/** 范围内口径统计：基于 casesInScope 结果汇总；合案从属单不计，分母按 closeKind/result 剔除 */
function scopedStats(cases: CaseRec[]) {
  const ended = cases.filter(c => c.status === "ENDED" && c.result)
  const by = (r: CloseResult) => ended.filter(c => c.result === r).length
  const camera = cases.filter(c => c.sources[0]?.source === "摄像头识别")
  return {
    total: ended.length,
    closed: by("CLOSED"),
    localClosed: by("LOCAL_CLOSED"),
    /** 区级立案考核分母：已剔除街道闭环 */
    districtFiled: ended.filter(c => c.result !== "LOCAL_CLOSED").length,
    /** 单位处置时长分母：结案中已剔除自然消散 */
    disposalBase: ended.filter(c => (c.result === "CLOSED" || c.result === "LOCAL_CLOSED") && c.closeKind !== "自然消散").length,
    cameraFunnel: {
      /** 相机识别漏斗：仅相机来源计入，人工上报来源剔除 */
      identified: camera.length,
      filed: camera.filter(c => c.status === "ENDED" && c.result === "CLOSED").length,
    },
  }
}

/** 口径说明一句话（Dashboard / Stats 顶部共用） */
function scopeNote(st: ReturnType<typeof scopedStats>): string {
  return `自然消散结案不计入单位处置时长分母（现 ${st.disposalBase} 件）；街道闭环不计入区级立案考核分母（现 ${st.districtFiled} 件）；人工上报来源不计入相机识别漏斗`
}

/* ─────────────────────── 1. V20Dashboard ─────────────────────── */

export function V20Dashboard(props: { children: React.ReactNode }) {
  const { t, me } = useV20()
  // 范围隔离（P0-1）：统计口径按顶栏账号辖区过滤
  const st = scopedStats(casesInScope(t, me?.id))
  // 城管模板(template=city) → "街道闭环"；景区(scenic)/轻量(light) → "属地闭环"
  const label = t.meta.localClosedLabel

  return (
    <div style={{ position: "relative", height: "100%", width: "100%", display: "flex", flexDirection: "column" }}>
      {/* 紧凑页头行：数据范围胶囊 + 口径说明 + 属地自闭环单列统计（单行省高，保证 1440×900 下首屏左栏完整展示） */}
      <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "6px 16px 2px", flexShrink: 0, overflow: "hidden" }}>
        <Tag c="var(--primary)">数据范围：{scopeRangeLabel(t, me?.id)}</Tag>
        <span style={{ ...noteStyle, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{scopeNote(st)}</span>
        <div
          style={{
            marginLeft: "auto", flexShrink: 0,
            display: "inline-flex", alignItems: "center", gap: 6,
            padding: "3px 10px", borderRadius: 999,
            background: "rgba(53,185,133,0.12)",
            color: "var(--green)",
            border: "1px solid rgba(53,185,133,0.32)",
            fontSize: 11.5, fontWeight: 600,
          }}
        >
          <span style={{ width: 6, height: 6, borderRadius: 4, background: "var(--green)" }} />
          {label}单列 · {st.localClosed} 件
        </div>
      </div>

      {/* 100% 保留 V1.3 大屏完整交互（父组件 children 透传） */}
      <div style={{ flex: 1, minHeight: 0 }}>{props.children}</div>
    </div>
  )
}

/* ─────────────────────── 2. V20Archive ─────────────────────── */

const ARCHIVE_TABS = (localLabel: string) => [
  { k: "all", label: "全部" },
  { k: "CLOSED", label: "结案" },
  { k: "VOIDED", label: "作废" },
  { k: "INVALID", label: "无效" },
  { k: "LOCAL_CLOSED", label: localLabel },
  { k: "SPECIAL_NO_ISSUE", label: "专项无问题" },
]

/* 结案 Tab 二级筛选细类（依据 closeKind：自然消散 / 其余=核查结案） */
const CLOSE_SUB_TABS = [
  { k: "all", label: "全部" },
  { k: "核查结案", label: "核查结案" },
  { k: "自然消散", label: "自然消散" },
]

export function V20Archive() {
  const { t, me } = useV20()
  const [tab, setTab] = useState<string>("all")
  const [closeSub, setCloseSub] = useState<string>("all")
  const [kw, setKw] = useState("")
  const [selectedCase, setSelectedCase] = useState<CaseRec | null>(null)
  const [viewer, setViewer] = useState<string | null>(null)

  // 超管租户：直接渲染 customers 列表（案件全空）
  if (t.meta.id === "seetime") {
    return <ArchiveSuperAdmin t={t} />
  }

  const localLabel = t.meta.localClosedLabel
  const tabs = ARCHIVE_TABS(localLabel)
  // 范围隔离（P0-1）：按顶栏账号辖区过滤；档案仅收录终态案件（result 非空，已结束）
  const all = casesInScope(t, me?.id).filter(c => c.result && !c.mergedInto)

  // 搜索索引：主案号 + 位置/类型 + 全部外部源单号
  const q = kw.trim().toLowerCase()
  const hitKw = (c: CaseRec) => {
    if (!q) return true
    return [c.id, c.locationDesc, c.type.category, c.type.major, c.type.minor, ...c.sources.map(s => s.sourceNo)]
      .join("\n").toLowerCase().includes(q)
  }
  let filtered = (tab === "all" ? all : all.filter(c => c.result === tab)).filter(hitKw)
  // 结案 Tab 二级筛选：核查结案（默认）/ 自然消散（closeKind）
  if (tab === "CLOSED" && closeSub !== "all") {
    filtered = filtered.filter(c => closeSub === "自然消散" ? c.closeKind === "自然消散" : c.closeKind !== "自然消散")
  }

  return (
    <div style={{ height: "100%", display: "flex", flexDirection: "column", overflow: "hidden", padding: 18, gap: 10 }}>
      <PageHead
        title={
          <span style={{ display: "inline-flex", alignItems: "center", gap: 10 }}>
            <span>事件档案</span>
            <Tag c="var(--primary)">数据范围：{scopeRangeLabel(t, me?.id)}</Tag>
          </span>
        }
        tabs={tabs}
        tab={tab}
        onTab={setTab}
        right={
          <>
            <TextInput
              value={kw}
              onChange={e => setKw(e.target.value)}
              placeholder="搜索案号 / 位置 / 类型 / 外部源单号"
              style={{ width: 256, height: 32 }}
            />
            <span style={{ fontSize: 12, color: "var(--muted-foreground)" }}>已结束归档 · 共 {filtered.length} 件</span>
          </>
        }
      />

      {tab === "CLOSED" && (
        <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
          <span style={{ fontSize: 11, color: "var(--muted-foreground)" }}>结案细类</span>
          {CLOSE_SUB_TABS.map(x => (
            <div
              key={x.k}
              onClick={() => setCloseSub(x.k)}
              style={{
                padding: "3px 10px", borderRadius: 999, fontSize: 12, fontWeight: 600, cursor: "pointer",
                background: closeSub === x.k ? "var(--primary)" : "var(--card)",
                color: closeSub === x.k ? "var(--primary-foreground)" : "var(--muted-foreground)",
                border: `1px solid ${closeSub === x.k ? "var(--primary)" : "var(--border)"}`,
              }}
            >
              {x.label}
            </div>
          ))}
        </div>
      )}

      <div style={{ flex: 1, overflow: "auto" }}>
        <Table
          cols={[
            { k: "id", label: "案件号", w: 140 },
            { k: "thumb", label: "现场图", w: 78 },
            { k: "source", label: "来源渠道", w: 126 },
            { k: "type", label: "事件类型", w: 148 },
            { k: "location", label: "发生位置" },
            { k: "result", label: "归档结论", w: 148 },
            { k: "dur", label: "有效耗时", w: 106 },
            { k: "time", label: "归档时间", w: 118 },
            { k: "op", label: "操作", w: 76 },
          ]}
          empty={q ? "未找到匹配的已归档事件" : "当前范围内暂无已结束归档事件"}
        >
          {filtered.map(c => (
            <ArchiveRow key={c.id} c={c} localLabel={localLabel} onOpen={() => setSelectedCase(c)} />
          ))}
        </Table>
      </div>

      {selectedCase && (
        <ArchiveDetailDrawer
          c={selectedCase}
          localLabel={localLabel}
          onClose={() => setSelectedCase(null)}
          viewer={viewer}
          setViewer={setViewer}
        />
      )}
      <ImgViewer src={viewer} onClose={() => setViewer(null)} />
    </div>
  )
}

function ArchiveRow({ c, localLabel, onOpen }: { c: CaseRec; localLabel: string; onOpen: () => void }) {
  const r = c.result
  return (
    <tr
      onClick={onOpen}
      style={{ cursor: "pointer" }}
      onMouseEnter={e => { e.currentTarget.style.background = "var(--row-hover)" }}
      onMouseLeave={e => { e.currentTarget.style.background = "transparent" }}
    >
      <Td>
        <span style={{ fontFamily: "JetBrains Mono, monospace", fontSize: 12, fontWeight: 700, color: "var(--primary)" }}>
          {c.id}
        </span>
      </Td>
      <Td>
        <ImgThumb src={c.sources[0]?.imgs[0] ?? ""} w={56} h={38} />
      </Td>
      <Td style={{ whiteSpace: "nowrap" }}>
        <span>{c.sources[0]?.source ?? c.source}</span>
        {c.sources.length > 1 && <Tag c="var(--primary)" style={{ marginLeft: 4 }}>+{c.sources.length - 1}</Tag>}
      </Td>
      <Td>
        <div style={{ fontWeight: 600, color: "var(--foreground)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{c.type.minor}</div>
        <div style={{ fontSize: 11, color: "var(--muted-foreground)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{c.spatialUnit}</div>
      </Td>
      <Td style={{ whiteSpace: "nowrap" }}><span title={c.locationDesc}>{c.locationDesc}</span></Td>
      <Td style={{ whiteSpace: "nowrap" }}>
        {r
          ? <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
              <Tag c={resultColor[r]}>{r === "LOCAL_CLOSED" ? localLabel : RESULT_LABEL[r]}</Tag>
              {r === "CLOSED" && c.closeKind === "自然消散" && <Tag c="#8B5CF6">自然消散</Tag>}
            </span>
          : <span style={{ color: "var(--muted-foreground)", fontSize: 12 }}>已归档</span>}
      </Td>
      <Td style={{ fontFamily: "JetBrains Mono, monospace", fontSize: 12, whiteSpace: "nowrap" }}>{fmtDur(effectiveMs(c))}</Td>
      <Td style={{ fontFamily: "JetBrains Mono, monospace", fontSize: 11.5, color: "var(--muted-foreground)", whiteSpace: "nowrap" }}>{c.endedAt ? fmtTime(c.endedAt) : "—"}</Td>
      <Td onClick={e => { e.stopPropagation(); onOpen() }}><Btn v="soft" sm onClick={onOpen}>详情</Btn></Td>
    </tr>
  )
}

/* ────── 超管租户档案：customers 列表 ────── */

function ArchiveSuperAdmin({ t }: { t: TenantState }) {
  const customers = t.customers ?? []
  return (
    <div style={{ padding: 20 }}>
      <PageHead title="事件档案" right={<Tag c="#326DFF">平台超管视角</Tag>} />
      {customers.length === 0 ? (
        <Card style={{ padding: 32, textAlign: "center", color: "var(--muted-foreground)" }}>
          超管租户「{t.meta.name}」下无独立案件。<br />
          请在治理配置中开户后切换至具体租户查看档案。
        </Card>
      ) : (
        <Table
          cols={[
            { k: "id", label: "租户", w: 200 },
            { k: "template", label: "行业模板", w: 140 },
            { k: "time", label: "开户时间", w: 200 },
          ]}
        >
          {customers.map(cu => (
            <tr key={cu.id}>
              <Td>{cu.name}</Td>
              <Td>
                <Tag c={cu.template === "city" ? "#326DFF" : cu.template === "scenic" ? "#F59E0B" : "#10B981"}>
                  {cu.template === "city" ? "城市治理" : cu.template === "scenic" ? "智慧景区" : "轻量直派"}
                </Tag>
              </Td>
              <Td>{fmtTime(cu.createdAt)}</Td>
            </tr>
          ))}
        </Table>
      )}
    </div>
  )
}

/* ────── 档案详情 Drawer ────── */

function ArchiveDetailDrawer({
  c, localLabel, onClose, viewer, setViewer,
}: {
  c: CaseRec
  localLabel: string
  onClose: () => void
  viewer: string | null
  setViewer: (v: string | null) => void
}) {
  const [expandAll, setExpandAll] = useState(false)

  // SLA 账本统一走 slaSummary：自然总历时 / 有效办理耗时 / 暂停扣除与明细
  const sla = slaSummary(c)
  // 自然消散理由：取时间线中「自然消散」留痕详情
  const naturalReason = c.timeline.find(tr => tr.action.includes("自然消散"))?.detail

  // rounds：默认展开最新 2 轮，expandAll 展开全部
  const showRounds = expandAll ? c.rounds : c.rounds.slice(-2)
  const roundsToHideCount = expandAll ? 0 : Math.max(0, c.rounds.length - 2)

  // 每轮对应的 verifyLogs（按 round 匹配）
  const logsByRound = (roundNo: number) =>
    c.verifyLogs.filter(vl => vl.round === roundNo)

  // 其余 verifyLogs（按 subStage 分组）
  const otherLogs = c.verifyLogs.filter(vl =>
    !c.rounds.some(r => r.round === vl.round)
  )
  const otherLogsByStage = (() => {
    const g: Record<string, typeof c.verifyLogs> = {}
    for (const vl of otherLogs) {
      const k = vl.stage || "未分类"
      ;(g[k] ||= []).push(vl)
    }
    return g
  })()

  return (
    <Drawer w={960} onClose={onClose} title={
      <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
        <span style={{ fontFamily: "JetBrains Mono, monospace", color: "var(--primary)" }}>{c.id}</span>
        {c.result && <Tag c={resultColor[c.result]}>{c.result === "LOCAL_CLOSED" ? localLabel : RESULT_LABEL[c.result]}</Tag>}
        {c.closeKind === "自然消散" && <Tag c="#8B5CF6">结案·自然消散</Tag>}
      </div>
    }>
      <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>

        {/* 自然消散：头部标注与理由 */}
        {c.closeKind === "自然消散" && (
          <div style={{
            padding: "10px 14px", borderRadius: 8,
            background: "rgba(139,92,246,0.08)", border: "1px solid rgba(139,92,246,0.25)",
            fontSize: 12, color: "#8B5CF6",
          }}>
            ℹ 本事件为「结案·自然消散」{naturalReason ? `：${naturalReason}` : ""}
          </div>
        )}

        {/* 基本信息 */}
        <Card>
          <SectionTitle>基本信息</SectionTitle>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 14, fontSize: 13 }}>
            <div><span style={{ color: "var(--muted-foreground)" }}>来源：</span>{c.sources[0]?.source ?? c.source}</div>
            <div><span style={{ color: "var(--muted-foreground)" }}>类型：</span>{c.type.category} · {c.type.major}</div>
            <div><span style={{ color: "var(--muted-foreground)" }}>等级：</span>{c.level}</div>
            <div><span style={{ color: "var(--muted-foreground)" }}>位置：</span>{c.locationDesc}</div>
            <div>
              <span style={{ color: "var(--muted-foreground)" }}>
                {spatialTierOf(useV20().t.meta) === "grid"
                  ? "街道·网格："
                  : spatialTierOf(useV20().t.meta) === "subarea"
                    ? `所属${useV20().t.meta.unitTerm ?? "街道"}：`
                    : "采集设备/模式："}
              </span>
              {spatialTierOf(useV20().t.meta) === "grid"
                ? `${c.spatialUnit}${c.gridName ? ` · ${c.gridName}` : ""}`
                : spatialTierOf(useV20().t.meta) === "subarea"
                  ? c.spatialUnit
                  : (c.camera || "全景区直管（无片区）")}
            </div>
            <div><span style={{ color: "var(--muted-foreground)" }}>当前阶段：</span>{SUBSTAGE_LABEL[c.subStage]}</div>
            <div><span style={{ color: "var(--muted-foreground)" }}>创建时间：</span>{fmtTime(c.createdAt)}</div>
            <div><span style={{ color: "var(--muted-foreground)" }}>结束时间：</span>{c.endedAt ? fmtTime(c.endedAt) : "—"}</div>
            <div><span style={{ color: "var(--muted-foreground)" }}>处置轮次：</span>{c.rounds.length} 轮</div>
          </div>
        </Card>

        {/* 多来源凭证区（sources 并列展示） */}
        <Card>
          <SectionTitle extra={<Tag c="#326DFF">来源接入数 {c.sources.length}</Tag>}>
            多来源凭证
          </SectionTitle>
          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            {c.sources.map((src, i) => (
              <div key={i} style={{
                border: "1px solid var(--border)", borderRadius: 8, padding: 12,
                background: "var(--card-2)",
              }}>
                <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 8 }}>
                  <Tag c="#326DFF">{src.source}</Tag>
                  <span style={{ fontFamily: "JetBrains Mono, monospace", fontSize: 12, color: "var(--muted-foreground)" }}>
                    {src.sourceNo}
                  </span>
                  {src.reporter && <span style={{ fontSize: 12, color: "var(--muted-foreground)" }}>· 上报人 {src.reporter}</span>}
                  <span style={{ fontSize: 12, color: "var(--muted-foreground)", marginLeft: "auto" }}>
                    {fmtTime(src.at)}
                  </span>
                </div>
                {src.desc && <div style={{ fontSize: 12, color: "var(--foreground)", marginBottom: 8, lineHeight: 1.6 }}>{src.desc}</div>}
                {src.imgs.length > 0 && (
                  <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                    {src.imgs.map((img, j) => (
                      <ImgThumb key={j} src={img} w={96} h={72} onClick={() => setViewer(img)} />
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        </Card>

        {/* 多轮证据与 AI 留痕 */}
        <Card>
          <SectionTitle extra={
            <div style={{ display: "flex", gap: 6 }}>
              {roundsToHideCount > 0 && (
                <span style={{ fontSize: 11, color: "var(--muted-foreground)" }}>
                  已隐藏 {roundsToHideCount} 轮
                </span>
              )}
              {c.rounds.length > 2 && (
                <Btn v="soft" sm onClick={() => setExpandAll(e => !e)}>
                  {expandAll ? "收起" : "展开全部"}
                </Btn>
              )}
            </div>
          }>
            多轮证据与 AI 留痕
          </SectionTitle>

          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            {/* 各轮处置 */}
            {showRounds.map(r => {
              const logs = logsByRound(r.round)
              return (
                <div key={r.round} style={{
                  border: "1px solid var(--border)", borderRadius: 8, padding: 12,
                  background: "var(--card-2)",
                }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 8 }}>
                    <Tag c="#F59E0B">第 {r.round} 轮处置</Tag>
                    <span style={{ fontSize: 12, color: "var(--muted-foreground)" }}>{fmtTime(r.at)}</span>
                    {r.aiDrafted && <Tag c="#24D6D2">AI 起草</Tag>}
                  </div>
                  <div style={{ fontSize: 12, color: "var(--foreground)", marginBottom: 8, lineHeight: 1.6 }}>
                    {r.note}
                  </div>
                  {r.imgs.length > 0 && (
                    <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 8 }}>
                      {r.imgs.map((img, j) => (
                        <ImgThumb key={j} src={img} w={96} h={72} onClick={() => setViewer(img)} />
                      ))}
                    </div>
                  )}
                  {/* 本轮关联的 AI 核查比对结果 */}
                  {logs.length > 0 && (
                    <div style={{ borderTop: "1px dashed var(--border)", paddingTop: 8 }}>
                      <div style={{ fontSize: 11, fontWeight: 600, color: "var(--accent)", marginBottom: 6 }}>
                        AI 核查比对（{logs.length} 条）
                      </div>
                      {logs.map(vl => (
                        <div key={vl.id} style={{ fontSize: 11, color: "var(--foreground)", marginBottom: 4 }}>
                          · <span style={{ color: "var(--muted-foreground)" }}>[{vl.stage}]</span> {vl.action}
                          {vl.actorName && <span style={{ color: "var(--muted-foreground)" }}> · {vl.actorName}</span>}
                          {vl.note && <div style={{ paddingLeft: 14, color: "var(--muted-foreground)" }}>{vl.note}</div>}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )
            })}

            {/* 其他 verifyLogs 按 subStage 分组 */}
            {Object.keys(otherLogsByStage).length > 0 && (
              <div style={{ border: "1px solid var(--border)", borderRadius: 8, padding: 12, background: "var(--card-2)" }}>
                <div style={{ fontSize: 12, fontWeight: 600, color: "var(--accent)", marginBottom: 8 }}>
                  核查 / 审核留痕
                </div>
                {Object.entries(otherLogsByStage).map(([stage, logs]) => (
                  <div key={stage} style={{ marginBottom: 6 }}>
                    <div style={{ fontSize: 11, fontWeight: 600, color: "var(--muted-foreground)", marginBottom: 2 }}>
                      {stage}（{logs.length}）
                    </div>
                    {logs.map(vl => (
                      <div key={vl.id} style={{ fontSize: 11, paddingLeft: 12, color: "var(--foreground)" }}>
                        · {vl.action}
                        {vl.actorName && <span style={{ color: "var(--muted-foreground)" }}> · {vl.actorName}</span>}
                        {vl.note && <span style={{ color: "var(--muted-foreground)" }}> — {vl.note}</span>}
                      </div>
                    ))}
                  </div>
                ))}
              </div>
            )}

            {/* 外场核查回传 */}
            {c.fieldReturns.length > 0 && (
              <div style={{ border: "1px solid var(--border)", borderRadius: 8, padding: 12, background: "var(--card-2)" }}>
                <div style={{ fontSize: 12, fontWeight: 600, color: "#FF7A42", marginBottom: 8 }}>
                  外场核查回传（{c.fieldReturns.length} 次）
                </div>
                {c.fieldReturns.map((fr, i) => (
                  <div key={i} style={{ marginBottom: 8 }}>
                    <div style={{ fontSize: 11, color: "var(--muted-foreground)" }}>
                      {fmtTime(fr.at)} · {fr.byName}
                    </div>
                    <div style={{ fontSize: 12, marginTop: 2 }}>{fr.note}</div>
                    {fr.imgs.length > 0 && (
                      <div style={{ display: "flex", gap: 6, marginTop: 4 }}>
                        {fr.imgs.map((img, j) => (
                          <ImgThumb key={j} src={img} w={80} h={60} onClick={() => setViewer(img)} />
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </Card>

        {/* SLA 账本 */}
        <Card>
          <SectionTitle extra={
            <div style={{ display: "flex", gap: 14, fontSize: 12 }}>
              <div>
                <span style={{ color: "var(--muted-foreground)" }}>自然总历时：</span>
                <b>{sla.totalText}</b>
              </div>
              <div>
                <span style={{ color: "var(--muted-foreground)" }}>有效办理耗时：</span>
                <b style={{ color: "#326DFF" }}>{sla.effectiveText}</b>
              </div>
              <div>
                <span style={{ color: "var(--muted-foreground)" }}>已暂停扣除：</span>
                <b style={{ color: "#FF7A42" }}>{sla.pausedText}</b>
              </div>
            </div>
          }>
            SLA 账本（{c.sla.length} 段）
          </SectionTitle>
          {sla.pauseItems.length > 0 && (
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 8 }}>
              {sla.pauseItems.map((p, i) => (
                <Tag key={i} c="#FF7A42">⏸ {p.label} · 扣除 {p.durationText}</Tag>
              ))}
            </div>
          )}
          {c.sla.length === 0 ? (
            <div style={{ fontSize: 12, color: "var(--muted-foreground)" }}>暂无 SLA 分段记录</div>
          ) : (
            <Table cols={[
              { k: "idx", label: "#", w: 40 },
              { k: "kind", label: "类型", w: 80 },
              { k: "label", label: "说明", w: 220 },
              { k: "start", label: "开始", w: 120 },
              { k: "end", label: "结束", w: 120 },
              { k: "dur", label: "历时", w: 100 },
              { k: "paused", label: "暂停原因", w: 120 },
            ]}>
              {c.sla.map((seg, i) => {
                const segDur = (seg.end ?? Date.now()) - seg.start
                return (
                  <tr key={seg.id}>
                    <Td style={{ color: "var(--muted-foreground)" }}>{i + 1}</Td>
                    <Td>
                      <Tag c={seg.kind === "处置" ? "#326DFF" : "#8B5CF6"}>{seg.kind}</Tag>
                    </Td>
                    <Td>{seg.label}</Td>
                    <Td style={{ fontFamily: "JetBrains Mono, monospace", fontSize: 11 }}>{fmtTime(seg.start)}</Td>
                    <Td style={{ fontFamily: "JetBrains Mono, monospace", fontSize: 11 }}>
                      {seg.end ? fmtTime(seg.end) : <span style={{ color: "#35B985" }}>进行中</span>}
                    </Td>
                    <Td>{fmtDur(segDur)}</Td>
                    <Td>
                      {seg.pausedBy
                        ? <Tag c="#FF7A42">⏸ {seg.pausedBy}</Tag>
                        : <span style={{ color: "var(--muted-foreground)" }}>—</span>}
                    </Td>
                  </tr>
                )
              })}
            </Table>
          )}
        </Card>

        {/* 属地闭环（小循环）统计提示 */}
        {c.result === "LOCAL_CLOSED" && (
          <div style={{
            padding: "10px 14px", borderRadius: 8,
            background: "rgba(53,185,133,0.08)", border: "1px solid rgba(53,185,133,0.25)",
            fontSize: 12, color: "#35B985",
          }}>
            ℹ 本事件为「{localLabel}」（小循环），不计入区级立案考核分母。
          </div>
        )}

        {/* 作废原因 */}
        {c.result === "VOIDED" && c.voidReason && (
          <div style={{
            padding: "10px 14px", borderRadius: 8,
            background: "rgba(110,129,151,0.10)", border: "1px solid rgba(110,129,151,0.30)",
            fontSize: 12, color: "var(--muted-foreground)",
          }}>
            ℹ 作废原因：{c.voidReason}
          </div>
        )}
      </div>
    </Drawer>
  )
}

/* ─────────────────────── 3. V20Stats ─────────────────────── */

export function V20Stats(props: { children: React.ReactNode }) {
  const { t, me } = useV20()
  // 范围隔离（P0-1）：口径角标数字按顶栏账号辖区过滤
  const stats = scopedStats(casesInScope(t, me?.id))

  return (
    <div style={{ position: "relative", height: "100%", width: "100%", display: "flex", flexDirection: "column" }}>
      {/* 紧凑口径行 */}
      <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "6px 16px 2px", flexShrink: 0, overflow: "hidden" }}>
        <Tag c="var(--primary)">数据范围：{scopeRangeLabel(t, me?.id)}</Tag>
        <span style={{ ...noteStyle, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{scopeNote(stats)}</span>
        <div style={{ marginLeft: "auto", display: "flex", gap: 8, flexShrink: 0 }}>
          <Tag c="var(--primary)">同案去重后相机漏斗 {stats.cameraFunnel.identified}→{stats.cameraFunnel.filed}</Tag>
          <Tag c="var(--green)">{t.meta.localClosedLabel}单列 · {stats.localClosed} 件</Tag>
        </div>
      </div>

      {/* 100% 保留 V1.3 四维页签（必须 flex 纵向约束高度并隐藏外溢，使内部 AIStatisticsV2 独立纵向滚动生效） */}
      <div style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column", overflow: "hidden" }}>{props.children}</div>
    </div>
  )
}

/* ─────────────────────── 4. V20Workbench ─────────────────────── */

const WB_CHAT_KEY = "seetime_v20_wb_chats"

export function V20Workbench(props: { children: React.ReactNode }) {
  const { t, me } = useV20()
  const [queryId, setQueryId] = useState("")
  const [queryCase, setQueryCase] = useState<CaseRec | null>(null)
  // 范围拦截（P0-1）：跨辖区查询的拦截结果态（禁止展示案件任何信息）
  const [blockedMsg, setBlockedMsg] = useState<string | null>(null)
  const [notFound, setNotFound] = useState(false)

  const onQuery = () => {
    const q = queryId.trim().toUpperCase()
    if (!q) {
      setQueryCase(null)
      setBlockedMsg(null)
      setNotFound(false)
      return
    }
    // P0-1：查询前先走辖区拦截，跨辖区案号一律不予展示
    const guard = workbenchGuard(t, me?.id, q)
    if (!guard.allowed) {
      setQueryCase(null)
      setNotFound(false)
      setBlockedMsg(guard.message ?? "当前账号无权查看其他辖区案卷")
      return
    }
    setBlockedMsg(null)
    // 案件号精确匹配（忽略 mergedInto 过滤：工作台查询要能看到所有案件）
    const found = t.cases.find(c => c.id.toUpperCase() === q)
    setQueryCase(found ?? null)
    setNotFound(!found)
  }

  return (
    <div style={{ position: "relative", height: "100%", width: "100%", display: "flex", flexDirection: "column" }}>

      {/* 案件号查询（支持辖区隔离守卫） */}
      <div style={{
        padding: "8px 18px", borderBottom: "1px solid var(--border)",
        background: "var(--card)", display: "flex", alignItems: "center", gap: 10, flexShrink: 0,
      }}>
        <Tag c="var(--primary)">数据范围：{scopeRangeLabel(t, me?.id)}</Tag>
        <span style={{ fontSize: 12, fontWeight: 700, color: "var(--foreground)" }}>案件号精准调阅</span>
        <TextInput
          value={queryId}
          onChange={e => setQueryId(e.target.value)}
          onKeyDown={e => { if (e.key === "Enter") onQuery() }}
          placeholder="输入案件号，如 DC-2026-8001（支持跨辖区拦截校验）"
          style={{ width: 290, height: 32 }}
        />
        <Btn v="primary" sm onClick={onQuery}>调阅案卷</Btn>
      </div>

      {/* 主体区 */}
      <div style={{ flex: 1, display: "flex", overflow: "hidden", minHeight: 0 }}>

        {/* V1.3 对话/文件/任务（100% 保留，children 透传） */}
        <div style={{ flex: 1, overflow: "hidden" }}>
          {props.children}
        </div>

        {/* 右侧：辖区拦截结果态（不展示案件任何信息） */}
        {blockedMsg ? (
          <div style={{
            width: 380, borderLeft: "1px solid var(--border)", background: "var(--card)",
            display: "flex", alignItems: "center", justifyContent: "center", padding: 20,
          }}>
            <div style={{
              width: "100%", border: "1px solid var(--border)", borderRadius: 10,
              background: "var(--card)", boxShadow: "var(--shadow)",
              padding: "26px 18px", textAlign: "center",
              display: "flex", flexDirection: "column", alignItems: "center", gap: 8,
            }}>
              <span style={{ fontSize: 24 }}>🚫</span>
              <div style={{ fontSize: 13, fontWeight: 600, color: "var(--foreground)" }}>{blockedMsg}</div>
              <div style={{ fontSize: 11, color: "var(--muted-foreground)" }}>
                工作台仅可查询本账号辖区内的案件
              </div>
            </div>
          </div>
        ) : notFound ? (
          <div style={{
            width: 380, borderLeft: "1px solid var(--border)", background: "var(--card)",
            display: "flex", alignItems: "center", justifyContent: "center", padding: 20,
          }}>
            <div style={{ fontSize: 12, color: "var(--muted-foreground)" }}>未找到该案号对应的案件</div>
          </div>
        ) : queryCase ? (
          <WorkbenchCasePanel c={queryCase} />
        ) : null}
      </div>
    </div>
  )
}

function WorkbenchCasePanel({ c }: { c: CaseRec }) {
  const natMs = naturalMs(c)
  const effMs = effectiveMs(c)
  const localLabel = useV20().t.meta.localClosedLabel

  return (
    <div style={{
      width: 380, borderLeft: "1px solid var(--border)",
      background: "var(--card)", overflowY: "auto",
      padding: 16, display: "flex", flexDirection: "column", gap: 14,
    }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 4 }}>
        <span style={{ fontFamily: "JetBrains Mono, monospace", color: "var(--accent)", fontSize: 14, fontWeight: 700 }}>
          #{c.id}
        </span>
        {c.result && <Tag c={resultColor[c.result]}>{RESULT_LABEL[c.result]}</Tag>}
        <Tag c={c.path === "小循环" ? "#35B985" : "#326DFF"}>{c.path}</Tag>
      </div>

      {/* SLA 账本速览 */}
      <Card style={{ padding: 12 }}>
        <SectionTitle style={{ fontSize: 12 }}>SLA 账本</SectionTitle>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
          <div>
            <div style={{ fontSize: 11, color: "var(--muted-foreground)" }}>总自然历时</div>
            <div style={{ fontSize: 15, fontWeight: 700 }}>{fmtDur(natMs)}</div>
          </div>
          <div>
            <div style={{ fontSize: 11, color: "var(--muted-foreground)" }}>有效耗时</div>
            <div style={{ fontSize: 15, fontWeight: 700, color: "#326DFF" }}>{fmtDur(effMs)}</div>
          </div>
          <div>
            <div style={{ fontSize: 11, color: "var(--muted-foreground)" }}>暂停时长</div>
            <div style={{ fontSize: 14, color: "#FF7A42", fontWeight: 600 }}>
              {fmtDur(natMs - effMs)}
            </div>
          </div>
          <div>
            <div style={{ fontSize: 11, color: "var(--muted-foreground)" }}>当前阶段</div>
            <div style={{ fontSize: 13, fontWeight: 600 }}>{SUBSTAGE_LABEL[c.subStage]}</div>
          </div>
        </div>
      </Card>

      {/* 各轮处置时间 */}
      <Card style={{ padding: 12 }}>
        <SectionTitle style={{ fontSize: 12 }}>各轮处置时间</SectionTitle>
        {c.rounds.length === 0 ? (
          <div style={{ fontSize: 12, color: "var(--muted-foreground)" }}>暂无处置轮次</div>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            {c.rounds.map(r => (
              <div key={r.round} style={{
                display: "flex", alignItems: "center", gap: 10, fontSize: 12,
                padding: "5px 0", borderBottom: "1px dashed var(--border)",
              }}>
                <Tag c="#F59E0B">第 {r.round} 轮</Tag>
                <span style={{ color: "var(--muted-foreground)", fontFamily: "JetBrains Mono, monospace", fontSize: 11 }}>
                  {fmtTime(r.at)}
                </span>
                {r.aiDrafted && <Tag c="#24D6D2">AI 起草</Tag>}
              </div>
            ))}
          </div>
        )}
      </Card>

      {/* 多来源速览 */}
      <Card style={{ padding: 12 }}>
        <SectionTitle style={{ fontSize: 12 }}>来源（{c.sources.length}）</SectionTitle>
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
          {c.sources.map((src, i) => (
            <Tag key={i} c="#326DFF">{src.source}</Tag>
          ))}
        </div>
      </Card>

      {/* 属地闭环提示 */}
      {c.result === "LOCAL_CLOSED" && (
        <div style={{
          padding: "8px 12px", borderRadius: 8,
          background: "rgba(53,185,133,0.08)", border: "1px solid rgba(53,185,133,0.25)",
          fontSize: 11, color: "#35B985",
        }}>
          ℹ {localLabel}（小循环），不计入区级立案考核分母。
        </div>
      )}
    </div>
  )
}

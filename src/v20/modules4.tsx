// V2.0 四大模块组件：Dashboard / Archive / Stats / Workbench
// 严格复用 store.tsx 纯函数、ui.tsx 基础件、types.ts 类型。
// 绝对不修改 store.tsx / types.ts。图片统一走 assetUrl()，严禁硬编码根路径。
import React, { useState } from "react"
import { useV20, resultStats, naturalMs, effectiveMs, fmtDur } from "./store"
import {
  Btn, Tag, Card, SectionTitle, Drawer, Field, TextInput,
  Table, Td, ImgThumb, ImgViewer, PageHead, assetUrl, fmtTime,
} from "./ui"
import type { CaseRec, CloseResult, TenantState } from "./types"
import { RESULT_LABEL, SUBSTAGE_LABEL } from "./types"

/* ─────────────────────── 颜色映射 ─────────────────────── */

const resultColor: Record<CloseResult, string> = {
  CLOSED: "#35B985",
  LOCAL_CLOSED: "#35B985",
  VOIDED: "#6E8197",
  INVALID: "#E45E58",
  SPECIAL_NO_ISSUE: "#E45E58",
}

/* ─────────────────────── 1. V20Dashboard ─────────────────────── */

export function V20Dashboard(props: { children: React.ReactNode }) {
  const { t } = useV20()
  const stats = resultStats(t)
  // 城管模板(template=city) → "街道闭环"；景区(scenic)/轻量(light) → "属地闭环"
  const label = t.meta.localClosedLabel

  return (
    <div style={{ position: "relative", height: "100%", width: "100%" }}>
      {/* 100% 保留 V1.3 大屏完整交互（父组件 children 透传） */}
      {props.children}

      {/* 右上角属地闭环 chip：圆角胶囊、浅绿底、fixed top */}
      <div
        style={{
          position: "fixed", top: 14, right: 24, zIndex: 100,
          display: "inline-flex", alignItems: "center", gap: 6,
          padding: "6px 14px", borderRadius: 999,
          background: "rgba(53,185,133,0.14)",
          color: "#35B985",
          border: "1px solid rgba(53,185,133,0.35)",
          fontSize: 12, fontWeight: 600,
          boxShadow: "0 2px 10px rgba(53,185,133,0.18)",
          backdropFilter: "blur(4px)",
        }}
      >
        <span style={{ width: 7, height: 7, borderRadius: 4, background: "#35B985" }} />
        {label}（小循环）· {stats.localClosed} 件
      </div>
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

export function V20Archive() {
  const { t } = useV20()
  const [tab, setTab] = useState<string>("all")
  const [selectedCase, setSelectedCase] = useState<CaseRec | null>(null)
  const [viewer, setViewer] = useState<string | null>(null)

  // 超管租户：直接渲染 customers 列表（案件全空）
  if (t.meta.id === "seetime") {
    return <ArchiveSuperAdmin t={t} />
  }

  const localLabel = t.meta.localClosedLabel
  const tabs = ARCHIVE_TABS(localLabel)
  const all = t.cases.filter(c => !c.mergedInto)
  const filtered = tab === "all" ? all : all.filter(c => c.result === tab)

  return (
    <div style={{ height: "100%", display: "flex", flexDirection: "column", overflow: "hidden", padding: 18, gap: 10 }}>
      <PageHead
        title="事件档案"
        tabs={tabs}
        tab={tab}
        onTab={setTab}
        right={<span style={{ fontSize: 12, color: "var(--muted-foreground)" }}>共 {filtered.length} 件</span>}
      />

      <div style={{ flex: 1, overflow: "auto" }}>
        <Table
          cols={[
            { k: "id", label: "案件号", w: 150 },
            { k: "source", label: "来源", w: 120 },
            { k: "type", label: "事件类型", w: 140 },
            { k: "location", label: "位置", w: 220 },
            { k: "path", label: "路径", w: 100 },
            { k: "result", label: "结果", w: 120 },
            { k: "time", label: "完成时间", w: 140 },
            { k: "op", label: "操作", w: 80 },
          ]}
          empty="档案中暂无事件"
        >
          {filtered.map(c => (
            <ArchiveRow key={c.id} c={c} onOpen={() => setSelectedCase(c)} />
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

function ArchiveRow({ c, onOpen }: { c: CaseRec; onOpen: () => void }) {
  const r = c.result
  return (
    <>
      <Td>
        <span style={{ fontFamily: "JetBrains Mono, monospace", color: "var(--accent)" }}>
          {c.id}
        </span>
      </Td>
      <Td>{c.sources[0]?.source ?? c.source}</Td>
      <Td>{c.type.minor}</Td>
      <Td>{c.locationDesc}</Td>
      <Td>
        <Tag c={c.path === "小循环" ? "#35B985" : "#326DFF"}>{c.path}</Tag>
      </Td>
      <Td>
        {r
          ? <Tag c={resultColor[r]}>{RESULT_LABEL[r]}</Tag>
          : <span style={{ color: "var(--muted-foreground)", fontSize: 12 }}>进行中</span>}
      </Td>
      <Td>{c.endedAt ? fmtTime(c.endedAt) : "—"}</Td>
      <Td><Btn v="ghost" sm onClick={onOpen}>详情</Btn></Td>
    </>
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
            <React.Fragment key={cu.id}>
              <Td>{cu.name}</Td>
              <Td>
                <Tag c={cu.template === "city" ? "#326DFF" : cu.template === "scenic" ? "#F59E0B" : "#10B981"}>
                  {cu.template === "city" ? "城市治理" : cu.template === "scenic" ? "智慧景区" : "轻量直派"}
                </Tag>
              </Td>
              <Td>{fmtTime(cu.createdAt)}</Td>
            </React.Fragment>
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
  const { t } = useV20()
  const [expandAll, setExpandAll] = useState(false)

  const stats = resultStats(t)
  const natMs = naturalMs(c)
  const effMs = effectiveMs(c)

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
        <span style={{ fontFamily: "JetBrains Mono, monospace", color: "var(--accent)" }}>{c.id}</span>
        {c.result && <Tag c={resultColor[c.result]}>{RESULT_LABEL[c.result]}</Tag>}
        <Tag c={c.path === "小循环" ? "#35B985" : "#326DFF"}>{c.path}</Tag>
      </div>
    }>
      <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>

        {/* 基本信息 */}
        <Card>
          <SectionTitle>基本信息</SectionTitle>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 14, fontSize: 13 }}>
            <div><span style={{ color: "var(--muted-foreground)" }}>来源：</span>{c.sources[0]?.source ?? c.source}</div>
            <div><span style={{ color: "var(--muted-foreground)" }}>类型：</span>{c.type.category} · {c.type.major}</div>
            <div><span style={{ color: "var(--muted-foreground)" }}>等级：</span>{c.level}</div>
            <div><span style={{ color: "var(--muted-foreground)" }}>位置：</span>{c.locationDesc}</div>
            <div><span style={{ color: "var(--muted-foreground)" }}>空间单元：</span>{c.spatialUnit}</div>
            <div><span style={{ color: "var(--muted-foreground)" }}>当前阶段：</span>{SUBSTAGE_LABEL[c.subStage]}</div>
            <div><span style={{ color: "var(--muted-foreground)" }}>创建时间：</span>{fmtTime(c.createdAt)}</div>
            <div><span style={{ color: "var(--muted-foreground)" }}>结束时间：</span>{c.endedAt ? fmtTime(c.endedAt) : "—"}</div>
            <div><span style={{ color: "var(--muted-foreground)" }}>处置轮次：</span>{c.rounds.length} 轮</div>
          </div>
        </Card>

        {/* 多来源凭证区（sources 并列展示） */}
        <Card>
          <SectionTitle extra={<Tag c="#326DFF">{c.sources.length} 份来源</Tag>}>
            多来源凭证
          </SectionTitle>
          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            {c.sources.map((src, i) => (
              <div key={i} style={{
                border: "1px solid var(--border)", borderRadius: 8, padding: 12,
                background: "var(--card-solid)",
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
                  background: "var(--card-solid)",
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
              <div style={{ border: "1px solid var(--border)", borderRadius: 8, padding: 12, background: "var(--card-solid)" }}>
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
              <div style={{ border: "1px solid var(--border)", borderRadius: 8, padding: 12, background: "var(--card-solid)" }}>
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
                <span style={{ color: "var(--muted-foreground)" }}>总自然历时：</span>
                <b>{fmtDur(natMs)}</b>
              </div>
              <div>
                <span style={{ color: "var(--muted-foreground)" }}>有效耗时：</span>
                <b style={{ color: "#326DFF" }}>{fmtDur(effMs)}</b>
              </div>
            </div>
          }>
            SLA 账本（{c.sla.length} 段）
          </SectionTitle>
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
                  <React.Fragment key={seg.id}>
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
                  </React.Fragment>
                )
              })}
            </Table>
          )}
        </Card>

        {/* 属地闭环（小循环）统计提示 */}
        {stats.localClosed > 0 && c.result === "LOCAL_CLOSED" && (
          <div style={{
            padding: "10px 14px", borderRadius: 8,
            background: "rgba(53,185,133,0.08)", border: "1px solid rgba(53,185,133,0.25)",
            fontSize: 12, color: "#35B985",
          }}>
            ℹ 本事件为「{localLabel}」（小循环），不计入区级立案考核分母。
          </div>
        )}
      </div>
    </Drawer>
  )
}

/* ─────────────────────── 3. V20Stats ─────────────────────── */

export function V20Stats(props: { children: React.ReactNode }) {
  const { t } = useV20()
  const stats = resultStats(t)

  return (
    <div style={{ position: "relative", height: "100%", width: "100%" }}>
      {/* 注入 V2.0 口径角标层 —— 叠加在 V1.3 图表之上，不干扰原有交互 */}
      <div
        style={{
          position: "fixed", top: 14, right: 24, zIndex: 99,
          display: "flex", flexDirection: "column", gap: 8,
          pointerEvents: "none", // 不拦截 V1.3 内部交互
        }}
      >
        {/* 综合态势角标：多源同案只计 1 件 + 相机漏斗 */}
        <div style={{
          padding: "8px 14px", borderRadius: 10,
          background: "rgba(50,109,255,0.08)",
          border: "1px solid rgba(50,109,255,0.25)",
          fontSize: 11.5, color: "#326DFF", fontWeight: 600,
          backdropFilter: "blur(4px)", pointerEvents: "auto",
          boxShadow: "0 2px 10px rgba(50,109,255,0.12)",
        }}>
          📊 多源同案只计 1 件
          <span style={{ marginLeft: 10, color: "var(--muted-foreground)", fontWeight: 500 }}>
            相机漏斗 {stats.cameraFunnel.identified} 识别 → {stats.cameraFunnel.filed} 立案
            <span style={{ fontSize: 10 }}>（手工来源不计入漏斗）</span>
          </span>
        </div>

        {/* 流程运行角标：属地闭环单列 */}
        <div style={{
          padding: "8px 14px", borderRadius: 10,
          background: "rgba(53,185,133,0.10)",
          border: "1px solid rgba(53,185,133,0.30)",
          fontSize: 11.5, color: "#35B985", fontWeight: 600,
          backdropFilter: "blur(4px)", pointerEvents: "auto",
          boxShadow: "0 2px 10px rgba(53,185,133,0.12)",
        }}>
          🔄 {t.meta.localClosedLabel}单列 · {stats.localClosed} 件
          <span style={{ marginLeft: 8, color: "var(--muted-foreground)", fontWeight: 500, fontSize: 10 }}>
            不计入区级立案考核分母
          </span>
        </div>
      </div>

      {/* 100% 保留 V1.3 四维页签 */}
      {props.children}
    </div>
  )
}

/* ─────────────────────── 4. V20Workbench ─────────────────────── */

const WB_CHAT_KEY = "seetime_v20_wb_chats"

export function V20Workbench(props: { children: React.ReactNode }) {
  const { t } = useV20()
  const [queryId, setQueryId] = useState("")
  const [queryCase, setQueryCase] = useState<CaseRec | null>(null)

  const onQuery = () => {
    const q = queryId.trim().toUpperCase()
    if (!q) { setQueryCase(null); return }
    // 案件号精确匹配（忽略 mergedInto 过滤：工作台查询要能看到所有案件）
    const found = t.cases.find(c => c.id.toUpperCase() === q)
    setQueryCase(found ?? null)
  }

  return (
    <div style={{ position: "relative", height: "100%", width: "100%", display: "flex", flexDirection: "column" }}>

      {/* 案件号查询（新增） */}
      <div style={{
        padding: "10px 18px", borderBottom: "1px solid var(--border)",
        background: "var(--card)", display: "flex", alignItems: "center", gap: 12, flexShrink: 0,
      }}>
        <span style={{ fontSize: 12, fontWeight: 600, color: "var(--accent)" }}>🔍 案件号查询</span>
        <TextInput
          value={queryId}
          onChange={e => setQueryId(e.target.value)}
          onKeyDown={e => { if (e.key === "Enter") onQuery() }}
          placeholder="输入案件号，如 DC-2026-8001"
          style={{ width: 280, height: 34 }}
        />
        <Btn v="primary" onClick={onQuery}>查询</Btn>
        <span style={{ fontSize: 11, color: "var(--muted-foreground)" }}>
          本地聊天记录键：{WB_CHAT_KEY}
        </span>
      </div>

      {/* 主体区 */}
      <div style={{ flex: 1, display: "flex", overflow: "hidden", minHeight: 0 }}>

        {/* V1.3 对话/文件/任务（100% 保留，children 透传） */}
        <div style={{ flex: 1, overflow: "hidden" }}>
          {props.children}
        </div>

        {/* 右侧：案件查询结果 */}
        {queryCase && (
          <WorkbenchCasePanel c={queryCase} />
        )}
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

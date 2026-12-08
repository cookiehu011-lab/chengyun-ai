// V2.0 四大模块组件：Dashboard / Archive / Stats / Workbench
// 严格复用 store.tsx 纯函数、ui.tsx 基础件、types.ts 类型。图片统一走 assetUrl()。
import React, { useRef, useState } from "react"
import {
  useV20, naturalMs, effectiveMs, fmtDur,
  casesInScope, workbenchGuard, slaSummary, accountOrgLabel, isOrgWide,
} from "./store"
import {
  Btn, Tag, Card, SectionTitle, Drawer, TextInput,
  Table, Td, ImgThumb, ImgViewer, PageHead, assetUrl, handleImgError, fmtTime,
} from "./ui"
import { eventImage } from "./native"
import CaseLocationMap from "./realtime/CaseLocationMap"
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

/** 当前账号数据范围文案：区级/超管=全区，其余=所属组织（街道/单位） */
function scopeRangeLabel(t: TenantState, accountId: string | undefined): string {
  const acc = t.accounts.find(a => a.id === accountId)
  if (acc && !isOrgWide(t, acc.orgId)) return accountOrgLabel(t, accountId) || "本单位"
  return t.meta.rootArea || "全域"
}

/* ─────────────────────── 1. V20Dashboard ─────────────────────── */

export function V20Dashboard(props: { children: React.ReactNode }) {
  return (
    <div style={{ position: "relative", height: "100%", width: "100%", display: "flex", flexDirection: "column" }}>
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

/* ────── 档案详情用前后影像卷帘/并排比对器（对齐 emcc-qa 测试环境） ────── */

function ArchiveCompareStage({
  leftUrl,
  rightUrl,
  leftLabel,
  rightLabel,
  eventMinor,
  leftTime,
  rightTime,
  mode,
  split,
  onSplitChange,
  showMappedBox,
  leftHasCamera = true,
  showAiDiff = true,
  hasResidualRisk = false,
  onZoomImg,
  height = 292,
}: {
  leftUrl: string
  rightUrl: string
  leftLabel: string
  rightLabel: string
  eventMinor: string
  leftTime?: string
  rightTime?: string
  mode: "slider" | "side"
  split: number
  onSplitChange: (pct: number) => void
  showMappedBox: boolean
  leftHasCamera?: boolean
  showAiDiff?: boolean
  hasResidualRisk?: boolean
  onZoomImg: (src: string) => void
  height?: number
}) {
  const wrapRef = useRef<HTMLDivElement>(null)
  const draggingRef = useRef(false)

  const updateFromClientX = (clientX: number) => {
    const el = wrapRef.current
    if (!el) return
    const rect = el.getBoundingClientRect()
    if (rect.width <= 0) return
    const pct = Math.max(6, Math.min(94, ((clientX - rect.left) / rect.width) * 100))
    onSplitChange(Math.round(pct * 10) / 10)
  }

  if (mode === "side") {
    return (
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
        <style>{`@keyframes v20ArcDiffPulse { 0%, 100% { opacity: 0.96; box-shadow: 0 0 0 0 rgba(245,158,11,0.42); } 50% { opacity: 0.68; box-shadow: 0 0 0 6px rgba(245,158,11,0.0); } }`}</style>
        {[
          { url: leftUrl, label: leftLabel, time: leftTime, isLeft: true },
          { url: rightUrl, label: rightLabel, time: rightTime, isLeft: false },
        ].map((item, idx) => (
          <div
            key={idx}
            onClick={() => onZoomImg(item.url)}
            style={{
              position: "relative", borderRadius: 10, overflow: "hidden", height: height - 20,
              border: "1px solid var(--border)", backgroundColor: "#0F172A", cursor: "zoom-in",
            }}
          >
            <img
              src={assetUrl(item.url)}
              alt={item.label}
              onError={handleImgError}
              style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }}
            />
            {item.isLeft && leftHasCamera && showAiDiff && (
              <div
                style={{
                  position: "absolute", left: "44%", top: "42%", width: "20%", height: "26%",
                  border: "2px solid #EF4444", borderRadius: 5,
                  boxShadow: "inset 0 0 12px rgba(239,68,68,0.22)", pointerEvents: "none",
                }}
              >
                <span style={{
                  position: "absolute", top: -19, left: -2, padding: "1px 6px", borderRadius: 4,
                  backgroundColor: "#EF4444", color: "#fff", fontSize: 10, fontWeight: 700, whiteSpace: "nowrap",
                }}>
                  {eventMinor}
                </span>
              </div>
            )}
            {!item.isLeft && showAiDiff && showMappedBox ? (
              <>
                <div
                  style={{
                    position: "absolute", left: "44%", top: "42%", width: "20%", height: "26%",
                    border: "1.8px dashed #10B981", borderRadius: 5, pointerEvents: "none",
                    backgroundColor: "rgba(16,185,129,0.18)",
                    backgroundImage: "repeating-linear-gradient(-45deg, rgba(16,185,129,0.28) 0px, rgba(16,185,129,0.28) 5px, transparent 5px, transparent 10px)",
                  }}
                >
                  <span style={{
                    position: "absolute", top: -21, left: -2, padding: "1px 6px", borderRadius: 4,
                    backgroundColor: "rgba(5,150,105,0.95)", color: "#fff", fontSize: 10, fontWeight: 700, whiteSpace: "nowrap",
                  }}>
                    ✓ 原识别位已恢复常态
                  </span>
                </div>
                {hasResidualRisk && (
                  <div
                    style={{
                      position: "absolute", left: "66%", top: "58%", width: "13%", height: "16%",
                      border: "2px dashed #F59E0B", borderRadius: 5, pointerEvents: "none",
                      backgroundColor: "rgba(245,158,11,0.18)",
                      animation: "v20ArcDiffPulse 1.8s ease-in-out infinite",
                    }}
                  >
                    <span style={{
                      position: "absolute", top: -21, left: -2, padding: "1px 6px", borderRadius: 4,
                      backgroundColor: "rgba(217,119,6,0.95)", color: "#fff", fontSize: 10, fontWeight: 700, whiteSpace: "nowrap",
                    }}>
                      ⚠️ 复检疑似残留
                    </span>
                  </div>
                )}
                <div style={{
                  position: "absolute", bottom: 32, left: 8, right: 8,
                  padding: "3px 8px", borderRadius: 6, pointerEvents: "none",
                  backgroundColor: "rgba(15,23,42,0.82)",
                  backdropFilter: "blur(8px)", WebkitBackdropFilter: "blur(8px)",
                  border: hasResidualRisk ? "1px solid rgba(245,158,11,0.55)" : "1px solid rgba(16,185,129,0.55)",
                  color: "#F8FAFC", fontSize: 10, fontWeight: 600,
                  display: "inline-flex", alignItems: "center", gap: 4,
                }}>
                  <span style={{ color: hasResidualRisk ? "#FBBF24" : "#34D399", fontWeight: 800 }}>✦</span>
                  <span>
                    {hasResidualRisk
                      ? "AI 同机位复核：最新帧复检出疑似残留目标，建议退回或派外场"
                      : "AI 同机位复核：原识别位目标已消失，路面恢复常态"}
                  </span>
                </div>
              </>
            ) : !item.isLeft && showAiDiff && !showMappedBox ? (
              <div style={{
                position: "absolute", bottom: 32, left: 8, right: 8,
                padding: "3px 8px", borderRadius: 6, pointerEvents: "none",
                backgroundColor: "rgba(15,23,42,0.82)",
                backdropFilter: "blur(8px)", WebkitBackdropFilter: "blur(8px)",
                border: "1px solid rgba(16,185,129,0.50)",
                color: "#F8FAFC", fontSize: 10, fontWeight: 600,
                display: "inline-flex", alignItems: "center", gap: 4,
              }}>
                <span style={{ color: "#34D399", fontWeight: 800 }}>✦</span>
                <span>AI 跨视角语义核验：非同机位实拍不映射原坐标框 · 现场环境特征一致，主体问题已清理</span>
              </div>
            ) : !item.isLeft && showMappedBox ? (
              <div
                style={{
                  position: "absolute", left: "44%", top: "42%", width: "20%", height: "26%",
                  border: "1.8px dashed rgba(53,185,133,0.92)", borderRadius: 5, pointerEvents: "none",
                }}
              >
                <span style={{
                  position: "absolute", top: -19, left: -2, padding: "1px 6px", borderRadius: 4,
                  backgroundColor: "rgba(16,185,129,0.92)", color: "#fff", fontSize: 10, fontWeight: 700, whiteSpace: "nowrap",
                }}>
                  原识别位已恢复常态
                </span>
              </div>
            ) : null}
            <span style={{
              position: "absolute", top: 8, left: 8, padding: "2px 8px", borderRadius: 5,
              backgroundColor: "rgba(15,23,42,0.78)", color: "#fff", fontSize: 11, fontWeight: 700,
            }}>
              {item.label}
            </span>
            {item.time && (
              <span style={{
                position: "absolute", bottom: 8, right: 8, padding: "2px 7px", borderRadius: 4,
                backgroundColor: "rgba(15,23,42,0.68)", color: "#E2E8F0",
                fontFamily: "JetBrains Mono, monospace", fontSize: 10.5,
              }}>
                {item.time}
              </span>
            )}
          </div>
        ))}
      </div>
    )
  }

  return (
    <div
      ref={wrapRef}
      onPointerDown={e => {
        draggingRef.current = true
        ;(e.currentTarget as HTMLDivElement).setPointerCapture(e.pointerId)
        updateFromClientX(e.clientX)
      }}
      onPointerMove={e => {
        if (draggingRef.current) updateFromClientX(e.clientX)
      }}
      onPointerUp={() => { draggingRef.current = false }}
      onPointerCancel={() => { draggingRef.current = false }}
      style={{
        position: "relative", borderRadius: 10, overflow: "hidden", height,
        border: "1px solid var(--border)", backgroundColor: "#0F172A",
        cursor: "ew-resize", userSelect: "none", touchAction: "none",
      }}
    >
      <style>{`@keyframes v20ArcDiffPulse { 0%, 100% { opacity: 0.96; box-shadow: 0 0 0 0 rgba(245,158,11,0.42); } 50% { opacity: 0.68; box-shadow: 0 0 0 6px rgba(245,158,11,0.0); } }`}</style>

      {/* 底层右侧结案/处置画面 */}
      <img
        src={assetUrl(rightUrl)}
        alt={rightLabel}
        onError={handleImgError}
        draggable={false}
        style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }}
      />
      {/* 仅同机位固定相机（showMappedBox）允许在右侧映射原坐标框；非同机位手机实拍严禁叠框 */}
      {showMappedBox && showAiDiff ? (
        <>
          <div
            style={{
              position: "absolute", left: "44%", top: "42%", width: "20%", height: "26%",
              border: "1.8px dashed #10B981", borderRadius: 5, pointerEvents: "none",
              backgroundColor: "rgba(16,185,129,0.18)",
              backgroundImage: "repeating-linear-gradient(-45deg, rgba(16,185,129,0.28) 0px, rgba(16,185,129,0.28) 5px, transparent 5px, transparent 10px)",
              boxShadow: "inset 0 0 12px rgba(16,185,129,0.20)",
            }}
          >
            <span style={{
              position: "absolute", top: -21, left: -2, padding: "1px 7px", borderRadius: 4,
              backgroundColor: "rgba(5,150,105,0.95)", color: "#fff", fontSize: 10, fontWeight: 700, whiteSpace: "nowrap",
              boxShadow: "0 2px 6px rgba(15,23,42,0.35)",
            }}>
              ✓ 原识别位已恢复常态
            </span>
          </div>
          {hasResidualRisk && (
            <div
              style={{
                position: "absolute", left: "66%", top: "58%", width: "13%", height: "16%",
                border: "2px dashed #F59E0B", borderRadius: 5, pointerEvents: "none",
                backgroundColor: "rgba(245,158,11,0.18)",
                animation: "v20ArcDiffPulse 1.8s ease-in-out infinite",
              }}
            >
              <span style={{
                position: "absolute", top: -21, left: -2, padding: "1px 7px", borderRadius: 4,
                backgroundColor: "rgba(217,119,6,0.95)", color: "#fff", fontSize: 10, fontWeight: 700, whiteSpace: "nowrap",
                boxShadow: "0 2px 6px rgba(15,23,42,0.35)",
              }}>
                ⚠️ 复检疑似残留
              </span>
            </div>
          )}
        </>
      ) : showMappedBox ? (
        <div
          style={{
            position: "absolute", left: "44%", top: "42%", width: "20%", height: "26%",
            border: "1.8px dashed rgba(53,185,133,0.95)", borderRadius: 5, pointerEvents: "none",
          }}
        >
          <span style={{
            position: "absolute", top: -20, left: -2, padding: "1px 7px", borderRadius: 4,
            backgroundColor: "rgba(16,185,129,0.92)", color: "#fff", fontSize: 10, fontWeight: 700, whiteSpace: "nowrap",
          }}>
            原识别位已恢复常态
          </span>
        </div>
      ) : null}

      {/* 顶层左侧发生中画面（按滑块比例裁切） */}
      <div style={{ position: "absolute", inset: 0, clipPath: `inset(0 ${100 - split}% 0 0)`, pointerEvents: "none" }}>
        <img
          src={assetUrl(leftUrl)}
          alt={leftLabel}
          onError={handleImgError}
          draggable={false}
          style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }}
        />
        {leftHasCamera && showMappedBox && (
          <div
            style={{
              position: "absolute", left: "44%", top: "42%", width: "20%", height: "26%",
              border: "2.2px solid #EF4444", borderRadius: 5,
              boxShadow: "inset 0 0 14px rgba(239,68,68,0.24)",
            }}
          >
            <span style={{
              position: "absolute", top: -20, left: -2, padding: "1px 7px", borderRadius: 4,
              backgroundColor: "#EF4444", color: "#fff", fontSize: 10, fontWeight: 700, whiteSpace: "nowrap",
            }}>
              {eventMinor}
            </span>
          </div>
        )}
      </div>

      {/* 左右图源标签与时间戳 */}
      <span style={{
        position: "absolute", top: 10, left: 10, padding: "3px 10px", borderRadius: 6,
        backgroundColor: "rgba(15,23,42,0.78)", color: "#fff", fontSize: 11, fontWeight: 700, pointerEvents: "none",
      }}>
        {leftLabel}
      </span>
      <span style={{
        position: "absolute", top: 10, right: 10, padding: "3px 10px", borderRadius: 6,
        backgroundColor: "rgba(15,23,42,0.78)", color: "#fff", fontSize: 11, fontWeight: 700, pointerEvents: "none",
      }}>
        {rightLabel}
      </span>

      {/* 底部 AI 复核磨砂芯片（严禁虚假百分比；同机位 vs 跨视角严格区分） */}
      {showAiDiff && (
        <div
          style={{
            position: "absolute", bottom: 34, left: 10, zIndex: 4,
            padding: "4px 10px", borderRadius: 7, pointerEvents: "none",
            backgroundColor: "rgba(15,23,42,0.82)",
            backdropFilter: "blur(8px)", WebkitBackdropFilter: "blur(8px)",
            border: showMappedBox && hasResidualRisk ? "1px solid rgba(245,158,11,0.55)" : "1px solid rgba(16,185,129,0.55)",
            color: "#F8FAFC", fontSize: 11, fontWeight: 600,
            display: "inline-flex", alignItems: "center", gap: 6,
            boxShadow: "0 4px 14px rgba(15,23,42,0.36)",
            maxWidth: "calc(100% - 20px)",
          }}
        >
          <span style={{ color: showMappedBox && hasResidualRisk ? "#FBBF24" : "#34D399", fontWeight: 800 }}>✦</span>
          <span>
            {showMappedBox
              ? hasResidualRisk
                ? "AI 同机位复核：最新帧复检出疑似残留目标，建议退回或派外场"
                : "AI 同机位复核：原识别位目标已消失，路面恢复常态"
              : "AI 跨视角语义核验：非同机位实拍不映射原坐标框 · 现场环境特征一致，主体问题已清理"}
          </span>
        </div>
      )}

      <span style={{
        position: "absolute", bottom: 8, left: 10, padding: "2px 8px", borderRadius: 5,
        backgroundColor: "rgba(15,23,42,0.56)", color: "rgba(255,255,255,0.88)", fontSize: 10.5, pointerEvents: "none",
      }}>
        {leftTime ? `发现 ${leftTime} · ` : ""}左右拖动分割线比对前后现场
      </span>
      {rightTime && (
        <span style={{
          position: "absolute", bottom: 8, right: 10, padding: "2px 8px", borderRadius: 5,
          backgroundColor: "rgba(15,23,42,0.56)", color: "rgba(255,255,255,0.88)",
          fontFamily: "JetBrains Mono, monospace", fontSize: 10.5, pointerEvents: "none",
        }}>
          结案 {rightTime}
        </span>
      )}

      {/* 中间竖向分割线 + 手柄 */}
      <div style={{
        position: "absolute", top: 0, bottom: 0, left: `${split}%`, transform: "translateX(-1px)",
        width: 2, backgroundColor: "#FFFFFF", boxShadow: "0 0 8px rgba(15,23,42,0.45)", pointerEvents: "none", zIndex: 5,
      }}>
        <div style={{
          position: "absolute", top: "50%", left: "50%", transform: "translate(-50%, -50%)",
          width: 30, height: 30, borderRadius: "50%", backgroundColor: "#FFFFFF", color: "#334155",
          display: "grid", placeItems: "center", fontSize: 13, fontWeight: 900,
          boxShadow: "0 4px 14px rgba(15,23,42,0.34)", border: "1px solid rgba(148,163,184,0.4)",
        }}>
          ↔
        </div>
      </div>
    </div>
  )
}

/* ────── 档案详情 Drawer ────── */

function ArchiveDetailDrawer({
  c, localLabel, onClose, setViewer,
}: {
  c: CaseRec
  localLabel: string
  onClose: () => void
  viewer: string | null
  setViewer: (v: string | null) => void
}) {
  const { t } = useV20()
  const tier = spatialTierOf(t.meta)
  const hasMapEntry = c.hasCoords !== false && Boolean(c.locationDesc && c.locationDesc.trim())
  const hasCamera = Boolean(c.camera)

  // 判断是否有前后对比证据（结案/小循环闭环 且 存在处置回传、外场回传或相机结案图）
  const hasAfterEvidence =
    c.rounds.length > 0 ||
    c.fieldReturns.length > 0 ||
    ((c.result === "CLOSED" || c.result === "LOCAL_CLOSED") && c.closeKind !== "自然消散" && hasCamera)

  const initialRightSource: "camera" | "dispose" | "field" =
    hasCamera && c.rounds.length === 0
      ? "camera"
      : c.rounds.length > 0
        ? "dispose"
        : c.fieldReturns.length > 0
          ? "field"
          : "camera"
  const [rightSource, setRightSource] = useState<"camera" | "dispose" | "field">(initialRightSource)
  const [compareMode, setCompareMode] = useState<"slider" | "side">(
    hasCamera && initialRightSource === "camera" ? "slider" : "side",
  )
  const [selectedRoundNo, setSelectedRoundNo] = useState<number>(Math.max(1, c.rounds.length))
  const [splitPct, setSplitPct] = useState(50)
  const [aiDiffOverlay, setAiDiffOverlay] = useState(true)
  const [singleStage, setSingleStage] = useState<"before" | "during" | "after">("during")
  const [showMapModal, setShowMapModal] = useState(false)
  const [zoomCompareOpen, setZoomCompareOpen] = useState(false)
  const [traceTab, setTraceTab] = useState<"rounds" | "sources">("rounds")
  const hasResidualRisk = c.returnedCount > 0 && c.status !== "ENDED"
  const isSameCamera = rightSource === "camera" && hasCamera

  // 切换右侧图源：切到非同机位手机实拍（处置图/外场图）时自动切为并排双图，避免卷帘错位
  const switchRightSource = (target: "camera" | "dispose" | "field") => {
    setRightSource(target)
    if (target === "camera" && hasCamera) {
      setCompareMode("slider")
    } else {
      setCompareMode("side")
    }
  }

  // SLA 账本统一走 slaSummary：自然总历时 / 有效办理耗时 / 暂停扣除与明细
  const sla = slaSummary(c)
  const naturalReason = c.timeline.find(tr => tr.action.includes("自然消散"))?.detail
  const invalidReason = c.verifyLogs.find(vl => vl.action.includes("无效"))?.note || c.timeline.find(tr => tr.action.includes("无效"))?.detail

  // 左右对比图源解析
  const occurUrl = c.sources[0]?.imgs[0] ?? eventImage(c.type.minor, "during")
  const beforeSceneUrl = eventImage(c.type.minor, "before")
  const afterCameraUrl = eventImage(c.type.minor, "after")

  const activeRoundObj = c.rounds.find(r => r.round === selectedRoundNo) ?? c.rounds[c.rounds.length - 1]
  const activeDisposeUrl = activeRoundObj?.imgs[0] ?? afterCameraUrl
  const latestField = c.fieldReturns[c.fieldReturns.length - 1]
  const activeFieldUrl = latestField?.imgs[latestField.imgs.length - 1]

  const effectiveRightUrl =
    rightSource === "camera" && hasCamera
      ? afterCameraUrl
      : rightSource === "field" && activeFieldUrl
        ? activeFieldUrl
        : activeDisposeUrl

  const effectiveRightLabel =
    rightSource === "camera" && hasCamera
      ? "结案相机画面"
      : rightSource === "field" && activeFieldUrl
        ? `外场实勘 (${latestField?.byName ?? "核查员"})`
        : activeRoundObj
          ? `第 ${activeRoundObj.round} 轮处置图`
          : "结案复核画面"

  const effectiveRightTime =
    rightSource === "field" && latestField
      ? fmtTime(latestField.at)
      : activeRoundObj
        ? fmtTime(activeRoundObj.at)
        : c.endedAt
          ? fmtTime(c.endedAt)
          : undefined

  const logsByRound = (roundNo: number) => c.verifyLogs.filter(vl => vl.round === roundNo)

  return (
    <Drawer w={740} onClose={onClose} title={
      <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
        <span style={{ fontFamily: "JetBrains Mono, monospace", color: "var(--primary)", fontWeight: 800 }}>{c.id}</span>
        <span style={{ fontSize: 14, fontWeight: 700, color: "var(--foreground)" }}>{c.type.minor}</span>
        {c.result && <Tag c={resultColor[c.result]}>{c.result === "LOCAL_CLOSED" ? localLabel : RESULT_LABEL[c.result]}</Tag>}
        {c.closeKind === "自然消散" && <Tag c="#8B5CF6">自然消散</Tag>}
        {hasMapEntry && (
          <Btn v="soft" sm onClick={() => setShowMapModal(v => !v)} style={{ marginLeft: 4 }}>
            📍 {showMapModal ? "收起位置地图" : "查看地图"}
          </Btn>
        )}
      </div>
    }>
      <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>

        {/* 按需展开的地图浮层（仅当事件具备坐标时才提供入口与渲染） */}
        {hasMapModalAndCoords(showMapModal, hasMapEntry) && (
          <Card style={{ padding: 12 }}>
            <SectionTitle extra={<Btn v="ghost" sm onClick={() => setShowMapModal(false)}>收起</Btn>}>
              事发位置地图 · {c.locationDesc}
            </SectionTitle>
            <CaseLocationMap tenant={t} c={c} height={236} />
          </Card>
        )}

        {/* 归档特殊结论提示条（自然消散 / 属地小循环 / 作废 / 判无效） */}
        {c.closeKind === "自然消散" && (
          <div style={{
            padding: "9px 13px", borderRadius: 8,
            background: "rgba(139,92,246,0.08)", border: "1px solid rgba(139,92,246,0.25)",
            fontSize: 12, color: "#8B5CF6", fontWeight: 600,
          }}>
            ✦ 自然消散归档{naturalReason ? `：${naturalReason}` : "（相机连续巡检确认现场目标已自行恢复）"}
          </div>
        )}
        {c.result === "LOCAL_CLOSED" && (
          <div style={{
            padding: "9px 13px", borderRadius: 8,
            background: "rgba(53,185,133,0.08)", border: "1px solid rgba(53,185,133,0.25)",
            fontSize: 12, color: "#35B985", fontWeight: 600,
          }}>
            ✓ {localLabel}（属地自闭环）归档，单列统计，不计入区级考核分母。
          </div>
        )}
        {c.result === "VOIDED" && c.voidReason && (
          <div style={{
            padding: "9px 13px", borderRadius: 8,
            background: "rgba(110,129,151,0.10)", border: "1px solid rgba(110,129,151,0.30)",
            fontSize: 12, color: "var(--muted-foreground)",
          }}>
            作废归档原因：{c.voidReason}
          </div>
        )}
        {c.result === "INVALID" && (
          <div style={{
            padding: "9px 13px", borderRadius: 8,
            background: "rgba(228,94,88,0.08)", border: "1px solid rgba(228,94,88,0.25)",
            fontSize: 12, color: "#E45E58",
          }}>
            判无效归档{invalidReason ? `：${invalidReason}` : ""}
          </div>
        )}

        {/* ① 置顶主视觉：前后影像对照舞台（对齐测试环境 emcc-qa） */}
        <Card>
          <SectionTitle extra={
            hasAfterEvidence ? (
              <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                {/* 右侧画面源切换 */}
                {hasCamera && (
                  <button
                    type="button"
                    onClick={() => switchRightSource("camera")}
                    style={pillSwitchStyle(rightSource === "camera")}
                  >
                    相机结案图
                  </button>
                )}
                {c.rounds.length > 0 && (
                  <button
                    type="button"
                    onClick={() => switchRightSource("dispose")}
                    style={pillSwitchStyle(rightSource === "dispose")}
                  >
                    处置上传图
                  </button>
                )}
                {c.fieldReturns.length > 0 && (
                  <button
                    type="button"
                    onClick={() => switchRightSource("field")}
                    style={pillSwitchStyle(rightSource === "field")}
                  >
                    外场实勘图
                  </button>
                )}
                <span style={{ width: 1, height: 14, background: "var(--border)", margin: "0 2px" }} />
                {/* AI 比对层开关（区分同机位 vs 跨视角） */}
                <button
                  type="button"
                  onClick={() => setAiDiffOverlay(v => !v)}
                  style={{
                    padding: "3px 9px", borderRadius: 999, fontSize: 11.5, fontWeight: 700, cursor: "pointer",
                    border: `1px solid ${aiDiffOverlay ? "rgba(16,185,129,0.45)" : "var(--border)"}`,
                    backgroundColor: aiDiffOverlay ? "rgba(16,185,129,0.13)" : "var(--card-2)",
                    color: aiDiffOverlay ? "#059669" : "var(--muted-foreground)",
                  }}
                >
                  {isSameCamera
                    ? `✦ AI 同机位比对层：${aiDiffOverlay ? "开" : "关"}`
                    : `✦ AI 跨视角核验：${aiDiffOverlay ? "开" : "关"}`}
                </button>
                {/* 拖拉 / 并排切换（无相机时锁定并排双图） */}
                {hasCamera && (
                  <button
                    type="button"
                    onClick={() => setCompareMode("slider")}
                    style={pillSwitchStyle(compareMode === "slider")}
                  >
                    ↔ 拖拉对比
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setCompareMode("side")}
                  style={pillSwitchStyle(compareMode === "side" || !hasCamera)}
                >
                  ▥ 并排对比
                </button>
                <button
                  type="button"
                  onClick={() => setZoomCompareOpen(true)}
                  style={pillSwitchStyle(false)}
                >
                  ⛶ 放大对照
                </button>
              </div>
            ) : hasCamera ? (
              <div style={{ display: "flex", gap: 6 }}>
                {([
                  { k: "before", label: "发生前" },
                  { k: "during", label: "发生中" },
                  { k: "after", label: c.closeKind === "自然消散" ? "已消散" : "归档画面" },
                ] as const).map(st => (
                  <button
                    key={st.k}
                    type="button"
                    onClick={() => setSingleStage(st.k)}
                    style={pillSwitchStyle(singleStage === st.k)}
                  >
                    {st.label}
                  </button>
                ))}
              </div>
            ) : (
              <Tag c="var(--primary)">人工上报凭证</Tag>
            )
          }>
            现场影像对照
          </SectionTitle>

          {/* 多轮切换条（仅当多轮处置且当前右侧看处置图时显示） */}
          {hasAfterEvidence && rightSource === "dispose" && c.rounds.length > 1 && (
            <div style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 10, flexWrap: "wrap" }}>
              <span style={{ fontSize: 11.5, color: "var(--muted-foreground)" }}>处置轮次：</span>
              {c.rounds.map(r => (
                <button
                  key={r.round}
                  type="button"
                  onClick={() => setSelectedRoundNo(r.round)}
                  style={pillSwitchStyle(selectedRoundNo === r.round)}
                >
                  第 {r.round} 轮{r.round === c.rounds.length ? "（终轮）" : ""}
                </button>
              ))}
            </div>
          )}

          {hasAfterEvidence ? (
            <ArchiveCompareStage
              leftUrl={occurUrl}
              rightUrl={effectiveRightUrl}
              leftLabel={hasCamera ? "发生中" : "上报发生原图"}
              rightLabel={effectiveRightLabel}
              eventMinor={c.type.minor}
              leftTime={fmtTime(c.createdAt)}
              rightTime={effectiveRightTime}
              mode={hasCamera ? compareMode : "side"}
              split={splitPct}
              onSplitChange={setSplitPct}
              showMappedBox={isSameCamera}
              leftHasCamera={hasCamera}
              showAiDiff={aiDiffOverlay}
              hasResidualRisk={hasResidualRisk}
              onZoomImg={src => setViewer(src)}
            />
          ) : (
            <div
              onClick={() => setViewer(
                !hasCamera
                  ? occurUrl
                  : singleStage === "before"
                    ? beforeSceneUrl
                    : singleStage === "after"
                      ? afterCameraUrl
                      : occurUrl,
              )}
              style={{
                position: "relative", borderRadius: 10, overflow: "hidden", height: 276,
                border: "1px solid var(--border)", backgroundColor: "#0F172A", cursor: "zoom-in",
              }}
            >
              <img
                src={assetUrl(
                  !hasCamera
                    ? occurUrl
                    : singleStage === "before"
                      ? beforeSceneUrl
                      : singleStage === "after"
                        ? afterCameraUrl
                        : occurUrl,
                )}
                alt={c.type.minor}
                onError={handleImgError}
                style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }}
              />
              {hasCamera && singleStage === "during" && (
                <div style={{
                  position: "absolute", left: "42%", top: "40%", width: "22%", height: "28%",
                  border: "2px solid #EF4444", borderRadius: 5, pointerEvents: "none",
                }}>
                  <span style={{
                    position: "absolute", top: -19, left: -2, padding: "1px 7px", borderRadius: 4,
                    backgroundColor: "#EF4444", color: "#fff", fontSize: 10, fontWeight: 700,
                  }}>
                    {c.type.minor}
                  </span>
                </div>
              )}
              <span style={{
                position: "absolute", top: 10, left: 10, padding: "3px 10px", borderRadius: 6,
                backgroundColor: "rgba(15,23,42,0.78)", color: "#fff", fontSize: 11, fontWeight: 700,
              }}>
                {!hasCamera ? "上报原图" : singleStage === "before" ? "发生前" : singleStage === "after" ? (c.closeKind === "自然消散" ? "已消散复核图" : "归档画面") : "发生中"}
              </span>
              <span style={{
                position: "absolute", bottom: 8, right: 10, padding: "2px 8px", borderRadius: 5,
                backgroundColor: "rgba(15,23,42,0.68)", color: "#E2E8F0",
                fontFamily: "JetBrains Mono, monospace", fontSize: 10.5,
              }}>
                {fmtTime(singleStage === "after" && c.endedAt ? c.endedAt : c.createdAt)} · 点击查看大图
              </span>
            </div>
          )}
        </Card>

        {/* ② 紧凑事件基本信息 */}
        <Card>
          <SectionTitle>事件基本信息</SectionTitle>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(2, 1fr)", gap: "10px 18px", fontSize: 12.5 }}>
            <div><span style={{ color: "var(--muted-foreground)" }}>事件分类：</span><b>{c.type.category} · {c.type.major} · {c.type.minor}</b></div>
            <div><span style={{ color: "var(--muted-foreground)" }}>来源渠道：</span>{c.sources[0]?.source ?? c.source}{c.sources.length > 1 ? `（合案 ${c.sources.length} 源）` : ""}</div>
            <div>
              <span style={{ color: "var(--muted-foreground)" }}>发生位置：</span>
              <span>{c.locationDesc || "未登记具体位置"}</span>
            </div>
            <div>
              <span style={{ color: "var(--muted-foreground)" }}>
                {tier === "grid"
                  ? "街道·网格："
                  : tier === "subarea"
                    ? `所属${t.meta.unitTerm ?? "街道"}：`
                    : "采集点位："}
              </span>
              {tier === "grid"
                ? `${c.spatialUnit}${c.gridName ? ` · ${c.gridName}` : ""}`
                : tier === "subarea"
                  ? c.spatialUnit
                  : (c.camera || "全景区直管")}
            </div>
            <div><span style={{ color: "var(--muted-foreground)" }}>发现时间：</span><span style={{ fontFamily: "JetBrains Mono, monospace" }}>{fmtTime(c.createdAt)}</span></div>
            <div><span style={{ color: "var(--muted-foreground)" }}>归档时间：</span><span style={{ fontFamily: "JetBrains Mono, monospace" }}>{c.endedAt ? fmtTime(c.endedAt) : "—"}</span></div>
            <div><span style={{ color: "var(--muted-foreground)" }}>事件等级：</span>{c.level}</div>
            <div><span style={{ color: "var(--muted-foreground)" }}>办理轮次：</span>{c.rounds.length > 0 ? `${c.rounds.length} 轮处置` : "未进入外勤处置"}</div>
          </div>
        </Card>

        {/* ③ SLA 账本（完整保留） */}
        <Card>
          <SectionTitle extra={
            <div style={{ display: "flex", gap: 14, fontSize: 12, flexWrap: "wrap" }}>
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
            <div style={{ fontSize: 12, color: "var(--muted-foreground)" }}>本案未进入计时考核阶段</div>
          ) : (
            <Table cols={[
              { k: "idx", label: "#", w: 36 },
              { k: "kind", label: "环节", w: 72 },
              { k: "label", label: "说明" },
              { k: "start", label: "开始", w: 112 },
              { k: "end", label: "结束", w: 112 },
              { k: "dur", label: "历时", w: 86 },
              { k: "paused", label: "暂停扣除", w: 108 },
            ]}>
              {c.sla.map((seg, i) => {
                const segDur = (seg.end ?? Date.now()) - seg.start
                return (
                  <tr key={seg.id}>
                    <Td style={{ color: "var(--muted-foreground)" }}>{i + 1}</Td>
                    <Td><Tag c={seg.kind === "处置" ? "#326DFF" : "#8B5CF6"}>{seg.kind}</Tag></Td>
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

        {/* ④ 办理与多源留痕（页签收纳，清爽不堆砌缩略图） */}
        <Card>
          <SectionTitle extra={
            <div style={{ display: "flex", gap: 6 }}>
              <button
                type="button"
                onClick={() => setTraceTab("rounds")}
                style={pillSwitchStyle(traceTab === "rounds")}
              >
                处置与核查记录 ({c.rounds.length + c.fieldReturns.length})
              </button>
              <button
                type="button"
                onClick={() => setTraceTab("sources")}
                style={pillSwitchStyle(traceTab === "sources")}
              >
                多源接入凭证 ({c.sources.length})
              </button>
            </div>
          }>
            办理留痕明细
          </SectionTitle>

          {traceTab === "rounds" ? (
            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              {c.rounds.length === 0 && c.fieldReturns.length === 0 && c.verifyLogs.length === 0 && (
                <div style={{ fontSize: 12, color: "var(--muted-foreground)" }}>无外勤处置与复核记录</div>
              )}
              {c.rounds.map(r => {
                const logs = logsByRound(r.round)
                return (
                  <div key={r.round} style={{
                    border: "1px solid var(--border)", borderRadius: 8, padding: "10px 12px",
                    background: "var(--card-2)", display: "flex", flexDirection: "column", gap: 6,
                  }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                      <Tag c="#F59E0B">第 {r.round} 轮处置</Tag>
                      <span style={{ fontSize: 11.5, color: "var(--muted-foreground)", fontFamily: "JetBrains Mono, monospace" }}>{fmtTime(r.at)}</span>
                      {r.aiDrafted && <Tag c="#24D6D2">AI 辅助总结</Tag>}
                      {r.imgs.length > 0 && (
                        <Btn
                          v="ghost"
                          sm
                          onClick={() => {
                            switchRightSource("dispose")
                            setSelectedRoundNo(r.round)
                          }}
                          style={{ marginLeft: "auto" }}
                        >
                          在上方对照查看 ({r.imgs.length}张)
                        </Btn>
                      )}
                    </div>
                    <div style={{ fontSize: 12.5, color: "var(--foreground)", lineHeight: 1.55 }}>{r.note}</div>
                    {logs.map(vl => (
                      <div key={vl.id} style={{ fontSize: 11.5, color: "var(--muted-foreground)", paddingTop: 4, borderTop: "1px dashed var(--border)" }}>
                        · [{vl.stage}] {vl.action}{vl.actorName ? `（${vl.actorName}）` : ""}{vl.note ? `：${vl.note}` : ""}
                      </div>
                    ))}
                  </div>
                )
              })}

              {c.fieldReturns.map((fr, i) => (
                <div key={i} style={{
                  border: "1px solid var(--border)", borderRadius: 8, padding: "10px 12px",
                  background: "var(--card-2)", display: "flex", flexDirection: "column", gap: 4,
                }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                    <Tag c="#FF7A42">外场核查实勘</Tag>
                    <span style={{ fontSize: 11.5, color: "var(--muted-foreground)" }}>{fmtTime(fr.at)} · {fr.byName}</span>
                    {fr.imgs.length > 0 && (
                      <Btn v="ghost" sm onClick={() => switchRightSource("field")} style={{ marginLeft: "auto" }}>
                        在上方对照查看
                      </Btn>
                    )}
                  </div>
                  <div style={{ fontSize: 12.5, color: "var(--foreground)" }}>{fr.note}</div>
                </div>
              ))}
            </div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              {c.sources.map((src, i) => (
                <div key={i} style={{
                  border: "1px solid var(--border)", borderRadius: 8, padding: "10px 12px",
                  background: "var(--card-2)", display: "flex", alignItems: "center", gap: 10,
                }}>
                  {src.imgs[0] && <ImgThumb src={src.imgs[0]} w={64} h={46} onClick={() => setViewer(src.imgs[0])} />}
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 3 }}>
                      <Tag c="#326DFF">{src.source}</Tag>
                      <span style={{ fontFamily: "JetBrains Mono, monospace", fontSize: 11.5, color: "var(--muted-foreground)" }}>{src.sourceNo}</span>
                      {src.reporter && <span style={{ fontSize: 11.5, color: "var(--muted-foreground)" }}>· {src.reporter}</span>}
                      <span style={{ fontSize: 11.5, color: "var(--muted-foreground)", marginLeft: "auto" }}>{fmtTime(src.at)}</span>
                    </div>
                    {src.desc && <div style={{ fontSize: 12, color: "var(--foreground)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{src.desc}</div>}
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>

      {/* 放大双图卷帘对照弹窗（对齐测试环境 emcc-qa 图1） */}
      {zoomCompareOpen && hasAfterEvidence && (
        <div
          onClick={() => setZoomCompareOpen(false)}
          style={{
            position: "fixed", inset: 0, zIndex: 1300,
            backgroundColor: "rgba(15,23,42,0.72)", backdropFilter: "blur(4px)",
            display: "grid", placeItems: "center", padding: 28,
          }}
        >
          <div
            onClick={e => e.stopPropagation()}
            style={{
              width: "min(960px, 92vw)", borderRadius: 14, backgroundColor: "var(--card)",
              border: "1px solid var(--border)", boxShadow: "0 24px 64px rgba(0,0,0,0.42)",
              padding: "16px 20px 20px", display: "flex", flexDirection: "column", gap: 12,
            }}
          >
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
              <div>
                <div style={{ fontSize: 15, fontWeight: 800, color: "var(--foreground)" }}>
                  对照放大看 · {hasCamera ? "发生中" : "上报发生原图"} vs {effectiveRightLabel}
                </div>
                <div style={{ fontSize: 12, color: "var(--muted-foreground)", marginTop: 2 }}>
                  {isSameCamera
                    ? "左右拖动中间分割线，左侧看发生中画面，右侧看同机位结案画面。"
                    : "非同机位手机实拍采用高清并排双图对照，不映射固定相机坐标框。"}
                </div>
              </div>
              <div style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
                <button
                  type="button"
                  onClick={() => setAiDiffOverlay(v => !v)}
                  style={{
                    padding: "4px 10px", borderRadius: 999, fontSize: 11.5, fontWeight: 700, cursor: "pointer",
                    border: `1px solid ${aiDiffOverlay ? "rgba(16,185,129,0.45)" : "var(--border)"}`,
                    backgroundColor: aiDiffOverlay ? "rgba(16,185,129,0.13)" : "var(--card-2)",
                    color: aiDiffOverlay ? "#059669" : "var(--muted-foreground)",
                  }}
                >
                  {isSameCamera
                    ? `✦ AI 同机位比对层：${aiDiffOverlay ? "开" : "关"}`
                    : `✦ AI 跨视角核验：${aiDiffOverlay ? "开" : "关"}`}
                </button>
                <Btn v="ghost" sm onClick={() => setZoomCompareOpen(false)}>关闭</Btn>
              </div>
            </div>
            <ArchiveCompareStage
              leftUrl={occurUrl}
              rightUrl={effectiveRightUrl}
              leftLabel={hasCamera ? "发生中" : "上报发生原图"}
              rightLabel={effectiveRightLabel}
              eventMinor={c.type.minor}
              leftTime={fmtTime(c.createdAt)}
              rightTime={effectiveRightTime}
              mode={isSameCamera ? "slider" : "side"}
              split={splitPct}
              onSplitChange={setSplitPct}
              showMappedBox={isSameCamera}
              leftHasCamera={hasCamera}
              showAiDiff={aiDiffOverlay}
              hasResidualRisk={hasResidualRisk}
              onZoomImg={src => setViewer(src)}
              height={500}
            />
          </div>
        </div>
      )}
    </Drawer>
  )
}

function hasMapModalAndCoords(open: boolean, hasMapEntry: boolean): boolean {
  return open && hasMapEntry
}

function pillSwitchStyle(active: boolean): React.CSSProperties {
  return {
    padding: "3px 9px",
    borderRadius: 6,
    fontSize: 11.5,
    fontWeight: 600,
    cursor: "pointer",
    border: `1px solid ${active ? "var(--primary)" : "var(--border)"}`,
    backgroundColor: active ? "rgba(50,109,255,0.12)" : "var(--card-2)",
    color: active ? "var(--primary)" : "var(--muted-foreground)",
  }
}

/* ─────────────────────── 3. V20Stats ─────────────────────── */

export function V20Stats(props: { children: React.ReactNode }) {
  return (
    <div style={{ position: "relative", height: "100%", width: "100%", display: "flex", flexDirection: "column", overflow: "hidden" }}>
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

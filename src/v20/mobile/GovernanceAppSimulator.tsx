// V2.0 治理 App 仿真器：自适应视口高度 iPhone 仿真壳，三 Tab 任务看板 / 现场办理 / 统计与问答
import React, { useMemo, useState } from "react"
import { useV20, can, tenantHasSelfCheck, accountOrgLabel, accountPost, draftDisposeNote, fmtDur } from "../store"
import { Btn, Tag, ImgThumb, SceneImg, fmtTime, statusColor } from "../ui"
import { SAMPLE_IMGS } from "../seed"
import type { CaseRec } from "../types"
import { SUBSTAGE_LABEL, RESULT_LABEL } from "../types"

/* ───────────────── 手机状态栏 & 顶栏 ───────────────── */
function StatusBar() {
  return (
    <div style={{
      height: 34, flexShrink: 0, display: "flex", alignItems: "center",
      justifyContent: "space-between", padding: "4px 18px 0",
      background: "linear-gradient(180deg, var(--primary) 0%, color-mix(in srgb, var(--primary) 82%, #0a1628) 100%)",
      color: "#fff", position: "relative",
    }}>
      <span style={{ fontSize: 12, fontWeight: 700, letterSpacing: "0.02em" }}>9:41</span>
      {/* 灵动岛胶囊 */}
      <div style={{
        width: 76, height: 18, borderRadius: 999, background: "rgba(6,12,24,0.72)",
        display: "flex", alignItems: "center", justifyContent: "flex-end", paddingRight: 6,
      }}>
        <span style={{ width: 6, height: 6, borderRadius: "50%", background: "#1e3a5f" }} />
      </div>
      <div style={{ display: "flex", alignItems: "center", gap: 4, fontSize: 10.5, fontWeight: 600 }}>
        <span>5G</span>
        <span style={{
          display: "inline-block", width: 18, height: 9, borderRadius: 2.5,
          border: "1px solid rgba(255,255,255,0.8)", padding: 1,
        }}>
          <span style={{ display: "block", width: "100%", height: "100%", borderRadius: 1, background: "#35B985" }} />
        </span>
      </div>
    </div>
  )
}

function PhoneHeader({ onOpenSwitch }: { onOpenSwitch: () => void }) {
  const { t, appMe } = useV20()
  const postName = appMe ? accountPost(t, appMe.id)?.name ?? "" : ""
  const orgName = appMe ? accountOrgLabel(t, appMe.id) : ""
  return (
    <div style={{
      flexShrink: 0, padding: "8px 12px 10px",
      background: "linear-gradient(180deg, color-mix(in srgb, var(--primary) 82%, #0a1628) 0%, color-mix(in srgb, var(--primary) 68%, #0a1628) 100%)",
      color: "#fff", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8,
    }}>
      <div style={{ minWidth: 0 }}>
        <div style={{ fontSize: 14, fontWeight: 800, letterSpacing: "0.01em" }}>城运治理 App</div>
        <div style={{ fontSize: 10, opacity: 0.82, marginTop: 1, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
          {orgName || t.meta.name} · {tenantHasSelfCheck(t) ? "含单位自核" : "轻量直派"}
        </div>
      </div>
      <button
        type="button"
        onClick={onOpenSwitch}
        style={{
          display: "inline-flex", alignItems: "center", gap: 5,
          padding: "4px 9px", borderRadius: 999,
          border: "1px solid rgba(255,255,255,0.28)",
          background: "rgba(255,255,255,0.15)",
          color: "#fff", fontSize: 11, fontWeight: 700, cursor: "pointer",
          whiteSpace: "nowrap", flexShrink: 0,
        }}
      >
        <span>{appMe?.name ?? "切人"}</span>
        {postName && <span style={{ fontSize: 10, opacity: 0.85 }}>· {postName}</span>}
        <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6">
          <path d="M6 9l6 6 6-6" />
        </svg>
      </button>
    </div>
  )
}

function TabIcon({ k, active }: { k: string; active: boolean }) {
  const sw = active ? 2.3 : 1.9
  if (k === "board") {
    return (
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round">
        <rect x="4" y="3" width="16" height="18" rx="2.5" />
        <path d="M8 8h8M8 12h8M8 16h5" />
      </svg>
    )
  }
  if (k === "field") {
    return (
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round">
        <path d="M12 21s-7-5.4-7-11a7 7 0 1 1 14 0c0 5.6-7 11-7 11Z" />
        <circle cx="12" cy="10" r="2.5" />
      </svg>
    )
  }
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round">
      <path d="M4 19V5M4 19h16" />
      <rect x="7" y="11" width="3" height="6" rx="1" />
      <rect x="12" y="7" width="3" height="10" rx="1" />
      <rect x="17" y="9" width="3" height="8" rx="1" />
    </svg>
  )
}

function TabBar({ tab, onChange }: { tab: string; onChange: (t: string) => void }) {
  const tabs = [
    { k: "board", label: "任务看板" },
    { k: "field", label: "现场办理" },
    { k: "qa", label: "统计与问答" },
  ]
  return (
    <div style={{
      height: 58, flexShrink: 0, display: "flex", flexDirection: "column",
      background: "var(--panel-solid)", borderTop: "1px solid var(--border)",
    }}>
      <div style={{ flex: 1, display: "flex" }}>
        {tabs.map(x => {
          const active = tab === x.k
          return (
            <button
              type="button"
              key={x.k}
              onClick={() => onChange(x.k)}
              style={{
                flex: 1, border: "none", background: "transparent",
                display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center",
                gap: 2, cursor: "pointer", color: active ? "var(--primary)" : "var(--muted-foreground)",
                fontWeight: active ? 700 : 500, fontSize: 10.5, padding: "4px 0 0",
              }}
            >
              <TabIcon k={x.k} active={active} />
              <span>{x.label}</span>
            </button>
          )
        })}
      </div>
      {/* iOS Home Indicator */}
      <div style={{ height: 8, display: "flex", alignItems: "center", justifyContent: "center" }}>
        <span style={{ width: 96, height: 3.5, borderRadius: 999, background: "var(--border-strong)", opacity: 0.65 }} />
      </div>
    </div>
  )
}

function SectionHeader({ title, count, accent, onMore }: {
  title: string; count: number; accent?: string; onMore?: () => void
}) {
  return (
    <div style={{
      display: "flex", alignItems: "center", justifyContent: "space-between",
      padding: "8px 2px 5px", marginTop: 4,
    }}>
      <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
        <div style={{
          width: 3.5, height: 13, borderRadius: 2,
          background: accent ?? "var(--primary)",
        }} />
        <span style={{ fontSize: 13, fontWeight: 700, color: "var(--foreground)" }}>{title}</span>
        <span style={{
          fontSize: 10.5, padding: "0 7px", borderRadius: 999, fontWeight: 700,
          background: accent ? `color-mix(in srgb, ${accent} 16%, transparent)` : "var(--primary-light)",
          color: accent ?? "var(--primary)",
        }}>{count}</span>
      </div>
      {onMore && <span onClick={onMore} style={{ fontSize: 11.5, color: "var(--muted-foreground)", cursor: "pointer" }}>全部 ›</span>}
    </div>
  )
}

function CardItem({ children, onClick }: { children: React.ReactNode; onClick?: () => void }) {
  return (
    <div onClick={onClick} style={{
      background: "var(--card)", border: "1px solid var(--border)", borderRadius: 12,
      padding: 10, marginBottom: 8, boxShadow: "var(--shadow-sm)",
    }}>{children}</div>
  )
}

function CaseBrief({ c }: { c: CaseRec }) {
  const color = statusColor(c.subStage)
  return (
    <div style={{ display: "flex", gap: 10 }}>
      <ImgThumb src={c.sources[0]?.imgs[0] ?? ""} w={54} h={54} />
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 5, flexWrap: "wrap" }}>
          <span style={{ fontFamily: "JetBrains Mono, monospace", fontSize: 11.5, fontWeight: 700, color: "var(--primary)" }}>{c.id}</span>
          <Tag c={color} style={{ padding: "0 6px", fontSize: 10 }}>{SUBSTAGE_LABEL[c.subStage]}</Tag>
          {c.path === "小循环" && <Tag c="var(--green)" style={{ padding: "0 5px", fontSize: 9.5 }}>属地</Tag>}
        </div>
        <div style={{ fontSize: 12.5, fontWeight: 700, color: "var(--foreground)", marginTop: 2, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
          {c.type.minor} · {c.level}
        </div>
        <div style={{ fontSize: 11, color: "var(--muted-foreground)", marginTop: 2, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
          {c.locationDesc}
        </div>
        <div style={{ fontSize: 10, color: "var(--muted-foreground)", marginTop: 1 }}>
          {fmtTime(c.createdAt)} · {c.source}
        </div>
      </div>
    </div>
  )
}

/* ───────────────── 图片网格（展示真实实景样图供点击上传） ───────────────── */
function ImgPicker({ picked, onPick, max = 6 }: { picked: string[]; onPick: (imgs: string[]) => void; max?: number }) {
  const candidates = [
    SAMPLE_IMGS[2], SAMPLE_IMGS[6], SAMPLE_IMGS[11],
    SAMPLE_IMGS[15], SAMPLE_IMGS[17], SAMPLE_IMGS[19],
  ].filter(Boolean)
  return (
    <div style={{
      padding: 8, background: "var(--card-2)",
      borderRadius: 10, border: "1px solid var(--border)",
    }}>
      <div style={{ fontSize: 10.5, color: "var(--muted-foreground)", marginBottom: 6 }}>
        点击下方现场实拍图模拟上传（已选 {picked.length} 张）
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 6 }}>
        {candidates.map((p) => {
          const on = picked.includes(p)
          return (
            <div
              key={p}
              onClick={() => {
                if (on) onPick(picked.filter(x => x !== p))
                else if (picked.length < max) onPick([...picked, p])
              }}
              style={{
                position: "relative", height: 54, borderRadius: 7, overflow: "hidden",
                border: on ? "2px solid var(--primary)" : "1px solid var(--border)",
                cursor: "pointer",
              }}
            >
              <SceneImg src={p} style={{ width: "100%", height: "100%" }} />
              {on && (
                <span style={{
                  position: "absolute", top: 3, right: 3, width: 16, height: 16, borderRadius: 999,
                  background: "var(--primary)", color: "#fff", fontSize: 10, fontWeight: 800,
                  display: "flex", alignItems: "center", justifyContent: "center",
                }}>✓</span>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}

/* ───────────────── 案件详情抽屉（App 内办理页） ───────────────── */
function CaseDetailDrawer({ c, onClose }: { c: CaseRec; onClose: () => void }) {
  const { t, appMe, act } = useV20()
  const meId = appMe?.id
  const [disposeNote, setDisposeNote] = useState("")
  const [disposeImgs, setDisposeImgs] = useState<string[]>([])
  const [supplementNote, setSupplementNote] = useState("")
  const [supplementImgs, setSupplementImgs] = useState<string[]>([])
  const [fieldNote, setFieldNote] = useState("")
  const [fieldImgs, setFieldImgs] = useState<string[]>([])
  const [coordNote, setCoordNote] = useState("")
  const [aiDrafted, setAiDrafted] = useState(false)

  const canDispose = can(t, meId, "dispose:execute")
  const canDisposeSelf = c.subStage === "DISPOSE_DOING" && c.handlerId === meId
  const canClaimDispose = canDispose && c.subStage === "DISPOSE_WAIT_CLAIM"
  const canCancelClaim = canDisposeSelf
  const canSubmitDispose = canDisposeSelf && disposeNote.trim() && disposeImgs.length > 0
  const canAddCoord = c.status === "PENDING_DISPOSE" && coordNote.trim()
  const canSupplement = can(t, meId, "verify:supplement") && c.subStage === "VERIFY_WAIT_SUPPLEMENT"
  const canSubmitSupplement = canSupplement && supplementNote.trim() && supplementImgs.length > 0
  const canField = can(t, meId, "verify:field_feedback") && c.subStage === "VERIFY_FIELD_CHECK"
  const canSubmitField = canField && fieldNote.trim() && fieldImgs.length > 0
  const isVoidFromDispose = c.subStage === "VERIFY_VOID_REVIEW" && c.voidOrigin === "FROM_DISPOSE" && c.handlerId === meId

  const onClaim = () => { if (meId) act.claimDispose(c.id, meId); onClose() }
  const onCancel = () => { if (meId) act.cancelDisposeClaim(c.id, meId); onClose() }
  const onAddCoord = () => { if (meId) { act.addCoord(c.id, meId, coordNote); setCoordNote("") } }
  const onAIDraft = () => { setDisposeNote(draftDisposeNote(c)); setAiDrafted(true) }
  const onSubmitDispose = () => {
    if (meId && canSubmitDispose) {
      act.submitDispose(c.id, meId, disposeNote, disposeImgs, aiDrafted)
      setDisposeNote(""); setDisposeImgs([]); setAiDrafted(false); onClose()
    }
  }
  const onSubmitSupplement = () => {
    if (meId && canSubmitSupplement) {
      act.submitSupplement(c.id, meId, supplementNote, supplementImgs)
      setSupplementNote(""); setSupplementImgs([]); onClose()
    }
  }
  const onFieldFeedback = () => {
    if (meId && canSubmitField) {
      act.fieldFeedback(c.id, meId, fieldNote, fieldImgs)
      setFieldNote(""); setFieldImgs([]); onClose()
    }
  }

  const areaStyle: React.CSSProperties = {
    width: "100%", boxSizing: "border-box", minHeight: 56, padding: 8, borderRadius: 8, fontSize: 12,
    border: "1px solid var(--border-strong)", background: "var(--control-bg)",
    color: "var(--foreground)", resize: "vertical", marginBottom: 6, outline: "none", fontFamily: "inherit",
  }

  return (
    <div onClick={onClose} style={{
      position: "absolute", inset: 0, zIndex: 50, background: "rgba(8,16,30,0.56)",
      backdropFilter: "blur(2px)", display: "flex", alignItems: "flex-end",
    }}>
      <div onClick={e => e.stopPropagation()} style={{
        width: "100%", maxHeight: "90%", background: "var(--panel-solid)", color: "var(--foreground)",
        borderTopLeftRadius: 18, borderTopRightRadius: 18, borderTop: "1px solid var(--border)",
        overflow: "auto", boxShadow: "0 -10px 28px rgba(0,0,0,0.28)",
      }}>
        {/* 头 */}
        <div style={{
          position: "sticky", top: 0, zIndex: 2, padding: "11px 14px", background: "var(--panel-solid)",
          borderBottom: "1px solid var(--border)", display: "flex", alignItems: "center", justifyContent: "space-between",
        }}>
          <div style={{ fontFamily: "JetBrains Mono, monospace", fontSize: 14, fontWeight: 800, color: "var(--primary)" }}>{c.id}</div>
          <button type="button" onClick={onClose} style={{ border: "none", background: "transparent", fontSize: 20, cursor: "pointer", color: "var(--muted-foreground)", lineHeight: 1 }}>×</button>
        </div>

        <div style={{ padding: 13 }}>
          {/* 基本信息（清零英文枚举与大循环字样） */}
          <div style={{ background: "var(--card-2)", border: "1px solid var(--border)", borderRadius: 10, padding: 10, marginBottom: 12 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 6, flexWrap: "wrap" }}>
              <Tag c={statusColor(c.subStage)}>{SUBSTAGE_LABEL[c.subStage]}</Tag>
              {c.path === "小循环" && <Tag c="var(--green)">属地自办</Tag>}
              <Tag c="var(--muted-foreground)">{c.level}</Tag>
            </div>
            <div style={{ fontSize: 13, fontWeight: 700 }}>{c.type.minor} · {c.type.category}</div>
            <div style={{ fontSize: 11.5, color: "var(--muted-foreground)", marginTop: 4 }}>{c.locationDesc}</div>
            <div style={{ fontSize: 10.5, color: "var(--muted-foreground)", marginTop: 2 }}>
              来源：{c.source} · {fmtTime(c.createdAt)}
            </div>
          </div>

          {/* 事件原图 */}
          <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 6 }}>上报现场图</div>
          <div style={{ display: "flex", gap: 6, overflowX: "auto", marginBottom: 12 }}>
            {c.sources.flatMap(s => s.imgs).map((p, i) => (
              <ImgThumb key={i} src={p} w={92} h={70} />
            ))}
          </div>

          {/* 待认领 */}
          {canClaimDispose && (
            <Btn v="primary" onClick={onClaim} style={{ width: "100%", marginBottom: 10 }}>
              立即认领任务
            </Btn>
          )}

          {/* 处置中 */}
          {canDisposeSelf && (
            <>
              <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 6 }}>1. 上传现场处置后照片</div>
              <ImgPicker picked={disposeImgs} onPick={setDisposeImgs} max={6} />

              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginTop: 12, marginBottom: 6 }}>
                <span style={{ fontSize: 12, fontWeight: 700 }}>2. 处置结果说明</span>
                <Btn
                  v="soft"
                  sm
                  onClick={onAIDraft}
                  disabled={disposeImgs.length === 0}
                  title={disposeImgs.length === 0 ? "请先上传当轮现场处置照片" : "结合现场图自动生成说明"}
                >
                  AI 辅助起草
                </Btn>
              </div>
              {disposeImgs.length === 0 && (
                <div style={{ fontSize: 10.5, color: "var(--muted-foreground)", marginBottom: 5 }}>
                  需先上传至少 1 张处置后现场图，方可启用 AI 辅助起草说明
                </div>
              )}
              <textarea
                value={disposeNote}
                onChange={e => { setDisposeNote(e.target.value); setAiDrafted(false) }}
                placeholder="填写本次现场处置情况…"
                style={{ ...areaStyle, minHeight: 68 }}
              />

              {/* 协同说明 */}
              <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 6, marginTop: 8 }}>协同联动备注（选填）</div>
              {c.coordNotes.length > 0 && (
                <div style={{ background: "var(--card-2)", borderRadius: 8, padding: 8, marginBottom: 6, border: "1px solid var(--border)" }}>
                  {c.coordNotes.map(n => (
                    <div key={n.id} style={{ fontSize: 11, marginBottom: 4 }}>
                      <b style={{ color: "var(--primary)" }}>{t.accounts.find(a => a.id === n.by)?.name ?? n.by}（{n.org}）</b> {fmtTime(n.at)}
                      <div style={{ color: "var(--foreground)", marginTop: 2 }}>{n.note}</div>
                    </div>
                  ))}
                </div>
              )}
              <div style={{ display: "flex", gap: 6, marginBottom: 12 }}>
                <input
                  value={coordNote}
                  onChange={e => setCoordNote(e.target.value)}
                  placeholder="同步协同单位进展…"
                  style={{ ...areaStyle, minHeight: 32, height: 32, marginBottom: 0, flex: 1, padding: "0 10px" }}
                />
                <Btn v="ghost" sm onClick={onAddCoord} disabled={!canAddCoord}>记录</Btn>
              </div>

              <div style={{ display: "flex", gap: 8, marginTop: 6 }}>
                {canCancelClaim && <Btn v="ghost" sm onClick={onCancel} style={{ flex: "0 0 88px" }}>取消认领</Btn>}
                <Btn v="primary" sm onClick={onSubmitDispose} disabled={!canSubmitDispose} style={{ flex: 1 }}>
                  提交处置结果
                </Btn>
              </div>
            </>
          )}

          {/* 作废审核中提示（处置来源） */}
          {isVoidFromDispose && (
            <div style={{
              background: "color-mix(in srgb, var(--status-aborted) 14%, transparent)",
              border: "1px solid color-mix(in srgb, var(--status-aborted) 30%, transparent)",
              borderRadius: 10, padding: 10, marginBottom: 12,
            }}>
              <div style={{ fontSize: 12, fontWeight: 700, color: "var(--status-aborted)" }}>作废申请审核中 · 计时已暂停</div>
              <div style={{ fontSize: 11, marginTop: 4, color: "var(--foreground)" }}>{c.voidReason}</div>
              <div style={{ fontSize: 10, marginTop: 4, color: "var(--muted-foreground)" }}>
                若审核驳回，将自动回到本账号继续处置并恢复计时
              </div>
            </div>
          )}

          {/* 待补齐材料 */}
          {canSupplement && (
            <>
              <div style={{
                background: "color-mix(in srgb, var(--status-warning) 14%, transparent)",
                border: "1px solid color-mix(in srgb, var(--status-warning) 30%, transparent)",
                borderRadius: 10, padding: 10, marginBottom: 10,
              }}>
                <div style={{ fontSize: 12, fontWeight: 700, color: "var(--status-warning)" }}>退回补齐材料要求</div>
                <div style={{ fontSize: 12, marginTop: 4, color: "var(--foreground)" }}>{c.supplementNote}</div>
              </div>
              <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 6 }}>补传现场照片</div>
              <ImgPicker picked={supplementImgs} onPick={setSupplementImgs} max={6} />
              <textarea
                value={supplementNote}
                onChange={e => setSupplementNote(e.target.value)}
                placeholder="填写补齐材料说明…"
                style={{ ...areaStyle, marginTop: 8 }}
              />
              <Btn v="primary" sm onClick={onSubmitSupplement} disabled={!canSubmitSupplement} style={{ width: "100%", marginTop: 6 }}>
                提交补齐材料（直回审核）
              </Btn>
            </>
          )}

          {/* 外场核查 */}
          {canField && c.fieldTask && (
            <>
              <div style={{
                background: "color-mix(in srgb, var(--primary) 14%, transparent)",
                border: "1px solid color-mix(in srgb, var(--primary) 30%, transparent)",
                borderRadius: 10, padding: 10, marginBottom: 10,
              }}>
                <div style={{ fontSize: 12, fontWeight: 700, color: "var(--primary)" }}>外场核查要求</div>
                <div style={{ fontSize: 12, marginTop: 4 }}>{c.fieldTask.required}</div>
                <div style={{ fontSize: 10, marginTop: 4, color: "var(--muted-foreground)" }}>
                  派发时间：{fmtTime(c.fieldTask.assignedAt)}
                </div>
              </div>
              <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 6 }}>上传核查实拍照片</div>
              <ImgPicker picked={fieldImgs} onPick={setFieldImgs} max={6} />
              <textarea
                value={fieldNote}
                onChange={e => setFieldNote(e.target.value)}
                placeholder="填写外场所见核查情况…"
                style={{ ...areaStyle, marginTop: 8 }}
              />
              <Btn v="primary" sm onClick={onFieldFeedback} disabled={!canSubmitField} style={{ width: "100%", marginTop: 6 }}>
                回传外场结果
              </Btn>
            </>
          )}

          {/* 轮次历史 */}
          {c.rounds.length > 0 && (
            <div style={{ marginTop: 14 }}>
              <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 6 }}>历史回传记录（{c.rounds.length} 轮）</div>
              {c.rounds.map(r => (
                <div key={r.round} style={{
                  background: "var(--card-2)", border: "1px solid var(--border)", borderRadius: 8, padding: 9, marginBottom: 8,
                }}>
                  <div style={{ fontSize: 11, color: "var(--muted-foreground)" }}>
                    第 {r.round} 轮 · {fmtTime(r.at)} {r.aiDrafted && " · AI 辅助起草"}
                  </div>
                  <div style={{ fontSize: 12, marginTop: 4 }}>{r.note}</div>
                  <div style={{ display: "flex", gap: 4, marginTop: 6 }}>
                    {r.imgs.map((p, i) => <ImgThumb key={i} src={p} w={48} h={48} />)}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

/* ───────────────── 任务看板 Tab ───────────────── */
function BoardTab() {
  const { t, appMe, act } = useV20()
  const meId = appMe?.id

  const groups = useMemo(() => {
    const all = t.cases.filter(c => !c.mergedInto && c.status !== "ENDED")
    const g = (f: (c: CaseRec) => boolean) => all.filter(f)

    const waitClaim = g(c => c.subStage === "DISPOSE_WAIT_CLAIM" && can(t, meId, "dispose:execute"))
    const disposeMine = g(c =>
      (c.subStage === "DISPOSE_DOING" && c.handlerId === meId) ||
      (c.subStage === "VERIFY_VOID_REVIEW" && c.voidOrigin === "FROM_DISPOSE" && c.handlerId === meId)
    )
    const supplement = g(c => c.subStage === "VERIFY_WAIT_SUPPLEMENT")
    const field = g(c => c.subStage === "VERIFY_FIELD_CHECK" && can(t, meId, "verify:field_feedback"))

    return { waitClaim, disposeMine, supplement, field }
  }, [t, meId])

  const [openCaseId, setOpenCaseId] = useState<string | null>(null)
  const openCase = openCaseId ? t.cases.find(x => x.id === openCaseId) ?? null : null

  return (
    <div style={{ padding: "0 2px 10px" }}>
      <SectionHeader title="待认领池" count={groups.waitClaim.length} accent="var(--status-pending-handle)" />
      {groups.waitClaim.length === 0 && <div style={{ fontSize: 11, color: "var(--muted-foreground)", padding: "4px 2px" }}>当前岗位暂无待认领工单</div>}
      {groups.waitClaim.map(c => (
        <CardItem key={c.id}>
          <CaseBrief c={c} />
          <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
            <Btn v="primary" sm onClick={() => { if (meId) act.claimDispose(c.id, meId) }} style={{ flex: 1 }}>立即认领</Btn>
            <Btn v="ghost" sm onClick={() => setOpenCaseId(c.id)}>详情</Btn>
          </div>
        </CardItem>
      ))}

      <SectionHeader title="我的处置中" count={groups.disposeMine.length} accent="var(--primary)" />
      {groups.disposeMine.length === 0 && <div style={{ fontSize: 11, color: "var(--muted-foreground)", padding: "4px 2px" }}>暂无本人处置中任务</div>}
      {groups.disposeMine.map(c => (
        <CardItem key={c.id}>
          <CaseBrief c={c} />
          <Btn v="soft" sm onClick={() => setOpenCaseId(c.id)} style={{ marginTop: 8, width: "100%" }}>
            进入现场办理 ›
          </Btn>
        </CardItem>
      ))}

      <SectionHeader title="待补齐材料" count={groups.supplement.length} accent="var(--status-warning)" />
      {groups.supplement.length === 0 && <div style={{ fontSize: 11, color: "var(--muted-foreground)", padding: "4px 2px" }}>暂无退补材料任务</div>}
      {groups.supplement.map(c => (
        <CardItem key={c.id}>
          <CaseBrief c={c} />
          {c.supplementNote && (
            <div style={{
              marginTop: 7, padding: "6px 8px", borderRadius: 7,
              background: "color-mix(in srgb, var(--status-warning) 12%, transparent)",
              border: "1px solid color-mix(in srgb, var(--status-warning) 28%, transparent)",
              fontSize: 11, color: "var(--foreground)",
            }}>补齐要求：{c.supplementNote}</div>
          )}
          <Btn v="soft" sm onClick={() => setOpenCaseId(c.id)} style={{ marginTop: 8, width: "100%" }}>
            去补传材料 ›
          </Btn>
        </CardItem>
      ))}

      {can(t, meId, "verify:field_feedback") && (
        <>
          <SectionHeader title="外场核查任务" count={groups.field.length} accent="var(--status-pending-inspect)" />
          {groups.field.length === 0 && <div style={{ fontSize: 11, color: "var(--muted-foreground)", padding: "4px 2px" }}>暂无外场核查任务</div>}
          {groups.field.map(c => (
            <CardItem key={c.id}>
              <CaseBrief c={c} />
              {c.fieldTask?.required && (
                <div style={{ fontSize: 11, marginTop: 6, color: "var(--muted-foreground)" }}>
                  要求：{c.fieldTask.required}
                </div>
              )}
              <Btn v="soft" sm onClick={() => setOpenCaseId(c.id)} style={{ marginTop: 8, width: "100%" }}>
                前往核查回传 ›
              </Btn>
            </CardItem>
          ))}
        </>
      )}

      {openCase && <CaseDetailDrawer c={openCase} onClose={() => setOpenCaseId(null)} />}
    </div>
  )
}

/* ───────────────── 现场办理 Tab ───────────────── */
function FieldTab() {
  const { t, appMe } = useV20()
  const meId = appMe?.id

  const groups = useMemo(() => {
    const all = t.cases.filter(c => !c.mergedInto && c.status !== "ENDED")
    const g = (f: (c: CaseRec) => boolean) => all.filter(f)
    const disposeMine = g(c => c.subStage === "DISPOSE_DOING" && c.handlerId === meId)
    const supplement = g(c => c.subStage === "VERIFY_WAIT_SUPPLEMENT")
    const field = g(c => c.subStage === "VERIFY_FIELD_CHECK" && can(t, meId, "verify:field_feedback"))
    return { disposeMine, supplement, field }
  }, [t, meId])

  const [openCaseId, setOpenCaseId] = useState<string | null>(null)
  const openCase = openCaseId ? t.cases.find(x => x.id === openCaseId) ?? null : null
  const list = [...groups.disposeMine, ...groups.supplement, ...groups.field]

  return (
    <div style={{ padding: "4px 2px 10px" }}>
      <div style={{
        background: "linear-gradient(135deg, var(--primary) 0%, color-mix(in srgb, var(--primary) 65%, #0a1628) 100%)",
        borderRadius: 14, padding: 14, color: "#fff", marginBottom: 12,
      }}>
        <div style={{ fontSize: 15, fontWeight: 800 }}>现场外勤工作台</div>
        <div style={{ fontSize: 11.5, opacity: 0.85, marginTop: 2 }}>
          当前共 {list.length} 件待现场拍照回传
        </div>
        <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
          <Stat label="处置中" value={groups.disposeMine.length} />
          <Stat label="待补材料" value={groups.supplement.length} />
          <Stat label="外场核查" value={groups.field.length} />
        </div>
      </div>

      {list.length === 0 && (
        <div style={{ textAlign: "center", padding: "28px 12px", fontSize: 12, color: "var(--muted-foreground)" }}>
          当前账号暂无待现场拍照任务，可前往「任务看板」认领工单
        </div>
      )}

      {list.map(c => (
        <CardItem key={c.id}>
          <CaseBrief c={c} />
          <Btn v="primary" sm onClick={() => setOpenCaseId(c.id)} style={{ marginTop: 8, width: "100%" }}>
            现场拍照办理
          </Btn>
        </CardItem>
      ))}

      {openCase && <CaseDetailDrawer c={openCase} onClose={() => setOpenCaseId(null)} />}
    </div>
  )
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div style={{ flex: 1, background: "rgba(255,255,255,0.14)", borderRadius: 9, padding: "8px 6px", textAlign: "center" }}>
      <div style={{ fontSize: 19, fontWeight: 800, lineHeight: 1.1 }}>{value}</div>
      <div style={{ fontSize: 10.5, opacity: 0.88, marginTop: 2 }}>{label}</div>
    </div>
  )
}

/* ───────────────── 统计与问答 Tab ───────────────── */
function QaTab() {
  const { t } = useV20()
  const [q, setQ] = useState("")
  const [showCase, setShowCase] = useState<CaseRec | null>(null)

  const stats = useMemo(() => {
    const cluesToday = t.clues.filter(cl => cl.status === "有效").length
    const inProgress = t.cases.filter(c => !c.mergedInto && c.status !== "ENDED").length
    const ended = t.cases.filter(c => c.status === "ENDED" && !c.mergedInto)
    const byResult = (r: string) => ended.filter(c => c.result === r).length
    return {
      cluesToday,
      inProgress,
      closed: byResult("CLOSED"),
      localClosed: byResult("LOCAL_CLOSED"),
    }
  }, [t])

  const onAsk = () => {
    const kw = q.trim()
    if (!kw) return
    const c = t.cases.find(x => x.id.toUpperCase().includes(kw.toUpperCase()) && !x.mergedInto)
    if (c) { setShowCase(c); setQ("") }
  }

  return (
    <div style={{ padding: "4px 2px 10px" }}>
      <div style={{ fontSize: 12.5, fontWeight: 700, marginBottom: 8, color: "var(--foreground)" }}>今日治理概览</div>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, marginBottom: 14 }}>
        <StatCard label="在办工单" value={stats.inProgress} color="var(--status-pending-handle)" />
        <StatCard label="已结案" value={stats.closed} color="var(--status-closed)" />
        <StatCard label={t.meta.localClosedLabel} value={stats.localClosed} color="var(--primary)" />
        <StatCard label="有效线索" value={stats.cluesToday} color="var(--accent)" />
      </div>

      <div style={{ fontSize: 12.5, fontWeight: 700, marginBottom: 8, color: "var(--foreground)" }}>案卷进度速查</div>
      <div style={{ display: "flex", gap: 6, marginBottom: 8 }}>
        <input
          value={q}
          onChange={e => setQ(e.target.value)}
          onKeyDown={e => { if (e.key === "Enter") onAsk() }}
          placeholder="输入案号查询（如 DC-2026-8005）"
          style={{
            flex: 1, height: 34, padding: "0 10px", borderRadius: 8, fontSize: 12, outline: "none",
            border: "1px solid var(--border-strong)", background: "var(--control-bg)", color: "var(--foreground)",
          }}
        />
        <Btn v="primary" onClick={onAsk} sm>查询</Btn>
      </div>

      <div style={{ display: "flex", gap: 5, flexWrap: "wrap", marginBottom: 10 }}>
        {t.cases.filter(x => !x.mergedInto).slice(0, 4).map(c => (
          <button
            type="button"
            key={c.id}
            onClick={() => setShowCase(c)}
            style={{
              fontSize: 10.5, padding: "3px 8px", borderRadius: 999,
              background: "var(--card-2)", color: "var(--muted-foreground)",
              border: "1px solid var(--border)", cursor: "pointer",
            }}
          >{c.id}</button>
        ))}
      </div>

      {showCase && <CaseLedger c={showCase} />}
    </div>
  )
}

function StatCard({ label, value, color }: { label: string; value: number; color: string }) {
  return (
    <div style={{
      background: "var(--card)", border: "1px solid var(--border)", borderRadius: 10,
      padding: "9px 11px", display: "flex", flexDirection: "column", gap: 3,
    }}>
      <span style={{ fontSize: 11, color: "var(--muted-foreground)" }}>{label}</span>
      <div style={{ fontSize: 20, fontWeight: 800, color, fontFamily: "JetBrains Mono, monospace" }}>{value}</div>
    </div>
  )
}

function CaseLedger({ c }: { c: CaseRec }) {
  const openSegs = c.sla.filter(s => s.end === null)
  return (
    <div style={{
      background: "var(--card)", border: "1px solid var(--border)", borderRadius: 12, padding: 11,
    }}>
      <div style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 6, flexWrap: "wrap" }}>
        <div style={{ fontFamily: "JetBrains Mono, monospace", fontSize: 13, fontWeight: 800, color: "var(--primary)" }}>{c.id}</div>
        <Tag c={statusColor(c.subStage)}>{SUBSTAGE_LABEL[c.subStage]}</Tag>
      </div>
      <div style={{ fontSize: 12, fontWeight: 600, marginBottom: 3 }}>{c.type.minor} · {c.level}</div>
      <div style={{ fontSize: 11, color: "var(--muted-foreground)", marginBottom: 6 }}>
        {c.locationDesc} · {fmtTime(c.createdAt)}
      </div>

      {openSegs.length > 0 && (
        <div style={{ fontSize: 11, color: "var(--primary)", marginTop: 4 }}>
          当前阶段计时中：{openSegs.map(s => s.label).join("、")}
        </div>
      )}

      {c.endedAt && c.result && (
        <div style={{ fontSize: 11, color: "var(--status-closed)", marginTop: 4, fontWeight: 600 }}>
          已{RESULT_LABEL[c.result]}（总历时 {fmtDur((c.endedAt ?? Date.now()) - c.createdAt)}）
        </div>
      )}

      {c.timeline.length > 0 && (
        <div style={{ marginTop: 8, borderTop: "1px solid var(--border)", paddingTop: 7 }}>
          <div style={{ fontSize: 11, fontWeight: 700, marginBottom: 5 }}>流转轨迹</div>
          {c.timeline.slice(-5).map(tr => (
            <div key={tr.id} style={{ fontSize: 10.5, color: "var(--muted-foreground)", marginBottom: 3, lineHeight: 1.45 }}>
              {fmtTime(tr.at)} <b style={{ color: "var(--foreground)" }}>{tr.actorName}</b> {tr.action} {tr.detail && `· ${tr.detail}`}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

/* ───────────────── 移动端 ActionSheet 身份切换浮层（替代桌面原生 select） ───────────────── */
function AppAccountSheet({ onClose }: { onClose: () => void }) {
  const { t, s, act } = useV20()
  const accounts = t.accounts.filter(a => a.status === "启用")
  return (
    <div
      onClick={onClose}
      style={{
        position: "absolute", inset: 0, zIndex: 60,
        background: "rgba(8,16,30,0.52)", backdropFilter: "blur(2px)",
        display: "flex", alignItems: "flex-end",
      }}
    >
      <div
        onClick={e => e.stopPropagation()}
        style={{
          width: "100%", maxHeight: "78%",
          background: "var(--panel-solid)", color: "var(--foreground)",
          borderTopLeftRadius: 18, borderTopRightRadius: 18,
          borderTop: "1px solid var(--border)",
          display: "flex", flexDirection: "column", overflow: "hidden",
        }}
      >
        <div style={{
          padding: "11px 14px", borderBottom: "1px solid var(--border)",
          display: "flex", alignItems: "center", justifyContent: "space-between",
        }}>
          <span style={{ fontSize: 13, fontWeight: 800 }}>切换 App 登录人员</span>
          <button type="button" onClick={onClose} style={{ border: "none", background: "transparent", fontSize: 18, color: "var(--muted-foreground)", cursor: "pointer" }}>×</button>
        </div>
        <div style={{ flex: 1, overflowY: "auto", padding: 8, display: "flex", flexDirection: "column", gap: 4 }}>
          {accounts.map(a => {
            const on = a.id === s.appAccountId
            const org = accountOrgLabel(t, a.id)
            const post = accountPost(t, a.id)?.name ?? ""
            const role = t.roles.find(r => r.id === accountPost(t, a.id)?.roleId)?.name ?? ""
            return (
              <button
                key={a.id}
                type="button"
                onClick={() => { act.switchApp(a.id); onClose() }}
                style={{
                  width: "100%", textAlign: "left", cursor: "pointer",
                  padding: "8px 10px", borderRadius: 10,
                  border: on ? "1px solid var(--primary)" : "1px solid transparent",
                  background: on ? "var(--primary-light)" : "var(--card-2)",
                  color: "var(--foreground)",
                  display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8,
                }}
              >
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: 12.5, fontWeight: 700, color: on ? "var(--primary)" : "var(--foreground)" }}>
                    {a.name}
                    <span style={{ fontSize: 11, fontWeight: 500, color: "var(--muted-foreground)", marginLeft: 6 }}>
                      {org} · {post}
                    </span>
                  </div>
                  <div style={{ fontSize: 10.5, color: "var(--muted-foreground)", marginTop: 1 }}>角色：{role}</div>
                </div>
                {on && <span style={{ color: "var(--primary)", fontWeight: 800, fontSize: 13 }}>✓</span>}
              </button>
            )
          })}
        </div>
      </div>
    </div>
  )
}

/* ───────────────── 主组件（自适应视口高度，保证底栏三 Tab 在 1440×900 完整可见） ───────────────── */
export default function V20GovernanceApp() {
  const [tab, setTab] = useState("board")
  const [sheetOpen, setSheetOpen] = useState(false)

  return (
    <div style={{
      width: "100%", maxWidth: 364, height: "100%", maxHeight: 790,
      borderRadius: 38, background: "#0b172a", padding: 8, boxSizing: "border-box",
      boxShadow: "0 18px 48px rgba(8,18,36,0.34), inset 0 0 0 1.5px rgba(255,255,255,0.12)",
      display: "flex", flexDirection: "column", overflow: "hidden",
    }}>
      <div style={{
        position: "relative", flex: 1, minHeight: 0, width: "100%",
        borderRadius: 30, overflow: "hidden",
        background: "var(--background)", display: "flex", flexDirection: "column",
      }}>
        <StatusBar />
        <PhoneHeader onOpenSwitch={() => setSheetOpen(true)} />
        <div style={{ flex: 1, minHeight: 0, overflowY: "auto", padding: "8px 10px 4px" }}>
          {tab === "board" && <BoardTab />}
          {tab === "field" && <FieldTab />}
          {tab === "qa" && <QaTab />}
        </div>
        <TabBar tab={tab} onChange={setTab} />
        {sheetOpen && <AppAccountSheet onClose={() => setSheetOpen(false)} />}
      </div>
    </div>
  )
}

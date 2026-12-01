// V2.0 治理 App 仿真器：390×844 iPhone 尺寸，三 Tab 任务看板 / 现场办理 / 统计与问答
import React, { useMemo, useState } from "react"
import { useV20, can, tenantHasSelfCheck, accountOrgLabel, accountPost, draftDisposeNote, fmtDur } from "../store"
import { assetUrl, Btn, Tag, ImgThumb, fmtTime, fmtClock, statusColor } from "../ui"
import { SAMPLE_IMGS } from "../seed"
import type { CaseRec } from "../types"

/* ───────────────── 手机壳常量 ───────────────── */
const W = 390
const H = 844

/* ───────────────── 小组件 ───────────────── */
function StatusBar() {
  return (
    <div style={{
      height: 54, flexShrink: 0, display: "flex", alignItems: "flex-end",
      justifyContent: "space-between", padding: "0 24px 8px",
      background: "linear-gradient(180deg, var(--primary) 0%, color-mix(in srgb, var(--primary) 70%, #0a1628) 100%)",
      color: "#fff",
    }}>
      <span style={{ fontSize: 15, fontWeight: 700 }}>9:41</span>
      <span style={{ fontSize: 12, fontWeight: 600, opacity: 0.9 }}>●●● 5G 100%</span>
    </div>
  )
}

function PhoneHeader({ title }: { title: string }) {
  return (
    <div style={{
      height: 44, flexShrink: 0, display: "flex", alignItems: "center", justifyContent: "center",
      background: "var(--card)", borderBottom: "1px solid var(--border)",
    }}>
      <div style={{ fontSize: 16, fontWeight: 700, color: "var(--foreground)" }}>{title}</div>
    </div>
  )
}

function TabBar({ tab, onChange }: { tab: string; onChange: (t: string) => void }) {
  const tabs = [
    { k: "board", label: "任务看板", icon: "📋" },
    { k: "field", label: "现场办理", icon: "📍" },
    { k: "qa", label: "统计与问答", icon: "📊" },
  ]
  return (
    <div style={{
      height: 70, flexShrink: 0, display: "flex",
      background: "var(--card-solid)", borderTop: "1px solid var(--border)", paddingBottom: 10,
    }}>
      {tabs.map(x => {
        const active = tab === x.k
        return (
          <div key={x.k} onClick={() => onChange(x.k)} style={{
            flex: 1, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center",
            gap: 2, cursor: "pointer", color: active ? "var(--primary)" : "var(--muted-foreground)",
            fontWeight: active ? 700 : 500, fontSize: 11,
          }}>
            <div style={{ fontSize: 20 }}>{x.icon}</div>
            <div>{x.label}</div>
          </div>
        )
      })}
    </div>
  )
}

function SectionHeader({ title, count, accent, onMore }: {
  title: string; count: number; accent?: string; onMore?: () => void
}) {
  return (
    <div style={{
      display: "flex", alignItems: "center", justifyContent: "space-between",
      padding: "10px 4px 6px", marginTop: 8,
    }}>
      <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
        <div style={{
          width: 4, height: 14, borderRadius: 2,
          background: accent ?? "var(--primary)",
        }} />
        <span style={{ fontSize: 14, fontWeight: 700, color: "var(--foreground)" }}>{title}</span>
        <span style={{
          fontSize: 11, padding: "1px 7px", borderRadius: 999, fontWeight: 700,
          background: accent ? `color-mix(in srgb, ${accent} 18%, transparent)` : "var(--primary-light)",
          color: accent ?? "var(--primary)",
        }}>{count}</span>
      </div>
      {onMore && <span onClick={onMore} style={{ fontSize: 12, color: "var(--muted-foreground)", cursor: "pointer" }}>全部 ›</span>}
    </div>
  )
}

function CardItem({ children, onClick }: { children: React.ReactNode; onClick?: () => void }) {
  return (
    <div onClick={onClick} style={{
      background: "var(--card)", border: "1px solid var(--border)", borderRadius: 12,
      padding: 12, marginBottom: 8, boxShadow: "var(--shadow-sm)",
    }}>{children}</div>
  )
}

function CaseBrief({ c }: { c: CaseRec }) {
  const color = statusColor(c.subStage)
  return (
    <div style={{ display: "flex", gap: 10 }}>
      <ImgThumb src={c.sources[0]?.imgs[0] ?? ""} w={56} h={56} />
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
          <span style={{ fontSize: 12, fontWeight: 700, color: "var(--foreground)" }}>{c.id}</span>
          <Tag c={color} style={{ padding: "0 6px", fontSize: 10 }}>{c.path}</Tag>
        </div>
        <div style={{ fontSize: 13, fontWeight: 600, color: "var(--foreground)", marginTop: 2, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
          {c.type.minor} · {c.level}
        </div>
        <div style={{ fontSize: 11, color: "var(--muted-foreground)", marginTop: 2, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
          📍 {c.locationDesc}
        </div>
        <div style={{ fontSize: 10, color: "var(--muted-foreground)", marginTop: 2 }}>
          {fmtTime(c.createdAt)} · {c.source}
        </div>
      </div>
    </div>
  )
}

/* ───────────────── 图片网格（从 SAMPLE_IMGS 快速挑选） ───────────────── */
function ImgPicker({ picked, onPick, max = 6 }: { picked: string[]; onPick: (imgs: string[]) => void; max?: number }) {
  return (
    <div style={{
      display: "flex", flexWrap: "wrap", gap: 6, padding: 8, background: "var(--background-soft)",
      borderRadius: 8, border: "1px solid var(--border)",
    }}>
      {picked.map((p, i) => (
        <div key={i} style={{ position: "relative" }}>
          <ImgThumb src={p} w={52} h={52} />
          <div onClick={() => onPick(picked.filter((_, j) => j !== i))} style={{
            position: "absolute", top: -4, right: -4, width: 18, height: 18, borderRadius: 9,
            background: "var(--status-invalid)", color: "#fff", fontSize: 12, lineHeight: "16px",
            textAlign: "center", cursor: "pointer", fontWeight: 700,
          }}>×</div>
        </div>
      ))}
      {picked.length < max && SAMPLE_IMGS.slice(0, 12).map(p => (
        <div key={p} onClick={() => { if (!picked.includes(p)) onPick([...picked, p]) }} style={{
          width: 52, height: 52, borderRadius: 6, border: "2px dashed var(--border)",
          display: "flex", alignItems: "center", justifyContent: "center", fontSize: 22,
          cursor: "pointer", background: "var(--card)", opacity: picked.includes(p) ? 0.3 : 1,
        }}>📷</div>
      ))}
    </div>
  )
}

/* ───────────────── 案件详情抽屉（App 内简化办理页） ───────────────── */
function CaseDetailDrawer({ c, onClose }: { c: CaseRec; onClose: () => void }) {
  const { t, appMe, appRole, act } = useV20()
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

  return (
    <div onClick={onClose} style={{
      position: "absolute", inset: 0, zIndex: 50, background: "rgba(8,16,30,0.55)",
      display: "flex", alignItems: "flex-end",
    }}>
      <div onClick={e => e.stopPropagation()} style={{
        width: "100%", maxHeight: "92%", background: "var(--card-solid)", borderTopLeftRadius: 16, borderTopRightRadius: 16,
        overflow: "auto", boxShadow: "0 -8px 24px rgba(0,0,0,0.2)",
      }}>
        {/* 头 */}
        <div style={{
          position: "sticky", top: 0, zIndex: 1, padding: "12px 14px", background: "var(--card-solid)",
          borderBottom: "1px solid var(--border)", display: "flex", alignItems: "center", justifyContent: "space-between",
        }}>
          <div style={{ fontSize: 15, fontWeight: 800 }}>{c.id}</div>
          <div onClick={onClose} style={{ fontSize: 22, cursor: "pointer", color: "var(--muted-foreground)" }}>×</div>
        </div>

        <div style={{ padding: 14 }}>
          {/* 基本信息 */}
          <div style={{ background: "var(--background-soft)", borderRadius: 10, padding: 10, marginBottom: 12 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 6 }}>
              <Tag c={statusColor(c.subStage)}>{c.subStage}</Tag>
              <Tag c="var(--muted-foreground)">{c.path}</Tag>
              <Tag c="var(--muted-foreground)">{c.level}</Tag>
            </div>
            <div style={{ fontSize: 13, fontWeight: 700 }}>{c.type.minor} · {c.type.category}</div>
            <div style={{ fontSize: 12, color: "var(--muted-foreground)", marginTop: 4 }}>📍 {c.locationDesc}</div>
            <div style={{ fontSize: 11, color: "var(--muted-foreground)", marginTop: 2 }}>
              来源：{c.source} · {fmtTime(c.createdAt)}
            </div>
          </div>

          {/* 事件原图 */}
          <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 6 }}>事件原图</div>
          <div style={{ display: "flex", gap: 6, overflowX: "auto", marginBottom: 12 }}>
            {c.sources.flatMap(s => s.imgs).map((p, i) => (
              <ImgThumb key={i} src={p} w={100} h={100} />
            ))}
          </div>

          {/* 待认领 */}
          {canClaimDispose && (
            <Btn v="primary" onClick={onClaim} style={{ width: "100%", marginBottom: 10 }}>
              立即认领 → 处置
            </Btn>
          )}

          {/* 处置中 */}
          {canDisposeSelf && (
            <>
              {/* 协同说明 */}
              <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 6, marginTop: 4 }}>协同说明</div>
              {c.coordNotes.length > 0 && (
                <div style={{ background: "var(--background-soft)", borderRadius: 8, padding: 8, marginBottom: 6 }}>
                  {c.coordNotes.map(n => (
                    <div key={n.id} style={{ fontSize: 11, marginBottom: 4 }}>
                      <b style={{ color: "var(--primary)" }}>{n.by}（{n.org}）</b> {fmtTime(n.at)}
                      <div style={{ color: "var(--foreground)", marginTop: 2 }}>{n.note}</div>
                    </div>
                  ))}
                </div>
              )}
              <textarea
                value={coordNote} onChange={e => setCoordNote(e.target.value)}
                placeholder="添加协同部门备注…"
                style={{
                  width: "100%", minHeight: 48, padding: 8, borderRadius: 8, fontSize: 12,
                  border: "1px solid var(--border-strong)", background: "var(--card-solid)",
                  color: "var(--foreground)", resize: "vertical", marginBottom: 6,
                }}
              />
              <Btn v="soft" sm onClick={onAddCoord} disabled={!canAddCoord} style={{ marginBottom: 14 }}>添加协同</Btn>

              {/* AI 辅助起草 + 处置说明 */}
              <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 6 }}>处置说明</div>
              <div style={{ marginBottom: 6 }}>
                <Btn v="warn" sm onClick={onAIDraft} disabled={disposeImgs.length === 0} title="请先上传当轮现场处置照片" style={{ width: "100%", marginBottom: 6 }}>
                  ✨ AI 辅助起草
                </Btn>
              </div>
              <textarea
                value={disposeNote} onChange={e => { setDisposeNote(e.target.value); setAiDrafted(false) }}
                placeholder="填写本次处置说明…"
                style={{
                  width: "100%", minHeight: 72, padding: 8, borderRadius: 8, fontSize: 12,
                  border: "1px solid var(--border-strong)", background: "var(--card-solid)",
                  color: "var(--foreground)", resize: "vertical", marginBottom: 6,
                }}
              />

              {/* 处置后照 */}
              <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 6 }}>处置后照（从样图选择）</div>
              <ImgPicker picked={disposeImgs} onPick={setDisposeImgs} max={6} />

              <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
                <Btn v="danger" sm onClick={onCancel} style={{ flex: 1 }}>取消认领</Btn>
                <Btn v="primary" sm onClick={onSubmitDispose} disabled={!canSubmitDispose} style={{ flex: 1 }}>
                  提交处置结果
                </Btn>
              </div>
            </>
          )}

          {/* 作废审核中提示（处置来源） */}
          {isVoidFromDispose && (
            <div style={{
              background: "color-mix(in srgb, var(--status-aborted) 15%, transparent)",
              border: "1px solid color-mix(in srgb, var(--status-aborted) 30%, transparent)",
              borderRadius: 10, padding: 10, marginBottom: 12,
            }}>
              <div style={{ fontSize: 12, fontWeight: 700, color: "var(--status-aborted)" }}>⚠️ 作废审核中</div>
              <div style={{ fontSize: 11, marginTop: 4, color: "var(--foreground)" }}>
                {c.voidReason}
              </div>
              <div style={{ fontSize: 10, marginTop: 4, color: "var(--muted-foreground)" }}>
                驳回后将自动回到处置中，恢复处置计时
              </div>
            </div>
          )}

          {/* 待补齐材料 */}
          {canSupplement && (
            <>
              <div style={{
                background: "color-mix(in srgb, var(--status-warning) 15%, transparent)",
                border: "1px solid color-mix(in srgb, var(--status-warning) 30%, transparent)",
                borderRadius: 10, padding: 10, marginBottom: 10,
              }}>
                <div style={{ fontSize: 12, fontWeight: 700, color: "var(--status-warning)" }}>📌 区级退补说明</div>
                <div style={{ fontSize: 12, marginTop: 4, color: "var(--foreground)" }}>
                  {c.supplementNote}
                </div>
              </div>
              <textarea
                value={supplementNote} onChange={e => setSupplementNote(e.target.value)}
                placeholder="说明补齐内容…"
                style={{
                  width: "100%", minHeight: 56, padding: 8, borderRadius: 8, fontSize: 12,
                  border: "1px solid var(--border-strong)", background: "var(--card-solid)",
                  color: "var(--foreground)", resize: "vertical", marginBottom: 6,
                }}
              />
              <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 6 }}>补传照片</div>
              <ImgPicker picked={supplementImgs} onPick={setSupplementImgs} max={6} />
              <Btn v="primary" sm onClick={onSubmitSupplement} disabled={!canSubmitSupplement} style={{ width: "100%", marginTop: 10 }}>
                提交补齐材料 → 回区级审核
              </Btn>
            </>
          )}

          {/* 外场核查 */}
          {canField && c.fieldTask && (
            <>
              <div style={{
                background: "color-mix(in srgb, var(--primary) 15%, transparent)",
                border: "1px solid color-mix(in srgb, var(--primary) 30%, transparent)",
                borderRadius: 10, padding: 10, marginBottom: 10,
              }}>
                <div style={{ fontSize: 12, fontWeight: 700, color: "var(--primary)" }}>📸 区级派单要求</div>
                <div style={{ fontSize: 12, marginTop: 4 }}>{c.fieldTask.required}</div>
                <div style={{ fontSize: 10, marginTop: 4, color: "var(--muted-foreground)" }}>
                  派发时间：{fmtTime(c.fieldTask.assignedAt)}
                </div>
              </div>
              {/* 派单时原图（sources 里的） */}
              <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 6 }}>摄像头原图参考</div>
              <div style={{ display: "flex", gap: 6, overflowX: "auto", marginBottom: 10 }}>
                {c.sources.flatMap(s => s.imgs).map((p, i) => (
                  <ImgThumb key={i} src={p} w={90} h={90} />
                ))}
              </div>
              <textarea
                value={fieldNote} onChange={e => setFieldNote(e.target.value)}
                placeholder="所见回传说明…"
                style={{
                  width: "100%", minHeight: 56, padding: 8, borderRadius: 8, fontSize: 12,
                  border: "1px solid var(--border-strong)", background: "var(--card-solid)",
                  color: "var(--foreground)", resize: "vertical", marginBottom: 6,
                }}
              />
              <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 6 }}>现场照片</div>
              <ImgPicker picked={fieldImgs} onPick={setFieldImgs} max={6} />
              <Btn v="primary" sm onClick={onFieldFeedback} disabled={!canSubmitField} style={{ width: "100%", marginTop: 10 }}>
                回传现场结果 → 恢复核查计时
              </Btn>
            </>
          )}

          {/* 轮次历史 */}
          {c.rounds.length > 0 && (
            <div style={{ marginTop: 14 }}>
              <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 6 }}>处置历史（{c.rounds.length} 轮）</div>
              {c.rounds.map(r => (
                <div key={r.round} style={{
                  background: "var(--background-soft)", borderRadius: 8, padding: 10, marginBottom: 8,
                }}>
                  <div style={{ fontSize: 11, color: "var(--muted-foreground)" }}>
                    第 {r.round} 轮 · {fmtTime(r.at)} {r.aiDrafted && " · 🤖 AI 辅助"}
                  </div>
                  <div style={{ fontSize: 12, marginTop: 4 }}>{r.note}</div>
                  <div style={{ display: "flex", gap: 4, marginTop: 6 }}>
                    {r.imgs.map((p, i) => <ImgThumb key={i} src={p} w={50} h={50} />)}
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

  const [openCase, setOpenCase] = useState<CaseRec | null>(null)

  return (
    <div style={{ padding: "0 4px" }}>
      <SectionHeader title="待认领池" count={groups.waitClaim.length} accent="var(--status-pending-handle)" />
      {groups.waitClaim.length === 0 && <div style={{ fontSize: 11, color: "var(--muted-foreground)", padding: "4px 0" }}>暂无待认领</div>}
      {groups.waitClaim.map(c => (
        <CardItem key={c.id}>
          <CaseBrief c={c} />
          <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
            <Btn v="primary" sm onClick={() => { if (meId) act.claimDispose(c.id, meId) }}>立即认领</Btn>
            <Btn v="soft" sm onClick={() => setOpenCase(c)}>查看详情</Btn>
          </div>
        </CardItem>
      ))}

      <SectionHeader title="我的处置中" count={groups.disposeMine.length} accent="var(--primary)" />
      {groups.disposeMine.length === 0 && <div style={{ fontSize: 11, color: "var(--muted-foreground)", padding: "4px 0" }}>暂无非我处置中</div>}
      {groups.disposeMine.map(c => (
        <CardItem key={c.id}>
          <CaseBrief c={c} />
          <Btn v="soft" sm onClick={() => setOpenCase(c)} style={{ marginTop: 8, width: "100%" }}>
            打开处置办理页 ›
          </Btn>
        </CardItem>
      ))}

      <SectionHeader title="待补齐材料" count={groups.supplement.length} accent="var(--status-warning)" />
      {groups.supplement.length === 0 && <div style={{ fontSize: 11, color: "var(--muted-foreground)", padding: "4px 0" }}>暂无退补</div>}
      {groups.supplement.map(c => (
        <CardItem key={c.id}>
          <CaseBrief c={c} />
          {c.supplementNote && (
            <div style={{
              marginTop: 8, padding: 8, borderRadius: 8,
              background: "color-mix(in srgb, var(--status-warning) 14%, transparent)",
              border: "1px solid color-mix(in srgb, var(--status-warning) 30%, transparent)",
              fontSize: 12, color: "var(--foreground)",
            }}>📌 {c.supplementNote}</div>
          )}
          <Btn v="soft" sm onClick={() => setOpenCase(c)} style={{ marginTop: 8, width: "100%" }}>
            去补齐 ›
          </Btn>
        </CardItem>
      ))}

      {can(t, meId, "verify:field_feedback") && (
        <>
          <SectionHeader title="外场核查任务" count={groups.field.length} accent="var(--status-pending-inspect)" />
          {groups.field.length === 0 && <div style={{ fontSize: 11, color: "var(--muted-foreground)", padding: "4px 0" }}>暂无外场任务</div>}
          {groups.field.map(c => (
            <CardItem key={c.id}>
              <CaseBrief c={c} />
              {c.fieldTask?.required && (
                <div style={{ fontSize: 11, marginTop: 6, color: "var(--muted-foreground)" }}>
                  📋 {c.fieldTask.required}
                </div>
              )}
              <Btn v="soft" sm onClick={() => setOpenCase(c)} style={{ marginTop: 8, width: "100%" }}>
                前往现场核查 ›
              </Btn>
            </CardItem>
          ))}
        </>
      )}

      {openCase && <CaseDetailDrawer c={openCase} onClose={() => setOpenCase(null)} />}
    </div>
  )
}

/* ───────────────── 现场办理 Tab（简化） ───────────────── */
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

  const [openCase, setOpenCase] = useState<CaseRec | null>(null)

  return (
    <div style={{ padding: 12 }}>
      <div style={{
        background: "linear-gradient(135deg, var(--primary) 0%, color-mix(in srgb, var(--primary) 60%, #0a1628) 100%)",
        borderRadius: 14, padding: 16, color: "#fff", marginBottom: 14,
      }}>
        <div style={{ fontSize: 18, fontWeight: 800 }}>📍 现场工作台</div>
        <div style={{ fontSize: 12, opacity: 0.85, marginTop: 4 }}>
          共 {groups.disposeMine.length + groups.supplement.length + groups.field.length} 件待现场办理
        </div>
        <div style={{
          display: "flex", gap: 10, marginTop: 12,
        }}>
          <Stat label="处置中" value={groups.disposeMine.length} />
          <Stat label="待补材料" value={groups.supplement.length} />
          <Stat label="外场核查" value={groups.field.length} />
        </div>
      </div>

      {[...groups.disposeMine, ...groups.supplement, ...groups.field].map(c => (
        <CardItem key={c.id}>
          <CaseBrief c={c} />
          <div style={{
            display: "flex", gap: 6, fontSize: 11, color: "var(--muted-foreground)", marginTop: 6,
          }}>
            {c.subStage === "DISPOSE_DOING" && <Tag c="var(--primary)">处置中</Tag>}
            {c.subStage === "VERIFY_WAIT_SUPPLEMENT" && <Tag c="var(--status-warning)">待补齐</Tag>}
            {c.subStage === "VERIFY_FIELD_CHECK" && <Tag c="var(--status-pending-inspect)">外场</Tag>}
          </div>
          <Btn v="primary" sm onClick={() => setOpenCase(c)} style={{ marginTop: 8, width: "100%" }}>
            拍照办理
          </Btn>
        </CardItem>
      ))}

      {openCase && <CaseDetailDrawer c={openCase} onClose={() => setOpenCase(null)} />}
    </div>
  )
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div style={{ flex: 1, background: "rgba(255,255,255,0.12)", borderRadius: 10, padding: 10, textAlign: "center" }}>
      <div style={{ fontSize: 22, fontWeight: 800 }}>{value}</div>
      <div style={{ fontSize: 11, opacity: 0.85, marginTop: 2 }}>{label}</div>
    </div>
  )
}

/* ───────────────── 统计与问答 Tab ───────────────── */
function QaTab() {
  const { t, s } = useV20()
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
      voided: byResult("VOIDED"),
    }
  }, [t])

  const onAsk = () => {
    const kw = q.trim()
    if (!kw) return
    // 查找案号
    const c = t.cases.find(x => x.id.toUpperCase().includes(kw.toUpperCase()) && !x.mergedInto)
    if (c) { setShowCase(c); setQ("") }
  }

  return (
    <div style={{ padding: 12 }}>
      <div style={{
        fontSize: 13, fontWeight: 700, marginBottom: 10, color: "var(--foreground)",
      }}>📊 今日概览</div>
      <div style={{
        display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, marginBottom: 14,
      }}>
        <StatCard label="今日线索有效" value={stats.cluesToday} icon="🔍" color="var(--status-pending-case)" />
        <StatCard label="在办积压" value={stats.inProgress} icon="⏳" color="var(--status-pending-handle)" />
        <StatCard label="结案" value={stats.closed} icon="✅" color="var(--status-closed)" />
        <StatCard label="属地闭环" value={stats.localClosed} icon="🏡" color="var(--primary)" />
        <StatCard label="作废" value={stats.voided} icon="🚫" color="var(--status-aborted)" />
        <StatCard label="租户" value={Object.keys(s.tenants).length} icon="🏢" color="var(--muted-foreground)" />
      </div>

      <div style={{
        fontSize: 13, fontWeight: 700, marginBottom: 10, color: "var(--foreground)",
      }}>💬 智能问答</div>
      <div style={{
        display: "flex", gap: 6, marginBottom: 10,
      }}>
        <input
          value={q} onChange={e => setQ(e.target.value)}
          onKeyDown={e => { if (e.key === "Enter") onAsk() }}
          placeholder="输入案号查询（如 DC-2026-8005）"
          style={{
            flex: 1, height: 36, padding: "0 10px", borderRadius: 8, fontSize: 12,
            border: "1px solid var(--border-strong)", background: "var(--card-solid)", color: "var(--foreground)",
          }}
        />
        <Btn v="primary" onClick={onAsk} sm>查询</Btn>
      </div>

      <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 12 }}>
        {["DC-2026-8005", "DC-2026-8008", "JN-2026-3002", "JHS-2026-1001"].map(id => (
          <div key={id} onClick={() => { setQ(id); setShowCase(null) }} style={{
            fontSize: 11, padding: "3px 8px", borderRadius: 999,
            background: "var(--background-soft)", color: "var(--muted-foreground)",
            border: "1px solid var(--border)", cursor: "pointer",
          }}>{id}</div>
        ))}
      </div>

      {showCase && <CaseLedger c={showCase} />}
    </div>
  )
}

function StatCard({ label, value, icon, color }: { label: string; value: number; icon: string; color: string }) {
  return (
    <div style={{
      background: "var(--card)", border: "1px solid var(--border)", borderRadius: 10,
      padding: 10, display: "flex", flexDirection: "column", gap: 4,
    }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
        <span style={{ fontSize: 11, color: "var(--muted-foreground)" }}>{label}</span>
        <span>{icon}</span>
      </div>
      <div style={{ fontSize: 20, fontWeight: 800, color }}>{value}</div>
    </div>
  )
}

function CaseLedger({ c }: { c: CaseRec }) {
  const openSegs = c.sla.filter(s => s.end === null)
  const lim = c.sources[0]?.source === "摄像头识别" ? "SLA 见 Web 端" : ""
  return (
    <div style={{
      background: "var(--card)", border: "1px solid var(--border)", borderRadius: 12, padding: 12,
    }}>
      <div style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 8 }}>
        <div style={{ fontSize: 14, fontWeight: 800 }}>{c.id}</div>
        <Tag c={statusColor(c.subStage)}>{c.subStage}</Tag>
      </div>
      <div style={{ fontSize: 12, marginBottom: 4 }}>{c.type.minor} · {c.level}</div>
      <div style={{ fontSize: 11, color: "var(--muted-foreground)", marginBottom: 8 }}>
        📍 {c.locationDesc} · 创建 {fmtTime(c.createdAt)} {lim && ` · ${lim}`}
      </div>

      {openSegs.length > 0 && (
        <div style={{ fontSize: 11, marginTop: 6 }}>
          ⏱ 正在计时：{openSegs.map(s => s.label).join("、")}
        </div>
      )}

      {c.endedAt && (
        <div style={{ fontSize: 11, color: "var(--status-closed)", marginTop: 6 }}>
          ✓ 已 {c.result}（{fmtDur((c.endedAt ?? Date.now()) - c.createdAt)}）
        </div>
      )}

      {c.timeline.length > 0 && (
        <div style={{ marginTop: 10, borderTop: "1px solid var(--border)", paddingTop: 8 }}>
          <div style={{ fontSize: 11, fontWeight: 700, marginBottom: 6 }}>处理轨迹</div>
          {c.timeline.slice(-6).map(t => (
            <div key={t.id} style={{ fontSize: 10, color: "var(--muted-foreground)", marginBottom: 3 }}>
              {fmtTime(t.at)} <b style={{ color: "var(--foreground)" }}>{t.actorName}</b> {t.action} {t.detail && `· ${t.detail}`}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

/* ───────────────── App 登录人切换器 ───────────────── */
function AppAccountSwitch() {
  const { t, s, appMe, act } = useV20()
  const accounts = t.accounts.filter(a => a.status === "启用")

  return (
    <div style={{
      padding: "8px 12px", background: "var(--card)", borderBottom: "1px solid var(--border)",
    }}>
      <div style={{ fontSize: 11, color: "var(--muted-foreground)", marginBottom: 4 }}>当前登录</div>
      <select
        value={s.appAccountId}
        onChange={e => act.switchApp(e.target.value)}
        style={{
          width: "100%", height: 32, borderRadius: 8, padding: "0 8px", fontSize: 12,
          border: "1px solid var(--border-strong)", background: "var(--card-solid)",
          color: "var(--foreground)", cursor: "pointer",
        }}
      >
        {accounts.map(a => (
          <option key={a.id} value={a.id}>
            {a.name} [{accountOrgLabel(t, a.id)}·{accountPost(t, a.id)?.name ?? ""}]
          </option>
        ))}
      </select>
      {appMe && (
        <div style={{ fontSize: 10, color: "var(--muted-foreground)", marginTop: 4 }}>
          岗位：{accountPost(t, appMe.id)?.name ?? ""} · 角色：{t.roles.find(r => r.id === accountPost(t, appMe.id)?.roleId)?.name ?? ""}
          {tenantHasSelfCheck(t) ? " · 含自核" : " · 轻量直派"}
        </div>
      )}
    </div>
  )
}

/* ───────────────── 主组件 ───────────────── */
export default function V20GovernanceApp() {
  const [tab, setTab] = useState("board")

  return (
    <div style={{
      width: W, height: H, borderRadius: 44,
      background: "#0a1628", padding: 10, boxSizing: "content-box",
      boxShadow: "0 20px 60px rgba(0,0,0,0.4), inset 0 0 0 1px rgba(255,255,255,0.05)",
      display: "flex", alignItems: "center", justifyContent: "center",
    }}>
      {/* 刘海 */}
      <div style={{
        position: "relative", width: W, height: H, borderRadius: 34, overflow: "hidden",
        background: "var(--background)", display: "flex", flexDirection: "column",
        boxShadow: "inset 0 0 0 1px rgba(255,255,255,0.06)",
      }}>
        <StatusBar />
        <PhoneHeader title="SeeTime 治理 App" />
        <AppAccountSwitch />
        <div style={{ flex: 1, overflow: "auto", padding: "8px 10px 0" }}>
          {tab === "board" && <BoardTab />}
          {tab === "field" && <FieldTab />}
          {tab === "qa" && <QaTab />}
        </div>
        <TabBar tab={tab} onChange={setTab} />
      </div>
    </div>
  )
}

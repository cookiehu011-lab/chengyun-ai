// V2.0 SeeTime 治理 App 真机 1:1 还原双态仿真器
// - 正交双态底栏（由角色的 appModules 驱动）：
//   ① 3 Tab 一线作业态（概览 | 任务 | 我的）：适用于纯处置人（王磊/陈晨/刘洋）与外场核查员（李超/郑凯）
//   ② 5 Tab 管理/复合态（首页 | 预警 | Chat✦ | 统计 | 我的）：适用于中心坐席/管理层；复合角色（如街道负责人陈静）在「首页」顶部直达「事件处理」任务页
// - 完整闭环支持：现场认领、现场处置反馈（拍照+AI代拟）、申请作废、外场「核查上报」（拍照回传 Web 终审页）
import { useEffect, useMemo, useState } from "react"
import {
  useV20, can, accountOrgLabel, accountRole, caseVisibleTo, draftDisposeNote, VOID_REASON_OPTIONS,
} from "../store"
import { SAMPLE_IMGS } from "../seed"
import { assetUrl, handleImgError, fmtTime } from "../ui"
import { eventImage } from "../native"
import { spatialTierOf, type CaseRec } from "../types"

type TabKey = "overview" | "task" | "home" | "warn" | "chat" | "stats" | "mine"
type TaskFilter = "all" | "dispose" | "verify" | "closed"

function fmtFullTime(ts: number): string {
  const d = new Date(ts)
  const p = (n: number) => String(n).padStart(2, "0")
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`
}

function maskPhone(ph?: string): string {
  if (!ph || ph.length < 7) return "138****0001"
  return `${ph.slice(0, 3)}****${ph.slice(-4)}`
}

function appBadgeOf(c: CaseRec): { label: string; fg: string; bg: string } {
  if (c.status === "ENDED") return { label: "已结案", fg: "#16A34A", bg: "#DCFCE7" }
  if (c.subStage === "VERIFY_FIELD_CHECK") return { label: "待核查上报", fg: "#7C3AED", bg: "#EDE9FE" }
  if (c.subStage === "VERIFY_WAIT_SUPPLEMENT") return { label: "退回待补料", fg: "#EA580C", bg: "#FFEDD5" }
  if (c.subStage === "DISPOSE_WAIT_CLAIM" || c.subStage === "DISPOSE_DOING") {
    if (c.returnedCount > 0) return { label: "退回待处置", fg: "#EA580C", bg: "#FFEDD5" }
    return { label: "待处置", fg: "#5856D6", bg: "#EEF0FF" }
  }
  if (c.subStage === "ACCEPT_VOID_REVIEW" || c.subStage === "VERIFY_VOID_REVIEW") {
    return { label: "待作废审核", fg: "#475569", bg: "#E2E8F0" }
  }
  return { label: "待平台核查", fg: "#2563EB", bg: "#DBEAFE" }
}

/* ───────────────── 手机状态栏（含快捷身份切换胶囊） ───────────────── */
function IosStatusBar({
  userName,
  roleName,
  onTapIdentity,
}: {
  userName: string
  roleName: string
  onTapIdentity: () => void
}) {
  return (
    <div
      style={{
        height: 34, flexShrink: 0, display: "flex", alignItems: "center",
        justifyContent: "space-between", padding: "4px 16px 0",
        background: "transparent", color: "#111827", zIndex: 5,
      }}
    >
      <span style={{ fontSize: 12.5, fontWeight: 800, letterSpacing: "-0.01em" }}>11:32</span>
      <button
        type="button"
        onClick={onTapIdentity}
        title="点击前往「我的」切换 App 工作身份"
        style={{
          border: "1px solid rgba(88,86,214,0.22)", backgroundColor: "rgba(255,255,255,0.82)",
          borderRadius: 999, padding: "2px 9px", fontSize: 10.5, fontWeight: 700,
          color: "#4338CA", cursor: "pointer", display: "inline-flex", alignItems: "center", gap: 4,
          boxShadow: "0 1px 4px rgba(15,23,42,0.05)",
        }}
      >
        <span>📱 {userName}</span>
        <span style={{ opacity: 0.72, fontWeight: 600 }}>· {roleName}</span>
        <span style={{ fontSize: 9 }}>▾</span>
      </button>
      <div style={{ display: "flex", alignItems: "center", gap: 4, fontSize: 10, fontWeight: 800 }}>
        <span>5G</span>
        <span style={{ padding: "1px 4px", borderRadius: 4, backgroundColor: "#111827", color: "#fff", fontSize: 9 }}>70</span>
      </div>
    </div>
  )
}

/* ───────────────── 真机悬浮深色胶囊底栏（3 Tab vs 5 Tab） ───────────────── */
function FloatingCapsuleTabBar({
  isTaskOnly,
  active,
  pendingCount,
  onSelect,
}: {
  isTaskOnly: boolean
  active: TabKey
  pendingCount: number
  onSelect: (k: TabKey) => void
}) {
  if (isTaskOnly) {
    const items: { k: TabKey; label: string; icon: "home" | "task" | "mine" }[] = [
      { k: "overview", label: "概览", icon: "home" },
      { k: "task", label: "任务", icon: "task" },
      { k: "mine", label: "我的", icon: "mine" },
    ]
    return (
      <div style={{ padding: "6px 18px 12px", flexShrink: 0, background: "transparent" }}>
        <div
          style={{
            height: 52, borderRadius: 999, backgroundColor: "#1E2128",
            display: "flex", alignItems: "center", justifyContent: "space-around",
            boxShadow: "0 10px 26px rgba(15,23,42,0.26)", padding: "0 8px",
          }}
        >
          {items.map(it => {
            const on = active === it.k
            return (
              <button
                key={it.k}
                type="button"
                onClick={() => onSelect(it.k)}
                style={{
                  flex: 1, border: "none", background: "transparent", cursor: "pointer",
                  display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center",
                  gap: 2, color: on ? "#FFFFFF" : "#94A3B8", position: "relative", padding: 0,
                }}
              >
                {it.icon === "home" && (
                  <svg width="18" height="18" viewBox="0 0 24 24" fill={on ? "#C7D2FE" : "none"} stroke="currentColor" strokeWidth="2">
                    <path d="M3 10.5L12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1v-9.5Z" />
                  </svg>
                )}
                {it.icon === "task" && (
                  <svg width="18" height="18" viewBox="0 0 24 24" fill={on ? "#C7D2FE" : "none"} stroke="currentColor" strokeWidth="2">
                    <rect x="4" y="4" width="16" height="17" rx="2.5" />
                    <path d="M8 2v4M16 2v4M4 9h16" />
                  </svg>
                )}
                {it.icon === "mine" && (
                  <svg width="18" height="18" viewBox="0 0 24 24" fill={on ? "#BAE6FD" : "none"} stroke="currentColor" strokeWidth="2">
                    <circle cx="12" cy="8" r="4" />
                    <path d="M5 20c1.5-3.5 4-5 7-5s5.5 1.5 7 5" />
                  </svg>
                )}
                <span style={{ fontSize: 10, fontWeight: on ? 700 : 500 }}>{it.label}</span>
                {it.k === "task" && pendingCount > 0 && (
                  <span
                    style={{
                      position: "absolute", top: -2, right: "26%", minWidth: 15, height: 15,
                      borderRadius: 999, backgroundColor: "#EF4444", color: "#fff",
                      fontSize: 9, fontWeight: 800, display: "grid", placeItems: "center", padding: "0 4px",
                    }}
                  >
                    {pendingCount}
                  </span>
                )}
              </button>
            )
          })}
        </div>
      </div>
    )
  }

  // 5 Tab 态势/复合导航栏（首页 | 预警 | Chat✦ | 统计 | 我的）
  const items5: { k: TabKey; title: string }[] = [
    { k: "home", title: "首页" },
    { k: "warn", title: "预警中心" },
    { k: "chat", title: "AI 对话" },
    { k: "stats", title: "运行统计" },
    { k: "mine", title: "我的" },
  ]
  return (
    <div style={{ padding: "6px 16px 12px", flexShrink: 0, background: "transparent" }}>
      <div
        style={{
          height: 52, borderRadius: 999, backgroundColor: "#1E2128",
          display: "flex", alignItems: "center", justifyContent: "space-around",
          boxShadow: "0 10px 26px rgba(15,23,42,0.26)", padding: "0 8px",
        }}
      >
        {items5.map(it => {
          const on = active === it.k
          if (it.k === "chat") {
            return (
              <button
                key="chat"
                type="button"
                title="SeeTime AI 对话"
                onClick={() => onSelect("chat")}
                style={{
                  width: 38, height: 38, borderRadius: "50%", border: "none", cursor: "pointer",
                  background: "linear-gradient(135deg, #4F6BFF 0%, #6366F1 100%)",
                  boxShadow: on ? "0 0 0 3px rgba(99,102,241,0.38)" : "0 4px 12px rgba(79,107,255,0.45)",
                  color: "#fff", fontSize: 17, display: "grid", placeItems: "center", padding: 0,
                }}
              >
                ✦
              </button>
            )
          }
          return (
            <button
              key={it.k}
              type="button"
              title={it.title}
              onClick={() => onSelect(it.k)}
              style={{
                flex: 1, border: "none", background: "transparent", cursor: "pointer",
                display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center",
                gap: 1, color: on ? "#93C5FD" : "#94A3B8", padding: 0,
              }}
            >
              {it.k === "home" && (
                <svg width="19" height="19" viewBox="0 0 24 24" fill={on ? "#93C5FD" : "none"} stroke="currentColor" strokeWidth="2">
                  <path d="M3 10.5L12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1v-9.5Z" />
                </svg>
              )}
              {it.k === "warn" && (
                <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M12 3v2M5.6 5.6l1.4 1.4M18.4 5.6L17 7M6 19h12M8 19v-5a4 4 0 0 1 8 0v5" />
                </svg>
              )}
              {it.k === "stats" && (
                <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M4 17a8 8 0 1 1 16 0" />
                  <circle cx="12" cy="17" r="2" fill={on ? "#93C5FD" : "none"} />
                  <path d="M12 15v-5" />
                </svg>
              )}
              {it.k === "mine" && (
                <svg width="19" height="19" viewBox="0 0 24 24" fill={on ? "#BAE6FD" : "none"} stroke="currentColor" strokeWidth="2">
                  <circle cx="12" cy="8" r="4" />
                  <path d="M5 20c1.5-3.5 4-5 7-5s5.5 1.5 7 5" />
                </svg>
              )}
              <span style={{ fontSize: 9.5, fontWeight: on ? 700 : 500 }}>
                {it.k === "home" ? "首页" : it.k === "warn" ? "预警" : it.k === "stats" ? "统计" : "我的"}
              </span>
            </button>
          )
        })}
      </div>
    </div>
  )
}

/* ───────────────── 照片选择器（供现场处置反馈与核查上报共用） ───────────────── */
function PhotoUploadGrid({ picked, onChange }: { picked: string[]; onChange: (next: string[]) => void }) {
  const candidates = [SAMPLE_IMGS[2], SAMPLE_IMGS[6], SAMPLE_IMGS[11], SAMPLE_IMGS[15], SAMPLE_IMGS[17], SAMPLE_IMGS[19]].filter(Boolean)
  return (
    <div>
      <div style={{ fontSize: 11, color: "#64748B", marginBottom: 6 }}>
        点击现场实拍样图模拟拍照上传（已选 <b style={{ color: "#4F46E5" }}>{picked.length}</b> 张）
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 6 }}>
        {candidates.map(u => {
          const on = picked.includes(u)
          return (
            <div
              key={u}
              onClick={() => onChange(on ? picked.filter(x => x !== u) : [...picked, u])}
              style={{
                position: "relative", height: 56, borderRadius: 8, overflow: "hidden", cursor: "pointer",
                border: on ? "2px solid #5856D6" : "1px solid #E2E8F0",
              }}
            >
              <img src={assetUrl(u)} alt="" onError={handleImgError} style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }} />
              {on && (
                <span style={{ position: "absolute", top: 3, right: 3, width: 16, height: 16, borderRadius: "50%", backgroundColor: "#5856D6", color: "#fff", fontSize: 10, fontWeight: 800, display: "grid", placeItems: "center" }}>✓</span>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}

/* ───────────────── 真机还原：事件处理详情页（含处置反馈 / 申请作废 / 核查上报） ───────────────── */
function AppEventDetail({
  c,
  onBack,
}: {
  c: CaseRec
  onBack: () => void
}) {
  const { t, appMe, act } = useV20()
  const meId = appMe?.id
  const cur = t.cases.find(x => x.id === c.id) ?? c

  const [imgStage, setImgStage] = useState<"before" | "during">("during")
  const [sheet, setSheet] = useState<null | "dispose" | "void" | "field" | "supplement">(null)
  const [pickedImgs, setPickedImgs] = useState<string[]>([])
  const [note, setNote] = useState("")
  const [fieldStatus, setFieldStatus] = useState<"已恢复" | "未恢复">("已恢复")
  const [voidReason, setVoidReason] = useState(VOID_REASON_OPTIONS[0])
  const [voidDetail, setVoidDetail] = useState("")
  const [traceOpen, setTraceOpen] = useState(true)
  const [toast, setToast] = useState<string | null>(null)

  useEffect(() => {
    setSheet(null); setPickedImgs([]); setNote(""); setVoidDetail(""); setToast(null)
  }, [cur.id, cur.subStage])

  const occur = cur.sources[0]
  const duringUrl = occur?.imgs[0] ?? eventImage(cur.type.minor, "during")
  const beforeUrl = occur?.imgs[1] ?? eventImage(cur.type.minor, "before")
  const badge = appBadgeOf(cur)

  const canDispose = can(t, meId, "dispose:execute") && caseVisibleTo(t, meId, cur)
  const canVoid = can(t, meId, "dispose:void_apply") && caseVisibleTo(t, meId, cur)
  const canFieldReport = can(t, meId, "verify:field_feedback")
  const canSupplement = can(t, meId, "verify:supplement") && caseVisibleTo(t, meId, cur)

  const latestRound = cur.rounds[cur.rounds.length - 1]
  const latestField = cur.fieldReturns[cur.fieldReturns.length - 1]

  return (
    <div style={{ flex: 1, display: "flex", flexDirection: "column", backgroundColor: "#F6F7FB", overflow: "hidden", minHeight: 0 }}>
      {/* 详情导航头 */}
      <div style={{ height: 42, padding: "0 14px", display: "flex", alignItems: "center", justifyContent: "space-between", flexShrink: 0, backgroundColor: "#F6F7FB" }}>
        <button
          type="button"
          onClick={onBack}
          style={{ border: "none", background: "transparent", fontSize: 18, color: "#111827", cursor: "pointer", padding: "2px 6px 2px 0", fontWeight: 600 }}
        >
          ‹
        </button>
        <span style={{ fontSize: 15, fontWeight: 800, color: "#111827" }}>事件处理详情</span>
        <span style={{ width: 22 }} />
      </div>

      {/* 滚动内容体 */}
      <div style={{ flex: 1, overflowY: "auto", padding: "4px 14px 16px", display: "flex", flexDirection: "column", gap: 12 }}>
        {/* 1. 真机还原大图卡：右上角时间戳 + 红色识别框 + 底部居中 [发生前 | 发生中] 胶囊 */}
        <div style={{ position: "relative", height: 192, borderRadius: 16, overflow: "hidden", backgroundColor: "#0F172A", flexShrink: 0, boxShadow: "0 4px 14px rgba(15,23,42,0.08)" }}>
          <img
            src={assetUrl(imgStage === "during" ? duringUrl : beforeUrl)}
            alt=""
            onError={handleImgError}
            style={{
              width: "100%", height: "100%", objectFit: "cover", display: "block",
              filter: imgStage === "before" ? "saturate(0.82) brightness(1.04)" : "none",
            }}
          />
          <span style={{ position: "absolute", top: 10, right: 10, padding: "3px 9px", borderRadius: 999, backgroundColor: "rgba(15,23,42,0.58)", color: "#fff", fontSize: 10.5, fontFamily: "JetBrains Mono, monospace" }}>
            {fmtFullTime(occur?.at ?? cur.createdAt)}
          </span>
          <span style={{ position: "absolute", left: 10, bottom: 10, padding: "2px 7px", borderRadius: 6, backgroundColor: "rgba(15,23,42,0.45)", color: "rgba(255,255,255,0.8)", fontSize: 9.5 }}>
            由SeeMind处理
          </span>
          {imgStage === "during" && (
            <div
              style={{
                position: "absolute", left: "48%", top: "44%", width: "18%", height: "24%",
                border: "2px solid #EF4444", borderRadius: 4, pointerEvents: "none",
              }}
            />
          )}
          {/* 底部悬浮 [发生前 | 发生中] 胶囊 */}
          <div
            style={{
              position: "absolute", bottom: 10, left: "50%", transform: "translateX(-50%)",
              display: "inline-flex", padding: 2, borderRadius: 999,
              backgroundColor: "rgba(255,255,255,0.92)", boxShadow: "0 3px 10px rgba(15,23,42,0.16)",
            }}
          >
            {([
              { k: "before", label: "发生前" },
              { k: "during", label: "发生中" },
            ] as const).map(st => {
              const on = imgStage === st.k
              return (
                <button
                  key={st.k}
                  type="button"
                  onClick={() => setImgStage(st.k)}
                  style={{
                    border: "none", borderRadius: 999, padding: "4px 13px", fontSize: 11, fontWeight: 700, cursor: "pointer",
                    backgroundColor: on ? "#5856D6" : "transparent",
                    color: on ? "#FFFFFF" : "#334155",
                  }}
                >
                  {st.label}
                </button>
              )
            })}
          </div>
        </div>

        {/* 2. 标题与元数据行 */}
        <div style={{ padding: "2px 2px 0" }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
            <span style={{ fontSize: 18, fontWeight: 800, color: "#111827" }}>{cur.type.minor}</span>
            <span style={{ fontSize: 11, fontWeight: 700, padding: "3px 9px", borderRadius: 6, color: badge.fg, backgroundColor: badge.bg }}>
              {badge.label}
            </span>
          </div>
          <div style={{ fontSize: 12.5, color: "#64748B", marginTop: 5 }}>
            📍 {cur.locationDesc}
          </div>

          <div style={{ marginTop: 12, display: "flex", flexDirection: "column", gap: 8, fontSize: 12.5 }}>
            {[
              { k: "事件编号", v: cur.id },
              { k: "事件分类", v: `${cur.type.major} / ${cur.type.minor}（${cur.level}）` },
              { k: "发生时间", v: fmtTime(occur?.at ?? cur.createdAt) },
              { k: "任务派发", v: fmtTime(cur.createdAt) },
              { k: "所属区域", v: `${cur.spatialUnit}${cur.gridName ? ` · ${cur.gridName}` : ""}` },
            ].map(r => (
              <div key={r.k} style={{ display: "flex", gap: 14 }}>
                <span style={{ color: "#94A3B8", width: 62, flexShrink: 0 }}>{r.k}</span>
                <span style={{ color: "#334155", fontWeight: 500 }}>{r.v}</span>
              </div>
            ))}
          </div>
        </div>

        {/* 外场核查要求提示卡 */}
        {cur.subStage === "VERIFY_FIELD_CHECK" && cur.fieldTask && (
          <div style={{ padding: 12, borderRadius: 14, backgroundColor: "#F3E8FF", border: "1px solid #D8B4FE" }}>
            <div style={{ fontSize: 12, fontWeight: 800, color: "#6B21A8" }}>🔍 中心派发外场核查要求</div>
            <div style={{ fontSize: 12, color: "#4C1D95", marginTop: 4, lineHeight: 1.55 }}>{cur.fieldTask.required}</div>
          </div>
        )}

        {/* 中心补齐材料要求提示卡 */}
        {cur.subStage === "VERIFY_WAIT_SUPPLEMENT" && cur.supplementNote && (
          <div style={{ padding: 12, borderRadius: 14, backgroundColor: "#FFF7ED", border: "1px solid #FED7AA" }}>
            <div style={{ fontSize: 12, fontWeight: 800, color: "#C2410C" }}>📎 平台退回补齐材料要求</div>
            <div style={{ fontSize: 12, color: "#9A3412", marginTop: 4, lineHeight: 1.55 }}>{cur.supplementNote}</div>
          </div>
        )}

        {/* 3. 已提交的本次处置结果卡（还原真机图 1） */}
        {latestRound && (
          <div style={{ backgroundColor: "#FFFFFF", borderRadius: 16, padding: 14, boxShadow: "0 2px 10px rgba(15,23,42,0.03)" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
              <span style={{ fontSize: 14, fontWeight: 800, color: "#111827" }}>本次处置结果</span>
              <span style={{ fontSize: 11, color: "#94A3B8" }}>已提交</span>
            </div>
            <div style={{ fontSize: 12.5, color: "#334155", lineHeight: 1.55, marginBottom: 8 }}>{latestRound.note}</div>
            {latestRound.imgs.length > 0 && (
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 8 }}>
                {latestRound.imgs.map((u, i) => (
                  <img key={i} src={assetUrl(u)} alt="" onError={handleImgError} style={{ width: 84, height: 84, borderRadius: 12, objectFit: "cover" }} />
                ))}
              </div>
            )}
            <div style={{ fontSize: 11, color: "#94A3B8" }}>提交时间 {fmtFullTime(latestRound.at)}</div>
          </div>
        )}

        {/* 已提交的核查上报记录卡 */}
        {latestField && (
          <div style={{ backgroundColor: "#FFFFFF", borderRadius: 16, padding: 14, boxShadow: "0 2px 10px rgba(15,23,42,0.03)" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
              <span style={{ fontSize: 14, fontWeight: 800, color: "#6D28D9" }}>现场核查上报结果</span>
              <span style={{ fontSize: 11, color: "#7C3AED", fontWeight: 700 }}>已回传终审</span>
            </div>
            <div style={{ fontSize: 12.5, color: "#334155", lineHeight: 1.55, marginBottom: 8 }}>{latestField.note}</div>
            {latestField.imgs.length > 0 && (
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 8 }}>
                {latestField.imgs.map((u, i) => (
                  <img key={i} src={assetUrl(u)} alt="" onError={handleImgError} style={{ width: 84, height: 84, borderRadius: 12, objectFit: "cover" }} />
                ))}
              </div>
            )}
            <div style={{ fontSize: 11, color: "#94A3B8" }}>上报人 {latestField.byName} · {fmtFullTime(latestField.at)}</div>
          </div>
        )}

        {/* 4. 任务流转记录卡 */}
        <div style={{ backgroundColor: "#FFFFFF", borderRadius: 16, padding: 14, boxShadow: "0 2px 10px rgba(15,23,42,0.03)" }}>
          <div
            onClick={() => setTraceOpen(x => !x)}
            style={{ display: "flex", justifyContent: "space-between", alignItems: "center", cursor: "pointer" }}
          >
            <span style={{ fontSize: 14, fontWeight: 800, color: "#111827" }}>任务流转记录</span>
            <span style={{ fontSize: 11.5, color: "#94A3B8" }}>{cur.timeline.length} 条 {traceOpen ? "▴" : "▾"}</span>
          </div>
          {traceOpen && (
            <div style={{ marginTop: 10, display: "flex", flexDirection: "column", gap: 10 }}>
              {[...cur.timeline].reverse().map(e => (
                <div key={e.id} style={{ display: "flex", gap: 9 }}>
                  <span style={{ width: 7, height: 7, borderRadius: "50%", backgroundColor: "#818CF8", marginTop: 5, flexShrink: 0 }} />
                  <div style={{ flex: 1 }}>
                    <div style={{ fontSize: 12.5, fontWeight: 700, color: "#1E293B" }}>{e.action}</div>
                    {e.detail && <div style={{ fontSize: 11.5, color: "#64748B", marginTop: 2 }}>{e.detail}</div>}
                    <div style={{ fontSize: 10.5, color: "#94A3B8", marginTop: 2 }}>{fmtFullTime(e.at)} · {e.actorName}</div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* 5. 内嵌抽屉表单（处置反馈 / 核查上报 / 补齐材料 / 申请作废） */}
        {sheet === "dispose" && (
          <div style={{ backgroundColor: "#FFFFFF", borderRadius: 16, padding: 14, border: "1.5px solid #5856D6", display: "flex", flexDirection: "column", gap: 10 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <span style={{ fontSize: 13.5, fontWeight: 800, color: "#111827" }}>提交现场处置反馈</span>
              <button
                type="button"
                onClick={() => setNote(draftDisposeNote(cur))}
                style={{ border: "1px solid #C7D2FE", backgroundColor: "#EEF2FF", color: "#4F46E5", borderRadius: 999, padding: "2px 9px", fontSize: 11, fontWeight: 700, cursor: "pointer" }}
              >
                ✦ AI 代拟说明
              </button>
            </div>
            <PhotoUploadGrid picked={pickedImgs} onChange={setPickedImgs} />
            <textarea
              value={note}
              onChange={e => setNote(e.target.value)}
              placeholder="请填写现场处置完成情况说明（必填）…"
              rows={3}
              style={{ width: "100%", boxSizing: "border-box", borderRadius: 10, border: "1px solid #CBD5E1", padding: 8, fontSize: 12, outline: "none", fontFamily: "inherit" }}
            />
            <div style={{ display: "flex", gap: 8 }}>
              <button
                type="button"
                disabled={!meId || pickedImgs.length === 0 || !note.trim()}
                onClick={() => {
                  if (!meId || pickedImgs.length === 0 || !note.trim()) return
                  act.submitDispose(cur.id, meId, note.trim(), pickedImgs, true)
                  setSheet(null); setPickedImgs([]); setNote("")
                  setToast("✓ 处置结果已提交，等待平台核查")
                }}
                style={{
                  flex: 1, padding: "10px 0", borderRadius: 10, border: "none", fontWeight: 800, fontSize: 13,
                  backgroundColor: pickedImgs.length > 0 && note.trim() ? "#5856D6" : "#CBD5E1",
                  color: "#fff", cursor: pickedImgs.length > 0 && note.trim() ? "pointer" : "not-allowed",
                }}
              >
                确认提交处置反馈
              </button>
              <button type="button" onClick={() => setSheet(null)} style={{ width: 68, borderRadius: 10, border: "1px solid #CBD5E1", background: "#fff", color: "#64748B", fontSize: 12, fontWeight: 700, cursor: "pointer" }}>
                取消
              </button>
            </div>
          </div>
        )}

        {sheet === "field" && (
          <div style={{ backgroundColor: "#FFFFFF", borderRadius: 16, padding: 14, border: "1.5px solid #7C3AED", display: "flex", flexDirection: "column", gap: 10 }}>
            <div style={{ fontSize: 13.5, fontWeight: 800, color: "#5B21B6" }}>提交外场核查上报</div>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
              {(["已恢复", "未恢复"] as const).map(st => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setFieldStatus(st)}
                  style={{
                    padding: "7px 0", borderRadius: 8, fontSize: 12, fontWeight: 700, cursor: "pointer",
                    border: `1.5px solid ${fieldStatus === st ? "#7C3AED" : "#E2E8F0"}`,
                    backgroundColor: fieldStatus === st ? "#F3E8FF" : "#F8FAFC",
                    color: fieldStatus === st ? "#6D28D9" : "#64748B",
                  }}
                >
                  {st === "已恢复" ? "✓ 现场已整改恢复" : "✕ 现场仍未恢复"}
                </button>
              ))}
            </div>
            <PhotoUploadGrid picked={pickedImgs} onChange={setPickedImgs} />
            <textarea
              value={note}
              onChange={e => setNote(e.target.value)}
              placeholder="请填写外场实勘核实情况（必填）…"
              rows={2}
              style={{ width: "100%", boxSizing: "border-box", borderRadius: 10, border: "1px solid #CBD5E1", padding: 8, fontSize: 12, outline: "none", fontFamily: "inherit" }}
            />
            <div style={{ display: "flex", gap: 8 }}>
              <button
                type="button"
                disabled={!meId || pickedImgs.length === 0 || !note.trim()}
                onClick={() => {
                  if (!meId || pickedImgs.length === 0 || !note.trim()) return
                  act.fieldFeedback(cur.id, meId, `【${fieldStatus}】${note.trim()}`, pickedImgs)
                  setSheet(null); setPickedImgs([]); setNote("")
                  setToast("✓ 核查上报已回传，Web 终审页已同步实勘图")
                }}
                style={{
                  flex: 1, padding: "10px 0", borderRadius: 10, border: "none", fontWeight: 800, fontSize: 13,
                  backgroundColor: pickedImgs.length > 0 && note.trim() ? "#7C3AED" : "#CBD5E1",
                  color: "#fff", cursor: pickedImgs.length > 0 && note.trim() ? "pointer" : "not-allowed",
                }}
              >
                提交核查上报
              </button>
              <button type="button" onClick={() => setSheet(null)} style={{ width: 68, borderRadius: 10, border: "1px solid #CBD5E1", background: "#fff", color: "#64748B", fontSize: 12, fontWeight: 700, cursor: "pointer" }}>
                取消
              </button>
            </div>
          </div>
        )}

        {sheet === "supplement" && (
          <div style={{ backgroundColor: "#FFFFFF", borderRadius: 16, padding: 14, border: "1.5px solid #EA580C", display: "flex", flexDirection: "column", gap: 10 }}>
            <div style={{ fontSize: 13.5, fontWeight: 800, color: "#C2410C" }}>补拍上传核查材料</div>
            <PhotoUploadGrid picked={pickedImgs} onChange={setPickedImgs} />
            <textarea
              value={note}
              onChange={e => setNote(e.target.value)}
              placeholder="请填写补齐材料说明（必填）…"
              rows={2}
              style={{ width: "100%", boxSizing: "border-box", borderRadius: 10, border: "1px solid #CBD5E1", padding: 8, fontSize: 12, outline: "none", fontFamily: "inherit" }}
            />
            <div style={{ display: "flex", gap: 8 }}>
              <button
                type="button"
                disabled={!meId || pickedImgs.length === 0 || !note.trim()}
                onClick={() => {
                  if (!meId || pickedImgs.length === 0 || !note.trim()) return
                  act.submitSupplement(cur.id, meId, note.trim(), pickedImgs)
                  setSheet(null); setPickedImgs([]); setNote("")
                  setToast("✓ 补齐材料已提交，已回流原核查人")
                }}
                style={{
                  flex: 1, padding: "10px 0", borderRadius: 10, border: "none", fontWeight: 800, fontSize: 13,
                  backgroundColor: pickedImgs.length > 0 && note.trim() ? "#EA580C" : "#CBD5E1",
                  color: "#fff", cursor: pickedImgs.length > 0 && note.trim() ? "pointer" : "not-allowed",
                }}
              >
                提交补齐材料
              </button>
              <button type="button" onClick={() => setSheet(null)} style={{ width: 68, borderRadius: 10, border: "1px solid #CBD5E1", background: "#fff", color: "#64748B", fontSize: 12, fontWeight: 700, cursor: "pointer" }}>
                取消
              </button>
            </div>
          </div>
        )}

        {sheet === "void" && (
          <div style={{ backgroundColor: "#FFFFFF", borderRadius: 16, padding: 14, border: "1.5px solid #EF4444", display: "flex", flexDirection: "column", gap: 9 }}>
            <div style={{ fontSize: 13.5, fontWeight: 800, color: "#DC2626" }}>发起现场作废申请</div>
            <select
              value={voidReason}
              onChange={e => setVoidReason(e.target.value)}
              style={{ height: 34, borderRadius: 8, border: "1px solid #CBD5E1", padding: "0 8px", fontSize: 12 }}
            >
              {VOID_REASON_OPTIONS.map(r => <option key={r} value={r}>{r}</option>)}
            </select>
            <textarea
              value={voidDetail}
              onChange={e => setVoidDetail(e.target.value)}
              placeholder="补充现场无法处置的具体情况…"
              rows={2}
              style={{ width: "100%", boxSizing: "border-box", borderRadius: 8, border: "1px solid #CBD5E1", padding: 8, fontSize: 12 }}
            />
            <div style={{ display: "flex", gap: 8 }}>
              <button
                type="button"
                onClick={() => {
                  if (!meId) return
                  const full = voidDetail.trim() ? `${voidReason}：${voidDetail.trim()}` : voidReason
                  act.disposeVoidApply(cur.id, meId, full)
                  setSheet(null)
                  setToast("已提交作废申请，等待平台审核")
                }}
                style={{ flex: 1, padding: "9px 0", borderRadius: 10, border: "none", backgroundColor: "#DC2626", color: "#fff", fontSize: 12.5, fontWeight: 800, cursor: "pointer" }}
              >
                提交作废申请
              </button>
              <button type="button" onClick={() => setSheet(null)} style={{ width: 68, borderRadius: 10, border: "1px solid #CBD5E1", background: "#fff", color: "#64748B", fontSize: 12, fontWeight: 700, cursor: "pointer" }}>
                取消
              </button>
            </div>
          </div>
        )}

        {toast && (
          <div style={{ textAlign: "center", fontSize: 12, color: "#16A34A", fontWeight: 700, padding: "4px 0" }}>
            {toast}
          </div>
        )}
      </div>

      {/* 底部真机固定操作栏（按当前环节 + 原子权限精准呈现） */}
      {sheet === null && (
        <div style={{ padding: "10px 14px 14px", backgroundColor: "#FFFFFF", borderTop: "1px solid #EEF2F6", display: "flex", gap: 10, flexShrink: 0 }}>
          {cur.subStage === "DISPOSE_WAIT_CLAIM" && canDispose ? (
            <>
              <button
                type="button"
                onClick={() => meId && act.claimDispose(cur.id, meId)}
                style={{ flex: 1, height: 42, borderRadius: 12, border: "none", backgroundColor: "#5856D6", color: "#fff", fontSize: 14, fontWeight: 800, cursor: "pointer", boxShadow: "0 6px 16px rgba(88,86,214,0.28)" }}
              >
                认领并开始现场处置
              </button>
              {canVoid && (
                <button
                  type="button"
                  onClick={() => setSheet("void")}
                  style={{ width: 92, height: 42, borderRadius: 12, border: "none", backgroundColor: "#F1F5F9", color: "#475569", fontSize: 13, fontWeight: 700, cursor: "pointer" }}
                >
                  申请作废
                </button>
              )}
            </>
          ) : cur.subStage === "DISPOSE_DOING" && canDispose ? (
            <>
              <button
                type="button"
                onClick={() => setSheet("dispose")}
                style={{ flex: 1, height: 42, borderRadius: 12, border: "none", backgroundColor: "#5856D6", color: "#fff", fontSize: 14, fontWeight: 800, cursor: "pointer", boxShadow: "0 6px 16px rgba(88,86,214,0.28)" }}
              >
                现场处置反馈
              </button>
              {canVoid && (
                <button
                  type="button"
                  onClick={() => setSheet("void")}
                  style={{ width: 92, height: 42, borderRadius: 12, border: "none", backgroundColor: "#F1F5F9", color: "#475569", fontSize: 13, fontWeight: 700, cursor: "pointer" }}
                >
                  申请作废
                </button>
              )}
            </>
          ) : cur.subStage === "VERIFY_FIELD_CHECK" && canFieldReport ? (
            <button
              type="button"
              onClick={() => setSheet("field")}
              style={{ flex: 1, height: 42, borderRadius: 12, border: "none", backgroundColor: "#7C3AED", color: "#fff", fontSize: 14, fontWeight: 800, cursor: "pointer", boxShadow: "0 6px 16px rgba(124,58,237,0.28)" }}
            >
              📷 现场核查上报
            </button>
          ) : cur.subStage === "VERIFY_WAIT_SUPPLEMENT" && canSupplement ? (
            <button
              type="button"
              onClick={() => setSheet("supplement")}
              style={{ flex: 1, height: 42, borderRadius: 12, border: "none", backgroundColor: "#EA580C", color: "#fff", fontSize: 14, fontWeight: 800, cursor: "pointer" }}
            >
              补拍上传材料
            </button>
          ) : (
            <div style={{ width: "100%", textAlign: "center", fontSize: 12, color: "#94A3B8", padding: "6px 0" }}>
              ✓ {cur.status === "ENDED" ? "本事件已结案归档" : "当前环节等待平台或其他岗位处理"}
            </div>
          )}
        </div>
      )}
    </div>
  )
}

/* ═════════════════════ 主仿真壳组件 ═════════════════════ */
export default function GovernanceAppSimulator() {
  const { s, t, appMe, appRole, act } = useV20()
  const meId = appMe?.id

  const appMods = appRole?.appModules ?? ["app_home", "app_warn", "app_chat", "app_stats"]
  const isTaskOnly = appMods.length === 1 && appMods[0] === "app_task"
  const hasTaskAccess =
    appMods.includes("app_task") ||
    can(t, meId, "dispose:execute") ||
    can(t, meId, "verify:field_feedback") ||
    can(t, meId, "verify:supplement")
  const isFieldInspectorOnly = can(t, meId, "verify:field_feedback") && !can(t, meId, "dispose:execute")

  const defaultTab: TabKey = isTaskOnly ? "overview" : "home"
  const [tab, setTab] = useState<TabKey>(defaultTab)
  const [taskFilter, setTaskFilter] = useState<TaskFilter>("all")
  const [period, setPeriod] = useState<"day" | "week" | "month">("day")
  const [detailCaseId, setDetailCaseId] = useState<string | null>(null)
  const [copiedSummary, setCopiedSummary] = useState(false)

  // 预警页与 Chat 页状态
  const [warnMajor, setWarnMajor] = useState<string>("all")
  const [warnStatus, setWarnStatus] = useState<"all" | "active" | "done">("all")
  const [chatPrompt, setChatPrompt] = useState("")
  const [chatQuestions, setChatQuestions] = useState<string[]>(["生成一份事件报告"])
  const [reportModalOpen, setReportModalOpen] = useState(false)

  // 切换账号时自动对齐默认底栏 Tab
  useEffect(() => {
    setTab(isTaskOnly ? "overview" : "home")
    setDetailCaseId(null)
    setTaskFilter(isFieldInspectorOnly ? "verify" : "all")
  }, [s.currentTenantId, s.appAccountId, isTaskOnly, isFieldInspectorOnly])

  // Web 端点击「在治理 App 打开」时自动直达目标案件详情
  useEffect(() => {
    if (s.appFocusCaseId) {
      setDetailCaseId(s.appFocusCaseId)
      act.clearAppFocus()
    }
  }, [s.appFocusCaseId, act])

  /* ── 计算当前 App 账号相关的任务集合 ── */
  const myVisibleCases = useMemo(() => {
    return t.cases.filter(c => {
      if (c.mergedInto) return false
      if (isFieldInspectorOnly) {
        return c.subStage === "VERIFY_FIELD_CHECK" || c.fieldReturns.some(f => f.byId === meId)
      }
      return caseVisibleTo(t, meId, c) && c.status !== "PENDING_ACCEPT"
    })
  }, [t, meId, isFieldInspectorOnly])

  const todoDisposeList = useMemo(
    () => myVisibleCases.filter(c => c.subStage === "DISPOSE_WAIT_CLAIM" || c.subStage === "DISPOSE_DOING"),
    [myVisibleCases],
  )
  const todoVerifyList = useMemo(
    () => myVisibleCases.filter(c => c.status === "PENDING_VERIFY"),
    [myVisibleCases],
  )
  const closedList = useMemo(
    () => myVisibleCases.filter(c => c.status === "ENDED"),
    [myVisibleCases],
  )
  const returnedCount = useMemo(
    () => myVisibleCases.filter(c => c.returnedCount > 0 || c.subStage === "VERIFY_WAIT_SUPPLEMENT").length,
    [myVisibleCases],
  )
  const actionableCount = isFieldInspectorOnly
    ? myVisibleCases.filter(c => c.subStage === "VERIFY_FIELD_CHECK").length
    : todoDisposeList.length + myVisibleCases.filter(c => c.subStage === "VERIFY_WAIT_SUPPLEMENT").length

  const orgName = appMe ? accountOrgLabel(t, appMe.id) : t.meta.name
  const roleName = appRole?.name ?? "治理成员"

  // 若正处于详情视图，全屏展示真机详情页
  const detailCase = detailCaseId ? t.cases.find(x => x.id === detailCaseId) : undefined
  if (detailCase) {
    return (
      <div
        style={{
          width: "100%", maxWidth: 366, height: "100%", maxHeight: 792,
          borderRadius: 36, border: "6px solid #1E2430", backgroundColor: "#F6F7FB",
          boxShadow: "0 20px 50px rgba(15,23,42,0.22)", overflow: "hidden",
          display: "flex", flexDirection: "column", fontFamily: "'Noto Sans SC', system-ui, sans-serif",
        }}
      >
        <IosStatusBar
          userName={appMe?.name ?? "未登录"}
          roleName={roleName}
          onTapIdentity={() => { setDetailCaseId(null); setTab("mine") }}
        />
        <AppEventDetail c={detailCase} onBack={() => setDetailCaseId(null)} />
      </div>
    )
  }

  /* ── 渲染各子页面 ── */
  const renderOverview = () => {
    const mult = period === "day" ? 1 : period === "week" ? 4 : 12
    const assignedN = Math.max(actionableCount + 2, myVisibleCases.length) * mult
    const submittedN = Math.max(2, closedList.length + todoVerifyList.length) * mult
    const pendingN = actionableCount
    const retN = returnedCount

    return (
      <div
        style={{
          flex: 1, overflowY: "auto", padding: "10px 16px 8px",
          background: "linear-gradient(180deg, #E4EEFF 0%, #F4F6FB 42%, #F6F7FB 100%)",
          display: "flex", flexDirection: "column", gap: 12,
        }}
      >
        {/* SeeTime 品牌头 */}
        <div>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <span
                style={{
                  width: 24, height: 24, borderRadius: "50%",
                  background: "radial-gradient(circle at 30% 30%, #A5F3FC 0%, #818CF8 55%, #6366F1 100%)",
                  boxShadow: "0 3px 10px rgba(99,102,241,0.35)",
                }}
              />
              <span style={{ fontSize: 20, fontWeight: 900, color: "#111827", letterSpacing: "-0.02em" }}>SeeTime</span>
            </div>
            <span style={{ fontSize: 12, color: "#64748B", fontWeight: 600 }}>12月2日 · 周三</span>
          </div>
          <div style={{ fontSize: 12, color: "#64748B", marginTop: 4 }}>
            {orgName} / {roleName}
          </div>
        </div>

        {/* 真机紫色「事件处理」入口卡 */}
        <div
          onClick={() => { setTab("task"); setTaskFilter(isFieldInspectorOnly ? "verify" : "dispose") }}
          style={{
            padding: "14px 16px", borderRadius: 18, cursor: "pointer",
            background: "linear-gradient(90deg, #EBE9FE 0%, #EEF2FF 100%)",
            border: "1px solid rgba(99,102,241,0.16)",
            display: "flex", alignItems: "center", gap: 12,
            boxShadow: "0 4px 14px rgba(99,102,241,0.08)",
          }}
        >
          <div style={{ width: 38, height: 38, borderRadius: 12, backgroundColor: "#FFFFFF", display: "grid", placeItems: "center", color: "#5856D6", fontSize: 18, fontWeight: 800 }}>
            📋
          </div>
          <div style={{ flex: 1 }}>
            <div style={{ fontSize: 15, fontWeight: 800, color: "#111827" }}>
              {isFieldInspectorOnly ? "外场核查任务" : "事件处理"}
            </div>
            <div style={{ fontSize: 11.5, color: "#64748B", marginTop: 2 }}>
              待处理 {pendingN} 件 · 退回 {retN} 件
            </div>
          </div>
          <div style={{ textAlign: "right", marginRight: 2 }}>
            <div style={{ fontSize: 20, fontWeight: 900, color: "#111827", lineHeight: 1 }}>{pendingN}</div>
            <div style={{ fontSize: 10, color: "#64748B", marginTop: 2 }}>{isFieldInspectorOnly ? "待上报" : "待处置"}</div>
          </div>
          <span style={{ color: "#94A3B8", fontSize: 16 }}>›</span>
        </div>

        {/* 我的处理概览白卡 */}
        <div style={{ backgroundColor: "#FFFFFF", borderRadius: 20, padding: 15, boxShadow: "0 4px 18px rgba(15,23,42,0.04)" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
            <span style={{ fontSize: 15, fontWeight: 800, color: "#111827" }}>我的处理概览</span>
            <span onClick={() => setTab("task")} style={{ fontSize: 11, color: "#94A3B8", cursor: "pointer" }}>点击查看任务 ›</span>
          </div>

          {/* 今日 / 本周 / 本月 */}
          <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", padding: 3, borderRadius: 12, backgroundColor: "#F3F4F8", marginBottom: 12 }}>
            {([
              { k: "day", label: "今日" },
              { k: "week", label: "本周" },
              { k: "month", label: "本月" },
            ] as const).map(p => {
              const on = period === p.k
              return (
                <button
                  key={p.k}
                  type="button"
                  onClick={() => setPeriod(p.k)}
                  style={{
                    padding: "6px 0", borderRadius: 9, border: "none", fontSize: 12.5, fontWeight: on ? 800 : 600, cursor: "pointer",
                    backgroundColor: on ? "#FFFFFF" : "transparent",
                    color: on ? "#111827" : "#64748B",
                    boxShadow: on ? "0 2px 6px rgba(15,23,42,0.06)" : "none",
                  }}
                >
                  {p.label}
                </button>
              )
            })}
          </div>

          {/* 四宫格浅色指标卡 */}
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
            <div style={{ padding: 12, borderRadius: 14, backgroundColor: "#F4F5F9" }}>
              <div style={{ fontSize: 11.5, color: "#64748B" }}>本期分配</div>
              <div style={{ fontSize: 22, fontWeight: 900, color: "#111827", margin: "6px 0 4px" }}>{assignedN}</div>
              <div style={{ fontSize: 10.5, color: "#94A3B8" }}>派发给我</div>
            </div>
            <div style={{ padding: 12, borderRadius: 14, backgroundColor: "#EAF8F0" }}>
              <div style={{ fontSize: 11.5, color: "#475569" }}>{isFieldInspectorOnly ? "已核查上报" : "已处置"}</div>
              <div style={{ fontSize: 22, fontWeight: 900, color: "#111827", margin: "6px 0 4px" }}>{submittedN}</div>
              <div style={{ fontSize: 10.5, color: "#64748B" }}>已交平台核查</div>
            </div>
            <div style={{ padding: 12, borderRadius: 14, backgroundColor: "#EEF0FF" }}>
              <div style={{ fontSize: 11.5, color: "#475569" }}>{isFieldInspectorOnly ? "待核查上报" : "待处置"}</div>
              <div style={{ fontSize: 22, fontWeight: 900, color: "#111827", margin: "6px 0 4px" }}>{pendingN}</div>
              <div style={{ fontSize: 10.5, color: "#64748B" }}>需要现场处理</div>
            </div>
            <div style={{ padding: 12, borderRadius: 14, backgroundColor: "#FFF1E8" }}>
              <div style={{ fontSize: 11.5, color: "#475569" }}>退回待补充</div>
              <div style={{ fontSize: 22, fontWeight: 900, color: "#111827", margin: "6px 0 4px" }}>{retN}</div>
              <div style={{ fontSize: 10.5, color: "#64748B" }}>平台要求重做</div>
            </div>
          </div>

          {/* ✦ 本期工作小结 */}
          <div style={{ marginTop: 12, padding: 12, borderRadius: 14, backgroundColor: "#F5F3FF", border: "1px solid #EDE9FE" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <span style={{ fontSize: 12, fontWeight: 800, color: "#4F46E5" }}>✦ 本期工作小结</span>
              <button
                type="button"
                onClick={() => { setCopiedSummary(true); window.setTimeout(() => setCopiedSummary(false), 1800) }}
                style={{ border: "none", backgroundColor: "#FFFFFF", color: "#4F46E5", borderRadius: 999, padding: "3px 10px", fontSize: 10.5, fontWeight: 700, cursor: "pointer" }}
              >
                {copiedSummary ? "已复制 ✓" : "复制总结"}
              </button>
            </div>
            <div style={{ fontSize: 12.5, color: "#1E293B", marginTop: 6, fontWeight: 600 }}>
              本期分配 <span style={{ color: "#4F46E5" }}>{assignedN}</span> 件，已提交 <span style={{ color: "#4F46E5" }}>{submittedN}</span> 件。
            </div>
            <div style={{ fontSize: 10.5, color: "#94A3B8", marginTop: 4 }}>
              基于当前周期任务数据生成，可直接用于工作总结
            </div>
          </div>
        </div>
      </div>
    )
  }

  const renderTaskList = () => {
    const list =
      taskFilter === "dispose" ? todoDisposeList :
      taskFilter === "verify" ? todoVerifyList :
      taskFilter === "closed" ? closedList :
      myVisibleCases

    return (
      <div style={{ flex: 1, display: "flex", flexDirection: "column", backgroundColor: "#F6F7FB", overflow: "hidden", minHeight: 0 }}>
        <div style={{ padding: "8px 16px 0", backgroundColor: "#F6F7FB", flexShrink: 0 }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
            <span style={{ fontSize: 20, fontWeight: 900, color: "#111827" }}>任务</span>
            {!isTaskOnly && (
              <button
                type="button"
                onClick={() => setTab("home")}
                style={{ border: "none", background: "#EEF2FF", color: "#4F46E5", borderRadius: 999, padding: "3px 10px", fontSize: 11, fontWeight: 700, cursor: "pointer" }}
              >
                ← 返回态势首页
              </button>
            )}
          </div>

          {/* 4 栏下划线 Tab：全部 | 待处置 | 待核查 | 已结案 */}
          <div style={{ display: "flex", justifyContent: "space-between", marginTop: 10, borderBottom: "1px solid #E2E8F0" }}>
            {([
              { k: "all", label: "全部", badge: 0 },
              { k: "dispose", label: "待处置", badge: todoDisposeList.length },
              { k: "verify", label: "待核查", badge: todoVerifyList.length },
              { k: "closed", label: "已结案", badge: 0 },
            ] as const).map(tb => {
              const on = taskFilter === tb.k
              return (
                <button
                  key={tb.k}
                  type="button"
                  onClick={() => setTaskFilter(tb.k)}
                  style={{
                    border: "none", background: "transparent", padding: "8px 4px 9px", cursor: "pointer",
                    fontSize: 13, fontWeight: on ? 800 : 600, color: on ? "#111827" : "#64748B",
                    borderBottom: on ? "2.5px solid #5856D6" : "2.5px solid transparent",
                    display: "inline-flex", alignItems: "center", gap: 4,
                  }}
                >
                  <span>{tb.label}</span>
                  {tb.badge > 0 && (
                    <span style={{ padding: "0 5px", borderRadius: 999, fontSize: 10, fontWeight: 800, backgroundColor: on ? "#5856D6" : "#EA580C", color: "#fff" }}>
                      {tb.badge}
                    </span>
                  )}
                </button>
              )
            })}
          </div>

          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "9px 0 6px", fontSize: 11.5, color: "#64748B" }}>
            <span>共 {list.length} 项任务</span>
            <span>点击卡片进入现场处理 ›</span>
          </div>
        </div>

        {/* 任务卡片流 */}
        <div style={{ flex: 1, overflowY: "auto", padding: "4px 16px 12px", display: "flex", flexDirection: "column", gap: 10 }}>
          {list.length === 0 ? (
            <div style={{ textAlign: "center", padding: "42px 12px", fontSize: 12.5, color: "#94A3B8" }}>
              当前分类下暂无任务
            </div>
          ) : (
            list.map(c => {
              const b = appBadgeOf(c)
              const thumb = c.sources[0]?.imgs[0] ?? eventImage(c.type.minor)
              return (
                <div
                  key={c.id}
                  onClick={() => setDetailCaseId(c.id)}
                  style={{
                    backgroundColor: "#FFFFFF", borderRadius: 16, padding: 12, cursor: "pointer",
                    boxShadow: "0 2px 10px rgba(15,23,42,0.04)", border: "1px solid #F1F5F9",
                  }}
                >
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
                    <span style={{ fontSize: 11.5, color: "#94A3B8", fontFamily: "JetBrains Mono, monospace" }}>{c.id}</span>
                    <span style={{ fontSize: 10.5, fontWeight: 700, padding: "2px 8px", borderRadius: 6, color: b.fg, backgroundColor: b.bg }}>
                      {b.label}
                    </span>
                  </div>
                  <div style={{ display: "flex", gap: 11, alignItems: "center" }}>
                    <img src={assetUrl(thumb)} alt="" onError={handleImgError} style={{ width: 64, height: 64, borderRadius: 12, objectFit: "cover", flexShrink: 0 }} />
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontSize: 15, fontWeight: 800, color: "#111827" }}>{c.type.minor}</div>
                      <div style={{ fontSize: 11.5, color: "#64748B", marginTop: 4, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                        📍 {c.locationDesc}
                      </div>
                      <div style={{ fontSize: 11, color: "#94A3B8", marginTop: 3 }}>
                        派发 {fmtTime(c.createdAt)}
                      </div>
                    </div>
                  </div>
                </div>
              )
            })
          )}
        </div>
      </div>
    )
  }

  /* ── 5 Tab 态势首页（含复合角色「事件处理」快捷入口卡！） ── */
  const renderSituationalHome = () => {
    const activeCases = t.cases.filter(c => !c.mergedInto && c.status !== "ENDED")
    const countsByMinor: Record<string, number> = {}
    for (const c of activeCases) countsByMinor[c.type.minor] = (countsByMinor[c.type.minor] ?? 0) + 1
    const topMinors = Object.entries(countsByMinor).sort((a, b) => b[1] - a[1]).slice(0, 3)

    return (
      <div
        style={{
          flex: 1, overflowY: "auto", padding: "8px 16px 12px",
          background: "linear-gradient(180deg, #E2F1FF 0%, #EFF6FF 32%, #F6F7FB 65%)",
          display: "flex", flexDirection: "column", gap: 12,
        }}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start" }}>
          <div>
            <div style={{ fontSize: 19, fontWeight: 900, fontStyle: "italic", color: "#0F172A" }}>
              SeeTime<span style={{ color: "#4F6BFF", fontStyle: "normal" }}>✦</span>
            </div>
            <div style={{ fontSize: 10.5, color: "#64748B" }}>已接入 {t.meta.id === "dc" ? 808 : 216} 个感知网络节点</div>
          </div>
          <button
            type="button"
            onClick={() => setTab("chat")}
            style={{ border: "none", background: "rgba(255,255,255,0.75)", borderRadius: 999, padding: "4px 10px", fontSize: 11, fontWeight: 700, color: "#334155", cursor: "pointer" }}
          >
            AI 日报 ›
          </button>
        </div>

        {/* 态势呼吸光球 */}
        <div style={{ display: "grid", placeItems: "center", padding: "6px 0" }}>
          <div
            onClick={() => setTab("chat")}
            style={{
              width: 64, height: 64, borderRadius: "50%", cursor: "pointer",
              background: "radial-gradient(circle at 32% 28%, #FFFFFF 0%, #7DD3FC 35%, #818CF8 72%, #6366F1 100%)",
              boxShadow: "0 10px 28px rgba(99,102,241,0.32), inset 0 2px 8px rgba(255,255,255,0.8)",
            }}
          />
        </div>

        {/* 复合角色（如街道负责人陈静 / 片区主管程敏）专属任务直达入口！ */}
        {hasTaskAccess && (
          <div
            onClick={() => setTab("task")}
            style={{
              padding: "11px 14px", borderRadius: 16, cursor: "pointer",
              background: "linear-gradient(90deg, #EBE9FE 0%, #EEF2FF 100%)",
              border: "1px solid rgba(88,86,214,0.22)",
              display: "flex", alignItems: "center", justifyContent: "space-between",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: 9 }}>
              <span style={{ fontSize: 16 }}>📋</span>
              <div>
                <div style={{ fontSize: 13, fontWeight: 800, color: "#111827" }}>本辖区事件处理（兼处置权限）</div>
                <div style={{ fontSize: 10.5, color: "#64748B" }}>待处理 {actionableCount} 件 · 点击进入现场任务列表</div>
              </div>
            </div>
            <span style={{ fontSize: 14, fontWeight: 800, color: "#5856D6" }}>办理 ›</span>
          </div>
        )}

        {/* 当前治理态势白卡（还原真机图 10） */}
        <div style={{ backgroundColor: "#FFFFFF", borderRadius: 20, padding: 14, boxShadow: "0 4px 18px rgba(15,23,42,0.04)" }}>
          <div style={{ fontSize: 13, fontWeight: 700, color: "#1E293B", marginBottom: 10 }}>
            近1小时持续事件数略有减少，整体态势趋于缓和。
          </div>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
            <span style={{ fontSize: 14, fontWeight: 800, color: "#111827" }}>当前治理态势</span>
            <span style={{ fontSize: 10.5, color: "#94A3B8" }}>更新于 11:31</span>
          </div>

          <div style={{ backgroundColor: "#F4F7FB", borderRadius: 14, padding: 12 }}>
            <div style={{ fontSize: 10.5, color: "#64748B" }}>AI判断</div>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginTop: 3 }}>
              <span style={{ fontSize: 16, fontWeight: 900, color: "#111827" }}>
                治理压力 · <span style={{ color: "#22C55E" }}>偏低</span>
              </span>
              <div style={{ display: "flex", gap: 3 }}>
                {[1, 2, 3, 4, 5].map(i => (
                  <span key={i} style={{ width: 18, height: 6, borderRadius: 3, backgroundColor: i <= 2 ? "#4ADE80" : "#E2E8F0", transform: "skewX(-18deg)" }} />
                ))}
              </div>
            </div>

            <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
              <span style={{ padding: "4px 10px", borderRadius: 8, backgroundColor: "#FFFFFF", fontSize: 11.5, fontWeight: 700, color: "#1E293B" }}>
                发生中 <b>{activeCases.length}起</b>
              </span>
              <span style={{ padding: "4px 10px", borderRadius: 8, backgroundColor: "#FFFFFF", fontSize: 11.5, fontWeight: 700, color: "#1E293B" }}>
                近24小时 <b>302起</b>
              </span>
            </div>

            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: 12, marginBottom: 8 }}>
              <span style={{ fontSize: 12, fontWeight: 700, color: "#334155" }}>发生中事件分类概览</span>
              <span onClick={() => setTab("warn")} style={{ fontSize: 11, color: "#64748B", cursor: "pointer" }}>全部 →</span>
            </div>

            <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 8 }}>
              {(topMinors.length > 0 ? topMinors : [["生活垃圾", 4], ["垃圾满溢", 3], ["店外经营", 2]]).map(([name, cnt], idx) => {
                const bgs = ["#E0F7F6", "#EAEFFE", "#FFF1E6"]
                return (
                  <div key={String(name)} style={{ padding: "9px 10px", borderRadius: 12, backgroundColor: bgs[idx % 3] }}>
                    <div style={{ fontSize: 11, color: "#334155", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{name}</div>
                    <div style={{ fontSize: 18, fontWeight: 900, color: "#111827", marginTop: 4 }}>
                      {cnt}<span style={{ fontSize: 10.5, fontWeight: 600 }}>起</span>
                    </div>
                  </div>
                )
              })}
            </div>
          </div>
        </div>

        {/* 最新事件列表 */}
        <div>
          <div style={{ fontSize: 14, fontWeight: 800, color: "#111827", marginBottom: 8 }}>最新事件列表</div>
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            {activeCases.slice(0, 4).map(c => (
              <div
                key={c.id}
                onClick={() => setDetailCaseId(c.id)}
                style={{ backgroundColor: "#FFFFFF", borderRadius: 14, padding: 10, display: "flex", gap: 10, alignItems: "center", cursor: "pointer" }}
              >
                <img src={assetUrl(c.sources[0]?.imgs[0] ?? eventImage(c.type.minor))} alt="" onError={handleImgError} style={{ width: 64, height: 52, borderRadius: 10, objectFit: "cover", flexShrink: 0 }} />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: 13.5, fontWeight: 800, color: "#111827" }}>{c.type.minor}</div>
                  <span style={{ display: "inline-block", marginTop: 2, fontSize: 10, padding: "1px 6px", borderRadius: 4, backgroundColor: "#EEF2FF", color: "#4F46E5", fontWeight: 700 }}>
                    {c.type.major}
                  </span>
                  <div style={{ fontSize: 10.5, color: "#94A3B8", marginTop: 3 }}>
                    🕒 事件发生：{fmtTime(c.createdAt)}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    )
  }

  /* ── 5 Tab 预警中心 ── */
  const renderWarnCenter = () => {
    const majors = Array.from(new Set(t.stds.map(x => x.major)))
    const rows = t.cases.filter(c => {
      if (c.mergedInto) return false
      if (warnMajor !== "all" && c.type.major !== warnMajor) return false
      if (warnStatus === "active" && c.status === "ENDED") return false
      if (warnStatus === "done" && c.status !== "ENDED") return false
      return true
    })

    return (
      <div style={{ flex: 1, display: "flex", flexDirection: "column", backgroundColor: "#F6F7FB", overflow: "hidden", minHeight: 0 }}>
        <div style={{ padding: "8px 16px 6px", flexShrink: 0 }}>
          <div style={{ fontSize: 18, fontWeight: 900, color: "#111827", marginBottom: 8 }}>预警中心</div>
          <div style={{ display: "flex", gap: 12, overflowX: "auto", borderBottom: "1px solid #E2E8F0", paddingBottom: 6 }}>
            {["all", ...majors].map(mj => {
              const on = warnMajor === mj
              return (
                <button
                  key={mj}
                  type="button"
                  onClick={() => setWarnMajor(mj)}
                  style={{
                    border: "none", background: "transparent", fontSize: 12.5, fontWeight: on ? 800 : 600,
                    color: on ? "#4F46E5" : "#64748B", cursor: "pointer", whiteSpace: "nowrap", padding: 0,
                  }}
                >
                  {mj === "all" ? "全部大类" : mj}
                </button>
              )
            })}
          </div>
          <div style={{ display: "flex", gap: 6, marginTop: 8 }}>
            {([
              { k: "all", label: "全部" },
              { k: "active", label: "发生中" },
              { k: "done", label: "已消散" },
            ] as const).map(st => {
              const on = warnStatus === st.k
              return (
                <button
                  key={st.k}
                  type="button"
                  onClick={() => setWarnStatus(st.k)}
                  style={{
                    border: "none", borderRadius: 999, padding: "3px 11px", fontSize: 11, fontWeight: 700, cursor: "pointer",
                    backgroundColor: on ? "#4F46E5" : "#E2E8F0", color: on ? "#fff" : "#475569",
                  }}
                >
                  {st.label}
                </button>
              )
            })}
          </div>
        </div>

        <div style={{ flex: 1, overflowY: "auto", padding: "6px 16px 12px", display: "flex", flexDirection: "column", gap: 9 }}>
          {rows.map(c => {
            const active = c.status !== "ENDED"
            return (
              <div
                key={c.id}
                onClick={() => setDetailCaseId(c.id)}
                style={{ backgroundColor: "#FFFFFF", borderRadius: 14, padding: 10, display: "flex", gap: 10, cursor: "pointer", position: "relative" }}
              >
                <div style={{ position: "relative", width: 76, height: 58, borderRadius: 10, overflow: "hidden", flexShrink: 0 }}>
                  <img src={assetUrl(c.sources[0]?.imgs[0] ?? eventImage(c.type.minor))} alt="" onError={handleImgError} style={{ width: "100%", height: "100%", objectFit: "cover" }} />
                  <span style={{ position: "absolute", top: 4, left: 4, fontSize: 9, fontWeight: 800, padding: "1px 5px", borderRadius: 4, backgroundColor: active ? "#EF4444" : "#64748B", color: "#fff" }}>
                    {active ? "发生中" : "已消散"}
                  </span>
                </div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: 13.5, fontWeight: 800, color: "#111827" }}>{c.type.minor}</div>
                  <div style={{ fontSize: 11, color: "#64748B", marginTop: 2, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                    📍 {c.locationDesc}
                  </div>
                  <div style={{ fontSize: 10.5, color: "#94A3B8", marginTop: 3 }}>
                    {spatialTierOf(t.meta) === "flat" ? (c.camera || c.source) : c.spatialUnit} · {fmtTime(c.createdAt)}
                  </div>
                </div>
              </div>
            )
          })}
        </div>
      </div>
    )
  }

  /* ── 5 Tab Chat✦（还原真机图 9：SeeTime✦ 事件日报生成，随三档空间底座动态适配） ── */
  const renderChat = () => {
    const areaTitle = t.meta.rootArea
    const appTier = spatialTierOf(t.meta)
    const appUnitTerm = t.meta.unitTerm ?? "街道"
    return (
      <div style={{ flex: 1, display: "flex", flexDirection: "column", backgroundColor: "#F6F7FB", overflow: "hidden", minHeight: 0 }}>
        <div style={{ height: 40, padding: "0 14px", display: "flex", alignItems: "center", justifyContent: "space-between", borderBottom: "1px solid #EEF2F6" }}>
          <span style={{ fontSize: 16, fontWeight: 900, fontStyle: "italic", color: "#111827" }}>
            SeeTime<span style={{ color: "#4F6BFF", fontStyle: "normal" }}>✦</span>
          </span>
          <span style={{ fontSize: 11, padding: "3px 10px", borderRadius: 999, backgroundColor: "#EEF2FF", color: "#4F46E5", fontWeight: 700 }}>
            选择成稿
          </span>
        </div>

        <div style={{ flex: 1, overflowY: "auto", padding: "10px 14px", display: "flex", flexDirection: "column", gap: 10 }}>
          {chatQuestions.map((qText, idx) => (
            <div key={idx} style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              <div style={{ alignSelf: "flex-end", backgroundColor: "#4F6BFF", color: "#fff", padding: "8px 14px", borderRadius: "16px 16px 4px 16px", fontSize: 12.5, fontWeight: 700 }}>
                {qText}
              </div>
              <div style={{ fontSize: 11, color: "#64748B" }}>✦ 分析结束（用时 12 秒）</div>
              <div style={{ backgroundColor: "#EEF1F8", borderRadius: 14, padding: 12, fontSize: 12, color: "#1E293B", lineHeight: 1.65 }}>
                {qText.includes("报告") ? (
                  appTier === "flat" ? (
                    <>
                      <div>已生成<b>{areaTitle}今日治理事件日报</b>（全景区无片区/无网格模式）：</div>
                      <div style={{ marginTop: 4 }}><b>整体情况：</b>全天 AI 发现问题 <b>64</b> 起，闭环率 <b>93.8%</b>。</div>
                      <div style={{ marginTop: 4 }}><b>问题结构：</b><b>垃圾满溢、店外经营</b> 为主要高发项（占 74.2%）。</div>
                      <div style={{ marginTop: 4 }}><b>高发对象：</b>高频告警相机以 <b>祇园寺入口-01</b>（19起）、<b>化城广场东侧-02</b>（15起）居首；承接负荷集中于 <b>环卫保洁部</b> 与 <b>旅游秩序部</b>。</div>
                    </>
                  ) : appTier === "subarea" ? (
                    <>
                      <div>已生成<b>{areaTitle}今日治理事件日报</b>（行政{appUnitTerm}+采集相机模式）：</div>
                      <div style={{ marginTop: 4 }}><b>整体情况：</b>全天 AI 发现问题 <b>138</b> 起，较前一日下降 <b>5.2%</b>。</div>
                      <div style={{ marginTop: 4 }}><b>高发对象：</b>{appUnitTerm}以 <b>秣陵{appUnitTerm}</b>（58起）、<b>东山{appUnitTerm}</b>（50起）居首；高频告警相机以 <b>双龙大道-北-08</b>（24起）、<b>金箔路-南-03</b>（19起）最高。</div>
                    </>
                  ) : (
                    <>
                      <div>已生成<b>{areaTitle}今日治理事件日报</b>，覆盖全量问题类型：</div>
                      <div style={{ marginTop: 4 }}><b>整体情况：</b>全天 AI 发现问题 <b>302</b> 起，较前一日下降 <b>7.0%</b>。</div>
                      <div style={{ marginTop: 4 }}><b>问题结构：</b><b>垃圾满溢 / 生活垃圾</b> 为主要高发项（占 68.5%），其次为店外经营与违停占道。</div>
                      <div style={{ marginTop: 4 }}><b>高发对象：</b>街道以 <b>安定门街道</b> 居首；街巷以 <b>崇文门东大街</b> 最高；网格以 <b>永外-01网格</b> 最高。</div>
                    </>
                  )
                ) : (appTier !== "grid" && /网格|街巷/.test(qText)) || (appTier === "flat" && /街道|片区/.test(qText)) ? (
                  <div>
                    {appTier === "flat"
                      ? `当前景区未划分地理片区与责任网格，已按「高频告警相机 + 职能部门」统计：祇园寺入口-01 相机（19起）最高，在途 ${t.cases.filter(x => x.status !== "ENDED" && !x.mergedInto).length} 件由环卫保洁部等部门跟进中。`
                      : `当前租户未接入网格与街巷图层（最小粒度至${appUnitTerm}），已按「${appUnitTerm} + 采集相机」汇总：秣陵${appUnitTerm}与双龙大道-北-08 相机居首。`}
                  </div>
                ) : (
                  <div>已检索「{qText}」实时台账：当前范围内在途 {t.cases.filter(x => x.status !== "ENDED" && !x.mergedInto).length} 件，整体处置及时率 96.4%，无重大积压风险。</div>
                )}
              </div>
              {qText.includes("报告") && (
                <div
                  onClick={() => setReportModalOpen(true)}
                  style={{ backgroundColor: "#FFFFFF", borderRadius: 12, padding: "10px 12px", display: "flex", alignItems: "center", gap: 10, cursor: "pointer", border: "1px solid #E2E8F0" }}
                >
                  <div style={{ width: 34, height: 34, borderRadius: 8, backgroundColor: "#3B82F6", color: "#fff", fontSize: 9.5, fontWeight: 900, display: "grid", placeItems: "center" }}>HTML</div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 12, fontWeight: 700, color: "#111827", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                      {areaTitle}2026年12月2日治理日报.html
                    </div>
                    <div style={{ fontSize: 10.5, color: "#94A3B8" }}>19 KB · 点击预览成稿</div>
                  </div>
                  <span style={{ fontSize: 12, fontWeight: 700, color: "#3B82F6" }}>查看</span>
                </div>
              )}
            </div>
          ))}
        </div>

        {/* 底部提问输入栏 */}
        <div style={{ padding: "8px 12px", backgroundColor: "#FFFFFF", borderTop: "1px solid #EEF2F6", display: "flex", gap: 8, alignItems: "center" }}>
          <input
            value={chatPrompt}
            onChange={e => setChatPrompt(e.target.value)}
            onKeyDown={e => {
              if (e.key === "Enter" && chatPrompt.trim()) {
                setChatQuestions(prev => [...prev, chatPrompt.trim()])
                setChatPrompt("")
              }
            }}
            placeholder="询问辖区态势或输入指令…"
            style={{ flex: 1, height: 34, borderRadius: 999, border: "1px solid #E2E8F0", padding: "0 12px", fontSize: 12, outline: "none", backgroundColor: "#F8FAFC" }}
          />
          <button
            type="button"
            onClick={() => {
              const q = chatPrompt.trim() || "查询高发问题片区排行"
              setChatQuestions(prev => [...prev, q])
              setChatPrompt("")
            }}
            style={{ width: 32, height: 32, borderRadius: "50%", border: "none", backgroundColor: "#4F6BFF", color: "#fff", fontWeight: 800, cursor: "pointer" }}
          >
            ↑
          </button>
        </div>

        {reportModalOpen && (
          <div onClick={() => setReportModalOpen(false)} style={{ position: "absolute", inset: 0, backgroundColor: "rgba(15,23,42,0.55)", zIndex: 30, display: "grid", placeItems: "center", padding: 18 }}>
            <div onClick={e => e.stopPropagation()} style={{ backgroundColor: "#fff", borderRadius: 16, padding: 16, width: "100%" }}>
              <div style={{ fontSize: 14, fontWeight: 800, color: "#111827" }}>{areaTitle}智能治理日报</div>
              <div style={{ fontSize: 11.5, color: "#475569", lineHeight: 1.7, marginTop: 8 }}>
                {appTier === "flat" ? (
                  <>
                    1. 全景区自动巡检 64 起，闭环率 93.8%（未划分地理片区与网格）；<br />
                    2. 高频告警探头：祇园寺入口-01（19起）、化城广场东侧-02（15起）；<br />
                    3. 建议明日 10:00-15:00 游览高峰由环卫保洁部与旅游秩序部驻点巡查。
                  </>
                ) : appTier === "subarea" ? (
                  <>
                    1. 全区自动巡检 138 起，闭环率 95.1%（最小粒度至{appUnitTerm}）；<br />
                    2. 高发{appUnitTerm}为秣陵{appUnitTerm}、东山{appUnitTerm}，高频相机为双龙大道-北-08；<br />
                    3. 建议明日早晚高峰针对高频相机点位加密清运巡查。
                  </>
                ) : (
                  <>
                    1. 全域自动巡检 302 起，闭环率 96.4%；<br />
                    2. Agent 坐席认领平均响应 4.2 分钟，超时自动回收重分 0 积压；<br />
                    3. 建议明日 16:00-19:00 加密重点街巷与责任网格垃圾清运频次。
                  </>
                )}
              </div>
              <button type="button" onClick={() => setReportModalOpen(false)} style={{ marginTop: 12, width: "100%", padding: "8px 0", borderRadius: 8, border: "none", backgroundColor: "#4F6BFF", color: "#fff", fontWeight: 700, cursor: "pointer" }}>
                关闭预览
              </button>
            </div>
          </div>
        )}
      </div>
    )
  }

  /* ── 5 Tab 统计（还原真机图 8：运行看板 · AI看板解读 · Top5 · 24h风险趋势） ── */
  const renderStats = () => {
    const top5 = [
      { name: t.stds[1]?.minor ?? "生活垃圾", count: 157, pct: 92, color: "#6366F1", badgeBg: "#EF4444" },
      { name: t.stds[0]?.minor ?? "垃圾满溢", count: 57, pct: 42, color: "#3B82F6", badgeBg: "#F97316" },
      { name: t.stds[3]?.minor ?? "废弃家具设备", count: 24, pct: 22, color: "#22C55E", badgeBg: "#F59E0B" },
      { name: t.stds[6]?.minor ?? "共享单车占道", count: 19, pct: 16, color: "#FACC15", badgeBg: "#94A3B8" },
      { name: t.stds[4]?.minor ?? "店外经营", count: 14, pct: 12, color: "#C084FC", badgeBg: "#94A3B8" },
    ]
    return (
      <div style={{ flex: 1, overflowY: "auto", padding: "10px 16px 12px", backgroundColor: "#F6F7FB", display: "flex", flexDirection: "column", gap: 12 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
          <span style={{ fontSize: 18, fontWeight: 900, color: "#111827" }}>运行看板</span>
          <span style={{ fontSize: 12, fontWeight: 800, color: "#111827", backgroundColor: "#FEF08A", padding: "1px 7px", borderRadius: 4 }}>近24小时</span>
        </div>

        {/* AI 看板解读橙框卡 */}
        <div style={{ position: "relative", padding: "16px 12px 12px", borderRadius: 14, backgroundColor: "#FFFFFF", border: "1px solid #FED7AA", marginTop: 4 }}>
          <span style={{ position: "absolute", top: -9, left: 12, backgroundColor: "#FB923C", color: "#fff", fontSize: 10, fontWeight: 800, padding: "2px 8px", borderRadius: 6 }}>
            AI看板解读
          </span>
          <div style={{ fontSize: 12, color: "#1E293B", lineHeight: 1.6, fontWeight: 600 }}>
            基于当前统计数据，AI解读：近24小时事件主要集中在
            <span style={{ color: "#4F46E5" }}>{top5[0].name}</span>事件上；在
            <span style={{ color: "#4F46E5" }}>17-20点</span>为高发处置时段。
          </div>
        </div>

        {/* 三色 KPI 卡 */}
        <div style={{ display: "grid", gridTemplateColumns: "1.2fr 0.9fr 0.9fr", gap: 8 }}>
          <div style={{ padding: "10px 10px", borderRadius: 14, background: "linear-gradient(135deg, #FEF3C7 0%, #FDE68A 100%)" }}>
            <div style={{ fontSize: 10.5, color: "#78350F" }}>近24h发生</div>
            <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", marginTop: 8 }}>
              <span style={{ fontSize: 20, fontWeight: 900, color: "#111827" }}>302<small style={{ fontSize: 10 }}>起</small></span>
              <span style={{ fontSize: 9.5, color: "#92400E" }}>-7% ↘</span>
            </div>
          </div>
          <div style={{ padding: "10px 10px", borderRadius: 14, backgroundColor: "#E8F1FF" }}>
            <div style={{ fontSize: 10.5, color: "#1E3A8A" }}>发生中</div>
            <div style={{ fontSize: 20, fontWeight: 900, color: "#111827", marginTop: 8 }}>72<small style={{ fontSize: 10 }}>起</small></div>
          </div>
          <div style={{ padding: "10px 10px", borderRadius: 14, backgroundColor: "#E3F9E9" }}>
            <div style={{ fontSize: 10.5, color: "#14532D" }}>已消散</div>
            <div style={{ fontSize: 20, fontWeight: 900, color: "#111827", marginTop: 8 }}>230<small style={{ fontSize: 10 }}>起</small></div>
          </div>
        </div>

        {/* 事件发生 Top5 */}
        <div style={{ backgroundColor: "#FFFFFF", borderRadius: 16, padding: 14 }}>
          <div style={{ fontSize: 14, fontWeight: 800, color: "#111827", marginBottom: 10 }}>事件发生Top5</div>
          <div style={{ display: "flex", flexDirection: "column", gap: 9 }}>
            {top5.map((r, i) => (
              <div key={r.name} style={{ display: "grid", gridTemplateColumns: "22px 84px 1fr 32px", alignItems: "center", gap: 8, fontSize: 12 }}>
                <span style={{ width: 18, height: 18, borderRadius: "50%", backgroundColor: r.badgeBg, color: "#fff", fontSize: 10, fontWeight: 800, display: "grid", placeItems: "center" }}>
                  {i + 1}
                </span>
                <span style={{ color: "#1E293B", fontWeight: 600, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{r.name}</span>
                <div style={{ height: 6, borderRadius: 999, backgroundColor: "#F1F5F9", overflow: "hidden" }}>
                  <div style={{ width: `${r.pct}%`, height: "100%", borderRadius: 999, backgroundColor: r.color }} />
                </div>
                <span style={{ textAlign: "right", fontStyle: "italic", fontWeight: 700, color: "#334155" }}>{r.count}</span>
              </div>
            ))}
          </div>
        </div>

        {/* 24小时内风险趋势 */}
        <div style={{ backgroundColor: "#FFFFFF", borderRadius: 16, padding: 14 }}>
          <div style={{ fontSize: 14, fontWeight: 800, color: "#111827" }}>24小时内风险趋势</div>
          <div style={{ fontSize: 11, color: "#64748B", marginTop: 4 }}>事件呈双峰分布，08点和17点为高峰，整体平稳可控。</div>
          <svg viewBox="0 0 280 76" style={{ width: "100%", height: 76, marginTop: 8, display: "block" }}>
            <defs>
              <linearGradient id="trendFill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#22C55E" stopOpacity="0.28" />
                <stop offset="100%" stopColor="#22C55E" stopOpacity="0.0" />
              </linearGradient>
            </defs>
            <path d="M 8 58 Q 48 18 82 44 T 156 54 T 218 14 T 272 46 L 272 72 L 8 72 Z" fill="url(#trendFill)" />
            <path d="M 8 58 Q 48 18 82 44 T 156 54 T 218 14 T 272 46" fill="none" stroke="#22C55E" strokeWidth="2.2" />
          </svg>
        </div>
      </div>
    )
  }

  /* ── 我的（还原真机图 3 & 图 7：绿/黄双色身份卡 + 切换工作身份） ── */
  const renderMine = () => {
    const enabledAccs = t.accounts.filter(a => a.status === "启用")
    return (
      <div
        style={{
          flex: 1, overflowY: "auto",
          background: "linear-gradient(180deg, #E6EEFF 0%, #F6F7FB 36%, #FFFFFF 36%)",
          display: "flex", flexDirection: "column",
        }}
      >
        <div style={{ padding: "22px 16px 20px", display: "flex", flexDirection: "column", alignItems: "center" }}>
          <div
            style={{
              width: 64, height: 64, borderRadius: "50%", backgroundColor: "#FFFFFF",
              border: "2.5px solid #6366F1", display: "grid", placeItems: "center",
              boxShadow: "0 8px 20px rgba(99,102,241,0.18)", fontSize: 24,
            }}
          >
            🏙️
          </div>
          <div style={{ fontSize: 16, fontWeight: 800, color: "#111827", marginTop: 10, fontFamily: "JetBrains Mono, monospace" }}>
            {maskPhone(appMe?.phone)}
          </div>
          <div style={{ fontSize: 12, color: "#64748B", marginTop: 2 }}>
            当前登录：{appMe?.name ?? "—"}
          </div>
        </div>

        <div style={{ flex: 1, backgroundColor: "#FFFFFF", borderRadius: "24px 24px 0 0", padding: "18px 16px" }}>
          <div style={{ fontSize: 14, fontWeight: 800, color: "#111827", marginBottom: 10 }}>当前工作身份</div>
          {/* 真机绿/黄双色身份卡 */}
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, marginBottom: 18 }}>
            <div style={{ padding: 12, borderRadius: 14, background: "linear-gradient(135deg, #E6F8EC 0%, #D9F2E4 100%)" }}>
              <div style={{ fontSize: 16, marginBottom: 6 }}>🏛️</div>
              <div style={{ fontSize: 10.5, color: "#475569" }}>所属组织：</div>
              <div style={{ fontSize: 13, fontWeight: 800, color: "#111827", marginTop: 2 }}>{orgName}</div>
            </div>
            <div style={{ padding: 12, borderRadius: 14, background: "linear-gradient(135deg, #FFF3D6 0%, #FDE6B8 100%)" }}>
              <div style={{ fontSize: 16, marginBottom: 6 }}>🪪</div>
              <div style={{ fontSize: 10.5, color: "#475569" }}>所属角色：</div>
              <div style={{ fontSize: 13, fontWeight: 800, color: "#111827", marginTop: 2 }}>{roleName}</div>
            </div>
          </div>

          <div style={{ fontSize: 14, fontWeight: 800, color: "#111827", marginBottom: 8 }}>切换工作身份（演示切换）</div>
          <div style={{ position: "relative" }}>
            <select
              value={s.appAccountId}
              onChange={e => act.switchApp(e.target.value)}
              style={{
                width: "100%", height: 42, borderRadius: 12, border: "1px solid #CBD5E1",
                padding: "0 12px", fontSize: 12.5, fontWeight: 600, color: "#111827", backgroundColor: "#FFFFFF", outline: "none",
              }}
            >
              {enabledAccs.map(a => {
                const r = accountRole(t, a.id)
                const o = accountOrgLabel(t, a.id)
                return (
                  <option key={a.id} value={a.id}>
                    {o}/{r?.name ?? "成员"} · {a.name}
                  </option>
                )
              })}
            </select>
          </div>
          <div style={{ fontSize: 11, color: "#94A3B8", marginTop: 8, lineHeight: 1.6 }}>
            切换后，您的 App 底部导航形态（3 Tab 一线作业态 vs 5 Tab 管理态势态）、操作按钮（现场处置反馈 / 核查上报）及数据范围将实时同步切换。
          </div>
        </div>
      </div>
    )
  }

  return (
    <div
      style={{
        width: "100%", maxWidth: 366, height: "100%", maxHeight: 792,
        borderRadius: 36, border: "6px solid #1E2430", backgroundColor: "#F6F7FB",
        boxShadow: "0 20px 50px rgba(15,23,42,0.22)", overflow: "hidden",
        display: "flex", flexDirection: "column", fontFamily: "'Noto Sans SC', system-ui, sans-serif",
      }}
    >
      <IosStatusBar
        userName={appMe?.name ?? "未登录"}
        roleName={roleName}
        onTapIdentity={() => setTab("mine")}
      />

      {tab === "overview" && renderOverview()}
      {tab === "task" && renderTaskList()}
      {tab === "home" && renderSituationalHome()}
      {tab === "warn" && renderWarnCenter()}
      {tab === "chat" && renderChat()}
      {tab === "stats" && renderStats()}
      {tab === "mine" && renderMine()}

      <FloatingCapsuleTabBar
        isTaskOnly={isTaskOnly}
        active={tab}
        pendingCount={actionableCount}
        onSelect={setTab}
      />
    </div>
  )
}

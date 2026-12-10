// V2.0 待核查详情页（对齐测试环境同机位卷帘滑块对比 + 人工/AI双源自适应 + 多轮打回与外场核查胶囊收纳 + 无冗余流转留痕）
import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react"
import type { CaseRec } from "../types"
import { SUBSTAGE_LABEL, RESULT_LABEL, spatialTierOf } from "../types"
import { useV20 } from "../store"
import { SAMPLE_IMGS } from "../seed"
import { fmtTime, assetUrl, handleImgError } from "../ui"
import {
  T, withAlpha, Card, SectionLabel, eventImage,
} from "../native"
import {
  currentOpenMs, slaStatus, handlerLabel, orgName, can, voidOriginLabel, fmtDur,
  isOrgWide, isLocalLoopPath,
} from "./shared"
import CaseLocationMap, { DetailQueueStrip, NearExpiryGuardianBanner } from "./CaseLocationMap"

const inputBox: CSSProperties = {
  width: "100%", boxSizing: "border-box", padding: "7px 10px", backgroundColor: T.card2,
  border: `1px solid ${T.border}`, borderRadius: 7, color: T.text, fontSize: 12,
  resize: "none", fontFamily: "inherit", outline: "none",
}
const solidBtn = (color: string, disabled = false): CSSProperties => ({
  width: "100%", padding: "10px 12px", borderRadius: 8, fontSize: 13, fontWeight: 700, textAlign: "center",
  border: "none", backgroundColor: disabled ? T.border : color, color: "#fff",
  cursor: disabled ? "not-allowed" : "pointer",
  boxShadow: disabled ? "none" : `0 4px 14px ${withAlpha(color, 0.28)}`,
})
const ghostBtn = (color: string, disabled = false): CSSProperties => ({
  width: "100%", padding: "8px 10px", borderRadius: 7, fontSize: 12, fontWeight: 600, textAlign: "center",
  backgroundColor: "transparent", border: `1px solid ${withAlpha(color, 0.38)}`,
  color: disabled ? T.textMuted : color, cursor: disabled ? "not-allowed" : "pointer",
  opacity: disabled ? 0.65 : 1,
})
const pill = (color: string): CSSProperties => ({
  display: "inline-flex", alignItems: "center", fontSize: 10.5, fontWeight: 700,
  padding: "2px 8px", borderRadius: 5, color,
  backgroundColor: withAlpha(color, 0.10), border: `1px solid ${withAlpha(color, 0.28)}`,
})
const levelColor = (lv: CaseRec["level"]) => (lv === "严重" ? T.red : lv === "较重" ? T.amber : T.primary)

function ReadonlyBox({ title, tone = "muted", children }: { title: string; tone?: "muted" | "amber" | "purple"; children?: ReactNode }) {
  const color = tone === "amber" ? T.amber : tone === "purple" ? T.purple : T.textMuted
  return (
    <div style={{ padding: 12, borderRadius: 8, backgroundColor: withAlpha(color, tone === "muted" ? 0.05 : 0.07), border: `1px solid ${withAlpha(color, 0.28)}` }}>
      <div style={{ fontSize: 12, fontWeight: 700, color: tone === "muted" ? T.text : color }}>{title}</div>
      {children && <div style={{ fontSize: 11.5, color: T.textSub, marginTop: 5, lineHeight: 1.65 }}>{children}</div>}
    </div>
  )
}

function ImgPicker({ selected, onToggle }: { selected: string[]; onToggle: (u: string) => void }) {
  return (
    <div style={{ display: "flex", flexWrap: "wrap", gap: 6, maxHeight: 132, overflowY: "auto", padding: 2 }}>
      {SAMPLE_IMGS.map(u => {
        const on = selected.includes(u)
        return (
          <div
            key={u}
            role="button"
            tabIndex={0}
            onClick={() => onToggle(u)}
            onKeyDown={e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onToggle(u) } }}
            style={{ position: "relative", width: 60, height: 42, borderRadius: 6, overflow: "hidden", cursor: "pointer", flexShrink: 0, border: `2px solid ${on ? T.primary : T.border}`, backgroundColor: T.card2 }}
          >
            <img src={assetUrl(u)} alt="" onError={handleImgError} draggable={false} style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }} />
            {on && (
              <span style={{ position: "absolute", top: 2, right: 2, width: 15, height: 15, borderRadius: "50%", backgroundColor: T.primary, color: "#fff", fontSize: 9.5, display: "flex", alignItems: "center", justifyContent: "center", fontWeight: 700 }}>✓</span>
            )}
          </div>
        )
      })}
    </div>
  )
}

/* ═════════════════════ 同机位卷帘拖拉对比组件（Before / After Slider） ═════════════════════ */
// 仅同机位固定相机最新帧允许映射原识别坐标框；非同机位手机实拍严禁叠加坐标框，仅展示跨视角语义核验提示
function BeforeAfterSlider({
  leftUrl,
  rightUrl,
  leftLabel,
  rightLabel,
  eventMinor,
  isSameCamera = false,
  leftHasCamera = true,
  showAiDiff = true,
  hasResidualRisk = false,
  height = 256,
  split,
  onSplitChange,
}: {
  leftUrl: string
  rightUrl: string
  leftLabel: string
  rightLabel: string
  eventMinor: string
  isSameCamera?: boolean
  leftHasCamera?: boolean
  showAiDiff?: boolean
  hasResidualRisk?: boolean
  height?: number
  split: number
  onSplitChange: (pct: number) => void
}) {
  const boxRef = useRef<HTMLDivElement | null>(null)
  const dragging = useRef(false)

  const updateFromClientX = (clientX: number) => {
    const el = boxRef.current
    if (!el) return
    const rect = el.getBoundingClientRect()
    if (rect.width <= 0) return
    const raw = ((clientX - rect.left) / rect.width) * 100
    onSplitChange(Math.min(94, Math.max(6, Math.round(raw * 10) / 10)))
  }

  return (
    <div
      ref={boxRef}
      onPointerDown={e => {
        dragging.current = true
        ;(e.currentTarget as HTMLDivElement).setPointerCapture(e.pointerId)
        updateFromClientX(e.clientX)
      }}
      onPointerMove={e => {
        if (!dragging.current) return
        updateFromClientX(e.clientX)
      }}
      onPointerUp={() => { dragging.current = false }}
      onPointerCancel={() => { dragging.current = false }}
      style={{
        position: "relative", width: "100%", height, borderRadius: 10, overflow: "hidden",
        border: `1px solid ${T.border}`, backgroundColor: "#0F172A",
        cursor: "ew-resize", userSelect: "none", touchAction: "none",
      }}
    >
      <style>{`@keyframes v20AiDiffPulse { 0%, 100% { opacity: 0.96; box-shadow: 0 0 0 0 rgba(245,158,11,0.42); } 50% { opacity: 0.68; box-shadow: 0 0 0 6px rgba(245,158,11,0.0); } }`}</style>

      {/* 底层（右侧可见区域）：相机最新画面 或 处置后画面 */}
      <img
        src={assetUrl(rightUrl)}
        alt={rightLabel}
        onError={handleImgError}
        draggable={false}
        style={{ width: "100%", height: "100%", objectFit: "cover", display: "block", pointerEvents: "none" }}
      />

      {/* 右侧同机位固定相机坐标映射层（仅 isSameCamera 为真时允许叠加，严禁对非同机位手机实拍叠框） */}
      {isSameCamera && showAiDiff ? (
        <>
          {/* 原识别位翠绿半透明虚线参考框 */}
          <div
            style={{
              position: "absolute", left: "44%", top: "42%", width: "20%", height: "26%",
              border: "1.8px dashed #10B981", borderRadius: 5, pointerEvents: "none",
              backgroundColor: "rgba(16,185,129,0.18)",
              backgroundImage: "repeating-linear-gradient(-45deg, rgba(16,185,129,0.28) 0px, rgba(16,185,129,0.28) 5px, transparent 5px, transparent 10px)",
              boxShadow: "inset 0 0 12px rgba(16,185,129,0.20)",
            }}
          >
            <span
              style={{
                position: "absolute", top: -21, right: -2, padding: "1px 7px", borderRadius: 4,
                backgroundColor: "rgba(5,150,105,0.95)", color: "#fff", fontSize: 10, fontWeight: 700, whiteSpace: "nowrap",
                boxShadow: "0 2px 6px rgba(15,23,42,0.35)",
              }}
            >
              ✓ 原识别位已恢复常态
            </span>
          </div>

          {/* 退回/争议件：单帧轻量 CV 复检疑似残留 bbox */}
          {hasResidualRisk && (
            <div
              style={{
                position: "absolute", left: "66%", top: "58%", width: "13%", height: "16%",
                border: "2px dashed #F59E0B", borderRadius: 5, pointerEvents: "none",
                backgroundColor: "rgba(245,158,11,0.18)",
                animation: "v20AiDiffPulse 1.8s ease-in-out infinite",
              }}
            >
              <span
                style={{
                  position: "absolute", top: -21, left: -2, padding: "1px 7px", borderRadius: 4,
                  backgroundColor: "rgba(217,119,6,0.95)", color: "#fff", fontSize: 10, fontWeight: 700, whiteSpace: "nowrap",
                  boxShadow: "0 2px 6px rgba(15,23,42,0.35)",
                }}
              >
                ⚠️ 复检疑似残留
              </span>
            </div>
          )}
        </>
      ) : isSameCamera ? (
        <div
          style={{
            position: "absolute", left: "44%", top: "42%", width: "20%", height: "26%",
            border: "2px dashed #F87171", borderRadius: 5, pointerEvents: "none",
          }}
        >
          <span
            style={{
              position: "absolute", top: -20, left: -2, padding: "1px 7px", borderRadius: 4,
              backgroundColor: "rgba(239,68,68,0.88)", color: "#fff", fontSize: 10, fontWeight: 700, whiteSpace: "nowrap",
            }}
          >
            {eventMinor}
          </span>
        </div>
      ) : null}

      {/* 上层（左侧裁剪区域）：事件发生中抓拍原图 */}
      <div
        style={{
          position: "absolute", inset: 0,
          clipPath: `inset(0 ${100 - split}% 0 0)`,
          pointerEvents: "none",
        }}
      >
        <img
          src={assetUrl(leftUrl)}
          alt={leftLabel}
          onError={handleImgError}
          draggable={false}
          style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }}
        />
        {/* 左侧发生中实线红框（仅固定相机抓拍件显示原识别框） */}
        {leftHasCamera && isSameCamera && (
          <div
            style={{
              position: "absolute", left: "44%", top: "42%", width: "20%", height: "26%",
              border: "2.2px solid #EF4444", borderRadius: 5,
              boxShadow: "inset 0 0 14px rgba(239,68,68,0.22)",
            }}
          >
            <span
              style={{
                position: "absolute", bottom: -21, left: -2, padding: "1px 7px", borderRadius: 4,
                backgroundColor: "#EF4444", color: "#fff", fontSize: 10, fontWeight: 700, whiteSpace: "nowrap",
                boxShadow: "0 2px 6px rgba(15,23,42,0.35)",
              }}
            >
              {eventMinor}
            </span>
          </div>
        )}
      </div>

      {/* 左上角 / 右上角黑色半透明图源标签 */}
      <span
        style={{
          position: "absolute", top: 10, left: 10, padding: "3px 10px", borderRadius: 6,
          backgroundColor: "rgba(15,23,42,0.78)", color: "#fff", fontSize: 11, fontWeight: 700, pointerEvents: "none",
        }}
      >
        {leftLabel}
      </span>
      <span
        style={{
          position: "absolute", top: 10, right: 10, padding: "3px 10px", borderRadius: 6,
          backgroundColor: "rgba(15,23,42,0.78)", color: "#fff", fontSize: 11, fontWeight: 700, pointerEvents: "none",
        }}
      >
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
            border: isSameCamera && hasResidualRisk ? "1px solid rgba(245,158,11,0.55)" : "1px solid rgba(16,185,129,0.55)",
            color: "#F8FAFC", fontSize: 11, fontWeight: 600,
            display: "inline-flex", alignItems: "center", gap: 6,
            boxShadow: "0 4px 14px rgba(15,23,42,0.36)",
            maxWidth: "calc(100% - 20px)",
          }}
        >
          <span style={{ color: isSameCamera && hasResidualRisk ? "#FBBF24" : "#34D399", fontWeight: 800 }}>✦</span>
          <span>
            {isSameCamera
              ? hasResidualRisk
                ? "AI 同机位复核：最新帧复检出疑似残留目标，建议退回或派外场"
                : "AI 同机位复核：原识别位目标已消失，路面恢复常态"
              : "AI 跨视角语义核验：非同机位实拍不映射原坐标框 · 现场环境特征一致，主体问题已清理"}
          </span>
        </div>
      )}

      <span
        style={{
          position: "absolute", bottom: 8, left: 10, padding: "2px 8px", borderRadius: 5,
          backgroundColor: "rgba(15,23,42,0.52)", color: "rgba(255,255,255,0.82)", fontSize: 10, pointerEvents: "none",
        }}
      >
        由SeeMind处理 · 左右拖动分割线对比
      </span>

      {/* 中间竖向分割白线 + 圆形双向箭头手柄 */}
      <div
        style={{
          position: "absolute", top: 0, bottom: 0, left: `${split}%`, transform: "translateX(-1px)",
          width: 2, backgroundColor: "#FFFFFF", boxShadow: "0 0 8px rgba(15,23,42,0.45)",
          pointerEvents: "none", zIndex: 5,
        }}
      >
        <div
          style={{
            position: "absolute", top: "50%", left: "50%", transform: "translate(-50%, -50%)",
            width: 30, height: 30, borderRadius: "50%", backgroundColor: "#FFFFFF", color: "#334155",
            display: "grid", placeItems: "center", fontSize: 13, fontWeight: 900,
            boxShadow: "0 4px 14px rgba(15,23,42,0.34)", border: "1px solid rgba(148,163,184,0.4)",
          }}
        >
          ↔
        </div>
      </div>
    </div>
  )
}

type SubActionKind = null | "rework" | "supplement" | "field" | "void"

export default function VerifyDetail({
  c,
  onBack,
  queueIds,
  onSelectCase,
  onActionDone,
}: {
  c: CaseRec
  onBack: () => void
  queueIds?: string[]
  onSelectCase?: (id: string) => void
  onActionDone?: (summary: string) => void
}) {
  const { t, me, act } = useV20()
  const meId = me?.id
  const cur = t.cases.find(x => x.id === c.id) ?? c

  const [, setTick] = useState(0)
  useEffect(() => {
    const id = window.setInterval(() => setTick(x => (x + 1) % 10000), 1000)
    return () => window.clearInterval(id)
  }, [])

  const hasCamera = !!cur.camera
  const [compareView, setCompareView] = useState<"slider" | "side">(hasCamera ? "slider" : "side")
  // AI 相机上报时右侧默认「相机最新」，无绑定摄像头时默认「处置上传图」（有外场实勘时可一键切换）
  const [compareRightTarget, setCompareRightTarget] = useState<"camera" | "dispose" | "field">(
    hasCamera ? "camera" : "dispose",
  )
  const [sliderPct, setSliderPct] = useState(50)
  const [zoomModalOpen, setZoomModalOpen] = useState(false)
  const [mapModalOpen, setMapModalOpen] = useState(false)
  const hasResidualRisk = cur.returnedCount > 0 && cur.status !== "ENDED"
  const isSameCamera = compareRightTarget === "camera" && hasCamera

  const segTrackStyle: CSSProperties = {
    display: "inline-flex", alignItems: "center", gap: 2, padding: 2,
    borderRadius: 8, backgroundColor: T.card2, border: `1px solid ${T.border}`,
  }
  const segItemStyle = (active: boolean): CSSProperties => ({
    padding: "3px 10px", borderRadius: 6, border: "none", fontSize: 11.5,
    fontWeight: active ? 700 : 600, cursor: "pointer", whiteSpace: "nowrap",
    backgroundColor: active ? T.panelSolid : "transparent",
    color: active ? T.primary : T.textSub,
    boxShadow: active ? "0 1px 3px rgba(15,23,42,0.08)" : "none",
    transition: "background-color 0.15s ease, color 0.15s ease",
  })

  // 切换右侧图源：切到非同机位手机实拍（处置图/外场图）时自动切为并排双图，避免卷帘错位
  const switchRightTarget = (target: "camera" | "dispose" | "field") => {
    setCompareRightTarget(target)
    if (target === "camera" && hasCamera) {
      setCompareView("slider")
    } else {
      setCompareView("side")
    }
  }

  // 多轮打回与核查切换：默认选中最新一轮
  const maxRound = Math.max(1, cur.rounds.length)
  const [selectedRoundNo, setSelectedRoundNo] = useState<number>(maxRound)
  const [selectedRoundImgIdx, setSelectedRoundImgIdx] = useState(0)

  // 裁定输入状态
  const [selfNote, setSelfNote] = useState("")
  const [closeNote, setCloseNote] = useState("")
  const [subAct, setSubAct] = useState<SubActionKind>(null)
  const [subActInput, setSubActInput] = useState("")
  const [supNote, setSupNote] = useState("")
  const [supImgs, setSupImgs] = useState<string[]>([])
  const [localNote, setLocalNote] = useState("")

  useEffect(() => {
    const hasCam = !!cur.camera
    setCompareView(hasCam ? "slider" : "side")
    setCompareRightTarget(hasCam ? "camera" : "dispose")
    setSliderPct(50)
    setZoomModalOpen(false)
    setMapModalOpen(false)
    setSelectedRoundNo(Math.max(1, cur.rounds.length))
    setSelectedRoundImgIdx(0)
    setSubAct(null); setSubActInput(""); setCloseNote(""); setSelfNote(""); setSupNote(""); setSupImgs([]); setLocalNote("")
  }, [cur.id, cur.subStage])

  const occur = cur.sources[0]
  const beforeUrl = occur?.imgs[0] ?? eventImage(cur.type.minor, "during")
  const cameraLatestUrl = hasCamera ? eventImage(cur.type.minor, "after") : null
  const districtWide = !!me && isOrgWide(t, me.orgId)

  const activeRoundObj = cur.rounds.find(r => r.round === selectedRoundNo) ?? cur.rounds[cur.rounds.length - 1]
  const activeRoundImgs = activeRoundObj?.imgs ?? []
  const safeRoundImgIdx = Math.min(selectedRoundImgIdx, Math.max(0, activeRoundImgs.length - 1))
  const activeDisposeImg = activeRoundImgs[safeRoundImgIdx] ?? eventImage(cur.type.minor, "after")

  const latestField = cur.fieldReturns[cur.fieldReturns.length - 1]
  const activeFieldImg = latestField?.imgs[latestField.imgs.length - 1]

  // 计算主对比视窗右侧实际呈现的图片与标题
  const effectiveRightUrl =
    compareRightTarget === "camera" && cameraLatestUrl
      ? cameraLatestUrl
      : compareRightTarget === "field" && activeFieldImg
        ? activeFieldImg
        : activeDisposeImg

  const effectiveRightLabel =
    compareRightTarget === "camera" && cameraLatestUrl
      ? "相机最新"
      : compareRightTarget === "field" && activeFieldImg
        ? `外场核查实勘 (${latestField?.byName ?? ""})`
        : `第 ${activeRoundObj?.round ?? 1} 轮处置上传图`

  // 提取当前选中轮次对应的退回记录，以及上一轮退回要求（供右栏醒目对照）
  const roundRejectLog = useMemo(
    () => cur.verifyLogs.find(l => l.round === selectedRoundNo && (l.action.includes("退回") || l.action.includes("不通过") || l.action.includes("补齐"))),
    [cur.verifyLogs, selectedRoundNo],
  )
  const latestHistoryRejectLog = useMemo(
    () => [...cur.verifyLogs].reverse().find(l => l.action.includes("退回") || l.action.includes("不通过") || l.action.includes("补齐")),
    [cur.verifyLogs],
  )

  const stdRow = t.stds.find(x => x.minor === cur.type.minor)
  const st = slaStatus(t, cur)
  const openSegs = cur.sla.filter(x => x.end === null)
  const pausedSeg = openSegs.find(x => x.pausedBy)
  const lvC = levelColor(cur.level)
  const canReleaseCurrent = cur.subStage === "VERIFY_DISTRICT_CLOSE" && cur.verifyReviewerId === meId && !cur.isReflow

  function renderDecision() {
    if (cur.subStage === "VERIFY_UNIT_SELF") {
      if (!can(t, meId, "verify:self_check")) {
        return <ReadonlyBox title="待责任单位自核查">由责任单位主管核对处置效果后再提交中心终审。</ReadonlyBox>
      }
      return (
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <textarea value={selfNote} onChange={e => setSelfNote(e.target.value)} placeholder="自核退回原因（退回重做时必填）…" rows={2} style={inputBox} />
          <button
            type="button"
            style={solidBtn(T.green)}
            disabled={!meId}
            onClick={() => {
              if (!meId) return
              act.selfCheckPass(cur.id, meId)
              onActionDone?.(`案件 #${cur.id} 本单位自核已通过`)
            }}
          >
            ✓ 自核通过{can(t, meId, "verify:apply_close") ? "并申请结案" : ""}
          </button>
          <button
            type="button"
            style={ghostBtn(T.red, !selfNote.trim())}
            disabled={!selfNote.trim()}
            onClick={() => {
              if (!meId) return
              act.selfCheckFail(cur.id, meId, selfNote.trim())
              onActionDone?.(`案件 #${cur.id} 自核不通过，已退回一线重做`)
            }}
          >
            未完成 · 退回一线重做
          </button>
        </div>
      )
    }

    if (cur.subStage === "VERIFY_WAIT_APPLY_CLOSE") {
      const ok = can(t, meId, "verify:apply_close")
      return (
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <div style={{ fontSize: 11.5, color: T.textSub, lineHeight: 1.6 }}>
            本单位一线已完成自核，请确认提交区级终审（进入中心待核查池）。
          </div>
          <button
            type="button"
            style={solidBtn(T.primary, !ok)}
            disabled={!ok}
            onClick={() => {
              if (!meId) return
              act.applyClose(cur.id, meId)
              onActionDone?.(`案件 #${cur.id} 已提交区级终审结案申请`)
            }}
          >
            提交结案申请
          </button>
        </div>
      )
    }

    if (cur.subStage === "VERIFY_DISTRICT_CLOSE") {
      if (!can(t, meId, "verify:approve_close")) {
        return <ReadonlyBox title="待上级审核结案">由中心核查坐席领取待办后终审裁定。</ReadonlyBox>
      }
      if (!cur.verifyReviewerId) {
        return (
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <div style={{ fontSize: 11.5, color: T.textSub, lineHeight: 1.6 }}>
              本案当前在待核查池中尚未领取。请先点击领取待办后再执行终审裁定。
            </div>
            <button type="button" style={solidBtn(T.primary)} onClick={() => act.claimVerifyBatch()}>
              🃏 领取待办
            </button>
          </div>
        )
      }
      if (cur.verifyReviewerId !== meId) {
        const n = t.accounts.find(a => a.id === cur.verifyReviewerId)?.name ?? "核查员"
        return <ReadonlyBox title={`已由 ${n} 领取核查`}>同一案件由认领坐席独立裁定，防止并发冲突。</ReadonlyBox>
      }

      if (subAct) {
        const metaMap = {
          rework: { title: "未完成 · 退回责任单位重做", ph: "请填写具体未整改到位之处（必填），将作为下一轮重办考核依据…", color: T.amber, btn: "确认退回重做" },
          field: { title: "证据不足 · 派发外场核查（App 实勘）", ph: "请填写外场督察核实要求（必填），期间核查计时自动暂停…", color: T.purple, btn: "派出外场核查" },
          supplement: { title: "缺材料 · 要求补拍上传", ph: "请填写补拍角度或材料要求（必填），补齐后定向回流您的列表…", color: T.primary, btn: "确认要求补拍" },
          void: { title: "发起核查期作废申请", ph: "请填写作废理由（必填），提交后进入待作废审核池…", color: T.red, btn: "提交作废申请" },
        }[subAct]
        return (
          <div style={{ padding: 10, borderRadius: 8, border: `1px solid ${withAlpha(metaMap.color, 0.32)}`, backgroundColor: withAlpha(metaMap.color, 0.05), display: "flex", flexDirection: "column", gap: 8 }}>
            <div style={{ fontSize: 12, fontWeight: 700, color: metaMap.color }}>{metaMap.title}</div>
            <textarea value={subActInput} onChange={e => setSubActInput(e.target.value)} placeholder={metaMap.ph} rows={3} style={inputBox} autoFocus />
            <div style={{ display: "flex", gap: 8 }}>
              <button
                type="button"
                style={{ ...solidBtn(metaMap.color, !subActInput.trim()), flex: 1, padding: "8px 0" }}
                disabled={!subActInput.trim()}
                onClick={() => {
                  const v = subActInput.trim()
                  if (!v) return
                  if (subAct === "rework") {
                    act.closeRework(cur.id, v)
                    onActionDone?.(`案件 #${cur.id} 已退回「${orgName(t, cur.orgId)}」重新处置`)
                  } else if (subAct === "supplement") {
                    act.closeSupplement(cur.id, v)
                    onActionDone?.(`案件 #${cur.id} 已退回补充照片材料`)
                  } else if (subAct === "field") {
                    act.closeAssignField(cur.id, v)
                    onActionDone?.(`案件 #${cur.id} 已派发外场核查（等待治理 App 实勘回传）`)
                  } else if (subAct === "void" && meId) {
                    act.closeVoidApply(cur.id, meId, v)
                    onActionDone?.(`案件 #${cur.id} 已提交作废申请`)
                  }
                  setSubAct(null); setSubActInput("")
                }}
              >
                {metaMap.btn}
              </button>
              <button type="button" style={{ ...ghostBtn(T.textMuted), width: 72 }} onClick={() => { setSubAct(null); setSubActInput("") }}>
                取消
              </button>
            </div>
          </div>
        )
      }

      /* 1:1 对齐测试环境右下角清晰主次按钮层次 */
      return (
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <input
            value={closeNote}
            onChange={e => setCloseNote(e.target.value)}
            placeholder="核查结案备注（选填）…"
            style={{ ...inputBox, height: 31 }}
          />
          <button
            type="button"
            style={solidBtn(T.primary)}
            onClick={() => {
              act.closeApprove(cur.id, closeNote.trim() || undefined)
              onActionDone?.(`案件 #${cur.id} 已确认完成并结案归档`)
            }}
          >
            确认完成并结案
          </button>
          <button
            type="button"
            onClick={() => setSubAct("rework")}
            style={{
              width: "100%", padding: "8px 10px", borderRadius: 7, fontSize: 12.5, fontWeight: 700, cursor: "pointer",
              backgroundColor: withAlpha(T.amber, 0.10), color: T.amber, border: `1px solid ${withAlpha(T.amber, 0.38)}`,
            }}
          >
            未完成，退回重做
          </button>
          <button
            type="button"
            onClick={() => setSubAct("field")}
            style={{
              width: "100%", padding: "8px 10px", borderRadius: 7, fontSize: 12.5, fontWeight: 600, cursor: "pointer",
              backgroundColor: T.card2, color: T.text, border: `1px solid ${T.border}`,
            }}
          >
            证据不足，派发外场核查
          </button>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 7 }}>
            <button type="button" style={ghostBtn(T.primary)} onClick={() => setSubAct("supplement")}>缺材料·要求补拍</button>
            <button type="button" style={ghostBtn(T.textMuted)} onClick={() => setSubAct("void")}>申请作废</button>
          </div>
        </div>
      )
    }

    if (cur.subStage === "VERIFY_WAIT_SUPPLEMENT") {
      return (
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <div style={{ padding: "8px 10px", borderRadius: 8, backgroundColor: withAlpha(T.amber, 0.08), border: `1px solid ${withAlpha(T.amber, 0.30)}` }}>
            <div style={{ fontSize: 11, fontWeight: 700, color: T.amber }}>中心退回补拍要求</div>
            <div style={{ fontSize: 12, color: T.text, marginTop: 3 }}>{cur.supplementNote ?? "请补充同角度清晰照片"}</div>
          </div>
          {can(t, meId, "verify:supplement") ? (
            <>
              <SectionLabel>选择补拍照片</SectionLabel>
              <ImgPicker selected={supImgs} onToggle={u => setSupImgs(w => (w.includes(u) ? w.filter(x => x !== u) : [...w, u]))} />
              <textarea value={supNote} onChange={e => setSupNote(e.target.value)} placeholder="填写补齐材料说明（必填）…" rows={2} style={inputBox} />
              <button
                type="button"
                style={solidBtn(T.green, !supNote.trim() || supImgs.length === 0)}
                disabled={!supNote.trim() || supImgs.length === 0}
                onClick={() => {
                  if (!meId) return
                  act.submitSupplement(cur.id, meId, supNote.trim(), supImgs)
                  onActionDone?.(`案件 #${cur.id} 补齐材料已提交，已定向回流原核查人`)
                }}
              >
                提交补齐材料（直回原核查人）
              </button>
            </>
          ) : (
            <ReadonlyBox title="等待责任单位补齐材料">补齐提交后将自动回流原核查人列表。</ReadonlyBox>
          )}
        </div>
      )
    }

    if (cur.subStage === "VERIFY_FIELD_CHECK") {
      return (
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <ReadonlyBox title="已派发外场核查 · 等待治理 App 核查上报" tone="purple">
            核查计时已自动暂停。外场核查员在「治理 App」拍照执行「核查上报」后，实勘照片与结论将自动回传并定向回流原核查人。
            {cur.fieldTask?.required && <div style={{ marginTop: 6, fontWeight: 600, color: T.text }}>实勘要求：{cur.fieldTask.required}</div>}
          </ReadonlyBox>
          <button
            type="button"
            style={solidBtn(T.accent)}
            onClick={() => act.toggleApp(true, cur.id)}
          >
            📱 在治理 App 中打开执行核查上报 ›
          </button>
        </div>
      )
    }

    if (cur.subStage === "VERIFY_LOCAL_LOOP") {
      if (!can(t, meId, "verify:local_close")) {
        return <ReadonlyBox title="待属地负责人闭环核查">由本单位主管在属地权限内直接确认闭环。</ReadonlyBox>
      }
      return (
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <div style={{ fontSize: 11.5, color: T.textSub, lineHeight: 1.55 }}>
            本案为属地直派件，确认现场恢复后即归入档案（{t.meta.localClosedLabel}）。
          </div>
          <textarea value={localNote} onChange={e => setLocalNote(e.target.value)} placeholder="退回重做原因（不通过时必填）…" rows={2} style={inputBox} />
          <button
            type="button"
            style={solidBtn(T.green)}
            disabled={!meId}
            onClick={() => {
              act.localConfirm(cur.id)
              onActionDone?.(`案件 #${cur.id} 已确认属地闭环结案`)
            }}
          >
            ✓ 确认属地闭环结案
          </button>
          <div style={{ display: "grid", gridTemplateColumns: !districtWide && isLocalLoopPath(cur.path) && can(t, meId, "dispose:escalate") ? "1fr 1fr" : "1fr", gap: 7 }}>
            <button
              type="button"
              style={ghostBtn(T.red, !localNote.trim())}
              disabled={!localNote.trim()}
              onClick={() => {
                act.localFail(cur.id, localNote.trim())
                onActionDone?.(`案件 #${cur.id} 已退回本单位一线重做`)
              }}
            >
              退回一线重做
            </button>
            {!districtWide && isLocalLoopPath(cur.path) && can(t, meId, "dispose:escalate") && meId && (
              <button
                type="button"
                style={ghostBtn(T.purple)}
                onClick={() => {
                  act.escalate(cur.id, meId)
                  onActionDone?.(`案件 #${cur.id} 已转上级中心协调`)
                }}
              >
                转上级中心协调
              </button>
            )}
          </div>
        </div>
      )
    }

    if (cur.subStage === "VERIFY_VOID_REVIEW") {
      const applicant = cur.voidApplicantId ? t.accounts.find(a => a.id === cur.voidApplicantId)?.name ?? "—" : "—"
      return (
        <ReadonlyBox title="作废申请待审批" tone="amber">
          发起人：{applicant}（{voidOriginLabel(cur.voidOrigin)}）· 理由：{cur.voidReason ?? "—"}
        </ReadonlyBox>
      )
    }

    return (
      <ReadonlyBox title={`本案已流转至「${SUBSTAGE_LABEL[cur.subStage]}」`}>
        {cur.result ? `处理结果：${RESULT_LABEL[cur.result]}。` : ""}请返回待办列表继续办理下一单。
      </ReadonlyBox>
    )
  }

  return (
    <div style={{ flex: 1, display: "flex", flexDirection: "column", overflow: "hidden", backgroundColor: T.bg, minHeight: 0 }}>
      {/* ① 顶栏 + 测试环境同款单行要素条（把全屏高度彻底让给图像对比） */}
      <div
        style={{
          padding: "8px 16px 7px", borderBottom: `1px solid ${T.border}`, backgroundColor: T.card,
          boxShadow: T.shadow, flexShrink: 0, display: "flex", flexDirection: "column", gap: 5,
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
          <button type="button" onClick={onBack} style={{ background: "none", border: "none", cursor: "pointer", color: T.textSub, fontSize: 12, fontWeight: 700, padding: 0 }}>
            ← 返回列表
          </button>
          <span style={{ fontFamily: T.mono, fontSize: 13, fontWeight: 800, color: T.primary }}>#{cur.id}</span>
          <span style={{ fontSize: 13, fontWeight: 800, color: T.text }}>{cur.type.minor}</span>
          <span style={pill(T.primary)}>{SUBSTAGE_LABEL[cur.subStage]}</span>
          {cur.returnedCount > 0 && (
            <span style={pill(T.amber)}>第 {cur.rounds.length} 轮重办（曾退回 {cur.returnedCount} 次）</span>
          )}
          <span style={{ marginLeft: "auto" }} />
          <DetailQueueStrip
            t={t}
            c={cur}
            queueIds={queueIds}
            onSelectCase={onSelectCase}
            onSimulateNearExpiry={canReleaseCurrent ? () => act.simulateNearExpiry("check", cur.id) : undefined}
            onRelease={
              canReleaseCurrent
                ? () => { act.verifyCancelClaim(cur.id); onBack() }
                : undefined
            }
          />
        </div>

        {/* 单行关键要素条：极短浅灰属性锚点 + 深色值，清爽零歧义 */}
        <div style={{ display: "flex", alignItems: "center", gap: 14, fontSize: 11.5, color: T.textMuted, flexWrap: "wrap" }}>
          <span>等级 <b style={{ color: lvC, fontWeight: 700 }}>{cur.level}</b></span>
          <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
            <span>位置</span>
            <b style={{ color: T.text, fontWeight: 700 }}>{cur.locationDesc || "—"}</b>
            {cur.hasCoords !== false && Boolean(cur.locationDesc?.trim()) && (
              <button
                type="button"
                onClick={() => setMapModalOpen(true)}
                title="查看事件点位地图"
                style={{
                  border: `1px solid ${withAlpha(T.primary, 0.24)}`,
                  background: withAlpha(T.primary, 0.06),
                  color: T.primary, fontSize: 10.5, fontWeight: 700, cursor: "pointer",
                  padding: "1px 6px", borderRadius: 5, lineHeight: 1.4,
                }}
              >
                📍地图
              </button>
            )}
          </span>
          {spatialTierOf(t.meta) === "grid" && (
            <span>
              网格 <b style={{ color: T.text, fontWeight: 700 }}>{cur.gridName || cur.spatialUnit}</b>
            </span>
          )}
          {spatialTierOf(t.meta) === "subarea" && (
            <span>
              {t.meta.unitTerm ?? "街道"} <b style={{ color: T.text, fontWeight: 700 }}>{cur.spatialUnit}</b>
            </span>
          )}
          <span>发现 <b style={{ color: T.text, fontFamily: T.mono, fontWeight: 700 }}>{fmtTime(occur?.at ?? cur.createdAt)}</b></span>
          <span>
            {hasCamera ? (
              <>相机 <b style={{ color: T.primary, fontWeight: 700 }}>{cur.camera}</b></>
            ) : (
              <>来源 <b style={{ color: T.text, fontWeight: 700 }}>{cur.source}（人工上报）</b></>
            )}
          </span>
        </div>
      </div>

      {/* 临期 ≤60 秒正在核查中防抢夺顺延守护条 */}
      <NearExpiryGuardianBanner
        t={t}
        c={cur}
        onExtend={() => act.extendClaimTime(cur.id, 15)}
        onRelease={canReleaseCurrent ? () => { act.verifyCancelClaim(cur.id); onBack() } : undefined}
      />

      {/* ② 一屏双栏主体：左栏「核心对比视窗 + 多轮提交与外场核查卡」 + 右栏「现场态势·AI复核 + 裁定」 */}
      <div
        style={{
          flex: 1, display: "grid", gridTemplateColumns: "minmax(0, 1fr) 390px",
          maxWidth: 1400, margin: "0 auto", width: "100%",
          overflow: "hidden", gap: 12, padding: 12, minHeight: 0,
        }}
      >
        {/* ═══════════════ 左栏（按 AI 相机上报 vs 人工上报自适应！） ═══════════════ */}
        <div style={{ overflowY: "auto", display: "flex", flexDirection: "column", gap: 10, minHeight: 0, paddingRight: 2 }}>
          {/* 上半区：核心图片对比画布（标准 2 组克制灰槽分段器 + 纯图标放大） */}
          <Card style={{ padding: 12, flexShrink: 0 }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, marginBottom: 9, flexWrap: "wrap" }}>
              <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                <div style={{ display: "inline-flex", alignItems: "center", gap: 7 }}>
                  <span style={{ width: 3.5, height: 14, borderRadius: 2, backgroundColor: T.primary }} />
                  <span style={{ fontSize: 13, fontWeight: 800, color: T.text }}>
                    {hasCamera ? "监控图片对比" : "现场图片对比"}
                  </span>
                </div>

                {/* 灰槽分段器 1：图源切换 */}
                <div style={segTrackStyle}>
                  {hasCamera && (
                    <button
                      type="button"
                      onClick={() => switchRightTarget("camera")}
                      style={segItemStyle(compareRightTarget === "camera")}
                    >
                      同机位最新
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => switchRightTarget("dispose")}
                    style={segItemStyle(compareRightTarget === "dispose")}
                  >
                    处置图(第{selectedRoundNo}轮)
                  </button>
                  {cur.fieldReturns.length > 0 && (
                    <button
                      type="button"
                      onClick={() => switchRightTarget("field")}
                      style={segItemStyle(compareRightTarget === "field")}
                    >
                      外场实勘
                    </button>
                  )}
                </div>
              </div>

              {/* 灰槽分段器 2：滑块 | 并排 + 纯图标放大 */}
              <div style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                {hasCamera ? (
                  <div style={segTrackStyle}>
                    <button
                      type="button"
                      onClick={() => setCompareView("slider")}
                      title={isSameCamera ? "同机位卷帘滑块对比" : "非同机位实拍推荐使用并排对比"}
                      style={segItemStyle(compareView === "slider")}
                    >
                      滑块
                    </button>
                    <button
                      type="button"
                      onClick={() => setCompareView("side")}
                      style={segItemStyle(compareView === "side")}
                    >
                      并排
                    </button>
                  </div>
                ) : (
                  <div style={segTrackStyle}>
                    <span style={{ ...segItemStyle(true), cursor: "default" }}>并排</span>
                  </div>
                )}
                <button
                  type="button"
                  onClick={() => setZoomModalOpen(true)}
                  title="放大对照查看"
                  aria-label="放大对照查看"
                  style={{
                    width: 28, height: 28, borderRadius: 7, fontSize: 14, fontWeight: 700, cursor: "pointer",
                    color: T.textSub, backgroundColor: T.card2, border: `1px solid ${T.border}`,
                    display: "inline-flex", alignItems: "center", justifyContent: "center",
                  }}
                >
                  ⤢
                </button>
              </div>
            </div>

            {hasCamera && compareView === "slider" ? (
              <BeforeAfterSlider
                leftUrl={beforeUrl}
                rightUrl={effectiveRightUrl}
                leftLabel="发生中"
                rightLabel={effectiveRightLabel}
                eventMinor={cur.type.minor}
                isSameCamera={isSameCamera}
                leftHasCamera={hasCamera}
                showAiDiff={true}
                hasResidualRisk={hasResidualRisk}
                height={258}
                split={sliderPct}
                onSplitChange={setSliderPct}
              />
            ) : (
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                <style>{`@keyframes v20AiDiffPulse { 0%, 100% { opacity: 0.96; box-shadow: 0 0 0 0 rgba(245,158,11,0.42); } 50% { opacity: 0.68; box-shadow: 0 0 0 6px rgba(245,158,11,0.0); } }`}</style>
                <div style={{ position: "relative", height: 258, borderRadius: 10, overflow: "hidden", border: `1px solid ${T.border}`, backgroundColor: "#0F172A" }}>
                  <img src={assetUrl(beforeUrl)} alt="" onError={handleImgError} style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }} />
                  {/* 仅固定相机抓拍件显示原识别框；无绑定摄像头人工上报严禁硬画坐标框 */}
                  {hasCamera && (
                    <div style={{
                      position: "absolute", left: "44%", top: "42%", width: "20%", height: "26%",
                      border: "2.2px solid #EF4444", borderRadius: 5, boxShadow: "inset 0 0 14px rgba(239,68,68,0.22)", pointerEvents: "none",
                    }}>
                      <span style={{
                        position: "absolute", top: -20, left: -2, padding: "1px 7px", borderRadius: 4,
                        backgroundColor: "#EF4444", color: "#fff", fontSize: 10, fontWeight: 700, whiteSpace: "nowrap",
                      }}>
                        {cur.type.minor}
                      </span>
                    </div>
                  )}
                  <span style={{ position: "absolute", top: 8, left: 8, padding: "3px 9px", borderRadius: 6, backgroundColor: "rgba(15,23,42,0.75)", color: "#fff", fontSize: 11, fontWeight: 700 }}>
                    ① {hasCamera ? "事件发生抓拍" : `上报发生原图 (${cur.source})`}
                  </span>
                </div>
                <div style={{ position: "relative", height: 258, borderRadius: 10, overflow: "hidden", border: `1px solid ${withAlpha(T.green, 0.38)}`, backgroundColor: "#0F172A" }}>
                  <img src={assetUrl(effectiveRightUrl)} alt="" onError={handleImgError} style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }} />
                  {isSameCamera && (
                    <>
                      <div style={{
                        position: "absolute", left: "44%", top: "42%", width: "20%", height: "26%",
                        border: "1.8px dashed #10B981", borderRadius: 5, pointerEvents: "none",
                        backgroundColor: "rgba(16,185,129,0.18)",
                        backgroundImage: "repeating-linear-gradient(-45deg, rgba(16,185,129,0.28) 0px, rgba(16,185,129,0.28) 5px, transparent 5px, transparent 10px)",
                      }}>
                        <span style={{
                          position: "absolute", top: -21, left: -2, padding: "1px 7px", borderRadius: 4,
                          backgroundColor: "rgba(5,150,105,0.95)", color: "#fff", fontSize: 10, fontWeight: 700, whiteSpace: "nowrap",
                        }}>
                          ✓ 原识别位已恢复常态
                        </span>
                      </div>
                      {hasResidualRisk && (
                        <div style={{
                          position: "absolute", left: "66%", top: "58%", width: "13%", height: "16%",
                          border: "2px dashed #F59E0B", borderRadius: 5, pointerEvents: "none",
                          backgroundColor: "rgba(245,158,11,0.18)",
                          animation: "v20AiDiffPulse 1.8s ease-in-out infinite",
                        }}>
                          <span style={{
                            position: "absolute", top: -21, left: -2, padding: "1px 7px", borderRadius: 4,
                            backgroundColor: "rgba(217,119,6,0.95)", color: "#fff", fontSize: 10, fontWeight: 700, whiteSpace: "nowrap",
                          }}>
                            ⚠️ 复检疑似残留
                          </span>
                        </div>
                      )}
                      <div style={{
                        position: "absolute", bottom: 8, left: 8, right: 8,
                        padding: "4px 9px", borderRadius: 7, pointerEvents: "none",
                        backgroundColor: "rgba(15,23,42,0.82)",
                        backdropFilter: "blur(8px)", WebkitBackdropFilter: "blur(8px)",
                        border: hasResidualRisk ? "1px solid rgba(245,158,11,0.55)" : "1px solid rgba(16,185,129,0.55)",
                        color: "#F8FAFC", fontSize: 10.5, fontWeight: 600,
                        display: "inline-flex", alignItems: "center", gap: 5,
                      }}>
                        <span style={{ color: hasResidualRisk ? "#FBBF24" : "#34D399", fontWeight: 800 }}>✦</span>
                        <span>
                          {hasResidualRisk
                            ? "AI 同机位复核：最新帧复检出疑似残留目标，建议退回或派外场"
                            : "AI 同机位复核：原识别位目标已消失，路面恢复常态"}
                        </span>
                      </div>
                    </>
                  )}
                  {!isSameCamera && (
                    <div style={{
                      position: "absolute", bottom: 8, left: 8, right: 8,
                      padding: "4px 9px", borderRadius: 7, pointerEvents: "none",
                      backgroundColor: "rgba(15,23,42,0.82)",
                      backdropFilter: "blur(8px)", WebkitBackdropFilter: "blur(8px)",
                      border: "1px solid rgba(16,185,129,0.50)",
                      color: "#F8FAFC", fontSize: 10.5, fontWeight: 600,
                      display: "inline-flex", alignItems: "center", gap: 5,
                    }}>
                      <span style={{ color: "#34D399", fontWeight: 800 }}>✦</span>
                      <span>AI 跨视角语义核验：非同机位实拍不映射原坐标框 · 现场环境特征一致，主体问题已清理</span>
                    </div>
                  )}
                  <span style={{ position: "absolute", top: 8, right: 8, padding: "3px 9px", borderRadius: 6, backgroundColor: "rgba(15,23,42,0.75)", color: "#fff", fontSize: 11, fontWeight: 700 }}>
                    ② {effectiveRightLabel}
                  </span>
                </div>
              </div>
            )}
          </Card>

          {/* 下半区：处置图片 & 外场核查凭证（支持多轮次胶囊回溯，无杂乱流水账！） */}
          <Card style={{ padding: 12, flex: 1, display: "flex", flexDirection: "column", gap: 10 }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
              <div style={{ display: "flex", alignItems: "center", gap: 7 }}>
                <span style={{ width: 3.5, height: 14, borderRadius: 2, backgroundColor: T.green }} />
                <span style={{ fontSize: 13, fontWeight: 800, color: T.text }}>
                  处置图片与现场实勘凭证
                </span>
                <span style={{ fontSize: 11, color: T.textMuted }}>
                  · 标准：{stdRow?.materials || "整改前后同角度对比清晰"}
                </span>
              </div>

              {/* 多轮打回胶囊切换条（当存在多轮重办时清晰回溯每一轮照片与打回原因！） */}
              {cur.rounds.length > 1 && (
                <div style={{ display: "inline-flex", gap: 5, alignItems: "center" }}>
                  {[...cur.rounds].reverse().map(r => {
                    const isLatest = r.round === maxRound
                    const on = selectedRoundNo === r.round
                    return (
                      <button
                        key={r.round}
                        type="button"
                        onClick={() => {
                          setSelectedRoundNo(r.round)
                          setSelectedRoundImgIdx(0)
                          switchRightTarget("dispose")
                        }}
                        style={{
                          padding: "3px 10px", borderRadius: 999, fontSize: 11, fontWeight: 700, cursor: "pointer",
                          backgroundColor: on ? (isLatest ? T.green : T.amber) : T.card2,
                          color: on ? "#fff" : T.textSub,
                          border: `1px solid ${on ? "transparent" : T.border}`,
                        }}
                      >
                        第 {r.round} 轮 · {isLatest ? "当前待审" : "曾退回重做"}
                      </button>
                    )
                  })}
                </div>
              )}
            </div>

            {/* 当前选中轮次：左「责任单位处置提交卡」 + 右(若有)「外场督察核查上报卡」 */}
            <div style={{ display: "grid", gridTemplateColumns: cur.fieldReturns.length > 0 ? "1fr 1fr" : "1fr", gap: 10 }}>
              {/* 1. 责任单位处置提交卡 */}
              <div
                style={{
                  padding: "10px 12px", borderRadius: 10,
                  backgroundColor: withAlpha(T.green, 0.05), border: `1px solid ${withAlpha(T.green, 0.24)}`,
                  display: "flex", flexDirection: "column", gap: 8,
                }}
              >
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6 }}>
                  <span style={{ fontSize: 12, fontWeight: 800, color: T.text }}>
                    🟢 处置人提交（第 {activeRoundObj?.round ?? 1} / {maxRound} 轮）
                  </span>
                  <span style={{ fontSize: 10.5, fontFamily: T.mono, color: T.textMuted }}>
                    {activeRoundObj ? `${t.accounts.find(a => a.id === activeRoundObj.handlerId)?.name ?? "处置员"} · ${fmtTime(activeRoundObj.at)}` : "—"}
                  </span>
                </div>

                {activeRoundImgs.length > 0 && (
                  <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                    {activeRoundImgs.map((u, idx) => {
                      const picked = compareRightTarget === "dispose" && safeRoundImgIdx === idx
                      return (
                        <div
                          key={`${u}-${idx}`}
                          onClick={() => {
                            setSelectedRoundImgIdx(idx)
                            switchRightTarget("dispose")
                          }}
                          title="点击投射至上方主对比视窗"
                          style={{
                            position: "relative", width: 88, height: 60, borderRadius: 7, overflow: "hidden", cursor: "pointer",
                            border: picked ? `2.5px solid ${T.green}` : `1px solid ${T.border}`,
                          }}
                        >
                          <img src={assetUrl(u)} alt="" onError={handleImgError} style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }} />
                          <span style={{ position: "absolute", bottom: 2, right: 3, fontSize: 9.5, padding: "0 4px", borderRadius: 3, backgroundColor: "rgba(15,23,42,0.7)", color: "#fff" }}>
                            对比
                          </span>
                        </div>
                      )
                    })}
                  </div>
                )}

                <div style={{ fontSize: 12, color: T.textSub, lineHeight: 1.55 }}>
                  <b>处置说明：</b>{activeRoundObj?.note ?? "暂无处置说明"}
                </div>

                {/* 若当前查看的是历史被打回轮次，直接在此卡片内联展示当时被打回的原因！ */}
                {roundRejectLog && (
                  <div
                    style={{
                      padding: "7px 9px", borderRadius: 7,
                      backgroundColor: withAlpha(T.red, 0.08), border: `1px solid ${withAlpha(T.red, 0.28)}`,
                      fontSize: 11.5, color: T.red, lineHeight: 1.5,
                    }}
                  >
                    <b>本轮退回记录（{roundRejectLog.actorName} · {fmtTime(roundRejectLog.at)}）：</b>
                    {roundRejectLog.note}
                  </div>
                )}
              </div>

              {/* 2. 外场督察核查上报卡（仅当存在外场核查记录时并列呈现！） */}
              {cur.fieldReturns.length > 0 && (
                <div
                  style={{
                    padding: "10px 12px", borderRadius: 10,
                    backgroundColor: withAlpha(T.purple, 0.06), border: `1px solid ${withAlpha(T.purple, 0.26)}`,
                    display: "flex", flexDirection: "column", gap: 8,
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6 }}>
                    <span style={{ fontSize: 12, fontWeight: 800, color: T.purple }}>
                      🟣 外场核查上报（共 {cur.fieldReturns.length} 次实勘）
                    </span>
                    <span style={{ fontSize: 10.5, fontFamily: T.mono, color: T.textMuted }}>
                      {latestField ? `${latestField.byName} · ${fmtTime(latestField.at)}` : ""}
                    </span>
                  </div>

                  {latestField && latestField.imgs.length > 0 && (
                    <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                      {latestField.imgs.map((u, idx) => (
                        <div
                          key={idx}
                          onClick={() => switchRightTarget("field")}
                          title="点击投射至上方主对比视窗"
                          style={{
                            position: "relative", width: 88, height: 60, borderRadius: 7, overflow: "hidden", cursor: "pointer",
                            border: compareRightTarget === "field" ? `2.5px solid ${T.purple}` : `1px solid ${T.border}`,
                          }}
                        >
                          <img src={assetUrl(u)} alt="" onError={handleImgError} style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }} />
                          <span style={{ position: "absolute", bottom: 2, right: 3, fontSize: 9.5, padding: "0 4px", borderRadius: 3, backgroundColor: "rgba(15,23,42,0.7)", color: "#fff" }}>
                            对比
                          </span>
                        </div>
                      ))}
                    </div>
                  )}

                  <div style={{ fontSize: 12, color: T.textSub, lineHeight: 1.55 }}>
                    <b>现场实勘反馈：</b>{latestField?.note}
                  </div>
                </div>
              )}
            </div>
          </Card>
        </div>

        {/* ═══════════════ 右栏：✦ AI 验收建议智能体卡 + 上轮退回要求对照(若有) + 底部裁定 ═══════════════ */}
        <Card style={{ display: "flex", flexDirection: "column", overflowY: "auto", padding: 14, gap: 10, minHeight: 0 }}>
          <style>{`
            @keyframes v20AiAgentDot {
              0%, 100% { box-shadow: 0 0 0 0 rgba(50,109,255,0.45); opacity: 1; }
              50% { box-shadow: 0 0 0 5px rgba(50,109,255,0.0); opacity: 0.72; }
            }
            @keyframes v20AiWarnDot {
              0%, 100% { box-shadow: 0 0 0 0 rgba(245,158,11,0.50); opacity: 1; }
              50% { box-shadow: 0 0 0 5px rgba(245,158,11,0.0); opacity: 0.72; }
            }
          `}</style>
          {/* ✦ AI 验收建议智能体引擎卡（严格与左侧同机位残留检测结论同步） */}
          <div
            style={{
              padding: "12px 13px",
              borderRadius: 11,
              background: hasResidualRisk
                ? "linear-gradient(135deg, rgba(245,158,11,0.08) 0%, rgba(239,68,68,0.05) 100%)"
                : "linear-gradient(135deg, rgba(50,109,255,0.07) 0%, rgba(16,185,129,0.06) 55%, rgba(124,58,237,0.06) 100%)",
              border: hasResidualRisk
                ? "1px solid rgba(245,158,11,0.42)"
                : "1px solid rgba(99,102,241,0.34)",
              boxShadow: hasResidualRisk
                ? "0 4px 14px rgba(245,158,11,0.08)"
                : "0 4px 16px rgba(50,109,255,0.08)",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6, marginBottom: 7 }}>
              <div style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                <span
                  style={{
                    width: 7, height: 7, borderRadius: "50%",
                    backgroundColor: hasResidualRisk ? "#F59E0B" : "#326DFF",
                    animation: hasResidualRisk ? "v20AiWarnDot 1.8s ease-in-out infinite" : "v20AiAgentDot 2.1s ease-in-out infinite",
                    flexShrink: 0,
                  }}
                />
                <span style={{ fontSize: 13, fontWeight: 800, color: T.text }}>✦ AI 验收建议</span>
              </div>
              <span style={{ fontSize: 10.5, fontWeight: 700, color: hasResidualRisk ? T.amber : T.green }}>
                {hasCamera ? (isSameCamera ? "同机位实时复核" : "跨视角语义复核") : "无相机图文语义核验"}
              </span>
            </div>

            {/* 主结论行（严格对齐左侧 AI 视觉结论） */}
            <div
              style={{
                fontSize: 12.5, fontWeight: 800, lineHeight: 1.5,
                color: hasResidualRisk ? "#D97706" : "#059669",
              }}
            >
              {hasCamera
                ? hasResidualRisk
                  ? "⚠️ 检出疑似残留 · 需人工确认"
                  : "✦ 建议确认结案"
                : hasResidualRisk
                  ? "⚠️ 疑似仍有未清隐患 · 需人工确认"
                  : "✦ 建议确认结案"}
            </div>

            {/* 有相机件：2 行结构化微条目 */}
            {hasCamera && (
              <div style={{ marginTop: 8, display: "flex", flexDirection: "column", gap: 5 }}>
                {hasResidualRisk ? (
                  <>
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, fontSize: 11.5, padding: "4px 8px", borderRadius: 6, backgroundColor: "rgba(255,255,255,0.55)", border: `1px solid ${T.border}` }}>
                      <span style={{ color: T.textSub }}>原识别位复检</span>
                      <span style={{ color: "#059669", fontWeight: 700 }}>✓ 已恢复常态</span>
                    </div>
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, fontSize: 11.5, padding: "4px 8px", borderRadius: 6, backgroundColor: "rgba(245,158,11,0.10)", border: "1px solid rgba(245,158,11,0.34)" }}>
                      <span style={{ color: T.textSub }}>周边边缘扫描</span>
                      <span style={{ color: "#D97706", fontWeight: 700 }}>⚠️ 右侧疑似残留 1 处</span>
                    </div>
                  </>
                ) : (
                  <>
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, fontSize: 11.5, padding: "4px 8px", borderRadius: 6, backgroundColor: "rgba(255,255,255,0.55)", border: `1px solid ${T.border}` }}>
                      <span style={{ color: T.textSub }}>原识别位复检</span>
                      <span style={{ color: "#059669", fontWeight: 700 }}>✓ 目标已消失，路面恢复常态</span>
                    </div>
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, fontSize: 11.5, padding: "4px 8px", borderRadius: 6, backgroundColor: "rgba(255,255,255,0.55)", border: `1px solid ${T.border}` }}>
                      <span style={{ color: T.textSub }}>周边边缘扫描</span>
                      <span style={{ color: "#059669", fontWeight: 700 }}>✓ 未见残留与二次回潮</span>
                    </div>
                  </>
                )}
              </div>
            )}

            {/* 无相机件：保留 3 项 AI 无相机图文语义核验 */}
            {!hasCamera && (
              <div
                style={{
                  marginTop: 9, paddingTop: 8, borderTop: `1px dashed ${withAlpha(T.primary, 0.24)}`,
                  display: "flex", flexDirection: "column", gap: 6,
                }}
              >
                <div style={{ fontSize: 11.5, fontWeight: 800, color: T.text }}>
                  ✦ AI 无相机图文语义核验（3 项）
                </div>
                <div style={{ display: "flex", alignItems: "flex-start", gap: 6, fontSize: 11.5, lineHeight: 1.5 }}>
                  <span style={{ color: hasResidualRisk ? T.amber : T.green, fontWeight: 800, flexShrink: 0 }}>
                    {hasResidualRisk ? "⚠" : "✓"}
                  </span>
                  <div style={{ color: T.textSub }}>
                    <b style={{ color: T.text }}>场景环境一致性</b>：比对上报图与处置图建筑/路面参照物特征（
                    <span style={{ color: hasResidualRisk ? T.amber : T.green, fontWeight: 700 }}>
                      {hasResidualRisk ? "建议核实" : "匹配"}
                    </span>
                    ）
                  </div>
                </div>
                <div style={{ display: "flex", alignItems: "flex-start", gap: 6, fontSize: 11.5, lineHeight: 1.5 }}>
                  <span style={{ color: hasResidualRisk ? T.amber : T.green, fontWeight: 800, flexShrink: 0 }}>
                    {hasResidualRisk ? "⚠" : "✓"}
                  </span>
                  <div style={{ color: T.textSub }}>
                    <b style={{ color: T.text }}>整改结果判别</b>：
                    {hasResidualRisk
                      ? "识别处置图仍存在未清隐患，请对照上轮退回要求重点复核"
                      : "识别处置图主体问题已清理"}
                  </div>
                </div>
                <div style={{ display: "flex", alignItems: "flex-start", gap: 6, fontSize: 11.5, lineHeight: 1.5 }}>
                  <span style={{ color: T.green, fontWeight: 800, flexShrink: 0 }}>✓</span>
                  <div style={{ color: T.textSub }}>
                    <b style={{ color: T.text }}>照片真实性与时效</b>：非翻拍校验通过 · 拍摄时间晚于派发时间
                  </div>
                </div>
              </div>
            )}

            {/* 底部极轻追问入口：联动全局 AI 副驾驶 */}
            <button
              type="button"
              onClick={() => {
                window.dispatchEvent(
                  new CustomEvent("v20-open-copilot", {
                    detail: {
                      prompt: `核对 #${cur.id}（${cur.locationDesc || cur.type.minor}）近 7 天退回与复发记录`,
                    },
                  }),
                )
              }}
              style={{
                marginTop: 9,
                width: "100%",
                padding: "6px 9px",
                borderRadius: 7,
                border: `1px dashed ${withAlpha(T.primary, 0.34)}`,
                backgroundColor: withAlpha(T.primary, 0.05),
                color: T.primary,
                fontSize: 11,
                fontWeight: 700,
                cursor: "pointer",
                textAlign: "left",
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 6,
              }}
            >
              <span>✦ 问问 AI：核对本点位近 7 天退回与复发记录</span>
              <span style={{ flexShrink: 0 }}>›</span>
            </button>
          </div>

          {/* 若存在历史退回重办，高亮显示上轮退回要求供核查员逐项核销！ */}
          {latestHistoryRejectLog && (
            <div
              style={{
                padding: "10px 12px", borderRadius: 9,
                backgroundColor: withAlpha(T.red, 0.06), border: `1px solid ${withAlpha(T.red, 0.26)}`,
                fontSize: 11.5, lineHeight: 1.55,
              }}
            >
              <div style={{ fontWeight: 800, color: T.red, marginBottom: 3 }}>
                📌 上轮退回要求对照（第 {latestHistoryRejectLog.round} 轮 · {latestHistoryRejectLog.actorName}）
              </div>
              <div style={{ color: T.text }}>{latestHistoryRejectLog.note}</div>
            </div>
          )}

          {/* 紧凑核查计时与 SLA 状态卡 */}
          <div
            style={{
              padding: "9px 11px", borderRadius: 9, border: `1px solid ${T.border}`,
              backgroundColor: T.card2, display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, fontSize: 11.5,
            }}
          >
            <div>
              <div style={{ fontSize: 10.5, color: T.textMuted }}>本轮核查计时</div>
              <div style={{ fontWeight: 700, color: pausedSeg ? T.amber : T.text, marginTop: 2, fontFamily: T.mono }}>
                {pausedSeg ? `已暂停 (${pausedSeg.pausedBy})` : openSegs.length ? fmtDur(currentOpenMs(cur)) : "未起算"}
              </div>
            </div>
            <div>
              <div style={{ fontSize: 10.5, color: T.textMuted }}>SLA 考核状态</div>
              <div style={{ fontWeight: 700, color: st.over ? T.red : st.warn ? T.amber : T.green, marginTop: 2 }}>
                {st.label}
              </div>
            </div>
          </div>

          {/* 底部常驻裁定动作组 */}
          <div style={{ marginTop: "auto" }}>
            {renderDecision()}
          </div>
        </Card>
      </div>

      {/* 对照放大看弹窗：同机位固定相机使用卷帘精比；非同机位手机实拍使用高清并排双图且不叠加原坐标框 */}
      {zoomModalOpen && (
        <div
          onClick={() => setZoomModalOpen(false)}
          style={{
            position: "fixed", inset: 0, zIndex: 9995, backgroundColor: "rgba(10,16,34,0.72)",
            backdropFilter: "blur(4px)", display: "flex", alignItems: "center", justifyContent: "center", padding: 24,
          }}
        >
          <div
            onClick={e => e.stopPropagation()}
            style={{
              width: 920, maxWidth: "95vw", backgroundColor: T.panelSolid, borderRadius: 16,
              padding: "18px 20px 20px", border: `1px solid ${T.border}`, boxShadow: T.shadowLg,
            }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 12 }}>
              <div>
                <div style={{ fontSize: 16, fontWeight: 800, color: T.text }}>
                  对照放大看 · {isSameCamera ? "发生中 vs 相机最新" : `${hasCamera ? "发生原图" : "上报发生原图"} vs ${effectiveRightLabel}`}
                </div>
                <div style={{ fontSize: 12, color: T.textMuted, marginTop: 4 }}>
                  {isSameCamera
                    ? "同机位固定相机前后对比，左右拖动分割线查看原识别位恢复情况。"
                    : "非同机位手机实拍采用高清并排双图对照，不映射固定相机坐标框。"}
                </div>
              </div>
              <div style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
                <button
                  type="button"
                  onClick={() => setZoomModalOpen(false)}
                  style={{ border: "none", background: "transparent", fontSize: 13, fontWeight: 700, color: T.primary, cursor: "pointer", padding: "4px 8px" }}
                >
                  关闭
                </button>
              </div>
            </div>

            {isSameCamera ? (
              <BeforeAfterSlider
                leftUrl={beforeUrl}
                rightUrl={effectiveRightUrl}
                leftLabel="发生中"
                rightLabel={effectiveRightLabel}
                eventMinor={cur.type.minor}
                isSameCamera={true}
                leftHasCamera={hasCamera}
                showAiDiff={true}
                hasResidualRisk={hasResidualRisk}
                height={460}
                split={sliderPct}
                onSplitChange={setSliderPct}
              />
            ) : (
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
                <div style={{ position: "relative", height: 420, borderRadius: 10, overflow: "hidden", border: `1px solid ${T.border}`, backgroundColor: "#0F172A" }}>
                  <img src={assetUrl(beforeUrl)} alt="" onError={handleImgError} style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }} />
                  {hasCamera && (
                    <div style={{
                      position: "absolute", left: "44%", top: "42%", width: "20%", height: "26%",
                      border: "2.2px solid #EF4444", borderRadius: 5, boxShadow: "inset 0 0 14px rgba(239,68,68,0.22)", pointerEvents: "none",
                    }}>
                      <span style={{
                        position: "absolute", top: -20, left: -2, padding: "1px 7px", borderRadius: 4,
                        backgroundColor: "#EF4444", color: "#fff", fontSize: 10, fontWeight: 700, whiteSpace: "nowrap",
                      }}>
                        {cur.type.minor}
                      </span>
                    </div>
                  )}
                  <span style={{ position: "absolute", top: 10, left: 10, padding: "3px 10px", borderRadius: 6, backgroundColor: "rgba(15,23,42,0.78)", color: "#fff", fontSize: 11.5, fontWeight: 700 }}>
                    ① {hasCamera ? "事件发生抓拍" : `上报发生原图 (${cur.source})`}
                  </span>
                </div>
                <div style={{ position: "relative", height: 420, borderRadius: 10, overflow: "hidden", border: `1px solid ${withAlpha(T.green, 0.38)}`, backgroundColor: "#0F172A" }}>
                  <img src={assetUrl(effectiveRightUrl)} alt="" onError={handleImgError} style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }} />
                  <div style={{
                    position: "absolute", bottom: 10, left: 10, right: 10,
                    padding: "5px 10px", borderRadius: 7, pointerEvents: "none",
                    backgroundColor: "rgba(15,23,42,0.84)",
                    backdropFilter: "blur(8px)", WebkitBackdropFilter: "blur(8px)",
                    border: "1px solid rgba(16,185,129,0.50)",
                    color: "#F8FAFC", fontSize: 11, fontWeight: 600,
                    display: "inline-flex", alignItems: "center", gap: 6,
                  }}>
                    <span style={{ color: "#34D399", fontWeight: 800 }}>✦</span>
                    <span>AI 跨视角语义核验：非同机位实拍不映射原坐标框 · 现场环境特征一致，主体问题已清理</span>
                  </div>
                  <span style={{ position: "absolute", top: 10, right: 10, padding: "3px 10px", borderRadius: 6, backgroundColor: "rgba(15,23,42,0.78)", color: "#fff", fontSize: 11.5, fontWeight: 700 }}>
                    ② {effectiveRightLabel}
                  </span>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* 按需查看位置/网格地图弹窗 */}
      {mapModalOpen && (
        <div
          onClick={() => setMapModalOpen(false)}
          style={{
            position: "fixed", inset: 0, zIndex: 9994, backgroundColor: "rgba(10,16,34,0.62)",
            backdropFilter: "blur(3px)", display: "flex", alignItems: "center", justifyContent: "center", padding: 24,
          }}
        >
          <div
            onClick={e => e.stopPropagation()}
            style={{ width: 760, maxWidth: "94vw", backgroundColor: T.panelSolid, borderRadius: 14, padding: 16, border: `1px solid ${T.border}`, boxShadow: T.shadowLg }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
              <span style={{ fontSize: 14, fontWeight: 800, color: T.text }}>
                📍 事件点位空间核实 · #{cur.id} {cur.locationDesc}
              </span>
              <button type="button" onClick={() => setMapModalOpen(false)} style={{ border: "none", background: "transparent", fontSize: 18, color: T.textMuted, cursor: "pointer" }}>×</button>
            </div>
            <CaseLocationMap tenant={t} c={cur} selectedOrgName={orgName(t, cur.orgId)} height={360} />
          </div>
        </div>
      )}
    </div>
  )
}

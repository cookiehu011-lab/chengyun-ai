// V2.0 待核查一屏办理详情页（1440×900 同屏双图对照 + 一屏裁定）
// - 左栏：左「事件发生时原图」vs 右「处置人上传图 | 当前相机抓拍 | 核查上报图」同屏并排对照 + 多租户兼容地图切换 + 人员提交分卡/留痕页签
// - 右栏：Agent 核查建议 + 紧凑 SLA 账本 + 按环节精准呈现的一屏裁定动作组
import { useEffect, useState, type CSSProperties, type ReactNode } from "react"
import type { CaseRec } from "../types"
import { SUBSTAGE_LABEL, RESULT_LABEL } from "../types"
import { useV20 } from "../store"
import { SAMPLE_IMGS } from "../seed"
import { fmtTime, assetUrl, handleImgError } from "../ui"
import {
  T, withAlpha, Card, SectionLabel, AgentJudgment, SubmissionCards, eventImage,
  type SubmitRec, type FieldReturnRec,
} from "../native"
import {
  currentOpenMs, slaStatus, handlerLabel, roundsLabel, orgName, can, voidOriginLabel, fmtDur,
  slaSummary, isOrgWide, isLocalLoopPath,
} from "./shared"
import CaseLocationMap, { DetailQueueStrip } from "./CaseLocationMap"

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
  backgroundColor: "transparent", border: `1px solid ${withAlpha(color, 0.35)}`,
  color: disabled ? T.textMuted : color, cursor: disabled ? "not-allowed" : "pointer",
  opacity: disabled ? 0.65 : 1,
})
const subActionBtn = (dotColor: string): CSSProperties => ({
  display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 6,
  width: "100%", padding: "7px 8px", backgroundColor: "var(--control-bg)",
  color: T.text, border: `1px solid ${T.border}`, borderRadius: 7,
  cursor: "pointer", fontSize: 11.5, fontWeight: 600, whiteSpace: "nowrap",
  boxShadow: `inset 2.5px 0 0 ${withAlpha(dotColor, 0.65)}`,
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

type VerifyRightSource = "after" | "camera" | "field"
type MediaMode = "compare" | "map"
type BottomTab = "submits" | "trace"
type SubActionKind = null | "rework" | "supplement" | "field" | "void"

export default function VerifyDetail({
  c,
  onBack,
  queueIds,
  onSelectCase,
}: {
  c: CaseRec
  onBack: () => void
  queueIds?: string[]
  onSelectCase?: (id: string) => void
}) {
  const { t, me, act } = useV20()
  const meId = me?.id
  const cur = t.cases.find(x => x.id === c.id) ?? c

  const [, setTick] = useState(0)
  useEffect(() => {
    const id = window.setInterval(() => setTick(x => (x + 1) % 10000), 1000)
    return () => window.clearInterval(id)
  }, [])

  const [mediaMode, setMediaMode] = useState<MediaMode>("compare")
  const [rightSrc, setRightSrc] = useState<VerifyRightSource>(() => (c.fieldReturns.length ? "field" : "after"))
  const [rightIdx, setRightIdx] = useState(0)
  const [bottomTab, setBottomTab] = useState<BottomTab>("submits")
  const [zoomOpen, setZoomOpen] = useState(false)

  // 裁定输入状态
  const [selfNote, setSelfNote] = useState("")
  const [closeNote, setCloseNote] = useState("")
  const [subAct, setSubAct] = useState<SubActionKind>(null)
  const [subActInput, setSubActInput] = useState("")
  const [supNote, setSupNote] = useState("")
  const [supImgs, setSupImgs] = useState<string[]>([])
  const [localNote, setLocalNote] = useState("")

  useEffect(() => {
    setMediaMode("compare")
    setSubAct(null); setSubActInput(""); setCloseNote(""); setSelfNote(""); setSupNote(""); setSupImgs([]); setLocalNote("")
    if (cur.fieldReturns.length) {
      setRightSrc("field")
      setRightIdx(Math.max(0, cur.fieldReturns[cur.fieldReturns.length - 1].imgs.length - 1))
    } else {
      setRightSrc("after")
      setRightIdx(0)
    }
  }, [cur.id, cur.subStage])

  const occur = cur.sources[0]
  const beforeUrl = occur?.imgs[0] ?? eventImage(cur.type.minor, "during")
  const cameraUrl = cur.camera ? eventImage(cur.type.minor, "after") : null
  const districtWide = !!me && isOrgWide(t, me.orgId)

  const latestRound = cur.rounds[cur.rounds.length - 1]
  const gridUrls = latestRound?.imgs ?? []
  const latestField = cur.fieldReturns[cur.fieldReturns.length - 1]
  const fieldUrls = latestField?.imgs ?? []

  const rightList =
    rightSrc === "after" ? gridUrls :
    rightSrc === "camera" ? (cameraUrl ? [cameraUrl] : []) :
    fieldUrls
  const safeRightIdx = Math.min(rightIdx, Math.max(0, rightList.length - 1))
  const activeRightUrl = rightList[safeRightIdx]

  const stdRow = t.stds.find(x => x.minor === cur.type.minor)

  const gridSubmits: SubmitRec[] = cur.rounds.map(r => ({
    by: t.accounts.find(a => a.id === r.handlerId)?.name ?? "处置员",
    time: fmtTime(r.at),
    note: r.note,
    imgs: r.imgs.length,
  }))
  const fieldRecs: FieldReturnRec[] = cur.fieldReturns.map(f => ({
    by: f.byName,
    time: fmtTime(f.at),
    feedback: f.note.includes("未恢复") ? "未恢复" : "已恢复",
    note: f.note,
    imgs: f.imgs.length,
  }))

  const st = slaStatus(t, cur)
  const wf = slaSummary(cur)
  const openSegs = cur.sla.filter(x => x.end === null)
  const pausedSeg = openSegs.find(x => x.pausedBy)
  const lvC = levelColor(cur.level)

  function renderDecision() {
    if (cur.subStage === "VERIFY_UNIT_SELF") {
      if (!can(t, meId, "verify:self_check")) {
        return <ReadonlyBox title="待责任单位自核查">由责任单位主管核对处置效果后再提交中心终审。</ReadonlyBox>
      }
      return (
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <div style={{ fontSize: 11.5, color: T.textSub, lineHeight: 1.55 }}>
            请对照左右处置前后影像确认是否达标：通过后申请结案；不通过则退回本单位一线重新处置。
          </div>
          <textarea value={selfNote} onChange={e => setSelfNote(e.target.value)} placeholder="自核退回原因（退回重办时必填）…" rows={2} style={inputBox} />
          <button type="button" style={solidBtn(T.green)} disabled={!meId} onClick={() => meId && act.selfCheckPass(cur.id, meId)}>
            ✓ 自核通过{can(t, meId, "verify:apply_close") ? "并申请结案" : ""}
          </button>
          <button type="button" style={ghostBtn(T.red, !selfNote.trim())} disabled={!selfNote.trim()} onClick={() => meId && act.selfCheckFail(cur.id, meId, selfNote.trim())}>
            自核不通过 · 退回一线重办
          </button>
        </div>
      )
    }

    if (cur.subStage === "VERIFY_WAIT_APPLY_CLOSE") {
      const ok = can(t, meId, "verify:apply_close")
      return (
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <div style={{ fontSize: 11.5, color: T.textSub, lineHeight: 1.6 }}>
            本单位一线已完成自核，请确认提交区级终审（进入中心 Agent 待核查池）。
          </div>
          <button type="button" style={solidBtn(T.primary, !ok)} disabled={!ok} onClick={() => meId && act.applyClose(cur.id, meId)}>
            提交结案申请
          </button>
        </div>
      )
    }

    if (cur.subStage === "VERIFY_DISTRICT_CLOSE") {
      if (!can(t, meId, "verify:approve_close")) {
        return <ReadonlyBox title="待上级审核结案">由中心核查坐席向 Agent 认领后终审裁定。</ReadonlyBox>
      }
      if (!cur.verifyReviewerId) {
        return (
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <div style={{ fontSize: 11.5, color: T.textSub, lineHeight: 1.6 }}>
              本案当前在 Agent 待核查池中尚未认领。请先点击认领后再执行终审裁定。
            </div>
            <button type="button" style={solidBtn(T.primary)} onClick={() => act.claimVerifyBatch()}>
              + 向 Agent 认领待核查
            </button>
          </div>
        )
      }
      if (cur.verifyReviewerId !== meId) {
        const n = t.accounts.find(a => a.id === cur.verifyReviewerId)?.name ?? "核查员"
        return <ReadonlyBox title={`已由 ${n} 认领核查`}>同一案件由认领坐席独立裁定，防止并发冲突。</ReadonlyBox>
      }

      if (subAct) {
        const metaMap = {
          rework: { title: "退回责任单位重新处置", ph: "请填写退回原因（必填），如：死角仍有残留垃圾…", color: T.red, btn: "确认退回重办" },
          supplement: { title: "退回要求补齐照片材料", ph: "请填写补拍要求（必填），补齐后将定向回流您的列表…", color: T.amber, btn: "确认要求补料" },
          field: { title: "派发外场核查（推送至治理 App 实勘）", ph: "请填写外场实勘重点要求（必填），期间核查计时自动暂停…", color: T.purple, btn: "派出外场核查任务" },
          void: { title: "发起核查期作废申请", ph: "请填写作废理由（必填），提交后进入待作废审核池…", color: T.amber, btn: "提交作废申请" },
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
                  if (subAct === "rework") act.closeRework(cur.id, v)
                  else if (subAct === "supplement") act.closeSupplement(cur.id, v)
                  else if (subAct === "field") act.closeAssignField(cur.id, v)
                  else if (subAct === "void" && meId) act.closeVoidApply(cur.id, meId, v)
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

      return (
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <input
            value={closeNote}
            onChange={e => setCloseNote(e.target.value)}
            placeholder="核查结案批注（选填，默认记录比对一致）…"
            style={{ ...inputBox, height: 32 }}
          />
          <button type="button" style={solidBtn(T.green)} onClick={() => act.closeApprove(cur.id, closeNote.trim() || undefined)}>
            ✓ 核查通过并结案归档
          </button>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 7 }}>
            <button type="button" style={subActionBtn(T.red)} onClick={() => setSubAct("rework")}>退回重办</button>
            <button type="button" style={subActionBtn(T.amber)} onClick={() => setSubAct("supplement")}>要求补齐材料</button>
            <button type="button" style={subActionBtn(T.purple)} onClick={() => setSubAct("field")}>派外场核查</button>
            <button type="button" style={subActionBtn(T.textMuted)} onClick={() => setSubAct("void")}>申请作废</button>
          </div>
        </div>
      )
    }

    if (cur.subStage === "VERIFY_WAIT_SUPPLEMENT") {
      return (
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <div style={{ padding: "8px 10px", borderRadius: 8, backgroundColor: withAlpha(T.amber, 0.08), border: `1px solid ${withAlpha(T.amber, 0.30)}` }}>
            <div style={{ fontSize: 11, fontWeight: 700, color: T.amber }}>中心退回补料要求</div>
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
                onClick={() => meId && act.submitSupplement(cur.id, meId, supNote.trim(), supImgs)}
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
            核查计时已自动暂停。外场核查员在「治理 App」拍照执行「核查上报」后，照片与实勘结论将自动回传至上方第四档影像并回流原核查人。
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
          <textarea value={localNote} onChange={e => setLocalNote(e.target.value)} placeholder="退回重办原因（不通过时必填）…" rows={2} style={inputBox} />
          <button type="button" style={solidBtn(T.green)} disabled={!meId} onClick={() => act.localConfirm(cur.id)}>
            ✓ 确认属地闭环结案
          </button>
          <div style={{ display: "grid", gridTemplateColumns: !districtWide && isLocalLoopPath(cur.path) && can(t, meId, "dispose:escalate") ? "1fr 1fr" : "1fr", gap: 7 }}>
            <button type="button" style={ghostBtn(T.red, !localNote.trim())} disabled={!localNote.trim()} onClick={() => act.localFail(cur.id, localNote.trim())}>
              退回一线重办
            </button>
            {!districtWide && isLocalLoopPath(cur.path) && can(t, meId, "dispose:escalate") && meId && (
              <button type="button" style={ghostBtn(T.purple)} onClick={() => act.escalate(cur.id, meId)}>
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
      {/* ① 顶栏 */}
      <div
        style={{
          padding: "9px 16px", borderBottom: `1px solid ${T.border}`, backgroundColor: T.card,
          boxShadow: T.shadow, flexShrink: 0, display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap",
        }}
      >
        <button type="button" onClick={onBack} style={{ background: "none", border: "none", cursor: "pointer", color: T.textSub, fontSize: 12, fontWeight: 700, padding: 0 }}>
          ← 返回待办
        </button>
        <span style={{ fontFamily: T.mono, fontSize: 12.5, fontWeight: 800, color: T.primary }}>#{cur.id}</span>
        <span style={{ fontSize: 12.5, fontWeight: 700, color: T.text }}>{cur.type.major} · {cur.type.minor}</span>
        <span style={pill(lvC)}>{cur.level}</span>
        <span style={pill(T.green)}>{SUBSTAGE_LABEL[cur.subStage]}</span>
        <span style={{ fontSize: 11.5, color: T.textMuted }}>承办：{orgName(t, cur.orgId)} · {roundsLabel(cur)}</span>
        <span style={{ marginLeft: "auto" }} />
        <DetailQueueStrip
          t={t}
          c={cur}
          queueIds={queueIds}
          onSelectCase={onSelectCase}
          onRelease={
            cur.subStage === "VERIFY_DISTRICT_CLOSE" && cur.verifyReviewerId === meId && !cur.isReflow
              ? () => { act.verifyCancelClaim(cur.id); onBack() }
              : undefined
          }
        />
      </div>

      {/* ② 一屏双栏主体：左栏双图同屏对比/地图（1fr） + 右栏 Agent 核查与裁定（392px） */}
      <div
        style={{
          flex: 1, display: "grid", gridTemplateColumns: "minmax(0, 1fr) 392px",
          maxWidth: 1380, margin: "0 auto", width: "100%",
          overflow: "hidden", gap: 12, padding: 12, minHeight: 0,
        }}
      >
        {/* ═══════════════ 左栏：前后同屏比图 / 位置地图 + 人员提交分卡 ═══════════════ */}
        <div style={{ overflowY: "auto", display: "flex", flexDirection: "column", gap: 10, minHeight: 0, paddingRight: 2 }}>
          <Card style={{ padding: 12, flexShrink: 0 }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, marginBottom: 10, flexWrap: "wrap" }}>
              <div style={{ display: "inline-flex", padding: 3, borderRadius: 8, backgroundColor: T.card2, border: `1px solid ${T.border}`, gap: 3 }}>
                <button
                  type="button"
                  onClick={() => setMediaMode("compare")}
                  style={{
                    padding: "4px 12px", borderRadius: 6, border: "none", fontSize: 12, fontWeight: 700, cursor: "pointer",
                    backgroundColor: mediaMode === "compare" ? T.primary : "transparent",
                    color: mediaMode === "compare" ? "#fff" : T.textSub,
                  }}
                >
                  📷 前后同屏核查比对
                </button>
                <button
                  type="button"
                  onClick={() => setMediaMode("map")}
                  style={{
                    padding: "4px 12px", borderRadius: 6, border: "none", fontSize: 12, fontWeight: 700, cursor: "pointer",
                    backgroundColor: mediaMode === "map" ? T.primary : "transparent",
                    color: mediaMode === "map" ? "#fff" : T.textSub,
                  }}
                >
                  📍 {t.meta.hasGridMap ? `网格定位地图（${cur.gridName || "责任网格"}）` : `位置电子地图（${cur.spatialUnit}）`}
                </button>
              </div>

              {mediaMode === "compare" && activeRightUrl && (
                <button
                  type="button"
                  onClick={() => setZoomOpen(true)}
                  style={{
                    padding: "4px 11px", borderRadius: 7, fontSize: 11.5, fontWeight: 700, cursor: "pointer",
                    color: T.primary, backgroundColor: withAlpha(T.primary, 0.08), border: `1px solid ${withAlpha(T.primary, 0.28)}`,
                  }}
                >
                  🔍 双图全屏放大精比
                </button>
              )}
            </div>

            {mediaMode === "map" ? (
              <CaseLocationMap
                tenant={t}
                c={cur}
                selectedOrgName={orgName(t, cur.orgId)}
                height={278}
              />
            ) : (
              /* 左右等高同屏双图比对：左固定发生时原图，右自由切换 处置上传 / 相机最新 / 核查上报 */
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                {/* 左窗：发生时原图 */}
                <div style={{ display: "flex", flexDirection: "column", gap: 6, minWidth: 0 }}>
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6, minHeight: 28 }}>
                    <span style={{ fontSize: 11.5, fontWeight: 800, color: T.red, whiteSpace: "nowrap", flexShrink: 0 }}>① 发生时原图</span>
                    <span style={{ fontSize: 10.5, fontFamily: T.mono, color: T.textMuted, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                      {cur.source} · {fmtTime(occur?.at ?? cur.createdAt)}
                    </span>
                  </div>
                  <div style={{ position: "relative", height: 244, borderRadius: 10, overflow: "hidden", border: `1px solid ${T.border}`, backgroundColor: "#0f172a" }}>
                    <img src={assetUrl(beforeUrl)} alt="" onError={handleImgError} style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }} />
                    <span style={{ position: "absolute", left: 8, bottom: 8, padding: "2px 8px", borderRadius: 5, backgroundColor: "rgba(15,23,42,0.72)", color: "#fff", fontSize: 10.5 }}>
                      📍 {cur.locationDesc}
                    </span>
                  </div>
                </div>

                {/* 右窗：核查三源切换 */}
                <div style={{ display: "flex", flexDirection: "column", gap: 6, minWidth: 0 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 4, minHeight: 28, flexWrap: "wrap" }}>
                    {([
                      { k: "after", label: `② 处置上传(${gridUrls.length})` },
                      { k: "camera", label: "③ 相机抓拍" },
                      { k: "field", label: `④ 核查上报(${fieldUrls.length})` },
                    ] as const).map(tb => {
                      const on = rightSrc === tb.k
                      return (
                        <button
                          key={tb.k}
                          type="button"
                          onClick={() => { setRightSrc(tb.k); setRightIdx(0) }}
                          style={{
                            padding: "2px 7px", borderRadius: 999, fontSize: 10.5, fontWeight: on ? 700 : 600, cursor: "pointer",
                            whiteSpace: "nowrap",
                            color: on ? T.green : T.textMuted,
                            backgroundColor: on ? withAlpha(T.green, 0.12) : "transparent",
                            border: `1px solid ${on ? withAlpha(T.green, 0.38) : T.border}`,
                          }}
                        >
                          {tb.label}
                        </button>
                      )
                    })}
                  </div>
                  {activeRightUrl ? (
                    <div style={{ position: "relative", height: 244, borderRadius: 10, overflow: "hidden", border: `1px solid ${withAlpha(T.green, 0.35)}`, backgroundColor: "#0f172a" }}>
                      <img src={assetUrl(activeRightUrl)} alt="" onError={handleImgError} style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }} />
                      <span style={{ position: "absolute", top: 8, right: 8, padding: "2px 8px", borderRadius: 999, backgroundColor: "rgba(15,23,42,0.72)", color: "#fff", fontSize: 10.5, fontFamily: T.mono }}>
                        {rightSrc === "after"
                          ? `第${latestRound?.round ?? 1}轮回传 · ${latestRound ? fmtTime(latestRound.at) : ""}`
                          : rightSrc === "camera"
                            ? `LIVE · ${cur.camera}`
                            : `外场实勘 · ${latestField ? fmtTime(latestField.at) : ""}`}
                      </span>
                      {rightList.length > 1 && (
                        <div style={{ position: "absolute", right: 8, bottom: 8, display: "flex", gap: 4 }}>
                          {rightList.map((_, i) => (
                            <button
                              key={i}
                              type="button"
                              onClick={() => setRightIdx(i)}
                              style={{
                                width: 22, height: 22, borderRadius: 5, border: "none", cursor: "pointer", fontSize: 10.5, fontWeight: 700,
                                backgroundColor: i === safeRightIdx ? T.primary : "rgba(15,23,42,0.65)", color: "#fff",
                              }}
                            >
                              {i + 1}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  ) : (
                    <div
                      style={{
                        height: 244, borderRadius: 10, border: `1px dashed ${T.border}`, backgroundColor: T.card2,
                        display: "grid", placeItems: "center", textAlign: "center", padding: 16,
                      }}
                    >
                      <div style={{ fontSize: 12, color: T.textMuted, lineHeight: 1.6 }}>
                        {rightSrc === "camera"
                          ? "本案为人工上报点位，无绑定相机实时抓拍画面"
                          : rightSrc === "field"
                            ? "尚未派发或回传外场核查照片（可在右侧点击「派外场核查」）"
                            : "暂无处置上传照片"}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* 结案核查标准条 */}
            <div
              style={{
                marginTop: 9, padding: "6px 11px", borderRadius: 8,
                backgroundColor: withAlpha(T.green, 0.06), border: `1px solid ${withAlpha(T.green, 0.20)}`,
                display: "flex", alignItems: "baseline", gap: 8, fontSize: 11.5,
              }}
            >
              <span style={{ fontWeight: 800, color: T.green, flexShrink: 0 }}>核查材料标准</span>
              <span style={{ color: T.textSub }}>{stdRow?.materials || "需提供同点位整改前后清晰对比照片，现场隐患完全消除"}</span>
            </div>
          </Card>

          {/* 左下页签：人员提交分卡（处置人回传 vs 外场核查上报） | SLA 账本与留痕 */}
          <Card style={{ padding: 12, flex: 1, display: "flex", flexDirection: "column", minHeight: 168 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 6, borderBottom: `1px solid ${T.border}`, paddingBottom: 8, marginBottom: 8 }}>
              <button
                type="button"
                onClick={() => setBottomTab("submits")}
                style={{
                  padding: "4px 12px", borderRadius: 6, border: "none", fontSize: 12, fontWeight: 700, cursor: "pointer",
                  backgroundColor: bottomTab === "submits" ? withAlpha(T.primary, 0.10) : "transparent",
                  color: bottomTab === "submits" ? T.primary : T.textMuted,
                }}
              >
                人员提交记录（处置 {gridSubmits.length} · 核查上报 {fieldRecs.length}）
              </button>
              <button
                type="button"
                onClick={() => setBottomTab("trace")}
                style={{
                  padding: "4px 12px", borderRadius: 6, border: "none", fontSize: 12, fontWeight: 700, cursor: "pointer",
                  backgroundColor: bottomTab === "trace" ? withAlpha(T.primary, 0.10) : "transparent",
                  color: bottomTab === "trace" ? T.primary : T.textMuted,
                }}
              >
                流转留痕 & SLA 账本（{cur.timeline.length}）
              </button>
            </div>

            {bottomTab === "submits" ? (
              <SubmissionCards
                gridSubmits={gridSubmits}
                fieldReturns={fieldRecs}
                onPick={grp => {
                  setMediaMode("compare")
                  if (grp === "after" && gridUrls.length) { setRightSrc("after"); setRightIdx(0) }
                  if (grp === "field" && fieldUrls.length) { setRightSrc("field"); setRightIdx(fieldUrls.length - 1) }
                }}
              />
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                <div style={{ display: "flex", gap: 14, padding: "6px 10px", borderRadius: 7, backgroundColor: T.card2, fontSize: 11.5, color: T.textSub }}>
                  <span>有效耗时：<b style={{ fontFamily: T.mono, color: T.text }}>{wf.effectiveText}</b></span>
                  <span>自然总时长：<b style={{ fontFamily: T.mono }}>{wf.totalText}</b></span>
                  <span>暂停扣除：<b style={{ color: T.amber }}>{wf.pausedText}</b></span>
                </div>
                {[...cur.timeline].reverse().map(e => (
                  <div key={e.id} style={{ display: "flex", alignItems: "baseline", gap: 8, fontSize: 11.5, padding: "5px 8px", borderRadius: 7, backgroundColor: T.card2 }}>
                    <span style={{ width: 6, height: 6, borderRadius: "50%", backgroundColor: T.primary, flexShrink: 0 }} />
                    <span style={{ fontWeight: 700, color: T.text }}>{e.action}</span>
                    <span style={{ color: T.textMuted }}>· {e.actorName}</span>
                    {e.detail && <span style={{ color: T.textSub, flex: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>— {e.detail}</span>}
                    <span style={{ fontFamily: T.mono, fontSize: 10.5, color: T.textMuted, marginLeft: "auto" }}>{fmtTime(e.at)}</span>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>

        {/* ═══════════════ 右栏：Agent 智能核查建议 + 一屏裁定区 ═══════════════ */}
        <Card style={{ display: "flex", flexDirection: "column", overflowY: "auto", padding: 14, gap: 10, minHeight: 0 }}>
          <AgentJudgment
            title="Agent 智能核查建议"
            suggestion={cur.aiVerdict?.suggestion ?? "建议人工核对同角度整改前后画面后确认结案"}
            basis={[
              { text: cur.aiVerdict?.text ?? `已归集发生时原图与第 ${latestRound?.round ?? 1} 轮处置上传照片，画面主体特征一致` },
              ...(cur.camera ? [{ text: `绑定相机（${cur.camera}）当前画面无新增同类异常目标` }] : []),
              ...(fieldRecs.length > 0 ? [{ text: `外场核查上报：${fieldRecs[fieldRecs.length - 1].by} 实勘确认「${fieldRecs[fieldRecs.length - 1].note}」` }] : []),
            ]}
          />

          {/* 紧凑环节与时限卡片 */}
          <div
            style={{
              padding: "9px 11px", borderRadius: 9, border: `1px solid ${T.border}`,
              backgroundColor: T.card2, display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, fontSize: 11.5,
            }}
          >
            <div>
              <div style={{ fontSize: 10.5, color: T.textMuted }}>当前核查计时</div>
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

          {/* 底部裁定动作区 */}
          <div style={{ marginTop: "auto" }}>
            {renderDecision()}
          </div>
        </Card>
      </div>

      {/* 双图全屏放大精比弹窗 */}
      {zoomOpen && (
        <div
          onClick={() => setZoomOpen(false)}
          style={{ position: "fixed", inset: 0, zIndex: 9995, backgroundColor: "rgba(10,16,34,0.82)", backdropFilter: "blur(4px)", display: "flex", alignItems: "center", justifyContent: "center", padding: 24 }}
        >
          <div
            onClick={e => e.stopPropagation()}
            style={{ width: 1080, maxWidth: "96vw", backgroundColor: T.panelSolid, borderRadius: 14, padding: 18, border: `1px solid ${T.border}` }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
              <span style={{ fontSize: 14, fontWeight: 800, color: T.text }}>双图同屏放大精比 · #{cur.id} {cur.type.minor}</span>
              <button type="button" onClick={() => setZoomOpen(false)} style={{ border: "none", background: "transparent", fontSize: 20, color: T.textMuted, cursor: "pointer" }}>×</button>
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 14 }}>
              <div>
                <div style={{ fontSize: 12, fontWeight: 700, color: T.red, marginBottom: 6 }}>① 事件发生时原图</div>
                <img src={assetUrl(beforeUrl)} alt="" onError={handleImgError} style={{ width: "100%", height: 390, objectFit: "cover", borderRadius: 10 }} />
              </div>
              <div>
                <div style={{ fontSize: 12, fontWeight: 700, color: T.green, marginBottom: 6 }}>
                  {rightSrc === "after" ? "② 处置人上传照片" : rightSrc === "camera" ? "③ 当前相机实时抓拍" : "④ 外场核查上报照片"}
                </div>
                {activeRightUrl && (
                  <img src={assetUrl(activeRightUrl)} alt="" onError={handleImgError} style={{ width: "100%", height: 390, objectFit: "cover", borderRadius: 10 }} />
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

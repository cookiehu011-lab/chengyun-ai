// V2.0 作废申请表单 — 受理/处置详情共用的作废原因下拉：选「其他」出现自定义输入；选「重复立案（关联保留主案）」出现选填主案号
import { useState, type CSSProperties } from "react"
import { useV20, VOID_REASON_OPTIONS } from "../store"
import { T } from "../native"

const areaStyle: CSSProperties = {
  width: "100%", boxSizing: "border-box", padding: "8px 10px", backgroundColor: T.card,
  border: `1px solid ${T.border}`, borderRadius: 6, color: T.text, fontSize: 12,
  resize: "none", fontFamily: "inherit", outline: "none",
}

const inputStyle: CSSProperties = {
  width: "100%", boxSizing: "border-box", padding: "5px 8px", border: `1px solid ${T.border}`,
  borderRadius: 5, fontSize: 12, color: T.text, backgroundColor: T.card, outline: "none",
}

const fieldLabel: CSSProperties = { fontSize: 11, color: T.textMuted, marginBottom: 4 }

const solidBtn = (color: string, ok: boolean): CSSProperties => ({
  width: "100%", padding: 11, backgroundColor: ok ? color : T.border,
  color: T.cardSolid, border: "none", borderRadius: 6,
  cursor: ok ? "pointer" : "not-allowed", fontSize: 13, fontWeight: 600,
})

const ghostBtn = (color: string, borderColor: string): CSSProperties => ({
  width: "100%", padding: 10, backgroundColor: "transparent", color,
  border: `1px solid ${borderColor}`, borderRadius: 6, cursor: "pointer", fontSize: 13,
})

export default function VoidApplyForm({ hint, submitLabel, accent, onSubmit, onCancel }: {
  hint: string
  submitLabel: string
  accent?: "amber" | "red"
  onSubmit: (reason: string, repeatMainNo?: string) => void
  onCancel: () => void
}) {
  const { t } = useV20()
  const [reason, setReason] = useState("")
  const [custom, setCustom] = useState("")
  const [repeatMainNo, setRepeatMainNo] = useState("")

  const isRepeat = reason === "重复立案（关联保留主案）"
  const finalReason = reason === "其他" ? custom.trim() : reason
  const mainNoTrim = repeatMainNo.trim()
  const mainNoUnknown = !!mainNoTrim && !t.cases.some(x => x.id === mainNoTrim)
  const color = accent === "red" ? T.red : T.amber

  return (
    <>
      <div style={{ fontSize: 11, color: T.textMuted, lineHeight: 1.6 }}>{hint}</div>
      <div>
        <div style={fieldLabel}>作废原因（必选）</div>
        <select value={reason} onChange={e => setReason(e.target.value)} style={inputStyle}>
          <option value="">请选择作废原因…</option>
          {VOID_REASON_OPTIONS.map(r => <option key={r} value={r}>{r}</option>)}
        </select>
      </div>
      {reason === "其他" && (
        <div>
          <div style={fieldLabel}>自定义原因（必填）</div>
          <textarea value={custom} onChange={e => setCustom(e.target.value)} placeholder="请输入作废原因…" rows={2} style={areaStyle} autoFocus />
        </div>
      )}
      {isRepeat && (
        <div>
          <div style={fieldLabel}>关联主案号（选填）</div>
          <input value={repeatMainNo} onChange={e => setRepeatMainNo(e.target.value)} placeholder="保留主案的案号，如 DC-2026-8002" style={inputStyle} />
          {mainNoUnknown && (
            <div style={{ fontSize: 10, color: T.amber, marginTop: 3, lineHeight: 1.5 }}>
              主案号在当前台账中未找到，请核对后填写或留空。
            </div>
          )}
          <div style={{ fontSize: 10, color: T.textMuted, marginTop: 3, lineHeight: 1.5 }}>
            按重复立案作废后，本案作为副案作废归档并保留与主案的关联。
          </div>
        </div>
      )}
      <button
        style={solidBtn(color, !!finalReason)}
        disabled={!finalReason}
        onClick={() => onSubmit(finalReason, isRepeat && mainNoTrim ? mainNoTrim : undefined)}
      >{submitLabel}</button>
      <button style={ghostBtn(T.textMuted, T.border)} onClick={onCancel}>取消</button>
    </>
  )
}

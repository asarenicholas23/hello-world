// Helpers for the TRC approval sheet (src/components/TrcApprovalSheet.jsx).
import { fmtDate } from './records'

export function approvalDate(a) {
  if (a.meeting_date) return fmtDate(new Date(`${a.meeting_date}T00:00:00`))
  if (a.completed_at) return fmtDate(a.completed_at)
  return ''
}

const PRINT_CSS = `
  @page { size: A4; margin: 18mm 16mm; }
  body { font-family: 'Times New Roman', Times, serif; color: #111; margin: 0; }
  .trc-sheet { font-size: 12pt; }
  .trc-sheet__head { text-align: center; font-weight: 700; text-decoration: underline; margin-bottom: 6px; }
  .trc-sheet__line { margin: 14px 0; display: flex; gap: 6px; align-items: baseline; }
  .trc-sheet__fill { flex: 1; border-bottom: 1px dotted #333; padding: 0 4px; min-height: 1.2em; }
  .trc-sheet__recommend { margin: 22px 0 14px; line-height: 2; }
  .trc-sheet__recommend .trc-sheet__fill { display: inline-block; min-width: 45%; }
  .trc-sheet__table { width: 100%; border-collapse: collapse; margin-top: 28px; font-size: 10.5pt; }
  .trc-sheet__table th, .trc-sheet__table td { border: 1px solid #333; padding: 4px 6px; text-align: left; vertical-align: middle; }
  .trc-sheet__sig { height: 34px; padding: 1px 4px !important; }
  .trc-sheet__sig img { max-height: 32px; max-width: 150px; object-fit: contain; display: block; }
`

export function printTrcApproval(node, approval) {
  if (!node) return
  const win = window.open('', '_blank', 'width=900,height=1000')
  if (!win) { alert('Please allow pop-ups for this site to print.'); return }
  const title = `EIA Approval Sheet — ${approval.facility_name}`.replace(/[<>&]/g, '')
  win.document.write(`<!DOCTYPE html><html><head><meta charset="utf-8"><title>${title}</title>
<style>${PRINT_CSS}</style></head><body>${node.outerHTML}</body></html>`)
  win.document.close()
  // Wait for the signature images before opening the print dialog.
  win.onload = () => setTimeout(() => win.print(), 300)
}

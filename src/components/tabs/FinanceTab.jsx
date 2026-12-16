import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Plus, Edit2, Trash2, AlertCircle, Paperclip, RotateCcw } from 'lucide-react'
import { paymentStatus, PAYMENT_STATUS_LABEL } from '../../utils/financeStatus'
import { listSubRecords, deleteSubRecord } from '../../firebase/subrecords'
import { fmtDate } from '../../utils/records'
import { facilityPath } from '../../utils/fileNumbers'
import { ADMIN_ROLES, hasFullDataAccess, paymentTypeLabel } from '../../data/constants'
import Spinner from '../Spinner'
import ActFinancePanel from '../ActFinancePanel'

export default function FinanceTab({ fileNumber, role, dataAccess, facility }) {
  const navigate = useNavigate()
  const [records, setRecords] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [deletingId, setDeletingId] = useState(null)

  useEffect(() => { load() }, [fileNumber])

  async function load() {
    setLoading(true)
    try { setRecords(await listSubRecords(fileNumber, 'finance')) }
    catch { setError('Failed to load finance records.') }
    finally { setLoading(false) }
  }

  async function handleDelete(id) {
    const rec = records.find((r) => r.id === id)
    const note = rec?.reissue_of
      ? '\n\nThis is a reissued invoice. The invoice it replaced will stay Expired; edit it afterwards if it should be unpaid again.'
      : rec?.replaced_by ? '\n\nThis invoice was reissued. The reissued invoice will no longer show a link back to it.' : ''
    if (!window.confirm(`Delete this finance record?\nThis cannot be undone.${note}`)) return
    setDeletingId(id)
    try {
      await deleteSubRecord(fileNumber, 'finance', id)
      setRecords((p) => p.filter((r) => r.id !== id).map((r) => (
        r.replaced_by === id ? { ...r, replaced_by: undefined } : r.reissue_of === id ? { ...r, reissue_of: undefined } : r
      )))
    } catch { alert('Failed to delete. Try again.') }
    finally { setDeletingId(null) }
  }

  const canEdit = hasFullDataAccess(role, dataAccess) || role === 'finance'
  // Records without payment_status are treated as paid (same rule as the rest of the app).
  const money = (n) => Number(n ?? 0).toLocaleString('en-GH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  const totals = records.reduce((t, r) => {
    const amt = Number(r.amount) || 0
    const st = paymentStatus(r)
    t[st] += amt
    t[`${st}Count`]++
    return t
  }, { paid: 0, unpaid: 0, expired: 0, paidCount: 0, unpaidCount: 0, expiredCount: 0 })
  const byId = new Map(records.map((r) => [r.id, r]))
  // "15 Jan 2026, GHS 2,000.00" for the linked invoice (amounts can differ).
  const shortDate = (id) => {
    const o = byId.get(id)
    return `${fmtDate(o?.date)}, ${o?.currency ?? 'GHS'} ${money(o?.amount)}`
  }
  const canDelete = ADMIN_ROLES.has(role) || role === 'finance'

  if (loading) return <div className="tab-loading"><Spinner size={24} /></div>
  if (error) return <div className="login-error" style={{ margin: '12px 0' }}><AlertCircle size={14} /> {error}</div>

  return (
    <div>
      {canEdit && (
        <div className="tab-toolbar">
          <button className="btn btn--primary btn--sm" onClick={() => navigate(facilityPath(fileNumber, '/finance/new'))}>
            <Plus size={14} /> Add Record
          </button>
        </div>
      )}

      <ActFinancePanel facility={facility} fileNumber={fileNumber} financeRecords={records} />

      {records.length > 0 && (
        <div className="finance-status-summary">
          <div className="finance-status-summary__item finance-status-summary__item--paid">
            <span className="finance-status-summary__label">Paid ({totals.paidCount})</span>
            <span className="finance-status-summary__value">GHS {money(totals.paid)}</span>
          </div>
          <div className={`finance-status-summary__item finance-status-summary__item--${totals.unpaidCount ? 'unpaid' : 'clear'}`}>
            <span className="finance-status-summary__label">Unpaid ({totals.unpaidCount})</span>
            <span className="finance-status-summary__value">GHS {money(totals.unpaid)}</span>
          </div>
          {totals.expiredCount > 0 && (
            <div className="finance-status-summary__item finance-status-summary__item--expired">
              <span className="finance-status-summary__label">Expired ({totals.expiredCount})</span>
              <span className="finance-status-summary__value">GHS {money(totals.expired)}</span>
            </div>
          )}
        </div>
      )}

      {records.length === 0 ? (
        <div className="tab-empty">No finance records yet.</div>
      ) : (
        <div className="record-list">
          {records.map((r) => (
            <div key={r.id} className={`record-item finance-record finance-record--${paymentStatus(r)}`}>
              <div className="record-item__header">
                <span className="record-item__title">
                  {r.currency} {money(r.amount)}
                </span>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  <span className={`finance-status-badge finance-status-badge--${paymentStatus(r)}`}>
                    {PAYMENT_STATUS_LABEL[paymentStatus(r)]}
                  </span>
                  {r.payment_type && <span className="record-badge" style={{ background: '#f3f4f6', color: '#374151' }}>{paymentTypeLabel(r)}</span>}
                </div>
              </div>
              <div className="record-item__meta">
                <span>Date: {fmtDate(r.date)}</span>
                {r.permit_number && <span>Permit: {r.permit_number}</span>}
                {r.reference_number && <span>Ref: {r.reference_number}</span>}
                {paymentStatus(r) === 'expired' && r.expired_on && <span>Expired: {fmtDate(r.expired_on)}</span>}
                {r.replaced_by && <span>Reissued: {byId.has(r.replaced_by) ? shortDate(r.replaced_by) : 'yes'}</span>}
                {r.reissue_of && <span>Reissue of: {byId.has(r.reissue_of) ? shortDate(r.reissue_of) : '—'}</span>}
              </div>
              {r.notes && <div className="record-item__note">{r.notes}</div>}
              {(r.invoice_url || r.receipt_url) && (
                <div className="record-item__attachments">
                  {r.invoice_url && (
                    <a href={r.invoice_url} target="_blank" rel="noopener noreferrer" className="attachment-link">
                      <Paperclip size={11} /> Invoice
                    </a>
                  )}
                  {r.receipt_url && (
                    <a href={r.receipt_url} target="_blank" rel="noopener noreferrer" className="attachment-link">
                      <Paperclip size={11} /> Receipt
                    </a>
                  )}
                </div>
              )}
              {canEdit && (
                <div className="record-item__actions">
                  <button className="btn btn--ghost btn--xs" onClick={() => navigate(facilityPath(fileNumber, `/finance/${r.id}/edit`))}>
                    <Edit2 size={12} /> Edit
                  </button>
                  {paymentStatus(r) !== 'paid' && !r.replaced_by && (
                    <button className="btn btn--ghost btn--xs" title="Mark this invoice expired and issue a new one"
                      onClick={() => navigate(facilityPath(fileNumber, '/finance/new'), { state: { reissueOf: r.id } })}>
                      <RotateCcw size={12} /> Expire &amp; reissue
                    </button>
                  )}
                  {canDelete && (
                    <button className="btn btn--ghost btn--xs btn--danger" onClick={() => handleDelete(r.id)} disabled={deletingId === r.id}>
                      <Trash2 size={12} /> {deletingId === r.id ? 'Deleting…' : 'Delete'}
                    </button>
                  )}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

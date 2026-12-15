import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Plus, Edit2, Trash2, AlertCircle, Paperclip } from 'lucide-react'
import { listSubRecords, deleteSubRecord } from '../../firebase/subrecords'
import { fmtDate } from '../../utils/records'
import { facilityPath } from '../../utils/fileNumbers'
import { ADMIN_ROLES, hasFullDataAccess } from '../../data/constants'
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
    if (!window.confirm('Delete this finance record?\nThis cannot be undone.')) return
    setDeletingId(id)
    try {
      await deleteSubRecord(fileNumber, 'finance', id)
      setRecords((p) => p.filter((r) => r.id !== id))
    } catch { alert('Failed to delete. Try again.') }
    finally { setDeletingId(null) }
  }

  const canEdit = hasFullDataAccess(role, dataAccess) || role === 'finance'
  // Records without payment_status are treated as paid (same rule as the rest of the app).
  const isPaid = (r) => (r.payment_status ?? 'paid') !== 'unpaid'
  const money = (n) => Number(n ?? 0).toLocaleString('en-GH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  const totals = records.reduce((t, r) => {
    const amt = Number(r.amount) || 0
    if (isPaid(r)) { t.paid += amt; t.paidCount++ } else { t.unpaid += amt; t.unpaidCount++ }
    return t
  }, { paid: 0, unpaid: 0, paidCount: 0, unpaidCount: 0 })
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
        </div>
      )}

      {records.length === 0 ? (
        <div className="tab-empty">No finance records yet.</div>
      ) : (
        <div className="record-list">
          {records.map((r) => (
            <div key={r.id} className={`record-item finance-record finance-record--${isPaid(r) ? 'paid' : 'unpaid'}`}>
              <div className="record-item__header">
                <span className="record-item__title">
                  {r.currency} {money(r.amount)}
                </span>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  <span className={`finance-status-badge finance-status-badge--${isPaid(r) ? 'paid' : 'unpaid'}`}>
                    {isPaid(r) ? 'Paid' : 'Unpaid'}
                  </span>
                  {r.payment_type && <span className="record-badge" style={{ background: '#f3f4f6', color: '#374151' }}>{r.payment_type}</span>}
                </div>
              </div>
              <div className="record-item__meta">
                <span>Date: {fmtDate(r.date)}</span>
                {r.permit_number && <span>Permit: {r.permit_number}</span>}
                {r.reference_number && <span>Ref: {r.reference_number}</span>}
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

import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Plus, Search, AlertCircle, PenTool } from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import { listTrcApprovals, signedCount, TRC_MANAGER_ROLES, TRC_MODES } from '../firebase/trcApprovals'
import TrcStatusBadge from '../components/TrcStatusBadge'
import { fmtDate } from '../utils/records'
import Spinner from '../components/Spinner'

export default function TrcApprovalsPage() {
  const navigate = useNavigate()
  const { user, role, isIT } = useAuth()
  const isManager = (TRC_MANAGER_ROLES.has(role) || isIT)

  const [items, setItems] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState('')

  useEffect(() => {
    listTrcApprovals()
      .then(setItems)
      .catch(() => setError('Failed to load TRC approvals.'))
      .finally(() => setLoading(false))
  }, [])

  const mine = items.filter((a) => a.status === 'pending' && (
    (a.signatory_uids?.includes(user.uid) && !a.signatures?.[user.uid])
    || (a.mode === 'bulk' && a.officer_in_charge_uid === user.uid)
  ))

  const shown = useMemo(() => {
    const q = search.trim().toLowerCase()
    return items.filter((a) =>
      (!status || a.status === status)
      && (!q || `${a.facility_name} ${a.facility_file_number ?? ''} ${a.proponent} ${a.location}`.toLowerCase().includes(q)))
  }, [items, search, status])

  function renderRow(a) {
    return (
      <div key={a.id} className="cross-record-item" onClick={() => navigate(`/trc-approvals/${a.id}`)}>
        <div className="cross-record__facility">
          {a.facility_file_number && <span className="file-num" style={{ fontSize: 12 }}>{a.facility_file_number}</span>}
          <span className="cross-record__facility-name">{a.facility_name}</span>
          <TrcStatusBadge approval={a} />
        </div>
        <div className="cross-record__body" style={{ flexDirection: 'column', alignItems: 'flex-start', gap: 2 }}>
          <span className="cross-record__primary">{a.undertaking || '—'}{a.location ? ` · ${a.location}` : ''}</span>
          <span className="cross-record__meta">
            {signedCount(a)} of {a.signatory_uids?.length ?? 0} signed · {TRC_MODES[a.mode]}
            {a.officer_in_charge_name ? ` · Officer in charge: ${a.officer_in_charge_name}` : ''}
            {' · '}{fmtDate(a.completed_at ?? a.created_at)}
          </span>
        </div>
      </div>
    )
  }

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <div className="page-title">TRC Approvals</div>
          <div className="page-subtitle">Internal EIA Technical Committee approval sheets, signed with officers' saved e-signatures.</div>
        </div>
        {isManager && (
          <button className="btn btn--primary" onClick={() => navigate('/trc-approvals/new')}>
            <Plus size={15} /> New approval
          </button>
        )}
      </div>

      {error && <div className="login-error"><AlertCircle size={14} /> {error}</div>}

      {loading ? <Spinner /> : (
        <>
          {mine.length > 0 && (
            <div className="card trc-mine">
              <div className="form-section-title" style={{ marginTop: 0 }}>
                <PenTool size={14} /> Waiting for you ({mine.length})
              </div>
              <div className="cross-record-list">
                {mine.map((a) => renderRow(a))}
              </div>
            </div>
          )}

          <div className="filter-bar">
            <div className="search-box" style={{ flex: 1 }}>
              <Search size={15} className="search-icon" />
              <input className="search-input" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search facility, file number, proponent, location" />
            </div>
            <div className="filter-group">
              <select className="select" value={status} onChange={(e) => setStatus(e.target.value)}>
                <option value="">All statuses</option>
                <option value="pending">Awaiting signatures</option>
                <option value="approved">Approved</option>
                <option value="cancelled">Cancelled</option>
              </select>
            </div>
          </div>

          {shown.length === 0 ? (
            <div className="empty-state">{items.length === 0 ? 'No TRC approvals yet.' : 'Nothing matches.'}</div>
          ) : (
            <div className="cross-record-list">
              {shown.map((a) => renderRow(a))}
            </div>
          )}
        </>
      )}
    </div>
  )
}

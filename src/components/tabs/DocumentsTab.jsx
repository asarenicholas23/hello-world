// Facility documents. For now: TRC (EIA Technical Committee) approval sheets
// linked to this facility. Other document types can be added as sections here.
import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Plus, Printer, FileSignature, AlertCircle } from 'lucide-react'
import { useAuth } from '../../context/AuthContext'
import { listTrcApprovalsForFacility, signedCount, TRC_MANAGER_ROLES } from '../../firebase/trcApprovals'
import TrcApprovalSheet from '../TrcApprovalSheet'
import { printTrcApproval } from '../../utils/trcSheet'
import TrcStatusBadge from '../TrcStatusBadge'
import { fmtDate } from '../../utils/records'
import Spinner from '../Spinner'

export default function DocumentsTab({ fileNumber }) {
  const navigate = useNavigate()
  const { role, isIT } = useAuth()
  const [approvals, setApprovals] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [printing, setPrinting] = useState(null)
  const printRef = useRef(null)

  useEffect(() => {
    listTrcApprovalsForFacility(fileNumber)
      .then(setApprovals)
      .catch(() => setError('Failed to load documents.'))
      .finally(() => setLoading(false))
  }, [fileNumber])

  // Render the chosen sheet off-screen, then print it.
  useEffect(() => {
    if (!printing || !printRef.current) return
    printTrcApproval(printRef.current, printing)
    setPrinting(null)
  }, [printing])

  if (loading) return <Spinner />

  return (
    <div>
      <div className="tab-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
        <div className="form-section-title" style={{ margin: 0 }}>
          <FileSignature size={14} /> TRC approval sheets
        </div>
        {(TRC_MANAGER_ROLES.has(role) || isIT) && (
          <button className="btn btn--primary btn--sm" onClick={() => navigate(`/trc-approvals/new?facility=${encodeURIComponent(fileNumber)}`)}>
            <Plus size={14} /> New TRC approval
          </button>
        )}
      </div>

      {error && <div className="login-error"><AlertCircle size={14} /> {error}</div>}

      {approvals.length === 0 ? (
        <div className="empty-state">No TRC approval sheets for this facility yet.</div>
      ) : (
        <div className="cross-record-list">
          {approvals.map((a) => (
            <div key={a.id} className="cross-record-item" onClick={() => navigate(`/trc-approvals/${a.id}`)}>
              <div className="cross-record__facility">
                <span className="cross-record__facility-name">EIA Approval Sheet</span>
                <TrcStatusBadge approval={a} />
              </div>
              <div className="cross-record__body" style={{ justifyContent: 'space-between' }}>
                <span className="cross-record__meta">
                  {signedCount(a)} of {a.signatory_uids?.length ?? 0} signed · {fmtDate(a.completed_at ?? a.created_at)}
                </span>
                <button
                  className="btn btn--ghost btn--xs"
                  onClick={(e) => { e.stopPropagation(); setPrinting(a) }}
                >
                  <Printer size={12} /> Print
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {printing && (
        <div style={{ position: 'absolute', left: -10000, top: 0 }} aria-hidden="true">
          <TrcApprovalSheet approval={printing} ref={printRef} />
        </div>
      )}
    </div>
  )
}

import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import {
  ArrowLeft, Printer, PenTool, CheckCheck, BellRing, Edit2, Ban, Trash2, Building2,
} from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import {
  getTrcApproval, signTrcApproval, approveAllTrc, remindUnsigned,
  cancelTrcApproval, deleteTrcApproval, signedCount, TRC_MANAGER_ROLES, TRC_MODES,
} from '../firebase/trcApprovals'
import TrcApprovalSheet from '../components/TrcApprovalSheet'
import { printTrcApproval } from '../utils/trcSheet'
import TrcStatusBadge from '../components/TrcStatusBadge'
import { fmtDate } from '../utils/records'
import { facilityPath } from '../utils/fileNumbers'
import Spinner from '../components/Spinner'

export default function TrcApprovalDetail() {
  const { id } = useParams()
  const navigate = useNavigate()
  const { user, staff, role, isIT } = useAuth()
  const sheetRef = useRef(null)

  const [a, setA] = useState(null)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const load = useCallback(() => getTrcApproval(id)
    .then((data) => {
      if (!data) setError('Approval not found.')
      setA(data)
    })
    .catch(() => setError('Failed to load this approval.'))
    .finally(() => setLoading(false)), [id])

  useEffect(() => { load() }, [load])

  if (loading) return <div className="page"><Spinner /></div>
  if (!a) return <div className="page"><div className="login-error">{error}</div></div>

  const actor = { uid: user.uid, name: staff?.name }
  const isManager = (TRC_MANAGER_ROLES.has(role) || isIT)
  const isOic = a.officer_in_charge_uid === user.uid
  const pending = a.status === 'pending'
  const iAmSignatory = a.signatory_uids.includes(user.uid)
  const iHaveSigned = Boolean(a.signatures?.[user.uid])
  const canSignSelf = pending && iAmSignatory && !iHaveSigned
  const canApproveAll = pending && (isManager || (isOic && a.mode === 'bulk'))
  const done = signedCount(a)
  const total = a.signatory_uids.length

  async function run(fn, okMsg) {
    setBusy(true); setError(''); setNotice('')
    try {
      const msg = await fn()
      setNotice(typeof msg === 'string' ? msg : okMsg)
      await load()
    } catch (err) {
      setError(err.message || 'Something went wrong.')
    } finally {
      setBusy(false)
    }
  }

  const handleSign = () => run(async () => {
    const complete = await signTrcApproval(a.id, actor)
    return complete ? 'Signed. That was the last signature — the sheet is approved.' : 'Your signature is on the sheet.'
  })

  const handleApproveAll = () => {
    const left = total - done
    if (!window.confirm(`Apply the saved signatures of the ${left} officer${left === 1 ? '' : 's'} who ${left === 1 ? 'has' : 'have'} not signed yet, and mark the sheet approved?`)) return
    run(() => approveAllTrc(a, actor), 'All signatures applied. The sheet is approved.')
  }

  const handleRemind = () => run(async () => {
    const n = await remindUnsigned(a)
    return `Reminder sent to ${n} officer${n === 1 ? '' : 's'}.`
  })

  const handleCancel = () => {
    if (!window.confirm('Cancel this approval? Officers will no longer be able to sign it.')) return
    run(() => cancelTrcApproval(a.id), 'Approval cancelled.')
  }

  async function handleDelete() {
    if (!window.confirm('Delete this approval sheet permanently?')) return
    setBusy(true)
    try {
      await deleteTrcApproval(a.id)
      navigate('/trc-approvals', { replace: true })
    } catch (err) {
      setError(err.message || 'Failed to delete.')
      setBusy(false)
    }
  }

  return (
    <div className="page">
      <button className="btn btn--ghost btn--sm btn--back" onClick={() => navigate('/trc-approvals')}>
        <ArrowLeft size={14} /> TRC Approvals
      </button>

      <div className="page-header" style={{ marginTop: 12 }}>
        <div>
          <div className="page-title">{a.facility_name}</div>
          <div className="page-subtitle" style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <TrcStatusBadge approval={a} />
            <span>{done} of {total} signed</span>
            <span>· {TRC_MODES[a.mode]}</span>
            {a.officer_in_charge_name && <span>· Officer in charge: {a.officer_in_charge_name}</span>}
          </div>
        </div>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {a.facility_file_number && (
            <button className="btn btn--ghost btn--sm" onClick={() => navigate(facilityPath(a.facility_file_number), { state: { tab: 'documents' } })}>
              <Building2 size={14} /> {a.facility_file_number}
            </button>
          )}
          <button className="btn btn--ghost btn--sm" onClick={() => printTrcApproval(sheetRef.current, a)}>
            <Printer size={14} /> Print / PDF
          </button>
        </div>
      </div>

      {error && <div className="login-error">{error}</div>}
      {notice && <div className="trc-notice">{notice}</div>}

      {(canSignSelf || canApproveAll || (pending && isManager)) && (
        <div className="card trc-actions">
          {canSignSelf && (
            <div className="trc-actions__primary">
              <div>
                <b>Your signature is requested.</b>
                <div className="form-hint" style={{ margin: 0 }}>Your saved e-signature from My Profile goes on the sheet.</div>
              </div>
              <button className="btn btn--primary" onClick={handleSign} disabled={busy}>
                <PenTool size={14} /> Sign
              </button>
            </div>
          )}
          <div className="trc-actions__row">
            {canApproveAll && (
              <button className={`btn ${canSignSelf ? 'btn--ghost' : 'btn--primary'} btn--sm`} onClick={handleApproveAll} disabled={busy}>
                <CheckCheck size={14} /> Approve all ({total - done} left)
              </button>
            )}
            {pending && isManager && (
              <>
                <button className="btn btn--ghost btn--sm" onClick={handleRemind} disabled={busy}>
                  <BellRing size={14} /> Remind unsigned
                </button>
                <button className="btn btn--ghost btn--sm" onClick={() => navigate(`/trc-approvals/${a.id}/edit`)} disabled={busy}>
                  <Edit2 size={14} /> Edit details
                </button>
                <button className="btn btn--ghost btn--sm btn--danger" onClick={handleCancel} disabled={busy}>
                  <Ban size={14} /> Cancel
                </button>
              </>
            )}
          </div>
        </div>
      )}

      <div className="card trc-progress">
        <div className="form-section-title" style={{ marginTop: 0 }}>Signatories</div>
        {a.signatories.map((s) => {
          const sig = a.signatures?.[s.uid]
          return (
            <div key={s.uid} className="trc-progress__row">
              <span className={`trc-dot${sig ? ' trc-dot--on' : ''}`} />
              <span className="trc-progress__name">{s.name}</span>
              <span className="trc-progress__rank">{s.rank}</span>
              <span className="trc-progress__when">
                {sig
                  ? `${sig.via === 'bulk' ? `Applied by ${sig.applied_by_name || 'approver'}` : 'Signed'} · ${fmtDate(sig.signed_at)}`
                  : a.status === 'pending' ? 'Waiting' : '—'}
              </span>
            </div>
          )
        })}
        <div className="form-hint" style={{ marginTop: 10 }}>
          Set up by {a.created_by_name || '—'} on {fmtDate(a.created_at)}
          {a.completed_at && <> · approved {fmtDate(a.completed_at)}</>}
        </div>
      </div>

      <div className="card trc-paper">
        <TrcApprovalSheet approval={a} ref={sheetRef} />
      </div>

      {isManager && (
        <div style={{ marginTop: 16 }}>
          <button className="btn btn--ghost btn--xs btn--danger" onClick={handleDelete} disabled={busy}>
            <Trash2 size={12} /> Delete approval
          </button>
        </div>
      )}
    </div>
  )
}

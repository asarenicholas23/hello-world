import { useEffect, useMemo, useState } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { ArrowLeft, Search, X, AlertTriangle, CheckSquare, Square } from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import { listFacilities, getFacility } from '../firebase/facilities'
import { listStaff } from '../firebase/staff'
import {
  createTrcApproval, getTrcApproval, updateTrcApprovalDetails,
  TRC_MANAGER_ROLES, TRC_MODES, sortByRank, staffRank,
} from '../firebase/trcApprovals'
import Spinner from '../components/Spinner'

const EMPTY = {
  facility_file_number: '', facility_name: '', proponent: '', address: '',
  location: '', undertaking: '', meeting_date: '',
  mode: 'bulk', officer_in_charge_uid: '',
}

function fromFacility(f) {
  return {
    facility_file_number: f.file_number,
    facility_name: f.name ?? '',
    proponent:     f.contact_person ?? '',
    address:       f.address ?? '',
    location:      f.location ?? '',
    undertaking:   f.type_of_undertaking ?? '',
  }
}

export default function TrcApprovalForm() {
  const { id } = useParams()
  const isEdit = Boolean(id)
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const { user, staff, role, isIT } = useAuth()

  const [form, setForm] = useState(EMPTY)
  const [staffList, setStaffList] = useState([])
  const [selected, setSelected] = useState(new Set())
  const [facilities, setFacilities] = useState(null)
  const [facilitySearch, setFacilitySearch] = useState('')
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }))

  useEffect(() => {
    async function load() {
      try {
        if (isEdit) {
          const a = await getTrcApproval(id)
          if (!a) { setError('Approval not found.'); return }
          setForm({ ...EMPTY, ...a, facility_file_number: a.facility_file_number ?? '' })
        } else {
          const people = await listStaff()
          // Finance staff are not on the technical committee.
          setStaffList(sortByRank(people.filter((s) => s.role && s.role !== 'finance')))
          const fileNumber = params.get('facility')
          if (fileNumber) {
            const f = await getFacility(fileNumber)
            if (f) setForm((prev) => ({ ...prev, ...fromFacility(f) }))
          }
        }
      } catch {
        setError('Failed to load. Check your connection and try again.')
      } finally {
        setLoading(false)
      }
    }
    load()
  }, [id, isEdit, params])

  async function openFacilitySearch(q) {
    setFacilitySearch(q)
    if (!facilities) setFacilities(await listFacilities())
  }

  const facilityMatches = useMemo(() => {
    const q = facilitySearch.trim().toLowerCase()
    if (!q || !facilities) return []
    return facilities
      .filter((f) => `${f.file_number} ${f.name ?? ''} ${f.location ?? ''}`.toLowerCase().includes(q))
      .slice(0, 8)
  }, [facilitySearch, facilities])

  function pickFacility(f) {
    setForm((prev) => ({ ...prev, ...fromFacility(f) }))
    setFacilitySearch('')
  }

  function unlinkFacility() {
    set('facility_file_number', '')
  }

  function toggle(uid) {
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(uid)) next.delete(uid)
      else next.add(uid)
      return next
    })
  }

  const chosen = staffList.filter((s) => selected.has(s.id))
  const missingSig = chosen.filter((s) => !s.signature_url)

  async function handleSubmit(e) {
    e.preventDefault()
    setError('')
    if (!form.facility_name.trim()) { setError('Enter the facility / undertaking name.'); return }
    if (!isEdit && chosen.length === 0) { setError('Choose at least one officer to sign.'); return }
    setSaving(true)
    try {
      if (isEdit) {
        await updateTrcApprovalDetails(id, form)
        navigate(`/trc-approvals/${id}`)
      } else {
        const oic = staffList.find((s) => s.id === form.officer_in_charge_uid)
        const newId = await createTrcApproval(
          { ...form, officer_in_charge_name: oic?.name ?? '' },
          chosen,
          { uid: user.uid, name: staff?.name },
        )
        navigate(`/trc-approvals/${newId}`, { replace: true })
      }
    } catch (err) {
      setError(err.message || 'Failed to save.')
      setSaving(false)
    }
  }

  if (!(TRC_MANAGER_ROLES.has(role) || isIT)) {
    return <div className="page"><div className="empty-state">Only the Area Head, Administrator or I.T can set up TRC approvals.</div></div>
  }
  if (loading) return <div className="page"><Spinner /></div>

  return (
    <div className="page">
      <button className="btn btn--ghost btn--sm btn--back" onClick={() => navigate(-1)}>
        <ArrowLeft size={14} /> Back
      </button>
      <div className="page-header" style={{ marginTop: 12 }}>
        <div className="page-title">{isEdit ? 'Edit TRC Approval' : 'New TRC Approval'}</div>
      </div>

      {error && <div className="login-error">{error}</div>}

      <form className="card form-card" onSubmit={handleSubmit}>
        <div className="form-section-title">Facility</div>

        {form.facility_file_number ? (
          <div className="trc-linked">
            <span className="file-num">{form.facility_file_number}</span>
            <span>Linked to a facility in the app. The sheet will appear in its Documents tab.</span>
            <button type="button" className="btn btn--ghost btn--xs" onClick={unlinkFacility}>
              <X size={12} /> Unlink
            </button>
          </div>
        ) : (
          <div className="form-group">
            <label className="form-label">Find a facility in the app (or fill in the details below by hand)</label>
            <div className="search-box">
              <Search size={15} className="search-icon" />
              <input
                className="search-input"
                value={facilitySearch}
                onChange={(e) => openFacilitySearch(e.target.value)}
                placeholder="Search by name, file number or location"
              />
            </div>
            {facilitySearch.trim() && (
              <div className="trc-facility-results">
                {!facilities && <div className="form-hint">Loading facilities…</div>}
                {facilities && facilityMatches.length === 0 && <div className="form-hint">No match. Type the details below instead.</div>}
                {facilityMatches.map((f) => (
                  <button type="button" key={f.file_number} className="trc-facility-result" onClick={() => pickFacility(f)}>
                    <span className="file-num">{f.file_number}</span>
                    <span>{f.name}</span>
                    {f.location && <span className="form-hint" style={{ margin: 0 }}>· {f.location}</span>}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        <div className="form-row">
          <div className="form-group">
            <label className="form-label">Facility / undertaking name *</label>
            <input className="form-input" value={form.facility_name} onChange={(e) => set('facility_name', e.target.value)} placeholder="e.g. Alizans Guest House" />
          </div>
          <div className="form-group">
            <label className="form-label">Name of proponent</label>
            <input className="form-input" value={form.proponent} onChange={(e) => set('proponent', e.target.value)} placeholder="e.g. Emmanuel Ansah" />
          </div>
        </div>
        <div className="form-row">
          <div className="form-group">
            <label className="form-label">Address</label>
            <input className="form-input" value={form.address} onChange={(e) => set('address', e.target.value)} />
          </div>
          <div className="form-group">
            <label className="form-label">Location</label>
            <input className="form-input" value={form.location} onChange={(e) => set('location', e.target.value)} placeholder="e.g. Ekoso" />
          </div>
        </div>
        <div className="form-row">
          <div className="form-group">
            <label className="form-label">Undertaking</label>
            <input className="form-input" value={form.undertaking} onChange={(e) => set('undertaking', e.target.value)} placeholder="e.g. Operation of a guest house" />
          </div>
          <div className="form-group">
            <label className="form-label">Date on the sheet</label>
            <input className="form-input" type="date" value={form.meeting_date} onChange={(e) => set('meeting_date', e.target.value)} />
            <div className="form-hint">Leave blank to use the date the last signature goes on.</div>
          </div>
        </div>

        {!isEdit && (
          <>
            <div className="form-section-title" style={{ marginTop: 20 }}>
              Officers to sign ({chosen.length} selected)
            </div>
            <div className="trc-picker">
              {staffList.map((s) => {
                const on = selected.has(s.id)
                return (
                  <button type="button" key={s.id} className={`trc-picker__row${on ? ' trc-picker__row--on' : ''}`} onClick={() => toggle(s.id)}>
                    {on ? <CheckSquare size={16} /> : <Square size={16} />}
                    <span className="trc-picker__name">{s.name}</span>
                    <span className="trc-picker__rank">{staffRank(s)}</span>
                    {s.signature_url
                      ? <img src={s.signature_url} alt="" className="trc-picker__sig" />
                      : <span className="trc-picker__nosig">No signature</span>}
                  </button>
                )
              })}
            </div>
            {missingSig.length > 0 && (
              <div className="trc-warning">
                <AlertTriangle size={14} />
                <span>
                  {missingSig.map((s) => s.name).join(', ')} {missingSig.length === 1 ? 'has' : 'have'} no e-signature on file.
                  The sheet can't be completed until they upload one under My Profile (or an admin adds it on their staff record).
                </span>
              </div>
            )}

            <div className="form-section-title" style={{ marginTop: 20 }}>How it gets signed</div>
            <div className="trc-modes">
              {Object.entries(TRC_MODES).map(([value, label]) => (
                <label key={value} className={`trc-mode${form.mode === value ? ' trc-mode--on' : ''}`}>
                  <input type="radio" name="mode" value={value} checked={form.mode === value} onChange={() => set('mode', value)} />
                  <span>
                    <b>{label}</b>
                    <span className="form-hint" style={{ display: 'block', margin: 0 }}>
                      {value === 'bulk'
                        ? 'You, or the officer in charge, press "Approve all" and every chosen officer\'s saved signature goes on the sheet.'
                        : 'Each chosen officer gets a notification and signs on the app. The sheet is complete once all have signed.'}
                    </span>
                  </span>
                </label>
              ))}
            </div>

            <div className="form-group" style={{ marginTop: 12 }}>
              <label className="form-label">Officer in charge of the application</label>
              <select className="form-input" value={form.officer_in_charge_uid} onChange={(e) => set('officer_in_charge_uid', e.target.value)}>
                <option value="">— None —</option>
                {staffList.map((s) => <option key={s.id} value={s.id}>{s.name} · {staffRank(s)}</option>)}
              </select>
              {form.mode === 'bulk' && (
                <div className="form-hint">They'll be notified and can press "Approve all" themselves.</div>
              )}
            </div>
          </>
        )}

        <div className="form-actions">
          <button type="button" className="btn btn--ghost" onClick={() => navigate(-1)}>Cancel</button>
          <button type="submit" className="btn btn--primary" disabled={saving}>
            {saving ? 'Saving…' : isEdit ? 'Save changes' : form.mode === 'individual' ? 'Create & notify officers' : 'Create approval'}
          </button>
        </div>
      </form>
    </div>
  )
}

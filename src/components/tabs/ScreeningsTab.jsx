import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Plus, Edit2, Trash2, AlertCircle, Image, CheckCircle, XCircle, AlertTriangle, FileText } from 'lucide-react'
import { listFacilityScreenings, deleteFacilityRecord } from '../../firebase/fieldReports'
import { fmtDate } from '../../utils/records'
import { facilityPath } from '../../utils/fileNumbers'
import Spinner from '../Spinner'
import RecordDocumentModal from '../RecordDocumentModal'
import { FIELD_ROLES, hasFullDataAccess } from '../../data/constants'

function recordTitle(r) {
  return (r.sector_prefix === 'PP' || r.facility_sub_type === 'PP') ? 'Pesticides Checklist' : 'Screening'
}

function DecisionBadge({ record }) {
  if (record.permit_declined === 'Yes') {
    return <span className="record-badge" style={{ background: '#fee2e2', color: '#991b1b' }}><XCircle size={10} /> Declined</span>
  }
  if (record.permit_recommended === 'Yes') {
    return <span className="record-badge" style={{ background: '#dcfce7', color: '#166534' }}><CheckCircle size={10} /> Recommended</span>
  }
  if (record.eia_recommended === 'Yes') {
    return <span className="record-badge" style={{ background: '#fef9c3', color: '#854d0e' }}><AlertTriangle size={10} /> EIA</span>
  }
  if (record.per_recommended === 'Yes') {
    return <span className="record-badge" style={{ background: '#fff7ed', color: '#c2410c' }}><AlertTriangle size={10} /> PER</span>
  }
  return null
}

export default function ScreeningsTab({ fileNumber, role, dataAccess }) {
  const navigate = useNavigate()
  const [records, setRecords]   = useState([])
  const [loading, setLoading]   = useState(true)
  const [error, setError]       = useState('')
  const [deletingId, setDeletingId] = useState(null)
  const [selectedIds, setSelectedIds] = useState([])
  const [deletingSelected, setDeletingSelected] = useState(false)
  const [viewRecord, setViewRecord] = useState(null)

  useEffect(() => { load() }, [fileNumber])

  async function load() {
    setLoading(true)
    try {
      setRecords(await listFacilityScreenings(fileNumber))
      setSelectedIds([])
    }
    catch { setError('Failed to load screenings.') }
    finally { setLoading(false) }
  }

  async function handleDelete(r) {
    const id = r.id
    const msg = r.from_field_report
      ? 'Delete this screening?\nIt was recorded with a field report and is removed from that report too.'
      : 'Delete this screening record?\nThis cannot be undone.'
    if (!window.confirm(msg)) return
    setDeletingId(id)
    try {
      await deleteFacilityRecord('screenings', fileNumber, r)
      setRecords((p) => p.filter((r) => r.id !== id))
    } catch { alert('Failed to delete. Try again.') }
    finally { setDeletingId(null) }
  }

  const canEdit = hasFullDataAccess(role, dataAccess) || FIELD_ROLES.has(role)
  const selectedIdSet = new Set(selectedIds)
  const visibleRecordIds = records.map((r) => r.id)
  const allVisibleSelected = visibleRecordIds.length > 0 && visibleRecordIds.every((id) => selectedIdSet.has(id))

  function toggleRecordSelection(id) {
    setSelectedIds((prev) => (
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    ))
  }

  function toggleSelectAllVisible() {
    setSelectedIds((prev) => {
      if (allVisibleSelected) return prev.filter((id) => !visibleRecordIds.includes(id))
      return [...new Set([...prev, ...visibleRecordIds])]
    })
  }

  async function handleDeleteSelected() {
    if (selectedIds.length === 0 || deletingSelected) return
    const label = selectedIds.length === 1 ? 'screening record' : 'screening records'
    if (!window.confirm(`Delete ${selectedIds.length} selected ${label}?\nThis cannot be undone.`)) return

    setDeletingSelected(true)
    const toDelete = records.filter((r) => selectedIdSet.has(r.id))
    const idsToDelete = toDelete.map((r) => r.id)
    const results = await Promise.allSettled(toDelete.map((r) => deleteFacilityRecord('screenings', fileNumber, r)))
    const deletedIds = idsToDelete.filter((_, index) => results[index].status === 'fulfilled')
    const failedCount = idsToDelete.length - deletedIds.length

    if (deletedIds.length > 0) {
      setRecords((prev) => prev.filter((r) => !deletedIds.includes(r.id)))
      setSelectedIds((prev) => prev.filter((id) => !deletedIds.includes(id)))
    }
    if (failedCount > 0) alert(`Deleted ${deletedIds.length}, but ${failedCount} failed. Try again.`)
    setDeletingSelected(false)
  }

  if (loading) return <div className="tab-loading"><Spinner size={24} /></div>
  if (error)   return <div className="login-error" style={{ margin: '12px 0' }}><AlertCircle size={14} /> {error}</div>

  return (
    <div>
      {viewRecord && (
        <RecordDocumentModal
          type="screening"
          record={viewRecord}
          fileNumber={fileNumber}
          onClose={() => setViewRecord(null)}
        />
      )}
      {canEdit && (
        <div className="tab-toolbar">
          <button className="btn btn--primary btn--sm"
            onClick={() => navigate(facilityPath(fileNumber, '/screenings/new'))}>
            <Plus size={14} /> Add Screening
          </button>
        </div>
      )}

      {records.length === 0 ? (
        <div className="tab-empty">No screenings recorded yet.</div>
      ) : (
        <>
          {canEdit && (
            <div className="bulk-actions-bar" style={{ marginBottom: 12 }}>
              <label className="bulk-actions-bar__checkbox">
                <input type="checkbox" checked={allVisibleSelected} onChange={toggleSelectAllVisible} />
                Select all
              </label>
              <span className="bulk-actions-bar__count">{selectedIds.length} selected</span>
              <button className="btn btn--ghost btn--xs" onClick={() => setSelectedIds([])} disabled={selectedIds.length === 0 || deletingSelected}>
                Clear
              </button>
              <button className="btn btn--ghost btn--xs btn--danger" onClick={handleDeleteSelected} disabled={selectedIds.length === 0 || deletingSelected}>
                <Trash2 size={12} /> {deletingSelected ? 'Deleting…' : 'Delete Selected'}
              </button>
            </div>
          )}
          <div className="record-list">
            {records.map((r) => (
              <div key={r.id} className={`record-item${selectedIdSet.has(r.id) ? ' cross-record-item--selected' : ''}`}>
              <div className="record-item__header">
                <span className="record-item__title">
                  {canEdit && (
                    <label className="bulk-card-checkbox" onClick={(e) => e.stopPropagation()} style={{ marginRight: 8 }}>
                      <input type="checkbox" checked={selectedIdSet.has(r.id)} onChange={() => toggleRecordSelection(r.id)} />
                    </label>
                  )}
                  {r.screening_id && <span className="file-num" style={{ fontSize: 11, marginRight: 6 }}>{r.screening_id}</span>}
                  {recordTitle(r)} — {fmtDate(r.inspection_date ?? r.date)}
                </span>
                <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                  <DecisionBadge record={r} />
                  {r.from_field_report && (
                    <span className="record-badge" style={{ background: '#f3f4f6', color: '#374151' }}>From field report</span>
                  )}
                  {r.photos?.length > 0 && (
                    <span className="record-badge" style={{ background: '#f0f9ff', color: '#0369a1' }}>
                      <Image size={10} /> {r.photos.length} photo{r.photos.length !== 1 ? 's' : ''}
                    </span>
                  )}
                </div>
              </div>
              <div className="record-item__meta">
                {r.company_name && <span>{r.company_name}</span>}
                {r.proponent_name && <span>{r.proponent_name}</span>}
                <span>Officer: {r.officer_name || '—'}</span>
              </div>
              {r.type_of_undertaking && (
                <div className="record-item__note">{r.type_of_undertaking}</div>
              )}
              <div className="record-item__actions">
                <button className="btn btn--ghost btn--xs" onClick={() => setViewRecord(r)}>
                  <FileText size={12} /> View
                </button>
                {canEdit && (
                  <>
                    <button className="btn btn--ghost btn--xs"
                      onClick={() => navigate(r.from_field_report ? `/field-reports/${r.field_report_id}/edit` : facilityPath(fileNumber, `/screenings/${r.id}/edit`))}>
                      <Edit2 size={12} /> Edit
                    </button>
                    <button className="btn btn--ghost btn--xs btn--danger"
                      onClick={() => handleDelete(r)} disabled={deletingId === r.id}>
                      <Trash2 size={12} /> {deletingId === r.id ? 'Deleting…' : 'Delete'}
                    </button>
                  </>
                )}
              </div>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  )
}

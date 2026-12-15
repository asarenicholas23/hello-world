import { useEffect, useState } from 'react'
import { useNavigate, useLocation } from 'react-router-dom'
import { Capacitor } from '@capacitor/core'
import { AlertCircle, Search, ChevronDown, ChevronUp, Plus, Loader, UserCheck, Edit2, Trash2, MessageSquare, FileText, LayoutGrid, Table2, Pencil, Unlink, X } from 'lucide-react'
import { useDrillDown, useSessionState } from '../hooks/useSessionState'
import { useAuth } from '../context/AuthContext'
import { listFieldReportsWithFacilityEnforcement, updateFieldReport, deleteFieldReport, moveReportScreeningToFacility, unlinkFieldReport } from '../firebase/fieldReports'
import { getFacility, createFacilityWithId } from '../firebase/facilities'
import { assignRecord, unassignRecord, addSupportingOfficerToRecord } from '../firebase/assignments'
import { listStaff } from '../firebase/staff'
import { fmtDate, inputToTs, tsToInput } from '../utils/records'
import { facilityPath } from '../utils/fileNumbers'
import { SECTORS, DISTRICTS, ENFORCEMENT_ACTIONS, ADMIN_ROLES, FIELD_ROLES, hasFullDataAccess } from '../data/constants'
import AssignOfficerDialog from '../components/AssignOfficerDialog'
import RecordDocumentModal from '../components/RecordDocumentModal'
import Spinner from '../components/Spinner'

const IS_NATIVE = Capacitor.isNativePlatform()
const VIEW_STORAGE_KEY = IS_NATIVE ? 'field-reports-view-native' : 'field-reports-view'
const DEFAULT_VIEW = IS_NATIVE ? 'cards' : 'table'

const REPORTING_OPTIONS = [
  { value: 'pending',  label: 'Pending',  color: '#854d0e', bg: '#fef9c3' },
  { value: 'reported', label: 'Reported', color: '#166534', bg: '#dcfce7' },
  { value: 'rejected', label: 'Rejected', color: '#991b1b', bg: '#fee2e2' },
]

const TYPE_LABELS = { enforcement: 'Enforcement', walk_in: 'Walk-in' }
const TYPE_COLORS = {
  enforcement: { bg: '#fff7ed', color: '#c2410c' },
  walk_in:     { bg: '#f0fdf4', color: '#166534' },
}

function statusStyle(options, value) {
  const opt = options.find((o) => o.value === value)
  return opt ? { background: opt.bg, color: opt.color } : { background: '#f3f4f6', color: '#374151' }
}
function sectorName(prefix) { return SECTORS.find((s) => s.prefix === prefix)?.name ?? prefix }
function districtName(code)  { return DISTRICTS.find((d) => d.code === code)?.name ?? code }
function actionLabel(value)  { return ENFORCEMENT_ACTIONS.find((a) => a.value === value)?.label ?? value }

export default function FieldReportsPage() {
  const { user, staff, role, dataAccess } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const canEditAllEntries = hasFullDataAccess(staff?.role, dataAccess)
  const canEditFieldReports = canEditAllEntries || staff?.role === 'finance'
  const canEditReport = (r) => (
    r.synthetic
      ? canEditAllEntries || FIELD_ROLES.has(role)
      : canEditFieldReports || r.officer_id === user?.uid
  )
  const enforcementEditPath = (r) =>
    facilityPath(r.assigned_file_number, `/enforcement/${r.enforcement_source_id}/edit`)
  const canManageReportFields = ADMIN_ROLES.has(staff?.role) || staff?.role === 'finance'
  const canAssign = ADMIN_ROLES.has(role) || FIELD_ROLES.has(role)

  const [reports, setReports]   = useState([])
  const [loading, setLoading]   = useState(true)
  const [error, setError]       = useState('')
  // Filters are kept for this browser tab, so they're still set after opening a report.
  const drill = useDrillDown('filters:field-reports')
  const [search, setSearch]     = useSessionState('filters:field-reports:search', '', { drill })
  const [typeFilter, setTypeFilter] = useSessionState('filters:field-reports:type', '', { drill, linkValue: location.state?.typeFilter })
  const [reportingFilter, setReportingFilter] = useSessionState('filters:field-reports:reporting', '', { drill })
  const [dateFrom, setDateFrom] = useSessionState('filters:field-reports:from', '', { drill })
  const [dateTo,   setDateTo]   = useSessionState('filters:field-reports:to', '', { drill })
  const filtersActive = Boolean(search || typeFilter || reportingFilter || dateFrom || dateTo)
  function clearFilters() {
    setSearch(''); setTypeFilter(''); setReportingFilter(''); setDateFrom(''); setDateTo('')
  }
  const [viewMode, setViewMode] = useState(() => localStorage.getItem(VIEW_STORAGE_KEY) ?? DEFAULT_VIEW)
  const [editMode, setEditMode] = useState(false)
  const [expanded, setExpanded] = useState(null)
  const [viewDoc, setViewDoc]   = useState(null)
  const [saving, setSaving]     = useState({})
  const [selectedIds, setSelectedIds] = useState([])
  const [deletingSelected, setDeletingSelected] = useState(false)
  const [deletingId, setDeletingId] = useState(null)

  function toggleViewMode(nextMode) {
    setViewMode(nextMode)
    localStorage.setItem(VIEW_STORAGE_KEY, nextMode)
    if (nextMode !== 'table') setEditMode(false)
  }

  // Assignment dialog state (one at a time)
  const [assignDialogReport, setAssignDialogReport] = useState(null)
  const [allStaff, setAllStaff]                     = useState(null)
  const [assignSuccess, setAssignSuccess]           = useState('')

  useEffect(() => {
    listFieldReportsWithFacilityEnforcement()
      .then(setReports)
      .catch((err) => setError(`Failed to load field reports: ${err.message}`))
      .finally(() => setLoading(false))
  }, [])

  const filtered = reports.filter((r) => {
    if (typeFilter && r.report_type !== typeFilter) return false
    if (reportingFilter && (r.reporting_status || 'pending') !== reportingFilter) return false

    if (dateFrom || dateTo) {
      const rawTs = r.report_type === 'enforcement' ? r.date : r.created_at
      const d = rawTs?.toDate?.() ?? (rawTs?.seconds ? new Date(rawTs.seconds * 1000) : null)
      if (dateFrom && (!d || d < new Date(dateFrom + 'T00:00:00'))) return false
      if (dateTo   && (!d || d > new Date(dateTo   + 'T23:59:59'))) return false
    }

    if (!search.trim()) return true
    const q = search.toLowerCase()
    return (
      r.facility_name?.toLowerCase().includes(q) ||
      r.officer_name?.toLowerCase().includes(q)  ||
      r.location?.toLowerCase().includes(q)      ||
      r.district?.toLowerCase().includes(q)      ||
      r.assigned_file_number?.toLowerCase().includes(q)
    )
  })

  function updateLocal(reportId, patch) {
    setReports((prev) => prev.map((r) => r.id === reportId ? { ...r, ...patch } : r))
  }

  const selectedIdSet = new Set(selectedIds)
  const visibleReportIds = filtered.filter((r) => !r.synthetic).map((r) => r.id)
  const allVisibleSelected = visibleReportIds.length > 0 && visibleReportIds.every((id) => selectedIdSet.has(id))

  function toggleReportSelection(id) {
    setSelectedIds((prev) => (
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    ))
  }

  function toggleSelectAllVisible() {
    setSelectedIds((prev) => {
      if (allVisibleSelected) return prev.filter((id) => !visibleReportIds.includes(id))
      return [...new Set([...prev, ...visibleReportIds])]
    })
  }

  async function handleDeleteReport(id) {
    if (!window.confirm('Delete this field report?\nThis cannot be undone.')) return
    setDeletingId(id)
    try {
      await deleteFieldReport(id)
      setReports((prev) => prev.filter((r) => r.id !== id))
      setSelectedIds((prev) => prev.filter((item) => item !== id))
      if (expanded === id) setExpanded(null)
    } catch (err) {
      alert(`Failed to delete: ${err.message}`)
    } finally {
      setDeletingId(null)
    }
  }

  async function handleDeleteSelected() {
    if (selectedIds.length === 0 || deletingSelected) return
    const label = selectedIds.length === 1 ? 'field report' : 'field reports'
    if (!window.confirm(`Delete ${selectedIds.length} selected ${label}?\nThis cannot be undone.`)) return

    setDeletingSelected(true)
    const idsToDelete = reports.filter((r) => selectedIdSet.has(r.id)).map((r) => r.id)
    const results = await Promise.allSettled(idsToDelete.map((id) => deleteFieldReport(id)))
    const deletedIds = idsToDelete.filter((_, index) => results[index].status === 'fulfilled')
    const failedCount = idsToDelete.length - deletedIds.length

    if (deletedIds.length > 0) {
      setReports((prev) => prev.filter((r) => !deletedIds.includes(r.id)))
      setSelectedIds((prev) => prev.filter((id) => !deletedIds.includes(id)))
      if (deletedIds.includes(expanded)) setExpanded(null)
    }
    if (failedCount > 0) alert(`Deleted ${deletedIds.length}, but ${failedCount} failed. Try again.`)
    setDeletingSelected(false)
  }

  async function handleStatusChange(reportId, field, value) {
    setSaving((p) => ({ ...p, [reportId]: true }))
    try {
      await updateFieldReport(reportId, { [field]: value }, user.uid)
      updateLocal(reportId, { [field]: value })
    } catch (err) {
      alert(`Failed to update: ${err.message}`)
    } finally {
      setSaving((p) => ({ ...p, [reportId]: false }))
    }
  }

  async function handleDateReportedChange(reportId, value) {
    const nextTs = value ? inputToTs(value) : null
    setSaving((p) => ({ ...p, [reportId]: true }))
    try {
      await updateFieldReport(reportId, { date_reported: nextTs }, user.uid)
      updateLocal(reportId, { date_reported: nextTs })
    } catch (err) {
      alert(`Failed to update: ${err.message}`)
    } finally {
      setSaving((p) => ({ ...p, [reportId]: false }))
    }
  }

  async function handleFileNumberAssign(reportId, fileNumber) {
    const trimmed = fileNumber.trim()
    if (!trimmed) return

    let report = reports.find((r) => r.id === reportId)
    setSaving((p) => ({ ...p, [`fn-${reportId}`]: true }))

    try {
      // Moving to a different file number: take back what the old link put on
      // the old facility first (screening, synced invoices).
      if (report.assigned_file_number && report.assigned_file_number !== trimmed) {
        const back = await unlinkFieldReport(report, user.uid)
        report = { ...report, ...back.patch }
      }
      const existing = await getFacility(trimmed)

      if (!existing) {
        const sector = SECTORS.find((s) => s.prefix === report.sector_prefix)
        await createFacilityWithId(trimmed, {
          name:                report.facility_name ?? '',
          sector_prefix:       report.sector_prefix ?? '',
          sector:              sector?.name ?? '',
          type_of_undertaking: report.type_of_undertaking ?? '',
          location:            report.location ?? '',
          district:            report.district ?? '',
          contact_person:      report.contact_person ?? '',
          phone:               report.phone ?? '',
        }, user.uid)

        // The enforcement visit is not copied: once linked below, the report
        // itself shows on the facility's Enforcement tab.
      }

      await updateFieldReport(reportId, { assigned_file_number: trimmed }, user.uid)
      // Its screening moves to the facility's Screenings (one record, edited there).
      const screeningId = await moveReportScreeningToFacility(report, trimmed, user.uid)
      updateLocal(reportId, {
        assigned_file_number: trimmed,
        ...(screeningId ? { screening: null, screening_ref: { file_number: trimmed, id: screeningId } } : {}),
      })
    } catch (err) {
      alert(`Failed: ${err.message}`)
    } finally {
      setSaving((p) => ({ ...p, [`fn-${reportId}`]: false }))
    }
  }

  async function openAssignDialog(report) {
    setAssignDialogReport(report)
    if (!allStaff) setAllStaff(await listStaff())
  }

  async function handleAssign({ toUid, toName, type }) {
    const report = assignDialogReport
    if (type === 'supporting') {
      await addSupportingOfficerToRecord({
        basePath: 'field_reports', recordId: report.id,
        officerUid: toUid, actorUid: user.uid, actorRole: role,
      })
      updateLocal(report.id, { supporting_officers: [...(report.supporting_officers ?? []), toUid] })
    } else {
      await assignRecord({
        basePath: 'field_reports', recordId: report.id,
        toUid, toName, actorUid: user.uid, actorRole: role,
        fromUid: report.primary_officer ?? null,
      })
      updateLocal(report.id, { primary_officer: toUid, primary_officer_name: toName })
    }
    flash(type === 'supporting' ? 'Supporting officer added.' : `Assigned to ${toName}.`)
  }

  async function handleUnassign() {
    const report = assignDialogReport
    await unassignRecord({
      basePath: 'field_reports', recordId: report.id,
      fromUid: report.primary_officer,
      actorUid: user.uid, actorRole: role,
    })
    updateLocal(report.id, { primary_officer: null, primary_officer_name: null })
    flash('Unassigned.')
  }

  function flash(msg) {
    setAssignSuccess(msg)
    setTimeout(() => setAssignSuccess(''), 3500)
  }

  async function handleUnlink(report) {
    if (!window.confirm(
      `Unlink "${report.facility_name}" from facility ${report.assigned_file_number}?\n\n`
      + 'It will no longer show on that facility. Its screening (if any) comes back into this report, '
      + 'and invoices made from this report\'s fees are removed from the facility.',
    )) return
    setSaving((p) => ({ ...p, [`fn-${report.id}`]: true }))
    try {
      const { patch } = await unlinkFieldReport(report, user.uid)
      updateLocal(report.id, patch)
    } catch (err) {
      alert(`Failed to unlink: ${err.message}`)
    } finally {
      setSaving((p) => ({ ...p, [`fn-${report.id}`]: false }))
    }
  }

  async function handleAddScreening(reportId, screeningData) {
    setSaving((p) => ({ ...p, [`sc-${reportId}`]: true }))
    try {
      await updateFieldReport(reportId, { screening: screeningData }, user.uid)
      const report = reports.find((r) => r.id === reportId)
      const screeningId = report?.assigned_file_number
        ? await moveReportScreeningToFacility({ ...report, screening: screeningData }, report.assigned_file_number, user.uid)
        : null
      updateLocal(reportId, screeningId
        ? { screening: null, screening_ref: { file_number: report.assigned_file_number, id: screeningId } }
        : { screening: screeningData })
    } catch (err) {
      alert(`Failed to save screening: ${err.message}`)
    } finally {
      setSaving((p) => ({ ...p, [`sc-${reportId}`]: false }))
    }
  }

  if (loading) return <Spinner size={40} />

  return (
    <div className="page studio-skin">
      {viewDoc && (
        <RecordDocumentModal
          type={viewDoc.type}
          record={viewDoc.record}
          fileNumber={null}
          onClose={() => setViewDoc(null)}
        />
      )}
      <div className="page-header">
        <div>
          <div className="page-title">Field Reports</div>
          <div className="page-subtitle">
            {filtered.length} of {reports.length} unregistered facility reports
          </div>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          {canEditAllEntries && filtered.some((r) => r.phone) && (
            <button
              className="btn btn--ghost btn--sm"
              title="SMS contacts in this view"
              onClick={() => {
                const contacts = filtered
                  .filter((r) => r.phone)
                  .map((r) => ({ ...r, name: r.facility_name ?? 'Unknown', fileNumber: r.id }))
                navigate('/sms', { state: { bulkFieldReports: contacts, bulkSource: 'field_reports' } })
              }}
            >
              <MessageSquare size={14} /> SMS ({filtered.filter((r) => r.phone).length})
            </button>
          )}
          {staff?.role !== 'finance' && (
            <button className="btn btn--primary" onClick={() => navigate('/field-reports/new')}>
              <Plus size={14} /> New Field Report
            </button>
          )}
        </div>
      </div>

      <div className="filter-bar">
        <div className="search-box" style={{ flex: 1 }}>
          <Search size={15} className="search-icon" />
          <input
            className="search-input"
            placeholder="Search by facility, file no., officer, location…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <div className="filter-group">
          <select className="select" value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)}>
            <option value="">All types</option>
            <option value="enforcement">Enforcement</option>
            <option value="walk_in">Walk-in</option>
          </select>
        </div>
        <div className="filter-group">
          <select className="select" value={reportingFilter} onChange={(e) => setReportingFilter(e.target.value)}>
            <option value="">All statuses</option>
            {REPORTING_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>{o.label}</option>
            ))}
          </select>
        </div>
        <div className="filter-group" style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
          <span style={{ fontSize: 12, color: '#6b7280', whiteSpace: 'nowrap' }}>From</span>
          <input className="input" type="date" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} style={{ width: 136 }} />
        </div>
        <div className="filter-group" style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
          <span style={{ fontSize: 12, color: '#6b7280', whiteSpace: 'nowrap' }}>To</span>
          <input className="input" type="date" value={dateTo} onChange={(e) => setDateTo(e.target.value)} style={{ width: 136 }} />
        </div>
        {filtersActive && (
          <button className="btn btn--ghost btn--sm" onClick={clearFilters}>
            <X size={13} /> Clear filters
          </button>
        )}
        <div className="view-toggle">
          <button
            className={`view-toggle__btn${viewMode === 'cards' ? ' view-toggle__btn--active' : ''}`}
            onClick={() => toggleViewMode('cards')}
            title="Card view"
          >
            <LayoutGrid size={15} />
          </button>
          <button
            className={`view-toggle__btn${viewMode === 'table' ? ' view-toggle__btn--active' : ''}`}
            onClick={() => toggleViewMode('table')}
            title="Table view"
          >
            <Table2 size={15} />
          </button>
        </div>
        {(canManageReportFields || canEditAllEntries) && viewMode === 'table' && (
          <button
            className={`btn btn--sm${editMode ? ' btn--primary' : ' btn--ghost'}`}
            onClick={() => setEditMode((v) => !v)}
            title="Toggle inline editing for dates and file numbers"
          >
            <Pencil size={13} /> {editMode ? 'Done Editing' : 'Edit'}
          </button>
        )}
      </div>

      {error && (
        <div className="login-error">
          <AlertCircle size={15} /> {error}
        </div>
      )}

      {!error && filtered.length === 0 && (
        <div className="empty-state">No field reports found.</div>
      )}

      {assignSuccess && (
        <div className="assign-success-banner" style={{ marginBottom: 8 }}>
          <UserCheck size={14} /> {assignSuccess}
        </div>
      )}

      {canEditAllEntries && filtered.length > 0 && (
        <div className="bulk-actions-bar" style={{ marginBottom: 12 }}>
          <label className="bulk-actions-bar__checkbox">
            <input type="checkbox" checked={allVisibleSelected} onChange={toggleSelectAllVisible} />
            Select all visible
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

      {filtered.length > 0 && viewMode === 'table' && (
        <div className="field-report-table-wrap">
          <table className="facility-table">
            <thead>
              <tr>
                {canEditAllEntries && (
                  <th style={{ width: 38 }}>
                    <input
                      type="checkbox"
                      checked={allVisibleSelected}
                      onChange={toggleSelectAllVisible}
                    />
                  </th>
                )}
                <th>Facility</th>
                <th>Type</th>
                <th>Sector</th>
                <th>District</th>
                <th>Visit Date</th>
                <th>Officer</th>
                <th>File No.</th>
                <th>Reporting Status</th>
                <th>Date Reported</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((r) => {
                const isSaving = saving[r.id]
                const isFnSaving = saving[`fn-${r.id}`]
                const typeStyle = TYPE_COLORS[r.report_type] ?? TYPE_COLORS.enforcement
                const rowDate = r.report_type === 'enforcement' && r.date ? fmtDate(r.date) : fmtDate(r.created_at)
                const officerDisplay = r.primary_officer_name || r.officer_name || '—'
                const canInlineStatus = canManageReportFields && !r.synthetic
                const canRowClick = r.synthetic ? Boolean(r.assigned_file_number) : canEditReport(r)

                return (
                  <tr
                    key={r.id}
                    className={`facility-table__row${selectedIdSet.has(r.id) ? ' facility-table__row--selected' : ''}`}
                    style={{ cursor: editMode || !canRowClick ? 'default' : 'pointer' }}
                    onClick={() => {
                      if (editMode || !canRowClick) return
                      if (r.synthetic) navigate(facilityPath(r.assigned_file_number), { state: { tab: 'enforcement' } })
                      else navigate(`/field-reports/${r.id}/edit`)
                    }}
                  >
                    {canEditAllEntries && (
                      <td onClick={(e) => e.stopPropagation()}>
                        {!r.synthetic && (
                          <input
                            type="checkbox"
                            checked={selectedIdSet.has(r.id)}
                            onChange={() => toggleReportSelection(r.id)}
                          />
                        )}
                      </td>
                    )}
                    <td className="facility-table__name">
                      <div>{r.facility_name || '—'}</div>
                      {r.location && (
                        <div style={{ fontSize: 11, color: '#6b7280', fontWeight: 400 }}>{r.location}</div>
                      )}
                    </td>
                    <td>
                      <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                        {r.report_type && (
                          <span className="record-badge" style={typeStyle}>
                            {TYPE_LABELS[r.report_type] ?? r.report_type}
                          </span>
                        )}
                        {r.synthetic && (
                          <span className="record-badge" style={{ background: '#eef2ff', color: '#3730a3' }}>
                            Facility
                          </span>
                        )}
                      </div>
                    </td>
                    <td style={{ color: '#6b7280' }}>
                      {r.sector_prefix ? sectorName(r.sector_prefix) : '—'}
                    </td>
                    <td style={{ color: '#6b7280' }}>
                      {r.district ? districtName(r.district) : '—'}
                    </td>
                    <td style={{ color: '#6b7280' }}>{rowDate}</td>
                    <td style={{ color: '#374151' }}>{officerDisplay}</td>
                    <td onClick={(e) => e.stopPropagation()}>
                      {editMode && canEditAllEntries && !r.synthetic ? (
                        <div className="field-report-inline-fn">
                          <input
                            key={r.assigned_file_number ?? ''}
                            className="input field-report-inline-input"
                            defaultValue={r.assigned_file_number ?? ''}
                            placeholder="e.g. CI42"
                            id={`table-fn-${r.id}`}
                            disabled={isFnSaving}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault()
                                handleFileNumberAssign(r.id, e.currentTarget.value)
                              }
                            }}
                          />
                          <button
                            className="btn btn--primary btn--xs"
                            disabled={isFnSaving}
                            onClick={() => {
                              const el = document.getElementById(`table-fn-${r.id}`)
                              handleFileNumberAssign(r.id, el.value)
                            }}
                          >
                            {isFnSaving ? <Loader size={11} style={{ animation: 'spin 1s linear infinite' }} /> : 'Save'}
                          </button>
                        </div>
                      ) : r.assigned_file_number ? (
                        <button
                          type="button"
                          className="btn btn--ghost btn--xs"
                          style={{ padding: '2px 8px', background: '#ede9fe', color: '#5b21b6' }}
                          onClick={() => navigate(facilityPath(r.assigned_file_number))}
                        >
                          {r.assigned_file_number}
                        </button>
                      ) : (
                        <span style={{ color: '#9ca3af' }}>—</span>
                      )}
                    </td>
                    <td onClick={(e) => e.stopPropagation()}>
                      {canInlineStatus ? (
                        <select
                          className="field-report-status-select"
                          value={r.reporting_status ?? 'pending'}
                          disabled={isSaving}
                          style={statusStyle(REPORTING_OPTIONS, r.reporting_status ?? 'pending')}
                          onChange={(e) => handleStatusChange(r.id, 'reporting_status', e.target.value)}
                        >
                          {REPORTING_OPTIONS.map((o) => (
                            <option key={o.value} value={o.value}>{o.label}</option>
                          ))}
                        </select>
                      ) : (
                        <span className="record-badge" style={statusStyle(REPORTING_OPTIONS, r.reporting_status)}>
                          {REPORTING_OPTIONS.find((o) => o.value === r.reporting_status)?.label ?? r.reporting_status}
                        </span>
                      )}
                    </td>
                    <td
                      style={{ color: '#6b7280' }}
                      onClick={(e) => editMode && canManageReportFields && !r.synthetic && e.stopPropagation()}
                    >
                      {editMode && canManageReportFields && !r.synthetic ? (
                        <input
                          key={tsToInput(r.date_reported)}
                          className="input field-report-inline-input"
                          type="date"
                          defaultValue={tsToInput(r.date_reported)}
                          disabled={isSaving}
                          onChange={(e) => handleDateReportedChange(r.id, e.target.value)}
                        />
                      ) : (
                        r.date_reported ? fmtDate(r.date_reported) : '—'
                      )}
                    </td>
                    <td onClick={(e) => e.stopPropagation()}>
                      <div className="field-report-table-actions">
                        {r.synthetic ? (
                          <>
                            <button
                              className="btn btn--ghost btn--xs"
                              onClick={() => navigate(facilityPath(r.assigned_file_number), { state: { tab: 'enforcement' } })}
                            >
                              Facility →
                            </button>
                            {canEditReport(r) && (
                              <button
                                className="btn btn--ghost btn--xs"
                                title="Edit enforcement record"
                                onClick={() => navigate(enforcementEditPath(r))}
                              >
                                <Edit2 size={12} />
                              </button>
                            )}
                          </>
                        ) : (
                          <>
                            {canEditReport(r) && (
                              <button
                                className="btn btn--ghost btn--xs"
                                title="Edit full report"
                                onClick={() => navigate(`/field-reports/${r.id}/edit`)}
                              >
                                <Edit2 size={12} />
                              </button>
                            )}
                            {canAssign && (
                              <button
                                className="btn btn--ghost btn--xs"
                                title={r.primary_officer ? 'Reassign officer' : 'Assign officer'}
                                onClick={() => openAssignDialog(r)}
                              >
                                <UserCheck size={12} />
                              </button>
                            )}
                            {(r.report_type === 'enforcement' || r.screening) && (
                              <button
                                className="btn btn--ghost btn--xs"
                                title="View document"
                                onClick={() => setViewDoc(
                                  r.screening
                                    ? { type: 'screening', record: { ...r.screening, sector_prefix: r.screening.sector_prefix ?? r.sector_prefix } }
                                    : { type: 'enforcement', record: r }
                                )}
                              >
                                <FileText size={12} />
                              </button>
                            )}
                            {canEditAllEntries && (
                              <button
                                className="btn btn--ghost btn--xs btn--danger"
                                title="Delete field report"
                                disabled={deletingId === r.id}
                                onClick={() => handleDeleteReport(r.id)}
                              >
                                <Trash2 size={12} />
                              </button>
                            )}
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}

      {filtered.length > 0 && viewMode === 'cards' && (
      <div className="field-report-list">
        {filtered.map((r) => {
          const isOpen    = expanded === r.id
          const isSaving  = saving[r.id]
          const isFnSaving = saving[`fn-${r.id}`]
          const isScSaving = saving[`sc-${r.id}`]
          const typeStyle = TYPE_COLORS[r.report_type] ?? TYPE_COLORS.enforcement
          const isAssigned = Boolean(r.primary_officer)

          return (
            <div key={r.id} className={`field-report-card${selectedIdSet.has(r.id) ? ' cross-record-item--selected' : ''}`}>
              <div
                className="field-report-card__header"
                onClick={() => setExpanded(isOpen ? null : r.id)}
              >
                <div className="field-report-card__main">
                  {canEditAllEntries && !r.synthetic && (
                    <label className="bulk-card-checkbox" onClick={(e) => e.stopPropagation()}>
                      <input type="checkbox" checked={selectedIdSet.has(r.id)} onChange={() => toggleReportSelection(r.id)} />
                    </label>
                  )}
                  <span className="field-report-card__name">{r.facility_name}</span>
                  {r.report_type && (
                    <span className="record-badge" style={typeStyle}>
                      {TYPE_LABELS[r.report_type] ?? r.report_type}
                    </span>
                  )}
                  {r.synthetic && (
                    <span className="record-badge" style={{ background: '#eef2ff', color: '#3730a3' }}>
                      From facility record
                    </span>
                  )}
                  {r.sector_prefix && (
                    <span className="field-report-card__sector">{sectorName(r.sector_prefix)}</span>
                  )}
                  <span className="record-badge" style={statusStyle(REPORTING_OPTIONS, r.reporting_status)}>
                    {REPORTING_OPTIONS.find((o) => o.value === r.reporting_status)?.label ?? r.reporting_status}
                  </span>
                  {r.assigned_file_number && (
                    <span className="record-badge" style={{ background: '#ede9fe', color: '#5b21b6' }}>
                      {r.assigned_file_number}
                    </span>
                  )}
                </div>
                <div className="field-report-card__meta">
                  <span>
                    {r.report_type === 'enforcement' && r.date
                      ? fmtDate(r.date)
                      : fmtDate(r.created_at)
                    } · {r.officer_name ?? '—'}
                  </span>
                  {isOpen ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                </div>
              </div>

              {/* Assignment row — always visible */}
              <div className="field-report-assignment-row" onClick={(e) => e.stopPropagation()}>
                <UserCheck size={13} style={{ color: isAssigned ? '#1d4ed8' : '#9ca3af', flexShrink: 0 }} />
                {isAssigned ? (
                  <span className="permit-assignment-row__name">{r.primary_officer_name}</span>
                ) : (
                  <span className="permit-assignment-row__unassigned">Unassigned</span>
                )}
                {r.supporting_officers?.length > 0 && (
                  <span style={{ fontSize: 11, color: '#6b7280' }}>+{r.supporting_officers.length} supporting</span>
                )}
                {r.synthetic ? (
                  <>
                    <button
                      className="btn btn--ghost btn--xs"
                      style={{ marginLeft: 'auto' }}
                      onClick={() => navigate(facilityPath(r.assigned_file_number), { state: { tab: 'enforcement' } })}
                    >
                      Open Facility →
                    </button>
                    {canEditReport(r) && (
                      <button
                        className="btn btn--ghost btn--xs"
                        onClick={() => navigate(enforcementEditPath(r))}
                      >
                        <Edit2 size={12} /> Edit
                      </button>
                    )}
                  </>
                ) : (
                  <>
                    {canEditReport(r) && (
                      <>
                        <button
                          className="btn btn--ghost btn--xs"
                          style={{ marginLeft: 'auto' }}
                          onClick={() => navigate(`/field-reports/${r.id}/edit`)}
                        >
                          <Edit2 size={12} /> Edit
                        </button>
                        {canEditAllEntries && (
                          <button
                            className="btn btn--ghost btn--xs btn--danger"
                            onClick={() => handleDeleteReport(r.id)}
                            disabled={deletingId === r.id}
                          >
                            <Trash2 size={12} /> {deletingId === r.id ? 'Deleting…' : 'Delete'}
                          </button>
                        )}
                      </>
                    )}
                    {canAssign && (
                      <button
                        className="btn btn--ghost btn--xs"
                        style={{ marginLeft: canEditAllEntries ? 0 : 'auto' }}
                        onClick={() => openAssignDialog(r)}
                      >
                        {isAssigned ? 'Reassign' : 'Assign'}
                      </button>
                    )}
                  </>
                )}
              </div>

              {isOpen && (
                <div className="field-report-card__body">
                  {/* Facility details */}
                  <div className="field-report-section">
                    <div className="field-report-section__title">Facility Details</div>
                    <div className="field-report-grid">
                      {r.type_of_undertaking && <FieldRow label="Type"     value={r.type_of_undertaking} />}
                      {r.location            && <FieldRow label="Location"  value={r.location} />}
                      {r.district            && <FieldRow label="District"  value={districtName(r.district)} />}
                      {r.contact_person      && <FieldRow label="Contact"   value={r.contact_person} />}
                      {r.phone               && <FieldRow label="Phone"     value={r.phone} />}
                    </div>
                  </div>

                  {/* Enforcement details */}
                  {r.report_type === 'enforcement' && (
                    <div className="field-report-section">
                      <div className="field-report-section__title" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <span>Enforcement Details</span>
                        <div style={{ display: 'flex', gap: 6 }}>
                          <button className="btn btn--ghost btn--xs" onClick={() => setViewDoc({ type: 'enforcement', record: r })}>
                            <FileText size={12} /> View
                          </button>
                          {canEditReport(r) && (
                            <button
                              className="btn btn--ghost btn--xs"
                              onClick={() => navigate(r.synthetic ? enforcementEditPath(r) : `/field-reports/${r.id}/edit`)}
                            >
                              <Edit2 size={12} /> Edit
                            </button>
                          )}
                        </div>
                      </div>
                      <div className="field-report-grid">
                        {r.action_taken        && <FieldRow label="Action"    value={actionLabel(r.action_taken)} />}
                        {r.follow_up_date      && <FieldRow label="Follow-up" value={fmtDate(r.follow_up_date)} />}
                        {r.enforcement_location && <FieldRow label="Location" value={r.enforcement_location} />}
                        {r.coordinates && (
                          <FieldRow label="GPS" value={`${r.coordinates.lat.toFixed(6)}, ${r.coordinates.lng.toFixed(6)}`} />
                        )}
                      </div>
                      {r.notes && <p className="field-report-notes">{r.notes}</p>}
                      {r.photos?.length > 0 && (
                        <div className="attachment-grid" style={{ marginTop: 8 }}>
                          {r.photos.map((url, i) => (
                            <a key={i} href={url} target="_blank" rel="noreferrer" className="attachment-link">
                              Photo {i + 1}
                            </a>
                          ))}
                        </div>
                      )}
                    </div>
                  )}

                  {/* Walk-in notes */}
                  {r.report_type === 'walk_in' && r.notes && (
                    <div className="field-report-section">
                      <div className="field-report-section__title">Notes</div>
                      <p className="field-report-notes">{r.notes}</p>
                    </div>
                  )}

                  {/* Screening + report actions — not applicable to facility-sourced enforcement rows */}
                  {!r.synthetic && (
                  <>
                  <div className="field-report-section">
                    <div className="field-report-section__title" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <span>Screening Record</span>
                      {r.screening && (
                        <div style={{ display: 'flex', gap: 6 }}>
                          <button
                            className="btn btn--ghost btn--xs"
                            onClick={() => setViewDoc({
                              type: 'screening',
                              record: { ...r.screening, sector_prefix: r.screening.sector_prefix ?? r.sector_prefix },
                            })}
                          >
                            <FileText size={12} /> View
                          </button>
                          {canEditReport(r) && (
                            <button className="btn btn--ghost btn--xs" onClick={() => navigate(`/field-reports/${r.id}/edit`)}>
                              <Edit2 size={12} /> Edit
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                    {r.screening_ref ? (
                      <div className="field-report-grid">
                        <p className="field-report-notes" style={{ gridColumn: '1/-1' }}>
                          The screening is on facility {r.screening_ref.file_number}&apos;s Screenings tab.
                        </p>
                        <div style={{ gridColumn: '1/-1' }}>
                          <button className="btn btn--ghost btn--xs"
                            onClick={() => navigate(facilityPath(r.screening_ref.file_number, `/screenings/${r.screening_ref.id}/edit`))}>
                            <Edit2 size={12} /> Open screening
                          </button>
                        </div>
                      </div>
                    ) : r.screening ? (
                      <div className="field-report-grid">
                        <FieldRow label="Date"    value={fmtDate(r.screening.date)} />
                        <FieldRow label="Officer" value={r.screening.officer_name} />
                        {(r.screening.company_name || r.screening.proponent_name) && (
                          <FieldRow label="Proponent/Company" value={r.screening.company_name || r.screening.proponent_name} />
                        )}
                        {r.screening.type_of_undertaking && (
                          <FieldRow label="Type" value={r.screening.type_of_undertaking} />
                        )}
                        {r.screening.coordinates && (
                          <FieldRow label="GPS" value={`${r.screening.coordinates.lat.toFixed(6)}, ${r.screening.coordinates.lng.toFixed(6)}`} />
                        )}
                        {r.screening.notes && <p className="field-report-notes" style={{ gridColumn: '1/-1' }}>{r.screening.notes}</p>}
                        {r.screening.photos?.length > 0 && (
                          <div className="attachment-grid" style={{ gridColumn: '1/-1', marginTop: 4 }}>
                            {r.screening.photos.map((url, i) => (
                              <a key={i} href={url} target="_blank" rel="noreferrer" className="attachment-link">Photo {i + 1}</a>
                            ))}
                          </div>
                        )}
                      </div>
                    ) : (
                      <InlineScreeningForm
                        reportId={r.id}
                        staffName={staff?.name ?? ''}
                        userId={user.uid}
                        saving={isScSaving}
                        onSave={(data) => handleAddScreening(r.id, data)}
                      />
                    )}
                  </div>

                  {/* Admin actions */}
                  {(canManageReportFields || canEditAllEntries) && (
                    <div className="field-report-section">
                      <div className="field-report-section__title">Report Actions</div>
                      <div className="field-report-admin-row">
                        {canManageReportFields && (
                          <div className="form-group" style={{ flex: 1 }}>
                            <label>Reporting Status</label>
                            <select className="select" value={r.reporting_status} disabled={isSaving}
                              onChange={(e) => handleStatusChange(r.id, 'reporting_status', e.target.value)}>
                              {REPORTING_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                            </select>
                          </div>
                        )}
                        {canEditAllEntries && (
                          <div className="form-group" style={{ flex: 1 }}>
                            <label>
                              Assign File Number
                              {r.assigned_file_number
                                ? <span style={{ color: '#16a34a', marginLeft: 6, fontWeight: 400 }}>✓ {r.assigned_file_number}</span>
                                : <span style={{ color: '#9ca3af', marginLeft: 6, fontWeight: 400 }}>— creates a new facility</span>
                              }
                            </label>
                            <div style={{ display: 'flex', gap: 6 }}>
                              <input
                                key={r.assigned_file_number ?? 'none'}
                                className="input"
                                defaultValue={r.assigned_file_number ?? ''}
                                placeholder="e.g. CI42"
                                id={`fn-${r.id}`}
                                disabled={isFnSaving}
                                style={{ textTransform: 'uppercase' }}
                              />
                              <button
                                className="btn btn--primary btn--sm"
                                disabled={isFnSaving}
                                onClick={() => {
                                  const el = document.getElementById(`fn-${r.id}`)
                                  handleFileNumberAssign(r.id, el.value)
                                }}
                              >
                                {isFnSaving ? <Loader size={13} style={{ animation: 'spin 1s linear infinite' }} /> : 'Save'}
                              </button>
                            </div>
                            {r.assigned_file_number && (
                              <button
                                className="btn btn--ghost btn--sm"
                                style={{ marginTop: 4 }}
                                onClick={() => navigate(facilityPath(r.assigned_file_number))}
                              >
                                Open Facility →
                              </button>
                            )}
                            {r.assigned_file_number && (
                              <button
                                className="btn btn--ghost btn--sm btn--danger"
                                style={{ marginTop: 4, marginLeft: 6 }}
                                disabled={isFnSaving}
                                onClick={() => handleUnlink(r)}
                              >
                                <Unlink size={13} /> Unlink from facility
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                  </>
                  )}
                </div>
              )}
            </div>
          )
        })}
      </div>
      )}

      <AssignOfficerDialog
        key={assignDialogReport?.id ?? 'none'}
        open={Boolean(assignDialogReport)}
        onClose={() => setAssignDialogReport(null)}
        onAssign={handleAssign}
        onUnassign={handleUnassign}
        record={assignDialogReport ? { ...assignDialogReport, label: assignDialogReport.facility_name } : null}
        currentUid={user?.uid}
        currentRole={role}
        allStaff={allStaff ?? []}
      />
    </div>
  )
}

function FieldRow({ label, value }) {
  return (
    <div className="field-report-row">
      <span className="field-report-row__label">{label}</span>
      <span className="field-report-row__value">{value}</span>
    </div>
  )
}

function InlineScreeningForm({ staffName, saving, onSave }) {
  const [open, setOpen]   = useState(false)
  const [date, setDate]   = useState('')
  const [notes, setNotes] = useState('')

  async function handleSave() {
    if (!date) { alert('Screening date is required.'); return }
    await onSave({
      date:         inputToTs(date),
      officer_name: staffName,
      notes:        notes.trim(),
      photos:       [],
      coordinates:  null,
    })
    setOpen(false)
  }

  if (!open) {
    return (
      <button className="btn btn--ghost btn--sm" onClick={() => setOpen(true)}>
        + Add Screening Record
      </button>
    )
  }

  return (
    <div className="inline-screening-form">
      <div className="form-row">
        <div className="form-group">
          <label>Date <span style={{ color: '#ef4444' }}>*</span></label>
          <input className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </div>
        <div className="form-group">
          <label>Officer</label>
          <input className="input" value={staffName} readOnly
            style={{ background: '#f9fafb', color: '#6b7280', cursor: 'not-allowed' }} />
        </div>
      </div>
      <div className="form-group">
        <label>Notes</label>
        <textarea className="input textarea" rows={2} value={notes}
          onChange={(e) => setNotes(e.target.value)} placeholder="Observations during visit…" />
      </div>
      <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
        <button className="btn btn--primary btn--sm" disabled={saving} onClick={handleSave}>
          {saving ? <Loader size={13} style={{ animation: 'spin 1s linear infinite' }} /> : 'Save Screening'}
        </button>
        <button className="btn btn--ghost btn--sm" onClick={() => setOpen(false)}>Cancel</button>
      </div>
    </div>
  )
}

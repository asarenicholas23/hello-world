import { useEffect, useState } from 'react'
import { useNavigate, useParams, useLocation } from 'react-router-dom'
import {
  ArrowLeft, Edit2, Trash2, MapPin, Phone, Mail, User,
  Building2, Hash, FileText, Banknote, ClipboardList,
  Activity, ShieldAlert, AlertCircle, ExternalLink, CheckSquare,
  UserCheck, Clock, FileCheck, FileSignature,
} from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import { getFacility, deleteFacility } from '../firebase/facilities'
import { assignRecord, unassignRecord, addSupportingOfficerToRecord, getRecordAssignmentHistory } from '../firebase/assignments'
import { listStaff } from '../firebase/staff'
import { createNotification } from '../firebase/notifications'
import { SECTOR_COLORS, DISTRICTS, FIELD_ROLES, ADMIN_ROLES, ROLE_LABEL, hasFullDataAccess } from '../data/constants'
import Spinner from '../components/Spinner'
import AssignOfficerDialog from '../components/AssignOfficerDialog'
import WorkflowPanel from '../components/WorkflowPanel'
import PermitsTab from '../components/tabs/PermitsTab'
import FinanceTab from '../components/tabs/FinanceTab'
import ScreeningsTab from '../components/tabs/ScreeningsTab'
import SiteVerificationsTab from '../components/tabs/SiteVerificationsTab'
import MonitoringTab from '../components/tabs/MonitoringTab'
import MonitoringReportsTab from '../components/tabs/MonitoringReportsTab'
import EnforcementTab from '../components/tabs/EnforcementTab'
import DocumentsTab from '../components/tabs/DocumentsTab'
import FacilityComplianceCard from '../components/FacilityComplianceCard'
import FileLocationBar from '../components/FileLocationBar'
import ScheduleModal from '../components/ScheduleModal'
import { decodeFileNumberParam, facilityPath } from '../utils/fileNumbers'
import { facilitySubSector } from '../utils/subSectors'

const SUB_RECORD_TABS = [
  { key: 'permits',            label: 'Permits',            icon: FileText },
  { key: 'finance',            label: 'Finance',            icon: Banknote },
  { key: 'screenings',         label: 'Screening',          icon: ClipboardList },
  { key: 'site_verifications', label: 'Site Verification',  icon: CheckSquare },
  { key: 'monitoring',         label: 'Monitoring',         icon: Activity },
  { key: 'monitoring_reports', label: 'Reports',            icon: FileCheck },
  { key: 'enforcement',        label: 'Enforcement',        icon: ShieldAlert },
  { key: 'documents',          label: 'Documents',          icon: FileSignature },
]

const ACTION_LABELS = {
  assigned:         'Assigned',
  reassigned:       'Reassigned',
  unassigned:       'Unassigned',
  supporting_added: 'Supporting officer added',
}

function formatTimestamp(ts) {
  if (!ts) return '—'
  const d = ts.toDate ? ts.toDate() : new Date(ts)
  return d.toLocaleDateString('en-GH', { day: 'numeric', month: 'short', year: 'numeric' })
}

function districtName(code) {
  return DISTRICTS.find((d) => d.code === code)?.name ?? code ?? '—'
}

export default function FacilityDetail() {
  const params = useParams()
  const fileNumber = decodeFileNumberParam(params.fileNumber)
  const { user, role, dataAccess } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()

  const [facility, setFacility]     = useState(null)
  const [loading, setLoading]       = useState(true)
  const [error, setError]           = useState('')
  const [activeTab, setActiveTab]   = useState(location.state?.tab ?? 'permits')
  const [deleting, setDeleting]     = useState(false)

  // Workflow state
  const [workflowOpen, setWorkflowOpen]     = useState(false)

  // Schedule generator
  const [scheduleOpen, setScheduleOpen]     = useState(false)

  // Assignment state
  const [dialogOpen, setDialogOpen]         = useState(false)
  const [allStaff, setAllStaff]             = useState(null)
  const [historyOpen, setHistoryOpen]       = useState(false)
  const [history, setHistory]               = useState([])
  const [historyLoading, setHistoryLoading] = useState(false)
  const [successMsg, setSuccessMsg]         = useState('')

  const canAssign = ADMIN_ROLES.has(role) || FIELD_ROLES.has(role)
  const canEditAllEntries = hasFullDataAccess(role, dataAccess)

  useEffect(() => {
    getFacility(fileNumber)
      .then((data) => {
        if (!data) setError('Facility not found.')
        else setFacility(data)
      })
      .catch(() => setError('Failed to load facility.'))
      .finally(() => setLoading(false))
  }, [fileNumber])

  useEffect(() => {
    if (location.state?.tab) {
      setActiveTab(location.state.tab)
      window.history.replaceState({}, '')
    }
  }, [location.state?.tab])

  async function openAssignDialog() {
    setDialogOpen(true)
    if (!allStaff) setAllStaff(await listStaff())
  }

  async function handleAssign({ toUid, toName, type }) {
    if (type === 'supporting') {
      await addSupportingOfficerToRecord({
        basePath: 'facilities', recordId: fileNumber,
        officerUid: toUid, actorUid: user.uid, actorRole: role,
      })
      setFacility((f) => ({
        ...f, supporting_officers: [...(f.supporting_officers ?? []), toUid],
      }))
      createNotification(
        toUid, 'supporting_assigned',
        `You have been added as a supporting officer for ${facility.name} (${fileNumber}).`,
        { fileNumber, facilityName: facility.name },
      ).catch(() => {})
    } else {
      await assignRecord({
        basePath: 'facilities', recordId: fileNumber,
        toUid, toName, actorUid: user.uid, actorRole: role,
        fromUid: facility.primary_officer ?? null,
      })
      setFacility((f) => ({ ...f, primary_officer: toUid, primary_officer_name: toName }))
      createNotification(
        toUid, 'facility_assigned',
        `You have been assigned to facility ${facility.name} (${fileNumber}).`,
        { fileNumber, facilityName: facility.name },
      ).catch(() => {})
    }
    flash(type === 'supporting' ? `Supporting officer added.` : `Facility assigned to ${toName}.`)
  }

  async function handleUnassign() {
    await unassignRecord({
      basePath: 'facilities', recordId: fileNumber,
      fromUid: facility.primary_officer,
      actorUid: user.uid, actorRole: role,
    })
    setFacility((f) => ({ ...f, primary_officer: null, primary_officer_name: null }))
    flash('Facility unassigned.')
  }

  async function toggleHistory() {
    if (historyOpen) { setHistoryOpen(false); return }
    setHistoryOpen(true)
    setHistoryLoading(true)
    try { setHistory(await getRecordAssignmentHistory('facilities', fileNumber)) }
    finally { setHistoryLoading(false) }
  }

  function flash(msg) {
    setSuccessMsg(msg)
    setTimeout(() => setSuccessMsg(''), 3500)
  }

  async function handleDelete() {
    if (!window.confirm(`Delete "${facility.name}" (${facility.file_number})?\n\nThis is permanent and cannot be undone.`)) return
    setDeleting(true)
    try {
      await deleteFacility(fileNumber)
      navigate('/facilities', { replace: true })
    } catch {
      setError('Failed to delete facility. Try again.')
      setDeleting(false)
    }
  }

  if (loading) return <Spinner size={40} />

  if (error) {
    return (
      <div className="page">
        <button className="btn btn--ghost btn--sm btn--back" onClick={() => navigate('/facilities')}>
          <ArrowLeft size={14} /> Back
        </button>
        <div className="login-error" style={{ marginTop: 16 }}>
          <AlertCircle size={15} /> {error}
        </div>
      </div>
    )
  }

  const colors     = SECTOR_COLORS[facility.sector_prefix] ?? { bg: '#f3f4f6', text: '#374151' }
  const isAssigned = Boolean(facility.primary_officer)

  return (
    <div className="page">
      <button className="btn btn--ghost btn--sm btn--back" onClick={() => navigate('/facilities')}>
        <ArrowLeft size={14} /> Back to Facilities
      </button>

      {/* Header */}
      <div className="detail-header">
        <div style={{ flex: 1 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: 6 }}>
            <span className="file-num" style={{ fontSize: 15 }}>{facility.file_number}</span>
            <span
              className="facility-sector-badge"
              style={{ background: colors.bg, color: colors.text, fontWeight: 700, fontSize: 12, padding: '2px 10px', borderRadius: 999 }}
            >
              {facility.sector}
            </span>
            {facilitySubSector(facility) && (
              <span className="sub-sector-tag" style={{ marginLeft: 0 }} title={facilitySubSector(facility).detected ? 'Read from the type of undertaking' : undefined}>
                {facilitySubSector(facility).name}
              </span>
            )}
            <span className="badge badge--gray">{districtName(facility.district)}</span>
            <span className="badge badge--gray">{facility.region}</span>
          </div>
          <div className="page-title" style={{ fontSize: 20 }}>{facility.name}</div>
          {facility.type_of_undertaking && (
            <div className="page-subtitle">{facility.type_of_undertaking}</div>
          )}
        </div>

        {canEditAllEntries && (
          <div className="action-buttons">
            <button className="btn btn--ghost btn--sm" onClick={() => navigate(facilityPath(fileNumber, '/edit'))}>
              <Edit2 size={14} /> Edit
            </button>
            <button className="btn btn--ghost btn--sm" onClick={() => setScheduleOpen(true)}>
              <FileSignature size={14} /> Generate Schedule
            </button>
            {role === 'admin' && (
              <button
                className="btn btn--ghost btn--sm"
                style={{ color: '#dc2626', borderColor: '#fecaca' }}
                onClick={handleDelete}
                disabled={deleting}
              >
                <Trash2 size={14} /> {deleting ? 'Deleting…' : 'Delete'}
              </button>
            )}
          </div>
        )}
      </div>

      {/* Assignment bar */}
      {successMsg && (
        <div className="assign-success-banner">
          <UserCheck size={14} /> {successMsg}
        </div>
      )}
      <div className="facility-assignment-bar">
        <UserCheck size={14} style={{ flexShrink: 0, color: isAssigned ? '#1d4ed8' : '#9ca3af' }} />
        {isAssigned ? (
          <>
            <span className="facility-assignment-bar__name">{facility.primary_officer_name}</span>
            {facility.supporting_officers?.length > 0 && (
              <span className="facility-assignment-bar__supporting">
                +{facility.supporting_officers.length} supporting
              </span>
            )}
          </>
        ) : (
          <span className="facility-assignment-bar__unassigned">No officer assigned</span>
        )}
        <div style={{ marginLeft: 'auto', display: 'flex', gap: 6 }}>
          {canAssign && (
            <button className="btn btn--ghost btn--xs" onClick={openAssignDialog}>
              {isAssigned ? 'Reassign' : 'Assign Officer'}
            </button>
          )}
          <button
            className="btn btn--ghost btn--xs"
            style={{ color: '#6b7280', fontSize: 11 }}
            onClick={toggleHistory}
          >
            <Clock size={11} /> {historyOpen ? 'Hide history' : 'History'}
          </button>
        </div>
      </div>

      {/* Where the paper file is (File Register) */}
      <FileLocationBar
        facility={facility}
        onChange={(loc) => setFacility((f) => ({ ...f, file_location: loc }))}
      />

      {/* Workflow bar */}
      <div className="facility-workflow-bar">
        <CheckSquare size={14} style={{ color: '#059669', flexShrink: 0 }} />
        <span className="permit-workflow-label">
          Permit workflows are tracked per permit case.
        </span>
        <button
          className="btn btn--ghost btn--xs"
          style={{ marginLeft: 'auto' }}
          onClick={() => setWorkflowOpen(true)}
        >
          Open Permit Workflow →
        </button>
      </div>

      {historyOpen && (
        <div className="assignment-history" style={{ margin: '4px 0 12px' }}>
          {historyLoading ? (
            <span style={{ fontSize: 12, color: '#9ca3af' }}>Loading…</span>
          ) : history.length === 0 ? (
            <span style={{ fontSize: 12, color: '#9ca3af' }}>No assignment history yet.</span>
          ) : (
            history.map((h) => (
              <div key={h.id} className="assignment-history__item">
                <span className="assignment-history__action">{ACTION_LABELS[h.action] ?? h.action}</span>
                {h.to_officer && <span> → {h.to_officer}</span>}
                <span className="assignment-history__meta">
                  · {ROLE_LABEL[h.actor_role] ?? h.actor_role}
                  {h.timestamp && ` · ${new Date(h.timestamp.toMillis()).toLocaleDateString('en-GH', { day: 'numeric', month: 'short', year: 'numeric' })}`}
                </span>
              </div>
            ))
          )}
        </div>
      )}

      {/* Info grid */}
      <div className="detail-grid">
        <div className="card">
          <div className="card-header"><span className="card-title">Location</span></div>
          <div className="info-list">
            <InfoRow icon={MapPin}    label="Location" value={facility.location} />
            <InfoRow icon={Building2} label="District" value={districtName(facility.district)} />
            <InfoRow icon={Building2} label="Region"   value={facility.region} />
            {facility.coordinates ? (
              <div className="info-item">
                <MapPin size={14} />
                <span>
                  {facility.coordinates.lat.toFixed(6)}, {facility.coordinates.lng.toFixed(6)}
                  <a
                    href={`https://www.google.com/maps?q=${facility.coordinates.lat},${facility.coordinates.lng}`}
                    target="_blank" rel="noopener noreferrer"
                    style={{ marginLeft: 8, color: '#065f46', display: 'inline-flex', alignItems: 'center', gap: 3 }}
                  >
                    Maps <ExternalLink size={10} />
                  </a>
                </span>
              </div>
            ) : (
              <InfoRow icon={MapPin} label="GPS" value="Not captured" muted />
            )}
          </div>
        </div>

        <div className="card">
          <div className="card-header"><span className="card-title">Contact</span></div>
          <div className="info-list">
            <InfoRow icon={User}  label="Contact"     value={facility.contact_person} />
            <InfoRow icon={User}  label="Designation" value={facility.designation} />
            <InfoRow icon={Phone} label="Phone"       value={facility.phone} />
            <InfoRow icon={Mail}  label="Email"       value={facility.email} />
            <InfoRow icon={Hash}  label="TIN"         value={facility.entity_tin} />
            <InfoRow icon={MapPin} label="Address"    value={facility.address} />
          </div>
        </div>
      </div>

      <FacilityComplianceCard
        fileNumber={fileNumber}
        sectorPrefix={facility.sector_prefix}
        onOpen={() => setActiveTab('monitoring')}
      />

      <div style={{ fontSize: 12, color: '#9ca3af', display: 'flex', gap: 16, flexWrap: 'wrap' }}>
        <span>Registered: {formatTimestamp(facility.created_at)}</span>
        {facility.updated_at && facility.updated_at !== facility.created_at && (
          <span>Last updated: {formatTimestamp(facility.updated_at)}</span>
        )}
      </div>

      {/* Sub-record tabs */}
      <div className="card">
        <div className="card-header"><span className="card-title">Records</span></div>
        <div className="tabs">
          {SUB_RECORD_TABS.map((tab) => {
            const TabIcon = tab.icon
            return (
              <button
                key={tab.key}
                className={`tab${activeTab === tab.key ? ' tab--active' : ''}`}
                onClick={() => setActiveTab(tab.key)}
              >
                <TabIcon size={13} />
                {tab.label}
              </button>
            )
          })}
        </div>
        <div style={{ padding: '4px 0 8px' }}>
          {activeTab === 'permits'            && <PermitsTab           fileNumber={fileNumber} facilityOfficer={facility.primary_officer ?? null} />}
          {activeTab === 'finance'            && <FinanceTab           fileNumber={fileNumber} role={role} dataAccess={dataAccess} facility={facility} />}
          {activeTab === 'screenings'         && <ScreeningsTab        fileNumber={fileNumber} role={role} dataAccess={dataAccess} />}
          {activeTab === 'site_verifications' && <SiteVerificationsTab fileNumber={fileNumber} role={role} dataAccess={dataAccess} />}
          {activeTab === 'monitoring'         && <MonitoringTab        fileNumber={fileNumber} role={role} dataAccess={dataAccess} />}
          {activeTab === 'monitoring_reports' && <MonitoringReportsTab fileNumber={fileNumber} facilityName={facility.name} />}
          {activeTab === 'enforcement'        && <EnforcementTab       fileNumber={fileNumber} role={role} dataAccess={dataAccess} />}
          {activeTab === 'documents'          && <DocumentsTab         fileNumber={fileNumber} />}
        </div>
      </div>

      {workflowOpen && (
        <WorkflowPanel
          facility={facility}
          onClose={() => setWorkflowOpen(false)}
          onUpdated={(updated) => setFacility(updated)}
        />
      )}

      {scheduleOpen && (
        <ScheduleModal facility={facility} fileNumber={fileNumber} onClose={() => setScheduleOpen(false)} />
      )}

      <AssignOfficerDialog
        key={dialogOpen ? fileNumber : 'closed'}
        open={dialogOpen}
        onClose={() => setDialogOpen(false)}
        onAssign={handleAssign}
        onUnassign={handleUnassign}
        record={{ ...facility, label: facility.name }}
        currentUid={user?.uid}
        currentRole={role}
        allStaff={allStaff ?? []}
      />
    </div>
  )
}

function InfoRow({ icon, label, value, muted }) {
  const RowIcon = icon
  return (
    <div className="info-item">
      <RowIcon size={14} />
      <span style={muted ? { color: '#9ca3af' } : {}}>
        <span style={{ color: '#9ca3af', marginRight: 4 }}>{label}:</span>
        {value || <span style={{ color: '#d1d5db' }}>—</span>}
      </span>
    </div>
  )
}

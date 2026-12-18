import { useEffect, useState } from 'react'
import { FolderOpen, Clock } from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import { canManageFiles, listFileMovements, listStorageUnits } from '../firebase/fileLocations'
import { listStaff } from '../firebase/staff'
import { daysSince, isOverdue, levelPurposeLabel, locationLabel, unitsByCode } from '../utils/fileLocations'
import { fmtDate } from '../utils/records'
import MoveFileDialog from './MoveFileDialog'

/** Where the facility's paper file is. Everyone sees it; managers move it. */
export default function FileLocationBar({ facility, onChange }) {
  const { role, isIT } = useAuth()
  const canMove = canManageFiles(role, isIT)
  const [units, setUnits] = useState([])
  const [staffList, setStaffList] = useState(null)
  const [moveOpen, setMoveOpen] = useState(false)
  const [historyOpen, setHistoryOpen] = useState(false)
  const [history, setHistory] = useState(null)

  useEffect(() => { listStorageUnits().then(setUnits).catch(() => {}) }, [])

  const loc = facility.file_location
  const days = daysSince(loc?.since)
  const overdue = isOverdue(loc)
  const unit = loc?.kind === 'shelf' ? unitsByCode(units).get(loc.unit) : null
  const purpose = unit ? levelPurposeLabel(unit, loc.level) : ''

  async function openMove() {
    if (!staffList) setStaffList(await listStaff())
    setMoveOpen(true)
  }

  async function toggleHistory() {
    if (historyOpen) { setHistoryOpen(false); return }
    setHistoryOpen(true)
    setHistory(null)
    setHistory(await listFileMovements(facility.file_number).catch(() => []))
  }

  return (
    <>
      <div className={`facility-assignment-bar file-loc-bar file-loc-bar--${loc?.kind ?? 'none'}${overdue ? ' file-loc-bar--overdue' : ''}`}>
        <FolderOpen size={14} style={{ flexShrink: 0 }} />
        <span className="file-loc-bar__label">Paper file:</span>
        <span className="facility-assignment-bar__name">{locationLabel(loc, units)}</span>
        {purpose && <span className="file-loc-bar__meta">{purpose}</span>}
        {loc?.since && (
          <span className="file-loc-bar__meta">
            {loc.kind === 'staff' ? `${days} day${days === 1 ? '' : 's'}` : `since ${fmtDate(loc.since)}`}
          </span>
        )}
        {overdue && <span className="badge badge--red">Overdue</span>}
        <div style={{ marginLeft: 'auto', display: 'flex', gap: 6 }}>
          {canMove && (
            <button className="btn btn--ghost btn--xs" onClick={openMove}>Move file</button>
          )}
          <button className="btn btn--ghost btn--xs" style={{ color: '#6b7280', fontSize: 11 }} onClick={toggleHistory}>
            <Clock size={11} /> {historyOpen ? 'Hide moves' : 'Moves'}
          </button>
        </div>
      </div>

      {historyOpen && (
        <div className="assignment-history" style={{ margin: '4px 0 12px' }}>
          {history == null ? (
            <span style={{ fontSize: 12, color: '#9ca3af' }}>Loading…</span>
          ) : history.length === 0 ? (
            <span style={{ fontSize: 12, color: '#9ca3af' }}>No moves recorded yet.</span>
          ) : history.map((h) => (
            <div key={h.id} className="assignment-history__item">
              <span className="assignment-history__action">{locationLabel(h.to, units)}</span>
              {h.from && <span style={{ color: '#9ca3af' }}> (from {locationLabel(h.from, units)})</span>}
              <span className="assignment-history__meta">
                · {fmtDate(h.at)}{h.by_name ? ` · by ${h.by_name}` : ''}{h.note ? ` · ${h.note}` : ''}
              </span>
            </div>
          ))}
        </div>
      )}

      {moveOpen && (
        <MoveFileDialog
          files={[facility]}
          units={units}
          staffList={staffList ?? []}
          onClose={() => setMoveOpen(false)}
          onMoved={(res) => {
            onChange?.(res[facility.file_number])
            if (historyOpen) listFileMovements(facility.file_number).then(setHistory).catch(() => {})
          }}
        />
      )}
    </>
  )
}

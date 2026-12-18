import { useMemo, useState } from 'react'
import { X, FolderInput, AlertCircle } from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import { moveFiles } from '../firebase/fileLocations'
import {
  SPOTS, homeFor, levelLabel, levelPurposeLabel, locationLabel, shelfLabel,
  unitsByCode, sectorShelves, fileSectorPrefix,
} from '../utils/fileLocations'

const DESTINATIONS = [
  { value: 'home',    label: 'Back to its shelf' },
  { value: 'shelf',   label: 'Shelf / drawer' },
  { value: 'staff',   label: 'Give to a staff member' },
  { value: 'desk',    label: 'Admin desk' },
  { value: 'missing', label: 'Missing' },
]

/**
 * Move one or more physical files. `files` are facility objects (with
 * file_location). Calls onMoved({ [file_number]: newLocation }).
 */
export default function MoveFileDialog({ files, units, staffList, initialDest, onClose, onMoved }) {
  const { user, staff } = useAuth()
  const single = files.length === 1 ? files[0] : null
  const allOut = files.every((f) => f.file_location?.kind === 'staff')

  const firstHome = single ? homeFor(single, units) : null
  const [dest, setDest] = useState(initialDest ?? (allOut ? 'home' : 'staff'))
  const [unit, setUnit] = useState(firstHome?.unit ?? units[0]?.code ?? '')
  const [lvl, setLvl] = useState(firstHome?.level ?? '')
  const [spot, setSpot] = useState(firstHome?.spot ?? '')
  const [staffUid, setStaffUid] = useState('')
  const [note, setNote] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  const unitMap = useMemo(() => unitsByCode(units), [units])
  const chosenUnit = unitMap.get(unit)
  const levelOptions = chosenUnit
    ? [...(chosenUnit.levels ?? []).map((l) => l.n), ...(chosenUnit.cupboard ? ['C'] : [])]
    : []
  const sortedStaff = useMemo(
    () => [...(staffList ?? [])].sort((a, b) => (a.name ?? '').localeCompare(b.name ?? '')),
    [staffList],
  )

  // For "Back to its shelf": where each file goes, and the ones with no known shelf.
  const homes = useMemo(() => files.map((f) => ({ f, home: homeFor(f, units) })), [files, units])
  const homeless = homes.filter((h) => !h.home)

  // Sector shelves for a single file, as quick picks.
  const quickShelves = single ? sectorShelves(fileSectorPrefix(single), units) : []

  function pickUnit(code) {
    setUnit(code); setLvl(''); setSpot('')
  }

  async function save() {
    setError('')
    let items
    if (dest === 'home') {
      items = homes.filter((h) => h.home).map(({ f, home }) => ({ facility: f, to: { kind: 'shelf', ...home } }))
      if (!items.length) { setError('None of these files has a known shelf. Choose "Shelf / drawer" instead.'); return }
    } else if (dest === 'shelf') {
      if (!unit || lvl === '') { setError('Choose the unit and the shelf or drawer.'); return }
      const to = { kind: 'shelf', unit, level: lvl === 'C' ? 'C' : Number(lvl), spot: chosenUnit?.type === 'shelf' && lvl !== 'C' ? spot : '' }
      items = files.map((f) => ({ facility: f, to }))
    } else if (dest === 'staff') {
      const s = sortedStaff.find((x) => x.id === staffUid)
      if (!s) { setError('Choose who is taking the file.'); return }
      items = files.map((f) => ({ facility: f, to: { kind: 'staff', staff_uid: s.id, staff_name: s.name } }))
    } else {
      items = files.map((f) => ({ facility: f, to: { kind: dest } }))
    }

    setSaving(true)
    try {
      const result = await moveFiles(items, { note, user, staff })
      onMoved(result)
      onClose()
    } catch (e) {
      setError(e?.code === 'permission-denied'
        ? 'Only the Area Head, Admin and I.T can move files.'
        : `Could not save: ${e?.message ?? e}`)
      setSaving(false)
    }
  }

  return (
    <div className="dialog-overlay" onClick={onClose}>
      <div className="dialog" style={{ maxWidth: 480 }} onClick={(e) => e.stopPropagation()}>
        <div className="dialog__header">
          <span className="dialog__title">
            <FolderInput size={16} /> {single ? `Move file ${single.file_number}` : `Move ${files.length} files`}
          </span>
          <button className="dialog__close" onClick={onClose}><X size={16} /></button>
        </div>

        <div className="dialog__body">
          {single ? (
            <div className="dialog__hint">
              <strong>{single.name}</strong><br />
              Now: {locationLabel(single.file_location, units)}
            </div>
          ) : (
            <div className="dialog__hint file-move__list">
              {files.slice(0, 30).map((f) => <span key={f.file_number} className="file-num">{f.file_number}</span>)}
              {files.length > 30 && <span>+{files.length - 30} more</span>}
            </div>
          )}

          <div className="form-group">
            <label>Move to</label>
            <div className="file-move__dests">
              {DESTINATIONS.map((d) => (
                <button
                  key={d.value}
                  type="button"
                  className={`chip-btn${dest === d.value ? ' chip-btn--active' : ''}`}
                  onClick={() => setDest(d.value)}
                >
                  {d.label}
                </button>
              ))}
            </div>
          </div>

          {dest === 'home' && (
            <div className="file-move__homes">
              {homes.slice(0, 12).map(({ f, home }) => (
                <div key={f.file_number} className="file-move__home-row">
                  <span className="file-num">{f.file_number}</span>
                  <span>→ {home ? shelfLabel(home, units) : <em style={{ color: '#b45309' }}>no shelf known</em>}</span>
                </div>
              ))}
              {homes.length > 12 && <div className="file-move__more">+{homes.length - 12} more</div>}
              {homeless.length > 0 && (
                <div className="dialog__hint" style={{ marginTop: 8, marginBottom: 0 }}>
                  {homeless.length} file{homeless.length > 1 ? 's have' : ' has'} no shelf yet (never put away, and
                  no shelf is set for the sector) and will be left as they are. Set the sector shelves under Storage setup.
                </div>
              )}
            </div>
          )}

          {dest === 'shelf' && (
            <>
              {quickShelves.length > 0 && (
                <div className="form-group">
                  <label>Shelves for this sector</label>
                  <div className="file-move__dests">
                    {quickShelves.map((q) => (
                      <button
                        key={`${q.unit}-${q.level}`}
                        type="button"
                        className={`chip-btn${unit === q.unit && String(lvl) === String(q.level) ? ' chip-btn--active' : ''}`}
                        onClick={() => { setUnit(q.unit); setLvl(q.level) }}
                      >
                        {q.unit} · {levelLabel(unitMap.get(q.unit), q.level)}
                      </button>
                    ))}
                  </div>
                </div>
              )}
              <div className="file-move__grid">
                <div className="form-group">
                  <label>Unit</label>
                  <select className="select" value={unit} onChange={(e) => pickUnit(e.target.value)}>
                    {units.map((u) => (
                      <option key={u.code} value={u.code}>{u.code} · {u.name}{u.room ? ` (${u.room})` : ''}</option>
                    ))}
                  </select>
                </div>
                <div className="form-group">
                  <label>{chosenUnit?.type === 'drawers' ? 'Drawer' : 'Shelf'}</label>
                  <select className="select" value={lvl} onChange={(e) => setLvl(e.target.value === 'C' ? 'C' : e.target.value === '' ? '' : Number(e.target.value))}>
                    <option value="">Choose…</option>
                    {levelOptions.map((n) => {
                      const purpose = levelPurposeLabel(chosenUnit, n)
                      return <option key={n} value={n}>{levelLabel(chosenUnit, n)}{purpose ? ` · ${purpose}` : ''}</option>
                    })}
                  </select>
                </div>
                {chosenUnit?.type === 'shelf' && lvl !== 'C' && (
                  <div className="form-group">
                    <label>Pile</label>
                    <select className="select" value={spot} onChange={(e) => setSpot(e.target.value)}>
                      <option value="">Any</option>
                      {SPOTS.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
                    </select>
                  </div>
                )}
              </div>
              {!units.length && <div className="dialog__hint">No shelves set up yet. Open File Register → Storage setup first.</div>}
            </>
          )}

          {dest === 'staff' && (
            <div className="form-group">
              <label>Staff member</label>
              <select className="select" value={staffUid} onChange={(e) => setStaffUid(e.target.value)} autoFocus>
                <option value="">Choose…</option>
                {sortedStaff.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </div>
          )}

          {dest === 'missing' && (
            <div className="dialog__hint">
              The file stays on the Missing list until someone finds it and you record where it is.
            </div>
          )}

          <div className="form-group" style={{ marginTop: 12 }}>
            <label>Note (optional)</label>
            <input className="input" value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. for renewal, taken to site" />
          </div>

          {error && <div className="login-error" style={{ marginTop: 12 }}><AlertCircle size={14} /> {error}</div>}
        </div>

        <div className="dialog__footer">
          <div style={{ flex: 1 }} />
          <button className="btn btn--ghost btn--sm" onClick={onClose} disabled={saving}>Cancel</button>
          <button className="btn btn--primary btn--sm" onClick={save} disabled={saving}>
            {saving ? 'Saving…' : 'Save'}
          </button>
        </div>
      </div>
    </div>
  )
}

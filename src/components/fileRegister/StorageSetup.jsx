import { useMemo, useState } from 'react'
import { Plus, Trash2, Save, AlertCircle, LayoutGrid } from 'lucide-react'
import { SECTORS } from '../../data/constants'
import { createDefaultUnits, deleteStorageUnit, saveStorageUnit } from '../../firebase/fileLocations'
import {
  DEFAULT_UNITS, LEVEL_PURPOSES, UNIT_TYPES, fileSectorPrefix, levelLabel, sectorShelves,
} from '../../utils/fileLocations'

const blankUnit = (order) => ({
  code: '', name: 'Shelf', room: '', type: 'shelf', order, cupboard: null,
  levels: [1, 2, 3, 4].map((n) => ({ n, purpose: 'spare', sectors: [] })),
})

/** Shelves and drawers, and what each shelf holds. */
export default function StorageSetup({ units, facilities, user, onSaved }) {
  const [editing, setEditing] = useState(null) // unit being edited (copy) or null
  const [isNew, setIsNew] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  const sectorCounts = useMemo(() => {
    const c = {}
    for (const f of facilities) { const p = fileSectorPrefix(f) || '?'; c[p] = (c[p] ?? 0) + 1 }
    return c
  }, [facilities])

  const filesIn = useMemo(() => {
    const c = {}
    for (const f of facilities) {
      const l = f.file_location
      if (l?.kind === 'shelf') c[l.unit] = (c[l.unit] ?? 0) + 1
    }
    return c
  }, [facilities])

  async function useDefaults() {
    setSaving(true); setError('')
    try { await createDefaultUnits(user.uid); await onSaved() }
    catch (e) { setError(e?.message ?? String(e)) }
    finally { setSaving(false) }
  }

  async function save() {
    setError('')
    const code = editing.code.trim().toUpperCase()
    if (!code) { setError('Give the unit a code, e.g. S5.'); return }
    if (isNew && units.some((u) => u.code === code)) { setError(`${code} already exists.`); return }
    setSaving(true)
    try {
      await saveStorageUnit({ ...editing, code, order: Number(editing.order) || 0 }, user.uid)
      setEditing(null)
      await onSaved()
    } catch (e) { setError(e?.message ?? String(e)) }
    finally { setSaving(false) }
  }

  async function remove(u) {
    if (filesIn[u.code]) { alert(`${filesIn[u.code]} files are recorded on ${u.code}. Move them first.`); return }
    if (!window.confirm(`Remove ${u.code} (${u.name}, ${u.room})?`)) return
    await deleteStorageUnit(u.code)
    await onSaved()
  }

  function setLevel(i, patch) {
    setEditing((e) => ({ ...e, levels: e.levels.map((l, j) => (j === i ? { ...l, ...patch } : l)) }))
  }

  function setLevelCount(n) {
    n = Math.max(1, Math.min(12, n))
    setEditing((e) => {
      const levels = e.levels.slice(0, n)
      while (levels.length < n) levels.push({ n: levels.length + 1, purpose: 'spare', sectors: [] })
      return { ...e, levels }
    })
  }

  function toggleSector(i, prefix) {
    const l = editing.levels[i]
    const has = (l.sectors ?? []).includes(prefix)
    setLevel(i, { sectors: has ? l.sectors.filter((s) => s !== prefix) : [...(l.sectors ?? []), prefix], purpose: 'facility' })
  }

  if (!units.length && !editing) {
    return (
      <div className="card">
        <div className="card-title" style={{ marginBottom: 8 }}>No shelves set up yet</div>
        <p className="page-subtitle" style={{ marginBottom: 12 }}>
          Start from the office layout ({DEFAULT_UNITS.map((u) => `${u.code} ${u.room}`).join(', ')}) and change it as needed,
          or add the units one by one.
        </p>
        {error && <div className="login-error"><AlertCircle size={14} /> {error}</div>}
        <div style={{ display: 'flex', gap: 8 }}>
          <button className="btn btn--primary btn--sm" onClick={useDefaults} disabled={saving}>
            <LayoutGrid size={14} /> {saving ? 'Setting up…' : 'Use the office layout'}
          </button>
          <button className="btn btn--ghost btn--sm" onClick={() => { setIsNew(true); setEditing(blankUnit(1)) }}>
            <Plus size={14} /> Add a unit
          </button>
        </div>
      </div>
    )
  }

  if (editing) {
    return (
      <div className="card">
        <div className="card-header">
          <span className="card-title">{isNew ? 'New unit' : `Edit ${editing.code}`}</span>
        </div>
        <div className="file-setup__grid">
          <div className="form-group">
            <label>Code (sticker on the unit)</label>
            <input className="input" value={editing.code} disabled={!isNew}
              onChange={(e) => setEditing({ ...editing, code: e.target.value.toUpperCase() })} placeholder="S5" />
          </div>
          <div className="form-group">
            <label>Description</label>
            <input className="input" value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} placeholder="Wooden shelf" />
          </div>
          <div className="form-group">
            <label>Room</label>
            <input className="input" value={editing.room} onChange={(e) => setEditing({ ...editing, room: e.target.value })} placeholder="Room 2" />
          </div>
          <div className="form-group">
            <label>Type</label>
            <select className="select" value={editing.type} onChange={(e) => setEditing({ ...editing, type: e.target.value })}>
              {Object.entries(UNIT_TYPES).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
          </div>
          <div className="form-group">
            <label>{editing.type === 'drawers' ? 'Drawers' : 'Shelves'}</label>
            <input className="input" type="number" min={1} max={12} value={editing.levels.length}
              onChange={(e) => setLevelCount(Number(e.target.value) || 1)} />
          </div>
          <div className="form-group">
            <label>Locked cupboard below</label>
            <select className="select" value={editing.cupboard ?? ''} onChange={(e) => setEditing({ ...editing, cupboard: e.target.value || null })}>
              <option value="">None</option>
              {LEVEL_PURPOSES.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
            </select>
          </div>
          <div className="form-group">
            <label>Order in lists</label>
            <input className="input" type="number" value={editing.order} onChange={(e) => setEditing({ ...editing, order: e.target.value })} />
          </div>
        </div>

        <div className="form-section-title">What each {editing.type === 'drawers' ? 'drawer' : 'shelf'} holds (counted from the top)</div>
        <div className="file-setup__levels">
          {editing.levels.map((l, i) => (
            <div key={l.n} className="file-setup__level">
              <strong style={{ minWidth: 70 }}>{levelLabel(editing, l.n)}</strong>
              <select className="select" value={l.purpose} onChange={(e) => setLevel(i, { purpose: e.target.value, sectors: e.target.value === 'facility' ? l.sectors : [] })}>
                {LEVEL_PURPOSES.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
              </select>
              {l.purpose === 'facility' && (
                <div className="file-move__dests">
                  {SECTORS.map((s) => (
                    <button key={s.prefix} type="button"
                      className={`chip-btn chip-btn--sm${(l.sectors ?? []).includes(s.prefix) ? ' chip-btn--active' : ''}`}
                      onClick={() => toggleSector(i, s.prefix)}>
                      {s.name} ({s.prefix})
                    </button>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>

        {error && <div className="login-error" style={{ marginTop: 12 }}><AlertCircle size={14} /> {error}</div>}
        <div style={{ display: 'flex', gap: 8, marginTop: 16 }}>
          <button className="btn btn--primary btn--sm" onClick={save} disabled={saving}><Save size={14} /> {saving ? 'Saving…' : 'Save'}</button>
          <button className="btn btn--ghost btn--sm" onClick={() => { setEditing(null); setError('') }} disabled={saving}>Cancel</button>
        </div>
      </div>
    )
  }

  return (
    <>
      <div className="card">
        <div className="card-header">
          <span className="card-title">Sectors and their shelves</span>
        </div>
        <div className="table-wrapper">
          <table className="table">
            <thead><tr><th>Sector</th><th>Files</th><th>Shelves</th></tr></thead>
            <tbody>
              {SECTORS.map((s) => {
                const shelves = sectorShelves(s.prefix, units)
                return (
                  <tr key={s.prefix}>
                    <td>{s.name} ({s.prefix})</td>
                    <td>{sectorCounts[s.prefix] ?? 0}</td>
                    <td>{shelves.length
                      ? shelves.map((q) => `${q.unit}-${q.level}`).join(', ')
                      : <span style={{ color: '#b45309' }}>No shelf set</span>}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </div>

      <div className="file-setup__units">
        {units.map((u) => (
          <div key={u.code} className="card file-setup__unit">
            <div className="card-header" style={{ marginBottom: 8 }}>
              <span className="card-title"><span className="file-num">{u.code}</span> {u.name}</span>
              <span className="badge badge--gray">{u.room || 'No room'}</span>
            </div>
            <div className="file-setup__unit-levels">
              {(u.levels ?? []).map((l) => (
                <div key={l.n}>
                  <span className="file-setup__level-n">{levelLabel(u, l.n)}</span>
                  {l.purpose === 'facility' && l.sectors?.length
                    ? l.sectors.map((p) => SECTORS.find((s) => s.prefix === p)?.name ?? p).join(' + ')
                    : LEVEL_PURPOSES.find((p) => p.value === l.purpose)?.label}
                </div>
              ))}
              {u.cupboard && (
                <div><span className="file-setup__level-n">Cupboard</span>{LEVEL_PURPOSES.find((p) => p.value === u.cupboard)?.label}</div>
              )}
            </div>
            <div style={{ display: 'flex', gap: 6, marginTop: 10, alignItems: 'center' }}>
              <span style={{ fontSize: 12, color: '#6b7280', flex: 1 }}>{filesIn[u.code] ?? 0} files recorded here</span>
              <button className="btn btn--ghost btn--xs" onClick={() => { setIsNew(false); setEditing(structuredClone(u)) }}>Edit</button>
              <button className="btn btn--ghost btn--xs btn--danger" onClick={() => remove(u)}><Trash2 size={12} /></button>
            </div>
          </div>
        ))}
      </div>
      <div>
        <button className="btn btn--ghost btn--sm" onClick={() => { setIsNew(true); setEditing(blankUnit(units.length + 1)) }}>
          <Plus size={14} /> Add a unit
        </button>
      </div>
    </>
  )
}

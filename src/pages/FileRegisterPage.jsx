import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Search, AlertCircle, FolderInput, Printer, FolderOpen, Users, HelpCircle, Inbox, Archive } from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import { listFacilities } from '../firebase/facilities'
import { listStaff } from '../firebase/staff'
import { canManageFiles, listRecentMovements, listStorageUnits } from '../firebase/fileLocations'
import { useSessionState } from '../hooks/useSessionState'
import { SECTORS } from '../data/constants'
import {
  LOCATION_KINDS, OVERDUE_DAYS, SPOTS, compareFileNumbers, daysSince, fileSectorPrefix, isOverdue,
  levelLabel, levelPurposeLabel, locationLabel, sectorName, toMillis, unitsByCode,
} from '../utils/fileLocations'
import { facilityPath } from '../utils/fileNumbers'
import { fmtDate } from '../utils/records'
import { printList } from '../utils/printList'
import Spinner from '../components/Spinner'
import MoveFileDialog from '../components/MoveFileDialog'
import StorageSetup from '../components/fileRegister/StorageSetup'
import StocktakePanel from '../components/fileRegister/StocktakePanel'

const TABS = [
  { key: 'find',      label: 'Find & move' },
  { key: 'staff',     label: 'With staff' },
  { key: 'missing',   label: 'Missing' },
  { key: 'stocktake', label: 'Stocktake' },
  { key: 'audit',     label: 'Shelf check' },
  { key: 'moves',     label: 'Recent moves' },
  { key: 'setup',     label: 'Storage setup' },
]

const ROW_LIMIT = 200
const norm = (s) => String(s ?? '').replace(/\s+/g, '').toUpperCase()

export default function FileRegisterPage() {
  const { user, staff, role, isIT } = useAuth()
  const allowed = canManageFiles(role, isIT)

  const [facilities, setFacilities] = useState([])
  const [units, setUnits] = useState([])
  const [staffList, setStaffList] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const [tab, setTab] = useSessionState('filters:file-register:tab', 'find')
  const [search, setSearch] = useSessionState('filters:file-register:search', '')
  const [kind, setKind] = useSessionState('filters:file-register:kind', '')
  const [unitFilter, setUnitFilter] = useSessionState('filters:file-register:unit', '')
  const [sector, setSector] = useSessionState('filters:file-register:sector', '')
  const [selected, setSelected] = useState(() => new Set())
  const [moving, setMoving] = useState(null) // { files, initialDest }

  const reloadUnits = useCallback(() => listStorageUnits().then(setUnits), [])

  useEffect(() => {
    if (!allowed) return
    Promise.all([listFacilities(), listStorageUnits(), listStaff()])
      .then(([f, u, s]) => { setFacilities(f); setUnits(u); setStaffList(s) })
      .catch(() => setError('Failed to load the file register.'))
      .finally(() => setLoading(false))
  }, [allowed])

  const applyMoves = useCallback((res) => {
    setFacilities((list) => list.map((f) => (res[f.file_number] ? { ...f, file_location: res[f.file_number] } : f)))
    setSelected(new Set())
  }, [])

  const counts = useMemo(() => {
    const c = { shelf: 0, staff: 0, desk: 0, missing: 0, none: 0, overdue: 0 }
    for (const f of facilities) {
      c[f.file_location?.kind ?? 'none'] = (c[f.file_location?.kind ?? 'none'] ?? 0) + 1
      if (isOverdue(f.file_location)) c.overdue++
    }
    return c
  }, [facilities])

  if (!allowed) {
    return (
      <div className="page">
        <div className="login-error"><AlertCircle size={14} /> The File Register is run by the Area Head, Admin and I.T.
          You can see where a file is on the facility's page.</div>
      </div>
    )
  }
  if (loading) return <Spinner size={40} />

  const open = (files, initialDest) => setMoving({ files, initialDest })

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <div className="page-title">File Register</div>
          <div className="page-subtitle">Where every paper file is. Files go out and come back through the admin desk; record each move here.</div>
        </div>
      </div>

      {error && <div className="login-error"><AlertCircle size={14} /> {error}</div>}

      <div className="kpi-grid">
        <Kpi icon={Archive} value={counts.shelf} label="On shelves" color="green" onClick={() => { setTab('find'); setKind('shelf') }} />
        <Kpi icon={Users} value={counts.staff} label={counts.overdue ? `With staff · ${counts.overdue} overdue` : 'With staff'} color={counts.overdue ? 'red' : 'blue'} onClick={() => setTab('staff')} />
        <Kpi icon={Inbox} value={counts.desk} label="At admin desk" color="yellow" onClick={() => { setTab('find'); setKind('desk') }} />
        <Kpi icon={HelpCircle} value={counts.missing} label="Missing" color="red" onClick={() => setTab('missing')} />
        <Kpi icon={FolderOpen} value={counts.none} label="Not recorded yet" color="orange" onClick={() => { setTab('find'); setKind('none') }} />
      </div>

      <div className="tabs">
        {TABS.map((t) => (
          <button key={t.key} className={`tab${tab === t.key ? ' tab--active' : ''}`} onClick={() => setTab(t.key)}>
            {t.label}
          </button>
        ))}
      </div>

      {tab === 'find' && (
        <FindPanel
          facilities={facilities} units={units}
          search={search} setSearch={setSearch} kind={kind} setKind={setKind}
          unitFilter={unitFilter} setUnitFilter={setUnitFilter} sector={sector} setSector={setSector}
          selected={selected} setSelected={setSelected} onMove={open}
        />
      )}
      {tab === 'staff' && <WithStaffPanel facilities={facilities} units={units} onMove={open} />}
      {tab === 'missing' && <MissingPanel facilities={facilities} units={units} onMove={open} />}
      {tab === 'stocktake' && (
        units.length
          ? <StocktakePanel units={units} facilities={facilities} user={user} staff={staff} onMoved={applyMoves} />
          : <div className="card empty-state">Set up the shelves first (Storage setup).</div>
      )}
      {tab === 'audit' && <ShelfCheckPanel facilities={facilities} units={units} onMove={open} />}
      {tab === 'moves' && <MovesPanel units={units} />}
      {tab === 'setup' && <StorageSetup units={units} facilities={facilities} user={user} onSaved={reloadUnits} />}

      {moving && (
        <MoveFileDialog
          files={moving.files}
          initialDest={moving.initialDest}
          units={units}
          staffList={staffList}
          onClose={() => setMoving(null)}
          onMoved={applyMoves}
        />
      )}
    </div>
  )
}

function Kpi({ icon, value, label, color, onClick }) {
  const KpiIcon = icon
  return (
    <div className={`kpi-card kpi-card--${color}`} onClick={onClick}>
      <KpiIcon size={20} className="kpi-icon" />
      <div className="kpi-body">
        <span className="kpi-value">{value}</span>
        <span className="kpi-label">{label}</span>
      </div>
    </div>
  )
}

function Since({ loc }) {
  if (!loc?.since) return <span style={{ color: '#d1d5db' }}>—</span>
  if (loc.kind === 'staff') {
    const d = daysSince(loc.since)
    return <span>{d} day{d === 1 ? '' : 's'} {isOverdue(loc) && <span className="badge badge--red">Overdue</span>}</span>
  }
  return <span>{fmtDate(loc.since)}</span>
}

function FileTable({ files, units, selected, setSelected, onMove, showSince = true }) {
  const shown = files.slice(0, ROW_LIMIT)
  const allOn = selected && shown.length > 0 && shown.every((f) => selected.has(f.file_number))
  function toggle(fn) {
    setSelected((s) => { const n = new Set(s); if (n.has(fn)) n.delete(fn); else n.add(fn); return n })
  }
  function toggleAll() {
    setSelected((s) => {
      const n = new Set(s)
      for (const f of shown) { if (allOn) n.delete(f.file_number); else n.add(f.file_number) }
      return n
    })
  }
  if (!files.length) return <div className="empty-state">No files.</div>
  return (
    <div className="table-wrapper">
      <table className="table">
        <thead>
          <tr>
            {selected && <th style={{ width: 30 }}><input type="checkbox" checked={allOn} onChange={toggleAll} /></th>}
            <th>File no.</th><th>Facility</th><th>Where</th>{showSince && <th>Since</th>}<th />
          </tr>
        </thead>
        <tbody>
          {shown.map((f) => (
            <tr key={f.file_number} className={isOverdue(f.file_location) ? 'file-row--overdue' : ''}>
              {selected && <td><input type="checkbox" checked={selected.has(f.file_number)} onChange={() => toggle(f.file_number)} /></td>}
              <td><Link to={facilityPath(f.file_number)} className="file-num">{f.file_number}</Link></td>
              <td className="td--truncate" style={{ maxWidth: 260 }} title={f.name}>{f.name}</td>
              <td>{locationLabel(f.file_location, units)}</td>
              {showSince && <td className="td--small"><Since loc={f.file_location} /></td>}
              <td><button className="btn btn--ghost btn--xs" onClick={() => onMove([f])}>Move</button></td>
            </tr>
          ))}
        </tbody>
      </table>
      {files.length > ROW_LIMIT && (
        <div className="empty-state">Showing {ROW_LIMIT} of {files.length}. Search or filter to narrow down.</div>
      )}
    </div>
  )
}

function FindPanel({ facilities, units, search, setSearch, kind, setKind, unitFilter, setUnitFilter, sector, setSector, selected, setSelected, onMove }) {
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    const qn = norm(search)
    return facilities
      .filter((f) => {
        const loc = f.file_location
        if (kind && (loc?.kind ?? 'none') !== kind) return false
        if (unitFilter && !(loc?.kind === 'shelf' && loc.unit === unitFilter)) return false
        if (sector && fileSectorPrefix(f) !== sector) return false
        if (!q) return true
        return norm(f.file_number).includes(qn)
          || (f.name ?? '').toLowerCase().includes(q)
          || (loc?.staff_name ?? '').toLowerCase().includes(q)
      })
      .sort((a, b) => {
        // An exact file-number match first, then by file number.
        if (qn) {
          const ea = norm(a.file_number) === qn, eb = norm(b.file_number) === qn
          if (ea !== eb) return ea ? -1 : 1
        }
        return compareFileNumbers(a.file_number, b.file_number)
      })
  }, [facilities, search, kind, unitFilter, sector])

  const chosen = facilities.filter((f) => selected.has(f.file_number))
  const anyFilter = search || kind || unitFilter || sector

  function onKey(e) {
    if (e.key !== 'Enter') return
    const exact = facilities.find((f) => norm(f.file_number) === norm(search))
    if (exact) onMove([exact])
  }

  return (
    <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div className="filter-bar">
        <div className="search-box">
          <Search size={14} className="search-icon" />
          <input className="search-input" placeholder="File number, facility or staff name (Enter on a file number opens Move)"
            value={search} onChange={(e) => setSearch(e.target.value)} onKeyDown={onKey} autoFocus />
        </div>
        <select className="filter-select" value={kind} onChange={(e) => setKind(e.target.value)}>
          <option value="">Anywhere</option>
          {Object.entries(LOCATION_KINDS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          <option value="none">Not recorded</option>
        </select>
        <select className="filter-select" value={unitFilter} onChange={(e) => setUnitFilter(e.target.value)}>
          <option value="">All units</option>
          {units.map((u) => <option key={u.code} value={u.code}>{u.code} ({u.room})</option>)}
        </select>
        <select className="filter-select" value={sector} onChange={(e) => setSector(e.target.value)}>
          <option value="">All sectors</option>
          {SECTORS.map((s) => <option key={s.prefix} value={s.prefix}>{s.name}</option>)}
        </select>
        {anyFilter && (
          <button className="btn btn--ghost btn--sm" onClick={() => { setSearch(''); setKind(''); setUnitFilter(''); setSector('') }}>
            Clear filters
          </button>
        )}
      </div>

      {selected.size > 0 && (
        <div className="file-bulk-bar">
          <strong>{selected.size} selected</strong>
          <button className="btn btn--primary btn--sm" onClick={() => onMove(chosen)}><FolderInput size={14} /> Move selected</button>
          <button className="btn btn--ghost btn--sm" onClick={() => setSelected(new Set())}>Clear selection</button>
        </div>
      )}

      <FileTable files={filtered} units={units} selected={selected} setSelected={setSelected} onMove={onMove} />
    </div>
  )
}

function WithStaffPanel({ facilities, units, onMove }) {
  const groups = useMemo(() => {
    const m = new Map()
    for (const f of facilities) {
      const l = f.file_location
      if (l?.kind !== 'staff') continue
      const key = l.staff_uid ?? l.staff_name
      if (!m.has(key)) m.set(key, { name: l.staff_name, files: [] })
      m.get(key).files.push(f)
    }
    for (const g of m.values()) g.files.sort((a, b) => (toMillis(a.file_location.since) ?? 0) - (toMillis(b.file_location.since) ?? 0))
    return [...m.values()].sort((a, b) => b.files.length - a.files.length)
  }, [facilities])

  function print(g) {
    printList(`Files with ${g.name}`, `EPA Konongo Area Office · ${new Date().toLocaleDateString('en-GH', { day: 'numeric', month: 'short', year: 'numeric' })}`, [{
      columns: ['File no.', 'Facility', 'Taken', 'Days'],
      rows: g.files.map((f) => [f.file_number, f.name, fmtDate(f.file_location.since), daysSince(f.file_location.since)]),
    }])
  }

  if (!groups.length) return <div className="card empty-state">No files are out with staff.</div>
  return (
    <>
      <div className="page-subtitle">Files out for more than {OVERDUE_DAYS} days are marked overdue. Print an officer's list to check their desk.</div>
      {groups.map((g) => {
        const overdue = g.files.filter((f) => isOverdue(f.file_location)).length
        return (
          <div key={g.files[0].file_location.staff_uid ?? g.name} className="card">
            <div className="card-header" style={{ flexWrap: 'wrap', gap: 8 }}>
              <span className="card-title">{g.name} · {g.files.length} file{g.files.length > 1 ? 's' : ''}
                {overdue > 0 && <span className="badge badge--red" style={{ marginLeft: 8 }}>{overdue} overdue</span>}
              </span>
              <div style={{ display: 'flex', gap: 6 }}>
                <button className="btn btn--ghost btn--xs" onClick={() => print(g)}><Printer size={12} /> Print list</button>
                <button className="btn btn--ghost btn--xs" onClick={() => onMove(g.files, 'home')}>Return all to shelves</button>
              </div>
            </div>
            <FileTable files={g.files} units={units} onMove={onMove} />
          </div>
        )
      })}
    </>
  )
}

function MissingPanel({ facilities, units, onMove }) {
  const missing = useMemo(
    () => facilities.filter((f) => f.file_location?.kind === 'missing').sort((a, b) => compareFileNumbers(a.file_number, b.file_number)),
    [facilities],
  )
  const notRecorded = useMemo(() => {
    const c = {}
    for (const f of facilities) if (!f.file_location?.kind) { const p = fileSectorPrefix(f) || '?'; c[p] = (c[p] ?? 0) + 1 }
    return Object.entries(c).sort((a, b) => b[1] - a[1])
  }, [facilities])

  return (
    <>
      <div className="card">
        <div className="card-header"><span className="card-title">Missing files ({missing.length})</span></div>
        <FileTable files={missing} units={units} onMove={onMove} />
      </div>
      {notRecorded.length > 0 && (
        <div className="card">
          <div className="card-header"><span className="card-title">Not recorded yet</span></div>
          <div className="page-subtitle" style={{ marginBottom: 10 }}>
            Files whose place has never been recorded. Record them during the stocktake; any not found can be marked missing.
          </div>
          <div className="file-move__dests">
            {notRecorded.map(([p, n]) => (
              <span key={p} className="badge badge--gray">{p === '?' ? 'No sector' : sectorName(p)}: {n}</span>
            ))}
          </div>
        </div>
      )}
    </>
  )
}

function ShelfCheckPanel({ facilities, units, onMove }) {
  const [unit, setUnit] = useSessionState('filters:file-register:audit-unit', units[0]?.code ?? '')
  const u = unitsByCode(units).get(unit)

  const sections = useMemo(() => {
    if (!u) return []
    const levels = [...(u.levels ?? []).map((l) => l.n), ...(u.cupboard ? ['C'] : [])]
    return levels.map((n) => {
      const files = facilities
        .filter((f) => f.file_location?.kind === 'shelf' && f.file_location.unit === u.code && f.file_location.level === n)
        .sort((a, b) => (a.file_location.spot ?? '').localeCompare(b.file_location.spot ?? '') || compareFileNumbers(a.file_number, b.file_number))
      const purpose = levelPurposeLabel(u, n)
      return { n, heading: `${levelLabel(u, n)}${purpose ? ` · ${purpose}` : ''}`, files }
    })
  }, [facilities, u])

  const spotName = (s) => SPOTS.find((x) => x.value === s)?.label ?? ''

  function print() {
    printList(`${u.code} · ${u.name} (${u.room})`, `Shelf check · ${new Date().toLocaleDateString('en-GH', { day: 'numeric', month: 'short', year: 'numeric' })}`,
      sections.map((s) => ({
        heading: `${s.heading} (${s.files.length})`,
        columns: ['File no.', 'Facility', 'Pile'],
        rows: s.files.map((f) => [f.file_number, f.name, spotName(f.file_location.spot)]),
      })))
  }

  if (!units.length) return <div className="card empty-state">Set up the shelves first (Storage setup).</div>
  return (
    <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div className="page-subtitle">
        What the app says is on each shelf. Print it, tick off the files you find, then move or mark missing the ones that are not there.
      </div>
      <div className="filter-bar">
        <select className="filter-select" value={unit} onChange={(e) => setUnit(e.target.value)}>
          {units.map((x) => <option key={x.code} value={x.code}>{x.code} · {x.name} ({x.room})</option>)}
        </select>
        {u && <button className="btn btn--ghost btn--sm" onClick={print}><Printer size={14} /> Print checklist</button>}
      </div>
      {sections.map((s) => (
        <div key={s.n}>
          <div className="form-section-title" style={{ marginTop: 4 }}>{s.heading} · {s.files.length} file{s.files.length === 1 ? '' : 's'}</div>
          <FileTable files={s.files} units={units} onMove={onMove} showSince={false} />
        </div>
      ))}
    </div>
  )
}

function MovesPanel({ units }) {
  const [moves, setMoves] = useState(null)
  useEffect(() => { listRecentMovements().then(setMoves).catch(() => setMoves([])) }, [])
  if (moves == null) return <Spinner />
  if (!moves.length) return <div className="card empty-state">No moves recorded yet.</div>
  return (
    <div className="card">
      <div className="table-wrapper">
        <table className="table">
          <thead><tr><th>When</th><th>File</th><th>From</th><th>To</th><th>By</th><th>Note</th></tr></thead>
          <tbody>
            {moves.map((m) => (
              <tr key={m.id}>
                <td className="td--small">{fmtDate(m.at)}</td>
                <td><Link to={facilityPath(m.file_number)} className="file-num">{m.file_number}</Link> <span className="td--small">{m.file_name}</span></td>
                <td className="td--small">{locationLabel(m.from, units)}</td>
                <td>{locationLabel(m.to, units)}</td>
                <td className="td--small">{m.by_name}</td>
                <td className="td--small">{m.note}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}

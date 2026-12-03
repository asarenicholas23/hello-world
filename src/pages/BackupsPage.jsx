import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  DatabaseBackup, Download, RotateCcw, Search, Trash2, AlertCircle, ChevronDown, ChevronUp, RefreshCw,
} from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import { ADMIN_ROLES } from '../data/constants'
import {
  listBackups, listDeletedRecords, backupNow, restoreDeleted,
  searchBackup, restoreFromBackup, backupDownloadUrl,
} from '../firebase/backups'
import Spinner from '../components/Spinner'

function fmtWhen(ts) {
  if (!ts) return '—'
  const d = ts.toDate ? ts.toDate() : new Date(ts)
  return d.toLocaleString('en-GH', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })
}

function fmtSize(bytes) {
  if (!bytes) return '—'
  return bytes > 1e6 ? `${(bytes / 1e6).toFixed(1)} MB` : `${Math.round(bytes / 1e3)} KB`
}

function errText(err) {
  return err?.message?.replace(/^.*?: /, '') || 'Something went wrong.'
}

// Readable label for where a record lives, e.g. "facilities/CI42/permits/abc" → "CI42 › permits"
function placeLabel(path) {
  const p = path.split('/')
  return p.length > 2 ? `${p[1]} › ${p[2]}` : p[0]
}

/** Firestore value (live or as stored in a backup) → short display text. */
function preview(data) {
  const out = []
  for (const [k, v] of Object.entries(data ?? {})) {
    if (v == null || v === '' || typeof v === 'object') continue
    out.push(`${k}: ${String(v).slice(0, 60)}`)
    if (out.length >= 6) break
  }
  return out.join(' · ')
}

function BinTab() {
  const [items, setItems] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [search, setSearch] = useState('')
  const [busyId, setBusyId] = useState(null)

  const load = useCallback(() => listDeletedRecords()
    .then(setItems)
    .catch(() => setError('Failed to load deleted records.'))
    .finally(() => setLoading(false)), [])

  useEffect(() => { load() }, [load])

  const shown = useMemo(() => {
    const q = search.trim().toLowerCase()
    return q ? items.filter((r) => `${r.label} ${r.path} ${r.deleted_by_name}`.toLowerCase().includes(q)) : items
  }, [items, search])

  async function handleRestore(r) {
    setBusyId(r.id); setError(''); setNotice('')
    try {
      try {
        await restoreDeleted(r.id)
      } catch (err) {
        if (!String(err?.code).includes('already-exists')) throw err
        if (!window.confirm(`A record already exists at ${r.path}. Replace it with the deleted copy?`)) return
        await restoreDeleted(r.id, true)
      }
      setNotice(`Restored "${r.label}".`)
      setItems((list) => list.filter((x) => x.id !== r.id))
    } catch (err) {
      setError(errText(err))
    } finally {
      setBusyId(null)
    }
  }

  if (loading) return <Spinner />
  return (
    <div>
      <p className="form-hint" style={{ marginTop: 0 }}>
        Every record deleted in the app is kept here for 90 days. Restoring puts it back exactly where it was.
        Deleting a facility leaves its permits, finance and other sub-records in place, so restoring the facility brings them back with it.
      </p>
      {error && <div className="login-error"><AlertCircle size={14} /> {error}</div>}
      {notice && <div className="trc-notice">{notice}</div>}
      <div className="filter-bar">
        <div className="search-box" style={{ flex: 1 }}>
          <Search size={15} className="search-icon" />
          <input className="search-input" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search name, file number or who deleted it" />
        </div>
      </div>
      {shown.length === 0 ? (
        <div className="empty-state">{items.length ? 'Nothing matches.' : 'Nothing has been deleted in the last 90 days.'}</div>
      ) : (
        <div className="cross-record-list">
          {shown.map((r) => (
            <div key={r.id} className="cross-record-item" style={{ cursor: 'default' }}>
              <div className="cross-record__facility">
                <span className="cross-record__facility-name">{r.label}</span>
                <span className="record-badge" style={{ background: '#f3f4f6', color: '#374151' }}>{placeLabel(r.path)}</span>
              </div>
              <div className="cross-record__body" style={{ justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
                <span className="cross-record__meta">
                  Deleted {fmtWhen(r.deleted_at)} by {r.deleted_by_name || (r.deleted_via === 'api_key' ? 'a staff member' : 'the system')}
                </span>
                <button className="btn btn--primary btn--xs" onClick={() => handleRestore(r)} disabled={busyId === r.id}>
                  <RotateCcw size={12} /> {busyId === r.id ? 'Restoring…' : 'Restore'}
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

function BackupBrowser({ backup }) {
  const [q, setQ] = useState('')
  const [results, setResults] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [withSubs, setWithSubs] = useState(true)

  async function handleSearch(e) {
    e.preventDefault()
    setBusy(true); setError(''); setNotice('')
    try {
      setResults(await searchBackup(backup.id, q))
    } catch (err) {
      setError(errText(err))
    } finally {
      setBusy(false)
    }
  }

  async function handleRestore(r) {
    const subs = withSubs && r.sub_records ? ` and its ${r.sub_records} sub-record${r.sub_records === 1 ? '' : 's'}` : ''
    const overwrite = r.exists_now
      ? window.confirm(`"${r.label || r.path}" still exists. Replace the current version${subs} with the copy from ${fmtWhen(backup.created_at)}?\n\nOK = replace, Cancel = stop.`)
      : window.confirm(`Restore "${r.label || r.path}"${subs} from ${fmtWhen(backup.created_at)}? Records that exist now are left as they are.`)
    if (!overwrite) return
    setBusy(true); setError(''); setNotice('')
    try {
      const res = await restoreFromBackup(backup.id, [r.path], { includeSubRecords: withSubs, overwrite: r.exists_now })
      setNotice(`Restored ${res.restored} record${res.restored === 1 ? '' : 's'}${res.skipped ? `; ${res.skipped} already existed and were left as they are` : ''}.`)
      setResults((list) => list.map((x) => (x.path === r.path ? { ...x, exists_now: true } : x)))
    } catch (err) {
      setError(errText(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="backup-browser">
      <form onSubmit={handleSearch} className="filter-bar" style={{ marginBottom: 8 }}>
        <div className="search-box" style={{ flex: 1 }}>
          <Search size={15} className="search-icon" />
          <input className="search-input" value={q} onChange={(e) => setQ(e.target.value)} placeholder="File number (e.g. CI42), name, or path like facilities/CI42" />
        </div>
        <button className="btn btn--primary btn--sm" disabled={busy || q.trim().length < 2}>{busy ? 'Working…' : 'Search backup'}</button>
      </form>
      <label className="form-hint" style={{ display: 'flex', gap: 6, alignItems: 'center', margin: '0 0 8px' }}>
        <input type="checkbox" checked={withSubs} onChange={(e) => setWithSubs(e.target.checked)} />
        Include sub-records (permits, finance, screenings… under a facility)
      </label>
      {error && <div className="login-error"><AlertCircle size={14} /> {error}</div>}
      {notice && <div className="trc-notice">{notice}</div>}
      {results && (results.length === 0 ? <div className="empty-state">No match in this backup.</div> : (
        <div className="cross-record-list">
          {results.map((r) => (
            <div key={r.path} className="cross-record-item" style={{ cursor: 'default' }}>
              <div className="cross-record__facility">
                <span className="cross-record__facility-name">{r.label || r.path.split('/').pop()}</span>
                <span className="record-badge" style={{ background: '#f3f4f6', color: '#374151' }}>{r.path}</span>
                {r.exists_now
                  ? <span className="record-badge" style={{ background: '#dcfce7', color: '#166534' }}>Exists now</span>
                  : <span className="record-badge" style={{ background: '#fee2e2', color: '#991b1b' }}>Missing now</span>}
              </div>
              <div className="cross-record__body" style={{ justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
                <span className="cross-record__meta" style={{ flex: 1, minWidth: 0 }}>
                  {preview(r.data)}{r.sub_records ? ` · ${r.sub_records} sub-records` : ''}
                </span>
                <button className="btn btn--ghost btn--xs" onClick={() => handleRestore(r)} disabled={busy}>
                  <RotateCcw size={12} /> Restore this
                </button>
              </div>
            </div>
          ))}
        </div>
      ))}
    </div>
  )
}

function BackupsTab() {
  const { role } = useAuth()
  const [backups, setBackups] = useState([])
  const [loading, setLoading] = useState(true)
  const [running, setRunning] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [openId, setOpenId] = useState(null)
  const [now] = useState(() => Date.now())

  const load = useCallback(() => listBackups()
    .then(setBackups)
    .catch(() => setError('Failed to load backups.'))
    .finally(() => setLoading(false)), [])

  useEffect(() => { load() }, [load])

  async function handleBackupNow() {
    setRunning(true); setError(''); setNotice('')
    try {
      const r = await backupNow()
      setNotice(`Backup done: ${r.doc_count.toLocaleString()} records, ${fmtSize(r.size_bytes)}.`)
      await load()
    } catch (err) {
      setError(errText(err))
    } finally {
      setRunning(false)
    }
  }

  async function handleDownload(b) {
    try {
      window.open(await backupDownloadUrl(b.file_path), '_blank')
    } catch (err) {
      setError(errText(err))
    }
  }

  const latest = backups[0]
  const latestAgeH = latest?.created_at ? (now - latest.created_at.toMillis()) / 3.6e6 : null

  if (loading) return <Spinner />
  return (
    <div>
      <div className={`card backup-status${latestAgeH == null || latestAgeH > 36 ? ' backup-status--warn' : ''}`}>
        <div>
          <div className="backup-status__title">
            {latest ? `Last backup ${fmtWhen(latest.created_at)}` : 'No backup yet'}
          </div>
          <div className="form-hint" style={{ margin: 0 }}>
            {latest
              ? `${latest.doc_count.toLocaleString()} records · ${fmtSize(latest.size_bytes)} · ${latest.trigger === 'manual' ? `by ${latest.by_name || 'staff'}` : 'nightly'}`
              : 'The first nightly backup runs at 1 am. You can make one now.'}
            {latestAgeH != null && latestAgeH > 36 && ' · Older than a day: check the nightly backup is running.'}
          </div>
        </div>
        <button className="btn btn--primary btn--sm" onClick={handleBackupNow} disabled={running}>
          {running ? <><RefreshCw size={14} className="spin" /> Backing up…</> : <><DatabaseBackup size={14} /> Back up now</>}
        </button>
      </div>

      <p className="form-hint">
        A full copy of the database is saved every night at 1 am. Nightly copies are kept 30 days, the copy from the
        1st of each month for a year, and copies made with "Back up now" for 90 days. Photos and uploaded files are not
        in these copies; they stay in Firebase Storage.
        {ADMIN_ROLES.has(role) ? ' Download a copy now and then to keep one off Google as well.' : ''}
      </p>

      {error && <div className="login-error"><AlertCircle size={14} /> {error}</div>}
      {notice && <div className="trc-notice">{notice}</div>}

      {backups.length === 0 ? <div className="empty-state">No backups yet.</div> : (
        <div className="cross-record-list">
          {backups.map((b) => (
            <div key={b.id} className="cross-record-item" style={{ cursor: 'default' }}>
              <div className="cross-record__facility" style={{ justifyContent: 'space-between' }}>
                <span className="cross-record__facility-name">{fmtWhen(b.created_at)}</span>
                <span className="record-badge" style={b.trigger === 'manual' ? { background: '#e0f2fe', color: '#075985' } : { background: '#f3f4f6', color: '#374151' }}>
                  {b.trigger === 'manual' ? `Manual · ${b.by_name || 'staff'}` : 'Nightly'}
                </span>
              </div>
              <div className="cross-record__body" style={{ justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
                <span className="cross-record__meta">
                  {b.doc_count.toLocaleString()} records · {b.counts?.facilities ?? 0} facilities · {fmtSize(b.size_bytes)}
                </span>
                <span style={{ display: 'flex', gap: 6 }}>
                  <button className="btn btn--ghost btn--xs" onClick={() => handleDownload(b)}>
                    <Download size={12} /> Download
                  </button>
                  <button className="btn btn--ghost btn--xs" onClick={() => setOpenId(openId === b.id ? null : b.id)}>
                    <RotateCcw size={12} /> Restore from this {openId === b.id ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
                  </button>
                </span>
              </div>
              {openId === b.id && <BackupBrowser backup={b} />}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

export default function BackupsPage() {
  const { role, isIT } = useAuth()
  const [tab, setTab] = useState('backups')

  if (!(ADMIN_ROLES.has(role) || isIT)) {
    return <div className="page"><div className="empty-state">Only the Area Head, Administrator or I.T can manage backups.</div></div>
  }

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <div className="page-title">Backup & Recovery</div>
          <div className="page-subtitle">Nightly copies of the database, and a bin for anything deleted.</div>
        </div>
      </div>
      <div className="tabs" style={{ marginBottom: 14 }}>
        <button className={`tab${tab === 'backups' ? ' tab--active' : ''}`} onClick={() => setTab('backups')}>
          <DatabaseBackup size={13} /> Backups
        </button>
        <button className={`tab${tab === 'bin' ? ' tab--active' : ''}`} onClick={() => setTab('bin')}>
          <Trash2 size={13} /> Recently deleted
        </button>
      </div>
      {tab === 'backups' ? <BackupsTab /> : <BinTab />}
    </div>
  )
}

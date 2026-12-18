import { useMemo, useRef, useState } from 'react'
import { CheckCircle2, AlertCircle, Info } from 'lucide-react'
import { moveFiles } from '../../firebase/fileLocations'
import { SPOTS, levelLabel, levelPurposeLabel, shelfLabel, unitsByCode, fileSectorPrefix, sectorName } from '../../utils/fileLocations'

const norm = (s) => String(s ?? '').replace(/\s+/g, '').toUpperCase()

/**
 * Stocktake: stand at one shelf, pick it, then type (or scan) each file
 * number on it. Every file entered is recorded there straight away.
 */
export default function StocktakePanel({ units, facilities, user, staff, onMoved }) {
  const [unit, setUnit] = useState(units[0]?.code ?? '')
  const [lvl, setLvl] = useState('')
  const [spot, setSpot] = useState('')
  const [entry, setEntry] = useState('')
  const [log, setLog] = useState([])
  const inputRef = useRef(null)
  const seq = useRef(0)

  const unitMap = useMemo(() => unitsByCode(units), [units])
  const chosen = unitMap.get(unit)
  const byNumber = useMemo(() => new Map(facilities.map((f) => [norm(f.file_number), f])), [facilities])
  const levelOptions = chosen ? [...(chosen.levels ?? []).map((l) => l.n), ...(chosen.cupboard ? ['C'] : [])] : []
  const ready = unit && lvl !== ''
  const target = ready ? { kind: 'shelf', unit, level: lvl, spot: chosen?.type === 'shelf' && lvl !== 'C' ? spot : '' } : null
  const levelSectors = chosen && lvl !== 'C' ? (chosen.levels?.find((l) => l.n === lvl)?.sectors ?? []) : []

  async function add(e) {
    e.preventDefault()
    const raw = entry.trim()
    if (!raw || !target) return
    setEntry('')
    const f = byNumber.get(norm(raw))
    if (!f) {
      setLog((l) => [{ key: ++seq.current, status: 'error', text: `${raw}: no facility with this file number` }, ...l])
      return
    }
    const cur = f.file_location
    if (cur?.kind === 'shelf' && cur.unit === target.unit && cur.level === target.level && (cur.spot ?? '') === target.spot) {
      setLog((l) => [{ key: ++seq.current, status: 'same', text: `${f.file_number} ${f.name}: already recorded here` }, ...l])
      return
    }
    // Not awaited before the next entry: a scanner can send numbers quickly.
    try {
      const res = await moveFiles([{ facility: f, to: target }], { note: 'Stocktake', user, staff })
      onMoved(res)
      const wrongSector = levelSectors.length && !levelSectors.includes(fileSectorPrefix(f))
      setLog((l) => [{
        key: ++seq.current,
        status: wrongSector ? 'warn' : 'ok',
        text: `${f.file_number} ${f.name}`
          + (cur?.kind ? ` (was: ${cur.kind === 'shelf' ? shelfLabel(cur, units) : cur.kind === 'staff' ? `with ${cur.staff_name}` : cur.kind})` : '')
          + (wrongSector ? ` · ${sectorName(fileSectorPrefix(f)) || 'no sector'} file on a ${levelSectors.map(sectorName).join(' + ')} shelf` : ''),
      }, ...l])
    } catch (err) {
      setLog((l) => [{ key: ++seq.current, status: 'error', text: `${f.file_number}: could not save (${err?.message ?? err})` }, ...l])
    } finally {
      inputRef.current?.focus()
    }
  }

  const added = log.filter((x) => x.status === 'ok' || x.status === 'warn').length

  return (
    <div className="card">
      <div className="dialog__hint" style={{ display: 'flex', gap: 8 }}>
        <Info size={14} style={{ flexShrink: 0, marginTop: 1 }} />
        <span>Go shelf by shelf. Choose the spot you are standing at, then type each file number on it and press Enter
          (a USB barcode scanner works the same way). Each file is recorded there at once.</span>
      </div>

      <div className="file-move__grid">
        <div className="form-group">
          <label>Unit</label>
          <select className="select" value={unit} onChange={(e) => { setUnit(e.target.value); setLvl(''); setSpot('') }}>
            {units.map((u) => <option key={u.code} value={u.code}>{u.code} · {u.name}{u.room ? ` (${u.room})` : ''}</option>)}
          </select>
        </div>
        <div className="form-group">
          <label>{chosen?.type === 'drawers' ? 'Drawer' : 'Shelf'}</label>
          <select className="select" value={lvl} onChange={(e) => setLvl(e.target.value === 'C' ? 'C' : e.target.value === '' ? '' : Number(e.target.value))}>
            <option value="">Choose…</option>
            {levelOptions.map((n) => {
              const p = levelPurposeLabel(chosen, n)
              return <option key={n} value={n}>{levelLabel(chosen, n)}{p ? ` · ${p}` : ''}</option>
            })}
          </select>
        </div>
        {chosen?.type === 'shelf' && lvl !== 'C' && (
          <div className="form-group">
            <label>Pile</label>
            <select className="select" value={spot} onChange={(e) => setSpot(e.target.value)}>
              <option value="">Whole shelf</option>
              {SPOTS.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
            </select>
          </div>
        )}
      </div>

      <form onSubmit={add} style={{ display: 'flex', gap: 8, marginTop: 14 }}>
        <input
          ref={inputRef}
          className="input"
          style={{ flex: 1, fontSize: 16 }}
          placeholder={ready ? 'File number, e.g. CI266, then Enter' : 'Choose the shelf first'}
          value={entry}
          onChange={(e) => setEntry(e.target.value)}
          disabled={!ready}
          autoFocus
        />
        <button className="btn btn--primary" disabled={!ready || !entry.trim()}>Record</button>
      </form>
      {ready && <div style={{ fontSize: 12, color: '#6b7280', marginTop: 6 }}>Recording to <strong>{shelfLabel(target, units)}</strong>{added ? ` · ${added} recorded this session` : ''}</div>}

      {log.length > 0 && (
        <div className="file-stocktake__log">
          {log.map((x) => (
            <div key={x.key} className={`file-stocktake__row file-stocktake__row--${x.status}`}>
              {x.status === 'error' || x.status === 'warn' ? <AlertCircle size={13} /> : <CheckCircle2 size={13} />}
              <span>{x.text}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

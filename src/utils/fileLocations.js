// Physical file locator: where each paper file is (a shelf spot, a staff
// member, the admin desk, or missing). Pure helpers, no Firestore.
//
// facility.file_location = {
//   kind: 'shelf' | 'staff' | 'desk' | 'missing',
//   unit: 'S1', level: 3 | 'C', spot: 'L' | 'M' | 'R' | '',   (kind 'shelf')
//   staff_uid, staff_name,                                    (kind 'staff')
//   note, since, by_uid, by_name,
//   last_shelf: { unit, level, spot } | null   (where it was last put away)
// }
// No file_location = not recorded yet.

import { SECTORS } from '../data/constants.js'

export const OVERDUE_DAYS = 14

export const LOCATION_KINDS = {
  shelf:   'On a shelf',
  staff:   'With staff',
  desk:    'At admin desk',
  missing: 'Missing',
}

export const SPOTS = [
  { value: 'L', label: 'Left pile' },
  { value: 'M', label: 'Middle pile' },
  { value: 'R', label: 'Right pile' },
]

export const LEVEL_PURPOSES = [
  { value: 'facility', label: 'Facility files' },
  { value: 'admin',    label: 'Administrative files' },
  { value: 'forms',    label: 'Forms' },
  { value: 'bulky',    label: 'Bulky files' },
  { value: 'spare',    label: 'Not assigned' },
]

export const UNIT_TYPES = { shelf: 'Shelf unit', drawers: 'Drawer cabinet' }

const level = (n, purpose, sectors = []) => ({ n, purpose, sectors })

// The office layout as first set up (Dec 2026). Admin changes it under
// File Register → Storage setup. Sectors follow file counts: Infrastructure
// (≈250) gets a whole unit; small sectors share a shelf.
export const DEFAULT_UNITS = [
  {
    code: 'S1', name: 'Wooden shelf', room: 'Room 2', type: 'shelf', order: 1, cupboard: 'bulky',
    levels: [level(1, 'facility', ['CT']), level(2, 'facility', ['CT']), level(3, 'facility', ['CU']), level(4, 'facility', ['CU']), level(5, 'spare')],
  },
  {
    code: 'S2', name: 'Wooden shelf', room: 'Room 3', type: 'shelf', order: 2, cupboard: 'bulky',
    levels: [level(1, 'facility', ['PP']), level(2, 'facility', ['PP']), level(3, 'facility', ['CH']), level(4, 'spare'), level(5, 'spare')],
  },
  {
    code: 'S3', name: 'Metal cabinet', room: 'Corridor', type: 'shelf', order: 3, cupboard: 'bulky',
    levels: [level(1, 'facility', ['CM', 'CA']), level(2, 'facility', ['CE']), level(3, 'facility', ['CE']), level(4, 'spare')],
  },
  {
    code: 'S4', name: 'Wooden shelf', room: 'Corridor', type: 'shelf', order: 4, cupboard: 'bulky',
    levels: [1, 2, 3, 4, 5].map((n) => level(n, 'facility', ['CI'])),
  },
  {
    code: 'D1', name: 'Drawer cabinet', room: 'Admin / Reception', type: 'drawers', order: 5, cupboard: null,
    levels: [1, 2, 3, 4].map((n) => level(n, 'admin')),
  },
  {
    code: 'D2', name: 'Drawer cabinet', room: 'Admin / Reception', type: 'drawers', order: 6, cupboard: null,
    levels: [1, 2, 3, 4].map((n) => level(n, 'forms')),
  },
]

export function sectorName(prefix) {
  return SECTORS.find((s) => s.prefix === prefix)?.name ?? prefix
}

export function unitsByCode(units) {
  return new Map((units ?? []).map((u) => [u.code, u]))
}

export function levelWord(unit) {
  return unit?.type === 'drawers' ? 'Drawer' : 'Shelf'
}

/** "Shelf 3" / "Drawer 2" / "Cupboard" */
export function levelLabel(unit, lvl) {
  if (lvl === 'C') return 'Cupboard'
  return `${levelWord(unit)} ${lvl}`
}

/** What a level or the cupboard is for: "Infrastructure", "Forms", "Bulky files" … */
export function levelPurposeLabel(unit, lvl) {
  if (!unit) return ''
  const purpose = lvl === 'C' ? unit.cupboard : unit.levels?.find((l) => l.n === lvl)?.purpose
  const sectors = lvl === 'C' ? [] : (unit.levels?.find((l) => l.n === lvl)?.sectors ?? [])
  if (purpose === 'facility' && sectors.length) return sectors.map(sectorName).join(' + ')
  return LEVEL_PURPOSES.find((p) => p.value === purpose)?.label ?? ''
}

/** Short code for a shelf spot: S2-3-L, S2-C, D1-2. */
export function spotCode(spot) {
  if (!spot?.unit) return ''
  return [spot.unit, spot.level, spot.spot].filter((x) => x !== '' && x != null).join('-')
}

/** "S2 · Shelf 3 · Left pile (Room 3)" */
export function shelfLabel(spot, units) {
  if (!spot?.unit) return ''
  const unit = unitsByCode(units).get(spot.unit)
  const parts = [spot.unit]
  if (spot.level != null && spot.level !== '') parts.push(levelLabel(unit, spot.level))
  if (spot.spot) parts.push(SPOTS.find((s) => s.value === spot.spot)?.label ?? spot.spot)
  return `${parts.join(' · ')}${unit?.room ? ` (${unit.room})` : ''}`
}

/** One line for any location, e.g. "With Kwame Mensah" or "S1 · Shelf 2 (Room 2)". */
export function locationLabel(loc, units) {
  if (!loc?.kind) return 'Not recorded'
  if (loc.kind === 'shelf') return shelfLabel(loc, units) || 'On a shelf'
  if (loc.kind === 'staff') return `With ${loc.staff_name || 'a staff member'}`
  if (loc.kind === 'desk') return 'At the admin desk'
  if (loc.kind === 'missing') return 'Missing (not found)'
  return 'Not recorded'
}

export function toMillis(ts) {
  if (!ts) return null
  if (typeof ts.toMillis === 'function') return ts.toMillis()
  if (ts instanceof Date) return ts.getTime()
  if (typeof ts.seconds === 'number') return ts.seconds * 1000
  const n = new Date(ts).getTime()
  return Number.isNaN(n) ? null : n
}

export function daysSince(ts, now = Date.now()) {
  const ms = toMillis(ts)
  return ms == null ? null : Math.floor((now - ms) / 86400000)
}

export function isOverdue(loc, now = Date.now()) {
  if (loc?.kind !== 'staff') return false
  const d = daysSince(loc.since, now)
  return d != null && d > OVERDUE_DAYS
}

export function fileSectorPrefix(facility) {
  if (facility?.sector_prefix) return facility.sector_prefix
  const m = String(facility?.file_number ?? '').toUpperCase().match(/^[A-Z]+/)
  return m && SECTORS.some((s) => s.prefix === m[0]) ? m[0] : ''
}

/** The shelves set aside for a sector, in unit order: [{ unit, level }]. */
export function sectorShelves(prefix, units) {
  if (!prefix) return []
  const out = []
  for (const u of [...(units ?? [])].sort((a, b) => (a.order ?? 0) - (b.order ?? 0))) {
    for (const l of u.levels ?? []) {
      if (l.purpose === 'facility' && (l.sectors ?? []).includes(prefix)) out.push({ unit: u.code, level: l.n })
    }
  }
  return out
}

/**
 * Where a file goes back to: the spot it was last put away, else the first
 * shelf set aside for its sector. null when neither is known.
 */
export function homeFor(facility, units) {
  const loc = facility?.file_location
  if (loc?.kind === 'shelf' && loc.unit) return { unit: loc.unit, level: loc.level, spot: loc.spot ?? '' }
  if (loc?.last_shelf?.unit) return { ...loc.last_shelf }
  const first = sectorShelves(fileSectorPrefix(facility), units)[0]
  return first ? { ...first, spot: '' } : null
}

/** File numbers sort CI2 before CI10. */
export function compareFileNumbers(a, b) {
  return String(a ?? '').localeCompare(String(b ?? ''), undefined, { numeric: true, sensitivity: 'base' })
}

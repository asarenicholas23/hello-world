// Physical file locator: storage units (shelves, drawers) and file moves.
// Only Area Head, Admin and I.T change locations (see firestore.rules).
import {
  collection, doc, getDocs, setDoc, deleteDoc, query, where, orderBy, limit,
  writeBatch, serverTimestamp, Timestamp,
} from 'firebase/firestore'
import { db } from './config'
import { facilityDocId } from '../utils/fileNumbers'
import { DEFAULT_UNITS } from '../utils/fileLocations'

export const FILE_LOCATOR_ROLES = new Set(['director', 'admin'])

export function canManageFiles(role, isIT) {
  return FILE_LOCATOR_ROLES.has(role) || Boolean(isIT)
}

// ── Storage units ────────────────────────────────────────────

export async function listStorageUnits() {
  const snap = await getDocs(collection(db, 'storage_units'))
  return snap.docs
    .map((d) => ({ id: d.id, ...d.data() }))
    .sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || a.code.localeCompare(b.code))
}

export async function saveStorageUnit(unit, userId) {
  const code = String(unit.code ?? '').trim().toUpperCase()
  if (!code) throw new Error('Give the unit a code, e.g. S5.')
  const { id: _id, ...rest } = unit
  await setDoc(doc(db, 'storage_units', code), {
    ...rest,
    code,
    updated_at: serverTimestamp(),
    updated_by: userId,
  })
  return code
}

export async function deleteStorageUnit(code) {
  await deleteDoc(doc(db, 'storage_units', code))
}

export async function createDefaultUnits(userId) {
  const batch = writeBatch(db)
  for (const u of DEFAULT_UNITS) {
    batch.set(doc(db, 'storage_units', u.code), { ...u, updated_at: serverTimestamp(), updated_by: userId })
  }
  await batch.commit()
}

// ── Moves ────────────────────────────────────────────────────

function locationOnly(loc) {
  if (!loc?.kind) return null
  const out = { kind: loc.kind }
  if (loc.kind === 'shelf') Object.assign(out, { unit: loc.unit, level: loc.level, spot: loc.spot ?? '' })
  if (loc.kind === 'staff') Object.assign(out, { staff_uid: loc.staff_uid, staff_name: loc.staff_name })
  return out
}

/**
 * Move files. `items` = [{ facility, to }] where `to` is a location without
 * the bookkeeping fields ({ kind, unit, level, spot } / { kind: 'staff',
 * staff_uid, staff_name } / { kind: 'desk' } / { kind: 'missing' }).
 * Each move updates facility.file_location and adds a file_movements entry.
 * Returns the new locations by file number.
 */
export async function moveFiles(items, { note = '', user, staff }) {
  const now = Timestamp.now()
  const by = { by_uid: user.uid, by_name: staff?.name ?? '' }
  const result = {}
  const ops = []

  for (const { facility, to } of items) {
    const from = facility.file_location ?? null
    const lastShelf = from?.kind === 'shelf'
      ? { unit: from.unit, level: from.level, spot: from.spot ?? '' }
      : (from?.last_shelf ?? null)
    const next = {
      ...locationOnly(to),
      note: note.trim(),
      since: now,
      ...by,
      last_shelf: to.kind === 'shelf' ? { unit: to.unit, level: to.level, spot: to.spot ?? '' } : lastShelf,
    }
    result[facility.file_number] = next
    ops.push(['update', doc(db, 'facilities', facilityDocId(facility.file_number)), { file_location: next }])
    ops.push(['set', doc(collection(db, 'file_movements')), {
      file_number: facility.file_number,
      file_name: facility.name ?? '',
      from: locationOnly(from),
      to: locationOnly(to),
      note: note.trim(),
      at: serverTimestamp(),
      ...by,
    }])
  }

  for (let i = 0; i < ops.length; i += 400) {
    const batch = writeBatch(db)
    for (const [type, ref, value] of ops.slice(i, i + 400)) {
      if (type === 'update') batch.update(ref, value)
      else batch.set(ref, value)
    }
    await batch.commit()
  }
  return result
}

/** Moves of one file, newest first. */
export async function listFileMovements(fileNumber) {
  const snap = await getDocs(query(collection(db, 'file_movements'), where('file_number', '==', fileNumber)))
  return snap.docs
    .map((d) => ({ id: d.id, ...d.data() }))
    .sort((a, b) => (b.at?.toMillis?.() ?? 0) - (a.at?.toMillis?.() ?? 0))
}

export async function listRecentMovements(max = 150) {
  const snap = await getDocs(query(collection(db, 'file_movements'), orderBy('at', 'desc'), limit(max)))
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }))
}

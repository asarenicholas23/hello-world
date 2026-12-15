import {
  collection, collectionGroup, doc, addDoc, getDoc, getDocs, updateDoc, deleteDoc,
  serverTimestamp, query, orderBy, where,
} from 'firebase/firestore'
import { db, auth } from './config'
import { decodeFileNumberParam, facilityDocId } from '../utils/fileNumbers'
import { clearReissueLinks } from './subrecords'

const COL = () => collection(db, 'field_reports')

export async function listFieldReports() {
  const snap = await getDocs(query(COL(), orderBy('created_at', 'desc')))
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }))
}

// Field reports linked to one facility (their screening answers can hold capacities).
export async function listFieldReportsForFacility(fileNumber) {
  const snap = await getDocs(query(COL(), where('assigned_file_number', '==', fileNumber)))
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }))
}

function tsMillis(v) {
  if (!v) return 0
  if (typeof v.toMillis === 'function') return v.toMillis()
  if (typeof v.seconds === 'number') return v.seconds * 1000
  const d = new Date(v)
  return Number.isNaN(d.getTime()) ? 0 : d.getTime()
}

// Field Reports list PLUS every facility-scoped enforcement action that isn't
// already mirrored into `field_reports`. Enforcement records created directly on
// a facility (or imported from the Google Drive migration) never got a mirror
// row, so they were invisible on the Field Reports page — this folds them in as
// read-only synthetic rows keyed to the source subrecord.
export async function listFieldReportsWithFacilityEnforcement() {
  const [reports, enfSnap, facSnap] = await Promise.all([
    listFieldReports(),
    getDocs(collectionGroup(db, 'enforcement')),
    getDocs(collection(db, 'facilities')),
  ])

  const facilitiesById = new Map()
  facSnap.docs.forEach((d) => facilitiesById.set(d.id, d.data()))

  // Keys for enforcement rows already represented by a field_report.
  const mirroredSourceIds = new Set()
  const mirroredFuzzyKeys = new Set()
  reports.forEach((r) => {
    if (r.report_type !== 'enforcement') return
    if (r.enforcement_source_id) {
      mirroredSourceIds.add(`${r.assigned_file_number ?? ''}::${r.enforcement_source_id}`)
    }
    mirroredFuzzyKeys.add(
      `${r.assigned_file_number ?? ''}::${tsMillis(r.date)}::${r.action_taken ?? ''}`,
    )
  })

  const synthetic = []
  enfSnap.docs.forEach((d) => {
    const facilityDocId = d.ref.parent.parent?.id
    if (!facilityDocId) return
    const fileNumber = decodeFileNumberParam(facilityDocId)
    const rec = d.data()

    if (mirroredSourceIds.has(`${fileNumber}::${d.id}`)) return
    if (mirroredFuzzyKeys.has(`${fileNumber}::${tsMillis(rec.date)}::${rec.action_taken ?? ''}`)) return

    const facility = facilitiesById.get(facilityDocId) ?? {}
    synthetic.push({
      id:                   `enf__${facilityDocId}__${d.id}`,
      synthetic:            true,
      source:               'facility_enforcement',
      enforcement_source_id: d.id,
      assigned_file_number: fileNumber,
      report_type:          'enforcement',
      facility_name:        facility.name ?? fileNumber,
      sector_prefix:        facility.sector_prefix ?? '',
      district:             facility.district ?? '',
      phone:                facility.phone ?? '',
      location:             rec.location ?? facility.location ?? '',
      enforcement_location: rec.location ?? '',
      contact_person:       rec.contact_person ?? '',
      action_taken:         rec.action_taken ?? '',
      follow_up_date:       rec.follow_up_date ?? null,
      date:                 rec.date ?? null,
      notes:                rec.notes ?? '',
      coordinates:          rec.coordinates ?? null,
      photos:               rec.photos ?? [],
      officer_id:           rec.officer_id ?? null,
      officer_name:         rec.officer_name ?? '',
      primary_officer:      rec.primary_officer ?? null,
      primary_officer_name: rec.primary_officer_name ?? null,
      supporting_officers:  rec.supporting_officers ?? [],
      created_at:           rec.created_at ?? rec.date ?? null,
      reporting_status:     'reported',
      invoice_status:       'pending',
    })
  })

  return [...reports, ...synthetic].sort((a, b) => {
    const aTs = a.report_type === 'enforcement' ? tsMillis(a.date) || tsMillis(a.created_at) : tsMillis(a.created_at)
    const bTs = b.report_type === 'enforcement' ? tsMillis(b.date) || tsMillis(b.created_at) : tsMillis(b.created_at)
    return bTs - aTs
  })
}

export async function getFieldReport(id) {
  const snap = await getDoc(doc(db, 'field_reports', id))
  return snap.exists() ? { id: snap.id, ...snap.data() } : null
}

export async function createFieldReport(data, userId) {
  const ref = await addDoc(COL(), {
    ...data,
    reporting_status:      data.reporting_status ?? 'pending',
    invoice_status:        data.invoice_status ?? 'pending',
    assigned_file_number:  data.assigned_file_number ?? null,
    created_at:            serverTimestamp(),
    created_by:            userId,
  })
  return ref.id
}

export async function updateFieldReport(id, data, userId) {
  await updateDoc(doc(db, 'field_reports', id), {
    ...data,
    updated_at: serverTimestamp(),
    updated_by: userId,
  })
}

export async function deleteFieldReport(id) {
  await deleteDoc(doc(db, 'field_reports', id))
}

// ── Enforcement visits: one record each, stored in field_reports ─────────────
// A visit recorded on a facility page and the same visit on the Field Reports
// page are one document in `field_reports` (report_type 'enforcement',
// assigned_file_number = the facility). Facility `enforcement` sub-records are
// legacy: older records were moved across on 2026-12-14; any that still turn up
// (e.g. from an out-of-date app) are folded in and stay editable where they are,
// marked `legacy: true`.

const isLinkedEnforcement = (r) => r.report_type === 'enforcement' && Boolean(r.assigned_file_number)

// Field report → the shape facility screens use (visit location as `location`).
function asVisit(r) {
  return { ...r, location: r.enforcement_location || r.location || '', legacy: false }
}

function visitDateMs(r) {
  return tsMillis(r.date) || tsMillis(r.created_at)
}

// Every enforcement visit for one facility, newest first.
export async function listFacilityEnforcement(fileNumber) {
  const [reports, subSnap] = await Promise.all([
    listFieldReportsForFacility(fileNumber),
    getDocs(collection(db, 'facilities', facilityDocId(fileNumber), 'enforcement')),
  ])
  const visits = reports.filter((r) => r.report_type === 'enforcement')
  const sourceIds = new Set(visits.map((r) => r.enforcement_source_id).filter(Boolean))
  const fuzzy = new Set(visits.map((r) => `${tsMillis(r.date)}::${r.action_taken ?? ''}`))
  const legacy = subSnap.docs
    .filter((d) => !sourceIds.has(d.id) && !fuzzy.has(`${tsMillis(d.data().date)}::${d.data().action_taken ?? ''}`))
    .map((d) => ({ id: d.id, ...d.data(), legacy: true }))
  return [...visits.map(asVisit), ...legacy].sort((a, b) => visitDateMs(b) - visitDateMs(a))
}

// One visit for the facility form: the field report, else a legacy sub-record.
export async function getEnforcementVisit(fileNumber, id) {
  const report = await getFieldReport(id)
  if (report && report.report_type === 'enforcement') return asVisit(report)
  const sub = await getDoc(doc(db, 'facilities', facilityDocId(fileNumber), 'enforcement', id))
  return sub.exists() ? { id: sub.id, ...sub.data(), legacy: true } : null
}

// All facility-linked enforcement visits across the office, for cross-record
// screens (records list, analytics, visit reports, dashboards). Each entry has
// `fileNumber`; legacy sub-records not already represented are included.
export async function listLinkedEnforcementVisits() {
  const all = await listFieldReportsWithFacilityEnforcement()
  return all
    .filter(isLinkedEnforcement)
    .map((r) => (r.synthetic
      ? { ...r, id: r.enforcement_source_id, legacy: true, fileNumber: r.assigned_file_number }
      : { ...asVisit(r), fileNumber: r.assigned_file_number }))
}

// ── Screenings recorded with a field report ─────────────────────────────────
// A screening filled in on a field report is stored on that report
// (`screening`). Once the report is linked to a facility it shows on the
// facility's Screenings tab as the same record (edited through the field
// report), not as a copy. Screenings made on the facility page stay facility
// sub-records.

function screeningFromReport(r) {
  return {
    ...r.screening,
    id:                r.id,
    field_report_id:   r.id,
    from_field_report: true,
    sector_prefix:     r.screening.sector_prefix ?? r.sector_prefix ?? '',
    created_at:        r.screening.created_at ?? r.created_at ?? null,
    created_by:        r.screening.created_by ?? r.created_by ?? null,
  }
}

const dayKey = (v) => {
  const t = tsMillis(v)
  return t ? new Date(t).toISOString().slice(0, 10) : ''
}

// Facility sub-record screenings plus screenings on field reports linked to it.
// A sub-record with the same date as a linked report's screening is an old copy
// made when the report was linked, and is left out.
function mergeScreenings(subs, reports) {
  const fromReports = reports.filter((r) => r.screening?.date).map(screeningFromReport)
  const reportDays = new Set(fromReports.map((s) => dayKey(s.date)))
  const own = subs.filter((s) => !reportDays.has(dayKey(s.inspection_date ?? s.date)))
  return [...own, ...fromReports]
}

export async function listFacilityScreenings(fileNumber) {
  const [reports, subSnap] = await Promise.all([
    listFieldReportsForFacility(fileNumber),
    getDocs(collection(db, 'facilities', facilityDocId(fileNumber), 'screenings')),
  ])
  const subs = subSnap.docs.map((d) => ({ id: d.id, ...d.data() }))
  return mergeScreenings(subs, reports)
    .sort((a, b) => tsMillis(b.inspection_date ?? b.date) - tsMillis(a.inspection_date ?? a.date))
}

// Cross-record screenings: `subRecords` already carry `fileNumber`.
export async function mergeLinkedReportScreenings(subRecords) {
  const reports = (await listFieldReports()).filter((r) => r.assigned_file_number && r.screening?.date)
  const byFile = new Map()
  for (const s of subRecords) {
    if (!byFile.has(s.fileNumber)) byFile.set(s.fileNumber, [])
    byFile.get(s.fileNumber).push(s)
  }
  const reportsByFile = new Map()
  for (const r of reports) {
    if (!reportsByFile.has(r.assigned_file_number)) reportsByFile.set(r.assigned_file_number, [])
    reportsByFile.get(r.assigned_file_number).push(r)
  }
  const out = []
  for (const file of new Set([...byFile.keys(), ...reportsByFile.keys()])) {
    for (const s of mergeScreenings(byFile.get(file) ?? [], reportsByFile.get(file) ?? [])) {
      out.push({ ...s, fileNumber: file })
    }
  }
  return out
}

// Delete one record from a facility screen, wherever it is stored.
export async function deleteFacilityRecord(category, fileNumber, record) {
  if (category === 'enforcement' && !record.legacy) return deleteFieldReport(record.id)
  if (category === 'screenings' && record.from_field_report) {
    return updateFieldReport(record.field_report_id, { screening: null }, auth.currentUser?.uid ?? null)
  }
  if (category === 'finance') await clearReissueLinks(fileNumber, record.id)
  return deleteDoc(doc(db, 'facilities', facilityDocId(fileNumber), category, record.id))
}

// Once a report is linked to a facility, its screening moves into that
// facility's screenings (the full screening form edits it there) and the report
// keeps a pointer, `screening_ref: { file_number, id }`. One record, reachable
// from both pages. Returns the new screening id, or null if there was nothing to move.
export async function moveReportScreeningToFacility(report, fileNumber, userId) {
  const s = report?.screening
  if (!s?.date || !fileNumber) return null
  const ref = await addDoc(collection(db, 'facilities', facilityDocId(fileNumber), 'screenings'), {
    ...s,
    inspection_date:      s.inspection_date ?? s.date,
    observations:         s.observations ?? s.notes ?? '',
    from_field_report_id: report.id,
    created_at:           serverTimestamp(),
    created_by:           userId,
  })
  await updateFieldReport(report.id, { screening: null, screening_ref: { file_number: fileNumber, id: ref.id } }, userId)
  return ref.id
}

// Undo a link between a field report and a facility (e.g. it was linked to the
// wrong file number). Takes back what linking put on the facility:
//  - the report's screening, if it was moved there (`screening_ref`): it goes
//    back inside the report and the facility copy is deleted;
//  - invoices made from the report's fee fields (`source: 'field_report'`,
//    `source_record_id` = report id): deleted from the facility (the fee fields
//    stay on the report and sync again when it is linked and saved).
// The report keeps `unlinked_from` for the record. Returns what was taken back.
export async function unlinkFieldReport(report, userId) {
  const fileNumber = report.assigned_file_number
  if (!fileNumber) return { screening: false, invoices: 0, patch: {} }
  const facId = facilityDocId(fileNumber)
  const patch = {
    assigned_file_number: null,
    unlinked_from: { file_number: fileNumber, at: new Date().toISOString(), by: userId },
  }

  let screening = false
  if (report.screening_ref?.id) {
    const ref = doc(db, 'facilities', facilityDocId(report.screening_ref.file_number), 'screenings', report.screening_ref.id)
    const snap = await getDoc(ref)
    if (snap.exists() && snap.data().from_field_report_id === report.id) {
      const { from_field_report_id: _drop, ...data } = snap.data()
      patch.screening = data
      patch.screening_ref = null
      await updateFieldReport(report.id, patch, userId)
      await deleteDoc(ref)
      screening = true
    }
  }
  if (!screening) await updateFieldReport(report.id, patch, userId)

  const financeSnap = await getDocs(query(
    collection(db, 'facilities', facId, 'finance'),
    where('source_record_id', '==', report.id),
  ))
  const invoices = financeSnap.docs.filter((d) => d.data().source === 'field_report')
  await Promise.all(invoices.map((d) => deleteDoc(d.ref)))
  if (invoices.length) {
    patch.processing_fee_finance_id = null
    patch.permit_fee_finance_id = null
    await updateFieldReport(report.id, { processing_fee_finance_id: null, permit_fee_finance_id: null }, userId)
  }
  return { screening, invoices: invoices.length, patch }
}

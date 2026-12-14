#!/usr/bin/env node
// One record per enforcement visit and per screening (2026-12-14).
//
// SCREENINGS: a screening filled in on a field report that is linked to a
// facility moves into that facility's screenings (the full screening form edits
// it); the report keeps `screening_ref: { file_number, id }`. If the facility
// already had a copy (made when the report was linked), the two are merged into
// that copy: where they differ the side edited last wins, gaps are filled.
//
// ENFORCEMENT:
// Enforcement visits used to be stored twice: a facility sub-record
// (facilities/{file}/enforcement/{id}) plus a copy in field_reports. The app now
// keeps only the field report. This script folds the existing sub-records in:
//   - a sub-record with a field-report copy (by enforcement_source_id, else same
//     facility + date + action) is merged into that copy: where the two differ,
//     the side edited last wins; photos are combined. Then the sub-record is deleted.
//   - a sub-record with no copy becomes a new field report (creator and dates kept),
//     then the sub-record is deleted.
//   - a field-report copy whose facility record was already deleted is deleted too
//     (the person meant to remove the visit; only the copy was left behind).
// Deleted sub-records land in the recycle bin (deleted_records), and the before
// state is written to a JSON file, so everything can be put back.
//
// Usage: node scripts/reconcileFieldVisits.cjs [--write] [--before <file.json>]
// Dry run by default.

const path = require('path')
const fs = require('fs')
module.paths.unshift(path.join(__dirname, '..', 'functions', 'node_modules'))
const { initializeApp, cert } = require('firebase-admin/app')
const { getFirestore, FieldValue, Timestamp } = require('firebase-admin/firestore')

const WRITE = process.argv.includes('--write')
const beforeArg = process.argv.indexOf('--before')
const BEFORE_FILE = beforeArg > 0 ? process.argv[beforeArg + 1]
  : path.join(require('os').homedir(), 'Downloads', `field-visits-reconcile-before-${new Date().toISOString().slice(0, 10)}.json`)

initializeApp({ credential: cert(require('./serviceAccountKey.json')) })
const db = getFirestore()

const ms = (t) => (t && typeof t.toMillis === 'function' ? t.toMillis() : null)
const day = (t) => (ms(t) == null ? '—' : new Date(ms(t)).toISOString().slice(0, 10))
const dec = (id) => { try { return decodeURIComponent(id) } catch { return id } }
const sameDay = (a, b) => ms(a) != null && ms(b) != null && day(a) === day(b)
const editedAt = (r) => ms(r.updated_at) ?? ms(r.created_at) ?? 0

// Sub-record field → field report field.
const FIELDS = [
  ['date', 'date'],
  ['action_taken', 'action_taken'],
  ['follow_up_date', 'follow_up_date'],
  ['notes', 'notes'],
  ['contact_person', 'contact_person'],
  ['location', 'enforcement_location'],
  ['coordinates', 'coordinates'],
]
const same = (a, b) => {
  if (a instanceof Timestamp || b instanceof Timestamp) return ms(a) === ms(b)
  return JSON.stringify(a ?? '') === JSON.stringify(b ?? '')
}
const toJson = (v) => JSON.parse(JSON.stringify(v, (k, x) => (x && typeof x === 'object' && '_seconds' in x ? new Date(x._seconds * 1000).toISOString() : x)))

;(async () => {
  const [subSnap, frSnap, facSnap] = await Promise.all([
    db.collectionGroup('enforcement').get(),
    db.collection('field_reports').get(),
    db.collection('facilities').get(),
  ])
  const subs = subSnap.docs.filter((d) => d.ref.parent.parent?.parent.id === 'facilities')
  const facilities = new Map(facSnap.docs.map((d) => [dec(d.id), d.data()]))
  const reports = frSnap.docs.map((d) => ({ ref: d.ref, id: d.id, ...d.data() }))
  const enfReports = reports.filter((r) => r.report_type === 'enforcement')
  const bySource = new Map(enfReports.filter((r) => r.enforcement_source_id).map((r) => [r.enforcement_source_id, r]))
  const claimed = new Set()

  const merged = [], moved = [], conflicts = []
  for (const s of subs) {
    const file = dec(s.ref.parent.parent.id)
    const sub = s.data()
    let copy = bySource.get(s.id)
    let how = 'link'
    if (!copy) {
      copy = enfReports.find((r) => !claimed.has(r.id) && !r.enforcement_source_id && r.assigned_file_number === file
        && sameDay(r.date, sub.date) && (r.action_taken || '') === (sub.action_taken || ''))
      how = 'same facility, date and action'
    }
    if (copy) {
      claimed.add(copy.id)
      const subNewer = editedAt(sub) > editedAt(copy)
      const patch = {}
      const diffs = []
      for (const [sf, rf] of FIELDS) {
        if (same(sub[sf], copy[rf])) continue
        const subVal = sub[sf], repVal = copy[rf]
        const subEmpty = subVal == null || subVal === ''
        const repEmpty = repVal == null || repVal === ''
        if (repEmpty && !subEmpty) { patch[rf] = subVal; continue }       // fill a gap
        if (subEmpty) continue                                             // nothing to add
        diffs.push({ field: rf, facility: sf.includes('date') ? day(subVal) : subVal, fieldReport: rf.includes('date') ? day(repVal) : repVal, kept: subNewer ? 'facility record (edited later)' : 'field report (edited later)' })
        if (subNewer) patch[rf] = subVal
      }
      const urls = new Set((copy.photos ?? []).map((p) => p?.url ?? JSON.stringify(p)))
      const extraPhotos = (sub.photos ?? []).filter((p) => !urls.has(p?.url ?? JSON.stringify(p)))
      if (extraPhotos.length) patch.photos = [...(copy.photos ?? []), ...extraPhotos]
      if (copy.assigned_file_number !== file) patch.assigned_file_number = file
      if (!copy.enforcement_source_id) patch.enforcement_source_id = s.id
      if (diffs.length) conflicts.push({ file, name: copy.facility_name, diffs })
      merged.push({ sub: s, file, copy, how, patch })
    } else {
      const fac = facilities.get(file) ?? {}
      const report = {
        report_type:          'enforcement',
        enforcement_source_id: s.id,
        facility_name:        fac.name ?? file,
        type_of_undertaking:  fac.type_of_undertaking ?? '',
        sector_prefix:        fac.sector_prefix ?? '',
        district:             fac.district ?? '',
        location:             sub.location || fac.location || '',
        enforcement_location: sub.location ?? '',
        contact_person:       sub.contact_person ?? '',
        phone:                fac.phone ?? '',
        action_taken:         sub.action_taken ?? '',
        follow_up_date:       sub.follow_up_date ?? null,
        date:                 sub.date ?? sub.created_at ?? null,
        notes:                sub.notes ?? '',
        coordinates:          sub.coordinates ?? null,
        photos:               sub.photos ?? [],
        officer_id:           sub.officer_id ?? sub.created_by ?? null,
        officer_name:         sub.officer_name ?? '',
        assigned_file_number: file,
        reporting_status:     'reported',
        invoice_status:       'pending',
        created_at:           sub.created_at ?? FieldValue.serverTimestamp(),
        created_by:           sub.created_by ?? null,
        moved_from_facility_enforcement: { file_number: file, id: s.id, moved_at: FieldValue.serverTimestamp() },
      }
      for (const k of ['primary_officer', 'primary_officer_name', 'supporting_officers', 'updated_at', 'updated_by', 'previous_action_taken']) {
        if (sub[k] !== undefined) report[k] = sub[k]
      }
      moved.push({ sub: s, file, report })
    }
  }

  // Field-report copies whose facility record was already deleted.
  const subIds = new Set(subs.map((s) => s.id))
  const orphans = enfReports.filter((r) => r.enforcement_source_id && !subIds.has(r.enforcement_source_id)
    && !r.moved_from_facility_enforcement && !r.merged_facility_enforcement_at)

  console.log(`Facility enforcement records: ${subs.length}`)
  console.log(`  merged into their field report: ${merged.length} (${merged.filter((m) => m.how === 'link').length} linked, ${merged.filter((m) => m.how !== 'link').length} by facility+date+action)`)
  console.log(`  moved into field reports (no copy existed): ${moved.length}`)
  console.log(`  field reports updated with values from the facility record: ${merged.filter((m) => Object.keys(m.patch).length).length}`)
  console.log(`Conflicting values (${conflicts.length}):`)
  conflicts.forEach((c) => c.diffs.forEach((d) => console.log(`  ${c.file} ${c.name}: ${d.field}: facility "${d.facility}" vs field report "${d.fieldReport}" → kept ${d.kept}`)))
  console.log(`Field-report copies whose facility record had been deleted (to delete): ${orphans.length}`)
  orphans.forEach((r) => console.log(`  ${r.assigned_file_number} ${r.facility_name} ${day(r.date)} (${r.id})`))

  // ── Screenings ──────────────────────────────────────────────────────────
  const scSnap = await db.collectionGroup('screenings').get()
  const facScreenings = scSnap.docs.filter((d) => d.ref.parent.parent?.parent.id === 'facilities')
    .map((d) => ({ ref: d.ref, id: d.id, file: dec(d.ref.parent.parent.id), ...d.data() }))
  const usedCopies = new Set()
  const screeningMerges = [], screeningMoves = []
  for (const r of reports) {
    if (!r.assigned_file_number || !r.screening?.date) continue
    const sc = r.screening
    const file = r.assigned_file_number
    const copy = facScreenings.find((x) => !usedCopies.has(x.id) && x.file === file && x.from_field_report_id === r.id)
      ?? facScreenings.find((x) => !usedCopies.has(x.id) && x.file === file && sameDay(x.inspection_date ?? x.date, sc.date))
    if (copy) {
      usedCopies.add(copy.id)
      const reportNewer = editedAt(r) > editedAt(copy)
      const patch = {}
      const diffs = []
      for (const [k, v] of Object.entries(sc)) {
        if (['created_at', 'created_by', 'updated_at', 'updated_by'].includes(k)) continue
        if (same(v, copy[k])) continue
        const empty = (x) => x == null || x === '' || (Array.isArray(x) && x.length === 0)
        if (empty(v)) continue
        if (empty(copy[k])) { patch[k] = v; continue }
        diffs.push(k)
        if (reportNewer) patch[k] = v
      }
      if (!copy.from_field_report_id) patch.from_field_report_id = r.id
      screeningMerges.push({ r, copy, patch, diffs, kept: reportNewer ? 'field report' : 'facility screening' })
    } else {
      screeningMoves.push({ r, file, data: {
        ...sc,
        inspection_date:      sc.inspection_date ?? sc.date,
        observations:         sc.observations ?? sc.notes ?? '',
        from_field_report_id: r.id,
        created_at:           sc.created_at ?? r.created_at ?? FieldValue.serverTimestamp(),
        created_by:           sc.created_by ?? sc.officer_id ?? r.created_by ?? null,
      } })
    }
  }
  console.log(`\nScreenings on linked field reports: ${screeningMerges.length + screeningMoves.length}`)
  console.log(`  merged into the facility's existing copy: ${screeningMerges.length}`)
  screeningMerges.forEach((m) => console.log(`    ${m.r.assigned_file_number} ${m.r.facility_name}: ${m.diffs.length ? `differs in ${m.diffs.join(', ')} → kept ${m.kept} (edited later)` : 'same'}${Object.keys(m.patch).filter((k) => k !== 'from_field_report_id').length ? `; fields filled/updated: ${Object.keys(m.patch).filter((k) => k !== 'from_field_report_id').join(', ')}` : ''}`))
  console.log(`  moved to the facility (no copy there yet): ${screeningMoves.length}`)
  screeningMoves.forEach((m) => console.log(`    ${m.file} ${m.r.facility_name} (${day(m.r.screening.date)})`))

  if (!WRITE) { console.log('\nDry run. Re-run with --write to apply.'); process.exit(0) }

  fs.writeFileSync(BEFORE_FILE, JSON.stringify({
    at: new Date().toISOString(),
    subrecords: subs.map((s) => ({ path: s.ref.path, data: toJson(s.data()) })),
    field_reports_deleted: orphans.map((r) => ({ id: r.id, data: toJson(Object.fromEntries(Object.entries(r).filter(([k]) => k !== 'ref'))) })),
    screenings: screeningMerges.map((m) => ({ report: m.r.id, report_screening: toJson(m.r.screening), facility_copy: m.copy.ref.path, facility_copy_before: toJson(Object.fromEntries(Object.entries(m.copy).filter(([k]) => k !== 'ref'))) }))
      .concat(screeningMoves.map((m) => ({ report: m.r.id, report_screening: toJson(m.r.screening) }))),
    field_reports_changed: merged.filter((m) => Object.keys(m.patch).length).map((m) => ({ id: m.copy.id, before: toJson(Object.fromEntries(Object.keys(m.patch).map((k) => [k, m.copy[k] ?? null]))) })),
  }, null, 1))
  console.log(`\nBefore state saved to ${BEFORE_FILE}`)

  const ops = []
  for (const m of merged) {
    ops.push((b) => b.update(m.copy.ref, { ...m.patch, merged_facility_enforcement_at: FieldValue.serverTimestamp() }))
    ops.push((b) => b.delete(m.sub.ref))
  }
  for (const m of moved) {
    ops.push((b) => b.create(db.collection('field_reports').doc(), m.report))
    ops.push((b) => b.delete(m.sub.ref))
  }
  for (const r of orphans) ops.push((b) => b.delete(r.ref))
  for (const m of screeningMerges) {
    if (Object.keys(m.patch).length) ops.push((b) => b.update(m.copy.ref, { ...m.patch, updated_at: FieldValue.serverTimestamp() }))
    ops.push((b) => b.update(m.r.ref, { screening: null, screening_ref: { file_number: m.r.assigned_file_number, id: m.copy.id } }))
  }
  for (const m of screeningMoves) {
    const ref = db.collection('facilities').doc(encodeURIComponent(m.file)).collection('screenings').doc()
    ops.push((b) => b.create(ref, m.data))
    ops.push((b) => b.update(m.r.ref, { screening: null, screening_ref: { file_number: m.file, id: ref.id } }))
  }
  for (let i = 0; i < ops.length; i += 400) {
    const batch = db.batch()
    ops.slice(i, i + 400).forEach((op) => op(batch))
    await batch.commit()
  }
  const left = (await db.collectionGroup('enforcement').get()).docs.filter((d) => d.ref.parent.parent?.parent.id === 'facilities').length
  console.log(`Done. Facility enforcement records left: ${left}`)
  process.exit(0)
})().catch((e) => { console.error(e); process.exit(1) })

// Backup & recovery.
//
// 1. Nightly snapshot (and "Back up now"): every document in Firestore,
//    gzipped JSON, saved to Storage at backups/firestore/<id>.json.gz with a
//    summary doc in `backups/<id>`. Retention: scheduled daily copies 30 days,
//    the 1st-of-month copy 1 year, manual copies 90 days.
// 2. Recycle bin: every deleted document is copied to `deleted_records`
//    (with who deleted it) and kept 90 days.
// 3. Restore: a deleted record from the bin, or any record (optionally with
//    its sub-records, e.g. a facility and its permits/finance/...) from a
//    snapshot. Only Area Head, Admin and I.T (role or extra_roles).
//
// Full-database restore is a script (scripts/restoreBackup.cjs), not a button.
const zlib = require('zlib')
const { onCall, HttpsError } = require('firebase-functions/v2/https')
const { onSchedule } = require('firebase-functions/v2/scheduler')
const { onDocumentDeletedWithAuthContext } = require('firebase-functions/v2/firestore')
const { getFirestore, FieldValue, Timestamp } = require('firebase-admin/firestore')
const { getStorage } = require('firebase-admin/storage')
const { encode, decode } = require('./serialize')

const REGION = 'europe-west1'
const PREFIX = 'backups/firestore/'
const MANAGER_ROLES = ['director', 'admin', 'it']

// Not worth backing up or binning: the backup bookkeeping itself and
// short-lived de-duplication keys.
const SKIP_COLLECTIONS = new Set(['backups', 'deleted_records', 'sms_dedup'])

const DAY = 24 * 60 * 60 * 1000
const BIN_DAYS = 90

async function assertManager(auth) {
  if (!auth?.uid) throw new HttpsError('unauthenticated', 'Sign in required.')
  const snap = await getFirestore().doc(`staff/${auth.uid}`).get()
  const s = snap.data() ?? {}
  const roles = [s.role, ...(s.extra_roles ?? [])].map((r) => String(r ?? '').toLowerCase())
  if (!roles.some((r) => MANAGER_ROLES.includes(r))) {
    throw new HttpsError('permission-denied', 'Only the Area Head, Admin or I.T can do this.')
  }
  return { uid: auth.uid, name: s.name ?? '' }
}

// ── Snapshot ────────────────────────────────────────────────

/** Walk every collection and sub-collection. Returns [{ path, data }]. */
async function readAll(db) {
  const docs = []
  const queue = (await db.listCollections()).filter((c) => !SKIP_COLLECTIONS.has(c.id))
  while (queue.length) {
    const batch = queue.splice(0, 20)
    const results = await Promise.all(batch.map(async (col) => {
      const snap = await col.get()
      const subs = []
      // Sub-collections can hang off documents that no longer exist, so list
      // them on every document reference, not only the ones returned.
      const refs = await col.listDocuments()
      const byPath = new Map(snap.docs.map((d) => [d.ref.path, d]))
      for (let i = 0; i < refs.length; i += 25) {
        const chunk = refs.slice(i, i + 25)
        const lists = await Promise.all(chunk.map((r) => r.listCollections()))
        lists.forEach((l) => subs.push(...l))
      }
      return { docs: [...byPath.values()], subs }
    }))
    for (const r of results) {
      r.docs.forEach((d) => docs.push({ path: d.ref.path, data: encode(d.data()) }))
      queue.push(...r.subs)
    }
  }
  return docs
}

async function runBackup(trigger, by) {
  const db = getFirestore()
  const started = Date.now()
  const id = new Date().toISOString().replace(/[:.]/g, '-')
  const docs = await readAll(db)

  const counts = {}
  docs.forEach(({ path }) => {
    const parts = path.split('/')
    const key = parts.filter((_, i) => i % 2 === 0).join('/')  // e.g. facilities/permits
    counts[key] = (counts[key] ?? 0) + 1
  })

  const body = zlib.gzipSync(JSON.stringify({
    format: 'epa-pms-backup', version: 1, project: process.env.GCLOUD_PROJECT,
    created_at: new Date(started).toISOString(), docs,
  }))
  const filePath = `${PREFIX}${id}.json.gz`
  await getStorage().bucket().file(filePath).save(body, {
    contentType: 'application/gzip',
    metadata: { contentDisposition: `attachment; filename="epa-pms-backup-${id}.json.gz"` },
  })

  const meta = {
    file_path: filePath,
    created_at: Timestamp.fromMillis(started),
    doc_count: docs.length,
    size_bytes: body.length,
    counts,
    trigger,
    by_uid: by?.uid ?? null,
    by_name: by?.name ?? '',
    duration_ms: Date.now() - started,
  }
  await db.doc(`backups/${id}`).set(meta)
  return { id, ...meta, created_at: started }
}

async function pruneOld() {
  const db = getFirestore()
  const now = Date.now()
  const snap = await db.collection('backups').get()
  for (const d of snap.docs) {
    const b = d.data()
    const t = b.created_at?.toMillis?.() ?? now
    const age = now - t
    const firstOfMonth = new Date(t).getUTCDate() === 1
    const keepFor = b.trigger === 'manual' ? 90 * DAY : firstOfMonth ? 365 * DAY : 30 * DAY
    if (age > keepFor) {
      await getStorage().bucket().file(b.file_path).delete({ ignoreNotFound: true })
      await d.ref.delete()
    }
  }
  // Recycle bin
  const cutoff = Timestamp.fromMillis(now - BIN_DAYS * DAY)
  const old = await db.collection('deleted_records').where('deleted_at', '<', cutoff).get()
  for (let i = 0; i < old.docs.length; i += 400) {
    const batch = db.batch()
    old.docs.slice(i, i + 400).forEach((d) => batch.delete(d.ref))
    await batch.commit()
  }
}

exports.nightlyBackup = onSchedule({
  schedule: '0 1 * * *',   // 1 am daily
  timeZone: 'Africa/Accra',
  region: REGION,
  memory: '1GiB',
  timeoutSeconds: 540,
}, async () => {
  const r = await runBackup('scheduled', null)
  console.log(`[backup] ${r.id}: ${r.doc_count} docs, ${r.size_bytes} bytes`)
  await pruneOld()
})

exports.backupNow = onCall({ region: REGION, memory: '1GiB', timeoutSeconds: 540 }, async (req) => {
  const by = await assertManager(req.auth)
  const r = await runBackup('manual', by)
  return { id: r.id, doc_count: r.doc_count, size_bytes: r.size_bytes }
})

// ── Recycle bin ─────────────────────────────────────────────

function labelFor(data, path) {
  return data.name || data.facility_name || data.permit_number || data.title
    || data.nature || data.message?.slice?.(0, 80) || path.split('/').pop()
}

async function binDeleted(event) {
  const path = event.data?.ref?.path
  const data = event.data?.data()
  if (!path || !data) return
  const top = path.split('/')[0]
  if (SKIP_COLLECTIONS.has(top) || top === 'notifications') return

  // App users arrive as authType 'api_key'; authId is their Auth UID when
  // Firestore provides it, so match it against the staff list.
  let deletedByName = ''
  let uid = null
  if (event.authId && !event.authId.includes('/') && !event.authId.includes('@')) {
    const staff = await getFirestore().doc(`staff/${event.authId}`).get()
    if (staff.exists) { uid = event.authId; deletedByName = staff.data().name ?? '' }
  }
  console.log(`[bin] ${path} authType=${event.authType} authId=${event.authId ?? '-'}`)

  const parts = path.split('/')
  await getFirestore().collection('deleted_records').add({
    path,
    collection: parts[parts.length - 2],
    parent_path: parts.length > 2 ? parts.slice(0, -2).join('/') : null,
    label: String(labelFor(data, path)).slice(0, 200),
    data,
    deleted_at: FieldValue.serverTimestamp(),
    deleted_by_uid: uid,
    deleted_by_name: deletedByName,
    deleted_via: event.authType ?? 'unknown',
  })
}

exports.binTopLevelDelete = onDocumentDeletedWithAuthContext(
  { document: '{col}/{docId}', region: REGION }, binDeleted)
exports.binSubRecordDelete = onDocumentDeletedWithAuthContext(
  { document: '{col}/{docId}/{sub}/{subId}', region: REGION }, binDeleted)

exports.restoreDeleted = onCall({ region: REGION }, async (req) => {
  const by = await assertManager(req.auth)
  const { id, overwrite = false } = req.data ?? {}
  if (!id) throw new HttpsError('invalid-argument', 'Missing record id.')
  const db = getFirestore()
  const binRef = db.doc(`deleted_records/${id}`)
  const bin = await binRef.get()
  if (!bin.exists) throw new HttpsError('not-found', 'That deleted record is no longer in the bin.')
  const { path, data } = bin.data()
  const target = db.doc(path)
  if ((await target.get()).exists && !overwrite) {
    throw new HttpsError('already-exists', 'A record already exists at that place. Restore again with overwrite to replace it.')
  }
  await target.set(data)
  await binRef.delete()
  console.log(`[restore] ${path} from bin by ${by.name}`)
  return { path }
})

// ── Restore from a snapshot ─────────────────────────────────

async function loadBackup(id) {
  const meta = await getFirestore().doc(`backups/${id}`).get()
  if (!meta.exists) throw new HttpsError('not-found', 'Backup not found.')
  const [buf] = await getStorage().bucket().file(meta.data().file_path).download()
  return JSON.parse(zlib.gunzipSync(buf).toString('utf8'))
}

function summary(d) {
  const x = d.data ?? {}
  const pick = (v) => (typeof v === 'string' ? v : '')
  return pick(x.name) || pick(x.facility_name) || pick(x.permit_number) || pick(x.title) || pick(x.nature) || ''
}

/** Search a snapshot: by path prefix (e.g. "facilities/CI42") or text. */
exports.searchBackup = onCall({ region: REGION, memory: '1GiB' }, async (req) => {
  await assertManager(req.auth)
  const { id, query = '', limit = 50 } = req.data ?? {}
  if (!id) throw new HttpsError('invalid-argument', 'Missing backup id.')
  const q = String(query).trim().toLowerCase()
  if (q.length < 2) throw new HttpsError('invalid-argument', 'Type at least 2 characters.')
  const backup = await loadBackup(id)
  const db = getFirestore()

  const hits = backup.docs.filter((d) =>
    d.path.toLowerCase().startsWith(q) || d.path.toLowerCase().split('/').includes(q)
    || summary(d).toLowerCase().includes(q))
    .slice(0, Math.min(Number(limit) || 50, 200))

  const current = hits.length ? await db.getAll(...hits.map((h) => db.doc(h.path))) : []
  return {
    results: hits.map((h, i) => ({
      path: h.path,
      label: summary(h),
      sub_records: backup.docs.filter((d) => d.path.startsWith(`${h.path}/`)).length,
      exists_now: current[i].exists,
      data: h.data,
    })),
  }
})

/** Restore records from a snapshot, optionally with everything beneath them. */
exports.restoreFromBackup = onCall({ region: REGION, memory: '1GiB', timeoutSeconds: 300 }, async (req) => {
  const by = await assertManager(req.auth)
  const { id, paths, includeSubRecords = true, overwrite = false } = req.data ?? {}
  if (!id || !Array.isArray(paths) || !paths.length) throw new HttpsError('invalid-argument', 'Choose what to restore.')
  const backup = await loadBackup(id)
  const db = getFirestore()

  const wanted = backup.docs.filter((d) => paths.some((p) =>
    d.path === p || (includeSubRecords && d.path.startsWith(`${p}/`))))
  if (!wanted.length) throw new HttpsError('not-found', 'Those records are not in this backup.')

  let restored = 0
  let skipped = 0
  for (let i = 0; i < wanted.length; i += 300) {
    const chunk = wanted.slice(i, i + 300)
    const existing = overwrite ? [] : await db.getAll(...chunk.map((d) => db.doc(d.path)))
    const batch = db.batch()
    chunk.forEach((d, j) => {
      if (!overwrite && existing[j].exists) { skipped++; return }
      batch.set(db.doc(d.path), decode(d.data))
      restored++
    })
    await batch.commit()
  }
  console.log(`[restore] ${restored} docs from backup ${id} by ${by.name} (skipped ${skipped})`)
  return { restored, skipped }
})

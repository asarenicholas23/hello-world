// Restore Firestore from a backup file (Backup & Recovery → Download, or
// Firebase Storage backups/firestore/*.json.gz).
//
// For a whole-database recovery. Single records and single facilities are
// easier from the Backup & Recovery page in the app.
//
//   node scripts/restoreBackup.cjs <file.json.gz>                      dry run: what would change
//   node scripts/restoreBackup.cjs <file.json.gz> --prefix facilities/CI42
//   node scripts/restoreBackup.cjs <file.json.gz> --write              add records that are missing now
//   node scripts/restoreBackup.cjs <file.json.gz> --write --overwrite  also replace records that exist now
//
// Needs scripts/serviceAccountKey.json (see CLAUDE.md → Seeding).
// Records created after the backup are never deleted.
const fs = require('fs')
const path = require('path')
const zlib = require('zlib')

const fnModules = path.join(__dirname, '../functions/node_modules')
module.paths.unshift(fnModules)
const { initializeApp, cert } = require('firebase-admin/app')
const { getFirestore } = require('firebase-admin/firestore')
const { decode } = require('../functions/backup/serialize')

const args = process.argv.slice(2)
const file = args.find((a) => !a.startsWith('--') && args[args.indexOf(a) - 1] !== '--prefix')
const write = args.includes('--write')
const overwrite = args.includes('--overwrite')
const prefix = args.includes('--prefix') ? args[args.indexOf('--prefix') + 1] : ''

if (!file) {
  console.error('Usage: node scripts/restoreBackup.cjs <backup.json.gz> [--prefix path] [--write] [--overwrite]')
  process.exit(1)
}

initializeApp({ credential: cert(require('./serviceAccountKey.json')) })
const db = getFirestore()

;(async () => {
  const raw = fs.readFileSync(file)
  const backup = JSON.parse((file.endsWith('.gz') ? zlib.gunzipSync(raw) : raw).toString('utf8'))
  if (backup.format !== 'epa-pms-backup') throw new Error('Not an EPA PMS backup file.')
  const docs = backup.docs.filter((d) => !prefix || d.path === prefix || d.path.startsWith(`${prefix}/`))
  console.log(`Backup from ${backup.created_at}: ${backup.docs.length} records; ${docs.length} selected${prefix ? ` under ${prefix}` : ''}.`)

  let missing = 0, present = 0, written = 0
  for (let i = 0; i < docs.length; i += 300) {
    const chunk = docs.slice(i, i + 300)
    const now = await db.getAll(...chunk.map((d) => db.doc(d.path)))
    const batch = db.batch()
    chunk.forEach((d, j) => {
      if (now[j].exists) present++
      else missing++
      if (write && (!now[j].exists || overwrite)) {
        batch.set(db.doc(d.path), decode(d.data))
        written++
      }
    })
    if (write) await batch.commit()
  }
  console.log(`Missing now: ${missing}. Exist now: ${present}.`)
  console.log(write
    ? `Wrote ${written} records${overwrite ? ' (existing ones replaced)' : ' (existing ones left as they are)'}.`
    : 'Dry run — nothing written. Add --write to restore.')
  process.exit(0)
})().catch((err) => { console.error(err.message); process.exit(1) })

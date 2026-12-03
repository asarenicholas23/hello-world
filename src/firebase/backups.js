import {
  collection, getDocs, query, orderBy, limit,
} from 'firebase/firestore'
import { getFunctions, httpsCallable } from 'firebase/functions'
import { ref, getDownloadURL } from 'firebase/storage'
import { app, db, storage } from './config'

// Backup functions live in europe-west1 (functions/backup/index.js).
const fns = getFunctions(app, 'europe-west1')
const call = (name, timeout = 540000) => httpsCallable(fns, name, { timeout })

export async function listBackups() {
  const snap = await getDocs(query(collection(db, 'backups'), orderBy('created_at', 'desc'), limit(100)))
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }))
}

export async function listDeletedRecords(max = 300) {
  const snap = await getDocs(query(collection(db, 'deleted_records'), orderBy('deleted_at', 'desc'), limit(max)))
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }))
}

export async function backupNow() {
  return (await call('backupNow')()).data
}

export async function restoreDeleted(id, overwrite = false) {
  return (await call('restoreDeleted', 120000)({ id, overwrite })).data
}

export async function searchBackup(id, q) {
  return (await call('searchBackup', 120000)({ id, query: q })).data.results
}

export async function restoreFromBackup(id, paths, { includeSubRecords = true, overwrite = false } = {}) {
  return (await call('restoreFromBackup', 300000)({ id, paths, includeSubRecords, overwrite })).data
}

export async function backupDownloadUrl(filePath) {
  return getDownloadURL(ref(storage, filePath))
}

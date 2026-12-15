import {
  collection, doc, addDoc, getDoc, getDocs, updateDoc, deleteDoc,
  serverTimestamp, query, orderBy, where, deleteField,
} from 'firebase/firestore'
import { db } from './config'
import { facilityDocId } from '../utils/fileNumbers'

function subCol(fileNumber, category) {
  return collection(db, 'facilities', facilityDocId(fileNumber), category)
}

export async function listSubRecords(fileNumber, category) {
  const snap = await getDocs(
    query(subCol(fileNumber, category), orderBy('created_at', 'desc'))
  )
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }))
}

export async function getSubRecord(fileNumber, category, id) {
  const snap = await getDoc(doc(db, 'facilities', facilityDocId(fileNumber), category, id))
  return snap.exists() ? { id: snap.id, ...snap.data() } : null
}

export async function createSubRecord(fileNumber, category, data, userId) {
  const ref = await addDoc(subCol(fileNumber, category), {
    ...data,
    created_at: serverTimestamp(),
    created_by: userId,
  })
  return ref.id
}

export async function updateSubRecord(fileNumber, category, id, data, userId) {
  await updateDoc(doc(db, 'facilities', facilityDocId(fileNumber), category, id), {
    ...data,
    updated_at: serverTimestamp(),
    updated_by: userId,
  })
}

export async function deleteSubRecord(fileNumber, category, id) {
  if (category === 'finance') await clearReissueLinks(fileNumber, id)
  await deleteDoc(doc(db, 'facilities', facilityDocId(fileNumber), category, id))
}

// Before an invoice is deleted, drop the expired/reissued links that point at it,
// so the invoice it replaced (or its reissue) is not left with a broken link.
// The replaced invoice keeps its status; staff can set it back to unpaid if needed.
export async function clearReissueLinks(fileNumber, id) {
  const col = subCol(fileNumber, 'finance')
  const [a, b] = await Promise.all([
    getDocs(query(col, where('replaced_by', '==', id))),
    getDocs(query(col, where('reissue_of', '==', id))),
  ])
  await Promise.all([
    ...a.docs.map((d) => updateDoc(d.ref, { replaced_by: deleteField(), updated_at: serverTimestamp() })),
    ...b.docs.map((d) => updateDoc(d.ref, { reissue_of: deleteField(), updated_at: serverTimestamp() })),
  ])
}

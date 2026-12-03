// TRC (internal EIA Technical Committee) approval sheets.
//
// One doc per approval in the top-level `trc_approvals` collection. The
// facility may be one already in the app (`facility_file_number`) or typed in
// by hand (file number null). Signatures are the officers' e-signatures saved
// on their staff profile — nobody draws a new one here.
//
// `signatures` is a map keyed by staff UID so security rules can check that a
// signatory only ever writes their own entry (see firestore.rules).
import {
  collection, doc, addDoc, getDoc, getDocs, updateDoc, deleteDoc,
  query, where, orderBy, runTransaction, serverTimestamp, Timestamp,
} from 'firebase/firestore'
import { db } from './config'
import { createNotification } from './notifications'
import { ROLE_LABEL, ROLE_LEVEL } from '../data/constants'

const col = collection(db, 'trc_approvals')

// Who can set up approvals, pick signatories and approve all at once.
export const TRC_MANAGER_ROLES = new Set(['director', 'admin', 'it'])

export const TRC_MODES = {
  bulk:       'Approve all at once',
  individual: 'Each officer signs',
}

/** Rank printed on the sheet, e.g. "SENIOR PROGRAMME OFFICER". */
export function staffRank(s) {
  return (ROLE_LABEL[s.role] ?? s.designation ?? '').toUpperCase()
}

/** Committee order: Area Head first, then by rank, then by name. */
export function sortByRank(list) {
  const lvl = (s) => ROLE_LEVEL[s.role] ?? 5.5  // I.T sits with Assistant Programme Officers
  return [...list].sort((a, b) => lvl(a) - lvl(b) || (a.name ?? '').localeCompare(b.name ?? ''))
}

export function isComplete(a) {
  return (a.signatory_uids ?? []).every((uid) => a.signatures?.[uid])
}

export function signedCount(a) {
  return (a.signatory_uids ?? []).filter((uid) => a.signatures?.[uid]).length
}

export async function listTrcApprovals() {
  const snap = await getDocs(query(col, orderBy('created_at', 'desc')))
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }))
}

export async function listTrcApprovalsForFacility(fileNumber) {
  const snap = await getDocs(query(col, where('facility_file_number', '==', fileNumber)))
  return snap.docs
    .map((d) => ({ id: d.id, ...d.data() }))
    .sort((a, b) => (b.created_at?.seconds ?? 0) - (a.created_at?.seconds ?? 0))
}

export async function getTrcApproval(id) {
  const snap = await getDoc(doc(db, 'trc_approvals', id))
  return snap.exists() ? { id: snap.id, ...snap.data() } : null
}

/**
 * Create an approval sheet and notify whoever has to act on it:
 * - individual mode → every chosen signatory
 * - bulk mode with an officer in charge → that officer
 */
export async function createTrcApproval(fields, signatories, actor) {
  const ordered = sortByRank(signatories)
  const data = {
    facility_file_number: fields.facility_file_number || null,
    facility_name:        fields.facility_name.trim(),
    proponent:            fields.proponent.trim(),
    address:              fields.address.trim(),
    location:             fields.location.trim(),
    undertaking:          fields.undertaking.trim(),
    meeting_date:         fields.meeting_date || '',
    mode:                 fields.mode,
    officer_in_charge_uid:  fields.officer_in_charge_uid || null,
    officer_in_charge_name: fields.officer_in_charge_name || '',
    signatories: ordered.map((s) => ({ uid: s.id, name: s.name ?? '', rank: staffRank(s) })),
    signatory_uids: ordered.map((s) => s.id),
    signatures: {},
    status: 'pending',
    created_by:      actor.uid,
    created_by_name: actor.name ?? '',
    created_at: serverTimestamp(),
    updated_at: serverTimestamp(),
  }
  const ref = await addDoc(col, data)
  const label = `${data.facility_name}${data.facility_file_number ? ` (${data.facility_file_number})` : ''}`
  const meta = { trcApprovalId: ref.id }

  if (data.mode === 'individual') {
    await Promise.all(data.signatory_uids.map((uid) => createNotification(
      uid, 'trc_signature_request',
      `TRC approval: please sign the EIA approval sheet for ${label}.`,
      meta,
    ).catch(() => {})))
  } else if (data.officer_in_charge_uid && data.officer_in_charge_uid !== actor.uid) {
    await createNotification(
      data.officer_in_charge_uid, 'trc_bulk_request',
      `TRC approval: you are the officer in charge for ${label}. Open it to apply all ${data.signatory_uids.length} signatures.`,
      meta,
    ).catch(() => {})
  }
  return ref.id
}

/** Edit the sheet's text fields (not the signatories). */
export async function updateTrcApprovalDetails(id, fields) {
  await updateDoc(doc(db, 'trc_approvals', id), {
    facility_file_number: fields.facility_file_number || null,
    facility_name: fields.facility_name.trim(),
    proponent:     fields.proponent.trim(),
    address:       fields.address.trim(),
    location:      fields.location.trim(),
    undertaking:   fields.undertaking.trim(),
    meeting_date:  fields.meeting_date || '',
    updated_at:    serverTimestamp(),
  })
}

/**
 * Apply saved signatures. `uids` is just the caller's own UID when an officer
 * signs, or every unsigned signatory for "Approve all". Signature images are
 * read from the staff docs at this moment, so a missing one stops the action
 * rather than leaving a blank on the sheet.
 */
async function applySignatures(id, uids, actor, via) {
  const staffSnaps = await Promise.all(uids.map((uid) => getDoc(doc(db, 'staff', uid))))
  const missing = staffSnaps.filter((s) => !s.data()?.signature_url).map((s) => s.data()?.name ?? s.id)
  if (missing.length) {
    throw new Error(`No e-signature on file for: ${missing.join(', ')}. They can upload one under My Profile.`)
  }

  const result = await runTransaction(db, async (tx) => {
    const ref = doc(db, 'trc_approvals', id)
    const snap = await tx.get(ref)
    if (!snap.exists()) throw new Error('This approval no longer exists.')
    const a = snap.data()
    if (a.status !== 'pending') throw new Error('This approval is no longer open for signing.')

    const now = Timestamp.now()
    const update = { updated_at: serverTimestamp() }
    const signatures = { ...(a.signatures ?? {}) }
    staffSnaps.forEach((s) => {
      if (signatures[s.id]) return
      const entry = {
        signed_at: now,
        signature_url: s.data().signature_url,
        via,
        applied_by_uid: actor.uid,
        applied_by_name: actor.name ?? '',
      }
      signatures[s.id] = entry
      update[`signatures.${s.id}`] = entry
    })
    const done = a.signatory_uids.every((uid) => signatures[uid])
    if (done) {
      update.status = 'approved'
      update.completed_at = now
    }
    tx.update(ref, update)
    return { ...a, signatures, done }
  })

  if (result.done) {
    const label = `${result.facility_name}${result.facility_file_number ? ` (${result.facility_file_number})` : ''}`
    const notify = new Set([result.created_by, result.officer_in_charge_uid].filter(Boolean))
    notify.delete(actor.uid)
    await Promise.all([...notify].map((uid) => createNotification(
      uid, 'trc_approved',
      `TRC approval complete: all ${result.signatory_uids.length} officers have signed for ${label}.`,
      { trcApprovalId: id },
    ).catch(() => {})))
  }
  return result.done
}

export function signTrcApproval(id, actor) {
  return applySignatures(id, [actor.uid], actor, 'self')
}

export function approveAllTrc(approval, actor) {
  const pending = approval.signatory_uids.filter((uid) => !approval.signatures?.[uid])
  return applySignatures(approval.id, pending, actor, 'bulk')
}

/** Send a fresh reminder to everyone who has not signed yet. */
export async function remindUnsigned(approval) {
  const pending = approval.signatory_uids.filter((uid) => !approval.signatures?.[uid])
  await Promise.all(pending.map((uid) => createNotification(
    uid, 'trc_signature_request',
    `Reminder — TRC approval: please sign the EIA approval sheet for ${approval.facility_name}.`,
    { trcApprovalId: approval.id },
  ).catch(() => {})))
  return pending.length
}

export async function cancelTrcApproval(id) {
  await updateDoc(doc(db, 'trc_approvals', id), { status: 'cancelled', updated_at: serverTimestamp() })
}

export async function deleteTrcApproval(id) {
  await deleteDoc(doc(db, 'trc_approvals', id))
}

// Invoice / finance record status.
//
// payment_status: 'paid' | 'unpaid' | 'expired'  (missing = paid, as before)
//  - 'expired': the invoice was not paid and was voided (usually reissued later).
//    Extra fields: expired_on (timestamp), replaced_by (id of the reissued record).
//    The reissued record carries reissue_of (id of the expired one).
//
// An expired invoice is neither paid nor owed. Before its expiry date it WAS owed,
// so a report that ends before `expired_on` sees it as unpaid; pass that end date
// as `asOfMs`. Without `asOfMs` the status is as it stands today.

export const PAYMENT_STATUSES = [
  { value: 'paid',    label: 'Paid' },
  { value: 'unpaid',  label: 'Unpaid / Outstanding' },
  { value: 'expired', label: 'Expired (not paid, voided or reissued)' },
]

export const PAYMENT_STATUS_LABEL = { paid: 'Paid', unpaid: 'Unpaid', expired: 'Expired' }

function toMs(v) {
  if (!v) return null
  if (typeof v.toMillis === 'function') return v.toMillis()
  if (typeof v.seconds === 'number') return v.seconds * 1000
  const t = new Date(v).getTime()
  return Number.isNaN(t) ? null : t
}

export function paymentStatus(record, asOfMs = null) {
  const s = record?.payment_status ?? 'paid'
  if (s === 'expired') {
    const expiredMs = toMs(record.expired_on)
    if (asOfMs != null && expiredMs != null && expiredMs > asOfMs) return 'unpaid'
    return 'expired'
  }
  return s === 'unpaid' ? 'unpaid' : 'paid'
}

export const isPaid = (record, asOfMs) => paymentStatus(record, asOfMs) === 'paid'
export const isUnpaid = (record, asOfMs) => paymentStatus(record, asOfMs) === 'unpaid'
export const isExpired = (record, asOfMs) => paymentStatus(record, asOfMs) === 'expired'

import { useEffect, useState } from 'react'
import { useLocation, useNavigate, useParams } from 'react-router-dom'
import { ArrowLeft, AlertCircle, Save, Loader, WifiOff } from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import { useSync } from '../context/SyncContext'
import { getSubRecord, createSubRecord, updateSubRecord, listSubRecords } from '../firebase/subrecords'
import { linkPermitWorkflowRecord } from '../firebase/workflow'
import { uploadFile } from '../firebase/storage'
import { tsToInput, inputToTs } from '../utils/records'
import { decodeFileNumberParam, facilityDocId, facilityPath } from '../utils/fileNumbers'
import { PAYMENT_TYPES, paymentTypeLabel } from '../data/constants'
import { PAYMENT_STATUSES } from '../utils/financeStatus'
import FileAttachmentField from '../components/FileAttachmentField'
import Spinner from '../components/Spinner'

const EMPTY = {
  date: '',
  payment_type: '',
  payment_type_other: '',
  payment_status: 'paid',
  expired_on: '',
  amount: '',
  currency: 'GHS',
  permit_id: '',
  permit_number: '',
  reference_number: '',
  notes: '',
}

const EMPTY_URLS  = { invoice_url: '', receipt_url: '' }
const EMPTY_FILES = { invoice: null, receipt: null }

export default function FinanceForm() {
  const params = useParams()
  const fileNumber = decodeFileNumberParam(params.fileNumber)
  const { recordId } = params
  const isEditing = Boolean(recordId)
  const navigate = useNavigate()
  const location = useLocation()
  const { user } = useAuth()
  const { isOnline } = useSync()

  const [formData, setFormData]           = useState(EMPTY)
  const [urls, setUrls]                   = useState(EMPTY_URLS)
  const [files, setFiles]                 = useState(EMPTY_FILES)
  const [initialLoading, setInitialLoading] = useState(isEditing)
  const [submitting, setSubmitting]       = useState(false)
  const [uploadingSlot, setUploadingSlot] = useState(null)
  const [error, setError]                 = useState('')
  const [permits, setPermits]             = useState([])
  const [permitsLoading, setPermitsLoading] = useState(true)
  // Reissuing an unpaid invoice that expired: the new record links back to it.
  const reissueOf = !isEditing ? location.state?.reissueOf ?? null : null
  const [reissueSource, setReissueSource] = useState(null)
  const [links, setLinks] = useState({ reissue_of: null, replaced_by: null })

  useEffect(() => {
    if (!reissueOf) return
    getSubRecord(fileNumber, 'finance', reissueOf).then((old) => {
      if (!old) return
      setReissueSource(old)
      setFormData((p) => ({
        ...p,
        date:             new Date().toISOString().slice(0, 10),
        payment_type:     old.payment_type ?? '',
        payment_type_other: old.payment_type_other ?? '',
        payment_status:   'unpaid',
        amount:           old.amount != null ? String(old.amount) : '',
        currency:         old.currency ?? 'GHS',
        permit_id:        old.permit_id ?? '',
        permit_number:    old.permit_number ?? '',
      }))
    })
  }, [fileNumber, reissueOf])

  useEffect(() => {
    let cancelled = false

    setPermitsLoading(true)
    listSubRecords(fileNumber, 'permits')
      .then((rows) => {
        if (cancelled) return
        setPermits(rows)
        if (!isEditing && location.state?.permitId) {
          const permit = rows.find((row) => row.id === location.state.permitId)
          if (permit) {
            setFormData((p) => ({
              ...p,
              permit_id: permit.id,
              permit_number: permit.permit_number ?? '',
            }))
          }
        }
      })
      .catch(() => {
        if (!cancelled) setPermits([])
      })
      .finally(() => {
        if (!cancelled) setPermitsLoading(false)
      })

    return () => { cancelled = true }
  }, [fileNumber, isEditing, location.state?.permitId])

  useEffect(() => {
    if (!isEditing) return
    getSubRecord(fileNumber, 'finance', recordId)
      .then((rec) => {
        if (!rec) { setError('Record not found.'); return }
        setFormData({
          date:             tsToInput(rec.date),
          payment_type:     rec.payment_type     ?? '',
          payment_type_other: rec.payment_type_other ?? '',
          payment_status:   rec.payment_status   ?? 'paid',
          expired_on:       tsToInput(rec.expired_on),
          amount:           rec.amount != null   ? String(rec.amount) : '',
          currency:         rec.currency         ?? 'GHS',
          permit_id:        rec.permit_id        ?? '',
          permit_number:    rec.permit_number    ?? '',
          reference_number: rec.reference_number ?? '',
          notes:            rec.notes            ?? '',
        })
        setLinks({ reissue_of: rec.reissue_of ?? null, replaced_by: rec.replaced_by ?? null })
        setUrls({
          invoice_url: rec.invoice_url ?? '',
          receipt_url: rec.receipt_url ?? '',
        })
      })
      .catch(() => setError('Failed to load record.'))
      .finally(() => setInitialLoading(false))
  }, [fileNumber, recordId, isEditing])

  function handleChange(e) {
    const { name, value } = e.target
    setFormData((p) => ({
      ...p,
      [name]: value,
      // Choosing Expired fills in today as the expiry date; it can be changed.
      ...(name === 'payment_status' && value === 'expired' && !p.expired_on
        ? { expired_on: new Date().toISOString().slice(0, 10) } : {}),
    }))
  }

  function handlePermitChange(e) {
    const permitId = e.target.value
    const permit = permits.find((row) => row.id === permitId)
    setFormData((p) => ({
      ...p,
      permit_id: permitId,
      permit_number: permit?.permit_number ?? '',
    }))
  }

  function validate() {
    if (!formData.date)         return 'Date is required.'
    if (!formData.payment_type) return 'Payment Type is required.'
    if (formData.payment_type === 'Other' && !formData.payment_type_other.trim()) return 'Type in what the payment is for.'
    if (!formData.amount || isNaN(Number(formData.amount)) || Number(formData.amount) <= 0)
      return 'A valid Amount is required.'
    if (formData.payment_status === 'expired') {
      if (!formData.expired_on) return 'Enter the date the invoice expired.'
      if (formData.expired_on < formData.date) return 'The expiry date cannot be before the invoice date.'
    }
    return null
  }

  async function uploadAttachments(id) {
    const slots = [
      { key: 'invoice', urlKey: 'invoice_url' },
      { key: 'receipt', urlKey: 'receipt_url' },
    ]
    const updates = {}
    for (const { key, urlKey } of slots) {
      const file = files[key]
      if (file) {
        setUploadingSlot(key)
        const ext  = file.name.split('.').pop()
        const path = `facilities/${facilityDocId(fileNumber)}/finance/${id}/${key}.${ext}`
        updates[urlKey] = await uploadFile(file, path)
      } else if (urls[urlKey] === '') {
        updates[urlKey] = ''
      }
    }
    setUploadingSlot(null)
    if (Object.keys(updates).length > 0) {
      await updateSubRecord(fileNumber, 'finance', id, updates, user.uid)
    }
  }

  async function handleSubmit(e) {
    e.preventDefault()
    const err = validate()
    if (err) { setError(err); window.scrollTo({ top: 0, behavior: 'smooth' }); return }

    setSubmitting(true)
    setError('')

    const payload = {
      date:             inputToTs(formData.date),
      payment_type:     formData.payment_type,
      payment_type_other: formData.payment_type === 'Other' ? formData.payment_type_other.trim() : '',
      payment_status:   formData.payment_status,
      expired_on:       formData.payment_status === 'expired' ? inputToTs(formData.expired_on) : null,
      amount:           Number(formData.amount),
      currency:         formData.currency,
      permit_id:        formData.permit_id || '',
      permit_number:    formData.permit_number || '',
      reference_number: formData.reference_number.trim(),
      notes:            formData.notes.trim(),
    }

    try {
      let savedId = recordId
      if (isEditing) {
        await updateSubRecord(fileNumber, 'finance', recordId, payload, user.uid)
        await uploadAttachments(recordId)
      } else {
        const newId = await createSubRecord(fileNumber, 'finance', {
          ...payload,
          ...(reissueSource ? { reissue_of: reissueSource.id } : {}),
        }, user.uid)
        savedId = newId
        await uploadAttachments(newId)
        if (reissueSource) {
          // The old invoice expires (if not already) the day the new one is issued.
          await updateSubRecord(fileNumber, 'finance', reissueSource.id, {
            replaced_by: newId,
            ...((reissueSource.payment_status ?? 'paid') !== 'expired'
              ? { payment_status: 'expired', expired_on: payload.date } : {}),
          }, user.uid)
        }
      }
      if (location.state?.fromWorkflow && location.state?.permitId) {
        await linkPermitWorkflowRecord({
          fileNumber,
          permitId: location.state.permitId,
          category: 'finance',
          recordId: savedId,
          uid: user.uid,
        })
      }
      navigate(facilityPath(fileNumber), { state: { tab: 'finance' } })
    } catch (err) {
      setError(`Failed to save: ${err.message}`)
      setSubmitting(false)
      setUploadingSlot(null)
    }
  }

  if (initialLoading) return <Spinner size={40} />

  return (
    <div className="page">
      <button className="btn btn--ghost btn--sm btn--back" onClick={() => navigate(facilityPath(fileNumber), { state: { tab: 'finance' } })}>
        <ArrowLeft size={14} /> Back to Facility
      </button>

      <div className="page-header" style={{ marginTop: 12 }}>
        <div className="page-title">{isEditing ? 'Edit Finance Record' : reissueOf ? 'Reissue Invoice' : 'New Finance Record'}</div>
        <div className="page-subtitle">File Number: <span className="file-num">{fileNumber}</span></div>
        {reissueSource && (
          <div className="finance-link-note">
            Reissuing the {paymentTypeLabel(reissueSource) || 'invoice'} of {reissueSource.currency ?? 'GHS'} {Number(reissueSource.amount ?? 0).toLocaleString('en-GH')}
            {' '}dated {reissueSource.date?.toDate?.().toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) ?? '—'}.
            {' '}When you save, that invoice is marked <strong>Expired</strong> on this new invoice&apos;s date (unless it already is).
            {' '}The amount below is copied from it; change it if the new invoice is for a different amount. The old invoice keeps its own amount.
          </div>
        )}
        {isEditing && links.reissue_of && <div className="finance-link-note">This invoice is a reissue of an earlier, expired invoice.</div>}
        {isEditing && links.replaced_by && <div className="finance-link-note">This invoice expired and was reissued.</div>}
      </div>

      <form onSubmit={handleSubmit}>
        {!isOnline && (
          <div className="offline-banner">
            <WifiOff size={15} style={{ flexShrink: 0 }} />
            You&apos;re offline — your submission will be saved locally and synced automatically when you reconnect.
          </div>
        )}

        {error && (
          <div className="login-error" style={{ marginBottom: 16 }}>
            <AlertCircle size={15} style={{ flexShrink: 0 }} />
            {error}
          </div>
        )}

        <div className="form-card">
          <div className="form-section">
            <div className="form-section-title">Payment Details</div>

            <div className="form-row">
              <div className="form-group">
                <label>Date <span style={{ color: '#ef4444' }}>*</span></label>
                <input className="input" type="date" name="date" value={formData.date} onChange={handleChange} />
              </div>
              <div className="form-group">
                <label>Payment Type <span style={{ color: '#ef4444' }}>*</span></label>
                <select className="select" name="payment_type" value={formData.payment_type} onChange={handleChange}>
                  <option value="">Select type…</option>
                  {PAYMENT_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
                </select>
              </div>
              {formData.payment_type === 'Other' && (
                <div className="form-group">
                  <label>Specify payment type <span style={{ color: '#ef4444' }}>*</span></label>
                  <input className="input" name="payment_type_other" value={formData.payment_type_other}
                    onChange={handleChange} placeholder="e.g. Gold Board application fee" />
                </div>
              )}
            </div>

            <div className="form-row">
              <div className="form-group">
                <label>Payment Status</label>
                <select className="select" name="payment_status" value={formData.payment_status} onChange={handleChange}>
                  {PAYMENT_STATUSES.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                </select>
              </div>
              {formData.payment_status === 'expired' && (
                <div className="form-group">
                  <label>Expired On</label>
                  <input className="input" type="date" name="expired_on" value={formData.expired_on} onChange={handleChange} />
                </div>
              )}
              <div className="form-group">
                <label>Linked Permit</label>
                <select className="select" value={formData.permit_id} onChange={handlePermitChange} disabled={permitsLoading}>
                  <option value="">
                    {permitsLoading
                      ? 'Loading permits…'
                      : permits.length
                        ? 'Select permit…'
                        : 'No permits available'}
                  </option>
                  {permits.map((permit) => (
                    <option key={permit.id} value={permit.id}>
                      {permit.permit_number}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="form-row">
              <div className="form-group">
                <label>Amount <span style={{ color: '#ef4444' }}>*</span></label>
                <input
                  className="input"
                  type="number"
                  min="0"
                  step="0.01"
                  name="amount"
                  value={formData.amount}
                  onChange={handleChange}
                  placeholder="0.00"
                />
              </div>
              <div className="form-group">
                <label>Currency</label>
                <select className="select" name="currency" value={formData.currency} onChange={handleChange}>
                  <option value="GHS">GHS</option>
                  <option value="USD">USD</option>
                </select>
              </div>
            </div>

            <div className="form-group">
              <label>Reference Number</label>
              <input
                className="input"
                name="reference_number"
                value={formData.reference_number}
                onChange={handleChange}
                placeholder="Receipt or transaction reference"
              />
            </div>

            <div className="form-group">
              <label>Notes</label>
              <textarea
                className="input textarea"
                name="notes"
                value={formData.notes}
                onChange={handleChange}
                rows={3}
                placeholder="Any additional notes…"
              />
            </div>
          </div>

          <div className="form-section" style={{ borderTop: '1px solid #f3f4f6', marginTop: 8, paddingTop: 20 }}>
            <div className="form-section-title">Attachments</div>
            <div className="attachment-grid">
              <FileAttachmentField
                label="Invoice"
                existingUrl={urls.invoice_url}
                selectedFile={files.invoice}
                uploading={uploadingSlot === 'invoice'}
                onSelect={(f) => setFiles((p) => ({ ...p, invoice: f }))}
                onRemove={() => { setFiles((p) => ({ ...p, invoice: null })); setUrls((p) => ({ ...p, invoice_url: '' })) }}
              />
              <FileAttachmentField
                label="Receipt"
                existingUrl={urls.receipt_url}
                selectedFile={files.receipt}
                uploading={uploadingSlot === 'receipt'}
                onSelect={(f) => setFiles((p) => ({ ...p, receipt: f }))}
                onRemove={() => { setFiles((p) => ({ ...p, receipt: null })); setUrls((p) => ({ ...p, receipt_url: '' })) }}
              />
            </div>
          </div>
        </div>

        <div className="form-actions">
          <button type="button" className="btn btn--ghost" onClick={() => navigate(facilityPath(fileNumber), { state: { tab: 'finance' } })} disabled={submitting}>
            Cancel
          </button>
          <button type="submit" className="btn btn--primary" disabled={submitting}>
            {submitting
              ? <><Loader size={15} style={{ animation: 'spin 1s linear infinite' }} /> {uploadingSlot ? 'Uploading…' : 'Saving…'}</>
              : <><Save size={15} /> {isEditing ? 'Save Changes' : 'Add Record'}</>
            }
          </button>
        </div>
      </form>
    </div>
  )
}

import { Clock, CheckCircle, Ban } from 'lucide-react'

const META = {
  pending:   { label: 'Awaiting signatures', bg: '#fef9c3', color: '#854d0e', icon: Clock },
  approved:  { label: 'Approved',            bg: '#dcfce7', color: '#166534', icon: CheckCircle },
  cancelled: { label: 'Cancelled',           bg: '#f3f4f6', color: '#6b7280', icon: Ban },
}

export default function TrcStatusBadge({ approval }) {
  const meta = META[approval.status] ?? META.pending
  const Icon = meta.icon
  return (
    <span className="record-badge" style={{ background: meta.bg, color: meta.color }}>
      <Icon size={11} /> {meta.label}
    </span>
  )
}

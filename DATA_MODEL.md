# Firestore Data Model — EPA Permit Management System
# Konongo Area Office

---

## Top-level Collections

```
epa-kon-pms (Firestore)
│
├── counters/
├── staff/
└── facilities/
```

---

## `counters` collection

Legacy collection from the former file-number generator. New facility records now use manually entered file numbers.

| Doc ID | Fields |
|--------|--------|
| `CU`   | `last_count: number`, `sector_name: "Manufacturing"` |
| `CI`   | `last_count: number`, `sector_name: "Infrastructure"` |
| `CH`   | `last_count: number`, `sector_name: "Health"` |
| `CT`   | `last_count: number`, `sector_name: "Hospitality"` |
| `CE`   | `last_count: number`, `sector_name: "Energy"` |
| `PP`   | `last_count: number`, `sector_name: "Agrochemical & Pesticide"` |
| `CA`   | `last_count: number`, `sector_name: "Agriculture"` |
| `CM`   | `last_count: number`, `sector_name: "Mining"` |

File numbers are entered manually and are not derived from the sector.

---

## `staff` collection

**Document ID = Firebase Auth UID** (not staff_id). This enables efficient security rule lookups via `request.auth.uid`.

```
staff/{uid}
  uid           string   — Firebase Auth UID (same as doc ID)
  staff_id      string   — Human-readable ID, e.g. "STF001"
  name          string
  email         string   — Must match Firebase Auth email
  role          string   — "admin" | "finance" | "officer"
  designation   string   — Job title
  phone         string
```

**Role capabilities:**
- `admin` — full access; manages staff, permits, facilities
- `finance` — manages finance records; views everything
- `officer` — field work: screenings, monitoring, enforcement; views everything

---

## `facilities` collection

**Document ID = file_number**.

```
facilities/{file_number}
  file_number         string   — Same as doc ID
  name                string   — Name of Undertaking
  sector              string   — e.g. "Infrastructure"
  sector_prefix       string   — e.g. "CI"
  type_of_undertaking string
  fee_capacities      map      — optional; capacities an officer saved on the Finance tab, e.g. { floor_area: 150, rooms: 20 }; win over screening/site-verification figures
  impact_scale        string   — optional; 'Large'|'Medium'|'Small'|'Minor'|'Micro', as assigned at screening. Set on the Finance tab; used for Act 1080 lines priced by scale (Small when empty)
  sub_sector          string   — optional; 'gold_board' (Gold board applications, under Infrastructure) or 'none'. When empty, the app reads it from type_of_undertaking (src/utils/subSectors.js)
  file_location       map      — optional; where the paper file is (File Register). Set only by Area Head/Admin/I.T. See "File Register" below
  fee_activities      string[] — optional; Act 1080 activities to price (FEE_RULES ids, e.g. ["hotel","restaurant"], or any fee-table line as "line:L0425"). Set on the Finance tab; when absent they are read from type_of_undertaking
  location            string
  district            string   — e.g. "KON", "KMA", "EJI", "OBU"
  region              string   — Hardcoded "Ashanti"
  coordinates         { lat: number, lng: number } | null
  email               string
  entity_tin          string
  contact_person      string
  designation         string
  address             string
  phone               string
  created_at          timestamp
  created_by          string   — staff uid
  updated_at          timestamp
```

### Subcollections

#### `facilities/{file_number}/permits/{id}`
```
  permit_number   string    — Typed manually, e.g. "EPA/ASH/KON/EA1/CI266/25/00266"
  issue_date      timestamp
  effective_date  timestamp
  expiry_date     timestamp
  issue_location  string
  notes           string
  created_at      timestamp
  created_by      string    — staff uid
```

#### `facilities/{file_number}/permit_workflows/{permit_id}`
One workflow case per permit. The document ID is the related permit document ID.

```
  facility_id      string
  facility_name    string
  permit_id        string
  permit_number    string
  current_step     number    — 0..10
  status           string    — "not_started" | "in_progress" | "complete"
  steps            map       — keyed by workflow step number
  linked_records   map       — finance/screening/site_verifications/monitoring record IDs
  created_at       timestamp
  created_by       string
  updated_at       timestamp
  updated_by       string
```

#### `facilities/{file_number}/finance/{id}`
```
  amount          number
  currency        string    — "GHS" | "USD"
  date            timestamp
  payment_type    string
  payment_status  string    — 'paid' | 'unpaid' | 'expired' (missing = paid)
  expired_on      timestamp — when an unpaid invoice was voided (status 'expired')
  replaced_by     string    — id of the invoice that reissued this expired one
  reissue_of      string    — on a reissued invoice: id of the expired one
  reference_number string
  notes           string
  created_at      timestamp
  created_by      string
```
Expired invoices count as neither paid nor owed (`src/utils/financeStatus.js`);
a report ending before `expired_on` still sees the invoice as unpaid.

#### `facilities/{file_number}/screenings/{id}`

Also holds screenings recorded on a field report once that report is linked
(`from_field_report_id`; the report keeps `screening_ref: { file_number, id }`
and `screening: null`). Unlinked field reports keep their screening inline.
```
  date            timestamp
  officer_id      string    — staff uid
  officer_name    string
  coordinates     { lat: number, lng: number } | null
  photos          string[]  — Firebase Storage URLs
  notes           string
  created_at      timestamp
```

#### `facilities/{file_number}/site_verifications/{id}`
```
  date              timestamp
  officer_id        string
  officer_name      string
  coordinates       { lat: number, lng: number } | null
  linked_permit_id  string    — Permit doc ID being renewed
  photos            string[]
  notes             string
  created_at        timestamp
```

#### `facilities/{file_number}/monitoring/{id}`
```
  date        timestamp
  officer_id  string
  officer_name string
  checklist   object    — Sector-specific fields (see Phase 5)
  photos      string[]
  notes       string
  created_at  timestamp
```

#### `facilities/{file_number}/enforcement/{id}` (legacy: no longer written)

Since 2026-12-14 an enforcement visit is **one document in `field_reports`**
(`report_type: 'enforcement'`, `assigned_file_number` = the facility). The facility
Enforcement tab and form read and write that document; existing sub-records were
moved by `scripts/reconcileFieldVisits.cjs`. Moved/merged reports carry
`enforcement_source_id` (old sub-record id) and `moved_from_facility_enforcement`
or `merged_facility_enforcement_at`. Any sub-record that still appears is shown
and editable in place (`legacy: true`). Old fields:
```
  date            timestamp
  coordinates     { lat: number, lng: number } | null
  location        string
  action_taken    string   — "notice" (Enforcement Notice Served)|"one_week_notice"|"closure_notice"|"closed_down"; legacy "warning"|"fine"|"closure"|"other"
  contact_person  string
  photos          string[]
  notes           string
  follow_up_date  timestamp | null
  officer_id      string
  officer_name    string
  created_at      timestamp
```

---

## Sectors & File Number Prefixes

| Sector                    | Prefix |
|---------------------------|--------|
| Manufacturing             | CU     |
| Infrastructure            | CI     |
| Health                    | CH     |
| Hospitality               | CT     |
| Energy                    | CE     |
| Agrochemical & Pesticide  | PP     |
| Agriculture               | CA     |
| Mining                    | CM     |

---

## Districts (placeholders — real codes to be provided)

| Code | District        |
|------|-----------------|
| KON  | Konongo         |
| KMA  | Kumasi Metro    |
| EJI  | Ejisu           |
| OBU  | Obuasi          |

---

### `trc_approvals/{id}` (top-level)
Internal EIA Technical Committee (TRC) approval sheet. Signed with the officers' saved e-signatures (`staff.signature_url`); nobody draws a new one.

```
  facility_file_number  string|null — set when the facility is in the app (shows in its Documents tab); null for a typed-in facility
  facility_name         string
  proponent             string
  address               string
  location              string
  undertaking           string
  meeting_date          string      — 'YYYY-MM-DD' printed as DATE; blank → completed_at
  mode                  string      — 'bulk' (Approve all by a manager or the officer in charge) | 'individual' (each officer signs)
  officer_in_charge_uid string|null
  officer_in_charge_name string
  signatories           array       — [{ uid, name, rank }] in committee order, fixed at creation
  signatory_uids        string[]
  signatures            map         — { [uid]: { signed_at, signature_url, via: 'self'|'bulk', applied_by_uid, applied_by_name } }
  status                string      — 'pending' | 'approved' | 'cancelled'
  completed_at          timestamp   — when the last signature went on
  created_by / created_by_name / created_at / updated_at
```
Notifications: `trc_signature_request` (each signatory, individual mode, and "Remind unsigned"), `trc_bulk_request` (officer in charge, bulk mode), `trc_approved` (creator + officer in charge), all with `metadata.trcApprovalId`.

#### `staff.extra_roles` (string[], optional)
Roles whose access a staff member gets on top of `role`, e.g. `['admin', 'it']`. `role` stays their rank (profile, TRC sheets). Set by an admin on the Staff form ("Additional roles"); staff cannot change their own (firestore.rules). The app's `role` in AuthContext becomes the highest-access role held (director > admin > rank) and `isIT` is true when `it` is held.

---

### `backups/{id}` (top-level, written by Cloud Functions only)
Summary of one database snapshot. `id` is the ISO time with `:`/`.` → `-`.
```
  file_path    string     — Storage path, backups/firestore/<id>.json.gz
  created_at   timestamp
  doc_count    number
  size_bytes   number     — gzipped size
  counts       map        — docs per collection path, e.g. { facilities: 668, "facilities/permits": 712 }
  trigger      string     — 'scheduled' | 'manual'
  by_uid / by_name        — who pressed "Back up now" (manual only)
  duration_ms  number
```

### `deleted_records/{id}` (top-level, written by Cloud Functions only)
Recycle bin: a copy of every deleted document, kept 90 days.
```
  path            string     — where it lived, e.g. facilities/CI42/permits/abc
  collection      string     — last collection in the path
  parent_path     string|null
  label           string     — name / facility_name / permit_number…
  data            map        — the document as it was
  deleted_at      timestamp
  deleted_by_uid  string|null
  deleted_by_name string
  deleted_via     string     — 'user' | 'service_account' | 'unknown'
```

---

## File Register (physical file locator)

Where each paper file is. Admin records every move; nothing is recorded by the officers themselves.

### `facilities.file_location` (map, optional; absent = not recorded yet)
```
  kind        string     — 'shelf' | 'staff' | 'desk' (admin desk) | 'missing'
  unit        string     — storage unit code, e.g. 'S2'           (kind 'shelf')
  level       number|'C' — shelf/drawer number from the top, or 'C' = cupboard below
  spot        string     — 'L' | 'M' | 'R' pile, or '' (shelf units only)
  staff_uid / staff_name — who has it                              (kind 'staff')
  note        string
  since       timestamp  — when it moved here (overdue = with staff > 14 days)
  by_uid / by_name       — who recorded the move
  last_shelf  map|null   — { unit, level, spot } where it was last put away ("Back to its shelf")
```

### `storage_units/{code}` (top-level)
One per shelf unit or drawer cabinet; code is the sticker on it (S1…, D1…).
```
  code      string   — doc ID
  name      string   — e.g. "Wooden shelf"
  room      string   — e.g. "Room 2", "Corridor", "Admin / Reception"
  type      string   — 'shelf' | 'drawers'
  order     number   — list order
  cupboard  string|null — what the locked cupboard below holds: 'bulky' | 'admin' | 'forms' | 'facility' | 'spare'; null = none
  levels    array    — [{ n, purpose: 'facility'|'admin'|'forms'|'bulky'|'spare', sectors: ['CI', …] }]
  updated_at / updated_by
```

### `file_movements/{id}` (top-level, append-only)
```
  file_number   string   — re-pointed when a facility's file number is renamed
  file_name     string
  from / to     map|null — { kind, unit, level, spot } or { kind: 'staff', staff_uid, staff_name } or { kind }
  note          string
  at            timestamp
  by_uid / by_name
```


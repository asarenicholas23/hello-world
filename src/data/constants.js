// ── Role system ────────────────────────────────────────
// The single source of truth for role display labels — every place in the
// app that shows a role name must read from ROLE_LABEL (below), not
// hardcode or derive its own wording.
export const ROLES = [
  { value: 'director',          label: 'Area Head',                   level: 1 },
  { value: 'admin',             label: 'Administrator',               level: 2 },
  { value: 'senior_officer',    label: 'Senior Programme Officer',    level: 3 },
  { value: 'officer',           label: 'Programme Officer',           level: 4 },
  { value: 'assistant_officer', label: 'Assistant Programme Officer', level: 5 },
  { value: 'junior_officer',    label: 'Programme Assistant',         level: 6 },
  { value: 'finance',           label: 'Finance Officer',             level: null },
  { value: 'it',                label: 'Assistant Programme Officer / I.T', level: null },
]

export const ROLE_LEVEL = Object.fromEntries(ROLES.map((r) => [r.value, r.level]))
export const ROLE_LABEL = Object.fromEntries(ROLES.map((r) => [r.value, r.label]))

// Roles that do field work (enforcement, screening, monitoring, etc.)
export const FIELD_ROLES = new Set(['senior_officer', 'officer', 'assistant_officer', 'junior_officer'])

// Roles with administrative / oversight access
export const ADMIN_ROLES = new Set(['director', 'admin'])

// Roles that should see the full admin-style dashboard and navigation.
export const ADMIN_VIEW_ROLES = new Set(['director', 'admin', 'senior_officer', 'officer'])

// True if a staff member has ADMIN_VIEW_ROLES-equivalent edit/view rights —
// either because their role grants it, or because they've been separately
// given `data_access` on their staff doc without changing their role. This
// is intentionally weaker than ADMIN_ROLES: it does not grant deletes, staff
// management, or workflow approvals.
export function hasFullDataAccess(role, dataAccess) {
  return ADMIN_VIEW_ROLES.has(role) || Boolean(dataAccess)
}

// Roles that should see the full office-wide KPI breakdown on the dashboard.
export const OFFICE_OVERVIEW_ROLES = new Set([
  'director',
  'admin',
  'senior_officer',
  'officer',
  'assistant_officer',
  'junior_officer',
  'finance',
])

// ── Attendance / Geofence ──────────────────────────────────
// Konongo Area Office coordinates.
export const OFFICE_LOCATION = {
  lat: 6.642988439057645,
  lng: -1.2055787708256163,
  radiusMeters: 150,
}

// Expected office hours, used only to flag "late" in attendance reports.
// Purely informational — does not block clock-in/out.
export const OFFICE_HOURS = {
  start: '08:00',
  end: '17:00',
  graceMinutes: 15,
}

export const SECTORS = [
  { prefix: 'CU', name: 'Manufacturing' },
  { prefix: 'CI', name: 'Infrastructure' },
  { prefix: 'CH', name: 'Health' },
  { prefix: 'CT', name: 'Hospitality' },
  { prefix: 'CE', name: 'Energy' },
  { prefix: 'PP', name: 'Agrochemical & Pesticide' },
  { prefix: 'CA', name: 'Agriculture' },
  { prefix: 'CM', name: 'Mining' },
]

export const DISTRICTS = [
  { code: 'AAC', name: 'Asante Akim Central' },
  { code: 'AAS', name: 'Asante Akim South' },
  { code: 'AAN', name: 'Asante Akim North' },
  { code: 'SKW', name: 'Sekyere Kumawu' },
  { code: 'SAP', name: 'Sekyere Afram Plains' },
  { code: 'BF', name: 'Bosome Freho' },
]

export const REGION = 'Ashanti'

export const PAYMENT_TYPES = [
  'Processing Fee',
  'Permit Fee',
  'Penalty',
  'Other',
]

/** Payment type for display: "Other" shows what was typed in its box. */
export function paymentTypeLabel(record) {
  const type = record?.payment_type ?? ''
  const other = (record?.payment_type_other ?? '').trim()
  return type === 'Other' && other ? `Other: ${other}` : type
}

// Enforcement actions. Forms offer only the current ones; `legacy` values are
// kept so older records still show a label (and can be filtered on), but
// aren't offered for new entries. 'notice' was "Notice to Comply".
export const ENFORCEMENT_ACTIONS = [
  { value: 'notice',          label: 'Enforcement Notice Served' },
  { value: 'one_week_notice', label: 'One Week Notice Served' },
  { value: 'closure_notice',  label: 'Closure Notice Served' },
  { value: 'closed_down',     label: 'Closed Down' },
  { value: 'warning',         label: 'Warning',       legacy: true },
  { value: 'fine',            label: 'Fine',          legacy: true },
  { value: 'closure',         label: 'Closure Order', legacy: true },
  { value: 'other',           label: 'Other',         legacy: true },
]

/** Options for a form: current actions, plus the record's own legacy value if it has one. */
export function enforcementActionOptions(currentValue) {
  return ENFORCEMENT_ACTIONS.filter((a) => !a.legacy || a.value === currentValue)
}

export const COMPLIANCE_STATUS = [
  { value: 'compliant',     label: 'Compliant' },
  { value: 'partial',       label: 'Partially Compliant' },
  { value: 'non_compliant', label: 'Non-Compliant' },
]

export const MONITORING_CHECKLIST = {
  CU: [
    { key: 'effluent_treatment', label: 'Effluent Treatment System Operational' },
    { key: 'waste_management',   label: 'Solid Waste Managed Appropriately' },
    { key: 'air_emissions',      label: 'Air Emissions Within Limits' },
    { key: 'noise_control',      label: 'Noise Control Measures in Place' },
    { key: 'chemical_storage',   label: 'Chemicals Stored Safely' },
    { key: 'spill_prevention',   label: 'Spill Prevention Measures Present' },
  ],
  CI: [
    { key: 'dust_control',    label: 'Dust Suppression Measures Active' },
    { key: 'noise_control',   label: 'Noise Barriers / Control Measures' },
    { key: 'waste_disposal',  label: 'Construction Waste Disposed Properly' },
    { key: 'water_quality',   label: 'No Water Body Contamination' },
    { key: 'erosion_control', label: 'Erosion and Sediment Controls' },
  ],
  CH: [
    { key: 'medical_waste',      label: 'Medical Waste Segregated and Disposed' },
    { key: 'sharps_disposal',    label: 'Sharps Disposal Containers in Use' },
    { key: 'chemical_handling',  label: 'Chemicals Labelled and Secured' },
    { key: 'effluent_treatment', label: 'Effluent Treatment Functioning' },
    { key: 'sanitation',         label: 'Adequate Sanitation Facilities' },
  ],
  CT: [
    { key: 'waste_management', label: 'Food / Solid Waste Managed' },
    { key: 'water_treatment',  label: 'Water Treatment / Pool Chemicals Safe' },
    { key: 'grease_trap',      label: 'Grease Trap Installed and Maintained' },
    { key: 'noise_control',    label: 'Noise Within Permitted Hours' },
    { key: 'sanitation',       label: 'Sanitation Facilities Adequate' },
  ],
  CE: [
    { key: 'emissions',        label: 'Emissions Within Permitted Limits' },
    { key: 'spill_control',    label: 'Oil / Fuel Spill Control in Place' },
    { key: 'waste_disposal',   label: 'Hazardous Waste Disposed Correctly' },
    { key: 'safety_systems',   label: 'Safety and Shutdown Systems Functional' },
    { key: 'transformer_oil',  label: 'Transformer Oil Leak Prevention' },
  ],
  PP: [
    { key: 'chemical_storage', label: 'Chemicals Stored in Approved Facilities' },
    { key: 'labelling',        label: 'All Containers Labelled Correctly' },
    { key: 'disposal',         label: 'Empty Container Disposal Procedure Followed' },
    { key: 'ppe',              label: 'Workers Using Appropriate PPE' },
    { key: 'spill_kit',        label: 'Spill Response Kit Available' },
  ],
  CA: [
    { key: 'pesticide_use',    label: 'Approved Pesticides Only' },
    { key: 'buffer_zones',     label: 'Buffer Zones Maintained' },
    { key: 'water_management', label: 'Irrigation / Water Management Adequate' },
    { key: 'soil_erosion',     label: 'Soil Erosion Prevention Measures' },
    { key: 'waste_disposal',   label: 'Farm Waste Properly Disposed' },
  ],
  CM: [
    { key: 'tailings',            label: 'Tailings Facility Properly Managed' },
    { key: 'dust_suppression',    label: 'Dust Suppression Active' },
    { key: 'effluent_treatment',  label: 'Mine Water Treatment Operational' },
    { key: 'reclamation',         label: 'Reclamation Plan Being Implemented' },
    { key: 'cyanide_management',  label: 'Cyanide / Chemicals Managed Safely' },
    { key: 'noise_control',       label: 'Blasting Noise Within Limits' },
  ],
}

// Color per sector prefix — used in cards and badges
export const SECTOR_COLORS = {
  CU: { bg: '#eff6ff', text: '#1d4ed8' },
  CI: { bg: '#f5f3ff', text: '#7c3aed' },
  CH: { bg: '#fdf4ff', text: '#a21caf' },
  CT: { bg: '#fff7ed', text: '#c2410c' },
  CE: { bg: '#fefce8', text: '#a16207' },
  PP: { bg: '#f0fdf4', text: '#15803d' },
  CA: { bg: '#ecfdf5', text: '#065f46' },
  CM: { bg: '#fdf2f8', text: '#be185d' },
}

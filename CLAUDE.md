# EPA Permit Management System — CLAUDE.md
# Konongo Area Office, Ghana EPA

This file gives future Claude sessions full context on this project.

---

## What this is

A mobile + desktop app for Ghana EPA's Konongo Area Office. Field officers use it on iOS/Android phones; admin and finance staff use it on desktop.

- **Web app**: React + Vite (this repo) — wraps with Capacitor for iOS/Android
- **Same codebase** runs on web (desktop) and mobile
- **Firebase backend**: Firestore (database), Auth (email+password), Storage (photos)

---

## Tech Stack

| Layer       | Tech                                              |
|-------------|---------------------------------------------------|
| Frontend    | React 19 + Vite                                  |
| Styling     | Custom CSS (`src/index.css`) — mobile-first       |
| Routing     | react-router-dom v7                               |
| Backend     | Firebase (Firestore + Auth + Storage)             |
| Mobile      | Capacitor (Phase 4) wrapping the Vite build       |
| Icons       | lucide-react                                      |

---

## Firebase Project

- **Project ID**: `epa-kon-pms`
- **Auth**: Email + password
- **Region**: europe-west1 (Belgium) — closest to West Africa

---

## Core Concept: File Numbers

Every facility has a **FILE NUMBER** — the Firestore document ID and the permanent unique key.

**Format**: `{SECTOR_PREFIX}{counter}` — no zero-padding.  
Examples: `CI1`, `CI42`, `CI266`, `CU1547`

Generated via **Firestore transaction** (Phase 2) that atomically increments the sector counter.

**PERMIT NUMBER** is different — it's a manually-typed string like `EPA/ASH/KON/EA1/CI266/25/00266`. The app stores it as a string, never parses it.

---

## Sectors & Prefixes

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

## User Roles

| Role    | Can do                                                                 |
|---------|------------------------------------------------------------------------|
| admin   | Everything: facilities, permits, finance, staff management             |
| finance | Finance records + view all                                             |
| officer | Field work: screenings, monitoring, enforcement, site verifications + view all |

Staff docs live in the `staff` Firestore collection, **keyed by Firebase Auth UID**.  
After login, the app fetches `staff/{uid}` to get the role.

---

## Firestore Data Model (summary)

See `DATA_MODEL.md` for full field lists.

```
counters/{CU,CI,CH,CT,CE,PP,CA,CM}   ← legacy sector counters
staff/{uid}                           ← staff profiles (uid = Firebase Auth UID)
facilities/{file_number}              ← facility profiles
  /permits/{id}
  /finance/{id}                       ← payment_status: 'paid'|'unpaid'
  /screenings/{id}
  /site_verifications/{id}
  /monitoring/{id}
  /enforcement/{id}                    ← legacy; enforcement visits are field_reports
complaints/{id}                       ← top-level, not facility-scoped
environmental_education/{id}          ← top-level, not facility-scoped
field_reports/{id}                    ← for unregistered facilities
```

---

## Hardcoded Values

- **Region**: always "Ashanti"
- **Districts** (placeholders — real codes TBD): KON (Konongo), KMA (Kumasi Metro), EJI (Ejisu), OBU (Obuasi)

---

## Test Accounts (seeded via `scripts/seed.cjs`)

| Role    | Email                   | Password      | Staff ID |
|---------|-------------------------|---------------|----------|
| admin   | admin@epa-ashanti.gh    | Admin@1234    | STF001   |
| finance | finance@epa-ashanti.gh  | Finance@1234  | STF002   |
| officer | officer@epa-ashanti.gh  | Officer@1234  | STF003   |

---

## Phase Plan

| Phase | Description                          | Status     |
|-------|--------------------------------------|------------|
| 1     | Foundation & Auth                    | ✅ Complete |
| 2     | Facility (Entity) Profiles           | ✅ Complete |
| 3     | Offline Support                      | ✅ Complete |
| 4     | Camera + GPS via Capacitor           | ✅ Complete |
| 5     | Sub-records (Permits, Finance, etc.) | ✅ Complete |
| 6     | Filters, Search, Dashboard           | ✅ Complete |
| 7     | Data Migration from Google Drive     | ✅ Complete |
| 8     | Desktop Polish                       | ✅ Complete |
| 9     | Staff Testing & Bug Fixes            | 🔜 Next     |

---

## Key Source Files

| File                          | Purpose                                  |
|-------------------------------|------------------------------------------|
| `src/firebase/config.js`      | Firebase init (reads from `.env`)        |
| `src/context/AuthContext.jsx` | Auth state + staff doc + role            |
| `src/components/Layout.jsx`   | App shell: sidebar + topbar + outlet     |
| `src/pages/Login.jsx`         | Email/password login screen              |
| `src/pages/Home.jsx`          | Role-specific home/dashboard             |
| `src/App.jsx`                 | Route definitions                        |
| `scripts/seed.cjs`            | Seeds test staff + counters (Admin SDK)  |
| `src/pages/FeeCalculatorPage.jsx` | Act 1080 fee calculator (own sidebar tab, route `/fee-calculator`) |
| `src/utils/feeCalc.js`        | Pure fee logic: bands, per-unit rates, US$ conversion, penalty |
| `src/data/act1080Fees.json`   | Fee table extracted from Act 1080 (loaded on demand) |
| `~/projects/epa-fee-calculator/docs/act1080-fee-table.xlsx` | Source workbook for the fee table (built there, JSON copied here) |
| `src/utils/revenueForecast.js` | Fee estimates per facility + revenue forecast (renewals, backlog, unpaid, new) |
| `src/utils/capacity.js`       | Reads rooms/beds/bags/tank litres etc. from screenings and site verifications |
| `src/components/ActFinancePanel.jsx` | "Possible finance from Act 1080" (collapsed) on the facility Finance tab |
| `src/firebase/trcApprovals.js` | TRC (EIA Technical Committee) approval sheets: create, sign, approve all, notify |
| `src/pages/TrcApproval*.jsx`  | TRC Approvals list (`/trc-approvals`), form, and sheet/sign page |
| `src/components/tabs/DocumentsTab.jsx` | Facility Documents tab (TRC approval sheets for now) |
| `functions/chatbot.js`        | Osei assistant: tool-calling over the records via OpenRouter |
| `functions/backup/`           | Nightly backups, recycle bin, restore callables |
| `src/pages/FileRegisterPage.jsx` | File Register: where each paper file is (`src/firebase/fileLocations.js`, `src/utils/fileLocations.js`) |
| `scripts/restoreBackup.cjs`   | Whole-database restore from a backup file (dry run by default) |
| `firestore.rules`             | Firestore security rules                 |
| `DATA_MODEL.md`               | Full Firestore schema reference          |

---

## Seeding (one-time setup)

```bash
# 1. Download service account key from Firebase Console:
#    Project Settings → Service Accounts → Generate New Private Key
#    Save as scripts/serviceAccountKey.json

# 2. Run the seed
node scripts/seed.cjs
```

---

## Important Conventions

- Staff doc ID = Firebase Auth UID (not staff_id field). Enables O(1) security rule lookups.
- File number generation uses a **Firestore transaction** — requires online. Offline facility creation queues a draft (Phase 3).
- Monitoring checklists are **sector-specific** — different fields per sector prefix.
- Permit numbers are typed manually — never auto-generated or parsed by the app.
- `.env` is gitignored — never commit Firebase credentials.
- `scripts/serviceAccountKey.json` is gitignored — never commit.

---

## Fee Calculator (Act 1080)

- Own sidebar tab for every role, route `/fee-calculator`. Not linked to facilities or finance records.
- Fee table is `src/data/act1080Fees.json`, extracted from the scanned Act 1080 schedule (EPA pages 295–445) and reconciled against the Konongo office extract. To change fees, edit the Excel workbook `docs/act1080-fee-table.xlsx` in `~/projects/epa-fee-calculator` (the single source; the Google Sheet is no longer used), run `npm run fee-table` there, then copy `src/data/act1080Fees.json` here. Do not hand-edit the JSON.
- Calculation rules (confirmed by the office): processing fee and permit fee are separate; per-unit lines are rate × number of units, with the band picked by capacity; non-compliance penalty (late renewal, operating without a permit) is 3 × the permit fee by default; no service charge.
- **Gold Board applications** (gold trading offices, grouped under Infrastructure) are office practice, not in the Act: lines L0650 Tier 1 (2,000 + 10,000) and L0651 Tier 2 (5,000 + 15,000) in the workbook, with blank Act pages and Check = "Office practice". Estimator rules `gold1`/`gold2`: gold trading/buying/GoldBod → Tier 1 unless the record says Tier 2. Sub-sector `gold_board` (`src/utils/subSectors.js`): facility field `sub_sector`, else detected from the same rules; Facilities list has a sub-sector filter; `scripts/moveGoldTradingToGoldBoard.mjs` (dry run; `--write`) moved 34 gold trading facilities to CI + gold_board on 2026-11-27, keeping `previous_sector*` where the sector changed; tagging a facility gold_board with no tier prices it as Tier 1.
- Neither Act 1080 nor L.I. 2504 defines the large/medium/small/minor/micro "impact scale"; the page tells officers to use the scale assigned at screening.
- Full notes: `docs/fee-calculator/README.md`.

---

## TRC Approvals

- Sidebar tab "TRC Approvals" (`/trc-approvals`) for officers, admin and I.T; finance staff are not on the committee. Area Head (`director`), Admin and I.T set up a sheet: facility from the app or typed in, which officers sign, and the mode.
- Modes: **bulk**: a manager, or the officer in charge (who gets notified), presses "Approve all" and every chosen officer's saved e-signature is applied. **individual**: each signatory gets a notification (in-app, push, email) and presses "Sign". Managers can "Approve all" in either mode and "Remind unsigned".
- Signatures come from `staff.signature_url` at the moment of signing; a missing one blocks signing with a message to upload it under My Profile.
- Sheets linked to a facility show in that facility's **Documents** tab (new; more document types go there later). Print uses `src/utils/trcSheet.js`.
- Rules: signatories may write only their own `signatures.{uid}`; status can become `approved` only when every signatory has an entry.

## Field visits: one record each (enforcement + screening)

- **Enforcement visit** = one `field_reports` doc (`report_type: 'enforcement'`, linked by `assigned_file_number`). The facility Enforcement tab (`listFacilityEnforcement`) and `EnforcementForm` (`getEnforcementVisit`) read and write it; the Field Reports page edits the same doc. Linking a report to a file number does not copy it. `getCrossRecords('enforcement')` reads field reports (`listLinkedEnforcementVisits`); so does the assistant.
- **Screening** recorded on a field report lives inside the report (`screening`) only while the report is unlinked. When linked (assign file number, or a screening added to a linked report) `moveReportScreeningToFacility` moves it to `facilities/{file}/screenings` (with `from_field_report_id`) and the report keeps `screening_ref: { file_number, id }`; both pages open the full facility screening form. Not the other way round: the facility form has fields (second officer, signatures, zoning) the field report form lacks.
- Facility `enforcement` sub-records are legacy. `scripts/reconcileFieldVisits.cjs` (dry run by default, `--write`) moved/merged them and the linked-report screenings on 2026-12-14; re-run if any reappear. Leftovers show with `legacy: true` / `from_field_report: true`. Delete from facility screens via `deleteFacilityRecord`.
- Field report form: officers creating an enforcement report see facility info, enforcement (incl. date letter served) and the optional screening only. "Office use: reporting & fees" (date reported, reporting status, fees) shows for admin/finance on walk-ins and when editing an existing report, collapsed for enforcement.
- Renaming a facility's file number also moves its linked field reports.
- **Unlink** (Field Reports card and facility Enforcement tab, full data access): `unlinkFieldReport` clears `assigned_file_number`, brings a moved screening back into the report and deletes the facility invoices synced from the report (`source: 'field_report'`, `source_record_id`); keeps `unlinked_from`. Re-linking to a different file number unlinks first.

## Invoices: expired and reissued

- Finance `payment_status` can be `expired` (not paid, voided): `expired_on`, and `replaced_by` → the reissued invoice, which has `reissue_of`. Finance tab "Expire & reissue" on an unpaid invoice opens a prefilled new invoice; saving marks the old one expired on the new one's date.
- Status logic lives in `src/utils/financeStatus.js` (`paymentStatus(record, asOfMs)`): expired = neither paid nor owed, left out of billed totals; with `asOfMs` (a report's end date) an invoice that expired later counts as unpaid. Analytics, the records list, dashboard stats, Visit Reports, the forecast, Osei and the export script follow it (`revenueForecast.js` and `chatbot.js` check `'expired'` inline because they run in Functions).

## List filters persist

- List pages keep their filters in `sessionStorage` for the browser tab (`src/hooks/useSessionState.js`, keys `filters:<page>:…`), so opening a record and coming back restores them: Field Reports, records lists (`filters:records:<module>`, one set per list), Facilities, Visit Reports, Complaints, Environmental Education, Analytics, Home date range. A link that carries filters in `location.state` (dashboard drill-down) applies them once (`useDrillDown` / `claimDrill`, keyed by `location.key`); Back to that entry restores what was saved. Each page has a "Clear filters" button.

## File Register (physical file locator)

- Page `/file-register` (sidebar, under Facilities) for Area Head, Admin and I.T only (`canManageFiles` in `src/firebase/fileLocations.js`); staff do not record anything, files go out and come back through the admin desk. Everyone sees a file's place on the facility page (`FileLocationBar`); only managers see "Move file".
- `facilities.file_location` (shelf spot / staff member / admin desk / missing) + `file_movements` log; shelves in `storage_units` (S1 Room 2, S2 Room 3, S3 metal + S4 wooden in the corridor, D1/D2 drawer cabinets at reception; cupboards hold bulky files; sectors assigned per shelf, small sectors share). Defaults in `DEFAULT_UNITS` (`src/utils/fileLocations.js`), changed under Storage setup.
- Tabs: Find & move (bulk select; Enter on an exact file number opens Move), With staff (overdue > 14 days, print list, return all), Missing, Stocktake (pick a shelf, type/scan file numbers), Shelf check (printable checklist), Recent moves, Storage setup.
- "Back to its shelf" = `last_shelf`, else the first shelf set for the sector (`homeFor`).
- Rules: only managers change `file_location` (I.T without admin may change only that field) or `storage_units`, or create `file_movements`; anyone who can edit facilities may re-point `file_movements.file_number` (rename moves them).
- Administrative files (not facilities) are to be added next; same `file_location` shape.

## Backup & Recovery

- Page `/backups` (sidebar "System" group) for Area Head, Admin and I.T (role or `extra_roles`). Code: `functions/backup/` and `src/pages/BackupsPage.jsx`.
- `nightlyBackup` (1 am Africa/Accra) and the `backupNow` callable save every Firestore doc (all collections and sub-collections, except `backups`, `deleted_records`, `sms_dedup`) as gzipped JSON to Storage `backups/firestore/<id>.json.gz`, with a summary in `backups/<id>`. Timestamps etc. are encoded by `functions/backup/serialize.js`. Kept: nightly 30 days, 1st-of-month 1 year, manual 90 days (pruned by the nightly job).
- Recycle bin: `binTopLevelDelete` / `binSubRecordDelete` copy every deleted doc (two path depths) to `deleted_records` with who deleted it; kept 90 days; `restoreDeleted` puts it back. Deleting a facility leaves its sub-collections, so restoring the facility doc brings them back.
- `searchBackup` / `restoreFromBackup`: restore records (optionally with sub-records) from a snapshot; existing records are only replaced when the user confirms.
- Whole-database restore: `node scripts/restoreBackup.cjs <file.json.gz> [--prefix path] [--write] [--overwrite]` (dry run by default; never deletes newer records).
- Not covered: Storage files (photos, signatures, uploads). If a new nesting level deeper than `col/doc/sub/doc` is added, add a bin trigger for it.

## Revenue Forecast & Assistant

- Analytics → Finance → Forecast (IT role) uses `buildRevenueForecast`: renewals due in the window, backlog (expired or no permit, not paid since; toggle, on by default), unpaid invoices, new applications on the last-12-months trend. ×3 penalty is a toggle, off by default. "Expected" = possible × collection rate (paid ÷ billed).
- Each facility's estimate: own last payments → Act 1080 line for each activity it does (`FEE_RULES`, all matches summed; sector never rules a line out, only reads vague words like "station" under Energy; `fee_activities` on the facility overrides the text) at its capacity (or the median size of surveyed similar facilities) → similar facilities' median paid → sector median. Every row says which.
- `FEE_RULES` also maps the Act's impact-scale sub-sectors (charcoal, wood, blocks, food, oil and fat, plantation, poultry, piggery, schools → other construction, other manufacturing as a weak catch-all, etc.) via `scale: {Large…Micro: lineId}`; the scale is the facility's `impact_scale` (Finance tab), else the rule's `defaultScale`, else Small. Offices/banks, shops and warehouses are per m² (`floor_area`, read from screening text like "120 m2" or typed in the panel). Sachet water without a bags count falls back to the bottled-water scale line. Mining and power generation are not mapped (licence type / MW not recorded).
- Finance-tab panel can search the whole fee table and add any line as an activity (`line:Lxxxx` in `fee_activities`, resolved by `resolveRule`); typed capacities save to `fee_capacities` (used by forecasts, `withSavedCapacities`). Forecast gaps (`estimateFacility` → `fillGaps`): an activity that still can't be priced uses the median paid by facilities doing only that activity, else the office-wide median paid (`ctx.paidByActivity`, `ctx.generalAverage`); such parts carry `averaged` and are left out of the "Act 1080 value".
- Permits analytics: "New permits" vs "Renewals" in the period (renewal = the facility had a permit issued earlier, from its full history).
- Pricing uses the Act's **permitting** columns (certification as fallback): paid invoices match them (churches 990 + 5,000; fuel 0.02 + 0.03 per litre).
- The assistant (`functions/chatbot.js`) calls tools (search_facilities, get_facility, revenue_forecast, finance_summary, calculate_fee); search_facilities, revenue_forecast and finance_summary take `sub_sector` (e.g. Gold board applications) and only accepts user/assistant turns from the client. It runs the same code as the app from `functions/shared/`, which `scripts/sync-functions-shared.mjs` regenerates before every functions deploy. Do not edit `functions/shared/` by hand.

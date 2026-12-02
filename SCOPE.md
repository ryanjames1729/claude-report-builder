# SCOPE: Report Builder

## Problem

Monthly and quarterly reports are currently built by pasting a full data export into Claude, which is slow, not repeatable, and puts student and staff data into a chat every time. We need an app that turns a raw export into a finished report from a chosen template, with the numbers computed the same way every time, and that any department can use for its own data.

## Decisions made at kickoff

| Question | Decision |
|---|---|
| App form | Browser-only web app. Files are processed in the browser and never uploaded. No server, login or database. |
| Narrative text | The app writes factual sentences from template rules; interpretation and next steps are text boxes the user edits. Built so AI drafting with an API key can be added later. |
| Templates | Template files in the repo plus a column-mapping step. No in-app template builder in v1. |
| Second use case | A generic "any spreadsheet" template, to prove the app is not IT-only. |

## v1 must-haves

1. **Load and keep data, in the browser only.** Upload CSV or XLSX, confirm which columns match what the template needs, and save the dataset in the browser. A later export merges into the saved dataset by ID (new rows added, changed rows updated), so history builds up month to month. The dataset can be backed up to a file and restored.
2. **Template system.** A template is a config file that defines required columns, derived fields (such as topic from keyword rules), settings (such as the 4-hour and 24-hour targets), metrics, sections, charts, tables and fact sentences. Adding a template means adding a file, not changing app code. Template settings are editable in the app.
3. **Three templates shipped.** IT Tickets Monthly, IT Tickets Quarterly, and Generic Spreadsheet (any file with a date column and a category column: counts over time, breakdown by category, this period against the last).
4. **Report view.** Pick a template, dataset and period. The report shows KPI tiles with change against the prior period, charts, tables, auto-written fact sentences, and editable narrative blocks. Edits are saved per report and period.
5. **Export.** A print-quality PDF through the browser's print dialog, and a single self-contained HTML file. Neither contains raw rows beyond what the report shows.

## Not in v1

- AI-drafted narrative. v1 leaves a clear seam: narrative blocks take text from "a drafter", and the only drafter in v1 is the rule-based one. A later drafter would send computed totals only, never raw rows.
- In-app or drag-and-drop template builder.
- Server, login, shared datasets, or shared report library.
- Direct connections to HappyFox, ConnectWise, Google Sheets or any other API. Input is file upload only.
- Scheduled or emailed reports.
- Hand-entered monthly totals from before ticket-level data (July 2024 to October 2025). The quarterly template covers ticket-level data only in v1, so its volume chart starts in Q4 2025.
- Tartan phishing and technology budget templates.
- PowerPoint, Word or Google Docs export.
- Desktop or mobile app packaging.

## Acceptance checks (Ryan can run these)

1. **Numbers match.** Load the Ticket Insights workbook's Tickets tab, pick IT Tickets Monthly, November 2026. The tiles read: 282 opened, 292 resolved, 44 open at month end, 74.5% first reply within 4 hours (102 of 137), 52.4% resolved within 24 hours, 22.7 median hours to resolve. These match the November PDF.
2. **Merge works.** Start from the 2 Dec 2025 to 1 Dec 2026 HappyFox CSV alone, then load the workbook's Tickets tab on top. Ticket count goes from 2,947 to 3,262 with no duplicates, and the merge summary says how many were added, updated and unchanged.
3. **Nothing leaves the browser.** Load the app, turn off Wi-Fi, then upload the CSV and build a report. It works. With Wi-Fi on, the browser's Network tab shows no request carrying file data.
4. **Not IT-only.** Upload any non-ticket spreadsheet with a date and a category column, pick Generic Spreadsheet, map two columns, and get a report with a trend chart, a category breakdown and a prior-period comparison.
5. **Templates are files.** Copy the Generic Spreadsheet template file, change its title and one chart, reload, and the new template appears in the picker with no other code change.
6. **Edits stick.** Type into "Recommended next steps", close the tab, reopen the same report and period, and the text is still there.
7. **Export is usable.** The PDF from the print dialog has no cut-off charts or tables split mid-row, and the exported HTML file opens on another computer with no network.

## Open risks

- **Browser storage is per browser and can be cleared.** A dataset saved in Chrome on one Mac does not exist anywhere else. Backup and restore to a file is the mitigation; it relies on people using it.
- **Exports hold personal data.** The HappyFox CSV carries full ticket messages, student names and staff emails. The app will not upload it, but the saved browser dataset and any backup file hold it. v1 should drop columns the template does not need (such as Original Message) before saving.
- **Quarterly report loses its long history.** Without the hand-entered totals, the quarterly volume chart starts in Q4 2025 rather than Q3 2024. If that matters for the MSP meeting, it moves up from "not in v1".
- **Topic rules decide a lot.** "Other" is the largest topic and Apple ID tickets land under Classroom AV. The rules move from the workbook's Settings tab into the template; they stay editable, but the reports are only as good as the rules.
- **Template format can sprawl.** Three templates is enough to shape the format but not to prove it. A fourth with very different needs (budget against actual, for example) may force changes.
- **PDF through the print dialog varies by browser.** Chrome is the target. Safari and Firefox may paginate differently.
- **Hosting is undecided.** A browser-only app can sit on GitHub Pages or any static host. Where it lives, and whether the URL is public, is a Phase 2 decision.

## Size: M

Several sessions. The work is a data loader with merge, a template and metric engine, a report renderer with charts, three templates and two export paths. That is well past five files, but there is no backend, login or database, which keeps it out of L.

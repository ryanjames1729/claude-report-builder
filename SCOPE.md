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
| Look and feel | Polished is a requirement, not a nice-to-have. Ryan picks from three design directions shown as mock-ups before any screen is built. |
| Design chosen | Direction A's guided four-step flow with direction C's editorial report page. |
| Report type, then period | Step 1 picks a report type, then monthly, quarterly or annual. There is one IT Tickets report with three period views, not separate monthly and quarterly templates. |
| Editing the report | All text on the report page is editable in place. Figures, charts and tables are not. |
| Colour schemes | The report page has selectable colour schemes so departments' reports do not all look alike. |
| Hosting | GitHub Pages, from this repository. Each push builds, tests and publishes the app. Chosen at M9. |
| Coming back to a report | Step 1 lists reports already worked on, under "Pick up where you left off", so a saved report opens in one click. Only reports on saved data are listed; a report on session-only data is never written down. Added in M5, kept at the review gate. |
| Added templates | Department Budget and Division Attendance, added at the scope gate. Attendance was rebuilt in M10 around two real exports (names removed), which also added Attendance Summary. M11 added Daily Attendance, from a third real export that has a row for every student on every school day; it is the main attendance report. M12 put the three behind one Attendance choice: the app works out which of them a file is from its column names. The budget template still rests on the assumed columns below. |

## v1 must-haves

1. **Load and keep data, in the browser only.** Upload CSV or XLSX, confirm which columns match what the template needs, and save the dataset in the browser. A later export merges into the saved dataset where the file can tell one row from another (new rows added, changed rows updated), so history builds up month to month: IT Tickets by ticket ID, Daily Attendance by student ID and date together, Any Spreadsheet by its ID column when one is matched. The other files are snapshots with nothing to match rows on (a budget, a list of absences, a per-student summary, a retention list): a later file replaces the saved one, and the app says so before saving. Only the columns a report uses are saved. The dataset can be backed up to a file and restored. The user controls how long it stays: keep on this computer, this session only, or delete after a set number of days without use, with a panel that shows what is stored and deletes it on request. "This session only" covers the report as well as the data: its wording, settings and colour scheme are held in memory with it and nothing is written to the browser.
2. **Template system.** A template is a config file that defines required columns, derived fields (such as topic from keyword rules), settings (such as the 4-hour and 24-hour targets), metrics, sections, charts, tables and fact sentences. Adding a template means adding a file, not changing app code. Template settings are editable in the app.
3. **Seven report types, five of them monthly, quarterly or annual.** The user picks the report type first, then the period. The three attendance types are one choice, Attendance: the user adds any of the three files and the app recognises which it is from its column names, says so, and lets the user overrule it. A year starts on 1 July by default (the school and fiscal year); the start month is a setting.
   - **IT Tickets.** Monthly and quarterly views carry the content of the two sample PDFs. The annual view shows the year against the last, by quarter.
   - **Department Budget.** Budget against actual for one department or several: spent and remaining, percent spent against percent of the period elapsed, variance by category with over-budget lines flagged, and spend by month when the file has dates.
   - **Daily Attendance.** From a file with one row per student per school day and a code of Present, Late, Absent or Excused Absent: attendance rate, days absent (unexcused and excused) and late, trend by week, each day of the week, reasons recorded, students with no absence, and students above a chronic-absence threshold (a setting, default 10% of their recorded days, counted only in periods of 10 or more school days). Which codes count as present, absent or late are settings, and so are reasons that count as attended, such as a school trip. A code that is in none of the lists counts as attended, and the report names it so it can be put in the right list. The file has present rows, so the rate needs nothing typed in. A table by grade or division appears only if the file has such a column. Students are counted by ID; no name is taken from the file unless the user matches that column.
   - **Division Attendance.** From a list of absences and tardies (the Blackbaud shape): days absent and tardy by division and grade, trend by week, pattern by day of week, absences by reason, and a count of students above a chronic-absence threshold (a setting, default 10% of school days, counted only in periods of 10 or more school days). The file does not list who was present, so an attendance rate appears once the number of students enrolled in each division is typed in. The report shows counts, not student names, unless a setting turns names on.
   - **Attendance Summary.** From a file with one row of totals per student and no dates (the Orah shape): daily attendance rate, days absent and tardy, students with no absence, and students by their own attendance rate. One report for the whole file, since it has no dates to split by.
   - **Retention.** From a watch list with one row per student who may not return and a chance of leaving (0 to 1, or a percent such as 50%): students on the list, the number projected to leave (the chances added up), the split by division, grade and likelihood (and, where a student's division is not the usual one for their grade, by division both as recorded and by grade), the schools families are considering, what the notes say most often, and how many families have a retention action recorded. Once this year's enrolment, the graduating class and next year's target are typed in: the projected attrition rate, returning students, new students needed, a best and worst case, and a planning table of opening enrolment by attrition rate and new students. One report for the whole list. It has no field for a student's name.
   - **Any Spreadsheet.** Any file with a date column and a category column: counts over time, breakdown by category, this period against the last.
4. **Report view.** Pick a report type, period, and dataset. The report shows KPI tiles with change against the prior period (a total for part of a period is never set against a whole one: a year so far is not called "down" on last year), charts, tables, auto-written fact sentences, and narrative blocks. **All text is editable in place**: headline, kicker, section titles, captions, the auto-written summary and patterns, and the narrative. An edited auto-written block is marked on screen and can be reset to the automatic text; if the data changes after an edit, the block shows a notice that the numbers moved, or that the report no longer writes that sentence at all. Figures, charts and tables come from the data and cannot be typed over. **The report page has a choice of colour schemes**: Default, CDS, Primary, Grayscale, Evergreen and Plum. A scheme restyles the page, charts included, on screen, in the PDF and in the HTML export. A report type can set its own default scheme. Wording is saved per report and period; the colour scheme and the settings (targets, rules) are saved per report and apply to all of its periods, so months stay comparable.
5. **Export.** A print-quality PDF through the browser's print dialog, and a single self-contained HTML file. Neither contains raw rows beyond what the report shows.
6. **Light and dark.** The app around the report can be light or dark. It starts as the computer is set, a switch in the top bar changes it, and the choice is remembered on that computer. The report page is paper and stays white either way. Every screen of the app ends with the school's footer; the footer is not part of the printed or exported report.

### Inputs for the added templates

The budget shape is an assumption until a real export is checked against it. The three attendance shapes come from real exports. Column mapping covers different column names; it does not cover a different file shape.

| Template | File shape | Required columns | Optional columns |
|---|---|---|---|
| Department Budget | One file, one row per budget line (or per budget line per month) | Category or account, budget amount, actual amount | Department, date or month, vendor, description |
| Daily Attendance | One file, one row per student per school day, students who were present included | Date, attendance code, student ID | Reason, grade or division, student name (never matched unless the user chooses it) |
| Division Attendance | One file, one row per absence or tardy (one per class missed, for students marked by class). No rows for students who were present | Date, grade, absence type, last name | First name, reason |
| Attendance Summary | One file, one row of totals per student, a dash or blank for none, no dates | Present days, unexcused absence days, excused absence days | Tardy days (unexcused, excused), absence classes (unexcused, excused), student name (never matched unless the user chooses it) |
| Retention | One file or one sheet of a workbook, one row per student on the watch list | Chance of leaving (0 to 1, or a percent), grade | Division, date added, status, school being considered, transcript requested, notes, retention action. No name column is read |

Test files for these templates in the repo are made-up data. Real exports are never committed to the repo.

## Not in v1

- AI-drafted narrative. v1 leaves a clear seam: narrative blocks take text from "a drafter", and the only drafter in v1 is the rule-based one. A later drafter would send computed totals only, never raw rows.
- In-app or drag-and-drop template builder.
- Server, login, shared datasets, or shared report library.
- Direct connections to HappyFox, ConnectWise, Google Sheets or any other API. Input is file upload only.
- Scheduled or emailed reports.
- Hand-entered monthly totals from before ticket-level data (July 2024 to October 2025). The quarterly and annual views cover ticket-level data only in v1, so their charts start in Q4 2025.
- Tartan phishing template.
- Reports that join two files, such as a transaction ledger in one file and budget amounts in another. Each v1 template reads one dataset.
- A split by division or grade from the daily attendance export as it stands. The export has no grade or division column; the table appears if one is added to the export.
- One attendance report built from two files at once (a summary and a list of absences). Each report reads one file; see `LATER.md`.
- An attendance rate by grade from a list of absences. Enrolment is typed in per division, not per grade.
- Retention: a list of named students, last year's actual attrition beside this year's projection, and a history of how the projection has moved. The workbook's other sheets are not read.
- PowerPoint, Word or Google Docs export.
- Desktop or mobile app packaging.

## Acceptance checks (Ryan can run these)

1. **Numbers match.** Load the Ticket Insights workbook's Tickets tab, pick IT Tickets, then Monthly, November 2026. The tiles read: 282 opened, 292 resolved, 44 open at month end, 74.5% first reply within 4 hours (102 of 137), 52.4% resolved within 24 hours, 22.7 median hours to resolve. These match the November PDF.
2. **Merge works.** Start from the 2 Dec 2025 to 1 Dec 2026 HappyFox CSV alone, then load the workbook's Tickets tab on top. Ticket count goes from 2,947 to 3,262 with no duplicates, and the merge summary says how many were added, updated and unchanged.
3. **Nothing leaves the browser.** Load the app, turn off Wi-Fi, then upload the CSV and build a report. It works. With Wi-Fi on, the browser's Network tab shows no request carrying file data.
4. **Not IT-only.** Upload any non-ticket spreadsheet with a date and a category column, pick Any Spreadsheet, map two columns, and get a report with a trend chart, a category breakdown and a prior-period comparison.
5. **Budget report.** Load the made-up budget sample (or a real budget file in the assumed shape), pick Department Budget, and get year-to-date spent and remaining, percent spent against percent of year elapsed, and a category table with over-budget lines flagged. The totals match a sum done by hand in a spreadsheet.
6. **Attendance report.** Load the made-up daily records sample (or a real daily attendance export), pick Attendance, and the file is recognised as daily records. Get the attendance rate, days absent and late, a weekly trend, each day of the week and the reasons recorded. The other two shapes go in through the same choice and are recognised the same way: a list of absences gives days absent and tardy per division and grade, and a rate per division once enrolment is typed in; a per-student summary gives the daily attendance rate for the file. No student names appear unless the setting is turned on.
7. **Retention report.** Load the made-up watch list sample (or a real retention workbook, which opens on the sheet that holds the list), pick Retention, and get the students on the list and the number projected to leave. Type in enrolment, the graduating class and a target, and get the attrition rate, returning students, new students needed and the planning table. The figures match the same sums done in a spreadsheet. No student name and no action text appears on the page or in the export.
8. **Period choice works.** With the same ticket data, switch IT Tickets from Monthly to Quarterly to Annual. Each gives a report without reloading the file, and the annual totals equal the sum of that year's months.
9. **Templates are files.** Copy the Any Spreadsheet template file, give the copy its own `id` and name, change one chart, and build the app again (`npm run dev`, or push for the published copy). The new report type appears on step 1 with no other code change. A copy that keeps the old `id` is refused, and step 1 says which file and why.
10. **Data can be removed.** Open "Your data", delete a dataset, and it is gone after a reload. Load a file as "this session only", build its report and change some wording, close the tab, reopen the app, and nothing is there: no data, no saved wording, and no entry under "Pick up where you left off".
11. **Edits stick.** Type into "Recommended next steps" and change the headline, close the tab, reopen the same report and period, and both are still there. "Reset to auto" on the summary brings back the automatic sentence.
12. **Colour schemes work.** Switch the report from Default to Grayscale to CDS. The page and charts restyle each time, the choice survives a reload, and the exported PDF and HTML use the chosen scheme. In Grayscale, the chart series can still be told apart, including the three in the Daily Attendance weekly chart.
13. **Export is usable.** The PDF from the print dialog has no cut-off charts or tables split mid-row, and the exported HTML file opens on another computer with no network.
14. **Light and dark.** Use the sun and moon switch in the top bar. The app changes between light and dark, the report page stays white, and the choice is still there after a reload. The footer reads "© (this year) Carolina Day School · Technology Office" and "Built by Pixel and Pines Labs" under every screen, and is missing from the PDF and the exported HTML.

## Open risks

- **The CDS scheme needs the school's real colours.** I do not have the brand hex values and will not guess them. They are needed before M5; until then the CDS scheme is a placeholder.
- **Not every colour scheme can carry every chart.** Each scheme's chart colours must pass the colour-blind and contrast check. Grayscale in particular can separate two or three series by lightness and pattern, not eight, so charts with many categories fold the smallest into "Other" sooner in that scheme.
- **Edited text can go stale.** A hand-edited summary keeps its wording when next month's data merges in. The on-screen notice is the safeguard; it relies on being read.
- **Quarterly and annual IT reports count whole months only.** That is how the Q4 2026 review was made, and it is what makes its figures reproduce. An export taken mid-month therefore leaves that month out of a quarterly report until the month is over.
- **Annual views are new, with no sample to match.** The monthly and quarterly IT reports follow your PDFs; the annual layouts are my design. For IT Tickets, ticket-level data starts in late 2025, so the first annual report has no full prior year to compare against and will say so.
- **Twelve report views instead of five templates.** Four types times three periods is more to build and test. Budget, Division Attendance and Any Spreadsheet use one layout at three period sizes; only IT Tickets has a distinct layout per period.
- **Browser storage is per browser and can be cleared.** A dataset saved in Chrome on one Mac does not exist anywhere else. Backup and restore to a file is the mitigation; it relies on people using it.
- **Exports hold personal data.** The HappyFox CSV carries full ticket messages, student names and staff emails. The app will not upload it, but the saved browser dataset and any backup file hold it. v1 should drop columns the template does not need (such as Original Message) before saving.
- **Quarterly report loses its long history.** Without the hand-entered totals, the quarterly volume chart starts in Q4 2025 rather than Q3 2024. If that matters for the MSP meeting, it moves up from "not in v1".
- **Topic rules decide a lot.** "Other" is the largest topic and Apple ID tickets land under Classroom AV. The rules move from the workbook's Settings tab into the template; they stay editable, but the reports are only as good as the rules.
- **Budget is built without a real export.** The template rests on the assumed file shape above. The real budget comes from the general ledger as a spreadsheet without clean columns and as a PDF; reading either is not scoped yet. Attendance was rebuilt on real exports in M10.
- **The attendance rate from a list of absences is only as good as the enrolment typed in.** Every enrolled student counts as present on each school day the file does not list them absent, and a school day is a date with at least one absence or tardy in the file. A division with no row in the file is not counted.
- **The two attendance systems may not agree.** A short summary from one system and a short list of absences from the other gave different counts of days absent. The summary has no dates, so the two may not cover the same days. The app reports each file as it is and does not reconcile them.
- **Attendance is student data.** It is more sensitive than ticket data. The same rules apply (nothing uploaded, unused columns dropped before saving), and the report defaults to counts with no names. Who may load attendance files into a browser is a school policy question, not something the app can enforce.
- **Three data shapes, one template format.** Tickets are counted events, budgets are summed amounts compared with a target, and attendance is a rate. The template format has to handle counts, sums and ratios from the start. That is a better test of "works across departments" than three ticket-like templates, but it makes the engine milestone larger.
- **PDF through the print dialog varies by browser.** Chrome is the target. Safari and Firefox may paginate differently.
- **Hosting depends on the repository staying public, or on a paid plan.** The app is published with GitHub Pages. On a free account, Pages only serves a public repository, so making the repository private turns the published app off unless the account is upgraded or the app is moved to another static host. The app itself holds no data, so a public URL exposes nothing.
- **Snapshot files replace, they do not add.** A budget, a list of absences, a per-student summary and a retention list have no column that tells one row from another, so loading a later file replaces the saved one. The app warns before saving. To report on a longer stretch, export the whole stretch.
- **Old figures remain in the repository's history.** Test files written against the real exports once held some real totals (counts, never names). They now read them from a file that is not in the repository, but earlier commits still show them.

## Size: M

Several sessions, at the upper end of M now that there are four report types across three data shapes, each in three period views. The work is a data loader with merge, a template and metric engine, a report renderer with charts, four report types in three period views, and two export paths. That is well past five files, but there is no backend, login or database, which keeps it out of L.

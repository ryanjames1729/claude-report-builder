# PLAN: Report Builder

Builds what `SCOPE.md` describes. Ten milestones (M0 to M9), each testable on its own. Tick a milestone only after its verification has run.

## Stack

| Part | Choice | Why |
|---|---|---|
| App | Vite + React + TypeScript, built to static files | No server needed; runs from any static host |
| CSV | Papaparse | Handles the multi-line quoted ticket messages in the HappyFox export |
| XLSX | read-excel-file (fallback: ExcelJS) | Read-only and small. The npm `xlsx` package is stale (0.18.5, open advisories) and its maintained build is not on npm |
| Storage | IndexedDB through `idb` | Datasets are too large for localStorage |
| Templates | JSON files in `templates/`, checked against a zod schema | Templates stay data, not code, so a builder or uploaded templates can come later |
| Charts | Observable Plot (SVG) | SVG prints sharply and copies straight into the HTML export |
| Tests | Vitest for the engine, Playwright for the app | Both already available in this environment |

## Ground rules

- **The repo is public.** Real exports never go in it. Real-data tests read from a folder outside the repo, named by the `REPORT_BUILDER_REAL_DATA` environment variable, and skip when it is not set. In a working session the folder's location is noted in `.local/REAL_DATA.md`, which is ignored by git. Everything committed under `samples/` is made-up data.
- Templates use a fixed vocabulary (below). A template never contains code.
- **The app makes no outside requests.** Fonts and libraries are bundled, there is no analytics, and a Content-Security-Policy tag tells the browser to block any connection the app tries to make. The promise "nothing is uploaded" is then enforced by the browser, not only by how the code is written.
- Anything not in `SCOPE.md` goes to `LATER.md`.

## Where data lives

| Data | Where it lives | How long | Who can see it |
|---|---|---|---|
| The file you upload | The browser tab's memory while it is read | Until the tab closes | Only that tab |
| Saved dataset (mapped columns only) | The browser's own storage (IndexedDB) on that computer, in that browser profile | Until deleted in the app, removed by a retention setting, or the browser's site data is cleared | Anyone who can use that browser profile on that computer |
| Session-only dataset | The browser tab's memory | Until the tab closes | Only that tab |
| Narrative text and settings | Same browser storage as the dataset | Same as the dataset | Same |
| Exported PDF or HTML, backup files | Wherever the user saves them | Until the user deletes them; the app has no control after the save | Whoever can reach that folder, including any cloud sync on it |
| The app itself on the static host | The host | n/a | The host sees a normal page visit, never the data |

The saved dataset is not encrypted by the app. It relies on the computer's login and disk encryption, like any other file on that machine. Browser storage is not included in Chrome Sync.

## Template vocabulary (the contract M1 and M3 implement)

- **fields**: what the template needs from a file. Each has a name, type (text, number, date, datetime), required or optional, and alias names for auto-matching columns. One field can be marked as the merge key, or several that tell a row apart together (a student and a day). A field can be marked `matchByHand` (never matched to a column automatically: a name) or `share` (a number from 0 to 1 that a file may write as a percent).
- **settings**: named values the user can edit (targets, fiscal year start, keyword rules, thresholds, and `amounts`: a number for each named group, such as students enrolled in each division).
- **derived fields**: `keywordClass` (first rule whose keyword appears), `duration` (between two dates), `age` (from a date to the end of the data), `bucket` (number into ranges), `valueMap` (rename or group values), `valueWhen` (a value only when a condition holds), `scale` (multiply or divide by a constant), `combine` (two number fields added, subtracted, multiplied or divided; an empty side can be read as zero), `weekday` (the day of the week of a date), `join` (text fields joined into one label, such as department and category), `emailDomainClass`.
- **filters**: equals, in, not in, less/greater than, between, is empty, and/or.
- **metrics**: count, sum (rows with nothing to add can total zero), distinct (how many different values, such as students or school days; it can ignore the narrowing to one group), entered (numbers a person typed for each group, such as enrolment, added up for the groups in scope and optionally multiplied by another metric), mean, median, percentile, share (rows meeting a condition over rows in scope), ratio (one metric over another), difference (one metric minus another), elapsed (the share of the period that has passed), groups-meeting (how many groups, such as students, pass a test on another metric; it can give no count when the period is too short to judge), and point-in-time (rows "open" at the end of a period or at the end of the data). Any metric can be broken down by a field. A metric can name the columns it `needs`; without them it has no value. A difference can be left blank when it comes out below zero.
- **typed-in numbers**: a metric can be one number the user typed (this year's enrolment, next year's target), and metrics can be built from other worked-out metrics, with a check that none leads back to itself.
- **split values**: a derived field can split one cell into several values ("Financial; Relocation"), so a row counts once under each.
- **what-if table**: a planning block of rows of loss rates by columns of numbers added back, from a base metric, with cells that reach a target marked.
- **own dates in a whole-file view**: a view that counts every row can still chart a metric by a date field of its own, such as when each row was added.
- **plain decimals**: a number can be written with no more decimals than it needs (3, 45.2, 10.25).
- **usual value for a group**: a derived field can give each row what most rows with the same value elsewhere have (a grade's usual division), worked out from the file with no rules to keep. A tied group leaves each row its own value.
- **a field against a field**: a filter can compare two fields of the same row ("division is not the grade's usual division").
- **blank when zero**: a count can have no value when it counts nothing, so a block that needs it is left off.
- **families**: report types that read different exports of the same thing can share a family name. Step 1 then offers the family as one choice, and the app picks the member whose required columns a file has. Each member says what its kind of file is called and where it comes in the order.
- **asks**: a metric can list other words people use for it ("absences", "days missed"), for matching a typed question to a figure. A metric with the list can be asked about in every view; without it, only where it is a key figure. No wording may sit under two metrics, be the name of another metric, or be made of small words only.
- **whole-word rules**: a `keywordClass` can match its keywords as whole words (`match: wholeWords`), for a short code such as a grade, and can ask for rows that matched no rule to be counted on the Review step (`flagUnmatched`).
- **clusters**: a `clusters` metric counts runs of rows that share the fields named, at least so many, dated within so many days in a row; a `clusters` block lists them. A cluster counts toward every period one of its rows is dated in.
- **title line and every tab**: a template can say its file may have a title line above the headings (`titleLine`), and that its workbook keeps a tab for each stretch of time, to be read as one set of rows (`everyTab`). Both are off unless asked for.
- **cross-checks**: a template that names a field, setting or metric that does not exist is rejected when the app loads, with the place and the name.
- **periods**: month, quarter, year, year to date, custom range. The year start month is a setting (default 1 July, the school and fiscal year). Each metric can be asked for the current period, the prior period, the same period a year earlier, or a trailing series.
- **whole months**: a template may ask to count whole months only. The first month in the data is then left out unless the data starts on its first day, and quarterly and annual views stop at the last finished month. A part-period says which months it covers.
- **needs**: a block, figure or sentence can name fields it needs, and is left out when the data lacks them. A view can name fields too; a file lacking one gets a message in place of that view.
- **showWhen**: a block can sit behind a yes-or-no setting, such as a table that names students.
- **needsValue**: a block, key figure or table column can name a metric, and is left out while that metric has no value, such as a rate that waits on enrolment.
- **first date**: a template can start its figures on the first date in the file instead of the start of that month, so the weeks before the file begins read as not covered.
- **one view, own name**: a view can carry its own label ("Whole file") and have no date field, for a file that is one summary with no dates. The opening paragraph can be a list of wordings; the first whose numbers are all there is used.
- **planned amounts**: a metric can count the whole period, past the end of the data, for amounts set in advance such as a budget. A template can say which rows count toward how far the data runs (for a budget, rows with an actual amount).
- **monthly files and files with no dates**: a file whose dates are all the first of a month is read as one row per month and runs to the end of its last month. A file with no date column counts every row toward the period that holds the day it was loaded.
- **weeks**: charts can run week by week inside a period. Weeks start on Monday.
- **smaller options**: a table can list its rows by name instead of by size (grades in order); a line chart of a rate that stays high can start its axis above zero; a key figure can leave out its change against the period before, where a part-period would be set against a whole one.
- **views**: a template is one report type with a monthly, a quarterly and an annual view. The views share the template's fields, settings, derived fields and metrics; each view has its own list of blocks. A view can be left out, and the app then does not offer that period for the report type.
- **blocks**: key figures, charts (columns, lines, columns with a line, horizontal bars with a comparison marker), table by group (with flagged cells), cross table, scorecard by period, heat table, fact sentences (text with number placeholders and up/down variants), narrative (user-edited text).

---

## M0: Design directions (pick the look before building)

- [x] Done

**Builds:** three clearly different design directions, each a clickable mock-up of the same four screens: start (pick a template), load data and map columns, the report with its editing controls, and the printed report page. Each direction makes its own choices on layout (for example a step-by-step flow against a single workspace with a side panel), type, colour, density and chart styling, in light and dark. All numbers and names in the mock-ups are made up, because the comparison page is hosted outside the app.

Published as one private design canvas with a row per direction (A · Guided, B · Workspace, C · Editorial), so the same screen can be compared across rows. The canvas is not kept in the repo. Ryan picks one, or names parts to combine. **Chosen: A's guided flow with C's editorial report page, shown as row D on the canvas's "Chosen direction" page.** Step 1 picks a report type and then monthly, quarterly or annual. One refinement round on the pick follows if needed. The result is written down as design tokens and a short component guide that every later milestone follows.

**Files:** none in the repo for the comparison itself; then `src/styles/tokens.css` and `design/DESIGN.md` once a direction is chosen.

**Verified by:** Ryan's choice. Before showing: each direction is checked in light and dark, at laptop and phone width, for text contrast, and with the dataviz skill's chart rules.

**Routing:** opus, high effort, main thread. Design judgment, not boilerplate.

## M1: Project skeleton, file loading, template loader

- [x] Done

**Builds:** the Vite project, styled from the M0 tokens and `design/DESIGN.md`, with both fonts bundled locally, with the Content-Security-Policy tag in place; upload of CSV and XLSX (with a sheet picker for workbooks); a preview of columns and first rows; the template schema and a loader that lists every valid file in `templates/` in a picker and reports a clear error for an invalid one. One stub template to prove the loader.

**Files:** `package.json`, `vite.config.ts`, `tsconfig.json`, `index.html`, `.gitignore`, `src/main.tsx`, `src/App.tsx`, `src/data/parse.ts`, `src/templates/schema.ts`, `src/templates/registry.ts`, `src/ui/UploadScreen.tsx`, `src/ui/TemplatePicker.tsx`, `templates/generic-spreadsheet.json` (stub), `tests/parse.test.ts`, `tests/schema.test.ts`. Added while building: `src/styles/app.css`, `src/ui/TopBar.tsx`, `src/ui/Icon.tsx`, `playwright.config.ts`, `tests/e2e/upload.spec.ts`, `tests/real/parse.real.test.ts`, and two made-up files in `tests/fixtures/`

**Verified by:** unit tests pass. With real data: the HappyFox CSV parses to 2,947 rows and the workbook's Tickets tab to 3,262. Playwright loads the app, uploads a made-up CSV and sees the preview. A test makes the page attempt an outside request and confirms the browser blocks it.

**Routing:** sonnet, medium effort, main thread.

## M2: Column mapping and the saved dataset

- [x] Done

**Builds:** the mapping screen (auto-matches columns by alias, user confirms or corrects); type conversion (dates such as `19 Nov 2026 15:48`, numbers, blanks); saving the dataset in IndexedDB with only mapped columns kept; merge of a later file by the key field with a summary of added, updated and unchanged; backup to a file and restore.

Data controls: a choice at load time between "keep on this computer" and "this session only" (nothing written to storage; gone when the tab closes); an optional per-dataset setting to delete it after a number of days without use; a "Your data" panel listing every saved dataset with its size, row count and last-used date, a delete button for each, and "delete everything". A template can set the default, and Division Attendance defaults to session only. The automatic delete runs when the app is next opened, so it is a tidy-up, not a guarantee that data is gone on a set date.

**Files:** `src/data/mapping.ts`, `src/data/coerce.ts`, `src/data/merge.ts`, `src/data/store.ts`, `src/data/backup.ts`, `src/data/retention.ts`, `src/ui/MappingScreen.tsx`, `src/ui/DatasetScreen.tsx`, `src/ui/YourDataPanel.tsx`, `tests/retention.test.ts`, `tests/coerce.test.ts`, `tests/merge.test.ts`, `samples/tickets-sample.csv`, `scripts/make-samples.ts`. Added while building: `src/data/datasets.ts`, `src/data/useDatasets.ts`, `src/ui/format.ts`, `templates/it-tickets.json` (fields only; M3 adds its metrics and views), `samples/tickets-sample-next.csv`, `tests/mapping.test.ts`, `tests/e2e/data.spec.ts`

**Verified by:** unit tests for conversion and merge. Acceptance check 2 with real data: CSV alone gives 2,947; adding the Tickets tab gives 3,262 with no duplicates. Acceptance check 3: Playwright goes offline after page load, uploads and saves, and it works. Original Message is absent from the saved dataset and the backup file. Deleting a dataset leaves nothing in browser storage (checked by reading IndexedDB directly); a session-only dataset writes nothing to storage and is gone after a reload; a dataset past its retention period is removed on the next open.

**Routing:** sonnet, medium effort, main thread.

## M3: Metric engine and the IT Tickets monthly numbers

- [x] Done

**Builds:** the engine with no screen: derived fields, filters, metrics, periods and comparisons from the vocabulary above, covering counts, sums and ratios from the start. The `it-tickets.json` template with its monthly view (fields, settings with the workbook's topic rules and targets, derived fields, every metric the November PDF uses).

**Files:** `src/engine/derive.ts`, `src/engine/filter.ts`, `src/engine/aggregate.ts`, `src/engine/periods.ts`, `src/engine/evaluate.ts`, `templates/it-tickets.json`, `tests/engine/*.test.ts`, `tests/real/it-monthly.real.test.ts`. The template's default topic rules are generic; the school's own rules are read from the workbook at test time and stay out of the repo

**Verified by:** unit tests on small hand-checked tables for every metric type, including a sum, a ratio and a rate so budget and attendance are not blocked later. Acceptance check 1 at engine level with real data: 282, 292, 44, 74.5% (102 of 137), 52.4%, 22.7. Topic counts for November match the PDF's topic table.

**Routing:** opus, high effort, main thread. This is the design the other templates depend on.

## M4: Report view

- [x] Done

**Builds:** the four-step flow from the chosen design (Report, Data, Review, Export), with step 1 picking a report type and then monthly, quarterly or annual; the report screen with dataset and period pickers; KPI tiles with change against the prior period; charts; tables with highlight rules; fact sentences. The IT Tickets monthly view laid out with the November PDF's content in the chosen report style, without the hand-written sections.

**Files:** `src/report/ReportView.tsx`, `src/report/blocks/KpiTiles.tsx`, `src/report/blocks/Chart.tsx`, `src/report/blocks/DataTable.tsx`, `src/report/blocks/Facts.tsx`, `src/report/format.ts`, `src/engine/facts.ts`, `src/report/report.css`, `tests/facts.test.ts`, `tests/e2e/report.spec.ts`. As built: number formatting lives in `src/engine/format.ts`, the page in `src/report/ReportPage.tsx`, and the chart helpers in `src/report/scale.ts` and `src/report/useWidth.ts`

**Verified by:** Playwright builds November 2026 from real data and reads the six tile values from the page. A screenshot is compared by eye with the PDF: 13-month opened and resolved bars, targets line chart, backlog line, topic bars with October markers, topic table, day-by-day chart, age-by-owner table. Charts follow the dataviz skill's rules.

**Routing:** sonnet, medium effort, main thread.

## M5: Narrative, settings and saved edits

- [x] Done

**Builds:** in-place editing of all report text (headline, kicker, section titles, captions, auto-written summary and patterns, narrative), with an "Edited" mark, "Reset to auto", and a notice when the data has changed since an edit; six report colour schemes (Default, CDS, Primary, Grayscale, Evergreen, Plum) as token sets with a picker on the Review step and an optional default per report type; narrative blocks the user edits; the drafter seam (a block gets its starting text from a drafter; v1 has only the rule-based one); a settings panel for template settings (targets, topic rules) that recomputes the report; saving of narrative text and settings per template, dataset and period. The step 1 "Pick up where you left off" list reads from this saved state; a report whose dataset was session-only or deleted stays listed, marked as needing its file again.

**Files:** `src/report/blocks/Narrative.tsx`, `src/report/EditableText.tsx`, `src/report/drafter.ts`, `src/styles/schemes.css`, `src/report/schemes.ts`, `src/ui/SchemePicker.tsx`, `tests/schemes.test.ts`, `src/ui/SettingsPanel.tsx`, `src/data/reportState.ts`, `tests/reportState.test.ts`, `tests/e2e/edits.spec.ts`. As built: schemes are data in `src/report/schemes.ts` and are set on the page as CSS variables, so there is no `schemes.css`; `src/data/useReportState.ts` and `tests/drafter.test.ts` were added. Settings and the colour scheme are saved per report, not per period, so months stay comparable; wording is per period

**Verified by:** every scheme's chart colours pass the dataviz palette validator on that scheme's page colour, and text contrast is at least 4.5:1, checked in a test. Acceptance check 11 in Playwright: switching scheme restyles the page and survives a reload. Acceptance check 10 in Playwright: type into "Recommended next steps", reload, text is still there, and a different month has its own text. Changing the 24-hour target to 48 changes the tile. Adding an "apple id" topic rule moves tickets out of Classroom AV.

**Routing:** sonnet, medium effort, main thread. This milestone roughly doubled when all-text editing and colour schemes were added; split it in two sessions if it runs long.

**Needed before this milestone:** the school's brand colour values for the CDS scheme.

## M6: Export

- [x] Done

**Builds:** print styles (page size, margins, no chart or table row split across pages, app controls hidden) and a "Download HTML" button that writes one file with styles and charts inlined and no scripts or network references.

**Files:** `src/export/print.css`, `src/export/html.ts`, `src/ui/ExportBar.tsx`, `tests/e2e/export.spec.ts`. As built: `src/export/fonts.ts` holds the typefaces for the exported file, and `src/report/report.css` was split into `page.css` (the page, which the export carries) and `review.css` (the app around it)

**Verified by:** acceptance check 12: Playwright produces a PDF of the November report; each page is checked for split charts and rows. The exported HTML is opened from disk with the network off and matches the screen, including a non-default colour scheme. The file is searched for any column that is not shown in the report.

**Routing:** sonnet, medium effort, main thread.

## M7: IT Tickets quarterly and annual views, and Any Spreadsheet

- [x] Done

**Builds:** the quarterly view of `it-tickets.json` (quarter periods, part-quarter handling, scorecard by quarter, EO against CDS staff table, topic-by-quarter heat table); its annual view (the year against the last, by quarter, with the same scorecard and topic blocks at year grain); and the full `generic-spreadsheet.json` with all three views. Adds the heat table block.

**Files:** `templates/it-tickets.json`, `templates/generic-spreadsheet.json`, `src/engine/periods.ts`, `src/report/blocks/HeatTable.tsx`, `samples/generic-sample.csv`, `tests/real/it-quarterly.real.test.ts`, `tests/e2e/generic.spec.ts`. As built: the engine change was larger than one period type. It gained whole-month counting (a template option), period coverage, a per-month average, optional-field checks (`needs`), per-series filters, and a scorecard block (`periodTable`) beside the heat table; `tests/engine/coverage.test.ts` covers them

**Verified by:** with real data, the quarterly scorecard rows for Q1 to Q4 2026 match the PDF (for example Q4: 72.3% first reply, 50.2% resolved within 24 hours, 23.9 median hours, 71.4% closed by EO). The annual view's year totals equal the sum of its months, and a year with missing months is labelled as partial. Acceptance check 4 with the made-up generic file, in all three views. Acceptance checks 7 and 8: switch IT Tickets between the three periods; copy the generic template, change title and one chart, and it appears in the picker.

**Routing:** sonnet, medium effort, main thread. If the quarterly or annual view needs an engine change larger than one new period type, stop and switch to opus.

## M8: Department Budget and Division Attendance

- [x] Done

**Builds:** both templates and a made-up sample file for each, on the assumed file shapes in `SCOPE.md`. If real sample exports have arrived by then, build against those shapes and keep the made-up files for the repo.

**Files:** `templates/department-budget.json`, `templates/division-attendance.json`, `samples/budget-sample.csv`, `samples/attendance-sample.csv`, `scripts/make-samples.ts`, `tests/budget.test.ts`, `tests/attendance.test.ts`. As built: the sample generators are `scripts/make-budget-sample.ts` and `scripts/make-attendance-sample.ts` (`npm run samples` runs all three), with a second budget sample that has no dates, and browser tests in `tests/e2e/budget.spec.ts` and `tests/e2e/attendance.spec.ts`. The shared engine parts both templates needed were added on the main thread first (`tests/engine/additions.test.ts`), so the two subagents only wrote templates, samples and tests

**Verified by:** acceptance checks 5 and 6. Budget totals and variances match sums worked out independently in the test. Attendance rates per division match hand-counted values on a small file, and no student identifier appears in the report or the HTML export with the names setting off.

**Routing:** two sonnet subagents in parallel, medium effort, one per template. They are independent and each returns a summary. Main thread reviews and runs the checks.

## M9: Hosting and user guide

- [x] Done

**Builds:** a GitHub Actions workflow that builds and publishes to GitHub Pages, and a README covering how to use the app, where data lives and how to delete it, how to back up data, and how to add a template.

**Files:** `.github/workflows/deploy.yml`, `README.md`, `vite.config.ts` (base path). As built: the base path was already relative, so `vite.config.ts` did not change. `playwright.config.ts` takes `REPORT_BUILDER_URL` so the browser tests can run against the published site, and the tests open the page by a relative address so they work under the site's sub-path

**Verified by:** the published URL loads, and acceptance check 3 is repeated against it. As verified: the whole browser suite (50 tests, acceptance check 3 among them) passes against the published site.

**Routing:** haiku for the README and workflow boilerplate, low effort, main thread.

**Decision needed before this milestone:** GitHub Pages is the default. The site would be public, like the repo. That is safe because the app holds no data, but anyone could use it. Say so if it should sit somewhere private.

## M10: Attendance from the two real exports

- [x] Done

Added after M9, when two real attendance exports (names removed) arrived. They did not match the shape M8 assumed, so attendance was rebuilt.

**Builds:** Division Attendance rewritten for a list of absences and tardies with no present rows (the Blackbaud shape): a day absent is counted once per student however many classes were missed, grades are sorted into divisions by rules the user can edit, and an attendance rate appears once enrolment per division is typed in. A new Attendance Summary template for one row of totals per student with no dates (the Orah shape). Two made-up samples generated from one made-up term, so they agree with each other.

**Engine and app additions:** a lone dash in a number column reads as empty; `distinct` and `entered` metrics; `amounts` settings with an editor; `needsValue`; `atLeast` on group counts; `startsAtFirstDate`; a view with its own label and no date field; alternative opening paragraphs; breakdowns sort rows into groups once and measure each group from its own rows. The M8 attendance template, sample and tests were replaced.

**Files:** `templates/division-attendance.json` (version 2), `templates/attendance-summary.json`, `samples/attendance-absences-sample.csv`, `samples/attendance-summary-sample.csv`, `scripts/make-attendance-sample.ts`, `src/templates/schema.ts`, `src/engine/evaluate.ts`, `src/engine/derive.ts`, `src/data/coerce.ts`, `src/ui/SettingsPanel.tsx`, `src/report/*`, `tests/attendance.test.ts`, `tests/e2e/attendance.spec.ts`, `tests/real/attendance.real.test.ts`.

**Verified by:** acceptance check 6. Hand-counted small files for both templates; both samples against counts worked out from the files' text; both real exports against totals counted from the workbook cells, including the summary's own rate column for every student. No student name appears in either report or its HTML export with the names setting off.

## M11: Daily Attendance from the daily records export

- [x] Done

Added when a third real attendance export arrived: one row for every student on every school day, with a code for the day. It has the present rows the other two lacked, so it became the main attendance report. The two M10 report types stay, for the files they read.

**Builds:** `templates/daily-attendance.json`, with monthly, quarterly and annual views: attendance rate, days absent and late, weekly trend, a table by day of the week, reasons recorded, students with no absence and chronic absence against each student's own recorded days. Codes that count as absent or late, and reasons that count as attended, are settings. An optional grade or division column adds a table. A third made-up sample from the same made-up term as the other two.

**App change:** a monthly report with no whole month now opens on the latest month that has ended, not on the month in progress.

**Files:** `templates/daily-attendance.json`, `samples/attendance-daily-sample.csv`, `scripts/make-attendance-sample.ts`, `src/report/ReportView.tsx`, `tests/daily-attendance.test.ts`, `tests/e2e/daily-attendance.spec.ts`, `tests/real/attendance.real.test.ts`. No engine or schema change was needed.

**Verified by:** acceptance check 6. A hand-counted small file; the sample against counts worked out from its text, and against the list-of-absences sample; the real export against counts taken from the workbook cells for the quarter, each month and each day of the week. No name or student ID appears in the report or its HTML export.

## M12: One Attendance choice that recognises the file

- [x] Done

Asked for after M11: keep all three attendance report types, and have the app tell their files apart.

**Builds:** an optional `family` on a template (name, order, what its kind of file is called, and the text for the shared card). Step 1 shows one card per family, with every period any member offers. On the Data step, each new file or sheet is checked against every member: the one whose required columns are all found by name is used, the app says which it took the file for, and a "Read this file as" list lets the user overrule it. A file one required column short of a member is offered as that member; anything further off is not guessed at. The period asked for on step 1 is remembered, so a summary (whole file only) followed by a dated file goes back to it. Saved data of any member is listed before a file is added, and opens as its own report type.

**Files:** `src/templates/family.ts`, `src/templates/schema.ts`, `src/App.tsx`, `src/ui/TemplatePicker.tsx`, `src/ui/UploadScreen.tsx`, `src/styles/app.css`, the three attendance templates, `tests/family.test.ts`, `tests/e2e/attendance-recognition.spec.ts`, `tests/e2e/attendance.spec.ts`, `tests/e2e/daily-attendance.spec.ts`, `tests/real/attendance.real.test.ts`.

**Verified by:** each of the three samples, and each of the three real exports, is read by exactly one member and recognised whichever member was current. Browser tests take each sample through the one Attendance choice, replace one kind of file with another, add a file that is not attendance, overrule the choice, and reopen saved data of another kind.

## M13: Retention report

- [x] Done

Asked for after M12, with a real retention workbook as the sample: a high-level report for the director of admissions, to plan next year's enrolment.

**Builds:** `templates/retention.json`, one view for the whole list. Key figures (on the list, projected to leave, attrition rate, returning students, new students needed), a best and worst case, a planning table of opening enrolment by attrition rate and new students, the list by division, grade and likelihood, schools being considered, what the notes say most often, students added by month, and counts of transcript requests, withdrawals and retention actions. Enrolment, the graduating class and the target are typed in; without them the list is counted and nothing is forecast. The template has no field for a student name, and action text is only counted.

**Engine and app changes:** the five vocabulary items above (typed-in numbers, split values, what-if table, own dates in a whole-file view, plain decimals). A workbook now opens on the first sheet the report can read by its column names, not on its largest sheet.

**Files:** `templates/retention.json`, `samples/retention-sample.csv`, `scripts/make-retention-sample.ts`, `src/report/blocks/WhatIf.tsx`, `src/templates/schema.ts`, `src/engine/evaluate.ts`, `src/engine/derive.ts`, `src/engine/format.ts`, `src/report/ReportPage.tsx`, `src/report/ReportView.tsx`, `src/report/page.css`, `src/App.tsx`, `tests/retention-report.test.ts`, `tests/e2e/retention.spec.ts`, `tests/real/retention.real.test.ts`, `tests/fixtures/made-up-retention.xlsx`.

**Added after the gate:** the workbook's own summary groups divisions by grade, and three of its rows have a Division that does not match the Grade. Ryan asked for both. The table by division stays as typed; a second table by each grade's usual division appears only when some student is off, with a sentence saying how many. It uses the three vocabulary items added last above. The made-up sample now has two such students.

**Verified by:** acceptance check 7. A hand-counted list of six students, and one of ten with mismatched, tied and blank divisions; the real workbook's division totals, which the by-grade table matches; the sample against counts worked out from its text; the real workbook against its own summary sheet (the whole list, the rate, returning students, new students needed, and grade by grade). No name and no action text reaches the page or the HTML export.

## M14: Footer, light and dark switch, and a visual refresh

- [x] Done

Asked for after M13: the school's usual footer, a switch between light and dark, and a look informed by piktochart.com and zoho.com.

**Builds:**

- **Footer** under every screen of the app: "© (this year) Carolina Day School · Technology Office" and "Built by Pixel and Pines Labs". The year is the current one. It is part of the app, so it does not print and is not in the exported HTML.
- **Light and dark switch** in the top bar. Until it is used the app follows the computer's setting; after that the choice is kept in the browser's local storage. A small script (`public/theme.js`) applies a saved choice before the page is drawn, so the other mode never flashes first. The report page stays white in both.
- **Visual refresh of the app frame**, not the report page. From Piktochart: dark navy-purple ink in place of near-black, a teal accent in place of blue, a pale tinted band behind the top of each screen, white cards with a soft shadow that lift on hover, 8px buttons. From Zoho: a lighter, tighter heading with a short accent rule under it, small uppercase labels, more air and fewer heavy borders. The dark mode is rebuilt around the same navy-purple. Colour values are in `src/styles/tokens.css`; the rules are in `design/DESIGN.md`.

**Not changed:** the six report colour schemes, the charts, the report page's type, and every figure.

**Files:** `src/styles/tokens.css`, `src/styles/app.css`, `src/report/review.css`, `src/export/print.css`, `src/ui/theme.ts`, `src/ui/SiteFooter.tsx`, `src/ui/TopBar.tsx`, `src/ui/Icon.tsx`, `src/App.tsx`, `index.html`, `public/theme.js`, `design/DESIGN.md`, `tests/theme.test.ts`, `tests/e2e/design.spec.ts`.

**Verified by:** acceptance check 14. Every text colour is checked against every surface it sits on for 4.5:1 contrast, in light and in dark, and the two copies of the dark values are checked to be the same (`tests/theme.test.ts`). In the browser: the footer on each step and on Your data, hidden in print, absent from the export; the switch by mouse and keyboard, remembered after a reload, starting from a computer set to light and one set to dark; the report page still white in dark mode. The no-outside-requests test still passes with the new script.

---

## M15: Fixes from the Phase 4 review

- [x] Done

The review found one high-severity fault, seven medium ones and a batch of small ones. All were approved for fixing at the review gate.

**Fixed:**

- **A later export replaced saved data** for five of seven report types. Daily Attendance now adds to what is saved, matching rows on student ID and date together. The four snapshot files still replace, because nothing tells their rows apart; the app says so before saving, and the scope and README now say so too.
- **IT Tickets said 100% "no agent reply logged"** when the agent replies column was not matched. A metric can now name the columns it `needs`; without them it has no value, its table column is left out and its sentence is not written.
- **A chance of leaving written as "50%"** was read as 50. A `share` field reads 50%, 50 (in a column of whole numbers) and 0.5 as a half, and leaves blank what cannot be a share.
- **Name columns were matched automatically** when the file's header was the field's own label. Name fields are `matchByHand`.
- **"This session only" left traces.** The report's wording, settings, colour scheme and last-opened period were written to browser storage whatever the data's setting. They are now held in memory with the data.
- **Four IT Tickets columns were saved and never used** (priority, category, contact email, private note count). They are no longer fields.
- **Part of a period was compared with a whole one.** The engine's `comparable` test refuses a count or a total unless both periods are whole (the data starts no later than the period and runs into its last day). Tiles, `{trend:…}` sentences and the drafter's input all use it. Any Spreadsheet has wording without a comparison to fall back on; a fact can carry an `otherwise` sentence.
- **A third chart series was always green**, in every scheme. Each scheme now has four series colours, checked pair by pair; Grayscale uses four greys and hatches the second and fourth.
- **Redraws were slow on a large file.** The engine keeps each answer it has worked out. On 48,000 rows a redraw fell from about 1.3 seconds to about 10 milliseconds.
- **Small ones:** the Any Spreadsheet annual table showed last year twice; retention figures went negative when the graduating class was typed larger than the school (now blank); a restored backup could be deleted the next time the app opened; an edited sentence kept old figures silently when the report stopped writing it (now a notice with "Remove it" and "Keep mine"); a number setting could not be cleared and retyped; a daily attendance code in no list was counted as present without a word (now named in the report, with a "codes that count as present" list); browser tests named after old acceptance-check numbers.
- **Repository contents:** totals from the real exports that were written into `tests/real/` now come from `.local/real-expected.json`, which is not in the repository.

**Scope changes recorded in `SCOPE.md`:** GitHub Pages hosting and "Pick up where you left off" as decisions; acceptance checks 9, 10 and 12 reworded to what is true and tested.

**Also settled by the first fix:** a daily file that lists the same student twice on one day. Rows are now matched on student and day, so the last such row is kept and the save summary counts the repeats.

**Moved to `LATER.md`:** retention notes shown word for word as chart labels, day-first dates, and adding to saved data for the snapshot files.

**Files:** `src/templates/schema.ts`, `src/data/mapping.ts`, `src/data/merge.ts`, `src/data/datasets.ts`, `src/data/backup.ts`, `src/data/useReportState.ts`, `src/data/useDatasets.ts`, `src/engine/evaluate.ts`, `src/engine/facts.ts`, `src/report/schemes.ts`, `src/report/ReportPage.tsx`, `src/report/ReportView.tsx`, `src/report/EditableText.tsx`, `src/report/drafter.ts`, `src/report/blocks/KpiTiles.tsx`, `src/report/blocks/DataTable.tsx`, `src/ui/UploadScreen.tsx`, `src/ui/DatasetScreen.tsx`, `src/ui/SettingsPanel.tsx`, five of the seven templates, `tests/fixes.test.ts` and the tests each fix touched.

**Verified by:** `tests/fixes.test.ts` (one block per fault), the scheme tests (every pair of the four series in every scheme), a browser test that a session-only report writes nothing to storage, and the full unit and browser suites with and without the real exports.

---

## M16: Questions, part 1: matching a question to a figure and writing the answer

- [x] Done

Asked for after M15: the person building a report types questions, and the report answers them. This milestone is the part with no screen: given a question, a report and a period, it says which figure the question is about and writes the answer. It is built and tested first because everything else rests on whether the matching is good enough.

**Builds:**

- **Words a figure answers to.** A metric in a template can carry `asks`: other words people use for it ("absences", "days missed", "away" for Days absent). A metric's own label always counts. The figures a question can be answered from are the key figures of the view on the page plus any metric with `asks`, so helper metrics that are never shown are not offered.
- **The matcher.** The question is put in lower case, stripped of punctuation and small words, and its words are cut back to a stem (absences, absent and absence meet). Each figure is scored by the words and phrases of its label and `asks` that the question holds; a longer phrase counts for more than a single word. The best score wins; a tie goes to the figure that comes first among the key figures; no score means no match. The result also says which period to compare with (the one before, or the same period a year earlier for "last year", "a year ago", "year over year") and whether the question is one the numbers cannot answer (it opens with why, or asks what to do: "what should", "how can", "what next").
- **The answer.** One sentence from the engine's own figures: the figure for the period on the page, the figure it is compared with, the direction and the change in the figure's own units ("Days absent in November 2026: 412, up from 380 in October 2026 (+32)."). It uses the engine's `covers` and `comparable` tests, so it has four other wordings: a total for part of a period is given without a comparison and says why; a period the data does not reach is said to be out of reach; a file with no dates has no earlier period and says so; a figure with no value yet (a rate that waits on enrolment) says what is missing. Formatting is `formatValue` and `formatChange`, the same as the tiles, so an answer cannot disagree with the tile beside it.
- **Through the drafter.** `Drafter` gains `answer(question, engine, period)`, and the rule-based drafter calls the matcher. A later drafter could answer another way without the page changing.
- **A template check.** Two metrics in one template may not list the same word under `asks`; the template is refused with the place and the word.
- `asks` added to two templates as the worked examples: Daily Attendance and IT Tickets.

**Files:** `src/engine/questions.ts` (new), `src/engine/words.ts` (new), `src/templates/schema.ts`, `src/report/drafter.ts`, `templates/daily-attendance.json`, `templates/it-tickets.json`, `tests/questions.test.ts` (new), and the "Template vocabulary" list above.

**Settled while building:**

- **The scoring.** A wording the question holds in full (every word of a figure's name, or of one of its `asks`) scores two for each word. Failing that, a single word of a figure's name counts only if no other figure uses it, so "students" alone does not pick between five figures about students. A word written exactly as the question has it adds a quarter: that is what tells "tickets are open" (the backlog) from "tickets were opened".
- **The word reader is its own small file** (`src/engine/words.ts`), so the template checks can use it without pulling in the engine. It leaves out small words, the names of periods ("month", "year") and the words for moving ("up", "fell"). "no", "not", "on" and "within" are kept, because they change the figure: "no absences", "on time".
- **A monthly average answers to the words of what it averages.** The quarterly and annual IT pages show tickets per month, so "did ticket volume go up?" is answered there with tickets per month, which is the fair comparison for a quarter that is not over.
- **The template checks** compare wordings as written, not cut back, and also refuse a wording that is the name of another metric or is made of small words only. The check tests are in `tests/questions.test.ts`, not `tests/schema.test.ts`.
- **No rules for single questions were needed**, so the stop point in "Order and dependencies" was not reached. Two questions in the first run went to a different figure than first written down; in both the matcher's figure was a fair reading, and one more general wording ("days of school missed") settled the other.

**Known limits, for the review:** a question about two figures is answered from the better match only. A question whose words fit nothing gets no answer ("Did we hit our target?" names no target, and two figures have one). "Is there no change in absences?" would be read as "no absences". Each of these shows on screen as the wrong figure, or none, under "Answered from".

**Verified by:** `tests/questions.test.ts` (64 tests). A table of 43 questions for the two templates, each with the figure it must match, the period it must compare with and whether it is a why question, including questions that must match nothing. Answers on the made-up samples checked against `engine.value` for both periods. One test for each of the four other wordings: a year so far against a whole year, the first period in the file, a file with no dates, and a rate before enrolment is typed in. A template with the same word under two metrics is refused. A sweep writes an answer for every figure in every view of both reports, for up to six periods, and checks each against the engine: the value is the tile's, and a direction is given exactly when the tile would give one. The full unit suite passes with and without the real exports (498 tests).

**Routing:** opus, high effort, main thread. Matching rules are design judgment, and the fair-comparison wordings have to agree with the engine.

## M17: Questions, part 2: the Review panel, the page section and saving

- [x] Done

**Builds:**

- **Saved questions.** The report's saved state gains a list of questions: an id, the text, and the figure chosen for it when the user has overruled the match ("no figure, I will write it" is one of the choices). They are saved per report, beside settings and colour scheme, so they apply to every period and all three views. Functions to add, reword, remove and set the figure; removing a question also removes its reworded and written answers from every period. A report with questions is not "pristine", so it is listed under "Pick up where you left off" and kept. Backups already carry any field of a report's state; a test confirms questions survive a backup and restore.
- **"Questions to answer" on the Review rail**, between Colours and Targets and rules. A box to type a question and an Add button, up to eight. Each question in the list shows the figure it was answered from ("Answered from: Days absent") as a menu of the figures to choose from, with "No figure: I will write the answer" last, and a Remove button. A question with no match says "No figure found for this question" and shows the same menu. Rewording a question is done here, not on the page.
- **"Questions this report answers" on the page**, straight after the summary and before the first block. Each question is a heading with its answer under it. The drafted answer is an `EditableText`, so rewording, "Reset to auto" and the "numbers changed after you edited it" notice come with it. A why or what-next question, or one set to "no figure", also has a box marked "Yours to write". On the finished page (Export step, PDF, HTML) a question appears only if it has an answer: a why question nobody wrote under is left off, and so is the whole section when nothing is left. The section title is editable like other section titles.
- **Print.** A question is not split from its answer across pages.
- **Wording in "Your data".** The Report edits card says questions are among what is kept.

**Files:** `src/data/reportState.ts`, `src/report/blocks/Questions.tsx` (new), `src/ui/QuestionsPanel.tsx` (new), `src/report/ReportPage.tsx`, `src/report/ReportView.tsx`, `src/report/page.css`, `src/report/review.css`, `src/export/print.css`, `src/ui/YourDataPanel.tsx`, `tests/reportState.test.ts`, `tests/e2e/questions.spec.ts` (new).

**Settled while building:**

- **The "Answered from" menu has one more choice than planned.** Its first line is the match ("Days absent (matched)", or "No figure found"). Once the user has chosen a figure, that line reads "Match from the question's words" and takes the question back to matching. Without it, a choice could not be undone.
- **The rail scrolls on its own** when it is taller than the window. It stays in view beside the page, and eight questions made it longer than a laptop screen, so its last controls could not be reached.
- **A question's wording is changed on the rail only.** On the page it is a plain heading, the one text there that cannot be clicked and retyped. A question belongs to every period, and text edited on the page belongs to one.
- **A why question shows its figures and the written answer together** on the finished page, once there is a written answer. Without one, neither is shown.
- **"Pick up where you left off" needed no change.** It lists every report that has been opened on saved data, so a report with questions was already listed.
- **Printing straight from Review** leaves out an unanswered why question, the same as the Export step does.

**Verified by:** acceptance checks 15, 16 and 17 as browser tests on the Daily Attendance sample: a question is answered and its figures equal the tile's for this month and the one before; the question is there after a change of period and after a reload, answered from the new period; a reworded answer stays with its month and resets; a session-only file leaves no question in browser storage after a reload; a why question shows the figures and a box, appears in the HTML export once written and not when cleared; a question that matches nothing adds nothing to the page until a figure is picked. Unit tests for the state functions, including that removing a question clears its answers in every period. The panel worked by keyboard alone: eight questions typed and added with Enter, the limit reached, the last one removed. A print-view test for what is left off. The whole unit suite (505 tests, with the real exports) and the whole browser suite (83 tests) pass.

**Routing:** sonnet, medium effort, main thread. The spec is this section and M16's functions.

## M18: Questions, part 3: the other five templates, and the guide

- [x] Done

**Builds:** `asks` for the figures of Department Budget, Division Attendance, Attendance Summary, Retention and Any Spreadsheet. Only plain, public words: no school names, system names or internal terms. Retention and Attendance Summary have no dates, so their answers give the figure and say there is no earlier period; the test covers that wording on both. A "Questions" part in the README: how to type one, what kinds are answered, what "Answered from" means, and what the app will not do. The items the scope left out are in `LATER.md`.

**Files:** `templates/department-budget.json`, `templates/division-attendance.json`, `templates/attendance-summary.json`, `templates/retention.json`, `templates/generic-spreadsheet.json`, `tests/questions-attendance.test.ts` (new), `tests/questions-other.test.ts` (new), `tests/support/questions.ts` (new), `tests/questions.test.ts`, `tests/e2e/questions.spec.ts`, `README.md`. `LATER.md` already held the left-out items from the plan gate.

**Settled while building:**

- **The question tables are in a file per group of templates**, not one file, so the two subagents could work at once. The helpers they share are in `tests/support/questions.ts`.
- **Neither group needed a rule for a single question.** Two wordings were refused by the template check and left out: "attrition rate" for Retention's projected rate, because another figure is named Attrition rate (the question is still matched, on "attrition"), and "classes missed" for Attendance Summary, because it is the figure's own name.
- **Not given words:** in Retention, the two helper counts both named "Students", and the by-division and added-to-list helpers. They are not on the page as figures of their own.
- **Any Spreadsheet has loose words by design** ("amount", "cost", "rows", "average"), because the template does not know what the file is about.

**Verified by:** the question tables now cover all seven templates: 121 questions, each with the figure it must match or none, with at least one for every key figure. A test that each key figure in every view of the five new templates is matched by a question made from its own label. Answer tests for the no-dates wording on Attendance Summary and Retention, the typed-in-number wording on Division Attendance and Retention, and a budget answer against the tile's value. Two browser tests ask questions of a budget report and of a retention report. The full unit suite (592 tests, with the real exports) and the full browser suite (85 tests) pass.

**Routing:** two sonnet subagents in parallel, medium effort: one for the two attendance templates, one for Budget, Retention and Any Spreadsheet. Each returns the words it added and its test results. Main thread writes the README and runs the suites.

## After M18: review

One reviewer subagent on opus with fresh context, given the "Questions the report answers" parts of `SCOPE.md` and the diff from M16 to M18 only. It reports bugs, missed acceptance checks (15 to 17) and scope creep.

## M19: Fixes from the review of the questions feature

- [x] Done

The review found two high-severity faults, two medium ones and four small ones. Each was first written as a failing test.

**Fixed:**

- **A helper figure was offered as an answer.** In Division Attendance, "What is the absence rate?" was answered "942.9%" from a per-student helper that means nothing for the whole school. It no longer has question words. A test now goes through every figure a question can reach, in every template and view, and fails on a percent outside 0 to 100 (spending against a budget may pass 100).
- **Equal scores went to whichever figure came first.** "How much of the budget is left?" was answered with the budget, and "How many tickets are still unresolved?" with tickets opened. Equal scores are now settled in a fixed order: a wording whose words belong to one figure alone, then a wording that holds the thing being counted ("how many days"), then the wording fewer figures share, then page order. Hours and minutes are small words, so "median time to resolve" finds "Median hours to resolve".
- **"No" and "not" turned a question into its opposite.** "How many students have no follow-up?" was answered with the students who have one. A question with such a word is matched only to a wording that has one too. "Or not" at the end of a question does not count. A figure's name must have at least half its words in the question to match in part.
- **A question asking for a rate was answered with a count.** It is now matched only to a figure written as a percent, and "rate", "share", "average" and "median" on their own no longer find a figure by its name.
- **"Which", "who", "most" and "per" questions got a total with nothing to say it was not the answer.** They are now yours to write: the figure, if one fits, and a box.
- **The rail said a question was not on the page when it was.** A why question with no figure is on the page with a box, and the rail now says that.
- **A damaged backup could stop the Review step from opening.** A backup's questions are checked for shape, length and number when it is read, and a bad file is refused with the usual message.
- **The figure menu's spoken name left out the words on the screen.** It now reads "Answered from, question 1".
- **Tests that were thinner than the acceptance checks.** The session-only test now rewords a question and an answer and changes month, then looks in every browser store, not only the reports store. The print test now writes an answer and checks that it prints from Review and from Export.

**Not changed, and noted for the summary:** four things the review called additions beyond the scope's wording, all small and all kept: the section title can be reworded, a question can be reworded in the rail, an answer says which typed-in number a figure is waiting on, and the rail scrolls when it is taller than the window.

**Known limit, in the README:** a question about one group ("absences in Grade 9") or one needing two figures is still answered from the whole-period figure its words fit. `LATER.md` holds the real fix.

**Files:** `src/engine/questions.ts`, `src/engine/words.ts`, `src/data/backup.ts`, `src/ui/QuestionsPanel.tsx`, `src/report/blocks/Questions.tsx`, `templates/division-attendance.json`, `templates/it-tickets.json`, `tests/questions-fixes.test.ts` (new), `tests/questions-other.test.ts`, `tests/e2e/questions.spec.ts`, `README.md`, `SCOPE.md`.

**Verified by:** `tests/questions-fixes.test.ts` (one block per fault), the question tables for all seven templates, and the full unit and browser suites with the real exports.

## M20: Illness Tracking, part 1: reading the nurses' workbook

- [x] Done

Asked for after M19: a report for the nursing department from the tracking workbook they keep. This milestone is the data step only. The workbook has a tab for each month and a title line above the headings, and the app today reads one tab and takes the first filled row as the headings. Nothing about illness is built here, so it can be checked on its own: the right rows come out, and no other report type reads its file differently.

**Builds:**

- **Two things a template can ask for**, both off unless asked: `titleLine` (the headings may sit under a title line) and `everyTab` (read every tab that has the report's columns as one set of rows).
- **Finding the heading row.** Where the first filled row has one filled cell and the row under it has several, the first is a title and the second is the headings. A sheet read this way is kept beside the ordinary reading, and used only for a template that asks.
- **Every tab together.** Each tab's columns are matched to the template's fields on their own, by the same matching the data step already uses, because headings differ from tab to tab. Tabs with the required columns and at least one row are joined into one table whose columns are the template's fields. The workbook's list of sheets gains a first choice, "All N tabs together", chosen to start with. One tab can still be picked and matched by hand.
- **Saying what was read.** The data step says how many tabs and rows were joined, and names the tabs left out and why: no rows yet, or no column for a required field.
- **A name or notes column has nowhere to go**: a joined table holds only the template's fields.

**Files:** `src/data/parse.ts`, `src/data/combine.ts` (new), `src/templates/schema.ts`, `src/ui/UploadScreen.tsx`, `src/ui/format.ts`, `src/App.tsx`, `tests/parse.test.ts`, `tests/combine.test.ts` (new), `tests/fixtures/made-up-month-tabs.xlsx` (new, made up), `scripts/make-month-tabs-fixture.py` (new, writes the fixture).

**Settled while building:**

- **The file is read once, and each report type is handed its own reading of it.** Every sheet is read the ordinary way, and also under its title line where it has one. A report type that asks for neither thing gets the file back untouched, which a test checks, so the other seven read exactly as before.
- **The joined rows are a sheet like any other.** Their columns are named after the template's fields, so the column matching that follows has nothing to fix, and the rest of the data step did not change.
- **The joined sheet is offered whenever at least one tab fits**, even one, so the data step looks the same in August as in May.
- **A field the user must match by hand is never carried into the joined rows.** That is the guarantee M22 leans on for names.
- **The workbook reader takes spaces off the ends of text** ("lice " is read as "lice"), which is one less thing for the illness rules to allow for.
- **The browser test moved to M22.** No report type in the app asks for either thing yet, so there is nothing to click. In its place the data step was run in a browser against a stand-in report type that was added for the run and then removed: it joined two tabs into seven rows, named the three tabs left out and why, matched both required columns, showed no name or note, and built a report. Acceptance check 18 is the browser test, in M22.
- **The fixture is written by a small Python script**, because nothing in the project writes a workbook. M22 decides how the sample workbook is written.

**Verified by:** `tests/parse.test.ts` (a title line, empty lines under it, a tab set up and not filled in, no title line, a one-column sheet, a title with nothing under it, a CSV). `tests/combine.test.ts` (headings that differ between tabs, a tab with no rows, a tab of something else, an empty tab, one tab with rows, a field missing on one tab, the sentences the data step says). The full unit suite (642 tests) and the full browser suite (93 tests), both with the real exports, pass unchanged.

**Routing:** sonnet, medium effort, main thread. The rules are written down above and the work is in two files. `/clear` after the gate.

## M21: Illness Tracking, part 2: whole-word rules and clusters

- [x] Done

The two things the template format cannot say yet. Built and tested on small made-up rows, with no screen of their own beyond the rules panel.

**Builds:**

- **Rules that match whole words.** `keywordClass` finds a keyword inside a longer word, which is right for ticket subjects and wrong for a grade: "k" is inside "key" and "staff". A new derived field, `wordClass`, uses the same kind of rules and the same panel, but a keyword counts only as a whole word, or as whole words in a row for a keyword of several. It tidies the grade column into a grade, groups grades into divisions, tells staff from students, and reads the notification column ("Yes-11/9" is a yes).
- **What no rule matched, beside the rules.** The rules panel already lists wording that fell through a `keywordClass`; it does the same for `wordClass`. The Review rail says how many entries have a value no rule matched, so an unrecognised grade is noticed without opening the panel.
- **Clusters.** One function finds them: rows that share two fields (illness and grade), dated within so many days of each other, at least so many of them, with named groups left out. Runs that overlap are one cluster. A cluster belongs to every period one of its rows falls in.
- **A `clusters` metric and a `clusters` block.** The metric is the number of clusters in the period, for a tile, a written fact and a typed question. The block is the list: the two groups, how many, first and last date, and how many of the rows pass a named test (covered by a notification). Both read the size and the number of days from settings.

**Files:** `src/engine/derive.ts`, `src/engine/clusters.ts` (new), `src/engine/unmatched.ts` (new), `src/engine/evaluate.ts`, `src/templates/schema.ts`, `src/report/blocks/Clusters.tsx` (new), `src/report/ReportPage.tsx`, `src/ui/SettingsPanel.tsx`, `src/report/ReportView.tsx`, `tests/engine/wordClass.test.ts` (new), `tests/engine/clusters.test.ts` (new), and the "Template vocabulary" list above.

**Settled while building:**

- **Whole-word matching is a choice on `keywordClass`, not a new kind of field.** `match: wholeWords` on the existing rules. The rules panel, its counts and its list of what fell through then work with no change, and the seven existing templates, which do not ask, match as before (a test checks it).
- **What a word is.** Text is split at anything that is not a letter or a digit, so "K-staff" is "k" and "staff", and "N/A" is "n" and "a". A keyword of several words matches where they stand in a row. Where a field reads two columns, a keyword never starts in one and ends in the other.
- **Within 7 days means seven days in a row, first and last counted.** The 3rd to the 9th is a cluster; the 3rd to the 10th is not. Only the day counts, not the time.
- **Runs that share a row are one cluster, and it may outlast the rule.** Entries on the 1st, 2nd, 3rd, 8th and 9th are one cluster of five over nine days: each three in a row are within seven. Two runs with a gap no run bridges are two clusters.
- **A cluster is shown whole in every period it touches.** One that runs from 28 November to 1 December is in November's list and December's, with the same count and dates in both. A year counts it once.
- **The count of clusters is a total**, so a month that is not over is not called up or down on a whole one, like every other count.
- **Groups are left out by the metric's own `where`**, which the template format already had, not by a new list. Rows with nothing in a shared field form no cluster.
- **The notice of unmatched values is asked for by the rules** (`flagUnmatched`). It counts rows with something written that no rule matched, names up to five of the values, and goes when a rule is added. An empty cell is not counted. IT Tickets, whose "Other" is expected to be large, does not ask.
- **The clusters table needed no print rules of its own.** It is drawn as the other tables are.

**Verified by:** `tests/engine/wordClass.test.ts` (13 tests): every way of writing a grade in the attached workbook's shape, with made-up values; a programme name beginning with K; "K" beside "staff"; keywords of several words; the notification column; a field read from two columns; the unmatched values and their going away; the old matching kept. `tests/engine/clusters.test.ts` (25 tests), each expected answer worked out in the test: at the size and one under; at the days and one over; several on one day; time of day; overlapping runs; two runs apart; illness and grade kept apart; capitals and spaces; rows with no date or no group; a cluster across a month's end in both months and once in the year; the rule changed to 3 within 10 days, to 4, and to 5; a left-out group; no grade column; the template checks. The same things were then looked at in a browser with a stand-in report type that was added for the run and removed: the tile, the list in three months, the empty wording, the notice on the rail and its going away, a typed question answered from the count, the rule changed to 10 days, and the print view. The full unit suite (680 tests) and the full browser suite (93 tests), both with the real exports, pass.

**Routing:** opus, high effort, main thread. What counts as one cluster, and which period it belongs to, are judgment calls that the acceptance check depends on. `/clear` after the gate.

## M22: Illness Tracking, part 3: the template, the sample and the guide

- [x] Done

**Builds:**

- **`templates/illness-tracking.json`**, in monthly, quarterly and annual views, held for the session only by default. Fields: date notified and diagnosis or symptoms (required), grade and notification email (optional). No field for a name, for notes or for symptom onset.
- **Its rules, all changeable:** illness groups (flu and COVID before fever, so "Fever (likely Flu A)" is flu), grades, divisions, who counts as staff, and the cluster size and days. Only general words go in the template. A school's own programme and building names are typed in on the Review step.
- **Its page:** tiles for entries, students, staff, entries notified and clusters; entries week by week; tables by illness group, by grade, by division, and illness against grade; the clusters list; written facts, among them the busiest illness and grade; the editable summary and next steps. Tables by grade and division are left out when the file has no grade column.
- **Question words** for its figures, with a table of questions and the figure each must match.
- **A made-up sample workbook**, `samples/illness-tracking-sample.xlsx`, written by a script in `scripts/`: a tab per month, a title line, headings that differ between tabs, a name and a notes column of made-up text that must never appear, a run of four in one grade inside a week, a run of three spread over more than seven days, and one grade value no rule knows. None of it is copied from the attached file.
- **The guide:** the README's list of report types and a part on Illness Tracking: what is read and what is not, how the rules work, what a cluster is and is not, and who the report is for.

**Files:** `templates/illness-tracking.json` (new), `scripts/make-illness-sample.ts` (new), `samples/illness-tracking-sample.xlsx` (new), `tests/illness.test.ts` (new), `tests/support/illness.ts` (new), `tests/questions-other.test.ts`, `tests/e2e/illness.spec.ts` (new), `tests/engine/wordClass.test.ts`, `README.md`, `package.json`, and three small changes to what M21 built: `src/templates/schema.ts`, `src/report/blocks/Clusters.tsx`, `src/engine/unmatched.ts`.

**Settled while building:**

- **Staff is a grade rule, and it comes first.** "K-staff" and "MS Staff" land under "Staff" because that rule is tried before Kindergarten. An entry is for staff when its grade lands there, so "who counts as staff" is changed by editing that one rule. There is no second list to keep in step.
- **A division is read from the grade as written and from the tidied grade.** "3rd" is Lower School through "Grade 3"; "MS Staff" is Middle School through "MS"; plain "Staff" and "N/A" are "No division given". A school's own names for buildings and programmes are added to these rules by the user.
- **The notice is about divisions, and one step clears it.** A grade value no division rule knows is counted under "Other" in both tables and named beside the report. Adding it to a division clears the notice and moves the count, which is what acceptance check 21 asks. Giving it a row of its own in the grade table is a second, optional step (a new grade rule). The notice now names the column the value was written in ("Grade"), not the field the rules feed.
- **An unrecognised grade is never printed as written.** Only names that come from a rule reach the report. Whatever else is typed in the grade column shows in the app beside the rules, and not on the page or in an export.
- **Notified is a rule too, and "no" is tried first.** The notification column is read by whole words: "N", "No" and "N/A" are no; "Y" and "Yes-11/9 K families" are yes; an empty cell is not stated. This replaces "starts with Y" from the scope with something the user can change, and where a cell says both, it counts as not notified, because overstating what families were told is the worse mistake.
- **Fever is the last illness rule, not the fourth.** An entry with a named illness or a more telling symptom goes there first ("Fever (likely flu)" is Flu, "fever and vomiting" is Stomach illness). Fever is what is left when fever is all that was written. Pink eye and the like fall under "Other or not stated" until the user adds a rule, as the scope's starting list has no group for them.
- **Tables run largest first, grades included.** The grade table and the grade-by-illness table are in the same order, so the place to look is at the top. Narrow tables head the notification column "Notified"; the caption says what it means.
- **The year's page compares with nothing.** The workbook is one school year, so the yearly tables have no column for the year before, which would always be empty.
- **A week is shown whole.** The weekly chart for a month includes the days of its first and last week that fall in the neighbouring months, as the attendance reports do.
- **The clusters table leaves out "covered by a notification" when the file has no notification column**, where it would have read "0 of 4" for every cluster. This is a `needs` on the block's extra column.
- **The sample workbook is written in Node**, with a small writer in the script itself and `fflate` (already installed for reading workbooks, now named as a development dependency) to zip it. It is the same bytes on every run, and `npm run samples` writes it with the others.
- **The sample script is the main thread's, not a subagent's.** Its rows had to be designed together with the rules and the cluster checks. One subagent wrote the hand-count test and one the guide and the question table.
- **A made-up grade value in an M21 test was replaced** ("K8" by "K12"), because the first was a value from the attached workbook.

**Verified by:** `tests/illness.test.ts` (8 tests) reads the sample workbook tab by tab with its own lookup tables, apart from the engine, and its counts for November agree with the engine on every figure of acceptance check 19; changing one lookup makes it fail. `tests/e2e/illness.spec.ts` (5 tests), one for each of acceptance checks 18 to 22: the workbook loads as kept with four things to match and no more; the figures, tables and sentences for November; the flu cluster found and the strep run not, then both at 3 within 10 days, then neither at 5; "tummy" added to Stomach illness and "bridge class" to Lower School, with the counts following and the notice gone; no name or note on the page in any month, with the rules open, in print, in the web page file, or in any browser store before or after a reload. 15 questions in `tests/questions-other.test.ts`. The attached workbook was loaded once in the built app and not copied: 66 entries from five tabs, five empty tabs named as left out, both required columns matched, two grade values named in the notice, and a monthly and a yearly report built. Full suites with the real exports: 704 unit tests and 98 browser tests pass.

**Routing:** opus, medium effort, main thread for the template and its tests. Two sonnet subagents in parallel, medium effort: one writes the sample script and the hand-count test, one writes the README part and the question table. Each returns what it added and its test results.

## After M22: review

One reviewer subagent on opus with fresh context, given must-have 8 and acceptance checks 18 to 22 of `SCOPE.md` and the diff from M20 to M22 only. It reports bugs, missed acceptance checks and scope creep, and looks hardest at two things: whether a name or a note can reach the page, the export or browser storage by any path, and whether any other report type now reads its file differently.

## M23: Fixes from the review of Illness Tracking

- [x] Done

The review found one high-severity fault, four medium ones and five small ones. It found no change to how any other report type reads its file, matches its rules or computes its figures.

**Fixed:**

- **A name or a note could still be matched and shown on the data step.** Choosing one month's tab in place of "All tabs together", or loading a workbook of one tab or a CSV, offered every column of the file for matching and showed them in the preview. A report type that reads every tab now gets the joined rows and nothing else, for ten tabs, one tab or a CSV: the tabs themselves are no longer a choice. Only when no tab has the required columns under a name the report knows are the tabs offered, to be matched by hand, and then the preview shows only the columns matched so far, and nothing until one is.
- **The illness rules misfiled common wording.** "Stomach flu" and "push fluids" were Flu, and "cold sore" a cold. The illness rules now match whole words, a named illness still comes before a symptom, and Stomach illness is tried before Flu. Strep is tried before both. The help beside the rules says what they cannot do: "negative" and "not" are not understood.
- **Notified went by the wrong word.** "Yes - not all families" counted as not notified because "no" and "not" were tried first anywhere in the cell. The template format has a third way to match, `firstWords`: a keyword counts only where the text begins with it. That is the scope's own rule, "starts with Y or Yes", and it can still be changed.
- **Clusters formed where there is no grade.** Three flu entries among staff of three divisions, or under "Other" or "No grade given", were listed as a cluster. Those three never form one now, as the scope says "in one grade". So that this does not hide a real one, a grade value no grade rule knows is named in a notice of its own until it has a grade.
- **The notice now names the list of rules to add to.** There is one for "Grades" and one for "Divisions". Giving a value a division clears the second and moves the count (acceptance check 21); giving it a grade clears the first.
- **Odd numbers in the cluster rule.** A size of 0 or 1, or 0 days, was read as 2 and 1 while the page printed what was typed. A number setting can now have a least value and be whole numbers only, and the box takes the number the rule can use.
- **A summary tab could be read as entries.** The report no longer takes a column called only "Date" or "Illness".
- **The hand count covered one month and copied a quirk.** It now counts every month, and has a table of its own for where staff are counted: in the division their entry names, and in none when it names none.

**Looked at and left:**

- A steady trickle (one entry every three days) is one long cluster, because runs that share an entry are joined. That is as M21 settled it; the list shows the first and last date.
- Staff counted in the division their entry names. The scope did not ask for it; the workbook records it, so it is kept and now stated in the guide.
- An unrecognised grade is quoted in the notice beside the report. It is not on the page or in an export.
- Pink eye and similar have no starting group. The scope's list of groups is kept; it is in `LATER.md`.
- `scripts/make-month-tabs-fixture.py` needs Python and openpyxl. It writes one test fixture that does not change.
- "Kestrel" and "Bridge class" in tests and the sample are made up. Neither is in the attached workbook.

**Files:** `src/data/combine.ts`, `src/ui/UploadScreen.tsx`, `src/engine/derive.ts`, `src/engine/unmatched.ts`, `src/report/ReportView.tsx`, `src/ui/SettingsPanel.tsx`, `src/templates/schema.ts`, `templates/illness-tracking.json`, `tests/illness-rules.test.ts` (new), `tests/illness.test.ts`, `tests/combine.test.ts`, `tests/engine/wordClass.test.ts`, `tests/e2e/illness.spec.ts`, `README.md`.

**Verified by:** `tests/illness-rules.test.ts`: wording a nurse might type against the group it must land in, the limits stated, what counts as notified, staff and divisions, and where clusters do and do not form. `tests/illness.test.ts` counts every month by hand. `tests/e2e/illness.spec.ts` (8 tests): the preview opened and holding four columns; a CSV with a name and a notes column read as four columns; a file matched by hand showing only what was matched; the two notices and each going; numbers the rule cannot use; and data kept by choice, with its backup, holding no name and no note. The attached workbook was loaded once more and not copied. Full suites with the real exports.

---

## After M9: Phase 4 review

One reviewer subagent on opus with fresh context, given `SCOPE.md` and the diff only. It reports bugs, missed acceptance checks and scope creep.

## Order and dependencies

M0 comes first, because the chosen look shapes every screen. M1 → M2 → M3 → M4 → M5 → M6 are in sequence. M7 and M8 need M4 and can swap order. M9 can happen any time after M6. M10 replaces the attendance half of M8. M11 adds to M10. M12 joins the three attendance types of M10 and M11 into one choice. M13 is a new report type on its own. M14 changes how the app looks and nothing it computes. M15 is the fixes from the review. M16 → M17 → M18 are in sequence, and M19 is the fixes from their review: M16 is the matching and the answers with no screen, M17 puts them on the page and saves them, M18 extends the words to the other five templates. If M16's question table cannot be made to pass without rules for single questions, stop there: that is the sign word-matching is not good enough, and the cheaper fallback is "pick a figure from a list" with no matching. M20 → M21 → M22 are in sequence for the Illness Tracking report: M20 reads the workbook, M21 adds whole-word rules and clusters to the template format, and M22 is the template that uses both. M20 and M21 do not depend on each other, but each has its own gate. If M20 cannot read every tab together without changing how another report type reads its file, stop there: the fallback is for the nurses to keep one tab for the year.

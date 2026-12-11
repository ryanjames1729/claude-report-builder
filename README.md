# Report Builder

Turns a spreadsheet export into a finished report: key figures, charts, tables and sentences written from the numbers. It runs entirely in your browser. No file you load is sent anywhere.

Published at: https://ryanjames1729.github.io/claude-report-builder/

## Using it

The app has four steps, shown across the top.

1. **Report.** Pick a report type, then Monthly, Quarterly or Annual. Attendance is one choice for all three attendance files.
2. **Data.** Choose a CSV or Excel (.xlsx) file. The app matches the file's columns to what the report needs and shows an example value for each. Fix any match that is wrong, choose how long the data should stay, then save.
3. **Review.** Pick the period. Click any text on the page to reword it. On the right you can change the colour scheme, type questions for the report to answer, and change the targets and rules the report uses.
4. **Export.** "Print or save as PDF" opens the browser's print dialog. "Download web page" saves one HTML file that opens on any computer with no network.

The sun and moon switch at the top right changes the app between light and dark. It starts as your computer is set and remembers what you pick. The report page itself is always white, because that is how it prints.

When you load a later export of the same kind, you can add it to what is saved. Where the file can tell one row from another, rows seen before are updated, not doubled: IT Tickets by ticket ID, Daily Attendance by student ID and date together, Any spreadsheet by its ID column when you match one. The other files (a budget, a list of absences, a per-student attendance summary, a retention list) are snapshots with nothing to match rows on, so a later file replaces the saved one. The app tells you before you save. For those, export the whole stretch you want to report on.

A report compares a period with the one before only when the comparison is fair. A count or a total for part of a period (this year so far, a month the file stops in the middle of) is shown without an "up from" or "down from". Rates and averages are still compared.

## Questions the report answers

On the Review step, under **Questions to answer**, type a question and choose **Add question**. The report gains a section, "Questions this report answers", under the summary. A report holds up to eight questions.

- **How a question is answered.** The app has no AI and does not understand the question. It looks for the question's words among the names of the report's figures and answers from the figure that fits best: "Did absences go up from last month?" is answered from Days absent. The answer gives the figure for the period on the page and how it stands against the period before, or against the same period a year earlier if the question says "last year".
- **Check "Answered from".** Each question on the right shows the figure its answer was drawn from. If it is the wrong one, pick another from the menu. This is the one check the app cannot make for you.
- **Why, what to do, and which.** The numbers cannot say why something happened or what to do about it, and the app does not pick out a group, so it cannot say which grade or who. For a question like that, the page gives the figure that fits, if one does, and a box marked "Yours to write". Until you write in it, the question is left off the exported report.
- **No figure fits.** The app says so and keeps the question off the page. Choose a figure, choose "No figure: I will write the answer", or reword the question.
- **"No", "not" and rates.** A question with "no" or "not" in it is answered only from a figure whose name says the same, such as "Students with no absence". A question that asks for a rate or a percent is answered only from a figure that is one. Otherwise the app says no figure fits, so that it does not answer with the opposite of what you asked.
- **Fair comparisons only.** An answer follows the same rule as the rest of the report. A total for part of a period is given without "up from" or "down from", and the answer says why. Attendance Summary and Retention count the whole file, so their answers give the figure and say there is no earlier period.
- **One figure per question.** An answer is one figure for the whole period. "Which division had the most absences?" gets total absences and a box for you to name the division. A question about one group ("absences in Grade 9") or one that needs two figures is answered from the whole-period figure its words fit, so check it reads as you meant.
- **Rewording.** Click an answer to reword it, like any text on the page. To change the question itself, change it in the box on the right.
- **Where they are kept.** Questions belong to the report and are asked again of every period, and of the monthly, quarterly and annual versions. A reworded or written answer belongs to the period it was written for.

## Report types

| Report type | What it needs from the file | What you get |
|---|---|---|
| IT Tickets | A help desk export: ticket ID, subject, created and closed dates, status, assigned agent, first reply time | Opened, resolved and open tickets, reply and resolve targets, topics, and a team scorecard |
| Department Budget | Category, budget, actual. Department and month are optional | Spent and remaining, share spent against time gone, and lines over budget |
| Daily Attendance | Daily attendance records, one row per student per school day: date, attendance code, student ID. Reason is optional | Attendance rate, days absent and late, a weekly trend, each day of the week, reasons, and students chronically absent |
| Division Attendance | A list of absences and tardies, such as the Blackbaud (My CDS) export: date, grade, absence type, last name. First name and reason are optional | Days absent and tardy by division, grade, day of the week and reason, and students chronically absent. Type in the students enrolled in each division to get an attendance rate |
| Attendance Summary | One row of totals per student, such as the Orah export: present days, unexcused and excused absence days. Tardy days and classes missed are optional | Daily attendance rate, days absent and tardy, students with no absence, and students by their own attendance rate |
| Retention | A watch list, one row per student who may not return: chance of leaving (0 to 1, or a percent such as 50%) and grade. Division, date added, status, school being considered, transcript requested, notes and retention action are optional | Students on the list, the number projected to leave, where the risk sits, where families are looking and why. With enrolment and a target typed in: attrition rate, returning students, new students needed and a planning table |
| Illness Tracking | The nurses' workbook as it is kept, a tab for each month: date notified and diagnosis or symptoms. Grade and notification email are optional | Entries by illness group, grade and division, how many were notified, and clusters to look at |
| Any spreadsheet | A date and a category. An amount and an ID are optional | A trend, a breakdown by category, and this period against the last |

Each type comes in monthly, quarterly and annual versions, except Attendance Summary: its file has no dates, so it gives one report for whatever dates the file was exported for. A budget file with no dates gives the annual report only.

### Attendance: one choice, three kinds of file

Pick **Attendance** on the Report step and add your file on the Data step. The app reads the column names, works out which of the three kinds of file it is, and tells you: for example, "This looks like daily attendance records. The report will be built as Daily Attendance." If it has it wrong, or the file's columns have unusual names, choose the kind under **Read this file as** and match the columns by hand. A per-student summary has no dates, so it is reported as a whole file whatever period you picked.

- **Daily attendance records** have a row for every student on every school day, present or not. This is the file to use when you have it: Daily Attendance gives a true attendance rate with nothing typed in. Under **Change targets and rules** you can say which codes count as present, absent or late, and list reasons that should count as attended, such as a school trip. If the file uses a code that is in none of those lists, the report counts it as attended and names the code under "What stands out", so you can put it in the right list. The export has no grade or division column; if one is added, the report gains a table by it.
- **A list of absences** says who was away, not who was here. Division Attendance counts absences straight from it. For an attendance rate, open **Change targets and rules** on the Review step and type the number of students enrolled in each division. The report then counts every enrolled student as present on each school day the file does not list them absent. A school day is a date with at least one absence or tardy in the file.
- **A summary per student** already holds present days, so Attendance Summary gives a rate with nothing typed in. It has no grade or division column, so it cannot split by division.
- Divisions come from the grade. The rules are under **Change targets and rules**; add a rule at the top for a programme with its own grade names.
- Nobody is counted as chronically absent in a period with fewer than 10 school days.

### Retention: from the watch list to next year's enrolment

- Pick **Retention** and add the watch list. If it is a workbook with the list on one sheet and summaries on others, the app opens the sheet that holds the list.
- **Projected to leave** adds up each student's chance of leaving: 1 for a student who is leaving, 0.5 for an even chance. It is an expected number, not a head count, so it can be 45.2.
- For a rate and a forecast, open **Change targets and rules** and type this year's enrolment, the size of the graduating class and next year's target. The report then gives the attrition rate, returning students, the new students needed, a best case (only students marked as leaving go) and a worst case (everyone on the list goes).
- The planning table shows opening enrolment for each attrition rate and each number of new students. Change the rates and the numbers under **Change targets and rules**. Bold cells reach the target.
- The report has no column for a student's name, so names never leave the file. Notes are counted by reason (split on semicolons). The retention action column is only counted as filled in or not; its text is never shown.
- The table by division uses the file's Division column as typed. If some students are recorded in a division other than the one most of their grade is in (a Grade 5 marked Middle School, say), the report adds a second table that goes by grade, and a sentence saying how many students that is. With no such students, the second table is left off because it would be the same.

### Illness Tracking: the nurses' workbook as it is kept

- **What is read.** The workbook as kept: a tab for each month, with a title line above the headings. Every tab that has the report's columns is read as one set of rows. The data step says how many tabs and rows it read and which tabs it left out. Date notified and diagnosis or symptoms are required. Grade and notification email are optional.
- **What is not read.** There is no field for a name or for notes, so neither can be matched, saved, shown or exported. Symptom onset is not read. The data step offers and previews only the report's own columns, for a workbook of ten tabs, a workbook of one, or a CSV. If the headings are ones the report does not know, you match them by hand, and only the columns you matched are shown.
- **Rules.** Diagnosis and grade are free text. Keyword rules sort entries into illness groups, grades and divisions. Change them under **Change targets and rules**. They are tried top to bottom, and a named illness comes before a symptom, so "Fever (likely flu)" is Flu. The rules do not understand "negative" or "not": "Flu test negative" is still Flu, so write what it turned out to be. Your school's own names for programmes and buildings are typed in there and saved in the browser only. They are not in the template, which is public.
- **A grade the rules do not know.** It is counted under "Other" and named in a notice beside the report, once for each list it is missing from (Grades, Divisions). Add it to a division and the division count is right. Give it a grade of its own and it has its own row and can form a cluster. What was typed is shown in the notice only, never on the report.
- **Staff.** An entry is for staff when its grade says so ("Staff", "MS Staff", "K-staff"). Staff are counted in the division their entry names, and under "No division given" when it names none.
- **Clusters.** A cluster is 3 or more entries of one illness group in one grade, notified within 7 days of each other. Both numbers can be changed. "Other or not stated" and "Not infectious" never form one, and nor do entries for staff or entries with no grade. It is a prompt to look, not a finding of an outbreak. Entries are counted, not people, so someone ill twice is two entries.
- **Notification.** An entry is covered when the notification column begins with "Y" or "Yes", whatever follows ("Yes-11/9 K families"). This counts entries covered, not emails sent.
- **Who it is for.** Nurses and school leadership. It shows counts as small as one, by grade, so it is not written for wider sharing.
- **Keeping the data.** It is health data, so it is held for the session only unless you choose to keep it. A later upload replaces what was loaded.

Made-up sample files for every type are in `samples/`. They contain no real data.

## Where your data lives

- **In your browser, on your computer.** Files are read by the page itself. The page is built so that it cannot send data anywhere: the browser blocks every outbound request it tries to make.
- **Only the columns the report uses are kept.** Every other column in the file is dropped before saving.
- **You choose how long it stays.** "Keep on this computer" saves it in this browser's storage until you delete it. "This session only" holds it in memory and it is gone when you close or reload the tab. So is everything about its report: your wording, questions, settings and colour scheme are held in memory with it, nothing is written to the browser, and the report is not listed under "Pick up where you left off". "Delete after 90 days without use" removes it on its own.
- **Attendance and retention data default to "This session only"** because they are student data.
- **Report edits are saved the same way**: your wording, questions, targets and colour choice stay in this browser. Nothing you type is sent anywhere.
- **Nothing syncs.** A different browser or computer starts empty. Clearing the browser's site data removes everything.

### Deleting data

Open **Your data** in the top bar. You can delete one dataset, delete your report edits, or use **Delete everything**. Deleting cannot be undone.

### Backing up and moving data

In **Your data**, "Download a backup" saves one file holding your saved datasets and report edits. "Restore from a backup" loads it back, on this computer or another. Restoring counts as using the data, so a dataset set to be deleted after so many days without use starts its count again. Treat a backup like the original exports: anyone who has the file can read the data in it.

### What an exported report contains

The PDF and the HTML file hold what is on the page: figures, charts, tables and text. They do not hold the rows from your file. The attendance reports name no student unless you turn on "Name students in the report" under targets and rules. Daily Attendance counts students by ID and never shows the ID; it takes the name column only if you match it yourself, and so does Attendance Summary. Division Attendance needs the name columns to count each student once a day; they stay in the browser.

## Adding a report type

A report type is one JSON file in `templates/`. Adding one needs no other code change.

1. Copy `templates/generic-spreadsheet.json` to a new file in `templates/`.
2. Change `id` and `name`. The `id` must be unique.
3. Edit the parts:
   - `fields`: the columns the report needs, with the column names it should recognise (`aliases`).
   - `settings`: targets and rules the user can change.
   - `derived`: fields worked out from others, such as a topic from keywords.
   - `metrics`: what is counted, summed or averaged. A metric can list `asks`: other words people use for it, so that a typed question finds it ("absences" for Days absent).
   - `views`: the page layout for `monthly`, `quarterly` and `annual`, as a list of blocks.
4. Run the app (`npm run dev`), or push so the published copy is built again. The new type appears on step 1. If the file has a mistake, or its `id` is already in use, step 1 says which file and what is wrong.

`src/templates/schema.ts` defines everything a template can say, with a comment on each part. `PLAN.md` has a plain-language summary under "Template vocabulary". The other files in `templates/` are worked examples.

Templates in this repository are public. Do not put names, email addresses or internal rules in one. Rules such as ticket topics can be entered in the app instead, where they stay in the browser.

## Running it yourself

You need Node.js 22 or later.

```bash
npm install
```

```bash
npm run dev
```

Other commands:

| Command | What it does |
|---|---|
| `npm run build` | Builds the site into `dist/` |
| `npm run preview` | Serves the built site locally |
| `npm test` | Runs the unit tests |
| `npm run test:e2e` | Builds the app and runs the browser tests |
| `npm run samples` | Regenerates the made-up sample files |

To run the browser tests against the published site, give its address, ending in a slash:

```bash
REPORT_BUILDER_URL=https://ryanjames1729.github.io/claude-report-builder/ npm run test:e2e
```

## Hosting

`.github/workflows/deploy.yml` builds the app and publishes it to GitHub Pages on every push to the default branch. It needs one setting, once: in the repository's **Settings → Pages**, set **Source** to **GitHub Actions**.

The published site is public, but it holds no data. Each visitor's files stay in their own browser.

If the repository is made private, GitHub Pages keeps working only on a paid GitHub plan. On a free plan the site is unpublished. The contents of `dist/` are plain files, so any static web host can serve them instead.

## Project notes

- `SCOPE.md`: what version 1 does and does not do.
- `PLAN.md`: how it was built, milestone by milestone.
- `LATER.md`: ideas set aside for later.
- `design/DESIGN.md`: the design rules the app and the report page follow.

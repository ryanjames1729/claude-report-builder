# LATER

Ideas that are not in `SCOPE.md`. Not built in v1.

- AI drafting of narrative blocks from computed totals, using an API key the user supplies.
- In-app template builder, and loading a template file from the user's computer without a rebuild.
- Single-file build of the whole app that opens by double-click with no hosting.
- Hand-entered monthly totals as a second input, so the quarterly report can reach back before ticket-level data.
- Two-file templates (transaction ledger joined to a budget table).
- Attendance: one report from two files at once (a per-student summary and a list of absences), matched by student name. It needs names in both files, a rule for which system wins where they disagree, and it still cannot place students with no absence in a division unless one file has a grade for every student.
- Recognise the report type from a file for every report, not only inside the Attendance family (drop a file first, pick nothing).
- Tell the user when a newer version of the app has been published, so a tab left open does not keep running the old one. Show the version on the page.
- Attendance: tell the kinds of file apart by their contents as well as their column names, for a file whose columns would fit two kinds.
- Attendance: enrolment typed in per grade, or read from a roster file, for an attendance rate by grade.
- Attendance: a school calendar setting, so school days do not depend on a date having at least one absence.
- Budget: read the general ledger PDF or its spreadsheet export directly.
- Retention: a table of named students for the committee, behind a setting that is off by default.
- Retention: last year's actual attrition by grade beside this year's projection (the workbook keeps this on another sheet).
- Retention: keep a dated snapshot each time a list is loaded, to chart how the projection has moved.
- Retention: a reasons chart from a "Reason for withdrawal" column, and grouping free-text notes by keyword rules.
- Retention: free-text notes appear word for word as labels in the "what the notes say" chart. Group them by keyword rules, or let the user hide the chart, so a note about one family is not printed.
- Dates such as 03/04/2026 are always read month first. Offer day-first for files from systems that write dates that way.
- Adding to saved data for the snapshot files (budget, list of absences, per-student summary, retention list), which today replace what is saved because nothing tells one row from another.
- Tartan phishing template.
- Business-hours clock for reply and resolution times (the reports use clock hours).
- PowerPoint, Word and Google Docs export.
- School or department logo on the report page.
- Hiding or reordering whole report sections.
- Custom colour schemes made in the app (v1 ships a fixed set).
- Encrypting the saved dataset with a passphrase.
- Flag open tickets that have aged out of a rolling export: they keep their last known status in the saved data, which may be stale.
- A way to bring topic rules in from a file, so a department's rules do not have to be retyped.
- Budget: compare spending so far with the same point last year, rather than leaving the comparison out of quarterly and annual reports.
- Budget: read a ledger of transactions (one row per purchase) with budgets held in a second file or typed in.
- Attendance: flag chronic absence over the year to date inside a monthly report, since a short month makes the monthly count jumpy.
- Questions: answers drafted by an AI model from the computed totals, with a key the user supplies (the same idea as AI drafting of narrative blocks, above).
- Questions: "which group" questions ("which division had the most absences?"), answered from a breakdown.
- Questions: a question about one group ("how many absences in Grade 9?"), and a question that needs two figures at once.
- Questions: questions typed for one period only, questions that come with a template, and dragging questions into a new order.

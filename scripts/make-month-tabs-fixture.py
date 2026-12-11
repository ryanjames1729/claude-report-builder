"""Writes tests/fixtures/made-up-month-tabs.xlsx: a workbook kept by hand, a tab a month. Every value is made up."""
import sys, datetime
import openpyxl

out = sys.argv[1]
wb = openpyxl.Workbook()
wb.remove(wb.active)
d = lambda m, day: datetime.datetime(2031, m, day)

def tab(name, title, headings, rows):
    ws = wb.create_sheet(name)
    if title:
        ws.append([title])
        ws.merge_cells(start_row=1, start_column=1, end_row=1, end_column=max(2, len(headings)))
    if headings:
        ws.append(headings)
    for row in rows:
        ws.append(row)
    return ws

TITLE = 'Made-up Illness Log 31/32'
# The first tab was set up before the onset column was added, and names two columns differently.
tab('August', TITLE, ['Date Notified', 'Grade', 'Student', 'Diagnosis', 'Notification Email?', 'Notes'], [
    [d(8, 26), 'K', 'Example Person One', 'fever', 'N', 'made-up note one'],
    [d(8, 27), '2nd', 'Example Person Two', 'lice ', 'Y', None],
    [d(8, 28), 'MS Staff', 'Example Person Three', 'Cough', 'N/A', None],
])
tab('September', TITLE, ['Date Notified', 'Grade', 'Student/Staff ', 'Diagnosis/Symptoms', 'Symptom Onset', 'Notification Email?', 'Notes'], [
    [d(9, 2), '5th', 'Example Person Four', 'Flu A', d(9, 1), 'No', None],
    [d(9, 2), '5th ', 'Example Person Five', 'Flu A', 'Unknown', 'Yes-9/3', None],
    [None, None, None, None, None, None, None],
    [d(9, 9), 'K', 'Example Person One', 'Strep', d(9, 8), 'No ', 'made-up note two'],
    [d(9, 15), '1st', 'Example Person Six', 'Fever', None, 'No', None],
])
# Set up for the month ahead: a title and headings, nothing under them.
tab('October', TITLE, ['Date Notified', 'Grade', 'Student', 'Diagnosis/Symptoms', 'Symptom Onset', 'Notification Email?', 'Notes'], [])
# A tab of something else, with no title line.
tab('Phone list', None, ['Room', 'Extension'], [['Front desk', 100], ['Clinic', 101]])
# A tab nobody has typed in.
wb.create_sheet('Spare')
wb.save(out)

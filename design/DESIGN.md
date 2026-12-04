# Design rules

Chosen at M0: **direction D**, a guided four-step flow (from direction A) around an editorial report page (from direction C). The mock-ups are row D on the design canvas. Token values live in `src/styles/tokens.css`; this file says how to use them. Every later milestone follows both.

## Principles

1. **One decision per screen.** People in other departments use this once a month. Each step asks one thing and says what happens next.
2. **The page on screen is the page that prints.** The report is paper: white, the same in light and dark mode, the same in the PDF and the HTML export.
3. **Say where the data is.** Every screen shows "Stays on this computer". Screens that save or drop data say what is saved and what is not.
4. **The numbers are the loud part.** Colour, borders and shadows stay quiet so figures and charts carry the page.

## The flow

Four steps, always visible in the top bar: **Report → Data → Review → Export**. Finished steps show a filled dark number, the current step a teal pill, later steps an outline.

| Step | Screen | What the user decides |
|---|---|---|
| 1 Report | Report type cards, then Monthly / Quarterly / Annual | What to report on and how much time it covers |
| 2 Data | File, merge summary, column matching, how long to keep it | Whether the columns are right and how long data stays |
| 3 Review | Period controls above the report page | Which period, what the narrative says, any target or rule changes |
| 4 Export | Print dialog or HTML download | PDF or HTML |

- Step 1 lists report types as cards (one selected), then the period choice as three option cards below.
- Step 3 repeats the period choice as a segmented control beside the period picker, so switching does not mean going back.
- "Pick up where you left off" on step 1 lists recent reports from browser storage. A report whose dataset was deleted stays listed but is marked as needing its file again. A report on session-only data is never listed: nothing about it is written to the browser.
- Each screen ends with Back on the left and one primary action on the right. The primary button names the outcome ("Build the report", "Export PDF"), not "Next".

## Type

| Use | Face | Size / weight |
|---|---|---|
| App headings | Plus Jakarta Sans | 40px / 700, tight tracking, a short accent rule beneath |
| App section titles | Plus Jakarta Sans | 18px / 700 |
| App body | Plus Jakarta Sans | 15px / 400, 1.5 line height |
| Secondary and help text | Plus Jakarta Sans | 13px, `--ink-2` |
| Report headline | Newsreader | 42px / 500 |
| Report section titles | Newsreader | 26px / 500 |
| Report standfirst | Newsreader | 19px |
| Figure captions, first table column | Newsreader | 16px |
| Key figures | Plus Jakarta Sans | 34px / 700 |
| Report body, tables | Plus Jakarta Sans | 14px, tables 13px |
| Chart axis and legend text | Plus Jakarta Sans | 12px to 13px |

The report page has one set of sizes, used on screen, in print and in the export. The first mock-ups drew the on-screen page larger than the printed one; M4 dropped that so the screen shows exactly what prints.

- Both faces are bundled with the app (they are open-licence). The app never loads fonts from another site.
- Big standalone numbers use normal figures. Table columns and axis ticks use `font-variant-numeric: tabular-nums`.
- Nothing in print is smaller than 12px.

## Colour

- **App:** a cool off-white ground with a pale teal band fading down from the top of each screen, white cards, dark navy-purple ink, one teal accent. The accent marks the current step, the primary button, the selected option and the rule under a screen's heading, and nothing else.
- **Report page:** near-black ink on white, grey rules, a dark-gold kicker line. No accent colour except the editing outline.
- **Good and bad** (`--good`, `--bad`) always come with a sign, icon or word ("−7", "8% · slow"). Never colour alone.
- **Dark mode** changes the app frame only: a deep navy-purple ground, a brighter teal accent with dark text on it. The app follows the system until the user uses the switch in the top bar; the choice is then set as `data-theme` on the root and kept in local storage. The dark values are written twice in the tokens file (media query and attribute) and must match.
- Every text colour is checked against every surface it sits on, in both modes, in `tests/theme.test.ts`. Run it after changing any app colour.

## Components

- **Cards:** white, 1px `--line` border, 14px radius, 24px padding, a soft `--shadow-card`. Report-type cards lift 2px with `--shadow-lift` on hover.
- **Choice cards** (report types, period, how long to keep data): real `<button>` elements with `aria-pressed`. Selected is a 1.5px accent border plus the soft ring. Period and retention choices carry a radio dot and a one-line description.
- **Buttons:** 46px tall, 8px radius, 700 weight. One primary (accent fill) per screen; the rest are white with a border that turns accent on hover.
- **Tags:** small uppercase labels, 11px / 700, letter-spaced.
- **Light and dark switch:** one `role="switch"` button named "Dark mode" at the end of the top bar, a sun and a moon with the current one filled.
- **Footer:** under every screen, the width of the content, two lines in `--ink-2`: the copyright line, then the credit a size smaller. It is app chrome: hidden in print, never in the export.
- **Motion:** colour, border and shadow changes take 0.15s. Nothing moves for people who ask for reduced motion.
- **Fields and selects:** at least 44px tall, 10px radius, visible label or `aria-label`.
- **Status chip:** pill with a lock icon, "Stays on this computer", in the top bar on every screen.
- **Column matching:** one row per field the report needs: field name, a select of the file's columns, an example value in monospace, and a status. Required and optional are labelled in words.
- **Icons:** inline stroke SVG, 2px stroke, `currentColor`. No emoji.
- **Touch targets:** nothing interactive under 44px.

## The report page

- A white sheet with `--shadow-page`, the width of a Letter page (816px) with 60px by 64px padding, centred in the app's ground colour. Charts are drawn at their real size (688px full width, 328px half width), so their text is the size it prints at. Below 720px wide the sheet goes fluid and charts redraw to fit.
- **Head:** kicker (department and report name, uppercase, dark gold), serif headline, serif standfirst written from the numbers.
- **Key figures:** a three-column grid, each figure under a 1px ink rule: label, big number, change against the prior period. No boxes. A figure leaves the change out where it would set a part-period against a whole one, such as spending so far against all of last year.
- **Sections:** open with a 2px ink rule and a serif title. A short note on the right may give scope ("Tickets opened in March, by topic").
- **Figures and tables** are numbered and captioned in serif: "Fig. 1 · …", "Table 1 · …". The caption states the finding when there is one.
- **Auto-written text** is labelled "Written from the numbers". **User-written text** is labelled "Yours to write". While editing, the block has a 2px accent outline and soft halo; the outline never prints.
- **Tables:** header row in small uppercase with an ink rule beneath, numbers right-aligned, first column in serif. Wide tables scroll inside their own box on small screens.

## Periods and part-periods

- A monthly report opens on the latest finished month. A quarterly or annual report opens on the latest period, to date.
- A period the data only partly covers says so under the summary: "Q4 2026 covers October and November only, and is not over yet." Tables and chart readouts name the months too: "Oct–Nov only".
- Where part-periods sit beside whole ones, volumes are also given per month, so a two-month quarter compares fairly with a three-month one.
- Report types that count events from a rolling export count whole months only. A date with no time of day stands for the whole day.
- A file with no dates says so under the summary, with the day it was loaded. A view the file cannot support (a monthly budget report from a file with no dates) shows one sentence saying which column is missing and which period choices do work, and nothing else.
- Blocks that name people are off unless a setting turns them on. The setting sits with the targets and rules.

## Scorecards and heat tables

- **Scorecard:** one row per period, oldest first, one column per measure. An optional column names the months each period covers. With a group, each period has a row per group.
- **Heat table:** one row per group, one shaded column per period, then plain columns. Shading is a tint of the scheme's first chart colour in six steps, capped at 55% so the number on top stays readable in ink. Every cell prints its number; the shading only helps the eye. Empty cells are not shaded.

## Charts

Follow the dataviz skill. The rules that matter most here:

- **Two series** (opened and resolved, the two targets): `--series-1` blue and `--series-2` amber. This pair passed the colour-blind and contrast validator on white; the amber is below 3:1 against white, so those charts always have a legend plus end labels or a table.
- **A third and fourth series** (days late beside the two kinds of absence): `--series-3` and `--series-4`, set by each colour scheme like the first two. Every scheme's four colours passed the same validator pair by pair. Grayscale uses four greys and hatches the second and fourth.
- **Three or more series:** `--cat-1` to `--cat-8` in that fixed order. A ninth series folds into "Other". Colour follows the category, not its rank.
- **Heat tables:** the `--seq` ramp, one hue, light to dark.
- **Marks:** bars at most 24px wide with a 4px rounded top and square base, 2px gap between neighbours; lines 2px; end dots 10px with a 2px white ring.
- **Axes and grid:** hairline, `--chart-grid` and `--chart-axis`. One y-axis per chart, never two.
- **Labels:** a legend whenever there are two or more series; label line ends and extremes only, not every point. Text is ink-coloured, never series-coloured.
- **Hover:** every period or bar has a readout on screen. Each chart carries its numbers as a hidden table for screen readers.
- **Relief for the amber series:** a column chart's legend carries the latest period's values, and line charts label their ends, so no value depends on the amber fill alone.
- **One line alone is drawn in ink.** Colour is for telling two or more series apart.
- **A rate that stays high may be zoomed.** A line chart of a percent such as attendance can start its axis at 50, 80 or 90% when the template asks, with every gridline labelled. Bars always start at zero.
- **Planned amounts run ahead of the data.** A budget series is drawn for months to come; spending stops where the data does. The legend quotes the last period both series reach.
- **No data is not zero.** A period before the data begins, or after it ends, is left blank in charts and tables and is never quoted in a sentence.
- Re-run the palette validator whenever a chart colour changes.

## Colour schemes

The report page has six schemes, defined in `src/report/schemes.ts`. A scheme sets the headline, kicker and rule colours and the two chart colours; the page stays white and body text stays near-black in all of them. A report type may name a default; the user's choice is saved with the report.

| Scheme | Headline and rules | Kicker | Charts |
|---|---|---|---|
| Default | Ink | Dark gold | Blue and amber |
| CDS | School navy `#003A70` | School red `#C8102E` | A lighter navy-derived blue `#1F5AA6` and school red |
| Primary | Black, yellow rules | Blue | Blue and red |
| Grayscale | Black | Grey | Dark grey, and mid grey hatched or dashed |
| Evergreen | Deep green | Dark gold | Green and amber |
| Plum | Plum | Teal | Violet and teal |

- Every scheme's chart pair is checked for colour-blind separation, and every text colour for 4.5:1 contrast, in `tests/schemes.test.ts`. The colour pairs were also run through the dataviz palette validator when they were chosen.
- The school navy is not used as a chart fill: it is too dark to tell from other marks. The brand's accent colours (warm grey, sand, steel blue) are too low in colour to tell series apart, so they are not used in charts either.
- Grayscale cannot rely on colour, so its second series is hatched in bars and dashed in lines.

## Editing

- The Review step puts the page on the left and a rail of controls on the right: period, colours, targets and rules, wording. Below 1140px the rail sits above the page.
- Text on the page is edited in place: headline, kicker, summary, section titles, captions, sentences, written sections and footnotes. Hovering shows a dashed outline; focus shows the accent outline.
- An edited text shows "Edited" and "Reset to auto" beside it. If the automatic text has changed since the edit, the page shows the new wording and offers "Use the new text" or "Keep mine".
- Sentences written from the numbers can be reworded, removed, brought back, and added to.
- Figure labels, key figures, charts and tables are never editable.
- A heading stays a heading while editable; nothing overrides its role.
- None of the editing marks print or export.

## Print and export

- **Step 4, Export,** shows the page as it will leave the app: read-only, with no editing marks, and with unwritten sections left off. The rail holds the two ways out.
- **PDF** goes through the browser's print dialog. Letter, with margins that leave the 688px content width the charts are drawn at, so nothing reflows between screen and paper.
- A chart, the key figures, a sentence and a table row each stay on one page. A heading stays with what follows it. A long table repeats its heading row.
- Each printed page has a footer: the headline and data-through date on the left, "Page n of m" on the right. The user is told to turn off the browser's own headers and footers.
- Only the page prints. The top bar, rail, buttons, editing outlines and prompts never do, from either the Review or the Export step.
- **The web page export** is one HTML file: the page's markup, its styles and its six font files inside it. No scripts, no links, and a policy that forbids it loading anything. It contains what is on the page and no rows from the data. Charts keep their hidden data tables for screen readers; hover readouts are left out because they need scripts.

## Small screens

Below 640px: the step bar wraps, grids fall to one column (key figures to two), column matching stacks to two columns, and report padding drops to 28px by 20px. No page scrolls sideways.

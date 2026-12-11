import { useCallback, useEffect, useMemo, useState } from 'react';
import { readFor, type FileAsRead } from './data/combine';
import type { LoadedFile } from './data/parse';
import type { ReportState } from './data/reportState';
import { useDatasets } from './data/useDatasets';
import { reportStore } from './data/useReportState';
import { ReportView } from './report/ReportView';
import { choicesOf, familyOf, reads, recognise, viewsAcross } from './templates/family';
import { loadBundledTemplates } from './templates/registry';
import { viewsOf, type Template, type ViewKey } from './templates/schema';
import { SiteFooter } from './ui/SiteFooter';
import { TemplatePicker, type Recent } from './ui/TemplatePicker';
import { useTheme } from './ui/theme';
import { TopBar } from './ui/TopBar';
import { UploadScreen } from './ui/UploadScreen';
import { YourDataPanel } from './ui/YourDataPanel';

const RECENT_LIMIT = 5;
const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

export function App() {
  const registry = useMemo(loadBundledTemplates, []);
  const data = useDatasets();
  const { theme, toggle: toggleTheme } = useTheme();
  const [step, setStep] = useState(0);
  const [showingData, setShowingData] = useState(false);
  const [template, setTemplate] = useState<Template | undefined>(
    registry.templates.length === 1 ? registry.templates[0] : undefined,
  );
  // What the user asked for. A report type that does not offer it falls back to its first choice.
  const [wantedView, setWantedView] = useState<ViewKey | undefined>(template ? viewsOf(template)[0] : undefined);
  const [loaded, setLoaded] = useState<LoadedFile>();
  const [sheetIndex, setSheetIndex] = useState(0);
  const [datasetId, setDatasetId] = useState<string>();
  const [startPeriod, setStartPeriod] = useState<number>();
  const [reports, setReports] = useState<ReportState[]>([]);

  const refreshReports = useCallback(() => {
    void reportStore
      .list()
      .catch(() => [])
      .then(setReports);
  }, []);
  // Report edits change on the Review step, so the list is read again whenever the user leaves it.
  useEffect(refreshReports, [refreshReports, step, showingData]);

  const choices = useMemo(() => choicesOf(registry.templates), [registry]);
  // Report types that read other exports of the same thing. A file can turn the report into any of them.
  const family = useMemo(() => (template ? familyOf(registry.templates, template) : []), [registry, template]);
  const familyName = family.length > 1 ? template?.family?.name : undefined;
  // The file as the chosen report type reads it: under a title line, or with every tab joined, where it asks for that.
  const asRead = useMemo<FileAsRead | undefined>(() => (loaded && template ? readFor(template, loaded) : loaded), [loaded, template]);
  const view: ViewKey | undefined = !template
    ? undefined
    : wantedView && viewsOf(template).includes(wantedView)
      ? wantedView
      : viewsOf(template)[0];

  // The report needs data of the chosen type that is still stored.
  const dataset = data.datasets.find((meta) => meta.id === datasetId && meta.templateId === template?.id);
  const reachable = !template || !view ? 0 : dataset ? 3 : 1;

  const recents: Recent[] = reports
    .flatMap((state) => {
      const found = registry.templates.find((t) => t.id === state.templateId);
      if (!found) return [];
      const hasData = data.datasets.some((meta) => meta.templateId === found.id && sameName(meta.name, state.datasetName));
      return [{ state, template: found, hasData }];
    })
    .slice(0, RECENT_LIMIT);

  function chooseTemplate(next: Template) {
    if (next.id !== template?.id) {
      setLoaded(undefined);
      setDatasetId(undefined);
    }
    setTemplate(next);
    const views = viewsAcross(familyOf(registry.templates, next));
    setWantedView((current) => (current && views.includes(current) ? current : views[0]));
  }

  /** Changes which member of the family reads the file. The file itself stays. */
  function readAs(next: Template) {
    if (next.id === template?.id) return;
    setTemplate(next);
    setDatasetId(undefined);
  }

  /**
   * Which sheet of a workbook to open: the first one this report can read by its column names,
   * so a workbook with the list on one tab and summaries on others opens on the list. Otherwise
   * the largest.
   */
  function sheetFor(file: FileAsRead): number {
    const fits = file.sheets.findIndex((sheet) => sheet.rows.length > 0 && family.some((member) => reads(member, sheet.columns)));
    return fits === -1 ? file.suggestedSheet : fits;
  }

  /** A new file or sheet: the report becomes whichever member of the family has its columns. */
  function recogniseSheet(file: FileAsRead | undefined, index: number) {
    if (!template || family.length < 2) return;
    const sheet = file?.sheets[index];
    // With no file, the next one could be any of them, so start again from the first.
    const found = sheet && sheet.rows.length > 0 ? recognise(family, sheet.columns, template) : file ? template : family[0];
    if (found) readAs(found);
  }

  function goToStep(index: number) {
    setShowingData(false);
    setStep(index);
  }

  function resume(recent: Recent) {
    const views = viewsOf(recent.template);
    const lastView = recent.state.last?.view;
    setTemplate(recent.template);
    setWantedView(lastView && views.includes(lastView) ? lastView : views[0]);
    setLoaded(undefined);
    const match = data.datasets.find((meta) => meta.templateId === recent.template.id && sameName(meta.name, recent.state.datasetName));
    if (match) {
      setDatasetId(match.id);
      setStartPeriod(recent.state.last?.periodStart);
      goToStep(2);
    } else {
      // Its data was session-only or has been deleted. Adding the file again under the same name brings the edits back.
      setDatasetId(undefined);
      goToStep(1);
    }
  }

  return (
    <>
      <TopBar
        current={step}
        reachable={reachable}
        onStep={goToStep}
        showingData={showingData}
        stored={data.datasets.length}
        onYourData={() => setShowingData((showing) => !showing)}
        theme={theme}
        onTheme={toggleTheme}
      />
      {showingData ? (
        <YourDataPanel
          data={data}
          templates={registry.templates}
          reportCount={reports.length}
          onDeleteReports={() => {
            void reportStore
              .clear()
              .catch(() => undefined)
              .then(refreshReports);
          }}
          onDone={() => setShowingData(false)}
        />
      ) : step === 0 || !template || !view ? (
        <TemplatePicker
          registry={registry}
          choices={choices}
          recents={recents}
          onResume={resume}
          template={template}
          view={wantedView}
          onTemplate={chooseTemplate}
          onView={setWantedView}
          onContinue={() => goToStep(1)}
        />
      ) : step >= 2 && dataset ? (
        <ReportView
          key={dataset.id}
          template={template}
          view={view}
          datasetId={dataset.id}
          datasetName={dataset.name}
          data={data}
          startPeriod={startPeriod}
          exporting={step === 3}
          onView={setWantedView}
          onBack={() => goToStep(1)}
          onExport={() => goToStep(3)}
          onReview={() => goToStep(2)}
        />
      ) : (
        <UploadScreen
          template={template}
          view={view}
          family={family}
          familyName={familyName}
          onTemplate={readAs}
          data={data}
          loaded={asRead}
          sheetIndex={sheetIndex}
          onLoaded={(file) => {
            // Which sheet to open is chosen from the file as this report type reads it.
            const read = file && readFor(template, file);
            const index = read ? sheetFor(read) : 0;
            setLoaded(file);
            setSheetIndex(index);
            recogniseSheet(read, index);
          }}
          onSheet={(index) => {
            setSheetIndex(index);
            recogniseSheet(asRead, index);
          }}
          onBack={() => goToStep(0)}
          onBuild={(id) => {
            // Saved data may belong to another member of the family; the report follows the data.
            const owner = data.datasets.find((meta) => meta.id === id)?.templateId;
            const member = family.find((t) => t.id === owner);
            if (member && member.id !== template.id) setTemplate(member);
            setDatasetId(id);
            setStartPeriod(undefined);
            goToStep(2);
          }}
        />
      )}
      <SiteFooter />
    </>
  );
}

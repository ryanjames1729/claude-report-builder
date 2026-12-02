import { useCallback, useEffect, useMemo, useState } from 'react';
import type { LoadedFile } from './data/parse';
import type { ReportState } from './data/reportState';
import { useDatasets } from './data/useDatasets';
import { reportStore } from './data/useReportState';
import { ReportView } from './report/ReportView';
import { loadBundledTemplates } from './templates/registry';
import { viewsOf, type Template, type ViewKey } from './templates/schema';
import { TemplatePicker, type Recent } from './ui/TemplatePicker';
import { TopBar } from './ui/TopBar';
import { UploadScreen } from './ui/UploadScreen';
import { YourDataPanel } from './ui/YourDataPanel';

const RECENT_LIMIT = 5;
const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

export function App() {
  const registry = useMemo(loadBundledTemplates, []);
  const data = useDatasets();
  const [step, setStep] = useState(0);
  const [showingData, setShowingData] = useState(false);
  const [template, setTemplate] = useState<Template | undefined>(
    registry.templates.length === 1 ? registry.templates[0] : undefined,
  );
  const [view, setView] = useState<ViewKey | undefined>(template ? viewsOf(template)[0] : undefined);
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
    const views = viewsOf(next);
    setView((current) => (current && views.includes(current) ? current : views[0]));
  }

  function goToStep(index: number) {
    setShowingData(false);
    setStep(index);
  }

  function resume(recent: Recent) {
    const views = viewsOf(recent.template);
    const lastView = recent.state.last?.view;
    setTemplate(recent.template);
    setView(lastView && views.includes(lastView) ? lastView : views[0]);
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
          recents={recents}
          onResume={resume}
          template={template}
          view={view}
          onTemplate={chooseTemplate}
          onView={setView}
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
          onView={setView}
          onBack={() => goToStep(1)}
          onExport={() => goToStep(3)}
          onReview={() => goToStep(2)}
        />
      ) : (
        <UploadScreen
          template={template}
          view={view}
          data={data}
          loaded={loaded}
          sheetIndex={sheetIndex}
          onLoaded={(file) => {
            setLoaded(file);
            setSheetIndex(file?.suggestedSheet ?? 0);
          }}
          onSheet={setSheetIndex}
          onBack={() => goToStep(0)}
          onBuild={(id) => {
            setDatasetId(id);
            setStartPeriod(undefined);
            goToStep(2);
          }}
        />
      )}
    </>
  );
}

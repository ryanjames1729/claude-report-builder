import { useMemo, useState } from 'react';
import type { LoadedFile } from './data/parse';
import { useDatasets } from './data/useDatasets';
import { ReportView } from './report/ReportView';
import { loadBundledTemplates } from './templates/registry';
import { viewsOf, type Template, type ViewKey } from './templates/schema';
import { TemplatePicker } from './ui/TemplatePicker';
import { TopBar } from './ui/TopBar';
import { UploadScreen } from './ui/UploadScreen';
import { YourDataPanel } from './ui/YourDataPanel';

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

  // The report needs data of the chosen type that is still stored.
  const dataset = data.datasets.find((meta) => meta.id === datasetId && meta.templateId === template?.id);
  const reachable = !template || !view ? 0 : dataset ? 2 : 1;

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
        <YourDataPanel data={data} templates={registry.templates} onDone={() => setShowingData(false)} />
      ) : step === 0 || !template || !view ? (
        <TemplatePicker
          registry={registry}
          template={template}
          view={view}
          onTemplate={chooseTemplate}
          onView={setView}
          onContinue={() => goToStep(1)}
        />
      ) : step === 2 && dataset ? (
        <ReportView
          template={template}
          view={view}
          datasetId={dataset.id}
          data={data}
          onView={setView}
          onBack={() => goToStep(1)}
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
            goToStep(2);
          }}
        />
      )}
    </>
  );
}

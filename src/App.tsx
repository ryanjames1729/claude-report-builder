import { useMemo, useState } from 'react';
import type { LoadedFile } from './data/parse';
import { loadBundledTemplates } from './templates/registry';
import { viewsOf, type Template, type ViewKey } from './templates/schema';
import { TemplatePicker } from './ui/TemplatePicker';
import { TopBar } from './ui/TopBar';
import { UploadScreen } from './ui/UploadScreen';

export function App() {
  const registry = useMemo(loadBundledTemplates, []);
  const [step, setStep] = useState(0);
  const [template, setTemplate] = useState<Template | undefined>(
    registry.templates.length === 1 ? registry.templates[0] : undefined,
  );
  const [view, setView] = useState<ViewKey | undefined>(template ? viewsOf(template)[0] : undefined);
  const [loaded, setLoaded] = useState<LoadedFile>();
  const [sheetIndex, setSheetIndex] = useState(0);

  const reachable = template && view ? 1 : 0;

  function chooseTemplate(next: Template) {
    setTemplate(next);
    const views = viewsOf(next);
    setView((current) => (current && views.includes(current) ? current : views[0]));
  }

  return (
    <>
      <TopBar current={step} reachable={reachable} onStep={setStep} />
      {step === 0 || !template || !view ? (
        <TemplatePicker
          registry={registry}
          template={template}
          view={view}
          onTemplate={chooseTemplate}
          onView={setView}
          onContinue={() => setStep(1)}
        />
      ) : (
        <UploadScreen
          template={template}
          view={view}
          loaded={loaded}
          sheetIndex={sheetIndex}
          onLoaded={(file) => {
            setLoaded(file);
            setSheetIndex(file.suggestedSheet);
          }}
          onSheet={setSheetIndex}
          onBack={() => setStep(0)}
        />
      )}
    </>
  );
}

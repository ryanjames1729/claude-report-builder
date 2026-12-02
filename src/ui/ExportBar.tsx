import { useState } from 'react';
import { Icon } from './Icon';

interface ExportBarProps {
  /** What the export holds, in a few words: "November 2026 · CDS colours · 3 edits". */
  summary: string;
  onPrint: () => void;
  onHtml: () => Promise<void>;
  onBackToReview: () => void;
}

/** Step 4: the two ways out of the app, PDF through the print dialog and a single web page file. */
export function ExportBar({ summary, onPrint, onHtml, onBackToReview }: ExportBarProps) {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  async function html() {
    setBusy(true);
    setFailed(false);
    try {
      await onHtml();
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <section className="rail-section">
        <h2>Export</h2>
        <span className="small" data-testid="export-summary">
          {summary}
        </span>
        <button type="button" className="btn btn-primary" onClick={onPrint}>
          Print or save as PDF
        </button>
        <span className="muted small">
          In the print dialog, choose "Save as PDF" as the destination and turn off "Headers and footers", so the browser
          does not add its own date and address. The page already carries its page numbers.
        </span>
      </section>

      <section className="rail-section">
        <h2>As a web page</h2>
        <button type="button" className="btn" disabled={busy} onClick={() => void html()}>
          <Icon name="download" />
          {busy ? 'Preparing…' : 'Download web page'}
        </button>
        <span className="muted small">
          One file that opens in any browser with no internet connection. It holds what is on the page and nothing else:
          no rows from your data.
        </span>
        {failed && (
          <span className="small status status-bad" role="alert">
            <Icon name="alert" small />
            The file could not be made. Try again.
          </span>
        )}
      </section>

      <section className="rail-section">
        <h2>Not right yet?</h2>
        <button type="button" className="btn" onClick={onBackToReview}>
          Back to review
        </button>
      </section>
    </>
  );
}

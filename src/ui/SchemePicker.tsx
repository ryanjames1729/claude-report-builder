import { SCHEMES, type Scheme } from '../report/schemes';

interface SchemePickerProps {
  current: Scheme;
  onChange: (scheme: Scheme) => void;
}

/** The report's colour scheme. Each choice shows its headline colour and its two chart colours. */
export function SchemePicker({ current, onChange }: SchemePickerProps) {
  return (
    <div className="schemes" role="group" aria-label="Colour scheme">
      {SCHEMES.map((scheme) => (
        <button
          key={scheme.id}
          type="button"
          className="scheme"
          aria-pressed={scheme.id === current.id}
          title={scheme.note}
          onClick={() => onChange(scheme)}
        >
          <span className="scheme-dots" aria-hidden="true">
            <i style={{ background: scheme.title }} />
            <i style={{ background: scheme.series1 }} />
            <i style={{ background: scheme.series2 }} />
          </span>
          {scheme.name}
        </button>
      ))}
    </div>
  );
}

import { Icon } from './Icon';

export const STEPS = ['Report', 'Data', 'Review', 'Export'] as const;

interface TopBarProps {
  /** Zero-based index of the step being shown. */
  current: number;
  /** The furthest step the user may jump to. */
  reachable: number;
  onStep: (index: number) => void;
}

export function TopBar({ current, reachable, onStep }: TopBarProps) {
  return (
    <header className="top">
      <div className="brand">
        <span className="brand-mark" aria-hidden="true">
          <i style={{ height: 8 }} />
          <i style={{ height: 16 }} />
          <i style={{ height: 12 }} />
        </span>
        Report Builder
      </div>
      <nav aria-label="Steps">
        <ol className="steps">
          {STEPS.map((label, index) => (
            <li key={label}>
              <button
                type="button"
                className={index < current ? 'step is-done' : 'step'}
                aria-current={index === current ? 'step' : undefined}
                disabled={index > reachable}
                onClick={() => onStep(index)}
              >
                <span className="step-number" aria-hidden="true">
                  {index + 1}
                </span>
                <span className="visually-hidden">Step {index + 1}: </span>
                {label}
              </button>
            </li>
          ))}
        </ol>
      </nav>
      <span className="chip">
        <Icon name="lock" small />
        Stays on this computer
      </span>
    </header>
  );
}

import { Icon } from './Icon';
import type { Theme } from './theme';

export const STEPS = ['Report', 'Data', 'Review', 'Export'] as const;

interface TopBarProps {
  /** Zero-based index of the step being shown. */
  current: number;
  /** The furthest step the user may jump to. */
  reachable: number;
  onStep: (index: number) => void;
  /** True while the Your data screen is showing instead of a step. */
  showingData: boolean;
  /** How many datasets the app is holding. */
  stored: number;
  onYourData: () => void;
  /** The app frame's appearance, and the switch that changes it. */
  theme: Theme;
  onTheme: () => void;
}

export function TopBar({ current, reachable, onStep, showingData, stored, onYourData, theme, onTheme }: TopBarProps) {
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
                aria-current={index === current && !showingData ? 'step' : undefined}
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
      <div className="top-end">
        <span className="chip">
          <Icon name="lock" small />
          Stays on this computer
        </span>
        <button type="button" className="chip chip-button" aria-pressed={showingData} onClick={onYourData}>
          <Icon name="data" small />
          Your data
          <span className="chip-count" aria-label={`${stored} stored`}>
            {stored}
          </span>
        </button>
        <button
          type="button"
          role="switch"
          aria-checked={theme === 'dark'}
          className="theme-switch"
          title={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
          onClick={onTheme}
        >
          <span className="visually-hidden">Dark mode</span>
          <span className="theme-side" data-on={theme === 'light'} aria-hidden="true">
            <Icon name="sun" small />
          </span>
          <span className="theme-side" data-on={theme === 'dark'} aria-hidden="true">
            <Icon name="moon" small />
          </span>
        </button>
      </div>
    </header>
  );
}

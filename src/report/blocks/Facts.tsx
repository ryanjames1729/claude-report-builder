import type { Engine } from '../../engine/evaluate';
import { writeFacts } from '../../engine/facts';
import type { Period } from '../../engine/periods';
import type { BlockOf } from '../../templates/schema';

/** Sentences written from the numbers. Says so, and says so when there is nothing to report. */
export function Facts({ block, engine, period }: { block: BlockOf<'facts'>; engine: Engine; period: Period }) {
  const sentences = writeFacts(block.items, engine, period);
  return (
    <div className="facts" data-testid={`facts-${block.id}`}>
      <div className="facts-head">
        <h3>{block.title}</h3>
        <span className="page-note">Written from the numbers</span>
      </div>
      {sentences.length > 0 ? (
        <ol>
          {sentences.map((sentence, i) => (
            <li key={i}>
              <b aria-hidden="true">{i + 1}</b>
              <span>{sentence}</span>
            </li>
          ))}
        </ol>
      ) : (
        <p className="page-muted">Nothing stood out in {period.label}.</p>
      )}
    </div>
  );
}

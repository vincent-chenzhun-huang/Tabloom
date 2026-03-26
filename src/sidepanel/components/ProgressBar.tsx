/**
 * Shows processing stage and progress (e.g., "Analyzing 5/20 tabs...").
 */

interface ProgressBarProps {
  stage: string;
  done: number;
  total: number;
}

export function ProgressBar({ stage, done, total }: ProgressBarProps) {
  const pct = total > 0 ? Math.round((done / total) * 100) : 0;

  return (
    <div className="panel progress-card">
      <div className="progress-copy">
        {stage} {done}/{total}...
      </div>
      <div className="progress-track">
        <div
          className="progress-fill"
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
}

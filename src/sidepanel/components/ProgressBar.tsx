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
    <div style={{ marginBottom: 12 }}>
      <div style={{ fontSize: 12, color: '#555', marginBottom: 4 }}>
        {stage} {done}/{total}...
      </div>
      <div
        style={{
          height: 4,
          background: '#e0e0e0',
          borderRadius: 2,
          overflow: 'hidden',
        }}
      >
        <div
          style={{
            height: '100%',
            width: `${pct}%`,
            background: '#4a90d9',
            borderRadius: 2,
            transition: 'width 200ms ease',
          }}
        />
      </div>
    </div>
  );
}

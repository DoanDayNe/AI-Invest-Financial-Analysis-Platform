import { Check } from 'lucide-react';

export interface Step {
  label: string;
  /** 'done' steps are clickable when onSelect is given; 'current' is highlighted; 'todo' is greyed out. */
  status: 'done' | 'current' | 'todo';
  /** Small note after the label, e.g. "tùy chọn". */
  hint?: string;
}

/** Four-step progress bar for the analysis flow: upload → verify → results (code) → AI commentary. */
export default function Stepper({ steps, onSelect }: { steps: Step[]; onSelect?: (index: number) => void }) {
  return (
    <ol aria-label="Các bước phân tích" className="flex flex-wrap gap-1 text-xs">
      {steps.map((s, i) => {
        const base = 'flex items-center gap-1.5 px-2.5 py-1.5 rounded-md font-medium transition-colors';
        const tone =
          s.status === 'current'
            ? 'bg-slate-100 text-slate-900 font-semibold'
            : s.status === 'done'
              ? 'text-slate-600 hover:bg-slate-50'
              : 'text-slate-400';
        const content = (
          <>
            {s.status === 'done' ? <Check className="w-3.5 h-3.5" aria-hidden="true" /> : <span aria-hidden="true">{i + 1}</span>}
            <span>{s.label}</span>
            {s.hint && <span className="font-normal opacity-80">· {s.hint}</span>}
          </>
        );
        return (
          <li key={s.label} aria-current={s.status === 'current' ? 'step' : undefined}>
            {s.status === 'done' && onSelect ? (
              <button type="button" onClick={() => onSelect(i)} className={`${base} ${tone}`}>
                {content}
              </button>
            ) : (
              <span className={`${base} ${tone}`}>{content}</span>
            )}
          </li>
        );
      })}
    </ol>
  );
}

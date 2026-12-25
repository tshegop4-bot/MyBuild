import React from 'react';
import { AlertCircle, CheckCircle2, Clock, Lock, MinusCircle } from 'lucide-react';

type Tone = 'nominal' | 'warning' | 'danger' | 'neutral' | 'locked';

const TONE_CLASSES: Record<Tone, string> = {
  nominal: 'text-emerald-700 dark:text-emerald-400',
  warning: 'text-amber-700 dark:text-amber-400',
  danger: 'text-red-700 dark:text-red-400',
  neutral: 'text-slate-600 dark:text-slate-400',
  locked: 'text-slate-700 dark:text-slate-300',
};

export function StatusText({ label, tone }: { label: string; tone: Tone }) {
  const Icon =
    tone === 'nominal'
      ? CheckCircle2
      : tone === 'warning'
        ? Clock
        : tone === 'danger'
          ? AlertCircle
          : tone === 'locked'
            ? Lock
            : MinusCircle;

  return (
    <span className={`inline-flex items-center gap-1.5 text-xs font-medium whitespace-nowrap ${TONE_CLASSES[tone]}`}>
      <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
      <span>{label}</span>
    </span>
  );
}

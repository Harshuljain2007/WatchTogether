import { useState } from 'react';
import { initialsOf } from '../lib/validation';

const TONES = [
  'bg-violet-600/25 text-violet-200 border-violet-500/30',
  'bg-blue-600/25 text-blue-200 border-blue-500/30',
  'bg-indigo-600/25 text-indigo-200 border-indigo-500/30',
  'bg-slate-600/30 text-slate-200 border-slate-500/30',
  'bg-fuchsia-600/25 text-fuchsia-200 border-fuchsia-500/30',
];

function toneFor(name: string): string {
  let sum = 0;
  for (let i = 0; i < name.length; i++) sum += name.charCodeAt(i);
  return TONES[sum % TONES.length];
}

export function Avatar({
  name,
  src,
  size = 'md',
  className = '',
}: {
  name: string;
  src?: string;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  className?: string;
}) {
  const [failed, setFailed] = useState(false);
  const sizeCls =
    size === 'xs'
      ? 'w-6 h-6 text-[10px]'
      : size === 'sm'
      ? 'w-8 h-8 text-xs'
      : size === 'lg'
      ? 'w-12 h-12 text-base'
      : size === 'xl'
      ? 'w-16 h-16 text-lg'
      : 'w-9 h-9 text-xs';

  if (src && !failed) {
    return (
      <img
        src={src}
        alt={name}
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className={`${sizeCls} rounded-full object-cover shrink-0 border border-white/10 ${className}`}
      />
    );
  }

  return (
    <div
      aria-label={name}
      className={`${sizeCls} ${toneFor(name || 'U')} rounded-full border flex items-center justify-center font-semibold shrink-0 select-none ${className}`}
    >
      {initialsOf(name)}
    </div>
  );
}

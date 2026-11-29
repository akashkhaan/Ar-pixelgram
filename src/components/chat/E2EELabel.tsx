import { Lock } from 'lucide-react';

/** Chhota "End-to-end encrypted" label — info screens aur call screens par. */
export default function E2EELabel({ className = '' }: { className?: string }) {
  return (
    <span className={`inline-flex items-center justify-center gap-1 text-[11px] font-medium opacity-75 ${className}`}>
      <Lock className="h-3 w-3 shrink-0" aria-hidden="true" />
      End-to-end encrypted
    </span>
  );
}

import type { ReactNode } from 'react';

export function PageContainer({
  children,
  narrow = false,
  className = '',
}: {
  children: ReactNode;
  narrow?: boolean;
  className?: string;
}) {
  return (
    <div
      className={`w-full mx-auto px-3.5 sm:px-5 lg:px-8 py-4 sm:py-6 pb-[calc(5.25rem+env(safe-area-inset-bottom,0px))] lg:pb-10 ${
        narrow ? 'max-w-3xl' : 'max-w-[1320px]'
      } ${className}`}
    >
      {children}
    </div>
  );
}

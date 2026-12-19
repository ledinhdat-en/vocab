import * as DialogPrimitive from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import type { ReactNode } from 'react';

export function Modal({
  open,
  onOpenChange,
  title,
  description,
  children,
  maxWidth = 'max-w-xl',
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  children: ReactNode;
  maxWidth?: string;
}) {
  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/45 backdrop-blur-[2px] animate-fade-in" />
        {/* Bottom-sheet on mobile, centered dialog on sm+ desktop */}
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center sm:p-4 overflow-y-auto pointer-events-none">
          <DialogPrimitive.Content
            className={`pointer-events-auto w-full ${maxWidth} max-h-[92dvh] sm:max-h-[88vh] flex flex-col bg-surface text-text-primary border-t sm:border border-border rounded-t-[20px] sm:rounded-modal shadow-elevated overflow-hidden pb-safe sm:pb-0 animate-sheet-up sm:animate-fade-in`}
          >
            {/* Mobile bottom-sheet drag indicator */}
            <div className="sm:hidden flex justify-center pt-2.5 pb-1 shrink-0" aria-hidden="true">
              <div className="w-10 h-1 rounded-full bg-border" />
            </div>
            <div className="flex items-start justify-between gap-3 px-4 sm:px-5 py-3.5 sm:py-4 border-b border-border shrink-0">
              <div className="min-w-0">
                <DialogPrimitive.Title className="text-base font-semibold tracking-tight">
                  {title}
                </DialogPrimitive.Title>
                {description ? (
                  <DialogPrimitive.Description className="text-xs text-text-secondary mt-0.5 leading-relaxed">
                    {description}
                  </DialogPrimitive.Description>
                ) : null}
              </div>
              <DialogPrimitive.Close
                aria-label="Đóng"
                className="p-2 -mr-1 rounded-[9px] text-text-secondary hover:text-text-primary hover:bg-surface-secondary transition-ui shrink-0"
              >
                <X className="w-4 h-4" />
              </DialogPrimitive.Close>
            </div>
            <div className="flex-1 overflow-y-auto overscroll-contain">{children}</div>
          </DialogPrimitive.Content>
        </div>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

export function Drawer({
  open,
  onOpenChange,
  title,
  subtitle,
  headerActions,
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  subtitle?: string;
  headerActions?: ReactNode;
  children: ReactNode;
}) {
  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/40 backdrop-blur-[1px] animate-fade-in" />
        <DialogPrimitive.Content className="fixed top-0 right-0 bottom-0 z-50 w-full sm:max-w-lg bg-surface text-text-primary sm:border-l border-border shadow-elevated flex flex-col pt-safe pb-safe animate-fade-in">
          <div className="flex items-start justify-between gap-3 px-4 sm:px-5 py-3.5 sm:py-4 border-b border-border shrink-0">
            <div className="min-w-0">
              <DialogPrimitive.Title className="text-xl font-semibold tracking-tight truncate">
                {title}
              </DialogPrimitive.Title>
              {subtitle ? (
                <DialogPrimitive.Description className="text-xs font-mono text-text-secondary mt-0.5 truncate">
                  {subtitle}
                </DialogPrimitive.Description>
              ) : null}
            </div>
            <div className="flex items-center gap-1 shrink-0">
              {headerActions}
              <DialogPrimitive.Close
                aria-label="Đóng"
                className="p-2 rounded-[9px] text-text-secondary hover:text-text-primary hover:bg-surface-secondary transition-ui"
              >
                <X className="w-4 h-4" />
              </DialogPrimitive.Close>
            </div>
          </div>
          <div className="flex-1 overflow-y-auto overscroll-contain">{children}</div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

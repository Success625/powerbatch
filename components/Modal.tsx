'use client';

import { useEffect, useRef } from 'react';
import { X } from 'lucide-react';

interface ModalProps {
  open: boolean;
  title: string;
  description?: string;
  onClose: () => void;
  children: React.ReactNode;
  size?: 'default' | 'wide';
}

export function Modal({ open, title, description, onClose, children, size = 'default' }: ModalProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const previousFocus = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (!open) {
      if (dialog.open) dialog.close();
      return;
    }
    if (!dialog.open) {
      previousFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      dialog.showModal();
      const preferred = dialog.querySelector<HTMLElement>('[data-autofocus]');
      if (preferred) preferred.focus();
    }
    return () => {
      const target = previousFocus.current;
      if (target && document.contains(target)) target.focus();
    };
  }, [open]);

  return (
    <dialog
      ref={dialogRef}
      className={`m-auto max-h-[calc(100dvh-40px)] overflow-auto rounded-[15px] border border-line bg-cream p-0 text-ink shadow-[0_28px_80px_#182b2340] ${
        size === 'wide' ? 'w-[min(680px,calc(100%-28px))]' : 'w-[min(520px,calc(100%-28px))]'
      }`}
      aria-labelledby="modal-title"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClose={() => {
        if (open) onClose();
      }}
      onClick={(event) => {
        if (event.target === dialogRef.current) onClose();
      }}
    >
      <div className="p-5 sm:p-6">
        <div className="mb-4 flex items-start justify-between gap-4">
          <div>
            <h2 id="modal-title" className="m-0 text-[22px] leading-tight font-bold tracking-[-0.02em] sm:text-[24px]">
              {title}
            </h2>
            {description ? <p className="mt-1.5 mb-0 text-[13px] leading-relaxed text-muted">{description}</p> : null}
          </div>
          <button
            type="button"
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-muted hover:bg-[#e8e9e1] hover:text-ink"
            onClick={onClose}
            aria-label="Close dialog"
          >
            <X size={20} aria-hidden="true" />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}

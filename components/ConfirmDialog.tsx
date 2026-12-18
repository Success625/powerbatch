'use client';

import { useState } from 'react';
import { Modal } from './Modal';

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  description: string;
  confirmLabel: string;
  onCancel: () => void;
  onConfirm: () => void;
  danger?: boolean;
}

export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel,
  onCancel,
  onConfirm,
  danger,
}: ConfirmDialogProps) {
  const [error, setError] = useState<string | null>(null);

  const handleConfirm = () => {
    try {
      setError(null);
      onConfirm();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'That change could not be saved.');
    }
  };

  return (
    <Modal open={open} title={title} description={description} onClose={onCancel}>
      {error ? (
        <p className="mt-3 mb-0 rounded-lg bg-brick-soft px-3 py-2 text-[13px] leading-relaxed text-brick" role="alert">
          {error}
        </p>
      ) : null}
      <div className="mt-5 flex flex-wrap items-center justify-end gap-2.5 border-t border-line pt-4">
        <button type="button" className="btn btn-subtle" onClick={onCancel} data-autofocus="true">
          Cancel
        </button>
        <button type="button" className={`btn ${danger ? 'btn-danger' : 'btn-primary'}`} onClick={handleConfirm}>
          {confirmLabel}
        </button>
      </div>
    </Modal>
  );
}

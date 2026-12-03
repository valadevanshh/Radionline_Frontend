'use client';

import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { Modal } from './Modal';
import { Button } from './Button';

export interface ConfirmDialogProps {
  open: boolean;
  title?: React.ReactNode;
  message: React.ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  variant?: 'primary' | 'danger';
  inputLabel?: string;
  inputPlaceholder?: string;
  inputRequired?: boolean;
  inputValue?: string;
  onInputChange?: (value: string) => void;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmDialog({
  open,
  title = 'Confirm',
  message,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  variant = 'danger',
  inputLabel,
  inputPlaceholder,
  inputRequired,
  inputValue = '',
  onInputChange,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  const canConfirm = !inputRequired || !!(inputValue || '').trim();
  return (
    <Modal
      open={open}
      onClose={onCancel}
      title={title}
      size="sm"
      footer={
        <>
          <Button variant="secondary" size="md" onClick={onCancel}>
            {cancelLabel}
          </Button>
          <Button variant={variant} size="md" onClick={onConfirm} disabled={!canConfirm}>
            {confirmLabel}
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <p className="text-[13px] leading-5 text-[var(--rn-text)]">{message}</p>
        {inputLabel != null && (
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">{inputLabel}</label>
            <textarea
              data-testid="confirm-input"
              value={inputValue}
              onChange={(e) => onInputChange?.(e.target.value)}
              placeholder={inputPlaceholder}
              rows={3}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-sm text-slate-800 resize-y min-h-[72px]"
              autoFocus
            />
          </div>
        )}
      </div>
    </Modal>
  );
}

export type ConfirmOptions = {
  title?: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  variant?: 'primary' | 'danger';
  /** When set, shows a text input and resolves with the trimmed value (or null on cancel). */
  inputLabel?: string;
  inputPlaceholder?: string;
  inputRequired?: boolean;
  inputDefaultValue?: string;
};

export type ConfirmResult = boolean | string | null;

type ConfirmFn = (options: ConfirmOptions) => Promise<ConfirmResult>;

const ConfirmContext = createContext<ConfirmFn | null>(null);

export function ConfirmProvider({ children }: { children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const [options, setOptions] = useState<ConfirmOptions>({ message: '' });
  const [inputValue, setInputValue] = useState('');
  const resolveRef = useRef<((value: ConfirmResult) => void) | null>(null);

  const confirm = useCallback<ConfirmFn>((opts) => {
    setOptions(opts);
    setInputValue(opts.inputDefaultValue || '');
    setOpen(true);
    return new Promise<ConfirmResult>((resolve) => {
      resolveRef.current = resolve;
    });
  }, []);

  const finish = (value: ConfirmResult) => {
    setOpen(false);
    resolveRef.current?.(value);
    resolveRef.current = null;
  };

  useEffect(() => {
    if (!open) setInputValue('');
  }, [open]);

  const hasInput = options.inputLabel != null;

  return (
    <ConfirmContext.Provider value={confirm}>
      {children}
      <ConfirmDialog
        open={open}
        title={options.title}
        message={options.message}
        confirmLabel={options.confirmLabel}
        cancelLabel={options.cancelLabel}
        variant={options.variant ?? 'danger'}
        inputLabel={options.inputLabel}
        inputPlaceholder={options.inputPlaceholder}
        inputRequired={options.inputRequired}
        inputValue={inputValue}
        onInputChange={setInputValue}
        onConfirm={() => {
          if (hasInput) {
            const v = inputValue.trim();
            if (options.inputRequired && !v) return;
            finish(v);
          } else {
            finish(true);
          }
        }}
        onCancel={() => finish(false)}
      />
    </ConfirmContext.Provider>
  );
}

export function useConfirm(): ConfirmFn {
  const ctx = useContext(ConfirmContext);
  if (!ctx) {
    throw new Error('useConfirm must be used within ConfirmProvider');
  }
  return ctx;
}

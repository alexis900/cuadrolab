import { useCallback, useRef, useState } from 'react';
import { useI18n, type TranslateParams } from '../i18n';
import { CircleCheck, Close, Info, WarningTriangle, XCircle } from './IconMCP';

export type ToastTone = 'info' | 'success' | 'error';

export interface ToastItem {
  id: number;
  messageKey: string;
  params?: TranslateParams;
  tone: ToastTone;
}

export interface ToastApi {
  toasts: ToastItem[];
  push: (messageKey: string, tone?: ToastTone, params?: TranslateParams) => void;
  dismiss: (id: number) => void;
}

export function useToasts(): ToastApi {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const counter = useRef(0);

  const dismiss = useCallback((id: number) => {
    setToasts((current) => current.filter((toast) => toast.id !== id));
  }, []);

  const push = useCallback(
    (messageKey: string, tone: ToastTone = 'info', params?: TranslateParams) => {
      counter.current += 1;
      const id = counter.current;
      setToasts((current) => [...current.slice(-2), { id, messageKey, tone, params }]);
      window.setTimeout(() => dismiss(id), 4200);
    },
    [dismiss],
  );

  return { toasts, push, dismiss };
}

export function Toasts({ toasts, dismiss }: { toasts: ToastItem[]; dismiss: (id: number) => void }) {
  const { t } = useI18n();
  return (
    <div className="toasts" role="status" aria-live="polite" aria-label={t('a11y.toast')}>
      {toasts.map((toast) => (
        <div key={toast.id} className={`toast toast-${toast.tone}`}>
          <span className="toast-icon" aria-hidden="true">
            {toast.tone === 'success' ? (
              <CircleCheck size={18} />
            ) : toast.tone === 'error' ? (
              <XCircle size={18} />
            ) : toast.tone === 'info' ? (
              <Info size={18} />
            ) : (
              <WarningTriangle size={18} />
            )}
          </span>
          <span className="toast-text">{t(toast.messageKey, toast.params)}</span>
          <button
            type="button"
            className="toast-close"
            onClick={() => dismiss(toast.id)}
            aria-label={t('common.close')}
          >
            <Close size={14} />
          </button>
        </div>
      ))}
    </div>
  );
}

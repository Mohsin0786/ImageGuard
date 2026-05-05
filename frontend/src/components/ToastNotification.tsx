import { useEffect } from 'react';
import { Toast } from '../state/appReducer';

interface ToastNotificationProps {
  toasts: Toast[];
  onRemove: (id: string) => void;
}

export function ToastNotification({ toasts, onRemove }: ToastNotificationProps) {
  useEffect(() => {
    toasts.forEach((toast) => {
      const timer = setTimeout(() => {
        onRemove(toast.id);
      }, 4000);

      return () => clearTimeout(timer);
    });
  }, [toasts, onRemove]);

  if (toasts.length === 0) return null;

  return (
    <div className="fixed top-4 right-4 z-50 space-y-2">
      {toasts.map((toast) => (
        <div
          key={toast.id}
          className={`
            px-4 py-3 rounded-lg shadow-lg animate-fade-in
            ${toast.type === 'error' ? 'bg-red-600' : ''}
            ${toast.type === 'success' ? 'bg-green-600' : ''}
            ${toast.type === 'info' ? 'bg-blue-600' : ''}
            text-white max-w-md
          `}
        >
          {toast.message}
        </div>
      ))}
    </div>
  );
}

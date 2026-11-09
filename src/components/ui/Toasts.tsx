import { Icon } from "@/components/ui/Icon";
import { useAppStore } from "@/state/store";
import type { ToastMessage } from "@/types";

const ICONS: Record<ToastMessage["kind"], "check" | "alert" | "info"> = {
  success: "check",
  error: "alert",
  info: "info",
};

export function Toasts() {
  const toasts = useAppStore((state) => state.toasts);
  const dismiss = useAppStore((state) => state.dismissToast);

  if (toasts.length === 0) return null;

  return (
    <div className="toasts" role="status" aria-live="polite">
      {toasts.map((toast) => (
        <div key={toast.id} className={`toast toast--${toast.kind}`}>
          <span className="toast__icon">
            <Icon name={ICONS[toast.kind]} size={14} />
          </span>
          <span className="toast__message">{toast.message}</span>
          <button
            className="icon-button"
            style={{ width: 18, height: 18 }}
            onClick={() => dismiss(toast.id)}
            aria-label="Dismiss notification"
          >
            <Icon name="close" size={10} />
          </button>
        </div>
      ))}
    </div>
  );
}

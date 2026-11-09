import { create } from "zustand";

/** Promise-based confirm/prompt dialogs rendered by <DialogHost />. */

interface ConfirmRequest {
  title: string;
  message: string;
  confirmLabel: string;
  cancelLabel: string;
  danger: boolean;
  resolve: (ok: boolean) => void;
}

interface PromptRequest {
  title: string;
  message: string;
  label: string;
  initial: string;
  placeholder: string;
  confirmLabel: string;
  resolve: (value: string | null) => void;
}

interface DialogStore {
  confirm: ConfirmRequest | null;
  prompt: PromptRequest | null;
  resolveConfirm: (ok: boolean) => void;
  resolvePrompt: (value: string | null) => void;
}

export const useDialogStore = create<DialogStore>((set, get) => ({
  confirm: null,
  prompt: null,
  resolveConfirm(ok) {
    const active = get().confirm;
    set({ confirm: null });
    active?.resolve(ok);
  },
  resolvePrompt(value) {
    const active = get().prompt;
    set({ prompt: null });
    active?.resolve(value);
  },
}));

export interface ConfirmOptions {
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
}

export function confirmDialog(options: ConfirmOptions): Promise<boolean> {
  return new Promise((resolve) => {
    useDialogStore.setState({
      confirm: {
        title: options.title,
        message: options.message,
        confirmLabel: options.confirmLabel ?? "Confirm",
        cancelLabel: options.cancelLabel ?? "Cancel",
        danger: options.danger ?? false,
        resolve,
      },
    });
  });
}

export interface PromptOptions {
  title: string;
  message?: string;
  label?: string;
  initial?: string;
  placeholder?: string;
  confirmLabel?: string;
}

export function promptDialog(options: PromptOptions): Promise<string | null> {
  return new Promise((resolve) => {
    useDialogStore.setState({
      prompt: {
        title: options.title,
        message: options.message ?? "",
        label: options.label ?? "Name",
        initial: options.initial ?? "",
        placeholder: options.placeholder ?? "",
        confirmLabel: options.confirmLabel ?? "Create",
        resolve,
      },
    });
  });
}

import { useState, type FormEvent } from "react";
import { Modal } from "@/components/ui/Modal";
import { useDialogStore } from "@/state/dialogs";

/** Renders the promise-based confirm/prompt dialogs requested from the store. */
export function DialogHost() {
  const confirmRequest = useDialogStore((state) => state.confirm);
  const promptRequest = useDialogStore((state) => state.prompt);
  const resolveConfirm = useDialogStore((state) => state.resolveConfirm);
  const resolvePrompt = useDialogStore((state) => state.resolvePrompt);

  return (
    <>
      {confirmRequest ? (
        <Modal
          title={confirmRequest.title}
          onClose={() => resolveConfirm(false)}
          footer={
            <>
              <button className="btn" onClick={() => resolveConfirm(false)}>
                {confirmRequest.cancelLabel}
              </button>
              <button
                className={`btn ${confirmRequest.danger ? "btn--danger" : "btn--primary"}`.trim()}
                onClick={() => resolveConfirm(true)}
                data-autofocus
              >
                {confirmRequest.confirmLabel}
              </button>
            </>
          }
        >
          {confirmRequest.message}
        </Modal>
      ) : null}

      {promptRequest ? (
        <PromptDialog
          key={`${promptRequest.title}-${promptRequest.initial}`}
          request={promptRequest}
          onCancel={() => resolvePrompt(null)}
          onSubmit={(value) => resolvePrompt(value)}
        />
      ) : null}
    </>
  );
}

interface PromptDialogProps {
  request: {
    title: string;
    message: string;
    label: string;
    initial: string;
    placeholder: string;
    confirmLabel: string;
  };
  onCancel: () => void;
  onSubmit: (value: string) => void;
}

function PromptDialog({ request, onCancel, onSubmit }: PromptDialogProps) {
  const [value, setValue] = useState(request.initial);
  const trimmed = value.trim();

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (trimmed) onSubmit(trimmed);
  };

  return (
    <Modal
      title={request.title}
      subtitle={request.message || undefined}
      onClose={onCancel}
      footer={
        <>
          <button className="btn" onClick={onCancel}>
            Cancel
          </button>
          <button
            className="btn btn--primary"
            type="submit"
            form="prompt-dialog-form"
            disabled={!trimmed}
          >
            {request.confirmLabel}
          </button>
        </>
      }
    >
      <form id="prompt-dialog-form" onSubmit={submit}>
        <div className="field">
          <label className="field__label" htmlFor="prompt-dialog-input">
            {request.label}
          </label>
          <input
            id="prompt-dialog-input"
            className="input"
            value={value}
            onChange={(event) => setValue(event.target.value)}
            placeholder={request.placeholder}
            spellCheck={false}
            autoComplete="off"
            data-autofocus
          />
        </div>
      </form>
    </Modal>
  );
}

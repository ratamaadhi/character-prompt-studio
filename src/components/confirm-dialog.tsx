import { Dialog } from "radix-ui";
import { useRef } from "react";
import { Button } from "@/components/ui/button";

export type ConfirmRequest = {
  title: string;
  description: string;
  confirmLabel: string;
  cancelLabel?: string;
  tone?: "default" | "destructive";
  onConfirm: () => void;
};

/** A small in-app confirmation, matching the Reverse "Ganti edit manual?" dialog. */
export function ConfirmDialog({ request, onCancel }: { request: ConfirmRequest | null; onCancel: () => void }) {
  // The dialog has no Radix trigger, so remember what had focus when it opened and hand focus back on close.
  const opener = useRef<HTMLElement | null>(null);
  if (request && !opener.current && typeof document !== "undefined") {
    opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  }

  return (
    <Dialog.Root open={!!request} onOpenChange={(open) => !open && onCancel()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/60" />
        <Dialog.Content
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            const el = opener.current;
            opener.current = null;
            if (!el?.isConnected) return;
            // A confirmed action can disable the opener (e.g. a busy fieldset); stay inside its dialog instead.
            if (!el.matches(":disabled")) el.focus({ preventScroll: true });
            else el.closest<HTMLElement>('[role="dialog"]')?.focus({ preventScroll: true });
          }}
          className="fixed top-1/2 left-1/2 z-50 w-[min(92vw,400px)] -translate-x-1/2 -translate-y-1/2 rounded-[18px] bg-card p-5 shadow-xl outline-none"
        >
          <Dialog.Title className="text-base font-bold">{request?.title}</Dialog.Title>
          <Dialog.Description className="mt-1.5 text-sm text-pretty text-muted-foreground">{request?.description}</Dialog.Description>
          <div className="mt-4 flex justify-end gap-2">
            <Button variant="secondary" onClick={onCancel}>
              {request?.cancelLabel ?? "Batal"}
            </Button>
            <Button
              variant={request?.tone === "destructive" ? "destructive" : "default"}
              onClick={() => {
                const action = request?.onConfirm;
                onCancel();
                action?.();
              }}
            >
              {request?.confirmLabel}
            </Button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

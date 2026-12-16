import { Dialog } from "radix-ui";
import { useRef, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { useLocale } from "@/lib/locale";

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
  const { t } = useLocale();
  return (
    <AppDialog open={!!request} onClose={onCancel} title={request?.title} description={request?.description}>
      <div className="mt-5 flex flex-wrap justify-end gap-2">
        <Button variant="secondary" onClick={onCancel}>
          {request?.cancelLabel ?? t("Batal", "Cancel")}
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
    </AppDialog>
  );
}

/** The in-app dialog frame: overlay, card, title and description; the caller supplies the body. */
export function AppDialog({ open, onClose, title, description, children }: {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  description: ReactNode;
  children: ReactNode;
}) {
  // The dialog has no Radix trigger, so remember what had focus when it opened and hand focus back on close.
  const opener = useRef<HTMLElement | null>(null);
  if (open && !opener.current && typeof document !== "undefined") {
    opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  }

  return (
    <Dialog.Root open={open} onOpenChange={(next) => !next && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/50 duration-150 supports-backdrop-filter:backdrop-blur-xs dark:bg-black/65 data-open:animate-in data-open:fade-in-0 data-closed:animate-out data-closed:fade-out-0" />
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
          className="fixed top-1/2 left-1/2 z-50 w-[min(92vw,400px)] -translate-x-1/2 -translate-y-1/2 rounded-[18px] bg-card p-5 text-card-foreground shadow-[0_12px_32px_-8px_rgb(0_0_0/0.28)] duration-150 outline-none data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95"
        >
          <Dialog.Title className="text-[15px] leading-snug font-bold text-foreground">{title}</Dialog.Title>
          <Dialog.Description className="mt-1.5 text-sm leading-relaxed text-pretty text-muted-foreground">{description}</Dialog.Description>
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

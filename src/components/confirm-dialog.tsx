import { Dialog } from "radix-ui";
import { Button } from "@/components/ui/button";

export type ConfirmRequest = {
  title: string;
  description: string;
  confirmLabel: string;
  cancelLabel?: string;
  onConfirm: () => void;
};

/** A small in-app confirmation, matching the Reverse "Ganti edit manual?" dialog. */
export function ConfirmDialog({ request, onCancel }: { request: ConfirmRequest | null; onCancel: () => void }) {
  return (
    <Dialog.Root open={!!request} onOpenChange={(open) => !open && onCancel()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/60" />
        <Dialog.Content className="fixed top-1/2 left-1/2 z-50 w-[min(92vw,400px)] -translate-x-1/2 -translate-y-1/2 rounded-[18px] bg-card p-5 shadow-xl outline-none">
          <Dialog.Title className="text-base font-bold">{request?.title}</Dialog.Title>
          <Dialog.Description className="mt-1.5 text-sm text-pretty text-muted-foreground">{request?.description}</Dialog.Description>
          <div className="mt-4 flex justify-end gap-2">
            <Button variant="secondary" onClick={onCancel}>
              {request?.cancelLabel ?? "Batal"}
            </Button>
            <Button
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

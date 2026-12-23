import { XIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useLocale } from "@/lib/locale";

export interface DeleteRejections {
  title: string;
  items: { id: string; name: string; reason: string }[];
}

/** What a permanent delete left behind, and why, until dismissed. */
export function DeleteRejectionsNotice({ rejections, onDismiss, className }: {
  rejections: DeleteRejections;
  onDismiss: () => void;
  className?: string;
}) {
  const { t } = useLocale();
  return (
    <div role="status" className={className}>
      <div className="flex items-start justify-between gap-3 rounded-[18px] bg-card p-4">
        <div className="flex flex-col gap-1.5 text-sm">
          <p className="font-bold">{rejections.title}</p>
          <ul className="list-disc space-y-0.5 pl-5 text-xs text-muted-foreground">
            {rejections.items.map((item) => (
              <li key={item.id}>
                <span className="font-semibold text-foreground">{item.name}</span> — {item.reason}
              </li>
            ))}
          </ul>
        </div>
        <Button type="button" variant="ghost" size="icon" aria-label={t("Tutup pemberitahuan", "Dismiss notice")} onClick={onDismiss}>
          <XIcon />
        </Button>
      </div>
    </div>
  );
}

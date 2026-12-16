import { useNavigate } from "@tanstack/react-router";
import { ChevronDownIcon } from "lucide-react";
import { useState } from "react";
import { ConfirmDialog, type ConfirmRequest } from "@/components/confirm-dialog";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useLocale } from "@/lib/locale";
import {
  menuTargetDescription,
  menuTargetRoute,
  readSlotOccupant,
  writeSlotToDraft,
  type MenuSlotTarget,
} from "@/lib/menu-draft";
import type { Upload } from "@/server/contract";

const COMPOSER_SLOTS: (0 | 1 | 2 | 3)[] = [0, 1, 2, 3];

/** "Use in…": puts the media in a menu slot (asking first when the slot is taken) and opens that menu. */
export function UseInMenu({ item }: { item: Upload }) {
  const { locale, t } = useLocale();
  const navigate = useNavigate();
  const [confirm, setConfirm] = useState<ConfirmRequest | null>(null);

  function apply(target: MenuSlotTarget) {
    writeSlotToDraft(target, item, undefined, locale);
    void navigate({ to: menuTargetRoute(target) });
  }

  function pick(target: MenuSlotTarget) {
    const occupant = readSlotOccupant(target);
    if (occupant && occupant.id !== item.id) {
      const targetDesc = menuTargetDescription(target, locale);
      setConfirm({
        title: t("Ganti isi slot?", "Replace slot contents?"),
        description: t(
          `Slot ${targetDesc} sudah berisi “${occupant.name}”. Ganti dengan “${item.name}”?`,
          `Slot ${targetDesc} already contains “${occupant.name}”. Replace with “${item.name}”?`,
        ),
        confirmLabel: t("Ganti", "Replace"),
        onConfirm: () => apply(target),
      });
      return;
    }
    apply(target);
  }

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button type="button">
            {t("Pakai di…", "Use in…")}
            <ChevronDownIcon />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-auto min-w-52">
          {item.kind === "image" && (
            <>
              <DropdownMenuItem onSelect={() => pick({ menu: "character", slot: "upload" })}>
                <span>{t("Karakter", "Character")}</span>
                <span className="ml-auto pl-3 text-xs text-muted-foreground">@image_1</span>
              </DropdownMenuItem>
              <DropdownMenuSub>
                <DropdownMenuSubTrigger>Composer</DropdownMenuSubTrigger>
                <DropdownMenuSubContent className="min-w-44">
                  {COMPOSER_SLOTS.map((slot) => {
                    const occupant = readSlotOccupant({ menu: "composer", slot });
                    return (
                      <DropdownMenuItem key={slot} onSelect={() => pick({ menu: "composer", slot })}>
                        <span>@image_{slot + 1}</span>
                        {occupant && (
                          <span className="ml-auto max-w-28 truncate pl-3 text-xs text-muted-foreground">
                            {occupant.name}
                          </span>
                        )}
                      </DropdownMenuItem>
                    );
                  })}
                </DropdownMenuSubContent>
              </DropdownMenuSub>
              <DropdownMenuItem onSelect={() => pick({ menu: "motion", slot: "photo" })}>
                <span>Motion</span>
                <span className="ml-auto pl-3 text-xs text-muted-foreground">{t("Foto karakter", "Character photo")}</span>
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => pick({ menu: "reverse", slot: "image" })}>
                <span>Reverse</span>
                <span className="ml-auto pl-3 text-xs text-muted-foreground">@image_1</span>
              </DropdownMenuItem>
            </>
          )}
          {item.kind === "video" && (
            <DropdownMenuItem onSelect={() => pick({ menu: "motion", slot: "video" })}>
              <span>Motion</span>
              <span className="ml-auto pl-3 text-xs text-muted-foreground">{t("Video referensi", "Reference video")}</span>
            </DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      <ConfirmDialog request={confirm} onCancel={() => setConfirm(null)} />
    </>
  );
}

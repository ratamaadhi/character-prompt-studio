import { useId, type Ref } from "react";
import { frameRatios, IMAGE_RATIOS, type FrameRatio, type ImageRatio } from "@/core/prompt/ratio";
import { Select, SelectContent, SelectItem, SelectValue } from "@/components/ui/select";
import { ChipSelectTrigger } from "@/components/workspace/control-rail";
import { ratioLabel } from "@/lib/imagegen";
import { useLocale } from "@/lib/locale";

interface RatioSelectProps<R extends ImageRatio> {
  id?: string;
  value: R;
  /** The choices; include "auto" only where a prompt may leave the ratio out. */
  options: readonly R[];
  /** The ratio "auto" stands for, where the prompt states one anyway. */
  autoRatio?: FrameRatio;
  onChange: (ratio: R) => void;
  disabled?: boolean;
}

/** Picks the output ratio a prompt states. */
export function RatioSelect<R extends ImageRatio>({ id, value, options, autoRatio, onChange, disabled }: RatioSelectProps<R>) {
  const { locale, t } = useLocale();
  const autoLabel = autoRatio ? t(`Ikuti layout (${autoRatio})`, `From layout (${autoRatio})`) : t("Tidak disebut", "Not stated");
  return (
    <Select value={value} disabled={disabled} onValueChange={(v) => onChange(v as R)}>
      <ChipSelectTrigger id={id} className="w-full tabular-nums">
        <SelectValue />
      </ChipSelectTrigger>
      <SelectContent>
        {options.map((ratio) => (
          <SelectItem key={ratio} value={ratio} className="tabular-nums">
            {ratio === "auto" ? autoLabel : ratioLabel(ratio, locale)}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

export const composerRatioOptions = frameRatios;
export const characterRatioOptions = IMAGE_RATIOS;

/** The "Rasio output" card of the block editors. */
export function RatioBlock<R extends ImageRatio>({
  note,
  fields,
  options,
  disabled,
  sectionRef,
  scrollMarginTop,
}: {
  note: string;
  fields: { label: string; value: R; autoRatio?: FrameRatio; onChange: (ratio: R) => void }[];
  options: readonly R[];
  disabled: boolean;
  sectionRef?: Ref<HTMLElement>;
  scrollMarginTop?: number;
}) {
  const { t } = useLocale();
  const id = useId();
  return (
    <section ref={sectionRef} style={{ scrollMarginTop }} className="rounded-[18px] bg-card p-4">
      <h3 className="text-sm font-bold">{t("Rasio output", "Output ratio")}</h3>
      <p className="mt-1 mb-2.5 text-xs leading-relaxed text-muted-foreground">{note}</p>
      <div className="flex flex-col gap-2.5">
        {fields.map((field, i) => (
          <div key={field.label} className="flex items-center justify-between gap-3">
            <label htmlFor={`${id}-${i}`} className="text-xs font-semibold text-foreground">{field.label}</label>
            <div className="w-48 shrink-0">
              <RatioSelect id={`${id}-${i}`} value={field.value} options={options} autoRatio={field.autoRatio} onChange={field.onChange} disabled={disabled} />
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

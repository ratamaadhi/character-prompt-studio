import { Loader2Icon, MonitorIcon } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { formatDay, type DeviceList } from "@/lib/account-status";
import { useLocale } from "@/lib/locale";

const OS_NAMES: Record<string, string> = { darwin: "macOS", win32: "Windows", linux: "Linux" };

/**
 * The account's devices with a release button each (D29: 3 devices, 3 releases per 30 days). This device
 * has no button: signing out is how to leave it.
 */
export function DeviceListView({ list, currentDeviceId, onRelease }: {
  list: DeviceList;
  currentDeviceId: string | null;
  onRelease: (deviceId: string) => Promise<void>;
}) {
  const { t, locale } = useLocale();
  const [releasing, setReleasing] = useState<string | null>(null);

  async function release(deviceId: string) {
    setReleasing(deviceId);
    try {
      await onRelease(deviceId);
    } finally {
      setReleasing(null);
    }
  }

  return (
    <div className="flex flex-col gap-2">
      <ul className="flex flex-col gap-1.5">
        {list.devices.map((device) => (
          <li key={device.deviceId} className="flex flex-wrap items-center gap-3 rounded-[14px] bg-frame px-3.5 py-2.5">
            <MonitorIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold">{device.hostname}</p>
              <p className="text-xs text-muted-foreground">
                {OS_NAMES[device.os] ?? device.os} · {t("terakhir aktif", "last active")} {formatDay(device.lastSeenAt, locale)}
              </p>
            </div>
            {device.deviceId === currentDeviceId ? (
              <span className="text-xs font-semibold text-muted-foreground">{t("Perangkat ini", "This device")}</span>
            ) : (
              <Button
                variant="secondary"
                size="sm"
                disabled={releasing !== null || list.releasesLeft === 0}
                onClick={() => void release(device.deviceId)}
              >
                {releasing === device.deviceId && <Loader2Icon className="animate-spin" />}
                {t("Lepas", "Release")}
              </Button>
            )}
          </li>
        ))}
      </ul>
      <p className="px-1.5 pb-1 text-xs text-muted-foreground">
        {t(
          `Sisa lepas perangkat bulan ini: ${list.releasesLeft} dari 3. Perangkat yang dilepas tetap jalan sampai tokennya habis.`,
          `Releases left this month: ${list.releasesLeft} of 3. A released device keeps working until its token expires.`,
        )}
      </p>
    </div>
  );
}

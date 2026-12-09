import { useNavigate } from "@tanstack/react-router";
import { useEffect } from "react";
import { getDesktopApi } from "@/lib/desktop";

/** Lets the Electron app menu open in-app pages (Tentang) without reloading the window. */
export function DesktopBridge() {
  const navigate = useNavigate();
  useEffect(() => getDesktopApi()?.onNavigate((path) => void navigate({ to: path })), [navigate]);
  return null;
}

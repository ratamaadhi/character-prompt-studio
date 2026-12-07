import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/history")({
  head: () => ({ meta: [{ title: "Riwayat · Prompt Studio" }] }),
  component: () => <main className="px-6 py-4 text-muted-foreground">Riwayat segera hadir.</main>,
});

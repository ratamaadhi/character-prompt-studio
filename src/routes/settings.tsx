import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/settings")({
  head: () => ({ meta: [{ title: "Pengaturan · Prompt Studio" }] }),
  component: () => <main className="px-6 py-4 text-muted-foreground">Pengaturan segera hadir.</main>,
});

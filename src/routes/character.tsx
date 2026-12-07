import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/character")({
  head: () => ({ meta: [{ title: "Karakter · Prompt Studio" }] }),
  component: () => <main className="px-6 py-4 text-muted-foreground">Karakter segera hadir.</main>,
});

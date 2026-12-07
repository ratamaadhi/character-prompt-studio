import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/motion")({
  head: () => ({ meta: [{ title: "Motion · Prompt Studio" }] }),
  component: () => <main className="px-6 py-4 text-muted-foreground">Motion segera hadir.</main>,
});

import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { JobLibrary } from "@/components/history/job-library";

export const Route = createFileRoute("/history")({
  validateSearch: z.object({ job: z.string().optional(), q: z.string().optional() }),
  head: () => ({ meta: [{ title: "Riwayat · Character Prompt Studio" }] }),
  component: HistoryPage,
});

function HistoryPage() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  return (
    <JobLibrary
      archived={false}
      search={search}
      setSearch={(patch) => navigate({ search: (prev) => ({ ...prev, ...patch }), resetScroll: false })}
    />
  );
}

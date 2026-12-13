import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { JobLibrary } from "@/components/history/job-library";

export const Route = createFileRoute("/archive")({
  validateSearch: z.object({ job: z.string().optional(), q: z.string().optional() }),
  head: () => ({ meta: [{ title: "Arsip · Character Prompt Studio" }] }),
  component: ArchivePage,
});

function ArchivePage() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  return (
    <JobLibrary
      archived={true}
      search={search}
      setSearch={(patch) => navigate({ search: (prev) => ({ ...prev, ...patch }), resetScroll: false })}
    />
  );
}

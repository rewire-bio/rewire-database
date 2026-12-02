import { dataPin } from "@/lib/data-pin";
import { allUseCaseLeaderboards } from "@/lib/release-leaderboard";
import { releaseBoards } from "@/lib/use-case-boards";
import { buildCatalogue } from "@/lib/catalogue-build";
import { generateLlmsFullText } from "@/lib/llm-discoverability";

export const dynamic = "force-dynamic";

export function GET() {
  return new Response(generateLlmsFullText(dataPin().release_id, allUseCaseLeaderboards(), releaseBoards(dataPin().release_id), (id) => buildCatalogue().query.record(id) ?? null), {
    headers: {
      "Content-Type": "text/markdown; charset=utf-8",
      "Cache-Control": "public, max-age=300",
    },
  });
}

import fs from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { fetchLocal, withBuiltServer } from "./check-ssr-build";
import {
  buildReports,
  comparePage,
  runWithConcurrency,
  upsertPrComment,
  type PageComparison,
  type PageRenderInput,
} from "./render-report-lib";

const DEFAULT_LIVE_ORIGIN = "https://benchmarks.rewirebio.io";
const DEFAULT_PAGES_FILE = "scripts/render-pages.json";
const DEFAULT_OUT_DIR = "workbench/render-report";
const CONCURRENCY = 4;
const LIVE_TIMEOUT_MS = 30_000;

function savedFilePath(baseDir: string, routePath: string): string {
  const cleaned = routePath.replace(/^\/+/, "");
  const relative =
    cleaned === ""
      ? "index.html"
      : cleaned.endsWith("/")
        ? path.join(cleaned, "index.html")
        : cleaned;
  const resolved = path.resolve(baseDir, relative);
  const root = path.resolve(baseDir);
  if (!resolved.startsWith(root + path.sep)) {
    throw new Error(`Unsafe route path for artifact file: ${routePath}`);
  }
  return resolved;
}

async function writeSavedResponse(baseDir: string, routePath: string, body: string): Promise<void> {
  const file = savedFilePath(baseDir, routePath);
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, body, "utf8");
}

async function fetchReleaseId(fetchFn: () => Promise<Response>): Promise<{ releaseId: string | null; error?: string }> {
  try {
    const response = await fetchFn();
    if (!response.ok) return { releaseId: null, error: `HTTP ${response.status}` };
    const manifest = (await response.json()) as { release_id?: unknown };
    return typeof manifest.release_id === "string" && manifest.release_id
      ? { releaseId: manifest.release_id }
      : { releaseId: null, error: "missing release_id" };
  } catch (error) {
    return { releaseId: null, error: error instanceof Error ? error.message : String(error) };
  }
}

async function loadPages(pagesFile: string): Promise<string[]> {
  const raw = await fs.readFile(pagesFile, "utf8");
  const parsed = JSON.parse(raw) as unknown;
  if (!Array.isArray(parsed) || parsed.some((entry) => typeof entry !== "string" || !entry.startsWith("/"))) {
    throw new Error(`${pagesFile} must be a JSON array of paths starting with "/"`);
  }
  return parsed;
}

async function generateReport(): Promise<void> {
  const liveOrigin = process.env.RENDER_LIVE_ORIGIN || DEFAULT_LIVE_ORIGIN;
  const outDir = process.env.RENDER_OUT_DIR || DEFAULT_OUT_DIR;
  const pages = await loadPages(DEFAULT_PAGES_FILE);
  const prDir = path.join(outDir, "pr");
  const liveDir = path.join(outDir, "live");

  await fs.rm(outDir, { recursive: true, force: true });
  await fs.mkdir(outDir, { recursive: true });

  const result = await withBuiltServer(async () => {
    const prManifest = await fetchReleaseId(() => fetchLocal("/release-manifest.json"));
    if (!prManifest.releaseId) {
      throw new Error(`Could not read pull request /release-manifest.json (${prManifest.error ?? "unknown error"})`);
    }
    const liveManifest = await fetchReleaseId(() =>
      fetch(new URL("/release-manifest.json", liveOrigin), {
        redirect: "manual",
        signal: AbortSignal.timeout(LIVE_TIMEOUT_MS),
      }),
    );

    const localFailures: string[] = [];

    const fetched = await runWithConcurrency(pages, CONCURRENCY, async (routePath) => {
      let prStatus = 0;
      let prBody = "";
      let prContentType = "";
      try {
        const prRes = await fetchLocal(routePath);
        prStatus = prRes.status;
        prContentType = prRes.headers.get("content-type") ?? "";
        prBody = await prRes.text();
        await writeSavedResponse(prDir, routePath, prBody);
        if (prStatus >= 500) {
          localFailures.push(`${routePath}: HTTP ${prStatus}`);
        }
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        localFailures.push(`${routePath}: ${message}`);
        prStatus = 500;
        prBody = `Local render failed: ${message}`;
      }

      let liveStatus: number | null = null;
      let liveBody: string | null = null;
      let liveContentType = "";
      let liveError: string | undefined;
      try {
        const liveRes = await fetch(new URL(routePath, liveOrigin), {
          redirect: "manual",
          signal: AbortSignal.timeout(LIVE_TIMEOUT_MS),
        });
        liveStatus = liveRes.status;
        liveContentType = liveRes.headers.get("content-type") ?? "";
        liveBody = await liveRes.text();
        await writeSavedResponse(liveDir, routePath, liveBody);
      } catch (error) {
        liveError = error instanceof Error ? error.message : String(error);
      }

      const input: PageRenderInput = {
        path: routePath,
        prStatus,
        prBody,
        prContentType,
        liveStatus,
        liveBody,
        liveContentType,
        liveError,
      };
      return comparePage(input);
    });

    const liveReachable = liveManifest.releaseId !== null || fetched.some((page) => page.live !== null);
    const comparisons: PageComparison[] = liveReachable
      ? fetched
      : fetched.map((page) => ({ ...page, liveError: undefined }));

    const reports = buildReports({
      liveOrigin,
      prReleaseId: prManifest.releaseId,
      liveReleaseId: liveManifest.releaseId,
      liveReachable,
      liveReachableError: liveManifest.error,
      pages: comparisons,
    });

    return { reports, localFailures };
  });

  await fs.writeFile(path.join(outDir, "summary.md"), `${result.reports.summaryMarkdown}\n`, "utf8");
  await fs.writeFile(path.join(outDir, "report.md"), `${result.reports.fullMarkdown}\n`, "utf8");

  console.log(result.reports.summaryMarkdown);

  if (process.env.GITHUB_STEP_SUMMARY) {
    await fs.appendFile(process.env.GITHUB_STEP_SUMMARY, `${result.reports.summaryMarkdown}\n`, "utf8");
  }

  if (result.localFailures.length > 0) {
    throw new Error(`Pull request server failed to render: ${result.localFailures.join("; ")}`);
  }
}

async function postComment(): Promise<void> {
  const outDir = process.env.RENDER_OUT_DIR || DEFAULT_OUT_DIR;
  const token = process.env.GITHUB_TOKEN || "";
  const repository = process.env.GITHUB_REPOSITORY || "";
  const prNumber = Number(process.env.PR_NUMBER || "");
  if (!token || !repository || !Number.isInteger(prNumber) || prNumber <= 0) {
    throw new Error("Posting a PR comment requires GITHUB_TOKEN, GITHUB_REPOSITORY and PR_NUMBER");
  }
  const summary = await fs.readFile(path.join(outDir, "summary.md"), "utf8");
  const outcome = await upsertPrComment({ repository, prNumber, token, body: summary });
  console.log(`PR render report comment ${outcome.action} (id ${outcome.id}).`);
}

async function main() {
  if (process.argv.includes("--post-comment")) {
    await postComment();
  } else {
    await generateReport();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}

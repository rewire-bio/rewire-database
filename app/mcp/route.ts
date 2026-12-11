import { handleMcpGet, handleMcpOptions, handleMcpRequest } from "@/lib/mcp-server";

export const dynamic = "force-dynamic";

export function GET() {
  return handleMcpGet();
}

export function POST(request: Request) {
  return handleMcpRequest(request);
}

export function OPTIONS() {
  return handleMcpOptions();
}

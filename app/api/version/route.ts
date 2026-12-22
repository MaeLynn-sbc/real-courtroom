import { readFile } from "node:fs/promises";
import path from "node:path";

import { NextResponse } from "next/server";

// The running build's id, so an open staff screen can notice a deploy and
// reload itself (features/open-play-capacity/components/live-page-refresh.tsx)
// instead of running stale JavaScript until someone remembers to refresh.
// Read once per process: a deploy restarts the process.
export const dynamic = "force-dynamic";

let version: string | null = null;

export async function GET() {
  if (version === null) {
    version = await readFile(path.join(process.cwd(), ".next", "BUILD_ID"), "utf8")
      .then((id) => id.trim())
      .catch(() => "dev");
  }
  return NextResponse.json({ version }, { headers: { "Cache-Control": "no-store" } });
}

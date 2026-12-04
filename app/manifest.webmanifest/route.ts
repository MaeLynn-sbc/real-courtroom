import { siteManifest } from "@/lib/site-manifest";

export const dynamic = "force-static";

export function GET() {
  return new Response(JSON.stringify(siteManifest()), {
    headers: { "Content-Type": "application/manifest+json" },
  });
}

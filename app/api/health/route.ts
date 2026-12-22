import { previewReady } from "@/lib/durable-preview";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  return Response.json(
    { status: "alive", mode: process.env.NEXT_PUBLIC_AIDEX_PLANNING_ONLY === "enabled" ? "planning" : "preview", accountsReady: await previewReady(), paymentsReady: false },
    { headers: { "Cache-Control": "no-store" } },
  );
}

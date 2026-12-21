export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function GET() {
  return Response.json(
    { status: "alive", mode: "preview", accountsReady: false, paymentsReady: false },
    { headers: { "Cache-Control": "no-store" } },
  );
}

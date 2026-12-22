/**
 * The legacy store is disk- and process-backed and is not safe for hosted account data.
 * Keep the prototype available only in development until the durable store is wired.
 */
export function blockLegacyHostedApi(): Response | null {
  if (process.env.NEXT_PUBLIC_AIDEX_PLANNING_ONLY !== "enabled" && process.env.NODE_ENV === "development" && !process.env.VERCEL) return null;
  return Response.json(
    { error: "Account and savings features are not enabled on this deployment." },
    { status: 503, headers: { "Cache-Control": "no-store" } },
  );
}

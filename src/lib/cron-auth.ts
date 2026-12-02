import { timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";

/**
 * The scheduled-sync routes (vercel.json crons) are protected by CRON_SECRET:
 * Vercel's scheduler sends `Authorization: Bearer $CRON_SECRET`, and a manual
 * call sends the same. Spaces or a line break pasted around the value in
 * Vercel are ignored. A refusal says which problem it is - the secret isn't
 * set on this deployment, no token came, or the token doesn't match -
 * without giving anything away about the secret itself.
 *
 * Returns the 401 response to send, or null when the request may go ahead.
 */
export function cronUnauthorized(request: NextRequest): NextResponse | null {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret) return deny("CRON_SECRET isn't set on this deployment: add it in Vercel for Production, then redeploy.");
  const header = request.headers.get("authorization")?.trim() ?? "";
  const token = /^Bearer\s+(.+)$/i.exec(header)?.[1].trim();
  if (!token) return deny(header ? "The Authorization header isn't a Bearer token." : "No Authorization header came with the request.");
  const given = Buffer.from(token);
  const expected = Buffer.from(secret);
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) {
    return deny("The bearer token doesn't match this deployment's CRON_SECRET.");
  }
  return null;
}

function deny(reason: string): NextResponse {
  return NextResponse.json({ error: "Unauthorized", reason }, { status: 401 });
}

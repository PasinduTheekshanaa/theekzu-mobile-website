import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { revalidatePath, revalidateTag } from "next/cache";
import { canonicalIndexNowUrls, submitIndexNow } from "@/lib/indexNow";
import { SITE_ORIGIN } from "@/config/site";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 10;

export async function POST(request: NextRequest) {
  const authorization = request.headers.get("authorization") || "";
  const token = authorization.startsWith("Bearer ") ? authorization.slice(7).trim() : "";
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!token || !supabaseUrl || !supabaseKey) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const db = createClient(supabaseUrl, supabaseKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: { user }, error: authError } = await db.auth.getUser(token);
  if (authError || !user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { data: admin, error: adminError } = await db.from("admin_users").select("user_id").eq("user_id", user.id).maybeSingle();
  if (adminError || !admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  let body: { paths?: unknown };
  try { body = await request.json(); } catch { return NextResponse.json({ error: "Invalid JSON" }, { status: 400 }); }
  if (!Array.isArray(body.paths) || body.paths.length > 100) return NextResponse.json({ error: "Invalid URL list" }, { status: 400 });
  const urls = canonicalIndexNowUrls(body.paths);
  const requestedPaths = body.paths.filter((path): path is string => typeof path === "string").map(path => path.trim());
  if (requestedPaths.length !== body.paths.length || !urls.length || urls.length !== new Set(requestedPaths).size) return NextResponse.json({ error: "Invalid or private URL" }, { status: 422 });
  if (urls.some((url) => new URL(url).origin !== SITE_ORIGIN)) return NextResponse.json({ error: "Invalid host" }, { status: 422 });

  revalidateTag("theekzu-public-catalog");
  for (const path of new Set(urls.map((url) => new URL(url).pathname))) revalidatePath(path);
  if (process.env.NODE_ENV !== "production" || process.env.VERCEL_ENV !== "production" || process.env.INDEXNOW_ENABLED !== "true" || process.env.INDEXNOW_APPROVED !== "true") {
    return NextResponse.json({ submitted: false, reason: "disabled" }, { status: 200 });
  }
  const result = await submitIndexNow(urls.map((url) => new URL(url).pathname));
  if (!result.submitted) console.warn("[IndexNow] Notification was not accepted", { status: result.status, reason: result.reason });
  else console.info("[IndexNow] URLs submitted", { count: urls.length, status: result.status });
  return NextResponse.json(result, { status: result.submitted ? 200 : 202 });
}

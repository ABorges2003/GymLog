// GymLog: creates an account for someone else. Only admins (public.app_admins)
// may call it. Runs on Supabase (Deno), where the service role key is a
// built-in secret: it never leaves the server and is never in the app.
//
// Deploy: Supabase dashboard -> Edge Functions -> Deploy a new function ->
// Via Editor, name "create-user", paste this file, and turn OFF "Verify JWT"
// (this function checks the caller itself, below).
//
// Request:  POST { "email": "...", "password": "..." } with the caller's
//           session token (supabase.functions.invoke does it).
// Response: 200 { id, email } or 4xx { error: code }.
import { createClient } from "npm:@supabase/supabase-js@2";

type Body = { email?: unknown; password?: unknown };

function reply(status: number, body: Record<string, unknown>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

Deno.serve(async (req) => {
  if (req.method !== "POST") return reply(405, { error: "method_not_allowed" });

  const admin = createClient(
    Deno.env.get("SUPABASE_URL") ?? "",
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "",
    { auth: { persistSession: false, autoRefreshToken: false } },
  );

  // Who is calling: their session token must be valid...
  const token = (req.headers.get("Authorization") ?? "").replace(
    /^Bearer\s+/i,
    "",
  );
  if (!token) return reply(401, { error: "not_signed_in" });
  const { data: caller, error: callerError } = await admin.auth.getUser(token);
  if (callerError || !caller.user) return reply(401, { error: "not_signed_in" });

  // ...and they must be an admin.
  const { data: adminRow, error: adminError } = await admin
    .from("app_admins")
    .select("user_id")
    .eq("user_id", caller.user.id)
    .maybeSingle();
  if (adminError) return reply(500, { error: "check_failed" });
  if (!adminRow) return reply(403, { error: "not_admin" });

  let body: Body;
  try {
    body = await req.json();
  } catch {
    return reply(400, { error: "invalid_body" });
  }
  const email =
    typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  const password = typeof body.password === "string" ? body.password : "";
  if (!EMAIL.test(email)) return reply(400, { error: "invalid_email" });
  if (password.length < 8 || password.length > 72) {
    return reply(400, { error: "invalid_password" });
  }

  // Confirmed at once: nobody has to open an email.
  const { data, error } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
  });
  if (error) {
    const exists = error.code === "email_exists" || error.status === 422;
    return reply(400, { error: exists ? "email_exists" : "create_failed" });
  }
  return reply(200, { id: data.user?.id, email: data.user?.email });
});

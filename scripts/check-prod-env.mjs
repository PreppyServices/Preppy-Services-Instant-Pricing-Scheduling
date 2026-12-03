// Fails a production build when fallback quotes cannot be stored.
// Preview, local dev, and npm test leave VERCEL_ENV unset or set to preview.

const required = ["SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY"];

if (process.env.VERCEL_ENV !== "production") {
  process.exit(0);
}

const missing = required.filter((name) => !String(process.env[name] || "").trim());
if (missing.length) {
  console.error(
    `Production build blocked. Missing ${missing.join(", ")}. Fallback quotes cannot confirm a save without Supabase.`
  );
  process.exit(1);
}

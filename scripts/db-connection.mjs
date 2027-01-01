/**
 * Cadena de conexión a Postgres de Supabase.
 * En redes solo IPv4 hay que usar el pooler (SUPABASE_POOLER_HOST).
 */
export function getPgConnectionString() {
  if (process.env.DATABASE_URL) return process.env.DATABASE_URL;

  const url =
    process.env.NEXT_PUBLIC_SUPABASE_URL ||
    "https://dmqcuncnfvvwycymeltd.supabase.co";
  const password = process.env.SUPABASE_DB_PASSWORD;
  if (!password) {
    throw new Error("Falta SUPABASE_DB_PASSWORD.");
  }

  const projectRef = url.replace("https://", "").replace(".supabase.co", "");
  const encoded = encodeURIComponent(password);
  const poolerHost =
    process.env.SUPABASE_POOLER_HOST || "aws-2-us-east-1.pooler.supabase.com";

  if (poolerHost) {
    return `postgresql://postgres.${projectRef}:${encoded}@${poolerHost}:5432/postgres`;
  }

  return `postgresql://postgres:${encoded}@db.${projectRef}.supabase.co:5432/postgres`;
}

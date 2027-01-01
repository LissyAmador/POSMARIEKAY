/** Conexión pública al proyecto Supabase de este POS. La clave publishable es de cliente. */
export const DEFAULT_SUPABASE_URL = "https://dmqcuncnfvvwycymeltd.supabase.co";
export const DEFAULT_SUPABASE_ANON_KEY =
  "sb_publishable_LZIedIMxZu4qB1lXVrzoqA_y5hjE0Xt";

export function getSupabaseUrl() {
  return process.env.NEXT_PUBLIC_SUPABASE_URL || DEFAULT_SUPABASE_URL;
}

export function getSupabaseAnonKey() {
  return process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || DEFAULT_SUPABASE_ANON_KEY;
}

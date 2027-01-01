import { getSupabaseUrl } from "./supabase-config";

export function isDemoMode() {
  if (process.env.NEXT_PUBLIC_DEMO_MODE === "true") return true;
  if (process.env.NEXT_PUBLIC_DEMO_MODE === "false") return false;
  const url = getSupabaseUrl();
  return !url || url === "https://placeholder.supabase.co";
}

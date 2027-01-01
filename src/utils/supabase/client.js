import { createClient } from "@supabase/supabase-js";
import {
  getSupabaseAnonKey,
  getSupabaseUrl,
} from "@/src/lib/supabase-config";

export const supabase = createClient(getSupabaseUrl(), getSupabaseAnonKey());

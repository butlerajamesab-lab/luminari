import { createClient } from "@supabase/supabase-js";
import { choose_session_storage } from "./shared-session-storage";

const supabase_url = import.meta.env.VITE_SUPABASE_URL as string;
const supabase_anon_key = import.meta.env.VITE_SUPABASE_ANON_KEY as string;

if (!supabase_url) throw new Error("Missing VITE_SUPABASE_URL");
if (!supabase_anon_key) throw new Error("Missing VITE_SUPABASE_ANON_KEY");

// undefined = Supabase's default localStorage (shared sign-in switched off).
const session_storage_adapter = choose_session_storage();

export const supabase = createClient(
  supabase_url,
  supabase_anon_key,
  session_storage_adapter ? { auth: { storage: session_storage_adapter } } : undefined,
);

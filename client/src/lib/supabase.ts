import { createClient } from "@supabase/supabase-js";
import { choose_session_storage } from "./shared-session-storage";

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL as string;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string;

if (!supabaseUrl) throw new Error("Missing VITE_SUPABASE_URL");
if (!supabaseAnonKey) throw new Error("Missing VITE_SUPABASE_ANON_KEY");

// undefined = Supabase's default localStorage (shared sign-in switched off).
const sessionStorageAdapter = choose_session_storage();

export const supabase = createClient(
  supabaseUrl,
  supabaseAnonKey,
  sessionStorageAdapter ? { auth: { storage: sessionStorageAdapter } } : undefined,
);

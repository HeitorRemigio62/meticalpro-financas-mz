import { createClient } from '@supabase/supabase-js';

const rawSupabaseUrl = import.meta.env.VITE_SUPABASE_URL as string;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string;

if (!rawSupabaseUrl || !supabaseAnonKey) {
  throw new Error(
    'Variáveis de ambiente VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY são obrigatórias.'
  );
}

// Permite usar URL relativo (/supabase) no desenvolvimento local (mesma origem, sem CORS)
// e qualquer URL absoluto (https://xxx.supabase.co) em produção.
const supabaseUrl =
  rawSupabaseUrl.startsWith('/') && typeof window !== 'undefined'
    ? `${window.location.origin}${rawSupabaseUrl}`
    : rawSupabaseUrl;

export const supabase = createClient(supabaseUrl, supabaseAnonKey, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
  },
});

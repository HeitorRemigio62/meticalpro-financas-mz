import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const MZ_E164_REGEX = /^\+2588[2-7]\d{7}$/;

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  if (req.method !== 'POST') {
    return new Response(JSON.stringify({ error: 'Método não permitido.' }), {
      status: 405,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  try {
    const { phone, password } = (await req.json()) as {
      phone?: string;
      password?: string;
    };

    const cleanPhone = (phone ?? '').trim();
    const cleanPassword = password ?? '';

    if (!MZ_E164_REGEX.test(cleanPhone) || cleanPassword.length < 6) {
      return new Response(
        JSON.stringify({ error: 'Número de telemóvel ou palavra-passe incorrectos.' }),
        { status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
    const anonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? '';

    if (!supabaseUrl || !serviceRoleKey || !anonKey) {
      return new Response(
        JSON.stringify({ error: 'Configuração de autenticação indisponível no servidor.' }),
        { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const adminClient = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    // Localizar a conta única associada ao número +258 sem expor dados ao cliente
    const { data: profile, error: profErr } = await adminClient
      .from('profiles')
      .select('id, email')
      .eq('phone', cleanPhone)
      .maybeSingle();

    if (profErr || !profile) {
      return new Response(
        JSON.stringify({ error: 'Número de telemóvel ou palavra-passe incorrectos.' }),
        { status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    let loginEmail = (profile.email ?? '').trim();
    if (!loginEmail) {
      const { data: authUser } = await adminClient.auth.admin.getUserById(profile.id);
      loginEmail = authUser?.user?.email ?? '';
    }

    const authClient = createClient(supabaseUrl, anonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    // Validar palavra-passe directamente no Supabase Auth (GoTrue)
    let authResult = loginEmail
      ? await authClient.auth.signInWithPassword({ email: loginEmail, password: cleanPassword })
      : await authClient.auth.signInWithPassword({ phone: cleanPhone, password: cleanPassword });

    if (authResult.error || !authResult.data.session) {
      return new Response(
        JSON.stringify({ error: 'Número de telemóvel ou palavra-passe incorrectos.' }),
        { status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    return new Response(
      JSON.stringify({
        session: {
          access_token: authResult.data.session.access_token,
          refresh_token: authResult.data.session.refresh_token,
        },
      }),
      { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  } catch {
    return new Response(
      JSON.stringify({ error: 'Não foi possível validar o início de sessão.' }),
      { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }
});

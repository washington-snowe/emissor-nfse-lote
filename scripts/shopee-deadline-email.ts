import { createClient } from '@supabase/supabase-js';
import { getSupabaseConfig } from '../src/lib/config.ts';
import { serviceKey } from '../src/lib/server-config.ts';
import { shopeeDeadlineDraft, shopeeDeadlineNotice } from '../src/lib/shopee-deadline.ts';
import { dispatchShopeeDeadline } from '../src/lib/email/shopee-deadline-dispatch.ts';

async function main() {
  const [mode, value, limitArg, ...rest] = process.argv.slice(2);
  if (!mode || mode === '--preview') {
    console.log(shopeeDeadlineDraft());
    return;
  }
  if (!['--audience', '--send'].includes(mode) || rest.length || mode === '--audience' && limitArg) {
    throw new Error('Use --preview, --audience ou --send DATA LIMITE (1–25).');
  }
  const active = shopeeDeadlineNotice();
  const sending = mode === '--send';
  const limit = Number(limitArg);
  const env = process.env;
  if (!active) throw new Error('Não há aviso de prazo ativo.');
  if (sending && (active.deadline !== value || env.SHOPEE_DEADLINE_EMAIL_APPROVED !== value ||
      !Number.isInteger(limit) || limit < 1 || limit > 25)) {
    throw new Error('Informe a data aprovada e um limite entre 1 e 25.');
  }
  const supabase = getSupabaseConfig(env), key = serviceKey(env);
  if (!supabase || !key) throw new Error('Configuração privada do Supabase ausente.');
  const client = createClient(supabase.url, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch: (url, options) => fetch(url, { ...options, cache: 'no-store', signal: AbortSignal.timeout(8_000) }) },
  });
  if (!sending) {
    const { data, error } = await client.rpc('count_shopee_deadline_email', { p_deadline: active.deadline });
    if (error) throw new Error('Não foi possível contar o público elegível.');
    console.log({ prazo: active.deadline, contasPendentesDeAviso: data });
    return;
  }
  const counts = await dispatchShopeeDeadline({
    approvedDeadline: active.deadline, limit,
    sender: env.NFSE_EMAIL_FROM ?? '', providerKey: env.SHOPEE_DEADLINE_BREVO_API_KEY ?? '',
    async reserve(deadline) {
      const { data, error } = await client.rpc('reserve_shopee_deadline_email', { p_deadline: deadline }).maybeSingle<{user_id: string; email: string}>();
      if (error) throw new Error('Não foi possível reservar um destinatário. Nenhum envio foi repetido.');
      return data;
    },
    async finish(deadline, user, status, id) {
      const { data, error } = await client.rpc('finish_shopee_deadline_email', { p_deadline: deadline, p_user: user, p_status: status, p_provider_id: id });
      if (error || data !== true) throw new Error('Resultado não confirmado no registro. Não reenviar sem conciliar com o provedor.');
    },
  });
  console.log(counts);
  if (counts.uncertain || counts.refused) process.exitCode = 1;
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : 'O disparo foi interrompido.');
  process.exitCode = 1;
});

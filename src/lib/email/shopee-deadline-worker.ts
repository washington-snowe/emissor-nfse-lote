import 'server-only';
import { createAdminClient } from '@/lib/supabase/admin';
import { emailConfig } from './config';
import { dispatchShopeeDeadline } from './shopee-deadline-dispatch';

export async function dispatchApprovedShopeeNotice(approvedDeadline: string, userId: string) {
  const config = emailConfig(process.env);
  const key = process.env.BREVO_API_KEY;
  const client = createAdminClient();
  if (!config.enabled || !config.sender || !key || !client) throw new Error('Email unavailable');

  return dispatchShopeeDeadline({
    approvedDeadline, sender: config.sender, providerKey: key, limit: 1,
    async reserve(deadline) {
      const { data, error } = await client.rpc('reserve_shopee_deadline_email', { p_deadline: deadline, p_user: userId })
        .maybeSingle<{ user_id: string; email: string }>();
      if (error) throw new Error('Reservation unavailable');
      return data;
    },
    async finish(deadline, user, status, id) {
      const { data, error } = await client.rpc('finish_shopee_deadline_email',
        { p_deadline: deadline, p_user: user, p_status: status, p_provider_id: id });
      if (error || data !== true) throw new Error('Acceptance could not be recorded');
    },
  });
}

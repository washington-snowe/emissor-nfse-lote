import { shopeeDeadlineDraft, shopeeDeadlineNotice } from '../shopee-deadline.ts';
import { mailbox } from './routing.ts';
import { sendInvoiceEmail } from './providers.ts';

type Recipient = { user_id: string; email: string };
type Outcome = 'accepted' | 'uncertain' | 'refused' | 'invalid_address';

export async function dispatchShopeeDeadline({
  approvedDeadline, sender, providerKey, reserve, finish, limit, now = () => new Date(), request = fetch,
}: {
  approvedDeadline: string;
  sender: string;
  providerKey: string;
  reserve: (deadline: string) => Promise<Recipient | null>;
  finish: (deadline: string, user: string, status: Outcome, id: string | null) => Promise<void>;
  limit: number;
  now?: () => Date;
  request?: typeof fetch;
}) {
  if (shopeeDeadlineNotice(now())?.deadline !== approvedDeadline || !mailbox(sender)
    || !providerKey || !Number.isInteger(limit) || limit < 1 || limit > 25) throw new Error('Disparo não autorizado ou fora do período.');

  const counts: Record<Outcome, number> = { accepted: 0, uncertain: 0, refused: 0, invalid_address: 0 };
  for (let index = 0; index < limit && shopeeDeadlineNotice(now())?.deadline === approvedDeadline; index++) {
    const recipient = await reserve(approvedDeadline);
    if (!recipient) break;
    const to = mailbox(recipient.email);
    if (!to) {
      await finish(approvedDeadline, recipient.user_id, 'invalid_address', null);
      counts.invalid_address++;
      continue;
    }
    if (shopeeDeadlineNotice(now())?.deadline !== approvedDeadline) break;
    const result = await sendInvoiceEmail('brevo', { from: sender, to, ...shopeeDeadlineDraft() }, { BREVO_API_KEY: providerKey }, request);
    const status: Outcome = result.outcome === 'accepted' ? 'accepted'
      : result.outcome === 'network_uncertain' ? 'uncertain' : 'refused';
    await finish(approvedDeadline, recipient.user_id, status, result.outcome === 'accepted' ? result.id : null);
    counts[status]++;
    if (status !== 'accepted') break;
  }
  return counts;
}

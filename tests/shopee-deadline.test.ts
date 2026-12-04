import assert from 'node:assert/strict';
import test from 'node:test';
import { shopeeDeadlineNotice, shopeeDeadlinePanelNotice, shopeeDeadlineDraft } from '../src/lib/shopee-deadline.ts';
import { dispatchShopeeDeadline } from '../src/lib/email/shopee-deadline-dispatch.ts';

const now = () => new Date('2026-12-03T12:00:00Z');

test('the email window uses São Paulo time and does not repeat', () => {
  assert.equal(shopeeDeadlineNotice(new Date('2026-12-01T02:59:59Z')), null);
  assert.equal(shopeeDeadlineNotice(new Date('2026-12-01T03:00:00Z'))?.deadline, '2026-12-03');
  assert.ok(shopeeDeadlineNotice(new Date('2026-12-04T02:59:59Z')));
  assert.equal(shopeeDeadlineNotice(new Date('2026-12-04T03:00:00Z')), null);
  assert.equal(shopeeDeadlineNotice(new Date('2027-01-02T12:00:00Z')), null);
  assert.match(shopeeDeadlineDraft().text, /Se você já enviou/);
});

test('the panel keeps the announced date visible for the cycle without claiming an extension', () => {
  assert.equal(shopeeDeadlinePanelNotice(new Date('2026-12-01T02:59:59Z')), null);
  assert.match(shopeeDeadlinePanelNotice(new Date('2026-12-04T02:59:59Z'))!.message, /prazo anunciado para este ciclo é 03\/12\/2026/);
  const expired = shopeeDeadlinePanelNotice(new Date('2026-12-04T03:00:00Z'));
  assert.equal(expired?.deadline, '2026-12-03');
  assert.match(expired!.message, /encerrou em 03\/12\/2026/);
  assert.match(expired!.message, /orientações atuais da Shopee/);
  assert.ok(shopeeDeadlinePanelNotice(new Date('2027-01-01T02:59:59Z')));
  assert.equal(shopeeDeadlinePanelNotice(new Date('2027-01-01T03:00:00Z')), null);
});

test('requires exact approval and a live cycle before touching the queue', async () => {
  const reserve = async () => { assert.fail('must not reserve'); };
  const input = { sender: 'notas@example.com', limit: 1, providerKey: 'mock', now, reserve,
    finish: async () => assert.fail('must not finish') };
  await assert.rejects(dispatchShopeeDeadline({ ...input, approvedDeadline: '2026-12-05' }), /não autorizado/);
  await assert.rejects(dispatchShopeeDeadline({ ...input, approvedDeadline: '2026-12-03',
    now: () => new Date('2026-12-04T12:00:00Z') }), /fora do período/);
});

test('sends individually, without attachment, and stops on ambiguous acceptance', async () => {
  const recipients = [
    { user_id: 'invalid', email: 'not-an-address' },
    { user_id: 'one', email: 'titular@example.com' },
    { user_id: 'two', email: 'outra@example.com' },
    { user_id: 'three', email: 'restante@example.com' },
  ];
  const handled: string[][] = [];
  const to: string[] = [];
  const counts = await dispatchShopeeDeadline({
    approvedDeadline: '2026-12-03', sender: 'notas@example.com', providerKey: 'mock', now, limit: 10,
    reserve: async () => recipients.shift() ?? null,
    finish: async (deadline, id, status) => { handled.push([deadline, id, status]); },
    request: async (_url, init) => {
      const body = JSON.parse(String(init?.body));
      assert.equal(body.to.length, 1);
      assert.equal(body.attachment, undefined);
      assert.match(body.textContent, /03\/12\/2026/);
      to.push(body.to[0].email);
      return to.length === 1 ? Response.json({ messageId: 'mock-accepted' }) : new Response(null, { status: 503 });
    },
  });
  assert.deepEqual(to, ['titular@example.com', 'outra@example.com']);
  assert.deepEqual(handled.map(row => row.slice(1)), [['invalid', 'invalid_address'], ['one', 'accepted'], ['two', 'uncertain']]);
  assert.deepEqual(counts, { accepted: 1, uncertain: 1, refused: 0, invalid_address: 1 });
  assert.equal(recipients.length, 1);
});

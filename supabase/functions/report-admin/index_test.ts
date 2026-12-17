import { assertEquals, assertThrows } from 'jsr:@std/assert@1';
import {
  buildSenderSettingsUpdate,
  isValidRecipientId,
  normalizeEmail,
  normalizeRecipientList,
} from './index.ts';

Deno.test('normalizes email using the production helper', () => {
  assertEquals(normalizeEmail('  REPORTS@EXAMPLE.COM '), 'reports@example.com');
});

Deno.test('rejects non-text, malformed, and overlong email addresses', () => {
  assertThrows(() => normalizeEmail(123));
  assertThrows(() => normalizeEmail('not-an-email'));
  assertThrows(() => normalizeEmail('a'.repeat(250) + '@example.com'));
});

Deno.test('normalizes and deduplicates recipient lists using the production helper', () => {
  assertEquals(
    normalizeRecipientList(['A@example.com', ' a@EXAMPLE.com ', 'b@example.com']),
    ['a@example.com', 'b@example.com'],
  );
});

Deno.test('recipient list validation enforces array and 100-address limit', () => {
  assertThrows(() => normalizeRecipientList(null));
  assertThrows(() => normalizeRecipientList('a@example.com'));
  assertThrows(() => normalizeRecipientList(Array.from({ length: 101 }, (_, i) => `u${i}@example.com`)));
});

Deno.test('deactivation accepts only UUID recipient IDs', () => {
  assertEquals(isValidRecipientId('123e4567-e89b-42d3-a456-426614174000'), true);
  assertEquals(isValidRecipientId('recipient-1'), false);
  assertEquals(isValidRecipientId(123), false);
});

Deno.test('saving a sender always resets Gmail authorization', () => {
  assertEquals(buildSenderSettingsUpdate(' REPORTS@EXAMPLE.COM ', 'user-1', '2026-12-17T00:00:00.000Z'), {
    sender_email: 'reports@example.com',
    sender_authorized: false,
    authorized_at: null,
    updated_by: 'user-1',
    updated_at: '2026-12-17T00:00:00.000Z',
  });
});

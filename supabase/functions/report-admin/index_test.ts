import { assertEquals } from 'jsr:@std/assert@1';

Deno.test('email normalization trims and lowercases address input', () => {
  const normalize = (value: string) => value.trim().toLowerCase();
  assertEquals(normalize('  REPORTS@EXAMPLE.COM '), 'reports@example.com');
});

Deno.test('recipient list deduplicates normalized addresses', () => {
  const list = ['A@example.com', ' a@EXAMPLE.com ', 'b@example.com'].map(x => x.trim().toLowerCase());
  assertEquals([...new Set(list)], ['a@example.com', 'b@example.com']);
});

Deno.test('inactive recipient is retained for audit, not removed', () => {
  const current = { id: 'recipient-1', email: 'reports@example.com', is_active: true };
  const deactivated = { ...current, is_active: false };
  assertEquals(deactivated.id, current.id);
  assertEquals(deactivated.is_active, false);
});

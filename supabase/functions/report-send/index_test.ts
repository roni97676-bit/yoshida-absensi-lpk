import { assertEquals, assertThrows } from 'jsr:@std/assert@1';
import { normalizeEmail, validateFilters } from './index.ts';

Deno.test('normalizes recipient email', () => {
  assertEquals(normalizeEmail(' Reports@Example.com '), 'reports@example.com');
});

Deno.test('rejects malformed recipient email', () => {
  assertThrows(() => normalizeEmail('not-an-email'));
});

Deno.test('validates report filters for monthly assessment report', () => {
  const filters = validateFilters({
    reportType: 'nilai', batchId: '', classId: 'osaka',
    periodType: 'month', month: '2026-12', weekIndex: 0,
    from: '', to: '', gradeType: 'all', search: '',
  });
  assertEquals(filters.reportType, 'nilai');
  assertEquals(filters.month, '2026-12');
});

Deno.test('rejects unsupported report type', () => {
  assertThrows(() => validateFilters({ reportType: 'unknown' }));
});

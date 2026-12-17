import { assertEquals, assertThrows } from 'jsr:@std/assert@1';
import { normalizeEmail, validateFilters } from './index.ts';

const monthlyFilters = {
  reportType: 'nilai', batchId: '', classId: 'osaka',
  periodType: 'month', month: '2026-12', weekIndex: 0,
  from: '', to: '', gradeType: 'all', search: '',
};

Deno.test('normalizes recipient email', () => {
  assertEquals(normalizeEmail(' Reports@Example.com '), 'reports@example.com');
});

Deno.test('rejects malformed recipient email', () => {
  assertThrows(() => normalizeEmail('not-an-email'));
  assertThrows(() => normalizeEmail(''));
});

Deno.test('validates the report type and monthly filter', () => {
  const filters = validateFilters(monthlyFilters);
  assertEquals(filters.reportType, 'nilai');
  assertEquals(filters.month, '2026-12');
  assertEquals(filters.classId, 'osaka');
});

Deno.test('normalizes reversed date ranges', () => {
  const filters = validateFilters({
    ...monthlyFilters,
    periodType: 'range',
    from: '2026-12-18',
    to: '2026-12-01',
  });
  assertEquals(filters.from, '2026-12-01');
  assertEquals(filters.to, '2026-12-18');
});

Deno.test('rejects invalid period, month, date range, and grade category', () => {
  assertThrows(() => validateFilters({ ...monthlyFilters, periodType: 'unknown' }));
  assertThrows(() => validateFilters({ ...monthlyFilters, month: '2026-13' }));
  assertThrows(() => validateFilters({ ...monthlyFilters, periodType: 'range', from: '2026-02-30', to: '2026-03-01' }));
  assertThrows(() => validateFilters({ ...monthlyFilters, gradeType: 'unknown' }));
});

Deno.test('rejects invalid week index and overlong search filters', () => {
  assertThrows(() => validateFilters({ ...monthlyFilters, weekIndex: Number.NaN }));
  assertThrows(() => validateFilters({ ...monthlyFilters, weekIndex: 100001 }));
  assertThrows(() => validateFilters({ ...monthlyFilters, search: 'x'.repeat(101) }));
});

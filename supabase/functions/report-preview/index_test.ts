import { buildReport, normalizeRequest } from './index.ts';

function equal(actual: unknown, expected: unknown, label: string) {
  if (actual !== expected) throw new Error(label + ': expected ' + String(expected) + ', got ' + String(actual));
}
function throws(action: () => unknown, label: string) {
  let failed = false;
  try { action(); } catch { failed = true; }
  if (!failed) throw new Error(label + ': expected an error');
}
function fixture() {
  return {
    students: [
      { id: 'nis-1', data: { name: 'ARDI', classId: 'class-a' } },
      { id: 'nis-2', data: { name: 'BUDI', classId: 'class-a' } },
      { id: 'nis-old', data: { name: 'LAMA', classId: 'class-old' } },
    ],
    classes: [
      { id: 'class-a', data: { name: 'Kelas Osaka', batchId: 'batch-a', active: true, senseiIds: ['sensei-a'] } },
      { id: 'class-old', data: { name: 'Kelas Lama', batchId: 'batch-old', active: true, endDate: '2026-12-01' } },
    ],
    batches: [{ id: 'batch-a', data: { name: 'Batch A' } }],
    attendance: [
      { id: 'a1', data: { nis: 'nis-1', date: '2026-12-01', status: 'H' } },
      { id: 'a2', data: { nis: 'nis-1', date: '2026-12-02', status: 'A' } },
      { id: 'a3', data: { nis: 'nis-2', date: '2026-12-01', status: 'H' } },
    ],
    grades: [
      { id: 'g1', data: { nis: 'nis-1', date: '2026-12-01', category: 'Kanji', type: 'Ujian', score: 90 } },
      { id: 'g2', data: { nis: 'nis-1', date: '2026-12-02', category: 'Kanji', type: 'Tugas', score: 80 } },
      { id: 'g3', data: { nis: 'nis-2', date: '2026-12-01', category: 'Kanji', type: 'Ujian', score: 100 } },
      { id: 'g4', data: { nis: 'nis-2', date: '2026-12-02', category: 'Sikap & Kedisiplinan', type: 'Harian', score: 10 } },
    ],
    calendar: [] as Array<{ id: string; data: Record<string, unknown> }>,
    discipline: [
      { nis: 'nis-1', week_start: '2026-12-01', score: 8 },
      { nis: 'nis-2', week_start: '2026-12-01', score: 6 },
    ],
    users: [{ id: 'sensei-a', email: 'hani@example.com', name: 'Hani Sensei' }],
  };
}

Deno.test('report preview validates filters', () => {
  const r = normalizeRequest({ reportType: 'nilai', periodType: 'month', month: '2026-12', gradeType: 'all' });
  equal(r.type, 'nilai', 'reportType');
  equal(r.month, '2026-12', 'month');
  throws(() => normalizeRequest({ reportType: 'unknown', periodType: 'all' }), 'invalid reportType');
  throws(() => normalizeRequest({ reportType: 'nilai', periodType: 'range', from: '2026-13-45', to: '2026-12-01' }), 'invalid range');
});

Deno.test('report preview preserves manual report totals and row values', () => {
  const r = normalizeRequest({
    reportType: 'nilai', batchId: 'batch-a', classId: 'class-a',
    periodType: 'month', month: '2026-12', gradeType: 'Ujian',
  });
  const report = buildReport(fixture(), r, '2026-12-16');
  equal(report.summary.students, 2, 'student count');
  equal(report.summary.attendance, '67%', 'attendance summary');
  equal(report.summary.academic, 95, 'academic summary');
  equal(report.rows[0][7], 90, 'first student Kanji score');
  equal(report.rows[1][9], 100, 'second student academic mean');
  equal(report.senseiName, 'Hani Sensei', 'sensei signature');
});

Deno.test('report preview excludes expired classes and applies search', () => {
  const r = normalizeRequest({ reportType: 'abs', periodType: 'all', search: 'budi' });
  const report = buildReport(fixture(), r, '2026-12-16');
  equal(report.summary.students, 1, 'search result count');
  equal(report.rows[0][1], 'BUDI', 'search result name');
});

Deno.test('report preview normalizes date ranges and excludes fully closed holiday weeks', () => {
  const r = normalizeRequest({ reportType: 'nilai', periodType: 'range', from: '2026-12-02', to: '2026-12-01', gradeType: 'all' });
  equal(r.from, '2026-12-01', 'normalized start');
  equal(r.to, '2026-12-02', 'normalized end');
  const data = fixture();
  data.calendar = [{ id: 'holiday', data: { date: '2026-12-01', endDate: '2026-12-05', type: 'Libur Sekolah' } }];
  const report = buildReport(data, r, '2026-12-16');
  equal(report.rows[0][11], '-', 'discipline excluded during full holiday week');
});

Deno.test('report preview rejects invalid month, period, grade type, and oversized date ranges', () => {
  throws(() => normalizeRequest({ reportType: 'nilai', periodType: 'month', month: '2026-13' }), 'invalid month');
  throws(() => normalizeRequest({ reportType: 'nilai', periodType: 'day' }), 'invalid period');
  throws(() => normalizeRequest({ reportType: 'nilai', periodType: 'all', gradeType: 'unknown' }), 'invalid grade type');
  throws(() => normalizeRequest({ reportType: 'abs', periodType: 'range', from: '2000-01-01', to: '2026-01-01' }), 'date range over ten years');
});

Deno.test('report preview keeps records attached after current NIS changes', () => {
  const data = fixture();
  data.students = [
    { id: 'YG0001', data: { name: 'ARDI', classId: 'class-a', student_id: 'student-uuid-1' } },
  ];
  data.attendance = [
    { id: 'a1', data: { nis: 'YG0204', student_id: 'student-uuid-1', date: '2026-12-01', status: 'H' } },
    { id: 'a2', data: { nis: 'YG0204', student_id: 'student-uuid-1', date: '2026-12-02', status: 'A' } },
  ];
  data.grades = [
    { id: 'g1', data: { nis: 'YG0204', student_id: 'student-uuid-1', date: '2026-12-01', category: 'Kanji', type: 'Ujian', score: 90 } },
  ];
  data.discipline = [
    { nis: 'YG0204', student_id: 'student-uuid-1', week_start: '2026-12-01', score: 8 },
  ];
  const r = normalizeRequest({ reportType: 'gab', periodType: 'month', month: '2026-12' });
  const report = buildReport(data, r, '2026-12-16');
  equal(report.summary.students, 1, 'renumbered student count');
  equal(report.rows[0][0], 'YG0001', 'current NIS displayed');
  equal(report.rows[0][3], 1, 'attendance remains linked');
  equal(report.rows[0][8], '100%', 'attendance percentage remains linked');
  equal(report.rows[0][9], 90, 'grades remain linked');
  equal(report.rows[0][11], 8, 'discipline remains linked');
});

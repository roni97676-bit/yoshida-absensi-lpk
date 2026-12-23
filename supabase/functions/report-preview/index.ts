import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import { createClient } from 'npm:@supabase/supabase-js@2.95.0';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';

const PAGE = 1000;
const MAX_ROWS = 50000;
const CATS = ['Hiragana', 'Katakana', 'Kosakata', 'Bunpou', 'Kanji', 'Kaiwa'];
const TYPES = ['Ujian', 'Tugas', 'Harian', 'Praktik'];
const STATUSES = ['H', 'I', 'S', 'A', 'L'];

function cors(req) {
  const origin = req.headers.get('Origin') || '';
  const allowed = /^https:\/\/([a-z0-9-]+\.)?yoshida-absensi-lpk\.pages\.dev$/i.test(origin);
  return {
    ...(allowed ? { 'Access-Control-Allow-Origin': origin, 'Vary': 'Origin' } : {}),
    'Access-Control-Allow-Headers': 'authorization, apikey, x-client-info, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Expose-Headers': 'Content-Disposition, X-Report-Student-Count'
  };
}
function reply(req, body, status) {
  return new Response(JSON.stringify(body), {
    status: status || 200,
    headers: { ...cors(req), 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
  });
}
function readKey(value, legacy) {
  if (value) {
    try { const parsed = JSON.parse(value); if (parsed.default) return parsed.default; } catch {}
    if (!value.trim().startsWith('{')) return value;
  }
  return legacy || '';
}
function todayJst() {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta', year: 'numeric', month: '2-digit', day: '2-digit' })
    .formatToParts(new Date());
  const p = parts.reduce<Record<string, string>>((acc, part) => {
    acc[part.type] = part.value;
    return acc;
  }, {});
  return p.year + '-' + p.month + '-' + p.day;
}
function addDays(iso, n) {
  const d = new Date(iso + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
function twoWeekStart(index) { return new Date((index * 14 - 3) * 86400000).toISOString().slice(0, 10); }
function validDate(s) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s || '')) return false;
  const d = new Date(s + 'T00:00:00Z'); return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}
function avg(values) { return values.length ? Math.round(values.reduce((a, b) => a + b, 0) / values.length * 10) / 10 : null; }
function predikat(v) { return v === null ? '-' : v >= 90 ? 'Sangat Baik' : v >= 80 ? 'Baik' : v >= 70 ? 'Cukup' : 'Perlu Perbaikan'; }
function attendLabel(v) { return v === null ? '-' : v >= 90 ? 'Sangat Baik' : v >= 80 ? 'Baik' : 'Perlu Perhatian'; }
function itemData(r) { return r && r.data && typeof r.data === 'object' ? r.data : r; }
async function appRows(db, name) {
  const all: any[] = [];
  for (let from = 0; ; from += PAGE) {
    if (from >= MAX_ROWS) throw new Error('Data ' + name + ' melebihi batas pratinjau.');
    const { data, error } = await db.from('app_docs').select('id,data').eq('collection', name)
      .order('id', { ascending: true }).range(from, Math.min(from + PAGE - 1, MAX_ROWS - 1));
    if (error) throw new Error('Gagal membaca ' + name + ': ' + error.message);
    all.push(...(data || []));
    if (!data || data.length < PAGE) return all;
  }
}
async function disciplineRows(db) {
  const all: any[] = [];
  for (let from = 0; ; from += PAGE) {
    if (from >= MAX_ROWS) throw new Error('Data kedisiplinan melebihi batas pratinjau.');
    const { data, error } = await db.from('yg_discipline_weekly_scores')
      .select('student_id,nis,week_start,score').order('week_start', { ascending: false })
      .order('nis', { ascending: true }).range(from, Math.min(from + PAGE - 1, MAX_ROWS - 1));
    if (error) throw new Error('Gagal membaca nilai kedisiplinan: ' + error.message);
    all.push(...(data || []));
    if (!data || data.length < PAGE) return all;
  }
}
export function normalizeRequest(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('Parameter laporan tidak valid.');
  const type = String(input.reportType || '');
  const periodType = String(input.periodType || '');
  const gradeType = String(input.gradeType || 'all');
  if (!['abs', 'nilai', 'gab'].includes(type)) throw new Error('Jenis laporan tidak dikenal.');
  if (!['month', 'twoWeeks', 'batch', 'all', 'range'].includes(periodType)) throw new Error('Jenis periode tidak dikenal.');
  if (!(gradeType === 'all' || TYPES.includes(gradeType))) throw new Error('Jenis penilaian tidak dikenal.');
  const month = String(input.month || '');
  if (periodType === 'month' && !/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new Error('Bulan harus menggunakan format YYYY-MM.');
  const weekIndex = input.weekIndex === undefined ? 0 : Number(input.weekIndex);
  if (!Number.isSafeInteger(weekIndex) || Math.abs(weekIndex) > 100000) throw new Error('Periode dua minggu tidak valid.');
  let from = String(input.from || ''), to = String(input.to || '');
  if (periodType === 'range') {
    if (!validDate(from) || !validDate(to)) throw new Error('Rentang tanggal harus valid dengan format YYYY-MM-DD.');
    if (from > to) [from, to] = [to, from];
    if ((Date.parse(to + 'T00:00:00Z') - Date.parse(from + 'T00:00:00Z')) / 86400000 > 3660) throw new Error('Rentang laporan maksimal 10 tahun.');
  }
  const batchId = String(input.batchId || '').trim(), classId = String(input.classId || '').trim();
  const search = String(input.search || '').trim().toLocaleLowerCase('id');
  if (batchId.length > 160 || classId.length > 160 || search.length > 100) throw new Error('Filter laporan terlalu panjang.');
  return { type, periodType, gradeType, month, weekIndex, from, to, batchId, classId, search };
}
export function buildReport(data, r, today) {
  const students = Object.fromEntries(data.students.map(x => [x.id, itemData(x)]));
  const classes = Object.fromEntries(data.classes.map(x => [x.id, itemData(x)]));
  const batches = Object.fromEntries(data.batches.map(x => [x.id, itemData(x)]));
  const activeClasses = Object.entries(classes).filter(([id, c]) => {
    const end = String(c.endDate || '').slice(0, 10);
    return c.active !== false && !(validDate(end) && end < today);
  });
  const activeIds = new Set(activeClasses.map(([id]) => id));
  const activeBatchIds = new Set(activeClasses.map(([id, c]) => String(c.batchId || '')).filter(Boolean));
  if (r.batchId && !activeBatchIds.has(r.batchId)) throw new Error('Batch tidak aktif atau tidak ditemukan.');
  if (r.classId && !activeIds.has(r.classId)) throw new Error('Kelas tidak aktif atau tidak ditemukan.');
  if (r.classId && r.batchId && String(classes[r.classId].batchId || '') !== r.batchId) throw new Error('Kelas tidak termasuk dalam Batch yang dipilih.');
  const batchName = r.batchId ? String(batches[r.batchId]?.name || 'Tanpa batch') : 'Semua Batch';

  let filter: string | { from: string; to: string } | null = null;
  let label = 'Semua periode';
  let disciplineRange: { from: string; to: string } | null = null;
  if (r.periodType === 'month') {
    const [year, month] = r.month.split('-').map(Number);
    const from = r.month + '-01', last = new Date(Date.UTC(year, month, 0)).getUTCDate();
    disciplineRange = { from, to: r.month + '-' + String(last).padStart(2, '0') };
    filter = r.month; label = 'Bulan ' + r.month;
  } else if (r.periodType === 'twoWeeks') {
    const from = twoWeekStart(r.weekIndex), to = addDays(from, 13);
    filter = { from, to }; disciplineRange = { from, to }; label = '2 minggu: ' + from + ' s/d ' + to;
  } else if (r.periodType === 'range') {
    filter = { from: r.from, to: r.to }; disciplineRange = filter; label = 'Rentang: ' + r.from + ' s/d ' + r.to;
  } else if (r.periodType === 'batch') {
    label = r.batchId ? batchName + ' (seluruh periode)' : 'Seluruh periode';
  }
  const matches = d => !filter || (typeof filter === 'string' ? String(d || '').startsWith(filter) : String(d || '').slice(0, 10) >= filter.from && String(d || '').slice(0, 10) <= filter.to);
  const calendar = data.calendar.map(itemData);
  const users = data.users || [];
  const holidayWeek = week => {
    for (let i = 0; i < 5; i++) {
      const day = addDays(week, i);
      const holiday = calendar.some(e => /^libur/i.test(String(e.type || '').trim()) && e.date &&
        String(e.date).slice(0, 10) <= day && String(e.endDate || e.date).slice(0, 10) >= day);
      if (!holiday) return true;
    }
    return false;
  };
  const selected = Object.entries(students).filter(([nis, s]) => activeIds.has(String(s.classId || '')) &&
    (!r.classId || s.classId === r.classId) &&
    (!r.batchId || String(classes[s.classId]?.batchId || '') === r.batchId) &&
    (!r.search || nis.toLocaleLowerCase('id').includes(r.search) || String(s.name || '').toLocaleLowerCase('id').includes(r.search)))
    .sort((a, b) => String(a[1].name || '').localeCompare(String(b[1].name || ''), 'id'));
  if (selected.length > 2000) throw new Error('Jumlah siswa untuk satu pratinjau maksimal 2.000. Persempit filter Batch atau Kelas.');

  const discipline = new Map();
  for (const raw of data.discipline) {
    const w = String(raw.week_start || '').slice(0, 10), score = Number(raw.score), key = String(raw.student_id || raw.nis || '');
    if (!key || !validDate(w) || !Number.isFinite(score)) continue;
    if (disciplineRange && !(w <= disciplineRange.to && addDays(w, 4) >= disciplineRange.from)) continue;
    if (!holidayWeek(w)) continue;
    const list = discipline.get(key) || []; list.push(score); discipline.set(key, list);
  }
  const attendance = new Map(), grades = new Map();
  for (const raw of data.attendance) {
    const a = itemData(raw), key = String(a.student_id || a.nis || '');
    if (key && matches(a.date)) { const list = attendance.get(key) || []; list.push(a); attendance.set(key, list); }
  }
  for (const raw of data.grades) {
    const g = itemData(raw), key = String(g.student_id || g.nis || '');
    if (key && g.category !== 'Sikap & Kedisiplinan' && matches(g.date)) { const list = grades.get(key) || []; list.push(g); grades.set(key, list); }
  }
  const results = selected.map(([nis, s]) => {
    const studentKey = String(s.student_id || nis);
    const counts = { H: 0, I: 0, S: 0, A: 0, L: 0 };
    for (const a of attendance.get(studentKey) || []) {
      const status = String(a.status) as keyof typeof counts;
      if (STATUSES.includes(status)) counts[status]++;
    }
    const days = counts.H + counts.I + counts.S + counts.A;
    const percent = days ? Math.round(counts.H / days * 100) : null;
    const G = (grades.get(studentKey) || []).filter(g => r.gradeType === 'all' || String(g.type || '') === r.gradeType);
    const groups: Record<string, number[]> = {};
    for (const g of G) (groups[String(g.category || 'Lainnya')] ||= []).push(Number(g.score));
    const categories = Object.fromEntries(Object.entries(groups).map(([k, v]) => [k, avg(v)]));
    const disciplineScores = discipline.get(studentKey) || [];
    const academic = avg(G.map(g => Number(g.score)));
    const className = String(classes[s.classId]?.name || '-');
    return { nis, student: s, counts, percent, G, categories, academic, discipline: avg(disciplineScores), className };
  });
  const totalH = results.reduce((sum, x) => sum + x.counts.H, 0);
  const totalDays = results.reduce((sum, x) => sum + x.counts.H + x.counts.I + x.counts.S + x.counts.A, 0);
  const allScores = results.flatMap(x => x.G.map(g => Number(g.score)));
  const summary = {
    batch: r.batchId ? batchName : 'Semua Batch',
    className: r.classId ? String(classes[r.classId]?.name || '-') : 'Semua Kelas',
    period: label,
    students: results.length,
    attendance: totalDays ? Math.round(totalH / totalDays * 100) + '%' : '-',
    academic: avg(allScores) ?? '-'
  };
  const title = r.type === 'abs' ? 'Laporan Kehadiran Siswa' : r.type === 'nilai' ? 'Laporan Penilaian Siswa' : 'Laporan Kehadiran dan Penilaian Siswa';
  const headers = r.type === 'abs' ? ['NIS','Nama','Kelas','H','I','S','A','L','% Hadir','Kategori']
    : r.type === 'nilai' ? ['NIS','Nama','Kelas',...CATS,'Rata-rata Akademik','Predikat','Rata-rata Disiplin']
    : ['NIS','Nama','Kelas','H','I','S','A','L','% Hadir','Rata-rata Akademik','Predikat','Rata-rata Disiplin'];
  const rows = results.map(x => {
    const base = [x.nis, String(x.student.name || ''), x.className];
    if (r.type === 'abs') return [...base,x.counts.H,x.counts.I,x.counts.S,x.counts.A,x.counts.L,x.percent === null ? '-' : x.percent + '%',attendLabel(x.percent)];
    if (r.type === 'nilai') return [...base,...CATS.map(c => x.categories[c] ?? '-'),x.academic ?? '-',predikat(x.academic),x.discipline ?? '-'];
    return [...base,x.counts.H,x.counts.I,x.counts.S,x.counts.A,x.counts.L,x.percent === null ? '-' : x.percent + '%',x.academic ?? '-',predikat(x.academic),x.discipline ?? '-'];
  });
  const assigned = new Set();
  for (const x of results) for (const id of (Array.isArray(classes[x.student.classId]?.senseiIds) ? classes[x.student.classId].senseiIds : [])) assigned.add(String(id).trim().toLowerCase());
  const names = [...new Set(users.filter(u => assigned.has(String(u.id || '').toLowerCase()) || assigned.has(String(u.email || '').toLowerCase())).map(u => String(u.name || '')).filter(Boolean))];
  const subtitle = 'Batch: ' + summary.batch + '  |  Kelas: ' + summary.className + '  |  Periode: ' + summary.period + '  |  Siswa: ' + summary.students + '  |  Rata-rata kehadiran: ' + summary.attendance + '  |  Rata-rata akademik: ' + summary.academic + '  |  Jenis penilaian: ' + (r.gradeType === 'all' ? 'Semua jenis' : r.gradeType);
  return { title, subtitle, headers, rows, summary, senseiName: names.join(' / ') || 'Belum ditugaskan' };
}
function cleanText(value, font) {
  const text = String(value ?? '-').replace(/[–—]/g, '-').replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/\u00a0/g, ' ');
  if (!font) return text;
  try { font.encodeText(text); return text; } catch {}
  return Array.from(text).map(char => { try { font.encodeText(char); return char; } catch { return '?'; } }).join('');
}
function wrapText(text, font, size, maxWidth) {
  const words = cleanText(text, font).split(/\s+/), lines: string[] = []; let line = '';
  for (const word of words) {
    const next = line ? line + ' ' + word : word;
    if (font.widthOfTextAtSize(next, size) <= maxWidth) line = next;
    else { if (line) lines.push(line); line = word; }
  }
  if (line) lines.push(line);
  return lines.length ? lines : ['-'];
}
async function makePdf(report) {
  const pdf = await PDFDocument.create();
  pdf.setTitle(report.title); pdf.setAuthor('LPK Yoshida Gakkou'); pdf.setSubject('Student report preview');
  const regular = await pdf.embedFont(StandardFonts.Helvetica), bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const W = 841.89, H = 595.28, margin = 32, inner = W - margin * 2;
  const blue = rgb(30/255,79/255,163/255), navy = rgb(21/255,57/255,122/255);
  const pale = rgb(243/255,247/255,252/255), line = rgb(203/255,213/255,225/255), muted = rgb(105/255,115/255,130/255), black = rgb(40/255,40/255,40/255);
  let page = pdf.addPage([W,H]);
  const pages = [page];
  let cursor = H - 34;
  const txt = (target, value, x, y, font, size, color = black) => target.drawText(cleanText(value, font), { x, y, font, size, color });
  const heading = (target, first) => {
    txt(target,'LPK YOSHIDA GAKKOU',margin,H-28,bold,16,navy);
    txt(target,report.title,margin,H-49,bold,12,navy);
    const sub = wrapText(report.subtitle,regular,8.3,inner); let y = H-66;
    for (const l of sub) { txt(target,l,margin,y,regular,8.3,muted); y-=11; }
    const lineY = y+3; target.drawLine({start:{x:margin,y:lineY},end:{x:W-margin,y:lineY},thickness:1.2,color:blue});
    if (first) { txt(target,'Jumlah Siswa: '+report.summary.students+'   |   Rata-rata Kehadiran: '+report.summary.attendance+'   |   Rata-rata Akademik: '+report.summary.academic,margin,lineY-18,regular,8.3,black); return lineY-34; }
    return lineY-18;
  };
  const weights = report.headers.length === 10 ? [44,128,72,30,30,30,30,30,62,90]
    : report.headers.length === 12 && report.title === 'Laporan Penilaian Siswa' ? [43,122,68,48,48,55,48,48,48,76,80,66]
    : [43,122,68,30,30,30,30,30,58,76,78,70];
  const total = weights.reduce((a,b)=>a+b,0), widths = weights.map(x=>x/total*inner);
  const fs = report.headers.length > 10 ? 7.1 : 7.6, lh = fs+2.2, px=4, py=5;
  const tableHead = () => {
    const lines = report.headers.map((h,i)=>wrapText(h,bold,fs,widths[i]-px*2));
    const rh = Math.max(25,Math.max(...lines.map(a=>a.length))*lh+py*2); let x=margin;
    for (let i=0;i<lines.length;i++) {
      page.drawRectangle({x,y:cursor-rh,width:widths[i],height:rh,color:blue,borderColor:rgb(1,1,1),borderWidth:.4});
      let y=cursor-py-fs; for (const l of lines[i]) { txt(page,l,x+px,y,bold,fs,rgb(1,1,1)); y-=lh; } x+=widths[i];
    }
    cursor-=rh;
  };
  cursor=heading(page,true); tableHead();
  for (let ri=0;ri<report.rows.length;ri++) {
    const lines=report.rows[ri].map((v,i)=>wrapText(v,regular,fs,widths[i]-px*2));
    const rh=Math.max(22,Math.max(...lines.map(a=>a.length))*lh+py*2);
    if (cursor-rh<48) { page=pdf.addPage([W,H]); pages.push(page); cursor=heading(page,false); tableHead(); }
    let x=margin;
    for (let i=0;i<lines.length;i++) {
      page.drawRectangle({x,y:cursor-rh,width:widths[i],height:rh,color:ri%2===0?rgb(1,1,1):pale,borderColor:line,borderWidth:.45});
      let y=cursor-py-fs; for (const l of lines[i]) { txt(page,l,x+px,y,regular,fs,black); y-=lh; } x+=widths[i];
    }
    cursor-=rh;
  }
  if (!report.rows.length) {
    page.drawRectangle({x:margin,y:cursor-24,width:inner,height:24,borderColor:line,borderWidth:.6});
    txt(page,'Tidak ada data siswa yang sesuai dengan filter.',margin+8,cursor-15,regular,8.5,muted); cursor-=24;
  }
  if (cursor-54<36) { page=pdf.addPage([W,H]); pages.push(page); cursor=heading(page,false); }
  const right=Math.round(W/2)+6;
  txt(page,'Sensei Penanggung Jawab',margin,cursor-12,regular,8.3,black);
  txt(page,'Mengetahui,',right,cursor-12,regular,8.3,black);
  txt(page,'Kepala Sensei',right,cursor-23,regular,8.3,black);
  txt(page,report.senseiName,margin,cursor-26,bold,8.7,black);
  txt(page,'M Roni Setiawan',right,cursor-38,bold,8.7,black);
  page.drawLine({start:{x:margin,y:cursor-49},end:{x:W/2-12,y:cursor-49},thickness:.8,color:muted});
  page.drawLine({start:{x:right,y:cursor-49},end:{x:W-margin,y:cursor-49},thickness:.8,color:muted});
  const printed = new Intl.DateTimeFormat('id-ID',{timeZone:'Asia/Jakarta',day:'numeric',month:'long',year:'numeric'}).format(new Date());
  for (let i=0;i<pages.length;i++) {
    pages[i].drawLine({start:{x:margin,y:27},end:{x:W-margin,y:27},thickness:.45,color:line});
    txt(pages[i],'Dicetak '+printed+' oleh '+(report.printedBy || 'Master Admin'),margin,15,regular,7.3,muted);
    txt(pages[i],'Halaman '+(i+1)+' / '+pages.length,W-margin-90,15,regular,7.3,muted);
  }
  return await pdf.save();
}
if (import.meta.main) Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok',{headers:cors(req)});
  if (req.method !== 'POST') return reply(req,{error:'Method not allowed.'},405);
  if (Number(req.headers.get('Content-Length') || '0') > 16000) return reply(req,{error:'Parameter laporan terlalu besar.'},413);
  try {
    const url=Deno.env.get('SUPABASE_URL') || '';
    const pub=readKey(Deno.env.get('SUPABASE_PUBLISHABLE_KEYS'),Deno.env.get('SUPABASE_ANON_KEY'));
    const secret=readKey(Deno.env.get('SUPABASE_SECRET_KEYS'),Deno.env.get('SUPABASE_SERVICE_ROLE_KEY'));
    if (!url || !pub || !secret) return reply(req,{error:'Konfigurasi Supabase server belum lengkap.'},500);
    const match=(req.headers.get('Authorization') || '').match(/^Bearer\s+(.+)$/i);
    if (!match) return reply(req,{error:'Token login tidak ditemukan.'},401);
    const auth=createClient(url,pub,{auth:{persistSession:false,autoRefreshToken:false}});
    const {data:{user},error:authError}=await auth.auth.getUser(match[1]);
    if (authError || !user) return reply(req,{error:'Sesi login tidak valid atau sudah berakhir.'},401);
    const admin=createClient(url,secret,{auth:{persistSession:false,autoRefreshToken:false}});
    const {data:profile,error:profileError}=await admin.from('app_users').select('id,name,active,is_master').eq('id',user.id).maybeSingle();
    if (profileError || !profile || profile.is_master!==true || profile.active!==true) return reply(req,{error:'Akses ditolak: hanya Master Admin aktif yang boleh membuat pratinjau laporan.'},403);
    const body=await req.text();
    if (body.length>16000) return reply(req,{error:'Parameter laporan terlalu besar.'},413);
    let input; try { input=JSON.parse(body); } catch { return reply(req,{error:'Body harus berupa JSON yang valid.'},400); }
    const filters=normalizeRequest(input);
    const [students,classes,batches,attendance,grades,calendar,discipline,usersResult]=await Promise.all([
      appRows(admin,'students'),appRows(admin,'classes'),appRows(admin,'batches'),appRows(admin,'attendance'),
      appRows(admin,'grades'),appRows(admin,'calendar'),disciplineRows(admin),
      admin.from('app_users').select('id,email,name').then(({data,error})=>{if(error)throw new Error('Gagal membaca data sensei: '+error.message);return data||[];})
    ]);
    const report = buildReport(
      { students, classes, batches, attendance, grades, calendar, discipline, users: usersResult },
      filters,
      todayJst(),
    ) as ReturnType<typeof buildReport> & { printedBy?: string };
    report.printedBy = String(profile.name || 'Master Admin');
    const pdf=await makePdf(report);
    const filename='Laporan-'+filters.type+'-'+todayJst()+'.pdf';
    const pdfBuffer = new ArrayBuffer(pdf.byteLength);
    new Uint8Array(pdfBuffer).set(pdf);
    return new Response(pdfBuffer, { status: 200, headers: {
      ...cors(req),
      'Content-Type': 'application/pdf',
      'Content-Disposition': 'inline; filename="'+filename+'"',
      'Content-Length': String(pdf.length),
      'X-Report-Student-Count': String(report.summary.students),
      'Cache-Control': 'no-store, private',
      'X-Content-Type-Options': 'nosniff',
    }});
  } catch (error) {
    const message=error instanceof Error?error.message:'Gagal membuat pratinjau laporan.';
    const status=/melebihi batas|maksimal 2\.000/i.test(message)?413:/tidak aktif|tidak ditemukan|tidak termasuk|format|tidak dikenal|tidak valid|maksimal/i.test(message)?400:500;
    console.error('report-preview failed:',message);
    return reply(req,{error:message},status);
  }
});

import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

function jakartaDate(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Jakarta", year: "numeric", month: "2-digit", day: "2-digit",
  }).format(new Date());
}
async function sha256(value: string): Promise<string> {
  const bytes = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map(x => x.toString(16).padStart(2, "0")).join("");
}
function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return reply({ error: "Method tidak diizinkan." }, 405);
  try {
    const url = Deno.env.get("SUPABASE_URL");
    const secretKeys = Deno.env.get("SUPABASE_SECRET_KEYS");
    const key = secretKeys ? JSON.parse(secretKeys).default : Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!url || !key) return reply({ error: "Konfigurasi server belum lengkap." }, 500);
    const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
    const sourceIp = (req.headers.get("cf-connecting-ip") || req.headers.get("x-forwarded-for")?.split(",")[0] || "").trim();
    if (sourceIp) {
      const rateKey = await sha256(sourceIp);
      const { data: allowed, error: rateErr } = await db.rpc("yg_survey_allow_request", { p_key_hash: rateKey });
      if (rateErr) throw rateErr;
      if (allowed !== true) return reply({ error: "Terlalu banyak percobaan. Tunggu 15 menit sebelum mencoba lagi." }, 429);
    }
    const body: unknown = await req.json();
    if (!isRecord(body)) return reply({ error: "Format permintaan tidak valid." }, 400);
    const action = String(body.action || "");
    const accessToken = typeof body.access_token === "string" ? body.access_token.trim() : "";
    if (!/^[A-Za-z0-9_-]{40,80}$/.test(accessToken)) {
      return reply({ error: "Token akses tidak valid atau tidak aktif." }, 401);
    }

    const tokenHash = await sha256(accessToken);
    const { data: tokenRow, error: tokenErr } = await db
      .from("survey_student_tokens").select("student_nis,revoked_at")
      .eq("token_hash", tokenHash).maybeSingle();
    if (tokenErr) throw tokenErr;
    if (!tokenRow || tokenRow.revoked_at) {
      return reply({ error: "Token akses tidak valid atau tidak aktif." }, 401);
    }

    const nis = String(tokenRow.student_nis);
    const { data: studentRow, error: studentErr } = await db
      .from("app_docs").select("id,data").eq("collection", "students").eq("id", nis).maybeSingle();
    if (studentErr) throw studentErr;
    if (!studentRow || String(studentRow.data?.status || "").toLowerCase() !== "aktif") {
      return reply({ error: "Data siswa tidak aktif atau tidak tersedia." }, 404);
    }
    const student = studentRow.data || {};
    const classId = String(student.classId || "");
    if (!classId) return reply({ error: "Data kelas siswa belum tersedia. Hubungi Pengawas." }, 409);

    const { data: classRow, error: classErr } = await db
      .from("app_docs").select("id,data").eq("collection", "classes").eq("id", classId).maybeSingle();
    if (classErr) throw classErr;
    if (!classRow) return reply({ error: "Data kelas siswa tidak ditemukan." }, 409);

    const today = jakartaDate();
    const { data: periods, error: periodErr } = await db
      .from("survey_periods").select("id,name,starts_on,ends_on,status")
      .eq("status", "open").lte("starts_on", today).gte("ends_on", today)
      .order("starts_on", { ascending: false }).limit(1);
    if (periodErr) throw periodErr;
    const period = periods?.[0];
    if (!period) return reply({ error: "Belum ada periode angket yang aktif pada tanggal hari ini." }, 409);

    const { data: questions, error: questionErr } = await db
      .from("survey_questions").select("id,question_text,position,is_required")
      .eq("period_id", period.id).eq("is_active", true).order("position", { ascending: true });
    if (questionErr) throw questionErr;
    if (!questions?.length) return reply({ error: "Pertanyaan angket belum tersedia." }, 409);

    const assigned = Array.isArray(classRow.data?.senseiIds) ? classRow.data.senseiIds : [];
    const emails = [...new Set(assigned.map((x: unknown) => String(x).trim().toLowerCase()).filter(Boolean))];
    let senseis: { email: string; name: string }[] = [];
    if (emails.length) {
      const { data: users, error: usersErr } = await db.from("app_users")
        .select("email,name,role,active").in("email", emails).eq("role", "sensei").eq("active", true);
      if (usersErr) throw usersErr;
      senseis = (users || []).map((u: any) => ({ email: u.email, name: u.name }));
    }

    if (action === "lookup") {
      return reply({
        student: { nis: studentRow.id, name: student.name || "", class_id: classRow.id, class_name: classRow.data?.name || "" },
        period, questions, senseis,
      });
    }
    if (action !== "submit") return reply({ error: "Aksi tidak dikenal." }, 400);

    const senseiEmail = String(body.sensei_email || "").trim().toLowerCase();
    const selectedSensei = senseis.find(s => s.email.toLowerCase() === senseiEmail);
    if (!selectedSensei) return reply({ error: "Sensei tidak terdaftar sebagai pengajar di kelas siswa ini." }, 400);
    if (!isRecord(body.answers)) return reply({ error: "Format jawaban tidak valid." }, 400);
    const answers = body.answers;
    const activeIds = new Set(questions.map((q: any) => String(q.id)));
    for (const [id, raw] of Object.entries(answers)) {
      if (!activeIds.has(id) || !isRecord(raw) || !Number.isInteger(raw.score) || Number(raw.score) < 1 || Number(raw.score) > 5
        || (raw.reason !== undefined && typeof raw.reason !== "string")
        || (typeof raw.reason === "string" && raw.reason.length > 2000)) {
        return reply({ error: "Jawaban tidak valid. Periksa kembali nilai dan alasan setiap pertanyaan." }, 400);
      }
    }
    for (const q of questions as any[]) {
      if (q.is_required && !Object.hasOwn(answers, String(q.id))) {
        return reply({ error: "Masih ada pertanyaan wajib yang belum dijawab." }, 400);
      }
    }

    const { error: submitErr } = await db.rpc("yg_survey_submit_response", {
      p_period_id: period.id,
      p_student_nis: studentRow.id,
      p_student_name_snapshot: student.name || "",
      p_class_id: classRow.id,
      p_class_name_snapshot: classRow.data?.name || "",
      p_sensei_id: selectedSensei.email,
      p_sensei_name_snapshot: selectedSensei.name,
      p_comment: typeof body.comment === "string" ? body.comment.slice(0, 2000) : "",
      p_answers: answers,
    });
    if (submitErr) {
      if (submitErr.code === "23505") return reply({ error: "Siswa ini sudah mengisi angket untuk Sensei tersebut pada periode ini." }, 409);
      if (submitErr.message?.includes("PERIOD_NOT_AVAILABLE")) return reply({ error: "Periode angket sudah berakhir atau belum dimulai." }, 409);
      if (submitErr.message?.includes("REQUIRED_ANSWER_MISSING")) return reply({ error: "Masih ada pertanyaan wajib yang belum dijawab." }, 400);
      if (submitErr.message?.includes("INVALID_ANSWER")) return reply({ error: "Format jawaban tidak valid." }, 400);
      if (submitErr.message?.includes("NO_ACTIVE_QUESTIONS")) return reply({ error: "Pertanyaan angket belum tersedia." }, 409);
      throw submitErr;
    }
    return reply({ success: true, message: "Jawaban angket berhasil dikirim." });
  } catch (error) {
    console.error("survey-sensei error:", error);
    return reply({ error: "Terjadi kesalahan pada server. Silakan coba lagi." }, 500);
  }
});

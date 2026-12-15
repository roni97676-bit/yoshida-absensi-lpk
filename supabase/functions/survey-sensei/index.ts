import { createClient } from "npm:@supabase/supabase-js@2";
const cors={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type","Access-Control-Allow-Methods":"POST, OPTIONS"};
const reply=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{...cors,"Content-Type":"application/json"}});
const jakartaDate=()=>new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Jakarta",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
const sha256=async(value:string)=>{const d=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(value));return [...new Uint8Array(d)].map(x=>x.toString(16).padStart(2,"0")).join("");};
const isRecord=(v:unknown):v is Record<string,any>=>typeof v==="object"&&v!==null&&!Array.isArray(v);
Deno.serve(async(req:Request)=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors});
 if(req.method!=="POST")return reply({error:"Method tidak diizinkan."},405);
 try{
  const url=Deno.env.get("SUPABASE_URL"),secretKeys=Deno.env.get("SUPABASE_SECRET_KEYS");
  const key=secretKeys?JSON.parse(secretKeys).default:Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if(!url||!key)return reply({error:"Konfigurasi server belum lengkap."},500);
  const db=createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false}});
  const ip=(req.headers.get("cf-connecting-ip")||req.headers.get("x-forwarded-for")?.split(",")[0]||"").trim();
  if(ip){const {data,error}=await db.rpc("yg_survey_allow_request",{p_key_hash:await sha256(ip)});if(error)throw error;if(data!==true)return reply({error:"Terlalu banyak permintaan. Tunggu 15 menit sebelum mencoba lagi."},429);}
  const body=await req.json();if(!isRecord(body))return reply({error:"Format permintaan tidak valid."},400);
  const today=jakartaDate();
  const {data:periods,error:periodErr}=await db.from("survey_periods").select("id,name,starts_on,ends_on,status").eq("status","open").lte("starts_on",today).gte("ends_on",today).order("starts_on",{ascending:false}).limit(1);
  if(periodErr)throw periodErr;const period=periods?.[0];if(!period)return reply({error:"Belum ada periode angket yang aktif pada tanggal hari ini."},409);
  const [{data:questions,error:questionErr},{data:senseiRows,error:senseiErr}]=await Promise.all([
   db.from("survey_questions").select("id,question_text,position,is_required").eq("period_id",period.id).eq("is_active",true).order("position"),
   db.from("app_users").select("email,name").eq("role","sensei").eq("active",true).order("name")
  ]);
  if(questionErr)throw questionErr;if(senseiErr)throw senseiErr;
  if(!questions?.length)return reply({error:"Pertanyaan angket belum tersedia."},409);
  const senseis=(senseiRows||[]).map((u:any)=>({email:u.email,name:u.name||u.email}));
  if(body.action==="load")return reply({period,questions,senseis});
  if(body.action!=="submit")return reply({error:"Aksi tidak dikenal."},400);
  const senseiEmail=String(body.sensei_email||"").trim().toLowerCase();
  const selected=senseis.find((s:any)=>String(s.email).toLowerCase()===senseiEmail);
  if(!selected)return reply({error:"Sensei tidak valid atau tidak aktif."},400);
  if(!isRecord(body.answers))return reply({error:"Format jawaban tidak valid."},400);
  const answers=body.answers,activeIds=new Set(questions.map((q:any)=>String(q.id)));
  for(const [id,raw] of Object.entries(answers)){
   if(!activeIds.has(id)||!isRecord(raw)||!Number.isInteger(raw.score)||raw.score<1||raw.score>5||(raw.reason!==undefined&&typeof raw.reason!=="string")||(typeof raw.reason==="string"&&raw.reason.length>2000))return reply({error:"Jawaban tidak valid. Periksa kembali nilai dan alasan."},400);
  }
  for(const q of questions as any[])if(q.is_required&&!Object.hasOwn(answers,String(q.id)))return reply({error:"Masih ada pertanyaan wajib yang belum dijawab."},400);
  const {error:submitErr}=await db.rpc("yg_survey_submit_anonymous_response",{p_period_id:period.id,p_sensei_id:selected.email,p_sensei_name_snapshot:selected.name,p_comment:typeof body.comment==="string"?body.comment.slice(0,2000):"",p_answers:answers});
  if(submitErr){if(submitErr.message?.includes("PERIOD_NOT_AVAILABLE"))return reply({error:"Periode angket sudah berakhir atau belum dimulai."},409);if(submitErr.message?.includes("REQUIRED_ANSWER_MISSING"))return reply({error:"Masih ada pertanyaan wajib yang belum dijawab."},400);if(submitErr.message?.includes("INVALID_ANSWER"))return reply({error:"Format jawaban tidak valid."},400);if(submitErr.message?.includes("NO_ACTIVE_QUESTIONS"))return reply({error:"Pertanyaan angket belum tersedia."},409);throw submitErr;}
  return reply({success:true,message:"Jawaban berhasil dikirim secara anonim. Tidak ada NIS, nama, atau kelas yang disimpan."});
 }catch(e){console.error("survey-sensei error:",e);return reply({error:"Terjadi kesalahan pada server. Silakan coba lagi."},500);}
});
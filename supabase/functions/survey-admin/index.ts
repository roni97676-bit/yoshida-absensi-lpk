import { createClient } from "npm:@supabase/supabase-js@2";
const cors={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, apikey, content-type","Access-Control-Allow-Methods":"POST, OPTIONS"};
const out=(d:unknown,s=200)=>new Response(JSON.stringify(d),{status:s,headers:{...cors,"Content-Type":"application/json"}});
const jakartaDate=()=>new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Jakarta",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
const sha256=async(value:string)=>{const d=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(value));return [...new Uint8Array(d)].map(x=>x.toString(16).padStart(2,"0")).join("");};
const newAccessToken=()=>{const bytes=crypto.getRandomValues(new Uint8Array(32));return btoa(String.fromCharCode(...bytes)).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,"");};
const normalizePeriodDates=(startValue:unknown,endValue:unknown)=>{const start=String(startValue??"").trim(),end=String(endValue??"").trim();if(!start&&!end)return{starts_on:null,ends_on:null,error:""};const valid=(value:string)=>{if(!/^\d{4}-\d{2}-\d{2}$/.test(value))return false;const date=new Date(value+"T00:00:00.000Z");return Number.isFinite(date.getTime())&&date.toISOString().slice(0,10)===value;};if(!start||!end)return{starts_on:null,ends_on:null,error:"Isi tanggal mulai dan tanggal selesai bersama-sama, atau kosongkan keduanya."};if(!valid(start)||!valid(end)||end<start)return{starts_on:null,ends_on:null,error:"Rentang tanggal angket tidak valid."};return{starts_on:start,ends_on:end,error:""};};
const DEFAULT_SURVEY_QUESTIONS=["Apakah Sensei menjelaskan materi pelajaran dengan jelas dan mudah dipahami?","Apakah Sensei menguasai materi yang diajarkan?","Apakah Sensei mengajar sesuai jadwal dan menggunakan waktu belajar dengan baik?","Apakah Sensei memberikan kesempatan kepada siswa untuk bertanya?","Apakah Sensei menjawab pertanyaan siswa dengan jelas dan sabar?","Apakah Sensei memperlakukan seluruh siswa secara adil tanpa membeda-bedakan?","Apakah Sensei bersikap sopan, ramah, dan menghargai siswa?","Apakah Sensei memberikan koreksi dan arahan ketika siswa melakukan kesalahan?","Apakah Sensei membantu meningkatkan kemampuan Bahasa Jepang dan pemahaman siswa?","Apakah metode mengajar Sensei membuat siswa termotivasi untuk belajar?"];

Deno.serve(async req=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors});
 try{
  const url=Deno.env.get("SUPABASE_URL")!;
  const secrets=JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS")||"{}");
  const pubs=JSON.parse(Deno.env.get("SUPABASE_PUBLISHABLE_KEYS")||"{}");
  const db=createClient(url,secrets.default||Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,{auth:{persistSession:false}});
  const token=(req.headers.get("Authorization")||"").replace(/^Bearer\s+/i,"");
  if(!token)return out({error:"Login diperlukan."},401);
  const auth=createClient(url,pubs.default||Deno.env.get("SUPABASE_ANON_KEY")!,{global:{headers:{Authorization:"Bearer "+token}},auth:{persistSession:false}});
  const {data:{user}}=await auth.auth.getUser(token);if(!user)return out({error:"Sesi tidak valid."},401);
  const {data:me,error:meErr}=await db.from("app_users").select("id,name,role,is_master,active").eq("id",user.id).maybeSingle();if(meErr)throw meErr;
  if(!me||me.active===false||!(me.is_master===true||me.role==="pengawas"))return out({error:"Akses ditolak."},403);
  const master=me.is_master===true,b=await req.json(),a=String(b.action||"");
  if(a==="list"){
   const [p,q]=await Promise.all([db.from("survey_periods").select("*").order("starts_on",{ascending:false}),db.from("survey_questions").select("*").order("position")]);
   if(p.error)throw p.error;if(q.error)throw q.error;return out({periods:p.data||[],questions:q.data||[],master});
  }
  if(a==="report"){
   const periodId=String(b.period_id||"");
   if(!periodId)return out({error:"Pilih periode angket."},400);
   const [pRes,rRes,qRes]=await Promise.all([
    db.from("survey_periods").select("*").eq("id",periodId).single(),
    db.from("survey_responses").select("id,sensei_id,sensei_name_snapshot,submitted_at,comment").eq("period_id",periodId).order("submitted_at",{ascending:false}),
    db.from("survey_questions").select("*").eq("period_id",periodId).order("position")
   ]);
   for(const x of [pRes,rRes,qRes])if(x.error)throw x.error;
   const responses=rRes.data||[], ids=responses.map((x:any)=>x.id);
   let answers:any[]=[];
   if(ids.length){const {data,error}=await db.from("survey_answers").select("*").in("response_id",ids);if(error)throw error;answers=data||[];}
   const groups=new Map<string,any>();
   for(const r of responses){const key=String(r.sensei_id).toLowerCase();if(!groups.has(key))groups.set(key,{sensei_id:r.sensei_id,sensei_name:r.sensei_name_snapshot,response_count:0,total:0,count:0,questions:{},comments:[]});const group=groups.get(key);group.response_count++;if(typeof r.comment==="string"&&r.comment.trim())group.comments.push(r.comment.trim());}
   const responseById=new Map(responses.map((x:any)=>[x.id,x]));
   for(const arow of answers){const r=responseById.get(arow.response_id);if(!r)continue;const g=groups.get(String(r.sensei_id).toLowerCase());if(!g)continue;g.total+=Number(arow.score);g.count++;const key=String(arow.question_id||arow.question_text_snapshot);if(!g.questions[key])g.questions[key]={question_id:arow.question_id,question_text:arow.question_text_snapshot,total:0,count:0,reasons:[]};g.questions[key].total+=Number(arow.score);g.questions[key].count++;if(arow.reason)g.questions[key].reasons.push(arow.reason);}
   const summary=[...groups.values()].map(g=>({sensei_id:g.sensei_id,sensei_name:g.sensei_name,response_count:g.response_count,average:g.count?Number((g.total/g.count).toFixed(2)):0,comments:g.comments,question_scores:Object.values(g.questions).map((q:any)=>({question_id:q.question_id,question_text:q.question_text,average:Number((q.total/q.count).toFixed(2)),answer_count:q.count,reasons:q.reasons}))}));
   return out({period:pRes.data,questions:qRes.data||[],summary});
  }
  if(a==="response_delete_period"){
   if(!master)return out({error:"Hanya Master Admin yang dapat menghapus hasil angket."},403);
   const periodId=String(b.period_id||"");if(!periodId)return out({error:"Periode wajib dipilih."},400);
   const {data:period,error:periodError}=await db.from("survey_periods").select("id,name").eq("id",periodId).maybeSingle();if(periodError)throw periodError;if(!period)return out({error:"Periode tidak ditemukan."},404);
   const {data:deleted,error}=await db.from("survey_responses").delete().eq("period_id",periodId).select("id");if(error)throw error;return out({success:true,deleted_count:deleted?.length||0,period_name:period.name});
  }
  if(a.startsWith("period_")&&!master)return out({error:"Hanya Master Admin yang dapat mengelola periode."},403);
  if(a==="period_create"){
   const name=String(b.name||"").trim(),notes=String(b.notes||"").trim(),templateId=String(b.template_period_id||"").trim(),dates=normalizePeriodDates(b.starts_on,b.ends_on);
   if(!name||name.length>120)return out({error:"Nama atau judul angket wajib diisi dan maksimal 120 karakter."},400);
   if(notes.length>1000)return out({error:"Catatan angket maksimal 1000 karakter."},400);
   if(dates.error)return out({error:dates.error},400);
   let templateName="",seedQuestions=DEFAULT_SURVEY_QUESTIONS.map((question_text:string)=>({question_text,is_active:true,is_required:true}));
   if(templateId){
    const {data:template,error:te}=await db.from("survey_periods").select("id,name").eq("id",templateId).maybeSingle();if(te)throw te;if(!template)return out({error:"Template angket tidak ditemukan."},404);
    const {data:templateQuestions,error:qe}=await db.from("survey_questions").select("question_text,position,is_active,is_required").eq("period_id",templateId).order("position");if(qe)throw qe;if(!templateQuestions?.length)return out({error:"Template angket belum memiliki pertanyaan."},409);
    templateName=template.name;seedQuestions=templateQuestions.map((question:any)=>({question_text:question.question_text,is_active:question.is_active!==false,is_required:question.is_required!==false}));
   }
   const {data,error}=await db.from("survey_periods").insert({name,notes:notes||null,starts_on:dates.starts_on,ends_on:dates.ends_on,status:"draft",created_by:me.id}).select().single();if(error)throw error;
   const rows=seedQuestions.map((question:any,i:number)=>({period_id:data.id,question_text:question.question_text,position:i+1,is_active:question.is_active,is_required:question.is_required,created_by:me.id,updated_by:me.id}));
   const seeded=await db.from("survey_questions").insert(rows);if(seeded.error){await db.from("survey_periods").delete().eq("id",data.id);throw seeded.error;}
   return out({period:data,default_questions:rows.length,question_count:rows.length,template_name:templateName});
  }
  if(a==="period_update"){
   const id=String(b.id||"").trim(),name=String(b.name||"").trim(),notes=String(b.notes||"").trim(),dates=normalizePeriodDates(b.starts_on,b.ends_on);
   if(!id)return out({error:"Periode angket tidak ditemukan."},400);
   if(!name||name.length>120)return out({error:"Nama atau judul angket wajib diisi dan maksimal 120 karakter."},400);
   if(notes.length>1000)return out({error:"Catatan angket maksimal 1000 karakter."},400);
   if(dates.error)return out({error:dates.error},400);
   const {data:current,error:currentError}=await db.from("survey_periods").select("id,status").eq("id",id).maybeSingle();if(currentError)throw currentError;if(!current)return out({error:"Periode angket tidak ditemukan."},404);if(current.status==="closed")return out({error:"Pulihkan angket dari Arsip sebelum mengubah informasinya."},409);if(current.status==="open"&&(!dates.starts_on||!dates.ends_on))return out({error:"Angket yang sedang berjalan harus memiliki tanggal mulai dan selesai."},400);
   const {data,error}=await db.from("survey_periods").update({name,notes:notes||null,starts_on:dates.starts_on,ends_on:dates.ends_on,updated_at:new Date().toISOString()}).eq("id",id).select("*").maybeSingle();
   if(error)throw error;if(!data)return out({error:"Periode angket tidak ditemukan."},404);return out({period:data});
  }
  if(a==="period_rename"){
   if(!master)return out({error:"Hanya Master Admin yang dapat mengubah nama angket."},403);
   const id=String(b.id||""),name=String(b.name||"").trim();
   if(!id||!name||name.length>120)return out({error:"Nama angket wajib diisi dan maksimal 120 karakter."},400);
   const {data,error}=await db.from("survey_periods").update({name,updated_at:new Date().toISOString()}).eq("id",id).select("id,name,status,starts_on,ends_on").maybeSingle();
   if(error)throw error;if(!data)return out({error:"Periode tidak ditemukan."},404);
   return out({period:data});
  }
  if(a==="period_delete"){
   if(!master)return out({error:"Hanya Master Admin yang dapat mengarsipkan periode."},403);
   return out({error:"Hapus permanen dinonaktifkan. Gunakan Arsipkan untuk menyimpan pertanyaan dan hasil tanpa menghapusnya."},409);
  }
  if(a==="period_status"){
   const id=String(b.id||"").trim(),status=String(b.status||"");if(!id)return out({error:"Periode angket tidak ditemukan."},400);if(!["draft","open","finished","closed"].includes(status))return out({error:"Status tidak valid."},400);
   const {data:current,error:currentError}=await db.from("survey_periods").select("id,status").eq("id",id).maybeSingle();if(currentError)throw currentError;if(!current)return out({error:"Periode angket tidak ditemukan."},404);
   if(status==="finished"&&current.status!=="open")return out({error:"Angket hanya dapat ditutup saat sedang berjalan."},409);
   if(status==="closed"&&!["draft","open","finished","closed"].includes(current.status))return out({error:"Status angket tidak dapat diarsipkan dari tahap ini."},409);
   if(status==="draft"&&current.status!=="closed")return out({error:"Hanya angket di Arsip yang dapat dipulihkan ke Draf."},409);
   if(status==="open"&&!["draft","open"].includes(current.status))return out({error:"Angket hanya dapat dibuka dari Draf. Angket di Arsip perlu dipulihkan terlebih dahulu."},409);
   if(status==="open"){const {data:target,error:targetError}=await db.from("survey_periods").select("id,starts_on,ends_on").eq("id",id).maybeSingle();if(targetError)throw targetError;if(!target)return out({error:"Periode angket tidak ditemukan."},404);if(!target.starts_on||!target.ends_on)return out({error:"Tentukan tanggal mulai dan selesai sebelum membuka angket."},400);const {data,error}=await db.from("survey_periods").select("id").eq("status","open").neq("id",id).limit(1);if(error)throw error;if(data?.length)return out({error:"Masih ada periode lain yang terbuka."},409);}
   const {data,error}=await db.from("survey_periods").update({status,updated_at:new Date().toISOString()}).eq("id",id).select().single();if(error)throw error;return out({period:data});
  }
  if(a==="question_seed_defaults"){
   if(!master)return out({error:"Hanya Master Admin yang dapat memasukkan pertanyaan standar."},403);
   const period_id=String(b.period_id||"");if(!period_id)return out({error:"Periode wajib dipilih."},400);
   const {data:p,error:pe}=await db.from("survey_periods").select("status").eq("id",period_id).maybeSingle();if(pe)throw pe;if(!p)return out({error:"Periode tidak ditemukan."},404);if(p.status==="finished"||p.status==="closed")return out({error:"Angket sudah ditutup; pertanyaan tidak dapat diubah."},409);
   const {count,error:ce}=await db.from("survey_questions").select("id",{count:"exact",head:true}).eq("period_id",period_id);if(ce)throw ce;if((count||0)>0)return out({error:"Periode ini sudah memiliki pertanyaan. Pertanyaan standar hanya dapat dimasukkan jika masih kosong."},409);
   const defaults=DEFAULT_SURVEY_QUESTIONS;
   const rows=defaults.map((question_text:string,i:number)=>({period_id,question_text,position:i+1,is_active:true,is_required:true,created_by:me.id,updated_by:me.id}));
   const {data,error}=await db.from("survey_questions").insert(rows).select();if(error)throw error;return out({success:true,count:data?.length||0});
  }
  if(a==="question_save"){
   const id=String(b.id||""),period_id=String(b.period_id||""),question_text=String(b.question_text||"").trim();if(!period_id||!question_text)return out({error:"Pertanyaan dan periode wajib diisi."},400);
   const {data:p,error:pe}=await db.from("survey_periods").select("status").eq("id",period_id).single();if(pe)throw pe;if(p.status==="finished"||p.status==="closed")return out({error:"Angket sudah ditutup; pertanyaan tidak dapat diubah."},409);
   if(id){const {data,error}=await db.from("survey_questions").update({question_text,is_active:b.is_active!==false,is_required:b.is_required!==false,updated_by:me.id,updated_at:new Date().toISOString()}).eq("id",id).eq("period_id",period_id).select().single();if(error)throw error;if(!data)return out({error:"Pertanyaan tidak ditemukan pada periode tersebut."},404);return out({question:data});}
   const {data:last,error:le}=await db.from("survey_questions").select("position").eq("period_id",period_id).order("position",{ascending:false}).limit(1);if(le)throw le;
   const {data,error}=await db.from("survey_questions").insert({period_id,question_text,position:(last?.[0]?.position||0)+1,is_active:b.is_active!==false,is_required:b.is_required!==false,created_by:me.id,updated_by:me.id}).select().single();if(error)throw error;return out({question:data});
  }
  if(a==="question_delete"){
   const {data:q,error:qe}=await db.from("survey_questions").select("period_id").eq("id",b.id).single();if(qe)throw qe;
   const {data:p,error:pe}=await db.from("survey_periods").select("status").eq("id",q.period_id).single();if(pe)throw pe;if(p.status==="finished"||p.status==="closed")return out({error:"Angket sudah ditutup; pertanyaan tidak dapat diubah."},409);
   const {error}=await db.from("survey_questions").update({is_active:false,updated_by:me.id,updated_at:new Date().toISOString()}).eq("id",b.id);if(error)throw error;return out({success:true,archived:true});
  }
  if(a==="question_reorder"){
   const period_id=String(b.period_id||"");
   if(!period_id||!Array.isArray(b.ids)||b.ids.some((id:any)=>typeof id!=="string"))return out({error:"Urutan tidak valid."},400);
   const {data:p,error:pe}=await db.from("survey_periods").select("status").eq("id",period_id).single();if(pe)throw pe;if(p.status==="finished"||p.status==="closed")return out({error:"Angket sudah ditutup; pertanyaan tidak dapat diubah."},409);
   const {error}=await db.rpc("yg_survey_reorder_questions",{p_period_id:period_id,p_question_ids:b.ids,p_updated_by:me.id});if(error){if(error.message?.includes("INVALID_ORDER"))return out({error:"Daftar urutan pertanyaan tidak valid."},400);if(error.message?.includes("PERIOD_CLOSED"))return out({error:"Periode sudah ditutup."},409);throw error;}return out({success:true});
  }
  return out({error:"Aksi tidak dikenal."},400);
 }catch(e){console.error("survey-admin",e);const message=typeof e?.message==="string"?e.message:"Kesalahan server saat mengelola angket.";return out({error:message.slice(0,300)},500);}
});
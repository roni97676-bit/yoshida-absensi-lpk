import { createClient } from "npm:@supabase/supabase-js@2";
const cors={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, apikey, content-type","Access-Control-Allow-Methods":"POST, OPTIONS"};
const out=(d:unknown,s=200)=>new Response(JSON.stringify(d),{status:s,headers:{...cors,"Content-Type":"application/json"}});
const jakartaDate=()=>new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Jakarta",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
const sha256=async(value:string)=>{const d=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(value));return [...new Uint8Array(d)].map(x=>x.toString(16).padStart(2,"0")).join("");};
const newAccessToken=()=>{const bytes=crypto.getRandomValues(new Uint8Array(32));return btoa(String.fromCharCode(...bytes)).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,"");};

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
  if(a==="token_issue"){
   if(!master)return out({error:"Hanya Master Admin yang dapat membuat token akses siswa."},403);
   const nis=String(b.nis||"").trim().toUpperCase();
   if(!nis||nis.length>40)return out({error:"NIS tidak valid."},400);
   const {data:student,error:studentErr}=await db.from("app_docs").select("id,data").eq("collection","students").eq("id",nis).maybeSingle();
   if(studentErr)throw studentErr;
   if(!student||String(student.data?.status||"").toLowerCase()!=="aktif")return out({error:"Siswa tidak ditemukan atau tidak aktif."},404);
   const token=newAccessToken(),token_hash=await sha256(token),now=new Date().toISOString();
   const {error}=await db.from("survey_student_tokens").upsert({student_nis:nis,token_hash,created_by:me.id,created_at:now,updated_at:now,revoked_at:null},{onConflict:"student_nis"});
   if(error)throw error;
   return out({token,student:{nis,name:student.data?.name||"",class_id:student.data?.classId||""},message:"Token dibuat. Simpan dan bagikan secara pribadi kepada siswa; token lama sudah tidak berlaku."});
  }
  if(a==="report"){
   const periodId=String(b.period_id||"");
   if(!periodId)return out({error:"Pilih periode angket."},400);
   const [pRes,rRes,qRes,sRes,cRes]=await Promise.all([
    db.from("survey_periods").select("*").eq("id",periodId).single(),
    db.from("survey_responses").select("*").eq("period_id",periodId).order("submitted_at",{ascending:false}),
    db.from("survey_questions").select("*").eq("period_id",periodId).order("position"),
    db.from("app_docs").select("id,data").eq("collection","students"),
    db.from("app_docs").select("id,data").eq("collection","classes")
   ]);
   for(const x of [pRes,rRes,qRes,sRes,cRes])if(x.error)throw x.error;
   const responses=rRes.data||[],responseIds=responses.map((x:any)=>x.id);
   let answers:any[]=[];
   if(responseIds.length){const {data,error}=await db.from("survey_answers").select("*").in("response_id",responseIds);if(error)throw error;answers=data||[];}
   const responseById=new Map(responses.map((x:any)=>[x.id,x]));
   const students=sRes.data||[],classes=cRes.data||[],eligible=new Map<string,Set<string>>();
   for(const c of classes){const refs=Array.isArray(c.data?.senseiIds)?c.data.senseiIds:[];for(const ref of refs){const key=String(ref).trim().toLowerCase();if(!eligible.has(key))eligible.set(key,new Set());for(const s of students){if(String(s.data?.classId||"")===c.id&&String(s.data?.status||"").toLowerCase()==="aktif")eligible.get(key)!.add(s.id);}}}
   const grouped=new Map<string,any>();
   for(const r of responses){const key=String(r.sensei_id).toLowerCase();if(!grouped.has(key))grouped.set(key,{sensei_id:r.sensei_id,sensei_name:r.sensei_name_snapshot,response_count:0,total:0,count:0,questions:{},comments:[],details:[]});const g=grouped.get(key);g.response_count++;g.details.push({nis:r.student_nis,name:r.student_name_snapshot,class_name:r.class_name_snapshot,submitted_at:r.submitted_at});if(r.comment)g.comments.push({nis:r.student_nis,name:r.student_name_snapshot,class_name:r.class_name_snapshot,comment:r.comment,submitted_at:r.submitted_at});}
   for(const arow of answers){const r=responseById.get(arow.response_id);if(!r)continue;const g=grouped.get(String(r.sensei_id).toLowerCase());if(!g)continue;g.total+=Number(arow.score);g.count++;const qid=String(arow.question_id||arow.question_text_snapshot);if(!g.questions[qid])g.questions[qid]={question_id:arow.question_id,question_text:arow.question_text_snapshot,total:0,count:0,reasons:[]};g.questions[qid].total+=Number(arow.score);g.questions[qid].count++;if(arow.reason)g.questions[qid].reasons.push({nis:r.student_nis,name:r.student_name_snapshot,class_name:r.class_name_snapshot,reason:arow.reason,submitted_at:r.submitted_at});}
   const summary=[...grouped.values()].map(g=>{const eligibleCount=eligible.get(String(g.sensei_id).toLowerCase())?.size||0;return {sensei_id:g.sensei_id,sensei_name:g.sensei_name,response_count:g.response_count,eligible_students:eligibleCount,participation:eligibleCount?Math.round(g.response_count/eligibleCount*100):0,average:g.count?Number((g.total/g.count).toFixed(2)):0,question_scores:Object.values(g.questions).map((q:any)=>({question_id:q.question_id,question_text:q.question_text,average:Number((q.total/q.count).toFixed(2)),answer_count:q.count,reasons:q.reasons})),comments:g.comments,details:g.details};});
   return out({period:pRes.data,questions:qRes.data||[],summary});
  }
  if(a.startsWith("period_")&&!master)return out({error:"Hanya Master Admin yang dapat mengelola periode."},403);
  if(a==="period_create"){
   const name=String(b.name||"").trim(),start=String(b.starts_on||""),end=String(b.ends_on||"");
   if(!name||!/^\d{4}-\d{2}-\d{2}$/.test(start)||!/^\d{4}-\d{2}-\d{2}$/.test(end)||end<start)return out({error:"Nama dan tanggal periode tidak valid."},400);
   const {data:opened,error:oe}=await db.from("survey_periods").select("id").eq("status","open").limit(1);if(oe)throw oe;if(opened?.length)return out({error:"Tutup periode yang sedang terbuka sebelum membuat periode baru."},409);
   const {data,error}=await db.from("survey_periods").insert({name,starts_on:start,ends_on:end,status:"draft",created_by:me.id}).select().single();if(error)throw error;return out({period:data});
  }
  if(a==="period_delete"){
   if(!master)return out({error:"Hanya Master Admin yang dapat menghapus periode."},403);
   const id=String(b.id||"");if(!id)return out({error:"Periode wajib dipilih."},400);
   const {data:p,error:pe}=await db.from("survey_periods").select("id").eq("id",id).maybeSingle();if(pe)throw pe;if(!p)return out({error:"Periode tidak ditemukan."},404);
   const {error}=await db.rpc("yg_survey_delete_period",{p_period_id:id});if(error)throw error;
   return out({success:true});
  }
  if(a==="period_status"){
   const id=String(b.id||""),status=String(b.status||"");if(!["draft","open","closed"].includes(status))return out({error:"Status tidak valid."},400);
   if(status==="open"){const {data,error}=await db.from("survey_periods").select("id").eq("status","open").neq("id",id).limit(1);if(error)throw error;if(data?.length)return out({error:"Masih ada periode lain yang terbuka."},409);}
   const {data,error}=await db.from("survey_periods").update({status,updated_at:new Date().toISOString()}).eq("id",id).select().single();if(error)throw error;return out({period:data});
  }
  if(a==="question_seed_defaults"){
   if(!master)return out({error:"Hanya Master Admin yang dapat memasukkan pertanyaan standar."},403);
   const period_id=String(b.period_id||"");if(!period_id)return out({error:"Periode wajib dipilih."},400);
   const {data:p,error:pe}=await db.from("survey_periods").select("status").eq("id",period_id).maybeSingle();if(pe)throw pe;if(!p)return out({error:"Periode tidak ditemukan."},404);if(p.status==="closed")return out({error:"Periode sudah ditutup."},409);
   const {count,error:ce}=await db.from("survey_questions").select("id",{count:"exact",head:true}).eq("period_id",period_id);if(ce)throw ce;if((count||0)>0)return out({error:"Periode ini sudah memiliki pertanyaan. Pertanyaan standar hanya dapat dimasukkan jika masih kosong."},409);
   const defaults=["Apakah Sensei menjelaskan materi pelajaran dengan jelas dan mudah dipahami?","Apakah Sensei menguasai materi yang diajarkan?","Apakah Sensei mengajar sesuai jadwal dan menggunakan waktu belajar dengan baik?","Apakah Sensei memberikan kesempatan kepada siswa untuk bertanya?","Apakah Sensei menjawab pertanyaan siswa dengan jelas dan sabar?","Apakah Sensei memperlakukan seluruh siswa secara adil tanpa membeda-bedakan?","Apakah Sensei bersikap sopan, ramah, dan menghargai siswa?","Apakah Sensei memberikan koreksi dan arahan ketika siswa melakukan kesalahan?","Apakah Sensei membantu meningkatkan kemampuan Bahasa Jepang dan pemahaman siswa?","Apakah metode mengajar Sensei membuat siswa termotivasi untuk belajar?"];
   const rows=defaults.map((question_text:string,i:number)=>({period_id,question_text,position:i+1,is_active:true,is_required:true,created_by:me.id,updated_by:me.id}));
   const {data,error}=await db.from("survey_questions").insert(rows).select();if(error)throw error;return out({success:true,count:data?.length||0});
  }
  if(a==="question_save"){
   const id=String(b.id||""),period_id=String(b.period_id||""),question_text=String(b.question_text||"").trim();if(!period_id||!question_text)return out({error:"Pertanyaan dan periode wajib diisi."},400);
   const {data:p,error:pe}=await db.from("survey_periods").select("status").eq("id",period_id).single();if(pe)throw pe;if(p.status==="closed")return out({error:"Periode sudah ditutup."},409);
   if(id){const {data,error}=await db.from("survey_questions").update({question_text,is_active:b.is_active!==false,is_required:b.is_required!==false,updated_by:me.id,updated_at:new Date().toISOString()}).eq("id",id).eq("period_id",period_id).select().single();if(error)throw error;if(!data)return out({error:"Pertanyaan tidak ditemukan pada periode tersebut."},404);return out({question:data});}
   const {data:last,error:le}=await db.from("survey_questions").select("position").eq("period_id",period_id).order("position",{ascending:false}).limit(1);if(le)throw le;
   const {data,error}=await db.from("survey_questions").insert({period_id,question_text,position:(last?.[0]?.position||0)+1,is_active:b.is_active!==false,is_required:b.is_required!==false,created_by:me.id,updated_by:me.id}).select().single();if(error)throw error;return out({question:data});
  }
  if(a==="question_delete"){
   const {data:q,error:qe}=await db.from("survey_questions").select("period_id").eq("id",b.id).single();if(qe)throw qe;
   const {data:p,error:pe}=await db.from("survey_periods").select("status").eq("id",q.period_id).single();if(pe)throw pe;if(p.status==="closed")return out({error:"Periode sudah ditutup."},409);
   const {error}=await db.from("survey_questions").update({is_active:false,updated_by:me.id,updated_at:new Date().toISOString()}).eq("id",b.id);if(error)throw error;return out({success:true,archived:true});
  }
  if(a==="question_reorder"){
   const period_id=String(b.period_id||"");
   if(!period_id||!Array.isArray(b.ids)||b.ids.some((id:any)=>typeof id!=="string"))return out({error:"Urutan tidak valid."},400);
   const {data:p,error:pe}=await db.from("survey_periods").select("status").eq("id",period_id).single();if(pe)throw pe;if(p.status==="closed")return out({error:"Periode sudah ditutup."},409);
   const {error}=await db.rpc("yg_survey_reorder_questions",{p_period_id:period_id,p_question_ids:b.ids,p_updated_by:me.id});if(error){if(error.message?.includes("INVALID_ORDER"))return out({error:"Daftar urutan pertanyaan tidak valid."},400);if(error.message?.includes("PERIOD_CLOSED"))return out({error:"Periode sudah ditutup."},409);throw error;}return out({success:true});
  }
  return out({error:"Aksi tidak dikenal."},400);
 }catch(e){console.error("survey-admin",e);const message=typeof e?.message==="string"?e.message:"Kesalahan server saat mengelola angket.";return out({error:message.slice(0,300)},500);}
});
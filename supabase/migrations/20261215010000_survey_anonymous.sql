-- Anonymous survey responses: remove student tokens and respondent identity fields.
alter table public.survey_responses drop constraint if exists survey_response_once_per_student_sensei_period;
drop function if exists public.yg_survey_submit_response(uuid,text,text,text,text,text,text,text,jsonb);
alter table public.survey_responses drop column if exists student_nis, drop column if exists student_name_snapshot, drop column if exists class_id, drop column if exists class_name_snapshot;
drop table if exists public.survey_student_tokens;
create or replace function public.yg_survey_submit_anonymous_response(p_period_id uuid,p_sensei_id text,p_sensei_name_snapshot text,p_comment text,p_answers jsonb)
returns uuid language plpgsql security definer set search_path=public,pg_temp as $survey$
declare v_period public.survey_periods%rowtype; v_response_id uuid; v_active_count integer;
begin
 if p_answers is null or jsonb_typeof(p_answers)<>'object' then raise exception 'INVALID_ANSWERS'; end if;
 select * into v_period from public.survey_periods where id=p_period_id for share;
 if not found or v_period.status<>'open' or (now() at time zone 'Asia/Jakarta')::date<v_period.starts_on or (now() at time zone 'Asia/Jakarta')::date>v_period.ends_on then raise exception 'PERIOD_NOT_AVAILABLE'; end if;
 select count(*) into v_active_count from public.survey_questions where period_id=p_period_id and is_active=true;
 if v_active_count=0 then raise exception 'NO_ACTIVE_QUESTIONS'; end if;
 if exists(select 1 from public.survey_questions q where q.period_id=p_period_id and q.is_active=true and q.is_required=true and not(p_answers?q.id::text)) then raise exception 'REQUIRED_ANSWER_MISSING'; end if;
 if exists(select 1 from jsonb_each(p_answers) a left join public.survey_questions q on q.id::text=a.key and q.period_id=p_period_id and q.is_active=true where q.id is null or jsonb_typeof(a.value)<>'object' or jsonb_typeof(a.value->'score')<>'number' or coalesce(a.value->>'score','') !~ '^[1-5]$' or (a.value?'reason' and jsonb_typeof(a.value->'reason') not in ('string','null')) or char_length(coalesce(a.value->>'reason',''))>2000) then raise exception 'INVALID_ANSWER_VALUE'; end if;
 insert into public.survey_responses(period_id,sensei_id,sensei_name_snapshot,comment) values(p_period_id,p_sensei_id,p_sensei_name_snapshot,nullif(left(trim(coalesce(p_comment,'')),2000),'')) returning id into v_response_id;
 insert into public.survey_answers(response_id,question_id,question_text_snapshot,score,reason) select v_response_id,q.id,q.question_text,(a.value->>'score')::smallint,nullif(left(trim(coalesce(a.value->>'reason','')),2000),'') from jsonb_each(p_answers) a join public.survey_questions q on q.id::text=a.key and q.period_id=p_period_id and q.is_active=true;
 return v_response_id;
end;$survey$;
revoke all on function public.yg_survey_submit_anonymous_response(uuid,text,text,text,jsonb) from public,anon,authenticated;
grant execute on function public.yg_survey_submit_anonymous_response(uuid,text,text,text,jsonb) to service_role;

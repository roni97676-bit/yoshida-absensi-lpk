-- Run as a database administrator after applying
-- 20261223120000_student_identity_batch_ordered_nis_renumber.sql.
-- Every mismatch count must be zero and the totals must match the expected values.

-- 1) Student count, unique UUIDs, exact contiguous NIS range.
select
  count(*) as students,
  count(distinct data->>'student_id') as unique_student_ids,
  min(id) as first_nis,
  max(id) as last_nis,
  count(*) filter (where nullif(data->>'student_id','') is null) as missing_student_ids
from public.app_docs
where collection = 'students';

-- 2) Batch roster and assigned sequence boundaries.
with ranked as (
  select
    id,
    substring(data->>'batchId' from '([0-9]+)$')::integer as batch_no,
    row_number() over (order by
      substring(data->>'batchId' from '([0-9]+)$')::integer,
      case when coalesce(data->>'sourcePdfRow','') ~ '^[0-9]+$' then 0 else 1 end,
      case when coalesce(data->>'sourcePdfRow','') ~ '^[0-9]+$' then (data->>'sourcePdfRow')::integer end nulls last,
      lower(btrim(data->>'name')) collate "C",
      id
    ) as seq
  from public.app_docs
  where collection='students'
)
select batch_no,count(*) as students,min(id) as first_nis,max(id) as last_nis,
       min(seq) as expected_first_sequence,max(seq) as expected_last_sequence,
       count(*) filter(where id is distinct from 'YG'||lpad(seq::text,4,'0')) as assigned_sequence_mismatches
from ranked
group by batch_no
order by batch_no;

-- 3) Student profile UUID is linked to the registry.
select count(*) as mismatched_profiles
from public.app_docs s
left join private.yg_student_registry r
  on r.current_nis=s.id and r.student_id::text=s.data->>'student_id'
where s.collection='students' and r.student_id is null;

-- 4) Attendance count and identity/key integrity.
select
  count(*) as attendance_rows,
  count(*) filter(where s.id is null) as missing_profiles,
  count(*) filter(where a.data->>'student_id' is distinct from s.data->>'student_id') as wrong_student_ids,
  count(*) filter(where a.id is distinct from (a.data->>'date')||'_'||(a.data->>'nis')) as wrong_document_ids
from public.app_docs a
left join public.app_docs s
  on s.collection='students' and s.id=a.data->>'nis'
where a.collection='attendance';

-- 5) Academic-grade count and identity integrity.
select
  count(*) as grade_rows,
  count(*) filter(where s.id is null) as missing_profiles,
  count(*) filter(where g.data->>'student_id' is distinct from s.data->>'student_id') as wrong_student_ids
from public.app_docs g
left join public.app_docs s
  on s.collection='students' and s.id=g.data->>'nis'
where g.collection='grades';

-- 6) Direct discipline and student-note tables must match both NIS and UUID.
select 'yg_discipline_scores' as source,count(*) as rows,
       count(*) filter(where r.student_id is null or r.current_nis is distinct from t.nis) as mismatches
from public.yg_discipline_scores t
left join private.yg_student_registry r on r.student_id=t.student_id
union all
select 'yg_discipline_history',count(*),
       count(*) filter(where r.student_id is null or r.current_nis is distinct from t.nis)
from public.yg_discipline_history t
left join private.yg_student_registry r on r.student_id=t.student_id
union all
select 'yg_discipline_weekly_scores',count(*),
       count(*) filter(where r.student_id is null or r.current_nis is distinct from t.nis)
from public.yg_discipline_weekly_scores t
left join private.yg_student_registry r on r.student_id=t.student_id
union all
select 'yg_student_notes',count(*),
       count(*) filter(where r.student_id is null or r.current_nis is distinct from t.nis)
from public.yg_student_notes t
left join private.yg_student_registry r on r.student_id=t.student_id;

-- 7) Old NIS must be retired; each student has one current NIS record.
select
  count(*) as nis_history_rows,
  count(*) filter(where retired_at is null) as current_nis_rows,
  count(*) filter(where retired_at is not null) as retired_nis_rows
from private.yg_student_nis_history;

-- 8) Counter should allocate YG0220 next for the verified 219-student roster.
select last_value,
       'YG'||lpad((last_value+1)::text,4,'0') as next_nis
from private.yg_student_nis_counter
where singleton_id=1;

-- 9) Audit archive should remain untouched.
select count(*) as audit_rows
from public.app_docs
where collection='audit';

-- Execute in Supabase SQL Editor. Student records are private: direct browser access is denied.
create table if not exists public.navigator_admins (
  user_id uuid primary key references auth.users(id) on delete cascade
);
create table if not exists public.navigator_modules (
  code text primary key,
  credits integer not null check (credits >= 0),
  fee numeric check (fee is null or fee >= 0)
);
create table if not exists public.navigator_students (
  registration text primary key
);
create table if not exists public.navigator_results (
  registration text not null references public.navigator_students(registration) on delete cascade,
  code text not null references public.navigator_modules(code) on delete cascade,
  grade text not null,
  primary key (registration, code)
);
create index if not exists navigator_results_code_idx on public.navigator_results(code);
alter table public.navigator_admins enable row level security;
alter table public.navigator_modules enable row level security;
alter table public.navigator_students enable row level security;
alter table public.navigator_results enable row level security;
-- There are deliberately NO anon/authenticated RLS policies. The Edge Function
-- checks the authenticated caller against navigator_admins before using a server secret.
revoke all on public.navigator_admins, public.navigator_modules, public.navigator_students, public.navigator_results from anon, authenticated;

-- One atomic import: ensure a malformed import cannot erase the previous dataset.
create or replace function public.navigator_replace_dataset(payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  module_count integer;
  student_count integer;
  result_count integer;
begin
  if jsonb_typeof(payload->'modules') <> 'array' or jsonb_typeof(payload->'students') <> 'array' or jsonb_typeof(payload->'results') <> 'array' then
    raise exception 'Invalid dataset structure';
  end if;
  delete from public.navigator_results;
  delete from public.navigator_students;
  delete from public.navigator_modules;
  insert into public.navigator_modules(code,credits,fee)
    select x.code, x.credits, x.fee
    from jsonb_to_recordset(payload->'modules') as x(code text, credits integer, fee numeric);
  get diagnostics module_count = row_count;
  insert into public.navigator_students(registration)
    select x.registration
    from jsonb_to_recordset(payload->'students') as x(registration text);
  get diagnostics student_count = row_count;
  insert into public.navigator_results(registration,code,grade)
    select x.registration,x.code,x.grade
    from jsonb_to_recordset(payload->'results') as x(registration text, code text, grade text);
  get diagnostics result_count = row_count;
  return jsonb_build_object('modules',module_count,'students',student_count,'results',result_count);
end;
$$;
revoke all on function public.navigator_replace_dataset(jsonb) from public, anon, authenticated;
grant execute on function public.navigator_replace_dataset(jsonb) to service_role;

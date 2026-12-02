-- Browser workspace additions for the published four-tab V8 interface.
insert into public.user_profiles(user_id, display_name, role)
values (auth.uid(), 'เจ้าของ', 'owner');

alter table public.employees add column payment_channel text not null default '';
grant update(payment_channel) on public.employees to authenticated;

create function public.create_staff(
  p_code text, p_first text, p_last text, p_nickname text, p_phone text,
  p_payment_channel text, p_department uuid, p_position text, p_pay_type text,
  p_start date, p_status text
) returns uuid
language plpgsql security invoker set search_path = '' as $$
declare employee uuid;
begin
  employee := public.create_staff(p_code, p_first, p_last, p_nickname, p_phone,
    p_department, p_position, p_pay_type, p_start, p_status);
  update public.employees set payment_channel = trim(p_payment_channel) where id = employee;
  return employee;
end $$;
revoke all on function public.create_staff(text,text,text,text,text,text,uuid,text,text,date,text) from public;
grant execute on function public.create_staff(text,text,text,text,text,text,uuid,text,text,date,text) to authenticated;

alter table public.audit_logs drop constraint audit_logs_action_check;
alter table public.audit_logs add check (action in ('INSERT', 'UPDATE', 'DELETE'));

create function public.delete_shift_schedule_draft(p_schedule uuid, p_revision integer)
returns void language plpgsql security definer set search_path = '' as $$
declare draft public.shift_schedules%rowtype;
begin
  if staff_private.staff_role() is distinct from 'owner' then
    raise exception using errcode = '42501', message = 'Owner access required';
  end if;
  select * into draft from public.shift_schedules where id = p_schedule for update;
  if not found or draft.status <> 'draft' or draft.revision is distinct from p_revision then
    raise exception 'STALE_SCHEDULE: reload latest version';
  end if;
  if not exists (select 1 from public.shift_schedules
      where period_id = draft.period_id and department_id = draft.department_id and id <> draft.id)
      and (exists (select 1 from public.attendance_records
        where period_id = draft.period_id and department_id = draft.department_id)
      or exists (select 1 from public.cash_advances
        where period_id = draft.period_id and department_id = draft.department_id)) then
    raise exception 'Round has attendance or cash advances';
  end if;
  delete from public.shift_assignments where schedule_id = draft.id;
  delete from public.shift_schedules where id = draft.id;
  insert into public.audit_logs(actor_id, action, entity_type, entity_id)
  values (auth.uid(), 'DELETE', 'shift_schedules', draft.id);
end $$;
revoke all on function public.delete_shift_schedule_draft(uuid,integer) from public;
grant execute on function public.delete_shift_schedule_draft(uuid,integer) to authenticated;

create table public.manual_pay_slips (
  id uuid primary key default gen_random_uuid(),
  period_id uuid not null references public.pay_periods(id),
  employment_id uuid not null references public.employment_records(id),
  details jsonb not null check (jsonb_typeof(details) = 'object'),
  updated_at timestamptz not null default now(),
  unique (period_id, employment_id)
);
create view public.manual_pay_slip_periods with (security_invoker = true) as
  select p.id, p.start_date, p.end_date from public.pay_periods p
  where exists (select 1 from public.attendance_records a where a.period_id = p.id);

alter table public.manual_pay_slips enable row level security;
grant select on public.manual_pay_slips, public.manual_pay_slip_periods to authenticated;
grant insert (period_id, employment_id, details) on public.manual_pay_slips to authenticated;
grant update (details, updated_at) on public.manual_pay_slips to authenticated;
create policy local_slip_read on public.manual_pay_slips for select to authenticated
using ((select staff_private.staff_role()) = 'owner');
create policy local_slip_insert on public.manual_pay_slips for insert to authenticated
with check ((select staff_private.staff_role()) = 'owner' and exists (
  select 1 from public.attendance_records a
  where a.period_id = manual_pay_slips.period_id and a.employment_id = manual_pay_slips.employment_id
));
create policy local_slip_update on public.manual_pay_slips for update to authenticated
using ((select staff_private.staff_role()) = 'owner')
with check ((select staff_private.staff_role()) = 'owner');

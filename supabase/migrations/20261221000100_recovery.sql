begin;
alter table public.recovery_codes enable row level security;
revoke all on table public.recovery_codes from public, anon, authenticated;
grant select, insert, update on table public.recovery_codes to service_role;
create unique index if not exists upwave_recovery_user_idx on public.recovery_codes(user_id);
create unique index if not exists upwave_recovery_hash_idx on public.recovery_codes(code_hash);
commit;

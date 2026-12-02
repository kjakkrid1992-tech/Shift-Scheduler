-- Compatibility for the existing migrations in the private, in-browser database.
create role anon nologin;
create role authenticated nologin;
create schema auth;
create schema extensions;
create table auth.users(id uuid primary key);
insert into auth.users values ('00000000-0000-4000-8000-000000000001');
create function auth.uid() returns uuid
language sql stable
as $$ select '00000000-0000-4000-8000-000000000001'::uuid $$;
grant usage on schema auth to authenticated;
grant execute on function auth.uid() to authenticated;

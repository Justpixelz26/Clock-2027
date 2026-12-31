-- The app's own login. Set its password separately: alter role clk_app with password '...';
do $$ begin if not exists (select 1 from pg_roles where rolname = 'clk_app') then create role clk_app login noinherit; end if; end $$;
alter role clk_app set statement_timeout = '20s';
revoke all on schema clk from public;
grant usage on schema clk to clk_app;
grant select, insert, update on all tables in schema clk to clk_app;
grant delete on clk.nonces, clk.sessions, clk.rate_limits, clk.jobs, clk.snapshots to clk_app;
-- History can be added to, never rewritten.
revoke update on clk.admin_log, clk.treasury_tx from clk_app;
grant usage on all sequences in schema clk to clk_app;
revoke execute on all functions in schema clk from public;
grant execute on all functions in schema clk to clk_app;

import { PGlite } from '@electric-sql/pglite';
import { readFileSync, readdirSync } from 'node:fs';
// Local PostgreSQL with just the Auth objects referenced by the migrations.
// The test runner never connects to a deployed Supabase project.
const db = new PGlite();
try {
  await db.exec(`
    create role anon;
    create role authenticated;
    create schema extensions;
    create schema auth;
    grant usage on schema auth, extensions to authenticated, anon;
    alter default privileges in schema public grant all on tables to anon, authenticated;
    alter default privileges in schema public grant execute on functions to anon, authenticated;
    create table auth.users(id uuid primary key, email text, email_confirmed_at timestamptz, raw_user_meta_data jsonb);
    create function auth.jwt() returns jsonb language sql stable as $$ select current_setting('request.jwt.claims', true)::jsonb $$;
    create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt() ->> 'sub')::uuid $$;
  `);
  for (const path of [...readdirSync('supabase/migrations').filter(f => f.endsWith('.sql')).sort().map(f => 'supabase/migrations/' + f), 'supabase/tests/access.sql']) {
    console.log(path);
    await db.exec(readFileSync(path,'utf8'));
    console.log('PASS');
  }
} catch (err) {
  console.error(err.message, err.detail, err.hint, err.where, err.internalQuery, err.position, err.code);
  process.exitCode = 1;
} finally { await db.close(); }

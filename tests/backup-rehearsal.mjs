// Creates two disposable databases and a temporary backup; never targets the configured database for restore.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import pg from 'pg';
import process from 'node:process';
import console from 'node:console';
import { URL } from 'node:url';

if (!process.env.DATABASE_URL) throw Error('DATABASE_URL is required');
const suffix = randomBytes(8).toString('hex');
const sourceName = `fr_backup_source_${suffix}`;
const restoreName = `fr_backup_restore_${suffix}`;
const directory = mkdtempSync(join(tmpdir(), 'fanreviewz-backup-'));
const file = join(directory, 'disposable.dump');
const admin = new pg.Pool({ connectionString: process.env.DATABASE_URL });
const sourceUrl = new URL(process.env.DATABASE_URL);
const restoreUrl = new URL(process.env.DATABASE_URL);
sourceUrl.pathname = `/${sourceName}`;
restoreUrl.pathname = `/${restoreName}`;
const created = [];
const run = (command, args, env = process.env) => {
  const result = spawnSync(command, args, { env, encoding: 'utf8' });
  if (result.status !== 0) throw Error(`${command} failed: ${result.stderr || result.error?.message || result.status}`);
};
try {
  for (const name of [sourceName, restoreName]) {
    await admin.query(`CREATE DATABASE "${name}"`);
    created.push(name);
  }
  const migrationArgs = ['node_modules/node-pg-migrate/bin/node-pg-migrate.js', '-m', 'apps/api/migrations'];
  run(process.execPath, [...migrationArgs, 'up'], { ...process.env, DATABASE_URL: sourceUrl.toString() });
  const source = new pg.Pool({ connectionString: sourceUrl.toString() });
  try {
    await source.query("INSERT INTO fanreviewz.members(email,username) VALUES('backup@example.invalid','backup_fixture')");
  } finally { await source.end(); }
  run('C:/Program Files/PostgreSQL/15/bin/pg_dump.exe', ['--format=custom', '--file', file, '--dbname', sourceUrl.toString()]);
  run('C:/Program Files/PostgreSQL/15/bin/pg_restore.exe', ['--exit-on-error', '--no-owner', '--dbname', restoreUrl.toString(), file]);
  const restored = new pg.Pool({ connectionString: restoreUrl.toString() });
  try {
    assert.equal((await restored.query("SELECT count(*)::int AS n FROM fanreviewz.members WHERE username='backup_fixture'")).rows[0].n, 1);
  } finally { await restored.end(); }
  run(process.execPath, [...migrationArgs, 'down'], { ...process.env, DATABASE_URL: restoreUrl.toString() });
  run(process.execPath, [...migrationArgs, 'up'], { ...process.env, DATABASE_URL: restoreUrl.toString() });
  const verified = new pg.Pool({ connectionString: restoreUrl.toString() });
  try {
    assert.equal((await verified.query("SELECT count(*)::int AS n FROM fanreviewz.members WHERE username='backup_fixture'")).rows[0].n, 1);
    assert.equal((await verified.query("SELECT to_regclass('fanreviewz.rate_limits') IS NOT NULL AS present")).rows[0].present, true);
  } finally { await verified.end(); }
  console.log('Disposable database backup, restore and latest migration down/up passed.');
} finally {
  for (const name of created.reverse()) await admin.query(`DROP DATABASE "${name}"`);
  await admin.end();
  rmSync(directory, { recursive: true, force: true });
}

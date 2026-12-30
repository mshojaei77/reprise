import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const cli = resolve(process.cwd(), 'deploy/import-imdb-ratings.mjs');
const enrichCli = resolve(process.cwd(), 'deploy/enrich-imdb-metadata.mjs');
const header = [
  'Const', 'Your Rating', 'Date Rated', 'Title', 'Original Title', 'URL', 'Title Type',
  'IMDb Rating', 'Runtime (mins)', 'Year', 'Genres', 'Num Votes', 'Release Date', 'Directors',
].join(',');

function row(id: string) {
  return [
    id, '8', '2026-12-27', 'A Title', '', '', 'Movie',
    '7.5', '100', '2026', 'Drama', '50', '2026-01-02', 'A Director',
  ].join(',');
}

function run(args: string[], input: string) {
  return spawnSync(process.execPath, ['--disable-warning=MODULE_TYPELESS_PACKAGE_JSON', '--experimental-strip-types', cli, ...args], {
    cwd: process.cwd(),
    encoding: 'utf8',
    input,
    timeout: 15_000,
  });
}

describe('IMDb import CLI validation', () => {
  it('validates stdin without opening a database connection', () => {
    const result = run(['validate', '-'], `${header}\n${row('tt1234567')}\n`);

    expect(result.status).toBe(0);
    expect(result.stdout).toContain('Validated:           1');
    expect(result.stdout).toContain('Unique IMDb IDs:     1');
    expect(result.stderr).toBe('');
  });

  it('rejects duplicate IMDb identities before database access', () => {
    const result = run(['validate', '-'], `${header}\n${row('tt1234567')}\n${row('tt1234567')}\n`);

    expect(result.status).toBe(1);
    expect(result.stderr).toContain('duplicate IMDb ID');
  });

  it('requires a destructive confirmation for complete snapshot apply before database access', () => {
    const result = run([
      'import', '--profile', 'alice', '--mode', 'complete', '--apply',
      '--operation-id', 'e4880fba-84f4-4c72-83aa-536d19f54301', '-',
    ], `${header}\n`);

    expect(result.status).toBe(1);
    expect(result.stderr).toContain('--confirm-complete');
    expect(result.stderr).not.toContain('Database connection is not configured');
  });

  it('requires a separate confirmation for exact mirroring before database access', () => {
    const result = run([
      'import', '--profile', 'alice', '--mode', 'complete', '--apply',
      '--operation-id', 'e4880fba-84f4-4c72-83aa-536d19f54301',
      '--confirm-complete', '--exact-mirror-local-only', '-',
    ], `${header}\n`);

    expect(result.status).toBe(1);
    expect(result.stderr).toContain('--confirm-exact-mirror');
    expect(result.stderr).not.toContain('Database connection is not configured');
  });

  it('shows enrichment instructions without opening a database connection', () => {
    const result = spawnSync(process.execPath, [
      '--disable-warning=MODULE_TYPELESS_PACKAGE_JSON',
      '--experimental-strip-types',
      enrichCli,
      '--help',
    ], { cwd: process.cwd(), encoding: 'utf8', timeout: 15_000 });

    expect(result.status).toBe(0);
    expect(result.stdout).toContain('--profile <username>');
    expect(result.stdout).toContain('--dry-run');
    expect(result.stdout).toContain('--retry-errors');
  });

  it('blocks enrichment in offline mode before any database connection', () => {
    const result = spawnSync(process.execPath, [
      '--disable-warning=MODULE_TYPELESS_PACKAGE_JSON',
      '--experimental-strip-types',
      enrichCli,
      '--profile',
      'alice',
      '--apply',
    ], {
      cwd: process.cwd(),
      encoding: 'utf8',
      timeout: 15_000,
      env: { ...process.env, REPRISE_OFFLINE_MODE: 'true' },
    });

    expect(result.status).toBe(1);
    expect(result.stderr).toContain('Provider enrichment is disabled');
    expect(result.stderr).not.toContain('Database connection is not configured');
  });
});

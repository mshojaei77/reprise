import 'server-only';

import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { eq } from 'drizzle-orm';
import { getDatabase } from '@/lib/db/connection';
import { localAccounts } from '@/lib/db/schema';
import type { ImportMode } from './reconciliation';

const execFileAsync = promisify(execFile);

export type RatingImportCliResult = {
  action: 'preview' | 'apply';
  operationId: string;
  snapshotStatus: string;
  rows: number;
  summary: Record<string, number | boolean | string>;
};

export async function runRatingImportCli(input: {
  profileId: string;
  csv: string;
  mode: ImportMode;
  action: 'preview' | 'apply';
  operationId?: string;
}): Promise<RatingImportCliResult> {
  const db = getDatabase();
  if (!db) throw new Error('The local database is unavailable.');
  const [account] = await db.select({ username: localAccounts.username }).from(localAccounts)
    .where(eq(localAccounts.profileId, input.profileId));
  if (!account) throw new Error('The signed-in local account is unavailable.');

  const operationId = input.operationId ?? randomUUID();
  const directory = await mkdtemp(join(tmpdir(), 'watchify-imdb-import-'));
  const file = join(directory, 'ratings.csv');
  try {
    await writeFile(file, input.csv, { encoding: 'utf8', flag: 'wx' });
    const args = [
      '--disable-warning=MODULE_TYPELESS_PACKAGE_JSON', '--experimental-strip-types',
      resolve(process.cwd(), 'deploy/import-imdb-ratings.mjs'),
      'import', '--profile', account.username, '--mode', input.mode,
      input.action === 'preview' ? '--preview' : '--apply', '--operation-id', operationId, '--json',
    ];
    if (input.action === 'apply' && input.mode === 'complete') args.push('--confirm-complete');
    args.push(file);

    let stdout: string;
    try {
      ({ stdout } = await execFileAsync(process.execPath, args, {
        cwd: process.cwd(), timeout: 90_000, maxBuffer: 1_000_000, windowsHide: true,
      }));
    } catch (caught) {
      const stderr = typeof caught === 'object' && caught !== null && 'stderr' in caught &&
        typeof caught.stderr === 'string' ? caught.stderr.trim() : '';
      const message = stderr.split(/\r?\n/).filter(Boolean).at(-1);
      throw new Error(message?.slice(0, 300) || 'The IMDb import operation could not be completed.');
    }

    const result = JSON.parse(stdout) as { action?: string } & RatingImportCliResult;
    if (result.action !== input.action || result.operationId !== operationId) {
      throw new Error('The IMDb import operation returned an invalid response.');
    }
    return result;
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

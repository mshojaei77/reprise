import { randomBytes, scryptSync } from 'node:crypto';
import { connect } from './database.mjs';

const username = process.argv[2]?.toLowerCase();
if (!username || !/^[a-z0-9][a-z0-9_-]{1,39}$/.test(username)) {
  throw new Error('Provide a 2–40 character username (letters, digits, underscores or hyphens).');
}
const password = randomBytes(24).toString('base64url');
const salt = randomBytes(16).toString('hex');
const hash = `${salt}:${scryptSync(password, salt, 64).toString('hex')}`;
const client = await connect();
try {
  await client.query('BEGIN');
  const { rows: [profile] } = await client.query(
    'INSERT INTO profiles (name) VALUES ($1) RETURNING id', [username],
  );
  await client.query(
    'INSERT INTO local_accounts (username, profile_id, password_hash) VALUES ($1, $2, $3)',
    [username, profile.id, hash],
  );
  await client.query('COMMIT');
  console.log(`Created ${username}. One-time display of generated password: ${password}`);
} catch (error) {
  await client.query('ROLLBACK');
  throw error;
} finally {
  await client.end();
}

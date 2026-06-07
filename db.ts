import postgres from 'postgres';

const databaseUrl = process.env.DATABASE_URL;

if (!databaseUrl) {
  throw new Error('Missing DATABASE_URL in environment variables');
}

export const sql = postgres(databaseUrl, {
  max: 5,
  // Suppress noisy "already exists, skipping" notices from idempotent schema setup.
  onnotice: () => {},
});

export async function ensureSchema() {
  // Table to track voice channel leadership and settings
  await sql`
    CREATE TABLE IF NOT EXISTS voice_channel_ownership (
      channel_id TEXT PRIMARY KEY,
      guild_id TEXT NOT NULL,
      owner_id TEXT NOT NULL,
      user_limit INTEGER,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `;

  // Create index for faster lookups
  await sql`
    CREATE INDEX IF NOT EXISTS idx_voice_channel_ownership_guild_id
    ON voice_channel_ownership(guild_id)
  `;
}

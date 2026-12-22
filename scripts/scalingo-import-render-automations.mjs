import pg from 'pg';
import {automationDefaults} from '../message-automation-defaults.mjs';

if (process.env.SCALINGO_RUNTIME_PROFILE === 'production') {
  if (process.env.SCALINGO_PRODUCTION_RUNTIME_APPROVED !== 'true' || process.env.SCALINGO_REQUIRE_DB_TLS !== 'true') {
    throw Error('SCALINGO_PRODUCTION_PROFILE_NOT_APPROVED');
  }
  const url = new URL(process.env.SCALINGO_POSTGRESQL_URL || process.env.DATABASE_URL || '');
  if (!['postgres:', 'postgresql:'].includes(url.protocol) || decodeURIComponent(url.pathname.slice(1)) !== 'portailplus_7495') {
    throw Error('SCALINGO_DATABASE_REQUIRED');
  }
  for (const key of ['sslmode', 'sslcert', 'sslkey', 'sslrootcert', 'ssl', 'options']) url.searchParams.delete(key);
  // Render's nine templates match the defaults except for this start date.
  const jobs = automationDefaults().map(job => job.kind === 'merch-validation'
    ? {...job, config:{...job.config, startDate:'2026-10-28'}}
    : job);
  const db = new pg.Pool({connectionString:url.toString(), ssl:{rejectUnauthorized:true}, max:1});
  try {
    const {rowCount} = await db.query(
      `INSERT INTO message_automations (id,kind,name,config,enabled)
       SELECT id,kind,name,config,FALSE
       FROM jsonb_to_recordset($1::jsonb) AS source(id text,kind text,name text,config jsonb)
       ON CONFLICT (id) DO NOTHING`,
      [JSON.stringify(jobs)]
    );
    console.log('Render message automations imported in paused state: '+rowCount+' inserted, '+(jobs.length-rowCount)+' already present.');
  } finally { await db.end(); }
}

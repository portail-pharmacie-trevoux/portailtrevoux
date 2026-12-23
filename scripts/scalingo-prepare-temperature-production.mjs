import pg from 'pg';
import {ensureScalingoTemperatureSchema} from './ensure-scalingo-temperature-schema.mjs';

if (process.env.SCALINGO_RUNTIME_PROFILE === 'production') {
  if (process.env.SCALINGO_PRODUCTION_RUNTIME_APPROVED !== 'true' || process.env.SCALINGO_REQUIRE_DB_TLS !== 'true') {
    throw Error('SCALINGO_PRODUCTION_PROFILE_NOT_APPROVED');
  }
  const url = new URL(process.env.SCALINGO_POSTGRESQL_URL || process.env.DATABASE_URL || '');
  if (!['postgres:', 'postgresql:'].includes(url.protocol) || decodeURIComponent(url.pathname.slice(1)) !== 'portailplus_7495') {
    throw Error('SCALINGO_DATABASE_REQUIRED');
  }
  for (const key of ['sslmode', 'sslcert', 'sslkey', 'sslrootcert', 'ssl', 'options']) url.searchParams.delete(key);
  const db=new pg.Pool({connectionString:url.toString(),ssl:{rejectUnauthorized:true},max:1,connectionTimeoutMillis:10000});
  try {
    const {added}=await ensureScalingoTemperatureSchema(db);
    console.log('Temperature comment schema verified ('+added.length+' missing columns added).');
  } finally { await db.end(); }
}

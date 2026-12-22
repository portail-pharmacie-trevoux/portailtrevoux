import pg from 'pg';

if (process.env.SCALINGO_RUNTIME_PROFILE === 'production') {
  if (process.env.SCALINGO_PRODUCTION_RUNTIME_APPROVED !== 'true' || process.env.SCALINGO_REQUIRE_DB_TLS !== 'true') {
    throw Error('SCALINGO_PRODUCTION_PROFILE_NOT_APPROVED');
  }
  const url = new URL(process.env.SCALINGO_POSTGRESQL_URL || process.env.DATABASE_URL || '');
  if (!['postgres:', 'postgresql:'].includes(url.protocol) || decodeURIComponent(url.pathname.slice(1)) !== 'portailplus_7495') {
    throw Error('SCALINGO_DATABASE_REQUIRED');
  }
  for (const key of ['sslmode', 'sslcert', 'sslkey', 'sslrootcert', 'ssl', 'options']) url.searchParams.delete(key);
  const db = new pg.Pool({connectionString:url.toString(), ssl:{rejectUnauthorized:true}, max:1});
  try {
    const {rowCount}=await db.query(
      `WITH matches AS (
         SELECT id, revision FROM quality_errors
         WHERE identified_date=DATE '2026-11-01' AND error_date=DATE '2026-11-01'
           AND lower(trim(operator_name))='administrateur test'
           AND lower(trim(responsible_name))='administrateur test'
           AND error_type='Erreur de produit' AND severity=3 AND status='closed'
           AND lower(trim(details))='délivré spontex au lieu de sterdex'
           AND lower(trim(replace(actions, '’', chr(39))))='on passe l'||chr(39)||'éponge'
       )
       DELETE FROM quality_errors AS e USING matches AS m
       WHERE e.id=m.id AND e.revision=m.revision AND (SELECT count(*) FROM matches)=1`
    );
    console.log('Dispensing test records removed: '+rowCount);
  } finally { await db.end(); }
}

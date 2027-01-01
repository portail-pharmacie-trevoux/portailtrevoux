import {readFile} from 'node:fs/promises';
// Additive and idempotent; run only after the Scalingo database identity checks.
export async function ensureScalingoColdChainSchema(db){
 const client=await db.connect();
 try{
  await client.query('BEGIN');
  await client.query("SET LOCAL lock_timeout='5s'");
  await client.query('SELECT pg_advisory_xact_lock(783461)');
  const exists=(await client.query("SELECT to_regclass('public.quality_cold_chain') IS NOT NULL AS present")).rows[0]?.present;
  if(!exists)await client.query(await readFile(new URL('./scalingo-cold-chain-schema.sql',import.meta.url),'utf8'));
  await client.query('COMMIT');
 }catch(e){await client.query('ROLLBACK');throw e;}
 finally{client.release();}
}

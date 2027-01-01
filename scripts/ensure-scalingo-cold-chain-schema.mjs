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
  else{
   const hasNote=(await client.query("SELECT EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='quality_cold_chain' AND column_name='order_note') AS present")).rows[0]?.present;
   if(!hasNote)await client.query("ALTER TABLE public.quality_cold_chain ADD COLUMN IF NOT EXISTS order_note TEXT NOT NULL DEFAULT '' CHECK(char_length(order_note)<=500)");
  }
  await client.query('COMMIT');
 }catch(e){await client.query('ROLLBACK');throw e;}
 finally{client.release();}
}

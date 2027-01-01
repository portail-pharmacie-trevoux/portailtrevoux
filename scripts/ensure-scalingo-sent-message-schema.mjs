// Additive, idempotent and serialized across Scalingo web replicas.
export async function ensureScalingoSentMessageSchema(db){
  const client=await db.connect();
  try{
    await client.query('BEGIN');
    await client.query("SET LOCAL lock_timeout='5s'");
    await client.query('SELECT pg_advisory_xact_lock(783415)');
    const columns=(await client.query("SELECT column_name FROM information_schema.columns WHERE table_schema='public' AND table_name='team_messages'")).rows.map(row=>row.column_name);
    if(!columns.includes('id')||!columns.includes('sender_id'))throw Error('Scalingo team_messages prerequisite missing');
    const added=!columns.includes('sender_hidden_at');
    if(added)await client.query('ALTER TABLE team_messages ADD COLUMN IF NOT EXISTS sender_hidden_at TIMESTAMPTZ');
    await client.query('COMMIT');
    return {added};
  }catch(e){await client.query('ROLLBACK');throw e;}
  finally{client.release();}
}

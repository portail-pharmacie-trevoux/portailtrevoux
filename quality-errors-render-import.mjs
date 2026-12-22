import {createHash} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';

const userColumns = [
  'responsible_id', 'created_by', 'patient_notified_by',
  'doctor_notified_by', 'operator_notified_by', 'corrected_by',
];
const columns = [
  'identified_date', 'error_type', 'details', 'responsible_id', 'responsible_name',
  'error_date', 'actions', 'severity', 'created_by', 'operator_name', 'created_at',
  'revision', 'patient_notified_at', 'patient_notified_by', 'patient_notified_name',
  'doctor_notified_at', 'doctor_notified_by', 'doctor_notified_name',
  'operator_notified_at', 'operator_notified_by', 'operator_notified_name',
  'status', 'status_history', 'corrected_at', 'corrected_by', 'corrected_name',
  'error_corrected', 'correction_note', 'correction_note_history',
];
const normalize = value => value?.normalize('NFC').trim().replace(/\s+/g,' ').toLowerCase() || '';
const accountNames = {responsible_id:'responsible_name',created_by:'operator_name',patient_notified_by:'patient_notified_name',doctor_notified_by:'doctor_notified_name',operator_notified_by:'operator_notified_name',corrected_by:'corrected_name'};
const omitId = ({id, ...record}) => record;
const comparable = (record, keys) => Object.fromEntries(keys.map(key => [key, record[key]]));

function prepare(source, target, renderUsers, scalingoUsers) {
  const sourceEmails = new Map(renderUsers.map(({id, email}) => [id, normalize(email)]));
  const destinationIds = new Map();
  for (const {id, email} of scalingoUsers) {
    const key = normalize(email);
    if (!key) continue;
    destinationIds.set(key, destinationIds.has(key) ? null : id);
  }

  const sourceNames = new Map();
  const destinationNames = new Map();
  for (const {id,name} of scalingoUsers) {
    const key = normalize(name);
    if (key) destinationNames.set(key, destinationNames.has(key) ? null : id);
  }
  for (const row of source) {
    for (const [field,nameField] of Object.entries(accountNames)) {
      const key = normalize(row[nameField]);
      if (row[field] == null || !key) continue;
      const ids = sourceNames.get(key) || new Set();
      ids.add(row[field]);
      sourceNames.set(key, ids);
    }
  }
  const fallbackAccounts = new Map();
  const unresolvedAccounts = new Map();
  const inserts = [];
  let duplicates = 0;
  for (const row of source) {
    const record = omitId(row);
    for (const key of Object.keys(record)) {
      if (!columns.includes(key)) throw Error('Champ source non prévu : ' + key + '.');
    }
    for (const key of userColumns) {
      if (record[key] == null) continue;
      const sourceId = record[key];
      const email = sourceEmails.get(sourceId);
      const name = normalize(record[accountNames[key]]);
      const matchByEmail = destinationIds.get(email);
      const useName = sourceEmails.has(sourceId) && matchByEmail===undefined && sourceNames.get(name)?.size===1;
      const match = matchByEmail ?? (useName ? destinationNames.get(name) : null);
      if (useName && match != null) {
        if (fallbackAccounts.has(sourceId) && fallbackAccounts.get(sourceId)!==match) {
          throw Error('Correspondance par nom incohérente pour la fiche Render n°' + row.id + '.');
        }
        fallbackAccounts.set(sourceId,match);
      }
      if (match == null) unresolvedAccounts.set(sourceId,record[accountNames[key]]||'Compte Render n°'+sourceId);
      record[key] = match ?? null;
    }
    const keys = Object.keys(record);
    const candidates = [...target, ...inserts].filter(existing =>
      existing.created_at === record.created_at && existing.created_by === record.created_by
    );
    if (candidates.some(existing => isDeepStrictEqual(comparable(existing, keys), record))) {
      duplicates++;
    } else if (candidates.length) {
      throw Error('Fiche Scalingo potentiellement modifiée ou en doublon pour la fiche Render n°' + row.id + '. Aucune insertion effectuée.');
    } else {
      inserts.push(record);
    }
  }
  return {inserts, duplicates, nameMatches:fallbackAccounts.size, unresolved:[...unresolvedAccounts.values()]};
}


export async function importRenderQualityErrors({db, body, fail}) {
  const {payload, confirmation} = body ?? {};
  if (payload?.format !== 'portailplus-render-quality-errors-v1' ||
      !Array.isArray(payload.errors) || !payload.errors.length || payload.errors.length > 500 ||
      !Array.isArray(payload.users) || payload.users.length > 500 ||
      payload.users.some(user => !user || !Number.isSafeInteger(user.id) || (user.email!==null && typeof user.email !== 'string')) ||
      payload.errors.some(row => !row || !Number.isSafeInteger(row.id) || typeof row.created_at !== 'string')) {
    throw fail(400, 'Le fichier du registre Render est invalide.');
  }
  if (new Set(payload.errors.map(row => row.id)).size !== payload.errors.length ||
      new Set(payload.users.map(user => user.id)).size !== payload.users.length) throw fail(400, 'Le fichier contient des identifiants en double.');
  const apply = confirmation !== undefined;
  const client = await db.connect();
  try {
    await client.query(apply ? 'BEGIN' : 'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    await client.query("SET LOCAL TIME ZONE 'UTC'");
    if (apply) {
      await client.query("SET LOCAL lock_timeout = '5s'");
      await client.query('LOCK TABLE public.users IN SHARE MODE');
      await client.query('LOCK TABLE public.quality_errors IN SHARE ROW EXCLUSIVE MODE');
    }
    const {rows: currentRows} = await client.query('SELECT to_jsonb(e) AS record FROM public.quality_errors e ORDER BY id');
    const {rows: people} = await client.query('SELECT id,email,name FROM public.users');
    let plan;
    try {
      plan = prepare(payload.errors, currentRows.map(row => row.record), payload.users, people);
    } catch (error) {
      throw fail(409, error.message);
    }
    const {inserts, duplicates, nameMatches, unresolved} = plan;
    const token = createHash('sha256').update(JSON.stringify([payload, inserts, duplicates])).digest('hex');
    const summary = {total:payload.errors.length, duplicates, pending:inserts.length, nameMatches, unresolved};
    if (!apply) {
      await client.query('ROLLBACK');
      return {...summary, confirmation:token};
    }
    if (confirmation !== token) throw fail(409, 'Le registre ou les correspondances ont changé. Relancez le contrôle.');
    for (const record of inserts) {
      const fieldList = columns.filter(key => Object.hasOwn(record, key)).join(', ');
      const {rows} = await client.query(
        'INSERT INTO public.quality_errors (' + fieldList + ') SELECT ' + fieldList +
        ' FROM jsonb_populate_record(NULL::public.quality_errors, $1::jsonb) RETURNING to_jsonb(quality_errors) AS record',
        [JSON.stringify(record)]
      );
      if (!isDeepStrictEqual(comparable(rows[0].record, Object.keys(record)), record)) {
        throw fail(409, 'Une fiche relue diffère de sa source. Import annulé.');
      }
    }
    await client.query('COMMIT');
    return {...summary, inserted:inserts.length};
  } catch (error) {
    await client.query('ROLLBACK');
    if (error.status) throw error;
    throw fail(409, 'Contrôle ou import impossible. Le registre n’a pas été modifié.');
  } finally { client.release(); }
}

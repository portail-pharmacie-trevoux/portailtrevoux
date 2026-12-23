import pg from 'pg';
import {validateQuickLinks} from '../portal-quick-links.mjs';

if (process.env.SCALINGO_RUNTIME_PROFILE === 'production') {
  if (process.env.SCALINGO_PRODUCTION_RUNTIME_APPROVED !== 'true' || process.env.SCALINGO_REQUIRE_DB_TLS !== 'true') {
    throw Error('SCALINGO_PRODUCTION_PROFILE_NOT_APPROVED');
  }
  const url = new URL(process.env.SCALINGO_POSTGRESQL_URL || process.env.DATABASE_URL || '');
  if (!['postgres:', 'postgresql:'].includes(url.protocol) || decodeURIComponent(url.pathname.slice(1)) !== 'portailplus_7495') {
    throw Error('SCALINGO_DATABASE_REQUIRED');
  }
  for (const key of ['sslmode', 'sslcert', 'sslkey', 'sslrootcert', 'ssl', 'options']) url.searchParams.delete(key);
  const source = [
    {
      "id": "render-shortcut-1",
      "name": "GMAIL",
      "url": "https://mail.google.com/mail/",
      "imageUrl": "https://encrypted-tbn0.gstatic.com/images?q=tbn:ANd9GcRUXfUL28oZ5EfH8SYzjwtutOTCD9iQrU8rszuNXKtawg&s=10"
    },
    {
      "id": "render-shortcut-2",
      "name": "DOCTOLIB PRO",
      "url": "https://pro.doctolib.fr/signin",
      "imageUrl": "https://encrypted-tbn0.gstatic.com/images?q=tbn:ANd9GcTbqz1MSWl_1sPPAmyJu0L12okdO23mfgSY6Q64n5lVUQ&s=10"
    },
    {
      "id": "render-shortcut-3",
      "name": "AMELIPRO",
      "url": "https://espacepro.ameli.fr/",
      "imageUrl": "https://www.ordre.pharmacien.fr/var/site/storage/images/1/2/5/3/543521-2-fre-FR/aa3c4f0ca884-amelipro.png"
    },
    {
      "id": "render-shortcut-4",
      "name": "DIGIPHARMACIE",
      "url": "https://app.digipharmacie.fr/",
      "imageUrl": "https://encrypted-tbn0.gstatic.com/images?q=tbn:ANd9GcSgDmvP7V_0QbH554lYcQrVhvtCL4znUlQDIQk2vVi-jA&s=10"
    },
    {
      "id": "render-shortcut-5",
      "name": "THERIAQUE",
      "url": "https://www.theriaque.org/apps/contenu/accueil.php",
      "imageUrl": "https://encrypted-tbn0.gstatic.com/images?q=tbn:ANd9GcQu_gqTea0tlpXAhB4JF8RbdGh0e5Mp1kHddvVFUmkkig&s=10"
    },
    {
      "id": "render-shortcut-6",
      "name": "OCP PHARMALIA",
      "url": "https://www.ocp-pharmalia.fr/ocp-pharmacien/",
      "imageUrl": "https://encrypted-tbn0.gstatic.com/images?q=tbn:ANd9GcTnSgjFwG0tdXTivx0OqrqxjJxyHDBJPgOEC03_pQ_zGg&s=10"
    },
    {
      "id": "render-shortcut-7",
      "name": "LE CRAT",
      "url": "https://lecrat.fr/",
      "imageUrl": "https://encrypted-tbn0.gstatic.com/images?q=tbn:ANd9GcScYuJpunRKWZzsXEErmvYeRWwcJCM5Tqb__1bRkmXITw&s=10"
    },
    {
      "id": "render-shortcut-8",
      "name": "ZEFID",
      "url": "https://mktg.zefid.fr/fr/login",
      "imageUrl": "https://encrypted-tbn0.gstatic.com/images?q=tbn:ANd9GcTNyy-P9_zRp67T0DL-VQ0imQv108t9EjFRGD8n2EoVOQ&s=10"
    },
    {
      "id": "render-shortcut-9",
      "name": "VALWIN",
      "url": "https://pharmacien.valwin.fr/pharmaccord20-trevoux/login",
      "imageUrl": "https://encrypted-tbn0.gstatic.com/images?q=tbn:ANd9GcRlN43NX-Y3fVnEr9SzjmFL9FfeSaKm_ZdUu23zZBJWKw&s=10"
    }
  ];
  const normalize = value => String(value||'').trim().normalize('NFC').toLowerCase();
  const marker = 'scalingo_render_quick_links_import_v1';
  const client = new pg.Client({connectionString:url.toString(), ssl:{rejectUnauthorized:true}, connectionTimeoutMillis:10000});
  try {
    await client.connect();
    await client.query('BEGIN');
    await client.query("SET LOCAL lock_timeout='5s'");
    const applied=await client.query('INSERT INTO settings (key,value) VALUES ($1,$2) ON CONFLICT DO NOTHING RETURNING key',[marker,'done']);
    if (!applied.rowCount) {
      await client.query('ROLLBACK');
    } else {
      await client.query('LOCK TABLE portal_quick_links IN SHARE ROW EXCLUSIVE MODE');
      const current=(await client.query('SELECT links,revision FROM portal_quick_links WHERE singleton=TRUE')).rows[0];
      const remaining=[...(current?.links||[])];
      const knownIds=new Set(remaining.map(link=>link.id));
      const ordered=source.map(link=>{
        const match=remaining.findIndex(existing=>normalize(existing.name)===normalize(link.name)||existing.url===link.url);
        if(match>=0)return remaining.splice(match,1)[0];
        let id=link.id;
        while(knownIds.has(id))id=id+'-bis';
        knownIds.add(id);
        return {...link,id};
      });
      const merged=validateQuickLinks({revision:current?.revision||0,links:[...ordered,...remaining]},(_status,message)=>Error(message));
      await client.query(`INSERT INTO portal_quick_links (singleton,links,revision)
        VALUES (TRUE,$1::jsonb,1) ON CONFLICT (singleton) DO UPDATE
        SET links=EXCLUDED.links,revision=portal_quick_links.revision+1,updated_at=now()`,[JSON.stringify(merged)]);
      await client.query('COMMIT');
      console.log('Render quick links available: '+ordered.length+'; additional shortcuts preserved: '+remaining.length+'.');
    }
  } catch (error) {
    await client.query('ROLLBACK').catch(()=>{});
    throw error;
  } finally { await client.end(); }
}

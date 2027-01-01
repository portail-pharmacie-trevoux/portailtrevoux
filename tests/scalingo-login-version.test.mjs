import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {scalingoHomepage} from '../scripts/scalingo-retired-calculations-preview.mjs';

test('La connexion Scalingo utilise la version courante du portail et conserve l’historique',async()=>{
 const original=await readFile(new URL('../public/index.html',import.meta.url),'utf8');
 const pkg=JSON.parse(await readFile(new URL('../package.json',import.meta.url),'utf8'));
 const home=scalingoHomepage({bento:true}),legacy=scalingoHomepage();
 const version=home.match(/data-portal-version="([^"]+)"/)[1],release=home.match(/data-portal-release="([^"]+)"/)[1];
 assert.equal(version,pkg.version.split('.').slice(0,2).join('.'));
 assert.ok(home.includes('<div class="login-version"><strong>Version '+version+' HDS</strong><p>'+release+'.</p>'));
 assert.match(home,/<div class="login-version-history"><strong>Historique des versions précédentes<\/strong><p><strong>Version 3\.0 Bento Chuck<\/strong>/);
 assert.match(home,/Version 2\.0 Bento/);
 assert.equal((home.match(/<div class="login-version">/g)||[]).length,1);
 assert.ok(original.includes('<div class="login-version"><strong>Version 3.0 Bento Chuck</strong>'));
 assert.ok(legacy.includes('<div class="login-version"><strong>Version 3.0 Bento Chuck</strong>'));
 for(const marker of ['id="login-form"','id="login-video"','id="login-email"','id="login-password"','id="login-error"'])assert.ok(home.includes(marker),marker);
});

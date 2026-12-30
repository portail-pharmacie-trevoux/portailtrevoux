import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {scalingoHomepage} from '../scripts/scalingo-retired-calculations-preview.mjs';

const read=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8');

test('Scalingo publishes the administration stylesheets and current script revision',()=>{
  const html=scalingoHomepage({bento:true});
  assert.ok(html.includes('/app.js?v=20261230-quality-directory'));
  assert.ok(html.includes('/styles.css?v=20261229-admin-unification-v2'));
  assert.ok(html.includes('/bento-menu.css?v=20261230-leave-flow'));
  assert.ok(html.includes('/chuck-assistant.css?v=3'));
});

test('Administration styles share one component and preserve grid positions, mobile and print',()=>{
  const css=read('public/bento-menu.css');
  assert.match(css,/#detail :is\(\.admin-menu > summary:not\(\[hidden\]\), \.admin-menu-trigger\)\s*\{/);
  assert.match(css,/min-height:44px/);
  assert.match(css,/\.admin-control-review,\.module-review-admin\)\{\s*grid-column:2;grid-row:1/);
  assert.match(css,/@media\(max-width:640px\)/);
  assert.match(css,/@media print\{#detail :is\(\.admin-control-slot,\.admin-menu-trigger\)\{display:none!important\}\}/);
});

test('Administration adapter is scoped to the detail view and leaves existing authorization conditions intact',()=>{
  const app=read('public/app.js');
  const helper=app.slice(0,app.indexOf('function mealIcon'));
  assert.doesNotThrow(()=>new Function(helper));
  assert.match(helper,/document\.querySelector\('#detail'\)/);
  assert.match(helper,/menu\.matches\('\.quick-links-admin'\)/);
  assert.match(helper,/dialog\.append\(header,menu\)/);
  assert.doesNotMatch(helper,/api\(|fetch\(|session\.user|role\s*=/);
  assert.match(app,/if\(isAdmin&&session\.features\?\.menuOnly\)/);
});

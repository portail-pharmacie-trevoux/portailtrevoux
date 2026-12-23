web: node scripts/start-scalingo.mjs
postdeploy: node scripts/scalingo-merchandising-remuneration.mjs && node scripts/scalingo-import-render-automations.mjs && node scripts/scalingo-remove-dispensing-test.mjs && node scripts/scalingo-import-render-quick-links.mjs && node scripts/scalingo-prepare-temperature-production.mjs

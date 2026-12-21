const base = '/api/review/merchandising/';
const families = {TG:'Têtes de gondole', IC:'Intercomptoirs', BS:'Bacs soldeurs', SA:'Zones saisonnières', EV:'Événement', DS:'Déstockage'};

function make(tag, label, className) {
  const node = document.createElement(tag);
  node.textContent = label;
  node.className = className;
  return node;
}

export async function mountMerchandisingReview(panels, select) {
  const [plan, zone, operation, impact] = panels;
  const field = (entry, name) => entry.panel.querySelector('[data-field="'+name+'"]');
  const month = field(plan, 'Mois');
  const family = field(plan, 'Famille');
  month.value = new Intl.DateTimeFormat('sv-SE', {timeZone:'Europe/Paris', year:'numeric', month:'2-digit'}).format(new Date());
  family.value = 'Toutes';
  const status = make('p', 'Chargement du plan…', 'status-line');
  status.setAttribute('role', 'status');
  plan.panel.append(status);
  const response = await fetch(base+'zones');
  if (!response.ok) throw Error('Plan indisponible');
  const zones = await response.json();
  const canvas = make('div', '', 'merch-review-plan');
  const map = make('section', '', 'merch-proposals-map');
  map.append(make('h4', 'Emplacements', ''));
  canvas.className = 'merch-plan';
  const image = make('img', '', '');
  image.alt = 'Plan de l’officine';
  image.src = base+'plan';
  image.onerror = () => { status.textContent = 'L’image du plan est indisponible. Les repères restent accessibles dans la liste.'; };
  canvas.append(image);
  map.append(canvas);
  const list = make('section', '', 'merch-proposals-board');
  list.setAttribute('aria-label', 'Liste des zones');
  const exportLink = make('a', 'Télécharger le modèle Excel vide', 'btn');
  const toolbar = make('div', '', 'merch-month-navigation');
  const promotionsTitle = make('h3', '', '');
  month.setAttribute('aria-label', 'Mois des promotions');
  const changeMonth = delta => {
    if (!month.value) return;
    const date = new Date(month.value+'-01T12:00:00Z');
    date.setUTCMonth(date.getUTCMonth()+delta);
    month.value = date.toISOString().slice(0,7);
    updateMonth();
  };
  for (const [label, delta] of [['←', -1], ['→', 1]]) {
    const button = make('button', label, 'btn');
    button.type = 'button';
    button.setAttribute('aria-label', delta < 0 ? 'Mois précédent' : 'Mois suivant');
    button.onclick = () => changeMonth(delta);
    toolbar.append(button);
    if (delta < 0) toolbar.append(month);
  }
  toolbar.append(exportLink);
  const familyLabel = family.closest('label');
  family.closest('form').remove();
  const workspace = make('div', '', 'merch-proposals-workspace');
  workspace.append(map, familyLabel, list);
  const title = plan.panel.querySelector('h3');
  title.textContent = 'Organisation de l’espace de vente';
  title.after(toolbar, promotionsTitle);
  plan.panel.append(workspace);
  const groups = new Map(Object.entries(families).map(([category, title]) => {
    const section = make('section', '', 'merch-proposal-category');
    const entries = make('div', '', 'module-review-nav');
    section.append(make('h4', title, ''), entries);
    list.append(section);
    return [category, {section, entries}];
  }));
  const chooseZone = item => {
    const reference = field(zone, 'Repère');
    reference.value = item.code;
    reference.readOnly = true;
    field(zone, 'Nom').value = '';
    field(zone, 'Consignes').value = item.consignes;
    field(operation, 'Zone').value = item.code;
    field(operation, 'Catégorie').value = item.category;
    field(impact, 'Zone').value = item.code;
    select(zone);
    field(zone, 'Nom').focus();
  };
  const controls = zones.map(item => {
    const buttons = ['merch-marker merch-marker-'+item.category.toLowerCase(),'btn'].map(className => {
      const button = make('button', item.code, className);
      button.type = 'button';
      button.title = families[item.category]+' · '+item.code;
      button.setAttribute('aria-label', button.title);
      button.onclick = () => chooseZone(item);
      return button;
    });
    const [marker, entry] = buttons;
    marker.style.left = item.x+'%';
    marker.style.top = item.y+'%';
    canvas.append(marker);
    groups.get(item.category)?.entries.append(entry);
    return {item, buttons};
  });
  function filter() {
    for (const [category, {section}] of groups) {
      section.hidden = family.value !== 'Toutes' && family.value !== category;
    }
    for (const {item, buttons} of controls) {
      const visible = !family.value || family.value === 'Toutes' || item.category === family.value;
      for (const button of buttons) button.hidden = !visible;
    }
  }
  function updateMonth() {
    exportLink.hidden = !month.value;
    exportLink.href = base+'template.xlsx?month='+encodeURIComponent(month.value);
    for (const entry of [operation, impact]) field(entry, 'Mois').value = month.value;
    const date = month.value && new Date(month.value+'-15T12:00:00Z');
    promotionsTitle.textContent = date ? 'Promotions — '+new Intl.DateTimeFormat('fr-FR', {month:'long',year:'numeric',timeZone:'Europe/Paris'}).format(date) : 'Promotions';
    status.textContent = month.value ? 'Les affectations de promotions sont indisponibles dans cet aperçu.' : 'Choisissez un mois.';
  }
  family.onchange = filter;
  month.onchange = updateMonth;
  updateMonth();
}

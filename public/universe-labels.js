// Stable permission identifiers on the server; display names match the Bento tiles.
export const universeLabels=Object.freeze({
 'Emplois du temps':'Emploi du temps','Actualités':'Messagerie',
 "Outils d'aide à la démarche qualité":'Démarche qualité',
 "Outils d'aide au merchandising":'Merchandising',
 'Formations':'Documents de référence',"Outils d'aide aux commandes":'Commandes',
 'Procédures':'Démarche qualité — Procédures', 'STOCKS EN TENSION':'PRODUITS EN TENSION'
});
export const universeLabel=key=>universeLabels[key]||key;

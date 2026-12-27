export const replyTitlePrefix='[Réponse attendue]';
export function replyTitle(title,required){
 const clean=String(title||'').trim();
 if(!required)return clean||null;
 return clean.startsWith(replyTitlePrefix)?clean:replyTitlePrefix+(clean?' '+clean:'');
}
export function ordinaryReplyTitle(title){return String(title||'').trim().replace(/^\[Réponse attendue\]\s*/,'');}
export const dailyQuotes=[
 'Chuck Nourrice ne compte pas les minutes. Ce sont elles qui l’attendent.',
 'Chuck Nourrice a compté jusqu’à l’infini. Deux fois, avant sa pause.',
 'Chuck Nourrice ne cherche jamais ses clés : la serrure se rend toute seule.',
 'Chuck Nourrice a mis le silence en mode avion.',
 'Quand Chuck Nourrice aborde un problème, le problème change de trottoir.',
 'Chuck Nourrice ne prend pas de rendez-vous : le calendrier lui demande la permission.',
 'Chuck Nourrice n’a pas besoin de mettre son téléphone en charge. Il le motive.',
 'Chuck Nourrice ne perd jamais le fil : le fil lui demande le chemin.',
 'Chuck Nourrice a un agenda tellement organisé que demain est déjà en retard.',
 'Chuck Nourrice a divisé par zéro. La calculatrice l’a remercié.',
 'Chuck Nourrice n’a pas d’angle mort. Les angles se retournent pour le voir.',
 'Chuck Nourrice ne remet rien à demain. Demain remet tout à Chuck.',
 'Chuck Nourrice ne ferme pas ses onglets : ils se rangent par ordre alphabétique.',
 'Quand Chuck Nourrice éternue, la poussière prend un jour de congé.',
 'Chuck Nourrice ne bloque pas son ordinateur. Il le convainc de coopérer.',
 'Chuck Nourrice a réussi à finir une liste avant de l’avoir commencée.',
 'Chuck Nourrice n’a pas de mot de passe oublié : le mot de passe se souvient de lui.',
 'Chuck Nourrice ne tourne pas en rond : le rond tourne autour de lui.',
 'Chuck Nourrice n’ouvre pas la porte. La porte lui ouvre la voie.',
 'Chuck Nourrice a fait une sieste de cinq minutes. Le temps s’est reposé aussi.',
 'Chuck Nourrice ne fait pas de brouillon : la version finale se présente directement.',
 'Chuck Nourrice n’a jamais fait la queue. La queue l’a attendu.',
 'Chuck Nourrice ne cherche pas le nord. Le nord lui envoie sa position.',
 'Quand Chuck Nourrice dit « à tout de suite », le futur prend de l’avance.',
 'Chuck Nourrice ne perd pas de temps. Le temps lui rend la monnaie.',
 'Chuck Nourrice a demandé au Wi-Fi de se reconnecter. Depuis, il ne se déconnecte plus.',
 'Chuck Nourrice ne tourne pas les pages. Le livre passe au chapitre suivant.',
 'Chuck Nourrice a appris au réveil à se réveiller tout seul.',
 'Chuck Nourrice n’a jamais besoin de zoomer : les petits caractères grandissent.',
 'Chuck Nourrice ne lit pas les notices. Les notices viennent lui demander conseil.',
 'Chuck Nourrice ne fait pas de raccourcis : le chemin se raccourcit.',
 'Chuck Nourrice ne clique pas deux fois : la deuxième fois est déjà faite.',
 'Chuck Nourrice ne prend pas de notes. Les idées se classent toutes seules.',
 'Chuck Nourrice a demandé un café sans attendre. L’eau a bouilli hier.',
 'Chuck Nourrice ne manque jamais de place : la table fait une rallonge.',
 'Chuck Nourrice peut faire tenir un mois de janvier dans une demi-journée.',
 'Chuck Nourrice ne trouve pas les solutions : elles le retrouvent.',
 'Chuck Nourrice ne dit pas « je vais vérifier ». La vérification lui confirme tout.',
 'Chuck Nourrice a ouvert la fenêtre. Le vent a frappé avant d’entrer.',
 'Chuck Nourrice ne se trompe pas de rayon. Le rayon change de place.'
];
export function parisDate(now=new Date()){
 return new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Paris',year:'numeric',month:'2-digit',day:'2-digit'}).format(now);
}
export function quoteForDate(day){
 const n=Math.floor(Date.parse(day+'T00:00:00Z')/86400000);
 return dailyQuotes[((n%dailyQuotes.length)+dailyQuotes.length)%dailyQuotes.length];
}

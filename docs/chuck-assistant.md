# Chuck Nourrice — Portail+ Scalingo

Assistant local réservé aux sessions authentifiées. L'icône flottante n'est pas
une tuile Bento. Le panneau se ferme et ses réponses sont effacées à la
déconnexion. Le compteur évite le double comptage d'un message non lu qui attend
également une réponse. Une question envoyée au serveur n'est pas conservée.

- Rappels : messages reçus non lus, réponses explicitement attendues et tâches
  personnelles non terminées, échues ou dans les sept prochains jours.
- Dans la messagerie, « Réponse attendue » ajoute un préfixe au titre. Le filtre
  du même nom liste les messages encore valides auxquels le destinataire n'a
  pas répondu en utilisant « Répondre ». Aucun ancien message n'est classé
  automatiquement. Pas de sondage tant qu'il n'existe pas dans cette version.
- Consultation guidée : horaires publiés personnels, procédures et références
  (métadonnées), laboratoires, contacts utiles selon le droit de consultation, même si la vue du module est encore en préparation. Le panneau indique les limites et ouvre les sources autorisées.
- Administrateurs : couverture comptoir des quatre semaines à venir à partir
  des plannings publiés, cibles saisies dans le panneau. Le calcul ignore les
  formations, absences et réunions, n'infère pas d'heure d'ouverture et ne
  décide pas à la place du titulaire. Indicateurs économiques : lien vers le
  module existant (pas de montant inventé).
- Citation humoristique différente chaque jour, selon le jour civil à Paris.
- Aucun accès aux commandes, fiches collaborateurs, dossiers RH, documents
  médicaux, corps des messages ou pièces jointes. Aucun appel externe, aucune
  donnée transférée, aucun historique de conversation partagé, aucune
  mutation par le panneau. L'API du portail applique ses droits et la CSRF.
  Pour le calcul admin, seuls les créneaux publiés, affectations comptoir et la
  qualification nécessaire sont lus ; les noms, motifs d'absence et commentaires
  ne sont pas retournés.
- Dialogue libre via un modèle IA : non raccordé. Ne pas relier la conversation
  personnelle de Nicolas à l'équipe. Toute future intégration devra utiliser
  une source autorisée, une autorisation d'usage et un contrôle de données
  sensibles distincts. Aucune clé API n'est nécessaire pour cette V1 locale.
- Aucun changement de schéma ni import de données. Le marquage utilise le
  champ titre existant. Fonction activée uniquement dans le profil Scalingo.

Tests ciblés : `node --test tests/chuck-assistant.test.mjs tests/news-title.test.mjs tests/news-replies.test.mjs tests/news-threads.test.mjs`.

## Assistance locale élargie

Les questions de dépannage sont reconnues par thème (imprimantes, réseau,
logiciel, TPE, robot, téléphonie, maintenance). Chuck rapproche uniquement les
fiches actives de Contacts utiles et les titres de procédures selon les droits
du compte. Les coordonnées sont lues dans la base de Portail+ ; aucun numéro
n’est inventé. Un contact informatique général est explicitement distingué d’un
spécialiste. Les conseils de dépannage sont prédéfinis et génériques. Le sujet
du dernier échange est conservé dans le panneau ouvert, pas dans la base.

Aucun appel à un modèle externe ni API payante.

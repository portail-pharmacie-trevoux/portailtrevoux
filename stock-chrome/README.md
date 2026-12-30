# Portail+ — extension Chrome de veille des produits en tension

## Installation (poste dédié)

1. Déployer la version correspondante de Portail+ HDS sur Scalingo.
2. Dans **Produits en tension → Administration**, enregistrer les adresses professionnelles et les adresses de recherche. Remplacer le code CIP par `{ean}`. Les modèles de chemin autorisés sont :
   - OCP : `/ocp-pharmacien/resultat-recherche/Produits/0/{ean}` (le paramètre facultatif `?customVarsSiteSrc=2` est également autorisé) ;
   - CERP : `/ART415?rech={ean}`, sur le domaine de consultation Astera utilisé après la recherche Agora.
   Les adresses précises sont configurées uniquement dans Portail+, pas dans le dépôt. La session authentifiée se fait dans Chrome ; aucun mot de passe n'est requis par l'extension.
3. Choisir la règle de surveillance (par défaut : jours ouvrés, 7 h–17 h, même si le tableau de bord est fermé). Associer le poste pour obtenir une clé personnelle révocable.
4. **Windows :** utiliser un poste qui reste éveillé et dont une session Windows reste connectée, même verrouillée. Exécuter une seule fois `Installer_demarrage_Windows.cmd` depuis le dossier décompressé (après vérification par l'administrateur). Il crée un profil Chrome indépendant dans le dossier utilisateur local, copie l'extension dans un dossier stable et inscrit une tâche Windows interactive, limitée au compte actuel. Toutes les cinq minutes, entre 7 h et 17 h en semaine, elle relance Chrome si ce profil n'est plus ouvert. Elle ne modifie aucun réglage de sécurité, ne stocke aucun mot de passe Windows et ne démarre pas si personne n'est connecté. Si la tâche ne peut pas être créée, ne pas considérer la veille automatique comme active.
5. Le profil dédié ouvre `chrome://extensions`. Activer le mode développeur, puis **Charger l'extension non empaquetée** et sélectionner le dossier `%LOCALAPPDATA%\PortailPlusVeille\Extension` contenant `manifest.json`. Le code est fourni par Portail+ ; vérifier sa provenance. Ne pas installer sur un poste non autorisé. Si le démarrage automatique n'est pas souhaité, l'extension peut également être chargée manuellement dans un profil Chrome dédié.
6. Cliquer sur l'icône de Portail+. Saisir l'adresse HTTPS canonique du portail (sans redirection) et la clé. Autoriser les domaines précis affichés par Chrome, puis ouvrir les deux onglets grossistes et s'identifier sur les sites eux-mêmes. Effectuer toute double authentification demandée directement par le grossiste.
7. Cocher « Activer les contrôles sur ce poste ». Vérifier le retour des statuts réels dans Portail+ sur les deux références surveillées avant de considérer la veille opérationnelle.

## Fonctionnement / limites

- Toutes les dix minutes (créneaux contrôlés par Scalingo, heure de Paris si une plage horaire est choisie).
- Chrome doit rester **en cours d'exécution** et le poste éveillé. Le démarrage Windows optionnel le relance dans une session utilisateur connectée, au maximum quelques minutes après sa fermeture. Il ne fonctionne pas PC éteint, en veille prolongée ou session Windows fermée. Pour désactiver les relances, exécuter `Arreter_demarrage_Windows.cmd` et désactiver la veille dans l'extension. Le tableau de bord peut être fermé dans le mode « Chrome ouvert ». Dans les modes « onglet ouvert », le tableau de bord Portail+ doit rester ouvert. Une conversation ChatGPT n'est pas nécessaire.
- Les onglets de consultation sont dédiés ; ne pas les réutiliser pour passer des commandes. Si un onglet est bloqué ou hors du domaine de recherche, le fermer puis rouvrir le grossiste depuis le tableau de bord.
- Les sessions Chrome locales restent sous le contrôle du professionnel. En cas de renouvellement de session/OTP, reconnecter le grossiste dans l'onglet dédié. Le code n'automatise ni mot de passe, ni MFA, ni CAPTCHA ; il ne collecte pas de cookies ou de page brute. Il n'effectue ni achat ni ajout panier. Il s'arrête sur tout résultat non reconnu.
- L'extension utilise une clé limitée au module et stockée dans le profil Chrome local, pas dans GitHub. Elle ne reçoit que les URL et les CIP, jamais les identifiants grossistes, les dossiers patients ou l'annuaire. Révoquer la clé depuis Portail+ si le poste change.
- Les résultats et les horaires sont horodatés. Les erreurs de connexion ne sont pas assimilées à une rupture et ne déclenchent pas de message. Un retour confirmé est notifié selon la programmation de messagerie.
- Tant que l'extension n'est pas installée, associée et testée réellement, aucune disponibilité automatique n'est prétendue confirmée. Respecter les conditions d'utilisation des deux grossistes ; si une consultation automatisée est refusée par un site, ne pas contourner ses protections.

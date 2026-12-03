# Dépôts créateurs : builds HTML5 uniquement

## Format de publication

Exporter le build HTML5, rassembler HTML, JavaScript, CSS et ressources dans un dossier autonome, puis placer `chibasko.json` à sa racine. Le manifeste doit contenir l’identifiant réel attribué au jeu, sa version, ses points d’entrée et les champs du schéma accepté. Archiver le contenu du build sans dossier parent intermédiaire.

Le choix d’intégration est conservé : `classic` pour un build autonome sans SDK, `sdk` pour le dialogue Chibasko Games. Le SDK convient aussi au solo. Ni sa présence ni une capacité déclarée ne donnent automatiquement accès à un service. L’assistant de manifeste et les limites ZIP existants restent la référence.

Depuis l’Espace développeur, vérifier l’adresse professionnelle du profil, créer ou reprendre le jeu, sélectionner son ZIP et terminer la soumission. Les corrections conservent le gameId et les anciens builds. La prévalidation locale ne remplace ni la validation technique serveur ni la revue administrative manuelle.

## Fermeture du dépôt URL

- `/publier-un-jeu` n’a plus de sélecteur d’hébergement, de champ URL de jeu ni de formulaire de nouvelle révision externe.
- `/api/developer/submissions/external` conserve GET pour l’historique ; les écritures authentifiées renvoient HTTP 410, `zip_required`, avec une explication ZIP. L’authentification et le contrôle d’origine restent applicables.
- Les créations, soumissions, brouillons et créations d’upload rejettent aussi les marqueurs d’un ancien payload URL. Les liens de présentation `website` ne sont pas des URL de lancement et restent acceptés par leur contrat existant.
- `distribution_submit_external` ne crée plus de révision. Un trigger interdit également les INSERT directs dans `game_external_revisions`. Les rôles navigateur restent sans droit d’écriture sur les tables de soumission.
- Les révisions existantes, décisions, prévisualisations et lancements publics sont conservés. Une ancienne révision ne peut toujours pas être réécrite.

`ExternalSubmissions.tsx` est remplacé par `ExternalSubmissionHistory.tsx`, limité à la lecture. Son formulaire de resoumission et ses états d’envoi sont supprimés. Les branches URL de `NewGamePublication`, `NewGameDraftEditor` et de la route serveur sont retirées. La route historique est volontairement conservée comme réponse explicite aux anciennes interfaces.

Les validateurs d’URL, schémas de révision, lecteurs et actions de revue nécessaires aux anciens dossiers et au catalogue restent présents. L’ajout et la modification manuels d’un jeu externe par un administrateur passent toujours par `admin_save_game`. Les jeux GameMonetize et les URL déjà publiées ne changent pas de source. Cette fermeture ne convertit pas un jeu externe publié en build R2.

## Migration et déploiement

1. Examiner et appliquer uniquement `20261203000100_creator_zip_only.sql`, après les migrations existantes. Elle ne modifie aucune ligne historique et ne déclenche aucun e-mail.
2. Exécuter `docs/sql/creator-zip-only-postflight.sql` en lecture seule. La fonction de dépôt doit être fermée, le trigger actif et les droits navigateur absents.
3. Déployer le portail par son pipeline habituel, sans changer flags, secrets, Gateway, crons ou maintenance. Une ancienne interface présente entre la migration et ce déploiement reçoit une erreur explicite plutôt qu’un dépôt accepté.
4. Vérifier création et mise à jour ZIP, modes classic et sdk, lecture d’un ancien dossier URL, puis ajout/édition admin d’un jeu externe et lancement d’un jeu externe existant.

Les documents du dépôt SDK sont destinés à sa prochaine publication ; ne pas remplacer ni republier un numéro npm déjà distribué. Aucun changement de code SDK n’est nécessaire.

Un retour au portail précédent n’autorise pas de nouveau les URL : la fermeture SQL doit rester en place. Ne pas rétablir les anciennes fonctions pour corriger uniquement une anomalie d’interface.

## Qualification locale

`node tests/production-schema-reference.mjs --focus-creator-zip` utilise PostgreSQL jetable, avec les anciens dossiers préparés avant la migration. Les contrats historiques URL sont vérifiés avant fermeture ; après fermeture, les tests vérifient le refus des écritures, l’historique, les droits, la prévisualisation, la revue d’une ancienne révision, son lancement et l’ajout/modification manuels du catalogue. Aucune connexion de production n’est utilisée.

Les tests API et navigateur couvrent les deux parcours ZIP, les anciennes interfaces URL, les corrections et l’affichage historique. Les FAQ éditoriales stockées en production doivent être relues depuis l’administration : leur contenu distant n’est pas modifié par ce lot.

Qualification du 3 décembre 2026 : 26 tests API/ZIP/lecteur externe, 15 tests d’interface/documentation et 25 tests navigateur réussis, sans test ignoré dans ces suites. Les contrôles ciblés du catalogue et du ZIP sont également réussis. La migration et les contrats de schéma passent sur PostgreSQL jetable. TypeScript, ESLint ciblé, vérification des diffs et build Cloudflare Linux avec démarrage isolé OpenNext passent. Le dépôt SDK conserve son code et passe ses 44 tests, son build et son contrôle TypeScript après mise à jour documentaire.

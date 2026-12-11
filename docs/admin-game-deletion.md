# Suppression administrative d'un jeu

Le bouton Supprimer du catalogue appelle la transaction `admin_delete_game`. Il
ne supprime plus directement la ligne `games`, ce qui bloquait les anciens
dossiers créateur et les révisions URL.

## Confirmation

La confirmation affiche le titre, le slug et l'identifiant du jeu. L'administrateur
doit saisir `SUPPRIMER`. Une annulation n'envoie aucune requête. Les doubles clics
sont bloqués pendant l'opération et la ligne reste affichée jusqu'à la confirmation
du serveur. Une erreur conserve la fiche ; un succès actualise les jeux et catégories.

La transaction compare le titre, le slug, la visibilité et les sources validées
avec l'état présenté lors de la confirmation. Un changement concurrent impose
un rechargement. Deux suppressions du même jeu ne suppriment qu'une seule fiche.

## Périmètre

La suppression définitive est disponible pour les jeux non publiés dépourvus de
build, d'upload, de version validée et d'historique de publication. Elle nettoie :

- Les dossiers et révisions URL du jeu, avec leurs décisions et notifications.
- Le brouillon, l'enregistrement créateur et les rattachements.
- Les associations de catégories, favoris, réactions, avis et historique de jeu.
- Les paramètres multijoueurs simples et délais de partage propres à ce jeu.
- La fiche du jeu elle-même.

Les comptes, profils développeur, catégories et autres jeux sont conservés.
Une référence protégée, par exemple un dossier de modération ou une session,
interrompt toute la transaction. Aucun CASCADE ou SET NULL hors du périmètre
contrôlé n'est accepté. Les déclencheurs DELETE inconnus provoquent aussi un refus.

Une notification avec un lease actif empêche la suppression jusqu'à la fin de son
traitement. Supprimer son historique ne rappelle pas un e-mail déjà envoyé.
Aucun nouvel e-mail n'est déclenché par cette action.

Pour les jeux publiés ou possédant un historique de publication, utiliser les
actions de visibilité, de retrait et d'archivage. La suppression des builds R2
requiert un cycle de nettoyage des fichiers distinct ; cette fonction ne le
contourne pas. Les images et fichiers stockés restent conservés, afin de ne pas
supprimer une ressource partagée avec une autre fiche.

## Autorisations et concurrence

La route vérifie la session, l'appartenance administrateur et l'origine de la
requête avant l'accès serveur. Elle valide l'UUID et le corps JSON de confirmation.

La RPC est `SECURITY DEFINER`, propriétaire `postgres`, avec `search_path=''`.
Seul `service_role` peut l'exécuter, et la fonction vérifie également le rôle
administrateur de l'acteur. Son plan de tables et de filtres est fixe. Aucun droit
global DELETE n'est ajouté aux rôles applicatifs ou au rôle serveur.

Les tables du plan sont verrouillées temporairement pour stabiliser les
dépendances et empêcher une migration concurrente d'ajouter un effet de cascade.
Ces verrous peuvent faire attendre brièvement d'autres écritures ; une attente
supérieure à cinq secondes annule l'opération. Aucun verrou n'est conservé après
la transaction. Les contraintes restent actives.

## Mise en production

1. Appliquer manuellement, après revue et sauvegarde habituelles,
   `supabase/migrations/20261212000100_admin_game_deletion.sql`.
   Elle nécessite les migrations précédentes du catalogue et des notifications.
   Elle ajoute uniquement une fonction, sans supprimer ni modifier de données.
2. Vérifier la fonction et ses permissions :

```sql
select p.prosecdef as security_definer,p.proconfig,
       pg_get_userbyid(p.proowner) as owner,r.rolname,
       has_function_privilege(r.oid,p.oid,'EXECUTE') as execute
from pg_proc p cross join pg_roles r
where p.oid='public.admin_delete_game(uuid,uuid,jsonb,text)'::regprocedure
  and r.rolname in ('anon','authenticated','service_role');
```

Résultat attendu : `security_definer=true`, propriétaire `postgres`, chemin de
recherche vide, délai de verrouillage de cinq secondes. EXECUTE doit être refusé
à `anon` et `authenticated`, accordé uniquement à `service_role`.

3. Déployer le portail selon son pipeline habituel. Aucun changement de secret,
   flag, Worker de maintenance ou Gateway n'est nécessaire.
4. Réaliser les essais manuels de confirmation, annulation et refus protégé.
   Aucun jeu réel ne doit être créé pour les tests automatisés.

L'ancien portail reste compatible avec la migration additive, mais son ancienne
suppression directe conserve son blocage sur les dépendances. Ne pas supprimer
la fonction tant que le nouveau portail l'utilise.

## Qualification locale

```powershell
node tests/production-schema-reference.mjs --focus-admin-game-deletion
node --import ./tests/admin-register.mjs --test tests/admin-security.test.mjs
node --import ./tests/admin-ui-register.mjs --test tests/admin-ui.test.mjs
npx tsc --noEmit
```

Le test SQL crée uniquement des fixtures sur PostgreSQL jetable, comprenant des
jeux publiés homonymes et des révisions URL antérieures à la fermeture de ce mode
de dépôt. Il vérifie la conservation des comptes et autres jeux, les leases,
les refus atomiques et la concurrence. Aucun e-mail réel n'est envoyé.

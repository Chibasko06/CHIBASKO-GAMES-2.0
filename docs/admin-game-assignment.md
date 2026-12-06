# Attribution des jeux dans le catalogue

Le champ `developer_name` contient le crédit affiché sur la fiche publique. Il
reste indépendant du compte propriétaire. Le rattachement utilise la relation
existante `game_developer_members`, avec le rôle `owner`.

La recherche administrative porte sur les pseudos, noms affichés et studios des
comptes existants. Elle ne lit pas les adresses de connexion et ne crée aucun
compte ni profil développeur. Un compte sans fiche professionnelle peut être
rattaché ; les exigences de profil et de vérification avant dépôt restent les
mêmes que pour les autres créateurs.

## Sauvegarde et accès

- Une sauvegarde sans changement explicite conserve tous les propriétaires.
- Un changement remplace les propriétaires par le compte sélectionné. Les
  collaborateurs `editor` sont conservés.
- « Aucun compte rattaché » retire les propriétaires. Le jeu reste dans
  l'administration avec la mention « Sans propriétaire », sans changer sa
  visibilité publique ni son crédit. Des collaborateurs peuvent encore y accéder.
- La sauvegarde des informations et du rattachement est transactionnelle. Le jeu
  est verrouillé et la liste des propriétaires doit correspondre à celle chargée
  par le formulaire ; un conflit demande de recharger avant de recommencer.
- L'Espace développeur réutilise ses contrôles d'appartenance existants. Le
  rattachement ne réécrit ni les auteurs historiques, ni les soumissions,
  décisions, contacts ou notifications déjà enregistrés.

Les trois nouvelles RPC sont `SECURITY INVOKER`, réservées à `service_role`, et
contrôlent également l'identité administrative transmise par la route serveur.
Le navigateur utilise les routes administratives authentifiées, jamais la clé
serveur. Les créateurs ne gagnent aucun droit d'édition d'URL de lancement.

## Sources et dates

La configuration d'une version active ou d'une révision externe examinée reste
verrouillée, côté interface, route serveur et transaction. Pour les sources
externes modifiables par l'administration, une nouvelle URL doit être HTTPS et
passer le validateur public existant. Aucun appel réseau vers le jeu n'est ajouté.
Une URL historique inchangée reste préservée.

Les champs Provider et Source page URL ne sont plus affichés. Leurs colonnes
historiques sont conservées et leur omission du formulaire ne les efface pas.

Le sélecteur de date enregistre `YYYY-MM-DD`. Les dates historiques ISO ou
`DD/MM/YYYY` valides sont reconnues. Les autres valeurs sont affichées avec un
avertissement et restent conservées tant qu'elles ne sont pas remplacées ou
explicitement effacées. La fiche publique affiche les dates reconnues en français.

## Mise en production

1. Après sauvegarde et revue habituelles, exécuter uniquement
   `supabase/migrations/20261206000100_admin_game_assignment.sql` dans SQL Editor.
   Ses prérequis sont les migrations déjà appliquées du catalogue et de l'Espace
   développeur. Elle ajoute trois fonctions, sans réattribution ni mise à jour des
   jeux ou comptes existants.
2. Vérifier leurs privilèges avec la requête ci-dessous : `anon` et
   `authenticated` doivent avoir `execute = false`, `service_role = true` ;
   `security_definer` doit être `false`.
3. Déployer ensuite le portail selon son pipeline habituel. Aucun changement de
   Worker Gateway, de secret, de binding ou de flag n'est nécessaire.
4. Réaliser les essais manuels du formulaire, du rattachement et de l'Espace
   développeur. Les anciennes attributions ne doivent changer qu'après une
   modification explicite confirmée par sauvegarde.

```sql
select p.proname, p.prosecdef as security_definer, r.rolname,
       has_function_privilege(r.oid,p.oid,'EXECUTE') as execute
from pg_proc p
join pg_namespace n on n.oid=p.pronamespace
cross join pg_roles r
where n.nspname='public'
  and p.proname in ('admin_game_owners','admin_developer_accounts',
                   'admin_save_game_assignment')
  and r.rolname in ('anon','authenticated','service_role')
order by p.proname,r.rolname;
```

Le retour à l'ancien portail reste compatible avec ces fonctions additives. Les
attributions explicitement changées sont de vraies données métier et ne sont pas
annulées par un retour de version du portail.

## Vérifications locales ciblées

```powershell
node --import ./tests/register.mjs --test tests/game-catalogue.test.mjs tests/admin-game-assignment.test.mjs
node --import ./tests/admin-register.mjs --test tests/admin-security.test.mjs
node --import ./tests/admin-ui-register.mjs --test tests/admin-ui.test.mjs
node tests/production-schema-reference.mjs --focus-admin-game-assignment
npx tsc --noEmit
```

Le test SQL utilise uniquement un cluster PostgreSQL jetable. Les comptes et
jeux de ses fixtures n'existent pas en production. La référence de schéma est
mise à jour avec cette migration pour les préflights ultérieurs.

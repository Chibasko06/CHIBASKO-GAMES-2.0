# Attribution des jeux dans le catalogue

Le champ `developer_name` contient le crédit affiché sur la fiche publique. Il
reste indépendant du compte propriétaire. Le rattachement utilise la relation
existante `game_developer_members`, avec le rôle `owner`.

La recherche administrative porte sur les pseudos, noms affichés et studios des
comptes existants. Elle ne lit pas les adresses de connexion et ne crée aucun
compte ni profil développeur. Seuls les comptes avec une fiche développeur et
une adresse professionnelle vérifiée peuvent être nouvellement rattachés. La
preuve est `developer_contacts.email_verified_at`, indépendante de Supabase Auth.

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

Les RPC administratives sont `SECURITY INVOKER`, réservées à `service_role`, et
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

## Confirmation de publication manuelle

Le circuit précédent annonçait la publication d'une soumission, mais ne trouvait
aucun dossier pour un jeu ajouté manuellement. La sauvegarde administrative met
désormais une confirmation dans `game_submission_notifications` lors du premier
passage à la visibilité publique, après enregistrement du propriétaire dans la
même transaction. Une création directement visible suit la même règle.

Le titre et le slug public sont conservés dans l'événement. Le modèle Developers
contient le lien `/games/{slug}`, sans inventer une version ou une soumission.
Le destinataire est l'adresse professionnelle vérifiée du propriétaire au moment
de la publication. Les rares propriétés historiques multiples sont conservées ;
le premier propriétaire vérifié par ordre d'identifiant reçoit l'unique message.

Un index unique par jeu et le repère `games.manual_publication_at` empêchent un
second événement lors d'une modification, d'un rattachement tardif ou d'une remise
en ligne. Une première publication sans propriétaire vérifié reste sans mail.
Les jeux déjà visibles lors de la migration sont marqués sans envoi rétroactif.
Pour un ancien jeu masqué dont les publications passées ne sont pas journalisées,
le premier passage à la visibilité publique après cette migration est le premier
événement observable ; sa première publication historique ne peut être reconstituée.

La maintenance conserve ses limites, ses leases, ses huit tentatives bornées à
23 heures et sa clé Resend `submission-review/{id}`. Le contenu préparé reste
figé pour les reprises. Une modification ultérieure d'adresse place le message
en attente de traitement humain, comme les autres notifications développeur.
La transaction annulée ne laisse aucun événement à envoyer.

La nouvelle signature `distribution_claim_submission_email_events(uuid,boolean)`
permet au service partagé d'inclure les publications manuelles. Les anciens
Workers continuent à utiliser la signature historique et ignorent ces événements
jusqu'à leur mise à jour. La file, la préparation, l'envoi et l'acquittement restent
communs. Aucun nouveau consommateur ou cron n'est ajouté.

`GAME_DEVELOPER_NOTIFICATIONS_ENABLED=1` et le circuit de notifications de
soumission activé restent nécessaires à l'envoi par maintenance. Ces réglages ne
sont pas modifiés par le correctif. Si les notifications sont désactivées, les
nouveaux événements restent dans la file. Ne pas réactiver un flag pour une recette.

Le sélecteur de date enregistre `YYYY-MM-DD`. Les dates historiques ISO ou
`DD/MM/YYYY` valides sont reconnues. Les autres valeurs sont affichées avec un
avertissement et restent conservées tant qu'elles ne sont pas remplacées ou
explicitement effacées. La fiche publique affiche les dates reconnues en français.

## Mise en production

1. Après sauvegarde et revue habituelles, exécuter uniquement
   `supabase/migrations/20261206000200_verified_assignment_publication.sql` dans SQL Editor.
   La migration `20261206000100_admin_game_assignment.sql` est un prérequis déjà
   appliqué : ne pas la réexécuter.
   Ses prérequis sont les migrations déjà appliquées du catalogue et de l'Espace
   développeur. Aucune attribution ou adresse existante n’est modifiée. Les jeux
   déjà visibles reçoivent uniquement un repère de publication, sans notification.
2. Vérifier leurs privilèges avec la requête ci-dessous : `anon` et
   `authenticated` doivent avoir `execute = false`, `service_role = true` ;
   `security_definer` doit être `false`.
3. Déployer ensuite le Worker de maintenance puis le portail selon leurs pipelines
   habituels : les deux utilisent le constructeur de messages partagé. Aucun changement de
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
                   'admin_save_game_assignment','admin_developer_account_eligible',
                   'distribution_queue_manual_publication','distribution_claim_submission_email_events')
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
node --import ./tests/register.mjs tests/production-schema-reference.mjs --focus-verified-publication
npx tsc --noEmit
```

Le test SQL utilise uniquement un cluster PostgreSQL jetable. Les comptes et
jeux de ses fixtures n'existent pas en production. La référence de schéma est
mise à jour avec cette migration pour les préflights ultérieurs.

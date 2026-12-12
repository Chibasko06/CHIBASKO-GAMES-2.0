# Sécurité des diagnostics et accès alternatifs

## Diagnostic administrateur

`/diagnostics/game-storage` exige une session vérifiée et une présence dans
`admin_users`, dans le proxy et lors du rendu serveur. Les refus et réponses
ne doivent pas être mis en cache. Un visiteur anonyme est redirigé vers la
connexion ; un compte non administrateur reçoit une page introuvable.

Le portail signe une autorisation HMAC SHA-256 valable cinq minutes, limitée
au diagnostic, à son origine HTTPS et à un portail autorisé. Aucun identifiant,
jeton Supabase ou secret n'est transmis à l'iframe. L'hôte dédié et `/check`
refusent les requêtes sans autorisation valide, y compris si le secret manque.
Une révocation du rôle interdit immédiatement de nouvelles autorisations ; une
autorisation déjà émise expire au plus tard cinq minutes après son émission.

L'autorisation figure dans l'URL initiale de l'iframe, puis est retirée par
`history.replaceState`. Les réponses sont `no-store` et `no-referrer` ; les logs
applicatifs du Gateway n'enregistrent pas cette URL. Ne pas enregistrer les query
strings de ce diagnostic dans un outil de suivi ou un export de requêtes.
Une autorisation divulguée reste une capacité de test rejouable jusqu'à expiration,
sans accès aux sauvegardes des jeux, à R2 ou à SQL.

Le POST `/check` exige aussi l'origine du diagnostic, du JSON borné et
l'autorisation dans l'en-tête Authorization. Aucun CORS permissif n'est ajouté.
L'autorisation est indépendante du cookie mesuré : même si les cookies sont
bloqués, localStorage et IndexedDB restent testables. Le cookie du test conserve
Secure, HttpOnly, SameSite=None, Partitioned et l'absence de Domain. Le sandbox,
les deux chargements et le protocole postMessage avec origine/source/nonce
contrôlées sont conservés.

## Configuration à préparer, sans modification distante automatique

Créer le secret **GAME_STORAGE_DIAGNOSTIC_SECRET**, aléatoire d'au moins 32
caractères (32 octets aléatoires encodés sont préférables), identique sur le
portail `chibasko-games-preview` et l'Artifact Gateway. Le fournir via les secrets
Workers, jamais dans `vars`, Git, une commande affichant sa valeur ou une archive
de diagnostic. En local seulement, utiliser les fichiers de secrets ignorés.
Il est indépendant des secrets Supabase et de vérification des e-mails.

Le portail et le Gateway devront tous deux recevoir ce code après validation.
Sans ce secret, seul le diagnostic est indisponible ; les lancements de jeux
restent inchangés. Aucun nouveau Worker, binding R2 ou schéma SQL n'est nécessaire.

## workers.dev, Access et routage

- `chibasko-games-preview` est le Worker du portail de production, pas un
  environnement jetable. Il est conservé avec ses domaines, ressources et flags.
- Ses alias `workers.dev` et URL de preview sont désactivés dans Wrangler. Le wrapper
  `cloudflare/preview.mjs` ajoute des directives SEO, **pas une authentification**.
  Les contrôles applicatifs admin restent obligatoires sur toutes les origines.
- Le Gateway, la maintenance et le dispatcher déclarent `workers_dev: false` et
  `preview_urls: false`. Le Gateway conserve sa route wildcard isolée.
- La configuration Cloudflare Access effective, les règles de bypass, les URL de
  versions et les routes distantes ne sont pas prouvées par ces fichiers.
  Aucun accès alternatif n'est déclaré protégé par Access sur cette seule base.

Avant déploiement, vérifier en lecture seule dans Workers et Zero Trust : les
domaines et routes actifs, l'alias exact workers.dev, les preview URLs, les
applications Access couvrant chaque hôte alternatif et leurs règles Allow/Bypass.
Une règle couvrant le domaine principal ne couvre pas forcément l'alias.
Tester chaque hôte sans cookie Access : attente d'un refus ou de la connexion
Access si cette protection est configurée. Vérifier également l'absence de cache
public sur les refus et réponses privées. Ne pas désactiver le Worker du portail.

Le diagnostic doit rester intégré en iframe depuis le portail. Une protection
Access interactive sur son sous-domaine peut introduire des cookies tiers ou
bloquer ce test : le ticket applicatif est son contrôle d'accès autonome.
La CSP du Gateway limite frame-ancestors aux deux origines du portail ; aucun
élargissement de cookies, CORS ou permissions du lecteur n'est nécessaire.

## Smoke test et nettoyage

`node scripts/cloudflare-smoke.mjs [origine]` effectue uniquement des GET anonymes,
sans suivre automatiquement les redirections. Il distingue le SEO public du SEO
preview et exige la protection des pages admin et du diagnostic. Un écran Access
interceptant tout le site arrête le smoke ; il doit être contrôlé séparément,
sans transformer une redirection vers Access en preuve de fonctionnement du site.

Les anciens rapports de build et de qualification des origines stables sont dans
`docs/archive/`. Les quatre scripts SQL de nettoyage ponctuel sont dans
`scripts/sql/archive/` : leur exécution antérieure n'est pas présumée, leurs tests
PostgreSQL restent conservés. Les cinq SVG du starter sans référence ont été
retirés. Migrations, préflights, fixtures, outils de revue et `.distribution`
(archives privées, builds, caches utiles, navigateurs et preuves) sont conservés.

## Validation après déploiement autorisé

1. Sans session et avec un compte ordinaire : page refusée sur tous les hôtes.
2. Administrateur : lancer le diagnostic et vérifier les quatre résultats dans
   les navigateurs cibles ; leur indisponibilité peut être une restriction réelle.
3. Hôte de diagnostic sans ticket, ticket altéré ou expiré : 403 ; `/check` idem.
4. Conserver les protections iframe/CSP et vérifier qu'aucune donnée de compte
   ne figure dans les requêtes vers le diagnostic.
5. Contrôler séparément Access et l'exposition des hôtes alternatifs distants.

Aucune modification distante, suppression de données ou activation de flag n'est
effectuée par ces scripts ni par les tests de régression.

## Qualification de mise en production du 12 décembre 2026

**Verdict B : contrat local qualifié, prérequis distants non confirmés.**
A signifie que tous les prérequis de release sont confirmés ; B impose des
vérifications ou opérations manuelles avant activation ; C signale un défaut
critique démontré dans le lot. Aucun nouveau défaut nécessitant une modification
du code applicatif n'a été identifié pendant cette préparation.

### Résultats et limites

- 24 tests de signature, Gateway, protections HTTP et smoke relancés avec succès,
  ainsi que 22 tests de sécurité administrative.
- Test du bundle sécurisé dans workerd Linux réussi : 12 contextes anonymes
  refusés sur les deux domaines publics et un hôte workers.dev local simulé,
  avec requêtes RSC/prefetch et en-têtes middleware/forwarded falsifiés. Le nom
  workers.dev de la fixture n'est pas présenté comme un hôte distant inspecté.
- Qualification locale complémentaire : refus 403 sans ticket, après expiration,
  après falsification de la signature ou du payload, pour un autre hôte, un
  portail non autorisé, un autre usage ou une durée excessive. Une autorisation
  valide donne 200 ; les méthodes/origines interdites, paramètres ambigus et
  corps excessifs sont refusés. Aucun accès SQL/R2 n'est effectué.
- Le build Linux et les tests Chrome/Firefox/WebKit du lot précédent restent les
  preuves de compilation et de transport ; aucun code applicatif n'a changé
  pendant cette préparation. Le cookie bloqué dans WebKit local n'est pas une
  défaillance de la signature, ni une preuve concernant un iPhone réel.
- Lectures anonymes de production : diagnostic du portail sur les deux domaines
  et racine de l'hôte de diagnostic encore en 200 ; `/admin` redirige en 307.
  Ce sont les comportements de la version actuelle, pas ceux du lot local.
- Les GET de métadonnées Cloudflare ont reçu 401 puis 429. Les tentatives ont
  été arrêtées, sans renouvellement automatique des credentials. Versions
  actives, noms de secrets distants, bindings, routes, crons et règles Access
  effectives restent à confirmer. Un refus 401 ne permet pas, seul, de conclure
  à la cause exacte de l'échec d'authentification.
- Aucun secret de diagnostic n'est présent dans les fichiers locaux de variables
  contrôlés. Aucun secret réel n'a été généré, affiché ou enregistré. La présence
  du secret distant ne peut pas être déduite de ce constat local.

### Contrat de compatibilité

Le portail et le Gateway importent le même module de signature : HMAC SHA-256,
payload base64url, scope `chibasko.storage-diagnostic.v1`, origine de diagnostic
exacte, portail appartenant à la liste autorisée et expiration à 300 secondes.
Le ticket n'est ni un JWT Supabase ni une autorisation de jeu. Sa durée est
vérifiée aussi par le Gateway ; une durée signée excessive est refusée.

| Paramètre | Portail | Gateway |
| --- | --- | --- |
| `GAME_STORAGE_DIAGNOSTIC_SECRET` | Secret de signature | Même secret de vérification |
| `GAME_CONTENT_BASE_DOMAIN` | `chibaskogames-play.fr` | Même domaine |
| `NEXT_PUBLIC_SITE_URL` | `https://chibaskogames.fr` | Sans objet |
| `GAME_PORTAL_ORIGINS` | Conserver la liste existante | Les deux origines publiques exactes |
| `GAME_ARTIFACT_GATEWAY_ENABLED` | Sans objet | Conserver sa valeur active |
| `ARTIFACTS`, Supabase, autres secrets et flags | Conserver | Conserver |

Un secret absent, trop court ou différent ferme le diagnostic sans servir les
fichiers d'un jeu ni appeler SQL/R2. La liste des noms de secrets ne prouve pas
leur égalité : l'utilisation d'une même valeur lors de la configuration, puis
un diagnostic administrateur réussi, constitue la vérification opérationnelle.

Le ticket reste une capacité porteuse rejouable pendant cinq minutes, même après
révocation du rôle. Il doit rester confidentiel pendant cette durée. Les logs de
zone, Logpush et outils de suivi éventuels doivent être contrôlés en plus des
logs expurgés du Gateway. Ne pas exporter une URL autorisée ni le HTML contenant
un ticket dans les preuves de recette.

### Préflight manuel obligatoire

1. Rétablir un accès Cloudflare permettant la lecture, puis relever les versions
   actives à 100 %, les versions disponibles, les variables non secrètes et les
   noms de bindings/secrets des deux Workers. Ne jamais exporter leurs valeurs.
2. Comparer les routes, les domaines, les paramètres workers.dev/preview URLs,
   les bindings R2/Supabase et le cron Gateway aux configurations qualifiées.
   Arrêter en cas d'écart significatif ; ne pas le corriger par écrasement.
3. Examiner Access aux niveaux compte, Worker et hostname/path, y compris les
   règles Bypass/Everyone. Vérifier l'alias workers.dev exact et les URL de
   versions anciennes : elles peuvent continuer à servir un ancien code.
4. Protéger les hôtes alternatifs et previews selon la politique approuvée,
   sans rendre privé tout le portail public. Une protection Worker « All traffic »
   peut aussi couvrir les domaines publics ; ne pas l'activer par défaut.
   Les gardes applicatifs restent obligatoires même derrière Access.
   Référence : [portées et priorité de Cloudflare Access](https://developers.cloudflare.com/workers/configuration/cloudflare-access/).
5. Utiliser les domaines publics canoniques pour le diagnostic iframe. Ne pas
   ajouter workers.dev à `frame-ancestors` pour faire fonctionner une recette.
6. Vérifier les destinations des journaux et la possibilité de bloquer uniquement
   l'hôte de diagnostic en urgence. Préparer ce confinement avant un éventuel
   retour à une ancienne version du Gateway.

### Configuration du secret, après autorisation seulement

Générer une seule valeur avec un générateur cryptographique : au moins 32 octets
aléatoires encodés en base64. La garder uniquement en mémoire pendant les deux
saisies masquées ou les deux transmissions stdin. Ne pas l'afficher, la copier
dans une ligne de commande, un fichier, Git, une transcription de terminal ou
un gestionnaire de journaux. Ne pas générer une valeur différente par Worker.

Pour préparer des versions sans les activer, utiliser `wrangler versions secret
put`, pas `wrangler secret put` : ce dernier déploie immédiatement. Référence :
[gestion des secrets Cloudflare](https://developers.cloudflare.com/workers/configuration/secrets/).
Le secret n'est requis ni sur la maintenance ni sur le dispatcher.

Les commandes suivantes décrivent une opération distante ultérieure, pas un
préflight à exécuter automatiquement. Après upload du code de chaque Worker,
transmettre la même valeur à l'entrée standard de chacune :

```sh
npx wrangler versions secret put GAME_STORAGE_DIAGNOSTIC_SECRET --config cloudflare/wrangler.artifacts.production.jsonc
npx wrangler versions secret put GAME_STORAGE_DIAGNOSTIC_SECRET --config wrangler.jsonc
```

Ne pas intercaler d'upload concurrent : vérifier que chaque nouvelle version de
secret contient bien le code qualifié et les bindings attendus. Conserver les ID
des versions finales, pas ceux des versions intermédiaires sans secret.

### Ordre de release

1. Terminer le préflight et qualifier un repli sécurisé. Examiner le diff complet
   du lot, y compris les archives et suppressions de ressources. Ne pas pousser
   sur `main` : le pipeline du portail peut se déclencher automatiquement.
2. Reconstruire sous Linux avec la configuration publique de production vérifiée :
   `npm run build:cloudflare`. Les bundles des recettes qui remplacent Supabase
   par une fixture locale ne sont **pas des artefacts à déployer**.
3. Préparer la version Gateway avec `wrangler versions upload --config
   cloudflare/wrangler.artifacts.production.jsonc --keep-vars --strict`, puis sa
   version avec le secret. Ne modifier ni route ni cron lors de cette étape.
4. Préparer le portail avec le pipeline OpenNext (`opennextjs-cloudflare upload
   --keep-vars --strict`) puis sa version avec le même secret. Le cache OpenNext
   actuel est dummy ; arrêter si cette configuration a changé ou si un outil
   propose une nouvelle ressource. Conserver tous les autres secrets/bindings.
5. Après comparaison finale des deux versions, activer le **Gateway en premier**,
   à 100 %, avec `wrangler versions deploy <ID_GATEWAY_FINAL>@100 --config
   cloudflare/wrangler.artifacts.production.jsonc`. Vérifier immédiatement le
   refus anonyme de son hôte de diagnostic et la conservation des lancements.
6. Activer ensuite le **portail**, à 100 %, avec `wrangler versions deploy
   <ID_PORTAIL_FINAL>@100 --config wrangler.jsonc`. Ne pas déployer maintenance
   ou dispatcher. Aucun flag fonctionnel ne doit être changé.

Le nouveau Gateway refuse les requêtes de l'ancien diagnostic : une indisponibilité
temporaire du test pendant cette courte séquence est attendue. L'ordre inverse
laisserait l'ancien hôte public accessible jusqu'à la mise à jour du Gateway.
Les routes et crons existants doivent rester identiques ; ne pas lancer de
commande de synchronisation des triggers pour cette release sans écart approuvé.

### Contrôles de production

- Confirmer les deux versions finales actives à 100 %, les noms de secrets et
  l'absence de changement de routes, crons, bindings ou flags.
- Sans session : diagnostic portail en 307 vers la connexion ; avec un compte
  ordinaire : 404. Tester aussi les hôtes alternatifs accessibles ; une réponse
  Access doit être distinguée d'une réponse de l'application.
- Hôte dédié et `/check` sans autorisation : 403/no-store, sans Set-Cookie.
  L'autorisation expirée ou falsifiée doit être refusée. Ne pas enregistrer de
  ticket valide dans les journaux de recette pour réaliser ces contrôles.
- Administrateur depuis le portail canonique : les deux phases et les quatre
  résultats apparaissent. Un stockage refusé par le navigateur reste un résultat
  valide du diagnostic ; aucune valeur n'est forcée à « Disponible ».
- Contrôler une navigation publique et, si nécessaire, un lancement réel existant
  sans fausse soumission, sans e-mail ni modification d'une fiche de jeu.
- Exécuter le smoke public en lecture seule, inspecter les erreurs structurées et
  vérifier séparément les anciens liens preview/version et les règles Access.

### Retour arrière sécurisé

Les ID actifs précédents doivent être relevés avant toute opération ; ils ne sont
pas connus à l'issue de ce préflight. **Ne pas réactiver aveuglément une version
précédente : elle rendrait à nouveau le diagnostic public.**

- Incident limité au diagnostic : conserver les versions sécurisées et fermer
  temporairement le diagnostic, plutôt que réouvrir l'ancien endpoint. Le code
  actuel refuse le service si son secret manque ; une suppression de secret est
  elle aussi une opération de version puis de déploiement, à autoriser.
- Incident nécessitant l'ancien Gateway : activer d'abord un confinement qualifié
  du seul hostname `diagnostics.chibaskogames-play.fr` et confirmer son refus
  anonyme. Revenir ensuite à l'ID Gateway précédent avec `versions deploy`, sans
  changer les routes des jeux, les buckets ou le cron. Un blocage du wildcard
  complet est interdit : il interromprait les jeux.
- Incident nécessitant l'ancien portail : utiliser une version de repli contenant
  déjà les gardes administrateur de cette page, ou un confinement de ce chemin sur
  **tous** ses hôtes et anciennes previews. Une règle limitée au domaine principal
  ne suffit pas pour autoriser le retour à un ancien portail.
- Si aucun de ces replis n'est préqualifié, arrêter la release avant activation.
  Ne pas inventer une règle distante en cours d'incident ni utiliser un mélange de
  versions à 50/50 qui réouvrirait aléatoirement les accès.

Aucune migration SQL, rotation des secrets existants, modification DNS ou
activation de fonctionnalité n'est nécessaire à ce lot.

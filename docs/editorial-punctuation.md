# Tirets des textes éditoriaux

Les textes rédigés par Chibasko Games utilisent le tiret simple U+002D, avec une seule espace de chaque côté dans une phrase. La règle est inscrite dans `AGENTS.md`.

Les libellés, confirmations, titres accessibles, placeholders de statistiques, textes de revue, métadonnées et exemples publics du portail sont corrigés à la source. Les objets des notifications, les noms d’expéditeur et signatures Contact/Developers, les messages de vérification professionnelle et la modération utilisent la même ponctuation. Les Workers réutilisent ces constructeurs ; aucun circuit de livraison n’est remplacé.

## Contenus dynamiques

`editorialText` est réservé aux contenus éditoriaux identifiés. Il traite le caractère U+2014, les entités nommées/décimales/hexadécimales et l’écriture Unicode échappée. Il conserve les URL, les adresses mailto, les fragments de code entre backticks et les lignes de citation commençant par `>`.

- La FAQ publique applique cette présentation aux questions et réponses, sans modifier la base ni les cibles de liens.
- La messagerie administrative applique la règle aux nouveaux messages rédigés par l’équipe. L’aperçu HTML utilise exactement le constructeur de l’envoi. La saisie et les réservations restent inchangées ; l’objet affiché dans l’historique est normalisé sans modifier la ligne stockée.
- Les noms de jeux, studios, profils, avis, signalements, motifs et autres données fournies par les joueurs ou créateurs ne passent pas dans un filtre global. Les notifications conservent leurs détails dynamiques exacts.
- Les anciens payloads préparés, y compris les e-mails chiffrés de vérification, restent figés pour préserver l’idempotence. Une reprise légitime peut donc conserver une ancienne ponctuation. Ne pas réinitialiser une file ou renvoyer un message pour changer son apparence.

## Vérifications distantes en lecture seule

Le 3 décembre 2026, la lecture publique Supabase a trouvé 11 entrées FAQ publiées : aucune ne contient les formes recherchées. Les brouillons non publiés n’ont pas été lus. `docs/sql/editorial-faq-audit.sql` permet de vérifier tous les éléments depuis SQL Editor, sans retourner les textes et sans écrire en base.

Les accès de gestion Supabase Auth et la clé Resend ne sont pas disponibles dans la configuration locale de cet audit. Aucun modèle distant n’a été inspecté ou modifié :

- **Supabase > Authentication > Email Templates** : vérifier les objets et corps de chaque modèle effectivement activé, y compris inscription, récupération, changement d’adresse, OTP et notifications de sécurité. Contrôler aussi le nom d’expéditeur dans les réglages SMTP. Préserver les variables de template, les URL de confirmation et les données de compte. Voir la [documentation officielle](https://supabase.com/docs/guides/auth/auth-email-templates).
- **Resend > Templates** : vérifier chaque modèle publié, ses variantes et brouillons, les objets, pré-en-têtes, HTML, texte et noms d’expéditeur. Aucun identifiant de template hébergé n’est utilisé par les circuits Resend trouvés dans le dépôt ; ceux-ci envoient directement le HTML et le texte construits localement. Un modèle présent dans le compte peut néanmoins servir à un autre usage. Voir la [documentation officielle](https://resend.com/docs/api-reference/templates/get-template).
- **Cloudflare > Workers > Settings > Variables and Secrets** et **Supabase SMTP** : vérifier les noms d’expéditeur éventuellement configurés sous forme complète. Ne pas toucher aux adresses ni aux secrets.

La lecture des files privées et des anciens corps stockés n’a pas été effectuée. Les rapports et documents historiques du dépôt peuvent conserver leur ponctuation d’origine ; ils ne sont pas injectés dans les pages ou les e-mails actuels.

## Qualification locale

Les tests couvrent les différentes écritures du caractère, les espaces, l’échappement HTML, les cibles de liens et la préservation des données créateur. Le test de sources empêche la réintroduction des formes interdites dans le code actif ; le décodeur lui-même est l’exception technique attendue.

Les aperçus Contact, Developers et Noreply sont produits sans envoi et rendus dans Chrome en dimensions mobile et ordinateur, dans `.distribution/editorial-previews/`. Les tests navigateur existants parcourent aussi l’Espace développeur, la modération, la messagerie et la navigation. Ces essais ne constituent pas une vérification d’un client de messagerie réel.

Qualification locale : 61 tests navigateur de pages et 6 aperçus d’e-mails réussis ; 48 tests de circuits e-mail, 7 tests du diagnostic et 5 tests de maintenance réussis. Les tests de ponctuation et de présentation passent également. TypeScript, build de maintenance, build Cloudflare Linux et démarrage isolé OpenNext passent.

Le lint ciblé est propre. Le lint global brut inclut `tools/public-cli/dist/child.mjs`, bundle généré et ignoré par Git, et y signale 71 erreurs. Le contrôle des sources avec `npm run lint -- --ignore-pattern tools/public-cli/dist/**` passe sans erreur, avec trois avertissements préexistants dans Navbar, UserDropdown et un test multijoueur. La configuration ESLint n’est pas modifiée.

La recherche finale sur les fichiers suivis et les nouveaux fichiers non ignorés couvre le caractère et ses formes encodées. Dans les sources actives, seuls les motifs techniques du décodeur restent présents. Les motifs de test et du SQL de contrôle, certains scripts CLI internes et les documents historiques hors rendu restent identifiables séparément. Les sorties de build et archives de diagnostic ignorées ne sont pas réécrites.

Aucune migration n’est nécessaire. Le portail et le Worker de maintenance doivent recevoir le code actualisé lors d’un déploiement autorisé. Aucun envoi réel, changement distant, commit ou push ne fait partie de cette correction.

# Scripts SQL ponctuels archivés

Les scripts `inspect-test-game.sql`, `delete-test-game.sql`,
`inspect-four-ant-games-drafts.sql` et `delete-four-ant-games-drafts.sql` ciblent
des identifiants historiques précis. Leur archivage ne prouve pas qu'ils ont
été exécutés. Ils restent disponibles comme traces et pour les tests jetables.

Ne pas les utiliser comme un outil de purge général ni les appliquer sans revoir
les identifiants, les états et les dépendances de la base ciblée. Les migrations,
préflights et outils de nettoyage génériques restent à leur emplacement habituel.

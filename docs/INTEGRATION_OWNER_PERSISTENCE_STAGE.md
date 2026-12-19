# BAYE OWNER — persistance PostgreSQL

Cette étape ajoute le schéma PostgreSQL des administrateurs et du journal d'audit. Elle dépend du control plane OWNER intégré à la branche de consolidation.

Les migrations doivent être exécutées dans un environnement contrôlé, avec un rôle PostgreSQL applicatif à privilèges minimaux. Le service reste fermé sans `DATABASE_URL`; aucune migration de production n'est lancée ici.

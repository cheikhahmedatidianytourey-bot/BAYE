# BAYE OWNER — authentification des administrateurs

Cette étape ajoute les comptes administrateurs persistants, les empreintes SHA-256 des jetons et la révocation. Les routes administrateur échouent en mode fermé sans `DATABASE_URL`.

La base doit utiliser un rôle applicatif PostgreSQL à privilèges minimaux. Aucun jeton brut n'est commité; les migrations de production ne sont pas exécutées ici.

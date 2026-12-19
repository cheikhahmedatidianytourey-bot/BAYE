# BAYE Billing Core — étape de consolidation

Cette branche porte la fondation Billing Core vers `integration/baye-consolidation-2026-12-19`.

- Migration concernée : `server/migrations/028_billing_core.sql`.
- Dépendance : migration persistante 027 déjà présente dans BAYE.
- Les tests doivent valider le schéma et les règles de prix avant intégration.
- Aucun paiement réel, encaissement Wave/Orange Money ou retrait propriétaire n'est activé par cette fondation.
- Aucun déploiement ni changement de secret n'est effectué dans cette étape.

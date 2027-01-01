import express from 'express';

export function createOwnerWebAuthnRouter({
  store,
  limiter,
  authenticateOwner,
  origin,
  rpId,
  ownerId,
  enrollmentTokenHash,
  verifyEnrollmentToken,
  generateRegistrationOptions,
  verifyRegistrationResponse,
  generateAuthenticationOptions,
  verifyAuthenticationResponse,
} = {}) {
  const router = express.Router();

  router.get('/access', limiter, authenticateOwner, async (_req, res) => {
    if (!store) {
      return res.status(503).json({ error: 'Sécurité OWNER WebAuthn non configurée.' });
    }
    try {
      const status = await store.getStatus();
      res.setHeader('Cache-Control', 'no-store');
      return res.json({ authenticated: true, passkeyEnrolled: status.enrolled });
    } catch {
      return res.status(503).json({ error: 'État de sécurité OWNER indisponible.' });
    }
  });

  router.post('/webauthn/register/options', limiter, authenticateOwner, async (req, res) => {
    if (!store || !rpId) {
      return res.status(503).json({ error: 'Sécurité OWNER WebAuthn non configurée.' });
    }
    if (!/^[a-f0-9]{64}$/i.test(enrollmentTokenHash || '')) {
      return res.status(503).json({ error: 'Autorisation initiale de passkey non configurée.' });
    }
    if (!verifyEnrollmentToken(req.body?.enrollmentToken, enrollmentTokenHash)) {
      return res.status(401).json({ error: 'Autorisation initiale de passkey invalide.' });
    }

    try {
      if ((await store.getStatus()).enrolled) {
        return res.status(409).json({ error: 'Une passkey OWNER est déjà enregistrée.' });
      }

      const options = await generateRegistrationOptions({
        rpName: 'BAYE OWNER',
        rpID: rpId,
        userID: Buffer.from(ownerId, 'utf8'),
        userName: ownerId,
        attestationType: 'none',
        authenticatorSelection: {
          authenticatorAttachment: 'platform',
          residentKey: 'discouraged',
          userVerification: 'required',
        },
        timeout: 60_000,
      });

      if (!(await store.consumeEnrollmentAuthorizationAndSaveChallenge(options.challenge))) {
        return res.status(409).json({
          error: 'L’autorisation initiale de passkey a déjà été utilisée.',
        });
      }

      res.setHeader('Cache-Control', 'no-store');
      return res.json({ options, challenge: options.challenge });
    } catch {
      return res.status(503).json({
        error: 'Préparation de l’enregistrement passkey impossible.',
      });
    }
  });

  router.post('/webauthn/register/verify', limiter, authenticateOwner, async (req, res) => {
    if (!store || !rpId) {
      return res.status(503).json({ error: 'Sécurité OWNER WebAuthn non configurée.' });
    }

    try {
      const { response, challenge } = req.body || {};
      if (!response || typeof challenge !== 'string'
          || !(await store.consumeChallenge('registration', challenge))) {
        return res.status(400).json({
          error: 'Challenge passkey absent, expiré ou déjà utilisé.',
        });
      }

      const verification = await verifyRegistrationResponse({
        response,
        expectedChallenge: challenge,
        expectedOrigin: origin,
        expectedRPID: rpId,
        requireUserVerification: true,
      });

      if (!verification.verified || !verification.registrationInfo
          || !verification.registrationInfo.userVerified) {
        return res.status(401).json({
          error: 'Vérification locale de la passkey refusée.',
        });
      }

      const info = verification.registrationInfo;
      const credential = info.credential;
      const saved = await store.saveCredential(
        {
          id: credential.id,
          publicKey: Buffer.from(credential.publicKey),
          counter: credential.counter,
          transports: credential.transports || [],
        },
        info.credentialDeviceType,
        info.credentialBackedUp,
      );

      if (!saved) {
        return res.status(409).json({
          error: 'Une passkey OWNER existe déjà. Aucun remplacement automatique n’est autorisé.',
        });
      }

      const session = await store.createSession();
      res.setHeader('Cache-Control', 'no-store');
      return res.status(201).json({
        authenticated: true,
        sessionToken: session.token,
        expiresIn: session.expiresIn,
      });
    } catch {
      return res.status(401).json({
        error: 'Enregistrement passkey non validé. Recommencez une cérémonie.',
      });
    }
  });

  router.post('/webauthn/auth/options', limiter, async (_req, res) => {
    if (!store || !rpId) {
      return res.status(503).json({ error: 'Sécurité OWNER WebAuthn non configurée.' });
    }

    try {
      const credentials = await store.listActiveCredentials();
      if (!credentials.length) {
        return res.status(409).json({ error: 'Aucune passkey OWNER enregistrée.' });
      }

      const options = await generateAuthenticationOptions({
        rpID: rpId,
        allowCredentials: credentials.map((credential) => ({
          id: credential.id,
          transports: credential.transports,
        })),
        userVerification: 'required',
        timeout: 60_000,
      });

      await store.saveChallenge('authentication', options.challenge);
      res.setHeader('Cache-Control', 'no-store');
      return res.json({ options, challenge: options.challenge });
    } catch {
      return res.status(503).json({
        error: 'Préparation de la vérification passkey impossible.',
      });
    }
  });

  router.post('/webauthn/auth/verify', limiter, async (req, res) => {
    if (!store || !rpId) {
      return res.status(503).json({ error: 'Sécurité OWNER WebAuthn non configurée.' });
    }

    try {
      const { response, challenge } = req.body || {};
      if (!response || typeof challenge !== 'string'
          || !(await store.consumeChallenge('authentication', challenge))) {
        return res.status(400).json({
          error: 'Challenge passkey absent, expiré ou déjà utilisé.',
        });
      }

      const credential = await store.getActiveCredential(response.id);
      if (!credential) {
        return res.status(401).json({ error: 'Passkey OWNER inconnue ou révoquée.' });
      }

      const verification = await verifyAuthenticationResponse({
        response,
        expectedChallenge: challenge,
        expectedOrigin: origin,
        expectedRPID: rpId,
        credential,
        requireUserVerification: true,
      });

      if (!verification.verified || !verification.authenticationInfo.userVerified) {
        return res.status(401).json({
          error: 'Vérification locale de la passkey refusée.',
        });
      }

      const updated = await store.updateCredentialCounter(
        credential.id,
        credential.counter,
        verification.authenticationInfo.newCounter,
      );

      if (!updated) {
        return res.status(401).json({ error: 'Passkey OWNER désactivée.' });
      }

      const session = await store.createSession();
      res.setHeader('Cache-Control', 'no-store');
      return res.json({
        authenticated: true,
        sessionToken: session.token,
        expiresIn: session.expiresIn,
      });
    } catch {
      return res.status(401).json({
        error: 'Authentification passkey non validée.',
      });
    }
  });

  return router;
}

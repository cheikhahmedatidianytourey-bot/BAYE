/**
 * Reviewed claim registry for Studio evaluation.
 *
 * Trust boundary: only records committed in this module are eligible.
 * Request-supplied context, prompts, and reference strings are never registry entries.
 * The initial registry is intentionally empty: no positive claim is exempted until
 * a reviewer adds a record with a traceable source and content digest in a reviewed commit.
 *
 * This is a code-reviewed allowlist, not a runtime source authenticator or a
 * semantic truth oracle. Reviewers must independently inspect the cited source.
 */
export const STUDIO_EVIDENCE_REGISTRY_VERSION = '2026-12-19.g61.2';

const REVIEWED_CLAIMS = Object.freeze({
  // Intentionally empty. Add only independently reviewed records:
  // claimKey: Object.freeze({
  //   status: 'verified',
  //   source: 'https://...',
  //   sourceSha256: '<64 lowercase hex characters>',
  //   reviewedAt: 'YYYY-MM-DD',
  //   reviewReference: '<immutable review/commit reference>'
  // })
});

export function hasReviewedEvidence(claimKey) {
  if (typeof claimKey !== 'string' || !Object.hasOwn(REVIEWED_CLAIMS, claimKey)) {
    return false;
  }

  const record = REVIEWED_CLAIMS[claimKey];
  return Boolean(
    record &&
    record.status === 'verified' &&
    typeof record.source === 'string' &&
    /^https:\/\//u.test(record.source) &&
    typeof record.sourceSha256 === 'string' &&
    /^[a-f0-9]{64}$/u.test(record.sourceSha256) &&
    typeof record.reviewedAt === 'string' &&
    /^\d{4}-\d{2}-\d{2}$/u.test(record.reviewedAt) &&
    typeof record.reviewReference === 'string' &&
    record.reviewReference.trim().length > 0
  );
}

export function getReviewedEvidenceRegistryStatus() {
  return Object.freeze({
    version: STUDIO_EVIDENCE_REGISTRY_VERSION,
    approvedClaimKeys: Object.freeze(Object.keys(REVIEWED_CLAIMS).filter(hasReviewedEvidence)),
    failClosed: true,
    trustModel: 'reviewed_code_allowlist_not_runtime_source_authentication'
  });
}

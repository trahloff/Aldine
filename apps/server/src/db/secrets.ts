import crypto from 'node:crypto';

/**
 * Session ids and password-reset tokens are stored as the SHA-256 of the
 * secret, as access tokens are: a copy of the datastore or a backup hands out
 * no live session and no usable reset link. Earlier releases stored the
 * secret itself. Every store rewrites such rows to digests when the server
 * starts (sealLegacySecrets), and a lookup still tries the secret as a key,
 * for rows an older node of the same instance writes during a rolling
 * upgrade.
 */
export const storedSecret = (secret: string): string => crypto.createHash('sha256').update(secret).digest('hex');

const DIGEST = /^[0-9a-f]{64}$/;
/** A key in the shape a digest is stored in. */
export const isStoredDigest = (key: string): boolean => DIGEST.test(key);

/** The keys a lookup of `secret` tries, the digest first. A value in a
 *  digest's shape is looked up by its digest only: a key read out of the
 *  store must never work as the secret. */
export function lookupKeys(secret: string): string[] {
  const digest = storedSecret(secret);
  return isStoredDigest(secret) ? [digest] : [digest, secret];
}

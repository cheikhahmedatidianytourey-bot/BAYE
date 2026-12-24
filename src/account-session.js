export const ACCOUNT_SESSION_KEY = 'baye.account.session';

export function getAccountAuthorizationHeaders(storage) {
  const token = storage?.getItem?.(ACCOUNT_SESSION_KEY);
  return typeof token === 'string' && token.length > 0
    ? { Authorization: 'Bearer ' + token }
    : {};
}

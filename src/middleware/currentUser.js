/**
 * Resolves the acting user for a request and puts it on `req.userId`.
 *
 * Placeholder: Treni is single-user today, so every request maps to one id.
 * When the app gets real accounts, replace this with session/JWT verification
 * and keep the contract (`req.userId` is a non-empty string or the request is
 * rejected with 401).
 */
export const DEFAULT_USER_ID = 'me';

export function currentUser(req, _res, next) {
  req.userId = DEFAULT_USER_ID;
  next();
}

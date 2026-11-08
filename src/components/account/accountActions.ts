// What a logged-in player can do with their account, shared by the login
// window's profile and the phone's Profile app: change the password (here and
// online), make a transfer code, log this device out, delete the account.
import { accountHasPassword, changePassword, deleteUserAccount, getAccount, hashPassword, verifyPassword } from '../../systems/AccountSystem';
import { deleteSave } from '../../systems/SaveSystem';
import { cloudChangePassword, cloudDelete, cloudLogout, cloudRecoveryKey, getLink, makeTransferCode, readLocalSave } from '../../systems/CloudAccounts';

/** New password here, and online with this device's session: 'ok', 'local' (online not reached) or 'fail'. */
export async function changeAccountPassword(user: string, password: string): Promise<'ok' | 'local' | 'fail'> {
  if (!changePassword(user, null, password)) return 'fail';
  const link = getLink(user);
  if (!link) return 'ok';
  const r = await cloudChangePassword(link, null, password);
  return r.ok ? 'ok' : 'local';
}

/**
 * The account's transfer code (password asked again when it has one); online,
 * it carries a recovery key so it can reset the password there too.
 */
export async function accountTransferCode(user: string, password: string): Promise<{ code: string; offline: boolean } | { error: 'password' }> {
  const acc = getAccount(user);
  if (acc && accountHasPassword(acc) && !verifyPassword(acc, password)) return { error: 'password' };
  const passwordHash = acc?.passwordHash?.startsWith('sha256$') ? acc.passwordHash : acc?.password ? hashPassword(user, acc.password) : undefined;
  let recovery: string | undefined;
  let offline = false;
  const link = getLink(user);
  if (link && password) {
    const r = await cloudRecoveryKey(link, password);
    if (r.ok) recovery = r.value.recovery;
    else offline = true;
  }
  return { code: await makeTransferCode({ username: user, passwordHash, save: readLocalSave(user), recovery }), offline };
}

/** This device leaves the account (its place online is freed). */
export function logoutAccount(user: string) {
  const link = getLink(user);
  if (link) void cloudLogout(link);
}

/** The account is deleted: online, on this device, and its save. */
export function deleteAccount(user: string) {
  const link = getLink(user);
  if (link) void cloudDelete(link);
  deleteUserAccount(user);
  deleteSave(user);
}

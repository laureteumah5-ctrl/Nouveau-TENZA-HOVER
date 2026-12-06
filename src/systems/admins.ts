// The game's administrator accounts: logged in with one of them, the phone
// shows the « Admin » app (accounts, money given, accounts taken out) and the
// /admin page opens with its name and password. The server can replace the
// list with ADMIN_ACCOUNTS (names separated by commas). Names are compared
// without accents or capitals, like the accounts themselves.
export const DEFAULT_ADMIN_ACCOUNTS = ['SEVY-Creator'];

export const adminNorm = (name: string) => name.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

/** The admin names (normalized), from a comma list or the default. */
export function adminList(raw?: string | null): string[] {
  const list = raw != null && raw.trim() !== '' ? raw.split(',') : DEFAULT_ADMIN_ACCOUNTS;
  return [...new Set(list.map(adminNorm).filter(Boolean))];
}

export const isAdminName = (name: string | null | undefined, list = adminList()) => Boolean(name) && list.includes(adminNorm(name!));

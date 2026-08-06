const INVITE_CODE = /^[A-HJKMNPQRSTUVWXYZ2-9]{8}$/;

export interface InviteDeepLink {
  code: string;
}

/** Accepts only the app scheme or explicitly configured HTTPS hosts. */
export function parseInviteDeepLink(rawUrl: string, allowedHosts: readonly string[] = []): InviteDeepLink | null {
  try {
    const url = new URL(rawUrl);
    const isAppScheme = url.protocol === 'ascenda:' && url.hostname === 'invite';
    const isAllowedHttps = url.protocol === 'https:' && allowedHosts.includes(url.hostname);
    if (!isAppScheme && !isAllowedHttps) return null;
    const code = (isAppScheme ? url.pathname.slice(1) : url.pathname.split('/').filter(Boolean).at(-1) ?? '')
      .trim().toUpperCase();
    return INVITE_CODE.test(code) ? { code } : null;
  } catch {
    return null;
  }
}

export function createInviteDeepLink(code: string, scheme = 'ascenda'): string {
  const normalized = code.trim().toUpperCase();
  if (!INVITE_CODE.test(normalized)) throw new Error('código de convite inválido');
  return `${scheme}://invite/${normalized}`;
}

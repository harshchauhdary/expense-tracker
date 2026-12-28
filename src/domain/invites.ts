export const INVITE_ORIGIN = 'https://join-tallo.netlify.app';
const WEB_PREFIX = INVITE_ORIGIN + '/invite/#';
const CODE = /^[0-9a-f]{20}$/i;

export function inviteUrl(token: string): string {
  if (!CODE.test(token)) throw new Error('Invalid invitation.');
  // Fragments are never sent to the static host, including by link previews.
  return WEB_PREFIX + token.toUpperCase();
}

export function formatInviteCode(token: string): string {
  return token.toUpperCase().match(/.{4}/g)?.join('-') ?? '';
}

export function invitationTokenFromUrl(url: string): string | null {
  for (const prefix of [WEB_PREFIX, 'tallo://invite/', 'expense://invite/']) {
    if (!url.startsWith(prefix)) continue;
    const token = url.slice(prefix.length);
    if (CODE.test(token)) return token.toUpperCase();
  }
  return null;
}

export function parseInvite(value: string): string | null {
  const text = value.trim();
  const code = text.replace(/[\s-]/g, '');
  return CODE.test(code) ? code.toUpperCase() : invitationTokenFromUrl(text);
}

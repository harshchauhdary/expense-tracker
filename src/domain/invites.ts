export function invitationTokenFromUrl(url: string, webOrigin?: string): string | null {
  const prefix = webOrigin ? webOrigin + '/invite/' : 'expense://invite/';
  if (!url.startsWith(prefix)) return null;
  const token = url.slice(prefix.length);
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(token)
    ? token : null;
}

import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { formatInviteCode, invitationTokenFromUrl, inviteUrl, parseInvite } from '../src/domain/invites';
import { readFileSync } from 'node:fs';

const token = 'ABCD'.repeat(6);
test('share links keep the code in the fragment and match the release manifest', () => {
  const url = new URL(inviteUrl(token));
  const config = JSON.parse(readFileSync('app.json', 'utf8')).expo.android;
  const [asset] = JSON.parse(readFileSync('invite-site/assetlinks.json', 'utf8'));
  assert.equal(asset.target.package_name, config.package);
  const filter = config.intentFilters.find((item: { autoVerify: boolean }) => item.autoVerify);
  assert.equal(url.host, filter.data[0].host);
  assert.equal(url.pathname, filter.data[0].pathPrefix);
  assert.equal(url.hash, '#' + token);
  assert.equal(invitationTokenFromUrl(url.href), token);
  assert.equal(invitationTokenFromUrl('tallo-family://invite/' + token), token);
  assert.equal(parseInvite('expense://invite/' + token), null);
  assert.equal(parseInvite('  ' + formatInviteCode(token).toLowerCase() + ' '), token);
  assert.equal(parseInvite(token), token);
});

test('malformed links, untrusted origins and retired private tokens are rejected', () => {
  const url = inviteUrl(token);
  for (const input of [url + '?leak', url + '/path', url.replace('https:', 'http:'),
    url.replace('.app/', '.app.evil/'), url.replace('#', ''), url.replace('/invite/', '/'),
    'tallo-family://other/' + token, 'expense://invite/123e4567-e89b-12d3-a456-426614174000',
    'https://user@join-tallo.netlify.app/invite/#' + token, token.slice(1), token + '0']) {
    assert.equal(parseInvite(input), null);
  }
});

test('only the reviewed invitation script can run on the invite page', () => {
  const hash = 'sha256-' + createHash('sha256').update(readFileSync('invite-site/invite/join.js')).digest('base64');
  assert.ok(readFileSync('invite-site/_headers', 'utf8').includes("script-src '" + hash + "';"));
  assert.ok(readFileSync('invite-site/invite/index.html', 'utf8').includes('integrity="' + hash + '"'));
});

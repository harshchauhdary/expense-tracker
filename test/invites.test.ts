import assert from 'node:assert/strict';
import { test } from 'node:test';
import { invitationTokenFromUrl } from '../src/domain/invites';

test('invites require the exact scheme, route and UUID, or a matching web origin', () => {
  const id = '123e4567-e89b-12d3-a456-426614174000';
  const origin = 'https://ledger.example';
  assert.equal(invitationTokenFromUrl(origin + '/invite/' + id, origin), id);
  assert.equal(invitationTokenFromUrl(origin + '/invite/' + id, 'https://other.example'), null);
  for (const path of ['https://other.example/invite/', 'expense://other/invite/', 'expense://invite/-']) {
    assert.equal(invitationTokenFromUrl(path + id), null);
  }
  assert.equal(invitationTokenFromUrl('expense://invite/' + id + '/extra'), null);
});

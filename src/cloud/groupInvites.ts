import { supabase } from './supabase';
export { invitationTokenFromUrl } from '../domain/invites';

export interface CreatedInvite {
  token: string;
  expiresAt: string;
  shareUrl: string;
}

export async function createGroupInvite(groupId: string, email: string): Promise<CreatedInvite> {
  if (!supabase) throw new Error('Cloud sync is not configured.');
  const { data, error } = await supabase
    .rpc('create_group_invite', {
      target_group_id: groupId,
      target_email: email.trim().toLowerCase(),
      invite_role: 'member',
    })
    .single();
  if (error) throw error;
  const invite = data as { token?: unknown; expires_at?: unknown } | null;
  if (!invite || typeof invite.token !== 'string' || typeof invite.expires_at !== 'string') {
    throw new Error('The invite service returned an invalid response.');
  }
  return {
    token: invite.token,
    expiresAt: invite.expires_at,
    shareUrl: `expense://invite/${invite.token}`,
  };
}

export async function acceptGroupInvite(token: string): Promise<string> {
  if (!supabase) throw new Error('Cloud sync is not configured.');
  const { data, error } = await supabase.rpc('accept_group_invite', { invite_token: token });
  if (error) throw error;
  return data as string;
}

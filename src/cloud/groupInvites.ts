import { supabase } from './supabase';

export interface InviteState {
  requires_approval: boolean;
  token: string | null;
  expires_at: string | null;
  requests: Array<{ request_id: string; display_name: string; requester_ref: string; requested_at: string }>;
}

interface JoinResult {
  status: 'joined' | 'already_member' | 'pending' | 'denied' | 'invalid' | 'rate_limited';
  group_id: string | null;
  requester_ref?: string;
}

async function call(method: string, args: Record<string, string | boolean>) {
  if (!supabase) throw new Error('Account service unavailable.');
  const { data, error } = await supabase.rpc(method, args);
  if (error) throw error;
  if (!data || typeof data !== 'object') throw new Error('Invalid response.');
  return data;
}

async function manage(method: string, id: string, values: Record<string, string | boolean> = {}): Promise<InviteState> {
  const data = await call(method, { target_group_id: id, ...values });
  if (typeof data.requires_approval !== 'boolean' || !Array.isArray(data.requests) ||
      (data.token !== null && (typeof data.token !== 'string' || !/^[0-9A-F]{20}$/.test(data.token)
        || !Number.isFinite(Date.parse(data.expires_at))))) throw new Error('Invalid invitation state.');
  return data;
}

export const getGroupInvite = (id: string) => manage('get_group_invite', id);
export const createGroupInvite = (id: string) => manage('create_group_invite', id);
export const revokeGroupInvite = (id: string) => manage('revoke_group_invite', id);
export const setGroupInviteApproval = (id: string, required: boolean) =>
  manage('set_group_invite_approval', id, { require_approval: required });
export const reviewGroupJoinRequest = (id: string, requestId: string, approve: boolean) =>
  manage('review_group_join_request', id, { request_id: requestId, approve });

export async function acceptGroupInvite(token: string): Promise<JoinResult> {
  return call('accept_group_invite', { invite_token: token });
}

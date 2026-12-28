import { supabase } from './supabase';

export type Visibility = 'totals' | 'categories' | 'details';

export interface FamilyMember {
  id: string;
  name: string;
  joined_at: string;
  visibility: Visibility;
  paused: boolean;
  details_granted: boolean;
  self: boolean;
}

export interface Family {
  id: string;
  name: string;
  owner_id: string;
  invite: { token: string; expires_at: string } | null;
  members: FamilyMember[];
  requests: Array<{ id: string; name: string; requested_at: string }>;
}

export interface FamilyState {
  family: Family | null;
  pending: { id: string; name: string; requested_at: string } | null;
  share_by_default: boolean;
}

export type FamilyAction =
  | { action: 'create'; name: string; visibility: Visibility; share_by_default: boolean }
  | { action: 'request'; token: string; visibility: Visibility; share_by_default: boolean }
  | { action: 'preferences'; visibility: Visibility; paused: boolean; share_by_default: boolean }
  | { action: 'cancel' | 'rotate' | 'revoke' | 'leave' | 'dissolve' }
  | { action: 'approve' | 'deny' | 'remove' | 'transfer' | 'grant' | 'ungrant'; id: string }
  | { action: 'rename'; name: string };

async function call(method: string, params: Record<string, unknown>) {
  if (!supabase) throw new Error('Account service unavailable.');
  const { data, error } = await supabase.rpc(method, params);
  if (error) throw new Error(error.code === 'P0001' ? error.message : 'Could not reach Family. Check your connection and try again.');
  if (!data || typeof data !== 'object') throw new Error('Invalid family response.');
  return data;
}

export async function getFamilyState(): Promise<FamilyState | null> {
  const state = await call('family_state', {});
  const { family, pending, share_by_default } = state;
  if (typeof share_by_default !== 'boolean' ||
      (pending !== null && !pending?.id) ||
      (family !== null && (!family?.id || !Array.isArray(family.requests) ||
        !Array.isArray(family.members) || !family.members.some((member: FamilyMember) => member.self) ||
        (family.invite && (!/^[0-9A-F]{24}$/.test(family.invite.token) ||
          !Number.isFinite(Date.parse(family.invite.expires_at))))))) {
    throw new Error('Could not verify family membership.');
  }
  return state;
}

export async function previewFamily(token: string): Promise<string> {
  const data = await call('family_preview', { token });
  if (typeof data.name !== 'string') throw new Error('Invalid invitation.');
  return data.name;
}

export async function updateFamily({ action, ...payload }: FamilyAction, familyId?: string) {
  if (action === 'create') {
    Object.assign(payload, { time_zone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC' });
  }
  await call('family_action', { action, payload: familyId ? { ...payload, family_id: familyId } : payload });
}

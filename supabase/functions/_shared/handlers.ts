// Edge Function handlers (D-40): only operations that need the Supabase Auth admin API live here.
// Every handler: verified caller → role check → validation → Auth admin call → one DB transaction (RPC) → audit.
// If the DB step fails after an Auth user was created, the Auth user is deleted again (compensation).
import {
  callerContext, check, HttpError, identifierFor, json, normalizeBdContact, randomDigits, randomPassword, v,
  type AdminLike, type Handler,
} from './core.ts';

type Identity = { user_id: string; full_name: string; is_active: boolean; membership_id: string | null } | null;

async function lookupPhone(admin: AdminLike, phone: string, restaurantId: string | null): Promise<Identity> {
  const { data, error } = await admin.rpc('lookup_phone_identity', { p_phone: phone, p_restaurant_id: restaurantId });
  if (error) throw error;
  return (data as Identity) ?? null;
}

async function createAuthUser(admin: AdminLike, phone: string, password: string, fullName: string): Promise<string> {
  const { data, error } = await admin.auth.admin.createUser({
    email: identifierFor(phone),
    password,
    email_confirm: true,                       // no email is ever sent (D-01)
    user_metadata: { full_name: fullName },
  });
  if (error || !data.user) {
    const msg = (error?.message ?? '').toLowerCase();
    if (msg.includes('already') || msg.includes('registered') || msg.includes('exists')) {
      throw new HttpError(409, 'PHONE_ALREADY_REGISTERED');
    }
    throw new HttpError(500, 'AUTH_PROVIDER_ERROR');
  }
  return data.user.id;
}

async function compensate(admin: AdminLike, userId: string | null) {
  if (!userId) return;
  try {
    await admin.auth.admin.deleteUser(userId);
  } catch {
    console.error('compensation failed: orphan auth user requires manual cleanup');
  }
}

// ───────────── admin-create-restaurant ─────────────
export const adminCreateRestaurant: Handler = async (req, { admin, callerId, body }) => {
  if (!(await callerContext(admin, callerId, null)).caller_is_admin) throw new HttpError(403, 'FORBIDDEN');
  const r = (body.restaurant ?? {}) as Record<string, unknown>;
  const name = v.text(r.name, 'name', 2, 120);
  const ownerName = v.text(r.ownerName, 'ownerName', 2, 80);
  const ownerPhone = v.mobile(r.ownerPhone, 'ownerPhone');
  const contactPhone = normalizeBdContact(r.contactPhone);
  if (!contactPhone) throw new HttpError(400, 'PHONE_INVALID', { field: 'contactPhone' });
  const address = v.text(r.address, 'address', 5, 300);
  const monthlyFee = Number(r.monthlyFee ?? 0);
  if (!Number.isFinite(monthlyFee) || monthlyFee < 0 || monthlyFee >= 10_000_000 || Math.round(monthlyFee * 100) !== monthlyFee * 100) {
    throw new HttpError(400, 'VALIDATION_FAILED', { field: 'monthlyFee' });
  }
  const accountCreatedOn = r.accountCreatedOn ? String(r.accountCreatedOn) : null;
  if (accountCreatedOn && !/^\d{4}-\d{2}-\d{2}$/.test(accountCreatedOn)) throw new HttpError(400, 'VALIDATION_FAILED', { field: 'accountCreatedOn' });
  const status = (r.status ?? 'active') as string;
  if (!['active', 'suspended', 'archived'].includes(status)) throw new HttpError(400, 'VALIDATION_FAILED', { field: 'status' });
  const typedPassword = v.password(body.ownerPassword, 'ownerPassword', 8);

  const existing = await lookupPhone(admin, ownerPhone, null);
  let createdUserId: string | null = null;
  let password: string | null = null;
  let ownerUserId: string;
  if (existing) {
    ownerUserId = existing.user_id;                   // link: the person keeps their existing password
  } else {
    password = typedPassword ?? randomPassword(8);
    ownerUserId = await createAuthUser(admin, ownerPhone, password, ownerName);
    createdUserId = ownerUserId;
  }
  try {
    const res = check(await admin.rpc('admin_provision_restaurant', {
      p_actor: callerId,
      p_restaurant: { name, owner_name: ownerName, owner_phone: ownerPhone, contact_phone: contactPhone, address,
                      monthly_fee: monthlyFee, account_created_on: accountCreatedOn, status },
      p_owner_user_id: ownerUserId,
      p_owner_profile: { full_name: ownerName, must_change_password: !typedPassword },
    })) as { restaurant_id: string; menu_code: string };
    return json(req, {
      restaurantId: res.restaurant_id, menuCode: res.menu_code,
      owner: { userId: ownerUserId, phone: ownerPhone, linkedExisting: Boolean(existing) },
      temporaryPassword: password,
    }, 201);
  } catch (e) {
    await compensate(admin, createdUserId);
    throw e;
  }
};

// ───────────── admin-reset-owner-password ─────────────
export const adminResetOwnerPassword: Handler = async (req, { admin, callerId, body }) => {
  const restaurantId = v.uuid(body.restaurantId, 'restaurantId');
  const userId = v.uuid(body.userId, 'userId');
  const typed = v.password(body.password, 'password', 8);
  const ctx = await callerContext(admin, callerId, restaurantId, userId);
  if (!ctx.caller_is_admin) throw new HttpError(403, 'FORBIDDEN');
  if (ctx.target_role !== 'owner') throw new HttpError(404, 'USER_NOT_FOUND');
  const password = typed ?? randomPassword(8);
  const { error } = await admin.auth.admin.updateUserById(userId, { password });
  if (error) throw new HttpError(500, 'AUTH_PROVIDER_ERROR');
  check(await admin.rpc('finish_password_reset', { p_actor: callerId, p_target: userId, p_restaurant_id: restaurantId, p_must_change: true }));
  return json(req, { temporaryPassword: password });
};

// ───────────── staff-create (owner: waiter/chef; platform admin: also additional owners) ─────────────
export const staffCreate: Handler = async (req, { admin, callerId, body }) => {
  const restaurantId = v.uuid(body.restaurantId, 'restaurantId');
  const role = String(body.role ?? '');
  const ctx = await callerContext(admin, callerId, restaurantId);
  if (ctx.caller_is_admin) {
    if (!['owner', 'waiter', 'chef'].includes(role)) throw new HttpError(400, 'VALIDATION_FAILED', { field: 'role' });
  } else {
    if (!['waiter', 'chef'].includes(role)) throw new HttpError(400, 'VALIDATION_FAILED', { field: 'role' });
    if (!ctx.caller_is_owner) throw new HttpError(403, 'FORBIDDEN');
  }
  const fullName = v.text(body.fullName, 'fullName', 2, 80);
  const phone = v.mobile(body.phone, 'phone');
  const shortAddress = v.optText(body.shortAddress, 'shortAddress', 120);
  const typed = v.password(body.password, 'password', role === 'owner' ? 8 : 6);

  const existing = await lookupPhone(admin, phone, restaurantId);
  if (existing?.membership_id) throw new HttpError(409, 'PHONE_ALREADY_MEMBER', { membership_id: existing.membership_id });
  let createdUserId: string | null = null;
  let password: string | null = null;
  let userId: string;
  if (existing) {
    userId = existing.user_id;
  } else {
    password = typed ?? (role === 'owner' ? randomPassword(8) : randomDigits(6));
    userId = await createAuthUser(admin, phone, password, fullName);
    createdUserId = userId;
  }
  try {
    const res = check(await admin.rpc('link_or_create_membership', {
      p_actor: callerId, p_restaurant_id: restaurantId, p_user_id: userId, p_role: role, p_short_address: shortAddress,
      p_profile: { full_name: fullName, phone, must_change_password: role === 'owner' ? !typed : Boolean(body.mustChange) },
    })) as { membership_id: string };
    return json(req, { membershipId: res.membership_id, userId, linkedExisting: Boolean(existing), temporaryPassword: password }, 201);
  } catch (e) {
    await compensate(admin, createdUserId);
    throw e;
  }
};

// ───────────── staff-update-identity (name, phone = login identifier, photo) ─────────────
export const staffUpdateIdentity: Handler = async (req, { admin, callerId, body }) => {
  const restaurantId = v.uuid(body.restaurantId, 'restaurantId');
  const userId = v.uuid(body.userId, 'userId');
  const fullName = body.fullName === undefined ? null : v.text(body.fullName, 'fullName', 2, 80);
  const phone = body.phone === undefined || body.phone === null || body.phone === '' ? null : v.mobile(body.phone, 'phone');
  const avatarPath = v.optText(body.avatarPath, 'avatarPath', 300);
  const clearAvatar = body.clearAvatar === true;

  const allowed = check(await admin.rpc('can_manage_account', { p_caller: callerId, p_restaurant_id: restaurantId, p_target: userId }));
  if (!allowed) throw new HttpError(403, 'CANNOT_MANAGE_SHARED_ACCOUNT');

  const oldPhone = (await callerContext(admin, callerId, restaurantId, userId)).target_phone;
  const phoneChanges = Boolean(phone && phone !== oldPhone);
  if (phoneChanges) {
    const other = await lookupPhone(admin, phone!, null);
    if (other && other.user_id !== userId) throw new HttpError(409, 'PHONE_ALREADY_REGISTERED');
    const { error } = await admin.auth.admin.updateUserById(userId, { email: identifierFor(phone!), email_confirm: true });
    if (error) throw new HttpError(500, 'AUTH_PROVIDER_ERROR');
  }
  try {
    const res = check(await admin.rpc('apply_identity_update', {
      p_actor: callerId, p_target: userId, p_restaurant_id: restaurantId, p_full_name: fullName,
      p_phone: phoneChanges ? phone : null, p_avatar_path: avatarPath, p_clear_avatar: clearAvatar,
    }));
    return json(req, res);
  } catch (e) {
    if (phoneChanges && oldPhone) {
      await admin.auth.admin.updateUserById(userId, { email: identifierFor(oldPhone), email_confirm: true });   // revert
    }
    throw e;
  }
};

// ───────────── staff-reset-password ─────────────
export const staffResetPassword: Handler = async (req, { admin, callerId, body }) => {
  const restaurantId = v.uuid(body.restaurantId, 'restaurantId');
  const userId = v.uuid(body.userId, 'userId');
  const typed = v.password(body.password, 'password', 6);
  const allowed = check(await admin.rpc('can_manage_account', { p_caller: callerId, p_restaurant_id: restaurantId, p_target: userId }));
  if (!allowed) throw new HttpError(403, 'CANNOT_MANAGE_SHARED_ACCOUNT');
  const password = typed ?? randomDigits(6);
  const { error } = await admin.auth.admin.updateUserById(userId, { password });
  if (error) throw new HttpError(500, 'AUTH_PROVIDER_ERROR');
  check(await admin.rpc('finish_password_reset', {
    p_actor: callerId, p_target: userId, p_restaurant_id: restaurantId, p_must_change: body.mustChange === true,
  }));
  return json(req, { temporaryPassword: password });
};

export const handlers: Record<string, Handler> = {
  'admin-create-restaurant': adminCreateRestaurant,
  'admin-reset-owner-password': adminResetOwnerPassword,
  'staff-create': staffCreate,
  'staff-update-identity': staffUpdateIdentity,
  'staff-reset-password': staffResetPassword,
};

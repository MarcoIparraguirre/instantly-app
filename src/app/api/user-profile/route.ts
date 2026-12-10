import { NextRequest, NextResponse } from 'next/server';
import { isFounderEmail } from '@/core/security/founder';
import { supabase } from '@/core/supabase/client';
import {
  NO_STORE_HEADERS,
  resolveCallerIdentity,
} from '@/core/security/session';
import { validateServerSession } from '@/core/security/sessionStore';
import { ROLE_PERMISSIONS, normalizeRole } from '@/types';

interface ProfileRow {
  id: string;
  full_name?: string | null;
  email?: string | null;
  company?: string | null;
  role_id?: string | null;
  roles?: { name?: string | null; description?: string | null } | null;
}

export async function GET(req: NextRequest) {
  try {
    const caller = resolveCallerIdentity(req);
    if (!caller) {
      return NextResponse.json(
        { error: 'Unauthorized: Valid session required', code: 'UNAUTHORIZED' },
        { status: 401, headers: NO_STORE_HEADERS }
      );
    }
    if (caller.sid) {
      const validation = await validateServerSession(caller.sid, { touch: true });
      if (!validation.valid) {
        return NextResponse.json(
          { error: 'Session revoked or expired', code: 'SESSION_REVOKED' },
          { status: 401, headers: NO_STORE_HEADERS }
        );
      }
    }

    const targetId =
      caller.role === 'super_admin' ? caller.userId || 'admin-default' : caller.userId;

    let row: ProfileRow | null = null;
    if (targetId) {
      const { data, error } = await supabase
        .from('user_profiles')
        .select('id, full_name, email, company, role_id, roles:role_id(name, description)')
        .eq('id', targetId)
        .maybeSingle();
      if (!error && data) {
        row = data as unknown as ProfileRow;
      }
    }

    if (!row && caller.email) {
      const { data, error } = await supabase
        .from('user_profiles')
        .select('id, full_name, email, company, role_id, roles:role_id(name, description)')
        .eq('email', caller.email)
        .maybeSingle();
      if (!error && data) {
        row = data as unknown as ProfileRow;
      }
    }

    if (!row) {
      if (caller.role === 'super_admin') {
        return NextResponse.json(
          {
            id: targetId || 'admin-default',
            fullName: 'Marco Iparraguirre',
            email: caller.email || 'marcos@vectrasystems.com.ar',
            company: 'Vectra Systems',
            roleId: 'super_admin',
            roleName: ROLE_PERMISSIONS.super_admin.labelEs,
          },
          { headers: NO_STORE_HEADERS }
        );
      }

      return NextResponse.json(
        {
          id: caller.userId || 'user-session',
          fullName: caller.email ? caller.email.split('@')[0] : 'Usuario',
          email: caller.email || '',
          company: '',
          roleId: caller.role,
          roleName: ROLE_PERMISSIONS[caller.role].labelEs,
        },
        { headers: NO_STORE_HEADERS }
      );
    }

    const effectiveRole = normalizeRole(row.role_id || caller.role);
    return NextResponse.json(
      {
        id: row.id,
        fullName: row.full_name || '',
        email: row.email || caller.email || '',
        company: row.company || '',
        roleId: effectiveRole,
        roleName: row.roles?.name || ROLE_PERMISSIONS[effectiveRole].labelEs,
      },
      { headers: NO_STORE_HEADERS }
    );
  } catch (err: unknown) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to load user profile' },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}

export async function PUT(req: NextRequest) {
  try {
    const caller = resolveCallerIdentity(req);
    if (!caller) {
      return NextResponse.json(
        { error: 'Unauthorized: Valid session required', code: 'UNAUTHORIZED' },
        { status: 401, headers: NO_STORE_HEADERS }
      );
    }
    if (caller.sid) {
      const validation = await validateServerSession(caller.sid, { touch: true });
      if (!validation.valid) {
        return NextResponse.json(
          { error: 'Session revoked or expired', code: 'SESSION_REVOKED' },
          { status: 401, headers: NO_STORE_HEADERS }
        );
      }
    }

    if (caller.role === 'viewer') {
      return NextResponse.json(
        { error: 'Forbidden: Read-only viewer cannot modify profile', code: 'FORBIDDEN_READ_ONLY' },
        { status: 403, headers: NO_STORE_HEADERS }
      );
    }

    let body: Record<string, unknown>;
    try {
      const parsed = await req.json();
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        return NextResponse.json(
          { error: 'Invalid JSON payload' },
          { status: 400, headers: NO_STORE_HEADERS }
        );
      }
      body = parsed as Record<string, unknown>;
    } catch {
      return NextResponse.json(
        { error: 'Invalid JSON payload' },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const requestedRole =
      typeof body.roleId === 'string' && body.roleId.trim() ? normalizeRole(body.roleId) : undefined;
    const requestedId = typeof body.id === 'string' && body.id.trim() ? body.id.trim() : undefined;

    if (caller.role !== 'super_admin') {
      if (requestedId === 'admin-default' || (requestedId && caller.userId && requestedId !== caller.userId)) {
        return NextResponse.json(
          { error: 'Forbidden: Cannot modify another user profile', code: 'FORBIDDEN_SUPER_ADMIN' },
          { status: 403, headers: NO_STORE_HEADERS }
        );
      }
      if (requestedRole && requestedRole !== caller.role) {
        return NextResponse.json(
          {
            error: 'Forbidden: Only Super Admin can change user roles',
            code: 'FORBIDDEN_ROLE_ESCALATION',
          },
          { status: 403, headers: NO_STORE_HEADERS }
        );
      }
    }

    const fullName = typeof body.fullName === 'string' ? body.fullName.trim() : '';
    const company = typeof body.company === 'string' ? body.company.trim() : '';
    const targetId =
      caller.role === 'super_admin' ? requestedId || caller.userId || 'admin-default' : caller.userId;

    if (!targetId) {
      return NextResponse.json(
        { error: 'Unable to determine profile identifier for session', code: 'BAD_REQUEST' },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const effectiveEmail =
      caller.role === 'super_admin' && typeof body.email === 'string' && body.email.trim()
        ? body.email.trim().toLowerCase()
        : caller.email || '';

    const effectiveRoleId =
      caller.role === 'super_admin' ? requestedRole || 'super_admin' : caller.role;

    if (effectiveRoleId === 'super_admin' && !isFounderEmail(effectiveEmail)) {
      return NextResponse.json({ error: 'La cuenta de fundador está reservada', code: 'FORBIDDEN_ROLE_ESCALATION' }, { status: 403, headers: NO_STORE_HEADERS });
    }

    const payload: Record<string, unknown> = {
      id: targetId,
      full_name: fullName,
      company,
      role_id: effectiveRoleId,
      updated_at: new Date().toISOString(),
    };
    if (effectiveEmail) {
      payload.email = effectiveEmail;
    }

    const { data, error } = await supabase
      .from('user_profiles')
      .upsert(payload, { onConflict: 'id' })
      .select('id, full_name, email, company, role_id')
      .single();

    if (error) {
      console.error('Error saving user profile to Supabase:', error);
      throw error;
    }

    return NextResponse.json(
      {
        id: data.id,
        fullName: data.full_name,
        email: data.email,
        company: data.company,
        roleId: data.role_id,
      },
      { headers: NO_STORE_HEADERS }
    );
  } catch (err: unknown) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to update user profile' },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}

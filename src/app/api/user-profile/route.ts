import { isFounderEmail } from '@/core/security/founder';
import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/core/supabase/client';

export async function GET(req: NextRequest) {
  const email = req.headers.get('x-user-email');
  const role = req.headers.get('x-user-role');
  if (!email || !role) return NextResponse.json({ error: 'Iniciá sesión' }, { status: 401 });
  if (role !== 'super_admin' || !isFounderEmail(email)) {
    return NextResponse.json({ id: req.headers.get('x-user-id'), email, fullName: email.split('@')[0],
      roleId: role, roleName: role, company: '' }, { headers: { 'Cache-Control': 'no-store' } });
  }
  try {
    const { data, error } = await supabase
      .from('user_profiles')
      .select('*, roles:role_id(name, description)')
      .eq('id', 'admin-default')
      .maybeSingle();

    if (error || !data) {
      return NextResponse.json({
        id: 'admin-default',
        fullName: 'Marco Iparraguirre',
        email: 'marcos@vectrasystems.com.ar',
        company: 'Vectra Systems',
        roleId: 'super_admin',
        roleName: 'Super Admin'
      });
    }

    return NextResponse.json({
      id: data.id,
      fullName: data.full_name,
      email: data.email,
      company: data.company,
      roleId: data.role_id,
      roleName: (Array.isArray(data.roles) ? data.roles[0]?.name : data.roles?.name) || data.role_id
    });
  } catch (err: unknown) {
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Operation failed' }, { status: 500 });
  }
}

export async function PUT(req: NextRequest) {
  try {
    const body = await req.json();
    const { fullName, email, company, roleId } = body;
    if (req.headers.get('x-user-role') !== 'super_admin' || !isFounderEmail(req.headers.get('x-user-email')) ||
        typeof email !== 'string' || !isFounderEmail(email) || roleId !== 'super_admin') {
      return NextResponse.json({ error: 'Acceso reservado al fundador' }, { status: 403 });
    }

    const { data, error } = await supabase
      .from('user_profiles')
      .upsert({
        id: 'admin-default',
        full_name: fullName,
        email,
        company,
        role_id: roleId,
        updated_at: new Date().toISOString()
      })
      .select()
      .single();

    if (error) {
      console.error('Error saving user profile to Supabase:', error);
      throw error;
    }

    return NextResponse.json({
      id: data.id,
      fullName: data.full_name,
      email: data.email,
      company: data.company,
      roleId: data.role_id
    });
  } catch (err: unknown) {
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Operation failed' }, { status: 500 });
  }
}

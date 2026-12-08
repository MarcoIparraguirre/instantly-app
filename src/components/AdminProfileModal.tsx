'use client';

import React, { useState, useEffect } from 'react';
import {
  User,
  Mail,
  Building,
  ShieldCheck,
  X,
  Check,
  Database,
  Lock,
} from 'lucide-react';
import { useAdminProfile, calculateInitials, AdminProfile } from '@/context/AdminProfileContext';
import { useAuth, AuthUser } from '@/context/AuthContext';
import { useLanguage } from '@/context/LanguageContext';
import { useFeedback } from '@/context/FeedbackContext';
import { ROLE_PERMISSIONS, UserRole, normalizeRole } from '@/types';

interface RoleOption {
  id: string;
  name: string;
  description: string;
}

interface AdminProfileFormProps {
  user: AuthUser | null;
  profile: AdminProfile;
  roles: RoleOption[];
  isEs: boolean;
  onClose: () => void;
  onSaveProfile: (updates: Partial<AdminProfile>) => void;
  onSwitchRole: (role: UserRole) => void;
}

function AdminProfileForm({
  user,
  profile,
  roles,
  isEs,
  onClose,
  onSaveProfile,
  onSwitchRole,
}: AdminProfileFormProps) {
  const { showToast } = useFeedback();
  const effectiveRole = normalizeRole(user?.role || profile.roleId);
  const canEditRole = effectiveRole === 'super_admin';

  const [name, setName] = useState(user?.fullName || profile.name);
  const [email, setEmail] = useState(user?.email || profile.email);
  const [company, setCompany] = useState(user?.company || profile.company);
  const [roleId, setRoleId] = useState<string>(effectiveRole);
  const [savedSuccess, setSavedSuccess] = useState(false);

  const normalizedSelectedRole = normalizeRole(canEditRole ? roleId : effectiveRole);
  const roleConfig = ROLE_PERMISSIONS[normalizedSelectedRole];
  const currentRoleObj = roles.find((r) => r.id === normalizedSelectedRole) || {
    id: normalizedSelectedRole,
    name: isEs ? roleConfig.labelEs : roleConfig.labelEn,
    description: isEs ? roleConfig.descriptionEs : roleConfig.descriptionEn,
  };

  const previewInitials = calculateInitials(name);

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    const targetRole = canEditRole ? normalizeRole(roleId) : effectiveRole;
    const savedName = name.trim() || 'Marco Iparraguirre';
    const savedEmail = email.trim() || 'marcos@vectrasystems.com.ar';
    const savedCompany = company.trim() || 'Vectra Systems';

    onSaveProfile({
      name: savedName,
      email: savedEmail,
      company: savedCompany,
      role: currentRoleObj.name,
      roleId: targetRole,
    });
    if (canEditRole) {
      onSwitchRole(targetRole);
    }
    showToast({
      title: isEs ? 'Perfil actualizado' : 'Profile saved',
      description: `${savedName} • ${currentRoleObj.name}`,
      variant: 'success',
    });
    setSavedSuccess(true);
    setTimeout(() => {
      setSavedSuccess(false);
      onClose();
    }, 650);
  };

  return (
    <div
      onClick={(e) => e.stopPropagation()}
      className="bg-white border border-[#D6E2DC] rounded-2xl w-full max-w-lg shadow-md overflow-hidden flex flex-col text-[#14213D]"
    >
      {/* Modal Header */}
      <div className="px-6 py-5 border-b border-[#D6E2DC] flex items-center justify-between bg-white">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-[#E6F6EE] border border-[#B3E2CA] flex items-center justify-center text-[#14213D]">
            <ShieldCheck className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-base font-bold text-[#14213D] leading-tight">
              {isEs ? 'Mi Perfil y Permisos' : 'My Profile & Permissions'}
            </h3>
            <p className="text-xs text-[#475D54]">
              {isEs
                ? 'Identidad de tu sesión y nivel de acceso activo'
                : 'Your session identity and active access level'}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label={isEs ? 'Cerrar' : 'Close'}
          className="p-1.5 text-[#475D54] hover:text-[#14213D] hover:bg-[#ECF2EF] rounded-lg transition cursor-pointer"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {/* Modal Form */}
      <form onSubmit={handleSave} className="p-6 space-y-5">
        {/* Flat Identity Strip */}
        <div className="flex items-center gap-3 pb-4 border-b border-[#D6E2DC]">
          <div className="w-11 h-11 rounded-xl bg-[#14213D] flex items-center justify-center text-[#5EE8A5] font-mono font-bold text-base tracking-tight shrink-0">
            {previewInitials}
          </div>
          <div className="flex-1 min-w-0">
            <div className="text-sm font-bold text-[#14213D] flex items-center gap-2">
              <span className="truncate">{name || (isEs ? 'Tu Nombre' : 'Your Name')}</span>
              <span className="text-[10px] font-mono bg-[#E6F6EE] text-[#14213D] border border-[#B3E2CA] px-2 py-0.5 rounded-lg font-bold uppercase shrink-0">
                {currentRoleObj.name}
              </span>
            </div>
            <div className="text-xs text-[#475D54] font-mono mt-0.5 truncate">
              {email || 'admin@tudominio.com'}
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {/* Full Name */}
          <div>
            <label className="block text-xs font-semibold text-[#475D54] mb-1.5 flex items-center gap-1.5">
              <User className="w-3.5 h-3.5 text-[#14213D]" />
              <span>{isEs ? 'Nombre Completo' : 'Full Name'}</span>
            </label>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Marco Iparraguirre"
              className="w-full bg-[#F5F8F6] border border-[#D6E2DC] focus:border-[#0D9E59] rounded-lg px-3.5 py-2 text-sm text-[#14213D] placeholder-[#475D54]/60 focus:outline-none transition"
            />
          </div>

          {/* Company / Brand Name */}
          <div>
            <label className="block text-xs font-semibold text-[#475D54] mb-1.5 flex items-center gap-1.5">
              <Building className="w-3.5 h-3.5 text-[#475D54]" />
              <span>{isEs ? 'Empresa / Agencia' : 'Company / Agency'}</span>
            </label>
            <input
              type="text"
              value={company}
              onChange={(e) => setCompany(e.target.value)}
              placeholder="Vectra Systems"
              className="w-full bg-[#F5F8F6] border border-[#D6E2DC] focus:border-[#0D9E59] rounded-lg px-3.5 py-2 text-sm text-[#14213D] placeholder-[#475D54]/60 focus:outline-none transition"
            />
          </div>

          {/* Email Address (full width so long emails don't truncate) */}
          <div className="md:col-span-2">
            <label className="block text-xs font-semibold text-[#475D54] mb-1.5 flex items-center gap-1.5">
              <Mail className="w-3.5 h-3.5 text-[#475D54]" />
              <span>{isEs ? 'Correo Electrónico' : 'Email Address'}</span>
            </label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="marcos@vectrasystems.com.ar"
              className="w-full bg-[#F5F8F6] border border-[#D6E2DC] focus:border-[#0D9E59] rounded-lg px-3.5 py-2 text-sm font-mono text-[#14213D] placeholder-[#475D54]/60 focus:outline-none transition"
            />
          </div>

          {/* Role / Permissions: Editable ONLY for super_admin */}
          <div className="md:col-span-2">
            <label className="block text-xs font-semibold text-[#475D54] mb-1.5 flex items-center gap-1.5">
              <Database className="w-3.5 h-3.5 text-[#14213D]" />
              <span>{isEs ? 'Rol Asignado' : 'Assigned Role'}</span>
            </label>

            {canEditRole ? (
              <select
                value={roleId}
                onChange={(e) => setRoleId(e.target.value)}
                className="w-full bg-[#F5F8F6] border border-[#D6E2DC] focus:border-[#0D9E59] rounded-lg px-3 py-2 text-sm text-[#14213D] focus:outline-none transition cursor-pointer"
              >
                {roles.length > 0 ? (
                  roles.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name}
                    </option>
                  ))
                ) : (
                  <>
                    <option value="super_admin">Super Admin</option>
                    <option value="admin">Admin Agencia</option>
                    <option value="campaign_manager">Gestor de Campañas</option>
                    <option value="viewer">Solo Lectura</option>
                  </>
                )}
              </select>
            ) : (
              <div className="w-full bg-[#F5F8F6] border border-[#D6E2DC] rounded-lg px-3.5 py-2 text-xs text-[#475D54] flex items-center justify-between gap-2 select-none">
                <span className="font-semibold text-[#14213D] truncate">
                  {currentRoleObj.name}
                </span>
                <Lock className="w-3.5 h-3.5 text-[#6E8279] shrink-0" />
              </div>
            )}
          </div>
        </div>

        {/* Inline Role Description Note */}
        <div className="pt-3 border-t border-[#D6E2DC] text-[11px] text-[#475D54] leading-relaxed space-y-1">
          <p>
            <span className="font-semibold text-[#14213D]">{currentRoleObj.name}:</span>{' '}
            {currentRoleObj.description}
          </p>
          {!canEditRole && (
            <p className="text-[#475D54]">
              {isEs
                ? 'Solo el Administrador de la Agencia o el Super Admin pueden modificar roles desde "Mi Equipo".'
                : 'Only the Agency Admin or Super Admin can modify roles in "My Team".'}
            </p>
          )}
        </div>

        {/* Action Buttons */}
        <div className="flex items-center justify-end gap-3 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-xs font-semibold text-[#14213D] bg-[#ECF2EF] hover:bg-[#D6E2DC] border border-[#D6E2DC] rounded-lg transition cursor-pointer"
          >
            {isEs ? 'Cancelar' : 'Cancel'}
          </button>
          <button
            type="submit"
            disabled={savedSuccess}
            className="flex items-center gap-2 bg-[#14213D] hover:bg-[#1D2F54] text-white font-semibold px-5 py-2 rounded-lg text-xs transition disabled:opacity-50 cursor-pointer"
          >
            {savedSuccess ? (
              <>
                <Check className="w-4 h-4 text-[#5EE8A5]" />
                <span>{isEs ? 'Guardado Exitoso' : 'Saved Successfully'}</span>
              </>
            ) : (
              <span>{isEs ? 'Guardar Cambios' : 'Save Changes'}</span>
            )}
          </button>
        </div>
      </form>
    </div>
  );
}

export default function AdminProfileModal() {
  const { profile, updateProfile, isProfileModalOpen, setIsProfileModalOpen } = useAdminProfile();
  const { user, switchRole } = useAuth();
  const { language } = useLanguage();
  const isEs = language === 'es';

  const [roles, setRoles] = useState<RoleOption[]>([]);

  // Escape key dismissal
  useEffect(() => {
    if (!isProfileModalOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setIsProfileModalOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isProfileModalOpen, setIsProfileModalOpen]);

  // Load roles lazily only when modal opens (avoids unauthenticated 401s on initial boot)
  useEffect(() => {
    if (!isProfileModalOpen || roles.length > 0) return;
    let active = true;
    fetch('/api/roles')
      .then((res) => (res.ok ? res.json() : []))
      .then((data) => {
        if (active && Array.isArray(data) && data.length > 0) {
          setRoles(data);
        }
      })
      .catch((err) => console.error('Error fetching roles:', err));
    return () => {
      active = false;
    };
  }, [isProfileModalOpen, roles.length]);

  if (!isProfileModalOpen) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={isEs ? 'Mi Perfil y Permisos' : 'My Profile & Permissions'}
      onClick={() => setIsProfileModalOpen(false)}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
    >
      <AdminProfileForm
        key={`${user?.id || 'anon'}:${user?.email || profile.email}:${user?.role || profile.roleId}`}
        user={user}
        profile={profile}
        roles={roles}
        isEs={isEs}
        onClose={() => setIsProfileModalOpen(false)}
        onSaveProfile={updateProfile}
        onSwitchRole={switchRole}
      />
    </div>
  );
}

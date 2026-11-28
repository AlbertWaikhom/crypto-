'use client';

import * as React from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  AlertCircle,
  Camera,
  CheckCircle2,
  Globe,
  Hash,
  Mail,
  Pencil,
  Phone,
  Trash2,
  User,
  X,
} from 'lucide-react';
import { Button, CopyButton, StatusBadge } from '@navrix/ui';
import { apiRequest, ClientApiError } from '../../../../lib/api';
import { useUiStore } from '../../../../store/ui-store';
import styles from '../settings.module.css';

function getInitials(name) {
  const clean = String(name || 'N').trim();
  const parts = clean.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  return clean.slice(0, 2).toUpperCase();
}

const COUNTRY_SUGGESTIONS = [
  'United States',
  'United Kingdom',
  'United Arab Emirates',
  'Canada',
  'Singapore',
  'India',
  'Germany',
  'France',
  'Australia',
  'Switzerland',
  'Japan',
];

export function PersonalInfoCard({ me, loading }) {
  const queryClient = useQueryClient();
  const { user, accessToken, setSession } = useUiStore();
  const fileInputRef = React.useRef(null);

  const [editOpen, setEditOpen] = React.useState(false);
  const [nameInput, setNameInput] = React.useState('');
  const [phoneInput, setPhoneInput] = React.useState('');
  const [countryInput, setCountryInput] = React.useState('');
  const [savingProfile, setSavingProfile] = React.useState(false);
  const [profileErr, setProfileErr] = React.useState('');
  const [profileMsg, setProfileMsg] = React.useState('');

  const [avatarBusy, setAvatarBusy] = React.useState(false);
  const [avatarErr, setAvatarErr] = React.useState('');

  const syncUserSession = (updatedMe) => {
    if (updatedMe && user && accessToken) {
      setSession(accessToken, {
        ...user,
        name: updatedMe.name,
        phone: updatedMe.phone,
        country: updatedMe.country,
        avatarUrl: updatedMe.avatarUrl,
      });
    }
  };

  const handleOpenEdit = () => {
    setNameInput(me?.name || '');
    setPhoneInput(me?.phone || '');
    setCountryInput(me?.country || '');
    setProfileErr('');
    setEditOpen(true);
  };

  const handleSaveProfile = async (e) => {
    e.preventDefault();
    setProfileErr('');
    setProfileMsg('');
    setSavingProfile(true);
    try {
      const updated = await apiRequest('/users/me', {
        method: 'PATCH',
        body: JSON.stringify({
          name: nameInput.trim(),
          phone: phoneInput.trim(),
          country: countryInput.trim(),
        }),
      });
      syncUserSession(updated);
      await queryClient.invalidateQueries({ queryKey: ['users-me'] });
      setEditOpen(false);
      setProfileMsg('Personal information updated.');
    } catch (err) {
      setProfileErr(err instanceof ClientApiError ? err.message : 'Unable to save profile.');
    } finally {
      setSavingProfile(false);
    }
  };

  const handleFileChange = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setAvatarErr('');
    setProfileMsg('');

    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
      setAvatarErr('Please choose a PNG, JPEG, or WebP image.');
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      setAvatarErr('Profile photo must be smaller than 2 MB.');
      return;
    }

    setAvatarBusy(true);
    try {
      const imageBase64 = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = () => reject(new Error('Failed to read image file.'));
        reader.readAsDataURL(file);
      });

      const updated = await apiRequest('/users/me/avatar', {
        method: 'POST',
        body: JSON.stringify({ imageBase64 }),
      });
      syncUserSession(updated);
      await queryClient.invalidateQueries({ queryKey: ['users-me'] });
      setProfileMsg('Profile photo updated.');
    } catch (err) {
      setAvatarErr(err instanceof ClientApiError ? err.message : 'Failed to upload profile photo.');
    } finally {
      setAvatarBusy(false);
    }
  };

  const handleRemoveAvatar = async () => {
    setAvatarBusy(true);
    setAvatarErr('');
    try {
      const updated = await apiRequest('/users/me/avatar', { method: 'DELETE' });
      syncUserSession(updated);
      await queryClient.invalidateQueries({ queryKey: ['users-me'] });
      setProfileMsg('Profile photo removed.');
    } catch (err) {
      setAvatarErr(err instanceof ClientApiError ? err.message : 'Failed to remove profile photo.');
    } finally {
      setAvatarBusy(false);
    }
  };

  const initials = getInitials(me?.name || user?.name);

  return (
    <section className={styles.card} aria-labelledby="personal-info-heading">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-2.5 min-w-0">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-amber-400/25 bg-amber-500/10 text-amber-400">
            <User className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <h2 id="personal-info-heading" className="text-base font-bold text-slate-100">
              Personal Information
            </h2>
            <p className="text-xs text-slate-400">
              Your basic account details and identity information.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={handleOpenEdit}
          disabled={loading}
          className="inline-flex items-center gap-1.5 rounded-xl border border-white/[0.12] bg-white/[0.03] px-3 py-1.5 text-xs font-semibold text-slate-200 transition-colors hover:border-amber-400/50 hover:text-amber-300 disabled:opacity-40 cursor-pointer"
        >
          <Pencil className="h-3.5 w-3.5" />
          <span>Edit Profile</span>
        </button>
      </div>

      {profileMsg ? (
        <div className="mt-3 flex items-center justify-between gap-2 rounded-xl border border-emerald-500/35 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-300">
          <span className="flex items-center gap-1.5">
            <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
            {profileMsg}
          </span>
          <button
            type="button"
            onClick={() => setProfileMsg('')}
            className="text-[11px] font-bold hover:text-white"
          >
            Dismiss
          </button>
        </div>
      ) : null}

      {avatarErr ? (
        <div className="mt-3 flex items-center gap-2 rounded-xl border border-rose-500/35 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
          <AlertCircle className="h-3.5 w-3.5 shrink-0" />
          <span>{avatarErr}</span>
        </div>
      ) : null}

      {loading ? (
        <div className="mt-5 flex flex-col sm:flex-row gap-5 animate-pulse">
          <div className="h-20 w-20 sm:h-24 sm:w-24 shrink-0 rounded-full bg-white/10" />
          <div className="flex-1 space-y-3">
            <div className="h-4 w-3/4 rounded bg-white/10" />
            <div className="h-4 w-2/3 rounded bg-white/10" />
            <div className="h-4 w-1/2 rounded bg-white/10" />
            <div className="h-4 w-1/3 rounded bg-white/10" />
          </div>
        </div>
      ) : (
        <div className="mt-5 flex flex-col gap-5 sm:flex-row sm:items-center">
          {/* Avatar + Camera Upload */}
          <div className="flex flex-col items-center gap-2 shrink-0">
            <div className="relative">
              <div className="flex h-20 w-20 sm:h-24 sm:w-24 items-center justify-center overflow-hidden rounded-full border-2 border-amber-400/50 bg-gradient-to-br from-[#2a210f] via-[#17130a] to-[#0a0c10] text-2xl font-extrabold text-amber-300">
                {me?.avatarUrl ? (
                  <img
                    src={me.avatarUrl}
                    alt={me.name || 'Profile picture'}
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <span>{initials}</span>
                )}
              </div>

              <button
                type="button"
                disabled={avatarBusy}
                onClick={() => fileInputRef.current?.click()}
                aria-label="Upload profile picture"
                title="Upload or replace profile photo"
                className="absolute -bottom-1 -right-1 flex h-8 w-8 items-center justify-center rounded-full border border-amber-400/60 bg-[#0e1118] text-amber-300 shadow hover:bg-amber-500 hover:text-slate-950 transition-colors cursor-pointer disabled:opacity-50"
              >
                <Camera className="h-3.5 w-3.5" />
              </button>

              <input
                ref={fileInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                onChange={handleFileChange}
                className="hidden"
              />
            </div>

            {me?.avatarUrl ? (
              <button
                type="button"
                disabled={avatarBusy}
                onClick={handleRemoveAvatar}
                className="inline-flex items-center gap-1 text-[11px] text-slate-400 hover:text-rose-300 cursor-pointer"
              >
                <Trash2 className="h-3 w-3" />
                <span>Remove</span>
              </button>
            ) : (
              <span className="text-[10px] text-slate-500">PNG / JPG · Max 2 MB</span>
            )}
          </div>

          {/* Identity Fields */}
          <dl className="grid flex-1 min-w-0 gap-2.5 text-xs">
            <div className="grid grid-cols-[110px_minmax(0,1fr)] items-center gap-2">
              <dt className="flex items-center gap-1.5 text-slate-400">
                <User className="h-3.5 w-3.5 shrink-0 text-slate-500" />
                <span>Full Name</span>
              </dt>
              <dd className="truncate font-semibold text-slate-100">{me?.name || '—'}</dd>
            </div>

            <div className="grid grid-cols-[110px_minmax(0,1fr)] items-center gap-2">
              <dt className="flex items-center gap-1.5 text-slate-400">
                <Mail className="h-3.5 w-3.5 shrink-0 text-slate-500" />
                <span>Email</span>
              </dt>
              <dd className="flex items-center gap-1.5 min-w-0 text-slate-200">
                <span className="truncate">{me?.email || '—'}</span>
                {me?.emailVerified ? (
                  <CheckCircle2
                    className="h-3.5 w-3.5 shrink-0 text-emerald-400"
                    title="Email verified"
                  />
                ) : null}
              </dd>
            </div>

            <div className="grid grid-cols-[110px_minmax(0,1fr)] items-center gap-2">
              <dt className="flex items-center gap-1.5 text-slate-400">
                <Phone className="h-3.5 w-3.5 shrink-0 text-slate-500" />
                <span>Phone</span>
              </dt>
              <dd className="truncate text-slate-200">
                {me?.phone || <span className="text-slate-500 italic">Not provided</span>}
              </dd>
            </div>

            <div className="grid grid-cols-[110px_minmax(0,1fr)] items-center gap-2">
              <dt className="flex items-center gap-1.5 text-slate-400">
                <Globe className="h-3.5 w-3.5 shrink-0 text-slate-500" />
                <span>Country</span>
              </dt>
              <dd className="truncate text-slate-200">
                {me?.country || <span className="text-slate-500 italic">Not set</span>}
              </dd>
            </div>

            <div className="grid grid-cols-[110px_minmax(0,1fr)] items-center gap-2">
              <dt className="flex items-center gap-1.5 text-slate-400">
                <Hash className="h-3.5 w-3.5 shrink-0 text-slate-500" />
                <span>User ID</span>
              </dt>
              <dd className="flex flex-wrap items-center gap-2">
                <span className="rounded-md border border-amber-400/30 bg-amber-500/10 px-2 py-0.5 font-mono text-[11px] font-bold text-amber-300">
                  {me?.uid || '—'}
                </span>
                {me?.uid ? <CopyButton value={me.uid} /> : null}
                <StatusBadge status={me?.status || 'ACTIVE'} />
              </dd>
            </div>
          </dl>
        </div>
      )}

      {/* Edit Profile Modal */}
      {editOpen ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="edit-profile-modal-title"
          onClick={() => !savingProfile && setEditOpen(false)}
        >
          <div
            className="w-full max-w-md rounded-2xl border border-amber-500/25 bg-[#0e1118] p-5 sm:p-6 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3 border-b border-white/[0.08] pb-3.5">
              <div>
                <h3 id="edit-profile-modal-title" className="text-base font-bold text-slate-100">
                  Edit Personal Information
                </h3>
                <p className="mt-0.5 text-xs text-slate-400">
                  Email and User ID are locked to protect account ownership.
                </p>
              </div>
              <button
                type="button"
                disabled={savingProfile}
                onClick={() => setEditOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-white/5 hover:text-slate-100"
                aria-label="Close modal"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {profileErr ? (
              <div className="mt-3 flex items-start gap-2 rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-300">
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                <span>{profileErr}</span>
              </div>
            ) : null}

            <form onSubmit={handleSaveProfile} className="mt-4 space-y-3.5">
              <div>
                <label htmlFor="edit-profile-name" className={styles.label}>
                  Full Name
                </label>
                <input
                  id="edit-profile-name"
                  type="text"
                  required
                  minLength={2}
                  maxLength={100}
                  value={nameInput}
                  onChange={(e) => setNameInput(e.target.value)}
                  className={styles.input}
                />
              </div>

              <div>
                <label htmlFor="edit-profile-email" className={styles.label}>
                  Registered Email (Protected)
                </label>
                <input
                  id="edit-profile-email"
                  type="email"
                  disabled
                  value={me?.email || ''}
                  className={styles.input}
                />
              </div>

              <div>
                <label htmlFor="edit-profile-phone" className={styles.label}>
                  Phone Number
                </label>
                <input
                  id="edit-profile-phone"
                  type="tel"
                  value={phoneInput}
                  onChange={(e) => setPhoneInput(e.target.value)}
                  placeholder="+1 (555) 000-0000"
                  className={styles.input}
                />
              </div>

              <div>
                <label htmlFor="edit-profile-country" className={styles.label}>
                  Country of Residence
                </label>
                <input
                  id="edit-profile-country"
                  type="text"
                  list="navrix-country-options"
                  maxLength={80}
                  value={countryInput}
                  onChange={(e) => setCountryInput(e.target.value)}
                  placeholder="Select or enter your country"
                  className={styles.input}
                />
                <datalist id="navrix-country-options">
                  {COUNTRY_SUGGESTIONS.map((c) => (
                    <option key={c} value={c} />
                  ))}
                </datalist>
              </div>

              <div className="flex justify-end gap-2.5 pt-2">
                <Button
                  type="button"
                  variant="ghost"
                  disabled={savingProfile}
                  onClick={() => setEditOpen(false)}
                >
                  Cancel
                </Button>
                <Button type="submit" variant="gold" isLoading={savingProfile}>
                  Save Changes
                </Button>
              </div>
            </form>
          </div>
        </div>
      ) : null}
    </section>
  );
}

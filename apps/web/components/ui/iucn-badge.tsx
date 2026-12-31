'use client';

import React from 'react';
import { ShieldAlert, Users, Truck, AlertTriangle, ShieldCheck } from 'lucide-react';

export type IUCNCategory = 'CR' | 'EN' | 'VU' | 'NT' | 'LC' | 'DD' | 'NE';

const IUCN_CONFIG: Record<IUCNCategory, { label: string; full: string; bg: string; text: string; border: string }> = {
  CR: {
    label: 'CR',
    full: 'Critically Endangered',
    bg: 'bg-red-700 hover:bg-red-800',
    text: 'text-white',
    border: 'border-red-800/40',
  },
  EN: {
    label: 'EN',
    full: 'Endangered',
    bg: 'bg-orange-700 hover:bg-orange-800',
    text: 'text-white',
    border: 'border-orange-800/40',
  },
  VU: {
    label: 'VU',
    full: 'Vulnerable',
    bg: 'bg-amber-400 hover:bg-amber-500',
    text: 'text-zinc-950 font-bold',
    border: 'border-amber-500/60',
  },
  NT: {
    label: 'NT',
    full: 'Near Threatened',
    bg: 'bg-teal-700 hover:bg-teal-800',
    text: 'text-white',
    border: 'border-teal-800/40',
  },
  LC: {
    label: 'LC',
    full: 'Least Concern',
    bg: 'bg-accent-forest hover:bg-accent-forest/90',
    text: 'text-white',
    border: 'border-accent-forest/60',
  },
  DD: {
    label: 'DD',
    full: 'Data Deficient',
    bg: 'bg-slate-700 hover:bg-slate-800',
    text: 'text-white',
    border: 'border-slate-800/40',
  },
  NE: {
    label: 'NE',
    full: 'Not Evaluated',
    bg: 'bg-zinc-700 hover:bg-zinc-800',
    text: 'text-white',
    border: 'border-zinc-800/40',
  },
};

interface IUCNBadgeProps {
  status?: string | null;
  size?: 'xs' | 'sm' | 'md';
  showLabel?: boolean;
}

export function IUCNBadge({ status, size = 'sm', showLabel = false }: IUCNBadgeProps) {
  if (!status) return null;
  const upper = status.toUpperCase().trim() as IUCNCategory;
  const config = IUCN_CONFIG[upper];
  if (!config) return null;

  const sizeClass = size === 'xs' 
    ? 'text-[9px] px-1 py-0.5' 
    : size === 'sm' 
    ? 'text-[10px] px-1.5 py-0.5' 
    : 'text-xs px-2 py-0.5';

  return (
    <span
      title={`IUCN Red List: ${config.full}`}
      className={`inline-flex items-center gap-1 font-mono font-semibold rounded tracking-wider border shadow-sm transition-colors ${config.bg} ${config.text} ${config.border} ${sizeClass}`}
    >
      <span>{config.label}</span>
      {showLabel && <span className="font-sans font-normal text-[11px] opacity-90">({config.full})</span>}
    </span>
  );
}

interface HumanActivityBadgeProps {
  activity?: {
    detected?: boolean;
    type?: 'person' | 'vehicle' | 'both' | null;
    triage_status?: 'routine_staff' | 'unverified' | 'flagged' | 'dismissed' | string;
    person_count?: number;
    vehicle_count?: number;
  } | null;
  triageStatus?: 'routine_staff' | 'unverified' | 'flagged' | 'dismissed' | string;
  type?: 'person' | 'vehicle' | 'both' | null;
  size?: 'xs' | 'sm' | 'md';
  className?: string;
}

export function HumanActivityBadge({ activity, triageStatus, type, size = 'sm', className = '' }: HumanActivityBadgeProps) {
  // Only render if human activity was explicitly detected or triageStatus is set
  if (!triageStatus && (!activity || !activity.detected)) {
    return null;
  }

  const status = triageStatus || activity?.triage_status || 'unverified';
  const actType = type || activity?.type;
  const isVehicle = actType === 'vehicle' || actType === 'both';
  const sizeClass = size === 'xs' 
    ? 'text-[9px] px-1 py-0.5' 
    : size === 'sm' 
    ? 'text-[10px] px-1.5 py-0.5' 
    : 'text-xs px-2 py-0.5';

  if (status === 'routine_staff') {
    return (
      <span
        title="Routine Staff / Field Research Patrol (Daylight Operating Hours)"
        className={`inline-flex items-center gap-1 rounded-sm font-medium bg-sky-500/15 text-sky-800 dark:text-sky-300 border border-sky-600/30 shrink-0 ${sizeClass} ${className}`}
      >
        {isVehicle ? <Truck className="w-2.5 h-2.5 shrink-0" /> : <Users className="w-2.5 h-2.5 shrink-0" />}
        <span>Field Staff</span>
      </span>
    );
  }

  if (status === 'flagged') {
    return (
      <span
        title="Security Alert: Flagged suspicious human or vehicle activity"
        className={`inline-flex items-center gap-1 rounded-sm font-semibold bg-red-700 text-white border border-red-800 shadow-xs shrink-0 ${sizeClass} ${className}`}
      >
        <ShieldAlert className="w-2.5 h-2.5 text-white shrink-0" />
        <span>Flagged Alert</span>
      </span>
    );
  }

  if (status === 'dismissed') {
    return (
      <span
        title="Human activity reviewed and cleared"
        className={`inline-flex items-center gap-1 rounded-sm font-medium bg-zinc-500/15 text-zinc-700 dark:text-zinc-300 border border-zinc-500/30 shrink-0 ${sizeClass} ${className}`}
      >
        <ShieldCheck className="w-2.5 h-2.5 shrink-0" />
        <span>Cleared</span>
      </span>
    );
  }

  // Default: unverified human activity detected
  return (
    <span
      title="Unverified Human Activity: Detected outside routine operating hours or pending triage"
      className={`inline-flex items-center gap-1 rounded-sm font-medium bg-amber-500/15 text-amber-800 dark:text-amber-300 border border-amber-600/35 shrink-0 ${sizeClass} ${className}`}
    >
      <AlertTriangle className="w-2.5 h-2.5 shrink-0" />
      <span>Human Activity</span>
    </span>
  );
}

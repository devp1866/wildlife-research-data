'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { User, Settings, ShieldAlert, Lock, FolderOpen, Users } from 'lucide-react';

const navSections = [
  {
    label: 'Account',
    links: [
      { href: '/settings/profile', icon: User, label: 'Profile' },
      { href: '/settings/security', icon: Lock, label: 'Security & 2FA' },
      { href: '/settings/projects', icon: FolderOpen, label: 'My Projects' },
    ],
  },
  {
    label: 'Active Project',
    links: [
      { href: '/settings/members', icon: Users, label: 'Members & Invites' },
    ],
  },
  {
    label: 'Help & Support',
    links: [
      { href: '/about-us', icon: ShieldAlert, label: 'About Platform' },
      { href: '/support', icon: Settings, label: 'Contact Support' },
    ],
  },
];

export default function SettingsLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();

  return (
    <div className="flex-1 flex flex-col min-w-0 min-h-0 bg-base text-foreground h-full">
      <div className="h-14 border-b border-border-subtle bg-surface flex items-center px-6 shrink-0">
        <h1 className="font-heading font-bold text-lg">Settings</h1>
      </div>
      <div className="flex-1 flex min-h-0">
        {/* Sidebar nav */}
        <div className="w-64 border-r border-border-subtle bg-surface/30 p-4 space-y-1 shrink-0">
          {navSections.map(section => (
            <div key={section.label}>
              <div className="pb-1 px-3 pt-3 first:pt-0">
                <h3 className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                  {section.label}
                </h3>
              </div>
              {section.links.map(({ href, icon: Icon, label }) => {
                const isActive = pathname === href || pathname.startsWith(href + '/');
                return (
                  <Link
                    key={href}
                    href={href}
                    className={`flex items-center gap-2 px-3 py-2 rounded-md text-sm transition-colors ${
                      isActive
                        ? 'bg-accent-forest/10 text-accent-forest font-medium'
                        : 'text-muted-foreground hover:bg-surface-sunken hover:text-foreground'
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    {label}
                  </Link>
                );
              })}
            </div>
          ))}
        </div>

        {/* Page content */}
        <div className="flex-1 overflow-y-auto scroll-smooth p-6">
          {children}
        </div>
      </div>
    </div>
  );
}

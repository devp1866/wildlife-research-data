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

const allLinks = navSections.flatMap((s) => s.links);

export default function SettingsLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();

  return (
    <div className="flex-1 flex flex-col min-w-0 min-h-0 bg-base text-foreground h-full">
      <div className="h-14 border-b border-border-subtle bg-surface flex items-center px-4 sm:px-6 shrink-0">
        <h1 className="font-heading font-bold text-lg">Settings</h1>
      </div>

      {/* Mobile horizontal tab strip (replaces double sidebar on < md) */}
      <nav
        aria-label="Settings sections"
        className="md:hidden border-b border-border-subtle bg-surface px-3 py-2 flex items-center gap-1.5 overflow-x-auto no-scrollbar shrink-0"
      >
        {allLinks.map(({ href, icon: Icon, label }) => {
          const isActive = pathname === href || pathname.startsWith(href + '/');
          return (
            <Link
              key={href}
              href={href}
              aria-current={isActive ? 'page' : undefined}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                isActive
                  ? 'bg-accent-forest/12 text-accent-forest border border-accent-forest/25'
                  : 'text-muted-foreground hover:bg-surface-sunken hover:text-foreground border border-transparent'
              }`}
            >
              <Icon className="h-3.5 w-3.5 shrink-0" />
              {label}
            </Link>
          );
        })}
      </nav>

      <div className="flex-1 flex flex-col md:flex-row min-h-0">
        {/* Desktop sidebar nav */}
        <nav
          aria-label="Settings navigation"
          className="hidden md:block w-56 lg:w-64 border-r border-border-subtle bg-surface/50 p-4 space-y-1 shrink-0 overflow-y-auto"
        >
          {navSections.map((section) => (
            <div key={section.label}>
              <div className="pb-1 px-3 pt-3 first:pt-0">
                <h2 className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                  {section.label}
                </h2>
              </div>
              {section.links.map(({ href, icon: Icon, label }) => {
                const isActive = pathname === href || pathname.startsWith(href + '/');
                return (
                  <Link
                    key={href}
                    href={href}
                    aria-current={isActive ? 'page' : undefined}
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
        </nav>

        {/* Page content */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6">
          {children}
        </div>
      </div>
    </div>
  );
}

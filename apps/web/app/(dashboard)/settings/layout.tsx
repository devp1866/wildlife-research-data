
import Link from "next/link";
import { User, Settings, ShieldAlert } from "lucide-react";

export default function SettingsLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex-1 flex flex-col min-w-0 min-h-0 bg-base text-foreground h-full">
      <div className="h-14 border-b border-border-subtle bg-surface flex items-center px-6 shrink-0">
        <h1 className="font-heading font-bold text-lg">Settings</h1>
      </div>
      <div className="flex-1 flex min-h-0">
        <div className="w-64 border-r border-border-subtle bg-surface/30 p-4 space-y-1">
          <Link href="/settings/profile" className="flex items-center gap-2 px-3 py-2 rounded-md text-sm hover:bg-surface-sunken text-muted-foreground hover:text-foreground">
            <User className="h-4 w-4" /> Profile
          </Link>
          <div className="pt-4 pb-1 px-3">
            <h3 className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Project</h3>
          </div>
          <Link href="/settings/members" className="flex items-center gap-2 px-3 py-2 rounded-md text-sm hover:bg-surface-sunken text-muted-foreground hover:text-foreground">
            <User className="h-4 w-4" /> Members & Invites
          </Link>
          <div className="pt-4 pb-1 px-3">
            <h3 className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Help & Support</h3>
          </div>
          <Link href="/about-us" className="flex items-center gap-2 px-3 py-2 rounded-md text-sm hover:bg-surface-sunken text-muted-foreground hover:text-foreground">
            <ShieldAlert className="h-4 w-4" /> About Platform
          </Link>
          <Link href="/support" className="flex items-center gap-2 px-3 py-2 rounded-md text-sm hover:bg-surface-sunken text-muted-foreground hover:text-foreground">
            <Settings className="h-4 w-4" /> Contact Support
          </Link>
        </div>
        <div className="flex-1 overflow-y-auto scroll-smooth p-6">
          {children}
        </div>
      </div>
    </div>
  );
}

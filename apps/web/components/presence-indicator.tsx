"use client";

import { useEffect, useState } from "react";
import { useProject } from "@/contexts/ProjectContext";
import { supabase } from "@/lib/supabase-client";
import { type User as SupabaseUser } from "@supabase/supabase-js";
import { User } from "lucide-react";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";

type PresenceState = {
  user_id: string;
  email: string;
  full_name: string;
  online_at: string;
};

export function PresenceIndicator() {
  const [user, setUser] = useState<SupabaseUser | null>(null);
  const { activeProject } = useProject();
  const [onlineUsers, setOnlineUsers] = useState<PresenceState[]>([]);

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      setUser(session?.user || null);
    });
  }, []);

  useEffect(() => {
    if (!user || !activeProject) {
      // Avoid calling setState synchronously
      setTimeout(() => setOnlineUsers([]), 0);
      return;
    }

    const projectId = activeProject.id;
    const channelName = `project-${projectId}-presence`;

    const channel = supabase.channel(channelName, {
      config: {
        presence: {
          key: user.id,
        },
      },
    });

    channel
      .on('presence', { event: 'sync' }, () => {
        const state = channel.presenceState();
        const users: PresenceState[] = [];
        
        // Flatten the presence state, keeping only the most recent presence per user
        for (const [, presences] of Object.entries(state) as [string, unknown[]][]) {
          if (presences.length > 0) {
            const p = presences[0] as PresenceState;
            // Don't include ourselves in the list to avoid clutter, or maybe do include ourselves?
            // Let's exclude ourselves so it shows "other people here".
            if (p.user_id !== user.id) {
              users.push(p);
            }
          }
        }
        setOnlineUsers(users);
      })
      .subscribe(async (status: string) => {
        if (status === 'SUBSCRIBED') {
          const userMeta = user.user_metadata as { full_name?: string } | undefined;
          await channel.track({
            user_id: user.id,
            // email intentionally omitted — do not broadcast emails via realtime
            full_name: userMeta?.full_name || '',
            online_at: new Date().toISOString(),
          });
        }
      });

    return () => {
      supabase.removeChannel(channel);
    };
  }, [user, activeProject]);

  if (onlineUsers.length === 0) {
    return null;
  }

  return (
    <div className="flex items-center -space-x-2 overflow-hidden px-2">
      <TooltipProvider>
        {onlineUsers.slice(0, 3).map((u, i) => (
          <Tooltip key={u.user_id}>
            <TooltipTrigger
              className="inline-flex h-6 w-6 rounded-full ring-2 ring-canopy-deep bg-accent-amber/90 items-center justify-center text-[10px] font-bold text-white uppercase shadow-sm z-10"
              style={{ zIndex: 10 - i }}
            >
              {u.full_name?.charAt(0) || u.email?.charAt(0) || <User size={10} />}
            </TooltipTrigger>
            <TooltipContent side="right" className="text-xs">
              <p>{u.full_name || u.email}</p>
              <p className="text-[10px] text-muted-foreground">Viewing this project</p>
            </TooltipContent>
          </Tooltip>
        ))}
        {onlineUsers.length > 3 && (
          <Tooltip>
            <TooltipTrigger
              className="inline-flex h-6 w-6 rounded-full ring-2 ring-canopy-deep bg-surface items-center justify-center text-[10px] font-medium text-muted-foreground z-0"
            >
              +{onlineUsers.length - 3}
            </TooltipTrigger>
            <TooltipContent side="right" className="text-xs">
              <p>{onlineUsers.length - 3} more people</p>
            </TooltipContent>
          </Tooltip>
        )}
      </TooltipProvider>
    </div>
  );
}

"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { useProject } from "@/contexts/ProjectContext";
import {
  supabase,
  getAuthSnapshot,
  getServerAuthSnapshot,
  subscribeAuth,
} from "@/lib/supabase-client";
import { User } from "lucide-react";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";

type PresenceState = {
  user_id: string;
  full_name: string;
  online_at: string;
};

export function PresenceIndicator() {
  const { session } = useSyncExternalStore(
    subscribeAuth,
    getAuthSnapshot,
    getServerAuthSnapshot
  );
  const user = session?.user ?? null;
  const { activeProject } = useProject();
  const [onlineUsers, setOnlineUsers] = useState<PresenceState[]>([]);

  useEffect(() => {
    if (!user || !activeProject) {
      const resetTimer = window.setTimeout(() => setOnlineUsers([]), 0);
      return () => window.clearTimeout(resetTimer);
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
      .on("presence", { event: "sync" }, () => {
        const state = channel.presenceState();
        const users: PresenceState[] = [];

        for (const [, presences] of Object.entries(state) as [string, unknown[]][]) {
          if (presences.length > 0) {
            const p = presences[0] as PresenceState;
            if (p.user_id !== user.id) {
              users.push(p);
            }
          }
        }
        setOnlineUsers(users);
      })
      .subscribe(async (status: string) => {
        if (status === "SUBSCRIBED") {
          const userMeta = user.user_metadata as { full_name?: string } | undefined;
          await channel.track({
            user_id: user.id,
            // email intentionally omitted — do not broadcast emails via realtime
            full_name: userMeta?.full_name || "",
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
    <div className="flex items-center gap-2 px-1 py-1">
      <div className="flex items-center -space-x-1.5 overflow-hidden">
        <TooltipProvider>
          {onlineUsers.slice(0, 3).map((u, i) => (
            <Tooltip key={u.user_id}>
              <TooltipTrigger
                className="inline-flex h-6 w-6 rounded-full ring-2 ring-canopy-deep bg-accent-amber-on-dark items-center justify-center text-[10px] font-bold text-canopy-deep uppercase shadow-xs z-10 outline-none focus-visible:ring-white"
                style={{ zIndex: 10 - i }}
                aria-label={`${u.full_name || "Collaborator"} is viewing this project`}
              >
                {u.full_name?.charAt(0) || <User size={10} />}
              </TooltipTrigger>
              <TooltipContent side="right" className="text-xs">
                <p>{u.full_name || "Collaborator"}</p>
                <p className="text-[10px] text-muted-foreground">Viewing this project</p>
              </TooltipContent>
            </Tooltip>
          ))}
          {onlineUsers.length > 3 && (
            <Tooltip>
              <TooltipTrigger
                className="inline-flex h-6 w-6 rounded-full ring-2 ring-canopy-deep bg-surface items-center justify-center text-[10px] font-medium text-foreground z-0"
                aria-label={`${onlineUsers.length - 3} more collaborators viewing`}
              >
                +{onlineUsers.length - 3}
              </TooltipTrigger>
              <TooltipContent side="right" className="text-xs">
                <p>{onlineUsers.length - 3} more collaborators</p>
              </TooltipContent>
            </Tooltip>
          )}
        </TooltipProvider>
      </div>
      <span className="text-[11px] text-white/65 truncate">
        {onlineUsers.length} active
      </span>
    </div>
  );
}

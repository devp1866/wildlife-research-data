"use client";

import { useEffect, useState } from "react";
import { fetchProjects } from "@/lib/api";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Shield, Database, Cpu, Eye, Loader2, Lock } from "lucide-react";
import { Badge } from "@/components/ui/badge";

interface Project {
  id: string;
  name: string;
  role: string;
  empty_frame_policy: string;
}

export default function SettingsPage() {
  const [project, setProject] = useState<Project | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let mounted = true;
    fetchProjects()
      .then((projects) => {
        if (!mounted) return;
        if (projects && projects.length > 0) {
          setProject(projects[0]);
        }
      })
      .catch((err) => console.error("Error loading settings:", err))
      .finally(() => {
        if (mounted) setLoading(false);
      });

    return () => {
      mounted = false;
    };
  }, []);

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] text-text-secondary">
        <Loader2 className="h-8 w-8 animate-spin text-accent-forest mb-2" />
        <p className="text-xs font-mono tracking-wider">RETRIEVING STATION METADATA...</p>
      </div>
    );
  }

  return (
    <div className="p-4 sm:p-8 bg-base min-h-screen overflow-y-auto max-w-4xl">
      {/* Header */}
      <header className="mb-8 border-b border-border-subtle/50 pb-6 shrink-0">
        <h1 className="font-heading text-3xl font-bold text-foreground mb-1.5">Station Settings</h1>
        <p className="text-text-secondary text-sm">
          Review station credentials, security bounds, and pipeline parameters.
        </p>
      </header>

      {!project ? (
        <p className="text-text-secondary text-sm font-mono">NO ACTIVE PROJECT REGISTERED TO THIS STATION</p>
      ) : (
        <div className="space-y-6">
          {/* Locked parameters warning */}
          <div className="p-4 border border-accent-amber/25 bg-accent-amber/5 text-accent-amber rounded-md flex items-start gap-3">
            <Lock className="h-5 w-5 shrink-0 mt-0.5" />
            <div className="text-xs leading-relaxed">
              <p className="font-bold uppercase tracking-wider mb-0.5">READ-ONLY CONFIGURATION</p>
              <p className="text-accent-amber/80 font-sans">
                Station settings are locked by forest department policy and are administrative. Please contact your coordinator to request changes.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {/* Identity & Scoping Card */}
            <Card className="border-border-subtle bg-surface rounded-md">
              <CardHeader className="p-5">
                <div className="flex items-center gap-2 text-accent-forest">
                  <Shield className="h-5 w-5" />
                  <CardTitle className="font-heading text-base font-semibold text-foreground">Security &amp; Scope</CardTitle>
                </div>
                <CardDescription className="text-xs text-text-secondary">
                  Access boundaries active for this browser session.
                </CardDescription>
              </CardHeader>
              <CardContent className="px-5 pb-5 space-y-4">
                <div className="space-y-1">
                  <span className="text-[9px] font-mono text-text-secondary uppercase">PROJECT BOUNDARY</span>
                  <p className="text-sm font-semibold">{project.name}</p>
                </div>
                <div className="space-y-1">
                  <span className="text-[9px] font-mono text-text-secondary uppercase">PROJECT IDENTITY HASH (UUID)</span>
                  <p className="text-xs font-mono bg-surface-sunken p-1.5 rounded select-all border border-border-subtle/50 text-foreground overflow-x-auto truncate">
                    {project.id}
                  </p>
                </div>
                <div className="space-y-1">
                  <span className="text-[9px] font-mono text-text-secondary uppercase">ASSIGNED SECURITY ROLE</span>
                  <div>
                    <Badge className="bg-accent-forest text-white border-none shadow-none text-[10px] font-mono uppercase font-bold px-2 py-0.5">
                      {project.role}
                    </Badge>
                  </div>
                </div>
              </CardContent>
            </Card>

            {/* Storage Infrastructure Card */}
            <Card className="border-border-subtle bg-surface rounded-md">
              <CardHeader className="p-5">
                <div className="flex items-center gap-2 text-accent-sky">
                  <Database className="h-5 w-5" />
                  <CardTitle className="font-heading text-base font-semibold text-foreground">Storage Backend</CardTitle>
                </div>
                <CardDescription className="text-xs text-text-secondary">
                  Physical storage paths for telemetry frames.
                </CardDescription>
              </CardHeader>
              <CardContent className="px-5 pb-5 space-y-4">
                <div className="space-y-1">
                  <span className="text-[9px] font-mono text-text-secondary uppercase">S3 STORAGE DOMAIN</span>
                  <p className="text-sm font-semibold">Native AWS Simple Storage (S3)</p>
                </div>
                <div className="space-y-1">
                  <span className="text-[9px] font-mono text-text-secondary uppercase">BUCKET RESOLUTION TYPE</span>
                  <p className="text-xs font-mono bg-surface-sunken p-1.5 rounded border border-border-subtle/50 text-foreground">
                    Private bucket (dynamically generated presigned download links)
                  </p>
                </div>
                <div className="space-y-1">
                  <span className="text-[9px] font-mono text-text-secondary uppercase">LINK EXPIRATION TTL</span>
                  <p className="text-sm font-medium font-mono text-text-primary">15 minutes (900s)</p>
                </div>
              </CardContent>
            </Card>

            {/* Ingestion & Empty-Frame Policy Card */}
            <Card className="border-border-subtle bg-surface rounded-md">
              <CardHeader className="p-5">
                <div className="flex items-center gap-2 text-accent-amber">
                  <Eye className="h-5 w-5" />
                  <CardTitle className="font-heading text-base font-semibold text-foreground">Ingestion Policies</CardTitle>
                </div>
                <CardDescription className="text-xs text-text-secondary">
                  Default rules applied to incoming media streams.
                </CardDescription>
              </CardHeader>
              <CardContent className="px-5 pb-5 space-y-4">
                <div className="space-y-1">
                  <span className="text-[9px] font-mono text-text-secondary uppercase">DEFAULT EMPTY FRAME POLICY</span>
                  <div>
                    <Badge className="bg-surface-sunken text-foreground border border-border-subtle text-[11px] font-mono uppercase font-bold px-2 py-0.5">
                      {project.empty_frame_policy === "keep" ? "KEEP (RECOMMENDED)" : "DISCARD"}
                    </Badge>
                  </div>
                </div>
                <p className="text-xs text-text-secondary leading-relaxed font-sans">
                  The empty-frame policy dictates what to do when MegaDetector detects no wildlife inside a frame. Keeping empty frames provides negative training examples and proves camera trap operational uptime.
                </p>
              </CardContent>
            </Card>

            {/* AI ML Pipeline details */}
            <Card className="border-border-subtle bg-surface rounded-md">
              <CardHeader className="p-5">
                <div className="flex items-center gap-2 text-accent-forest">
                  <Cpu className="h-5 w-5" />
                  <CardTitle className="font-heading text-base font-semibold text-foreground">Processing Models</CardTitle>
                </div>
                <CardDescription className="text-xs text-text-secondary">
                  Classifiers active for observations audits.
                </CardDescription>
              </CardHeader>
              <CardContent className="px-5 pb-5 space-y-4">
                <div className="space-y-1">
                  <span className="text-[9px] font-mono text-text-secondary uppercase">OBJECT DETECTION MODEL</span>
                  <p className="text-sm font-semibold font-mono text-text-primary">YOLOv5 MegaDetector v5a</p>
                </div>
                <div className="space-y-1">
                  <span className="text-[9px] font-mono text-text-secondary uppercase">SPECIES CLASSIFIER MODEL</span>
                  <p className="text-sm font-semibold font-mono text-text-primary">Google SpeciesNet (Indian Wildlife Fine-Tuned)</p>
                </div>
                <div className="space-y-1">
                  <span className="text-[9px] font-mono text-text-secondary uppercase">CONFIDENCE THRESHOLD</span>
                  <p className="text-sm font-semibold font-mono text-text-primary">85% (Requires audit below threshold)</p>
                </div>
              </CardContent>
            </Card>
          </div>
        </div>
      )}
    </div>
  );
}

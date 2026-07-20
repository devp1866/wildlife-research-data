"use client";

import { useEffect, useState } from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { FolderOpen, Upload, CheckCircle2, Settings, BarChart3, Map as MapIcon, Loader2 } from "lucide-react";
import { fetchProjects, fetchSightings } from "@/lib/api";
import { UploadDialog } from "@/components/upload-dialog";

interface Project {
  id: string;
  name: string;
  role: string;
  empty_frame_policy: string;
}

interface Sighting {
  status: string;
}

export default function DashboardPage() {
  const [project, setProject] = useState<Project | null>(null);
  const [stats, setStats] = useState({
    total: 0,
    needsReview: 0,
    verified: 0,
    empty: 0,
    processing: 0,
  });
  const [loading, setLoading] = useState(true);
  const [isUploadOpen, setIsUploadOpen] = useState(false);

  useEffect(() => {
    let mounted = true;
    fetchProjects()
      .then(async (projects) => {
        if (!mounted) return;
        if (!projects || projects.length === 0) {
          setLoading(false);
          return;
        }
        const activeProj = projects[0];
        setProject(activeProj);

        try {
          const sightingsRes = await fetchSightings(activeProj.id);
          const sightings = sightingsRes.data || [];
          
          const newStats = {
            total: sightings.length,
            needsReview: sightings.filter((s: Sighting) => s.status === "needs_review").length,
            verified: sightings.filter((s: Sighting) => s.status === "verified").length,
            empty: sightings.filter((s: Sighting) => s.status === "empty").length,
            processing: sightings.filter((s: Sighting) => s.status === "processing" || s.status === "unprocessed").length,
          };
          
          if (mounted) {
            setStats(newStats);
            setLoading(false);
          }
        } catch (err) {
          console.error("Error loading dashboard stats:", err);
          if (mounted) setLoading(false);
        }
      })
      .catch((err) => {
        console.error("Error fetching projects:", err);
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
        <p className="text-xs font-mono tracking-wider">LOADING TELEMETRY STATS...</p>
      </div>
    );
  }

  return (
    <div className="p-4 sm:p-8 bg-base min-h-screen overflow-y-auto">
      {/* Header */}
      <header className="mb-8 border-b border-border-subtle/50 pb-6">
        <h1 className="font-heading text-3xl font-bold text-foreground mb-1.5">Research Dashboard</h1>
        {project ? (
          <p className="text-text-secondary text-xs sm:text-sm flex flex-wrap gap-x-4 gap-y-1 items-center font-mono">
            <span>ACTIVE STATION: <span className="text-foreground font-semibold">{project.name}</span></span>
            <span className="text-border-subtle hidden sm:inline">•</span>
            <span>ROLE: <span className="text-accent-forest font-semibold uppercase">{project.role}</span></span>
            <span className="text-border-subtle hidden sm:inline">•</span>
            <span>EMPTY FRAME POLICY: <span className="text-accent-amber font-semibold uppercase">{project.empty_frame_policy}</span></span>
          </p>
        ) : (
          <p className="text-text-secondary text-sm">No active research projects found. Create a project in the database to get started.</p>
        )}
      </header>

      {project && (
        <div className="space-y-8">
          {/* Stats Bar */}
          <section className="grid grid-cols-2 lg:grid-cols-5 gap-4">
            <Card className="bg-surface border-border-subtle rounded-md">
              <CardContent className="p-4 flex flex-col justify-center">
                <span className="text-[9px] font-mono text-text-secondary tracking-wider uppercase">TOTAL OBSERVATIONS</span>
                <span className="text-xl sm:text-2xl font-bold font-mono mt-1 text-foreground">{stats.total}</span>
              </CardContent>
            </Card>
            
            <Card className="bg-surface border-border-subtle rounded-md">
              <CardContent className="p-4 flex flex-col justify-center">
                <span className="text-[9px] font-mono text-text-secondary tracking-wider uppercase">AWAITING REVIEW</span>
                <span className="text-xl sm:text-2xl font-bold font-mono mt-1 text-accent-amber">{stats.needsReview}</span>
              </CardContent>
            </Card>

            <Card className="bg-surface border-border-subtle rounded-md">
              <CardContent className="p-4 flex flex-col justify-center">
                <span className="text-[9px] font-mono text-text-secondary tracking-wider uppercase">HUMAN VERIFIED</span>
                <span className="text-xl sm:text-2xl font-bold font-mono mt-1 text-accent-forest">{stats.verified}</span>
              </CardContent>
            </Card>

            <Card className="bg-surface border-border-subtle rounded-md">
              <CardContent className="p-4 flex flex-col justify-center">
                <span className="text-[9px] font-mono text-text-secondary tracking-wider uppercase">EMPTY FRAMES</span>
                <span className="text-xl sm:text-2xl font-bold font-mono mt-1 text-text-secondary">{stats.empty}</span>
              </CardContent>
            </Card>

            <Card className="bg-surface border-border-subtle rounded-md col-span-2 lg:col-span-1">
              <CardContent className="p-4 flex flex-col justify-center">
                <span className="text-[9px] font-mono text-text-secondary tracking-wider uppercase">ML QUEUE STATUS</span>
                <span className="text-xl sm:text-2xl font-bold font-mono mt-1 text-accent-sky flex items-center gap-1.5">
                  {stats.processing > 0 && <span className="w-2 h-2 rounded-full bg-accent-sky animate-ping" />}
                  {stats.processing > 0 ? `${stats.processing} active` : "Idle"}
                </span>
              </CardContent>
            </Card>
          </section>

          {/* Action Grid */}
          <section className="space-y-4">
            <h2 className="font-heading text-lg font-bold text-foreground">Quick Action Controls</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 sm:gap-6">
              {/* Explorer Shortcut */}
              <a href="/explorer" className="block group">
                <Card className="h-full border-border-subtle bg-surface hover:shadow-md transition duration-200 rounded-md">
                  <CardHeader className="p-5">
                    <div className="h-10 w-10 bg-surface-sunken rounded-lg flex items-center justify-center mb-3 group-hover:bg-accent-forest group-hover:text-white transition-colors">
                      <FolderOpen className="h-5 w-5" />
                    </div>
                    <CardTitle className="font-heading text-base text-foreground font-semibold">Sighting Explorer</CardTitle>
                    <CardDescription className="text-text-secondary text-xs mt-1">Browse folders, filter tags, and review classifications.</CardDescription>
                  </CardHeader>
                </Card>
              </a>

              {/* Needs Review Shortcut */}
              <a href="/review" className="block group">
                <Card className="h-full border-border-subtle bg-surface hover:shadow-md transition duration-200 rounded-md">
                  <CardHeader className="p-5">
                    <div className="h-10 w-10 bg-surface-sunken rounded-lg flex items-center justify-center mb-3 group-hover:bg-accent-amber group-hover:text-white transition-colors">
                      <CheckCircle2 className="h-5 w-5" />
                    </div>
                    <CardTitle className="font-heading text-base text-foreground font-semibold">Needs Review Queue</CardTitle>
                    <CardDescription className="text-text-secondary text-xs mt-1">
                      {stats.needsReview > 0 
                        ? `${stats.needsReview} observation${stats.needsReview !== 1 ? "s" : ""} awaiting human verification.` 
                        : "No sightings awaiting classification review."}
                    </CardDescription>
                  </CardHeader>
                </Card>
              </a>

              {/* Upload Media Action */}
              <button onClick={() => setIsUploadOpen(true)} className="block text-left w-full group focus:outline-none">
                <Card className="h-full border-border-subtle bg-surface hover:shadow-md transition duration-200 rounded-md cursor-pointer">
                  <CardHeader className="p-5">
                    <div className="h-10 w-10 bg-surface-sunken rounded-lg flex items-center justify-center mb-3 group-hover:bg-accent-forest group-hover:text-white transition-colors">
                      <Upload className="h-5 w-5" />
                    </div>
                    <CardTitle className="font-heading text-base text-foreground font-semibold">Upload Trap Media</CardTitle>
                    <CardDescription className="text-text-secondary text-xs mt-1">Ingest batch camera-trap images/videos with empty-frame controls.</CardDescription>
                  </CardHeader>
                </Card>
              </button>

              {/* Settings Shortcut */}
              <a href="/settings" className="block group">
                <Card className="h-full border-border-subtle bg-surface hover:shadow-md transition duration-200 rounded-md">
                  <CardHeader className="p-5">
                    <div className="h-10 w-10 bg-surface-sunken rounded-lg flex items-center justify-center mb-3 group-hover:bg-text-secondary group-hover:text-white transition-colors">
                      <Settings className="h-5 w-5" />
                    </div>
                    <CardTitle className="font-heading text-base text-foreground font-semibold">Station Settings</CardTitle>
                    <CardDescription className="text-text-secondary text-xs mt-1">View project configuration and metadata definitions.</CardDescription>
                  </CardHeader>
                </Card>
              </a>
            </div>
          </section>

          {/* Inactive capabilities styled elegantly */}
          <section className="space-y-4">
            <h2 className="font-heading text-lg font-bold text-foreground">Advanced Analytics</h2>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6 opacity-60">
              <Card className="border-border-subtle bg-surface rounded-md">
                <CardHeader className="p-5 flex flex-row gap-4 items-start space-y-0">
                  <div className="h-10 w-10 bg-surface-sunken rounded-lg flex items-center justify-center shrink-0">
                    <BarChart3 className="h-5 w-5 text-text-secondary" />
                  </div>
                  <div>
                    <CardTitle className="font-heading text-base text-foreground font-semibold flex items-center gap-2">
                      Trend Analytics
                      <span className="font-mono text-[9px] bg-surface-sunken border border-border-subtle text-text-secondary px-1.5 py-0.5 rounded uppercase">Locked</span>
                    </CardTitle>
                    <CardDescription className="text-text-secondary text-xs mt-1">
                      Time-series models of biodiversity trends and activity pattern charts. Scheduled for Phase 5.
                    </CardDescription>
                  </div>
                </CardHeader>
              </Card>

              <Card className="border-border-subtle bg-surface rounded-md">
                <CardHeader className="p-5 flex flex-row gap-4 items-start space-y-0">
                  <div className="h-10 w-10 bg-surface-sunken rounded-lg flex items-center justify-center shrink-0">
                    <MapIcon className="h-5 w-5 text-text-secondary" />
                  </div>
                  <div>
                    <CardTitle className="font-heading text-base text-foreground font-semibold flex items-center gap-2">
                      Geospatial Maps
                      <span className="font-mono text-[9px] bg-surface-sunken border border-border-subtle text-text-secondary px-1.5 py-0.5 rounded uppercase">Locked</span>
                    </CardTitle>
                    <CardDescription className="text-text-secondary text-xs mt-1">
                      Plot GPS sighting data on topographic contour layers and map grids. Scheduled for Phase 5.
                    </CardDescription>
                  </div>
                </CardHeader>
              </Card>
            </div>
          </section>
        </div>
      )}

      {/* Upload dialog rendered on Dashboard */}
      {project && (
        <UploadDialog
          isOpen={isUploadOpen}
          onClose={() => setIsUploadOpen(false)}
          projectId={project.id}
          onUploadComplete={() => {
            setIsUploadOpen(false);
            // Refresh stats
            fetchSightings(project.id).then((res) => {
              const sightings = res.data || [];
              setStats({
                total: sightings.length,
                needsReview: sightings.filter((s: Sighting) => s.status === "needs_review").length,
                verified: sightings.filter((s: Sighting) => s.status === "verified").length,
                empty: sightings.filter((s: Sighting) => s.status === "empty").length,
                processing: sightings.filter((s: Sighting) => s.status === "processing" || s.status === "unprocessed").length,
              });
            });
          }}
        />
      )}
    </div>
  );
}

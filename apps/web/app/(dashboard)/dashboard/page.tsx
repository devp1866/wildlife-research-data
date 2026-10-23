"use client";

import { useEffect, useState } from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { FolderOpen, Upload, BarChart3, CheckCircle2, AlertTriangle, Activity, Map, ArrowRight } from "lucide-react";
import { useProject } from "@/contexts/ProjectContext";
import { fetchProjectAnalytics } from "@/lib/api";
import { UploadDialog } from "@/components/upload-dialog";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";

interface ProjectStats {
  headerStats?: {
    totalSightings: number;
    needsReviewCount?: number;
  };
  statusCounts: {
    needs_review?: number;
    verified?: number;
    ml_failed?: number;
    unprocessed?: number;
  };
  recentSightings?: unknown[];
}

export default function DashboardPage() {
  const { activeProject } = useProject();
  const router = useRouter();
  
  const [stats, setStats] = useState<ProjectStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [isUploadOpen, setIsUploadOpen] = useState(false);

  useEffect(() => {
    let mounted = true;
    async function loadStats() {
      if (!activeProject) {
        setLoading(false);
        return;
      }
      setLoading(true);
      try {
        const data = await fetchProjectAnalytics(activeProject.id);
        if (mounted) setStats(data);
      } catch (err) {
        console.error(err);
      } finally {
        if (mounted) setLoading(false);
      }
    }
    loadStats();
    return () => { mounted = false; };
  }, [activeProject]);

  if (!activeProject) {
    return (
      <div className="p-8 bg-base min-h-screen flex items-center justify-center">
        <div className="flex flex-col items-center justify-center p-16 bg-surface/50 border border-dashed border-border-subtle rounded-2xl text-center max-w-md">
          <FolderOpen className="h-12 w-12 text-muted-foreground/30 mb-4" />
          <h3 className="text-lg font-heading font-semibold mb-2 text-foreground">No Project Selected</h3>
          <p className="text-sm text-muted-foreground mb-6">
            Create or select a project from the sidebar to view your dashboard.
          </p>
        </div>
      </div>
    );
  }

  const needsReview = stats?.statusCounts?.needs_review || 0;
  const verified = stats?.statusCounts?.verified || 0;
  const mlFailed = stats?.statusCounts?.ml_failed || 0;
  const total = stats?.headerStats?.totalSightings || 0;

  return (
    <div className="bg-base min-h-full no-scrollbar flex flex-col">
      {/* Hero Banner */}
      <div className="relative w-full h-72 bg-canopy-deep overflow-hidden shrink-0 shadow-inner">
        {/* Subtle gradient texture */}
        <div className="absolute inset-0 bg-linear-to-r from-canopy-deep to-canopy-mid opacity-90" />
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_top_right,var(--tw-gradient-stops))] from-white/10 via-transparent to-transparent" />
        
        <div className="relative h-full container mx-auto px-8 flex flex-col justify-end pb-12 z-10">
          <div className="inline-flex items-center rounded-full border border-white/20 bg-white/10 px-3 py-1 text-xs font-medium text-white mb-4 w-fit backdrop-blur-sm shadow-sm">
            <Activity className="h-3 w-3 mr-2 text-accent-amber" />
            Project Dashboard
          </div>
          <h1 className="font-heading text-4xl md:text-5xl font-bold text-white mb-2 drop-shadow-md">
            {activeProject.name}
          </h1>
          <p className="text-white/80 max-w-2xl text-lg font-light drop-shadow-sm">
            {activeProject.description || "Manage, review, and analyze your camera trap data."}
          </p>
        </div>
      </div>

      <div className="flex-1 container mx-auto px-8 -mt-8 relative z-20 pb-16 space-y-8">
        {/* Quick Stats Grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
          <Card className="bg-surface border-border-subtle shadow-md hover:shadow-lg transition-shadow">
            <CardContent className="p-6 flex flex-col justify-between h-full">
              <div className="flex justify-between items-start mb-4">
                <div className="h-12 w-12 rounded-2xl bg-accent-forest/10 flex items-center justify-center">
                  <FolderOpen className="h-6 w-6 text-accent-forest" />
                </div>
              </div>
              <div>
                <h2 className="text-4xl font-bold font-mono text-foreground">
                  {loading ? '...' : total.toLocaleString()}
                </h2>
                <p className="text-sm font-medium text-muted-foreground mt-1">Total Sightings</p>
              </div>
            </CardContent>
          </Card>
          
          <Card className="bg-surface border-border-subtle shadow-md hover:shadow-lg transition-shadow relative overflow-hidden">
            <div className="absolute top-0 left-0 w-1 h-full bg-warning" />
            <CardContent className="p-6 flex flex-col justify-between h-full pl-7">
              <div className="flex justify-between items-start mb-4">
                <div className="h-12 w-12 rounded-2xl bg-warning/10 flex items-center justify-center">
                  <AlertTriangle className="h-6 w-6 text-warning" />
                </div>
                {needsReview > 0 && (
                  <Link href="/review">
                    <Button variant="ghost" size="sm" className="text-xs text-muted-foreground hover:text-warning h-8 px-2">
                      Review <ArrowRight className="ml-1 h-3 w-3" />
                    </Button>
                  </Link>
                )}
              </div>
              <div>
                <h2 className="text-4xl font-bold font-mono text-foreground">
                  {loading ? '...' : needsReview.toLocaleString()}
                </h2>
                <p className="text-sm font-medium text-muted-foreground mt-1">Needs Review</p>
              </div>
            </CardContent>
          </Card>

          <Card className="bg-surface border-border-subtle shadow-md hover:shadow-lg transition-shadow relative overflow-hidden">
            <div className="absolute top-0 left-0 w-1 h-full bg-success" />
            <CardContent className="p-6 flex flex-col justify-between h-full pl-7">
              <div className="flex justify-between items-start mb-4">
                <div className="h-12 w-12 rounded-2xl bg-success/10 flex items-center justify-center">
                  <CheckCircle2 className="h-6 w-6 text-success" />
                </div>
              </div>
              <div>
                <h2 className="text-4xl font-bold font-mono text-foreground">
                  {loading ? '...' : verified.toLocaleString()}
                </h2>
                <p className="text-sm font-medium text-muted-foreground mt-1">Verified</p>
              </div>
            </CardContent>
          </Card>
          
          <Card className="bg-surface border-border-subtle shadow-md hover:shadow-lg transition-shadow relative overflow-hidden">
            <div className="absolute top-0 left-0 w-1 h-full bg-error" />
            <CardContent className="p-6 flex flex-col justify-between h-full pl-7">
              <div className="flex justify-between items-start mb-4">
                <div className="h-12 w-12 rounded-2xl bg-error/10 flex items-center justify-center">
                  <Activity className="h-6 w-6 text-error" />
                </div>
              </div>
              <div>
                <h2 className="text-4xl font-bold font-mono text-foreground">
                  {loading ? '...' : mlFailed.toLocaleString()}
                </h2>
                <p className="text-sm font-medium text-muted-foreground mt-1">ML Failed</p>
              </div>
            </CardContent>
          </Card>
        </div>

        {/* Action Cards */}
        <div>
          <h2 className="text-xl font-heading font-semibold text-foreground mb-4 mt-4">Quick Actions</h2>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            <button 
              onClick={() => setIsUploadOpen(true)}
              className="text-left block group h-full"
            >
              <Card className="h-full border-border-subtle bg-surface hover:border-accent-forest/50 hover:shadow-md transition-all duration-200">
                <CardHeader>
                  <div className="h-12 w-12 bg-surface-sunken border border-border-subtle text-foreground rounded-xl flex items-center justify-center mb-4 group-hover:bg-accent-forest group-hover:text-white transition-colors">
                    <Upload className="h-5 w-5" />
                  </div>
                  <CardTitle className="font-heading text-lg text-foreground mb-2 group-hover:text-accent-forest transition-colors">Upload Data</CardTitle>
                  <CardDescription>Upload new camera trap images or video clips. The ML pipeline will automatically process them.</CardDescription>
                </CardHeader>
              </Card>
            </button>

            <Link href="/analytics" className="block group h-full">
              <Card className="h-full border-border-subtle bg-surface hover:border-accent-sky/50 hover:shadow-md transition-all duration-200">
                <CardHeader>
                  <div className="h-12 w-12 bg-surface-sunken border border-border-subtle text-foreground rounded-xl flex items-center justify-center mb-4 group-hover:bg-accent-sky group-hover:text-white transition-colors">
                    <BarChart3 className="h-5 w-5" />
                  </div>
                  <CardTitle className="font-heading text-lg text-foreground mb-2 group-hover:text-accent-sky transition-colors">Analytics</CardTitle>
                  <CardDescription>View detailed time-series charts and species distribution breakdowns for this project.</CardDescription>
                </CardHeader>
              </Card>
            </Link>
            
            <Link href="/explorer" className="block group h-full">
              <Card className="h-full border-border-subtle bg-surface hover:border-accent-amber/50 hover:shadow-md transition-all duration-200">
                <CardHeader>
                  <div className="h-12 w-12 bg-surface-sunken border border-border-subtle text-foreground rounded-xl flex items-center justify-center mb-4 group-hover:bg-accent-amber group-hover:text-white transition-colors">
                    <Map className="h-5 w-5" />
                  </div>
                  <CardTitle className="font-heading text-lg text-foreground mb-2 group-hover:text-accent-amber transition-colors">Explorer</CardTitle>
                  <CardDescription>Browse, filter, and organize all your sightings in a familiar folder-based interface.</CardDescription>
                </CardHeader>
              </Card>
            </Link>
          </div>
        </div>

        <UploadDialog 
          isOpen={isUploadOpen}
          onClose={() => setIsUploadOpen(false)}
          projectId={activeProject.id}
          onUploadComplete={() => {
            setIsUploadOpen(false);
            router.push('/explorer');
          }}
        />
      </div>
    </div>
  );
}

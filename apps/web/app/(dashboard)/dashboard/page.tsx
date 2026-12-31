"use client";

import { useEffect, useState } from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import {
  FolderOpen, Upload, BarChart3, CheckCircle2, AlertTriangle, Activity, Map,
  ArrowRight, ScrollText, Bell, Leaf, Camera, FileText, ShieldCheck, Loader2
} from "lucide-react";
import { useProject } from "@/contexts/ProjectContext";
import { fetchProjectAnalytics } from "@/lib/api";
import { UploadDialog } from "@/components/upload-dialog";
import { getQueryCache, setQueryCache, invalidateQueryCache } from "@/lib/query-cache";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";

interface ProjectStats {
  headerStats?: {
    totalSightings: number;
    totalCameras?: number;
    totalSpecies?: number;
    needsReviewCount?: number;
    verifiedPercent?: number;
    emptyFramePercent?: number;
    documentsCount?: number;
  };
  statusCounts: {
    needs_review?: number;
    verified?: number;
    auto_tagged?: number;
    ml_failed?: number;
    empty?: number;
    unprocessed?: number;
    processing?: number;
  };
  speciesDistribution?: Array<{ name: string; count: number }>;
  biodiversity?: {
    speciesRichness?: number;
    shannonIndex?: number;
    pielouEvenness?: number;
  };
  locationCoverage?: {
    mapped: number;
    unmapped: number;
  };
}

export default function DashboardPage() {
  const { activeProject, hasPermission, pendingInvites, processingCount, loading: projectLoading } = useProject();
  const router = useRouter();
  const activeProjectId = activeProject?.id;

  const [statsByProject, setStatsByProject] = useState<Record<string, ProjectStats>>({});
  const [loadedProjectId, setLoadedProjectId] = useState<string | null>(null);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [retryToken, setRetryToken] = useState(0);
  const [isUploadOpen, setIsUploadOpen] = useState(false);

  const canUpload = hasPermission('sightings.upload');

  // Read synchronously from warm SWR memory cache for 0ms instant navigation
  const cachedStats = activeProjectId
    ? getQueryCache<ProjectStats>(`analytics:${activeProjectId}:all:all`)
    : undefined;
  const stats = (activeProjectId ? statsByProject[activeProjectId] : undefined) || cachedStats || null;
  const loading = Boolean(activeProjectId && !stats && loadedProjectId !== activeProjectId);

  useEffect(() => {
    if (!activeProjectId) return;
    let mounted = true;
    fetchProjectAnalytics(activeProjectId)
      .then((data: ProjectStats) => {
        if (!mounted) return;
        setFetchError(null);
        setQueryCache(`analytics:${activeProjectId}:all:all`, data);
        setStatsByProject(prev => ({ ...prev, [activeProjectId]: data }));
      })
      .catch((err) => {
        console.error(err);
        if (mounted) setFetchError('Could not load project stats. Check your connection and retry.');
      })
      .finally(() => {
        if (mounted) setLoadedProjectId(activeProjectId);
      });
    return () => { mounted = false; };
  }, [activeProjectId, retryToken]);

  if (!activeProject && projectLoading) {
    return (
      <div className="bg-base min-h-full p-4 sm:p-8">
        <div className="container mx-auto space-y-6 animate-pulse">
          <div className="h-44 bg-surface border border-border-subtle rounded-md" />
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="h-32 bg-surface border border-border-subtle rounded-md" />
            ))}
          </div>
        </div>
      </div>
    );
  }

  if (!activeProject) {
    return (
      <div className="p-4 sm:p-8 bg-base bg-topo-pattern min-h-full flex items-center justify-center">
        <div className="flex flex-col items-center justify-center p-8 sm:p-12 bg-surface border border-border-subtle rounded-md text-center max-w-md shadow-xs">
          <FolderOpen className="h-11 w-11 text-muted-foreground/40 mb-4" />
          <h3 className="text-lg font-heading font-semibold mb-2 text-foreground">No Project Selected</h3>
          <p className="text-sm text-muted-foreground mb-6">
            Create your first research project or accept an invitation to begin analyzing camera trap media.
          </p>
          <div className="flex flex-wrap justify-center gap-3">
            <Link href="/settings/projects">
              <Button className="bg-accent-forest hover:bg-canopy-mid text-white">
                Manage Projects
              </Button>
            </Link>
            {pendingInvites.length > 0 && (
              <Link href={`/invitations/accept?inviteId=${pendingInvites[0].id}`}>
                <Button variant="outline" className="border-accent-amber/40 text-accent-amber-text">
                  View {pendingInvites.length} Invite{pendingInvites.length > 1 ? 's' : ''}
                </Button>
              </Link>
            )}
          </div>
        </div>
      </div>
    );
  }

  const needsReview = stats?.statusCounts?.needs_review || 0;
  const verified = stats?.statusCounts?.verified || 0;
  const mlFailed = stats?.statusCounts?.ml_failed || 0;
  const total = stats?.headerStats?.totalSightings || 0;
  const camerasCount = stats?.headerStats?.totalCameras || 0;
  const docsCount = stats?.headerStats?.documentsCount || 0;
  const speciesCount = stats?.headerStats?.totalSpecies || 0;
  const verifiedPercent = stats?.headerStats?.verifiedPercent ?? 0;
  const mappedCount = stats?.locationCoverage?.mapped || 0;
  const topSpecies = (stats?.speciesDistribution || []).slice(0, 5);
  const maxSpeciesCount = topSpecies[0]?.count || 1;
  const activeProcessing = processingCount > 0
    ? processingCount
    : ((stats?.statusCounts?.processing || 0) + (stats?.statusCounts?.unprocessed || 0));

  return (
    <div className="bg-base min-h-full flex flex-col">
      {/* Unified Command Center Banner */}
      <div className="relative w-full bg-canopy-deep overflow-hidden shrink-0">
        <div aria-hidden="true" className="absolute inset-0 bg-topo-pattern-dark opacity-80" />
        <div aria-hidden="true" className="absolute inset-0 bg-linear-to-r from-canopy-deep via-canopy-deep/85 to-canopy-mid/70" />

        <div className="relative container mx-auto px-4 sm:px-6 md:px-8 pt-8 sm:pt-10 pb-14 z-10 flex flex-col md:flex-row md:items-end justify-between gap-6">
          <div>
            <div className="flex flex-wrap items-center gap-2 mb-3">
              <div className="inline-flex items-center rounded-sm border border-white/20 bg-white/10 px-2.5 py-1 text-xs font-medium text-white backdrop-blur-sm">
                <Activity className="h-3 w-3 mr-1.5 text-accent-amber-on-dark" />
                Workspace Command Center
              </div>
              {activeProject.role && (
                <Badge variant="outline" className="border-white/20 bg-white/10 text-white/90 capitalize text-xs">
                  <ShieldCheck className="h-3 w-3 mr-1 text-emerald-300" />
                  {activeProject.role.replace('_', ' ')}
                </Badge>
              )}
              {activeProcessing > 0 && (
                <Badge className="bg-accent-amber-on-dark text-canopy-deep border-0 text-xs font-semibold gap-1.5">
                  <Loader2 className="h-3 w-3 animate-spin" />
                  {activeProcessing} Processing ML
                </Badge>
              )}
            </div>
            <h1 className="font-heading text-2xl sm:text-3xl md:text-4xl font-bold text-white mb-2">
              {activeProject.name}
            </h1>
            <p className="text-white/80 max-w-2xl text-sm md:text-base">
              {activeProject.description || "Central hub for sighting triage, AI verification, telemetry, and scientific reporting."}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            {canUpload && (
              <Button
                onClick={() => setIsUploadOpen(true)}
                className="bg-accent-amber-on-dark hover:bg-accent-amber-on-dark/90 text-canopy-deep font-semibold shadow-sm gap-2 h-9 px-4"
              >
                <Upload className="h-4 w-4" />
                Upload Media
              </Button>
            )}
            <Link href="/explorer">
              <Button variant="outline" className="border-white/35 bg-white/10 text-white hover:bg-white/20 hover:text-white gap-2 h-9 px-4">
                <FolderOpen className="h-4 w-4" />
                Open Explorer
              </Button>
            </Link>
          </div>
        </div>
      </div>

      <div className="flex-1 container mx-auto px-4 sm:px-6 md:px-8 -mt-8 relative z-20 pb-14 space-y-6">
        {fetchError && (
          <div role="alert" className="bg-surface border border-error/40 rounded-md p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-xs">
            <p className="text-sm text-error">{fetchError}</p>
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                setFetchError(null);
                setRetryToken((n) => n + 1);
              }}
              className="border-error/30 text-error hover:bg-error/10 shrink-0"
            >
              Retry
            </Button>
          </div>
        )}

        {/* Pending Invitation Callout */}
        {pendingInvites.length > 0 && (
          <div className="bg-surface border border-accent-amber/40 rounded-md p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-xs">
            <div className="flex items-center gap-3">
              <div className="h-9 w-9 rounded-md bg-accent-amber/15 text-accent-amber-text flex items-center justify-center shrink-0">
                <Bell className="h-4 w-4" />
              </div>
              <div>
                <p className="text-sm font-medium text-foreground">
                  You have {pendingInvites.length} pending project invitation{pendingInvites.length > 1 ? 's' : ''}
                </p>
                <p className="text-xs text-muted-foreground">
                  Review and accept or decline access to collaborate on additional projects.
                </p>
              </div>
            </div>
            <Link href={`/invitations/accept?inviteId=${pendingInvites[0].id}`}>
              <Button size="sm" className="bg-accent-amber-text hover:bg-accent-amber-text/90 text-white shrink-0">
                Review Invitation <ArrowRight className="ml-1.5 h-3.5 w-3.5" />
              </Button>
            </Link>
          </div>
        )}

        {/* Quick Stats Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <Card className="bg-surface border-border-subtle shadow-xs">
            <CardContent className="p-5 flex flex-col justify-between h-full">
              <div className="flex justify-between items-start mb-4">
                <div className="h-10 w-10 rounded-md bg-accent-forest/10 flex items-center justify-center">
                  <FolderOpen className="h-5 w-5 text-accent-forest" />
                </div>
                <Link href="/explorer" className="text-xs text-muted-foreground hover:text-accent-forest inline-flex items-center">
                  Browse <ArrowRight className="ml-1 h-3 w-3" />
                </Link>
              </div>
              <div>
                <h2 className="text-3xl font-bold font-mono tabular-nums text-foreground">
                  {loading ? '...' : total.toLocaleString()}
                </h2>
                <p className="text-sm font-medium text-muted-foreground mt-1">Total Sightings</p>
              </div>
            </CardContent>
          </Card>

          <Card className="bg-surface border-border-subtle shadow-xs relative overflow-hidden">
            <div aria-hidden="true" className="absolute top-0 left-0 w-1 h-full bg-accent-amber" />
            <CardContent className="p-5 flex flex-col justify-between h-full pl-6">
              <div className="flex justify-between items-start mb-4">
                <div className="h-10 w-10 rounded-md bg-accent-amber/12 flex items-center justify-center">
                  <AlertTriangle className="h-5 w-5 text-accent-amber-text" />
                </div>
                {needsReview > 0 && (
                  <Link
                    href="/review"
                    className="text-xs font-medium text-accent-amber-text hover:underline inline-flex items-center h-7"
                  >
                    Review Queue <ArrowRight className="ml-1 h-3 w-3" />
                  </Link>
                )}
              </div>
              <div>
                <h2 className="text-3xl font-bold font-mono tabular-nums text-foreground">
                  {loading ? '...' : needsReview.toLocaleString()}
                </h2>
                <p className="text-sm font-medium text-muted-foreground mt-1">Needs Review</p>
              </div>
            </CardContent>
          </Card>

          <Card className="bg-surface border-border-subtle shadow-xs relative overflow-hidden">
            <div aria-hidden="true" className="absolute top-0 left-0 w-1 h-full bg-success" />
            <CardContent className="p-5 flex flex-col justify-between h-full pl-6">
              <div className="flex justify-between items-start mb-4">
                <div className="h-10 w-10 rounded-md bg-success/10 flex items-center justify-center">
                  <CheckCircle2 className="h-5 w-5 text-success" />
                </div>
                <span className="text-xs font-mono tabular-nums text-muted-foreground">
                  {loading ? '' : `${verifiedPercent.toFixed(0)}%`}
                </span>
              </div>
              <div>
                <h2 className="text-3xl font-bold font-mono tabular-nums text-foreground">
                  {loading ? '...' : verified.toLocaleString()}
                </h2>
                <p className="text-sm font-medium text-muted-foreground mt-1">Verified Observations</p>
              </div>
            </CardContent>
          </Card>

          <Card className="bg-surface border-border-subtle shadow-xs relative overflow-hidden">
            <div aria-hidden="true" className="absolute top-0 left-0 w-1 h-full bg-error" />
            <CardContent className="p-5 flex flex-col justify-between h-full pl-6">
              <div className="flex justify-between items-start mb-4">
                <div className="h-10 w-10 rounded-md bg-error/10 flex items-center justify-center">
                  <Activity className="h-5 w-5 text-error" />
                </div>
                {mlFailed > 0 && (
                  <Link
                    href="/explorer"
                    className="text-xs font-medium text-error hover:underline inline-flex items-center h-7"
                  >
                    Inspect <ArrowRight className="ml-1 h-3 w-3" />
                  </Link>
                )}
              </div>
              <div>
                <h2 className="text-3xl font-bold font-mono tabular-nums text-foreground">
                  {loading ? '...' : mlFailed.toLocaleString()}
                </h2>
                <p className="text-sm font-medium text-muted-foreground mt-1">ML Failed</p>
              </div>
            </CardContent>
          </Card>
        </div>

        {/* Workspace Snapshot (Zero extra API calls — shares warm analytics cache) */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <Card className="lg:col-span-2 bg-surface border-border-subtle">
            <CardHeader className="flex flex-row items-center justify-between pb-3">
              <div>
                <CardTitle className="font-heading text-lg flex items-center gap-2">
                  <Leaf className="h-4 w-4 text-accent-forest" /> Top Observed Species
                </CardTitle>
                <CardDescription>Live classification breakdown across this project</CardDescription>
              </div>
              <Link href="/analytics" className="text-xs font-medium text-accent-forest hover:underline inline-flex items-center">
                Full Analytics <ArrowRight className="ml-1 h-3 w-3" />
              </Link>
            </CardHeader>
            <CardContent>
              {loading ? (
                <div className="space-y-3 py-2">
                  {Array.from({ length: 4 }).map((_, idx) => (
                    <div key={idx} className="h-6 bg-surface-sunken rounded animate-pulse" />
                  ))}
                </div>
              ) : topSpecies.length === 0 ? (
                <p className="text-sm text-muted-foreground py-6 text-center">
                  No identified species yet. Upload camera trap images to run MegaDetector &amp; SpeciesNet.
                </p>
              ) : (
                <div className="space-y-3">
                  {topSpecies.map((sp) => {
                    const widthPct = Math.max(8, Math.round((sp.count / maxSpeciesCount) * 100));
                    return (
                      <div key={sp.name} className="space-y-1">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-medium text-foreground capitalize">{sp.name}</span>
                          <span className="font-mono text-muted-foreground">{sp.count.toLocaleString()}</span>
                        </div>
                        <div className="h-2 bg-surface-sunken rounded-full overflow-hidden">
                          <div
                            className="h-full bg-accent-forest rounded-full transition-all duration-300"
                            style={{ width: `${widthPct}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </CardContent>
          </Card>

          <Card className="bg-surface border-border-subtle flex flex-col justify-between">
            <CardHeader className="pb-3">
              <CardTitle className="font-heading text-lg">Survey Telemetry &amp; Assets</CardTitle>
              <CardDescription>Infrastructure and spatial footprint</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3 flex-1">
              <Link href="/analytics" className="flex items-center justify-between p-2.5 rounded-lg bg-surface-sunken/70 hover:bg-surface-sunken transition-colors">
                <span className="text-xs font-medium text-muted-foreground flex items-center gap-2">
                  <Leaf className="h-4 w-4 text-accent-forest" /> Species Richness
                </span>
                <span className="text-sm font-mono font-semibold text-foreground">{loading ? '...' : speciesCount}</span>
              </Link>
              <Link href="/cameras" className="flex items-center justify-between p-2.5 rounded-lg bg-surface-sunken/70 hover:bg-surface-sunken transition-colors">
                <span className="text-xs font-medium text-muted-foreground flex items-center gap-2">
                  <Camera className="h-4 w-4 text-accent-sky" /> Camera Stations
                </span>
                <span className="text-sm font-mono font-semibold text-foreground">{loading ? '...' : camerasCount}</span>
              </Link>
              <Link href="/map" className="flex items-center justify-between p-2.5 rounded-md bg-surface-sunken/70 hover:bg-surface-sunken transition-colors">
                <span className="text-xs font-medium text-muted-foreground flex items-center gap-2">
                  <Map className="h-4 w-4 text-accent-amber-text" /> Geo-Located Sightings
                </span>
                <span className="text-sm font-mono tabular-nums font-semibold text-foreground">{loading ? '...' : mappedCount.toLocaleString()}</span>
              </Link>
              <Link href="/documents" className="flex items-center justify-between p-2.5 rounded-lg bg-surface-sunken/70 hover:bg-surface-sunken transition-colors">
                <span className="text-xs font-medium text-muted-foreground flex items-center gap-2">
                  <FileText className="h-4 w-4 text-muted-foreground" /> Documents &amp; Exports
                </span>
                <span className="text-sm font-mono font-semibold text-foreground">{loading ? '...' : docsCount}</span>
              </Link>
            </CardContent>
          </Card>
        </div>

        {/* Action Cards */}
        <div>
          <h2 className="text-xl font-heading font-semibold text-foreground mb-4">Quick Workflows</h2>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-5">
            {canUpload && (
              <button
                onClick={() => setIsUploadOpen(true)}
                className="text-left block group h-full"
              >
                <Card className="h-full border-border-subtle bg-surface hover:border-accent-forest/50 hover:shadow-md transition-all duration-200">
                  <CardHeader>
                    <div className="h-11 w-11 bg-surface-sunken border border-border-subtle text-foreground rounded-xl flex items-center justify-center mb-3 group-hover:bg-accent-forest group-hover:text-white transition-colors">
                      <Upload className="h-5 w-5" />
                    </div>
                    <CardTitle className="font-heading text-[16px] text-foreground group-hover:text-accent-forest transition-colors">Upload Data</CardTitle>
                    <CardDescription className="text-xs">Upload camera trap images or clips for automated MegaDetector &amp; SpeciesNet processing.</CardDescription>
                  </CardHeader>
                </Card>
              </button>
            )}

            <Link href="/explorer" className="block group h-full">
              <Card className="h-full border-border-subtle bg-surface shadow-xs hover:border-accent-amber-text/50 hover:shadow-md transition-all duration-200">
                <CardHeader>
                  <div className="h-10 w-10 bg-surface-sunken border border-border-subtle text-foreground rounded-md flex items-center justify-center mb-3 group-hover:bg-accent-amber-text group-hover:text-white transition-colors">
                    <FolderOpen className="h-5 w-5" />
                  </div>
                  <CardTitle className="font-heading text-[16px] text-foreground group-hover:text-accent-amber-text transition-colors">Sighting Explorer</CardTitle>
                  <CardDescription className="text-xs">Filter by species, tags, folders, confidence score, and human activity triage.</CardDescription>
                </CardHeader>
              </Card>
            </Link>

            <Link href="/map" className="block group h-full">
              <Card className="h-full border-border-subtle bg-surface hover:border-accent-sky/50 hover:shadow-md transition-all duration-200">
                <CardHeader>
                  <div className="h-11 w-11 bg-surface-sunken border border-border-subtle text-foreground rounded-xl flex items-center justify-center mb-3 group-hover:bg-accent-sky group-hover:text-white transition-colors">
                    <Map className="h-5 w-5" />
                  </div>
                  <CardTitle className="font-heading text-[16px] text-foreground group-hover:text-accent-sky transition-colors">Spatial Map</CardTitle>
                  <CardDescription className="text-xs">Inspect camera clusters, species hotspots, and export GIS GeoJSON layers.</CardDescription>
                </CardHeader>
              </Card>
            </Link>

            <Link href={needsReview > 0 ? "/review" : "/reports"} className="block group h-full">
              <Card className="h-full border-border-subtle bg-surface hover:border-accent-forest/50 hover:shadow-md transition-all duration-200">
                <CardHeader>
                  <div className="h-11 w-11 bg-surface-sunken border border-border-subtle text-foreground rounded-xl flex items-center justify-center mb-3 group-hover:bg-accent-forest group-hover:text-white transition-colors">
                    {needsReview > 0 ? <CheckCircle2 className="h-5 w-5" /> : <ScrollText className="h-5 w-5" />}
                  </div>
                  <CardTitle className="font-heading text-[16px] text-foreground group-hover:text-accent-forest transition-colors">
                    {needsReview > 0 ? "Review Sightings" : "ESG & Reports"}
                  </CardTitle>
                  <CardDescription className="text-xs">
                    {needsReview > 0
                      ? `Confirm or reclassify ${needsReview.toLocaleString()} low-confidence detection${needsReview === 1 ? '' : 's'}.`
                      : "Generate SHA-256 provenance certificates and TDWG Camtrap DP packages."}
                  </CardDescription>
                </CardHeader>
              </Card>
            </Link>

            {!canUpload && (
              <Link href="/analytics" className="block group h-full">
                <Card className="h-full border-border-subtle bg-surface hover:border-accent-sky/50 hover:shadow-md transition-all duration-200">
                  <CardHeader>
                    <div className="h-11 w-11 bg-surface-sunken border border-border-subtle text-foreground rounded-xl flex items-center justify-center mb-3 group-hover:bg-accent-sky group-hover:text-white transition-colors">
                      <BarChart3 className="h-5 w-5" />
                    </div>
                    <CardTitle className="font-heading text-[16px] text-foreground group-hover:text-accent-sky transition-colors">Analytics</CardTitle>
                    <CardDescription className="text-xs">View circadian activity, diversity indices, and temporal survey trends.</CardDescription>
                  </CardHeader>
                </Card>
              </Link>
            )}
          </div>
        </div>

        <UploadDialog
          isOpen={isUploadOpen}
          onClose={() => setIsUploadOpen(false)}
          projectId={activeProject.id}
          onUploadComplete={() => {
            setIsUploadOpen(false);
            invalidateQueryCache(`analytics:${activeProject.id}`);
            router.push('/explorer');
          }}
        />
      </div>
    </div>
  );
}

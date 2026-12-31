'use client';

import { useEffect, useState, useMemo } from "react";
import { useProject } from "@/contexts/ProjectContext";
import { fetchProjectAnalytics, fetchCameras, Camera } from "@/lib/api";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { AlertTriangle, BarChart3, TrendingUp, Search, Camera as CameraIcon, MapPin, AlertCircle, FileText, CheckCircle2, ExternalLink, Leaf, Activity } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { 
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip as RechartsTooltip, ResponsiveContainer,
  LineChart, Line, PieChart, Pie, Cell, Legend, AreaChart, Area
} from "recharts";
import Link from "next/link";
import { getQueryCache, setQueryCache } from "@/lib/query-cache";

interface AnalyticsStats {
  headerStats: {
    totalSightings: number;
    totalCameras: number;
    totalSpecies: number;
    needsReviewCount: number;
    verifiedPercent: number;
    emptyFramePercent: number;
    documentsCount: number;
  };
  statusCounts: Record<string, number>;
  speciesDistribution: { name: string; count: number }[];
  timeSeries: { date: string; total: number; verified: number; auto_tagged: number; needs_review: number; empty: number }[];
  perCamera: Record<string, { sightings_count: number; empty_frame_count: number; last_activity: string | null }>;
  confidenceDistribution: { range: string; count: number }[];
  reviewQueueHealth: {
    backlogTrend: { date: string; added: number; verified: number; remaining: number }[];
    avgTimeToVerifyHours: number;
  };
  locationCoverage: {
    mapped: number;
    unmapped: number;
  };
  speciesTrends?: { date: string; [species: string]: number | string }[];
  topSpecies?: string[];
  biodiversity?: {
    speciesRichness: number;
    shannonIndex: number;
    pielouEvenness: number;
    totalIdentified: number;
  };
}

export default function AnalyticsPage() {
  const { activeProject } = useProject();
  const [stats, setStats] = useState<AnalyticsStats | null>(() => {
    if (activeProject) return getQueryCache<AnalyticsStats>(`analytics:${activeProject.id}:all:all`) || null;
    return null;
  });
  const [loading, setLoading] = useState(() => {
    if (activeProject && getQueryCache(`analytics:${activeProject.id}:all:all`)) return false;
    return true;
  });
  const [error, setError] = useState<string | null>(null);
  const [cameras, setCameras] = useState<Camera[]>([]);
  const [activeCamera, setActiveCamera] = useState<string>('all');
  const [activeLocationStatus, setActiveLocationStatus] = useState<string>('all');
  const [hiddenSpecies, setHiddenSpecies] = useState<string[]>([]);
  const [retryCount, setRetryCount] = useState(0);
  const visibleSpecies = (stats?.topSpecies ?? []).filter(sp => !hiddenSpecies.includes(sp));

  const toggleSpecies = (sp: string) => {
    setHiddenSpecies(prev =>
      prev.includes(sp) ? prev.filter(s => s !== sp) : [...prev, sp]
    );
  };

  useEffect(() => {
    let mounted = true;
    async function loadStats() {
      if (!activeProject) {
        setLoading(false);
        return;
      }
      const cacheKey = `analytics:${activeProject.id}:${activeCamera}:${activeLocationStatus}`;
      const cached = getQueryCache<AnalyticsStats>(cacheKey);
      if (cached) {
        setStats(cached);
        setLoading(false);
      } else {
        setLoading(true);
      }
      setError(null);
      try {
        const [data, cams] = await Promise.all([
          fetchProjectAnalytics(
            activeProject.id, 
            activeCamera === 'all' ? undefined : activeCamera,
            activeLocationStatus === 'all' ? undefined : activeLocationStatus
          ),
          fetchCameras(activeProject.id)
        ]);
        if (mounted) {
          setStats(data);
          setCameras(cams);
          setQueryCache(cacheKey, data);
        }
      } catch (err: unknown) {
        if (mounted) {
          if (err instanceof Error) {
            setError(err.message);
          } else {
            setError("Failed to load analytics");
          }
        }
      } finally {
        if (mounted) setLoading(false);
      }
    }
    loadStats();
    return () => { mounted = false; };
  }, [activeProject, activeCamera, activeLocationStatus, retryCount]);

  const quietCameras = useMemo(() => {
    if (!stats?.perCamera || cameras.length === 0) return [];
    const now = new Date();
    const thresholdMs = 14 * 24 * 60 * 60 * 1000; // 14 days
    
    return cameras.filter(cam => {
      const perCamData = stats.perCamera[cam.id];
      if (!perCamData?.last_activity) return true; // Never active
      const lastActivity = new Date(perCamData.last_activity);
      return (now.getTime() - lastActivity.getTime()) > thresholdMs;
    });
  }, [stats, cameras]);

  if (!activeProject) {
    return (
      <div className="p-4 sm:p-8 bg-base bg-topo-pattern min-h-full flex items-center justify-center">
        <div className="flex flex-col items-center justify-center p-10 sm:p-14 bg-surface border border-dashed border-border-subtle rounded-md text-center max-w-md shadow-xs">
          <BarChart3 className="h-11 w-11 text-muted-foreground/40 mb-4" />
          <h3 className="text-lg font-heading font-semibold mb-2">No Project Selected</h3>
          <p className="text-sm text-muted-foreground">
            Select a project from the sidebar to view analytics.
          </p>
        </div>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="p-4 sm:p-6 md:p-8 bg-base min-h-full space-y-6">
        <div className="h-8 w-48 bg-surface-sunken animate-pulse rounded-md" />
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          {[1,2,3,4].map(i => <div key={i} className="h-24 bg-surface-sunken animate-pulse rounded-md" />)}
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="h-80 bg-surface-sunken animate-pulse rounded-md" />
          <div className="h-80 bg-surface-sunken animate-pulse rounded-md" />
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="p-4 sm:p-8 bg-base min-h-full">
        <div role="alert" className="p-4 bg-error/10 border border-error/30 rounded-md text-error text-sm flex flex-wrap items-center justify-between gap-3">
          <span className="flex items-center gap-2"><AlertTriangle className="h-4 w-4 shrink-0" /> {error}</span>
          <Button size="sm" variant="outline" onClick={() => setRetryCount(c => c + 1)} className="border-error/30 text-error hover:bg-error/10">
            Retry
          </Button>
        </div>
      </div>
    );
  }

  if (!stats) return null;

  const { 
    headerStats, 
    speciesDistribution, 
    timeSeries, 
    perCamera, 
    confidenceDistribution,
    reviewQueueHealth,
    locationCoverage
  } = stats;

  const topSpecies = speciesDistribution?.slice(0, 10) || [];
  const speciesPalette = ['#2F6B3C', '#2A6F94', '#B5720B', '#A6402F', '#3E7A4E', '#5C6255'];
  const chartTooltipStyle = {
    backgroundColor: '#FFFFFF',
    borderColor: '#DCDFD4',
    color: '#1B1F18',
    borderRadius: '6px',
    fontSize: '12px',
    boxShadow: '0 4px 12px rgba(27,31,24,0.08)',
  };

  const locationData = [
    { name: 'Mapped', value: locationCoverage?.mapped || 0, color: '#2F6B3C' },
    { name: 'No Location', value: locationCoverage?.unmapped || 0, color: '#8A9082' }
  ].filter(d => d.value > 0);

  return (
    <div className="p-4 sm:p-6 md:p-8 bg-base min-h-full space-y-6 sm:space-y-8">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <h1 className="font-heading text-2xl sm:text-3xl font-bold text-foreground mb-1">Analytics</h1>
          <p className="text-sm text-muted-foreground">Insights for <span className="font-semibold text-foreground">{activeProject.name}</span></p>
        </div>
        
        {/* Filter Bar */}
        <div className="flex flex-wrap items-center gap-2 w-full md:w-auto">
          <Select value={activeCamera} onValueChange={(v) => setActiveCamera(v || 'all')}>
            <SelectTrigger className="h-9 text-sm w-full sm:w-48 bg-surface border-border-subtle">
              <CameraIcon className="h-4 w-4 mr-2 text-muted-foreground" />
              <SelectValue placeholder="All Cameras" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Cameras</SelectItem>
              <SelectItem value="unlinked">Unlinked (No Camera)</SelectItem>
              {cameras.map(c => (
                <SelectItem key={c.id} value={c.id}>
                  {c.name}{c.is_demo ? ' (Demo)' : ''}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Select value={activeLocationStatus} onValueChange={(v) => setActiveLocationStatus(v || 'all')}>
            <SelectTrigger className="h-9 text-sm w-full sm:w-40 bg-surface border-border-subtle">
              <MapPin className="h-4 w-4 mr-2 text-muted-foreground" />
              <SelectValue placeholder="All Locations" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Locations</SelectItem>
              <SelectItem value="has_location">Has Location</SelectItem>
              <SelectItem value="no_location">No Location</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>

      {/* Camera Gone Quiet Banner */}
      {quietCameras.length > 0 && (
        <div className="flex items-start gap-3 p-4 bg-error/5 border border-error/25 rounded-md">
          <AlertCircle className="h-5 w-5 text-error shrink-0 mt-0.5" />
          <div className="flex-1 min-w-0">
            <h4 className="text-sm font-semibold text-error">Cameras Gone Quiet</h4>
            <p className="text-xs text-foreground/80 mt-0.5">
              {quietCameras.length} camera(s) have not uploaded any sightings in over 14 days:{' '}
              <span className="font-medium text-foreground">
                {quietCameras.map(c => c.name).join(', ')}
              </span>
            </p>
          </div>
        </div>
      )}

      {/* Header Stats */}
      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-7 gap-3 sm:gap-4">
        <StatCard title="Total Sightings" value={headerStats?.totalSightings || 0} icon={<BarChart3 className="h-4 w-4 text-muted-foreground" />} />
        <StatCard title="Cameras" value={headerStats?.totalCameras || 0} icon={<CameraIcon className="h-4 w-4 text-muted-foreground" />} />
        <StatCard title="Species Detected" value={headerStats?.totalSpecies || 0} icon={<Search className="h-4 w-4 text-muted-foreground" />} />
        <StatCard title="Needs Review" value={headerStats?.needsReviewCount || 0} icon={<AlertTriangle className="h-4 w-4 text-accent-amber-text" />} valueClassName="text-accent-amber-text" />
        <StatCard title="Verified" value={`${Math.round(headerStats?.verifiedPercent || 0)}%`} icon={<CheckCircle2 className="h-4 w-4 text-accent-forest" />} />
        <StatCard title="Empty Frames" value={`${Math.round(headerStats?.emptyFramePercent || 0)}%`} icon={<BarChart3 className="h-4 w-4 text-muted-foreground" />} />
        <StatCard title="Documents" value={headerStats?.documentsCount || 0} icon={<FileText className="h-4 w-4 text-muted-foreground" />} />
      </div>

      {/* Scientific Biodiversity & Ecological Indicators */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="p-4 rounded-md bg-surface border border-border-subtle flex flex-col justify-between">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Species Richness (S)</span>
            <Leaf className="h-4 w-4 text-accent-forest" />
          </div>
          <p className="text-2xl font-bold font-mono tabular-nums text-accent-forest">
            {stats.biodiversity?.speciesRichness ?? headerStats?.totalSpecies ?? 0}
          </p>
          <p className="text-[11px] text-muted-foreground mt-1">Total distinct species identified in dataset</p>
        </div>

        <div className="p-4 rounded-md bg-surface border border-border-subtle flex flex-col justify-between">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Shannon Diversity (H&apos;)</span>
            <Activity className="h-4 w-4 text-accent-sky" />
          </div>
          <p className="text-2xl font-bold font-mono tabular-nums text-accent-sky">
            {stats.biodiversity?.shannonIndex != null ? stats.biodiversity.shannonIndex.toFixed(2) : '0.00'}
          </p>
          <p className="text-[11px] text-muted-foreground mt-1">Information-entropy community diversity index</p>
        </div>

        <div className="p-4 rounded-md bg-surface border border-border-subtle flex flex-col justify-between">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Pielou&apos;s Evenness (J)</span>
            <BarChart3 className="h-4 w-4 text-accent-amber-text" />
          </div>
          <p className="text-2xl font-bold font-mono tabular-nums text-accent-amber-text">
            {stats.biodiversity?.pielouEvenness != null ? stats.biodiversity.pielouEvenness.toFixed(2) : '0.00'}
          </p>
          <p className="text-[11px] text-muted-foreground mt-1">Equitability ratio (0 = dominant, 1 = uniform)</p>
        </div>

        <div className="p-4 rounded-md bg-surface border border-border-subtle flex flex-col justify-between">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Identified Individuals</span>
            <CheckCircle2 className="h-4 w-4 text-accent-forest" />
          </div>
          <p className="text-2xl font-bold font-mono tabular-nums text-foreground">
            {stats.biodiversity?.totalIdentified ?? (headerStats?.totalSightings ? Math.round(headerStats.totalSightings * (1 - (headerStats.emptyFramePercent || 0)/100)) : 0)}
          </p>
          <p className="text-[11px] text-muted-foreground mt-1">Animal detections with verified species classes</p>
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
        
        {/* Sightings Over Time - Stacked Area */}
        <Card className="bg-surface border-border-subtle xl:col-span-2">
          <CardHeader>
            <div className="flex items-center gap-2">
              <TrendingUp className="h-4 w-4 text-muted-foreground" />
              <CardTitle className="font-heading text-lg">Sightings Over Time</CardTitle>
            </div>
            <CardDescription>Daily sighting ingestion stacked by verification status</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="h-80 w-full">
              {timeSeries && timeSeries.length > 0 ? (
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={timeSeries} margin={{ top: 5, right: 20, left: 0, bottom: 5 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#DCDFD4" vertical={false} />
                    <XAxis dataKey="date" stroke="#5C6255" tick={{ fill: '#5C6255', fontSize: 12 }} />
                    <YAxis stroke="#5C6255" tick={{ fill: '#5C6255', fontSize: 12 }} />
                    <RechartsTooltip contentStyle={chartTooltipStyle} />
                    <Legend />
                    <Area type="monotone" name="Verified" dataKey="verified" stackId="1" stroke="#2F6B3C" fill="#2F6B3C" fillOpacity={0.75} />
                    <Area type="monotone" name="Auto Tagged" dataKey="auto_tagged" stackId="1" stroke="#B5720B" fill="#B5720B" fillOpacity={0.7} />
                    <Area type="monotone" name="Needs Review" dataKey="needs_review" stackId="1" stroke="#A6402F" fill="#A6402F" fillOpacity={0.7} />
                  </AreaChart>
                </ResponsiveContainer>
              ) : (
                <div className="h-full flex items-center justify-center text-sm text-muted-foreground">Not enough data.</div>
              )}
            </div>
          </CardContent>
        </Card>

        {/* Top Species Chart */}
        <Card className="bg-surface border-border-subtle">
          <CardHeader>
            <CardTitle className="font-heading text-lg">Top Species</CardTitle>
            <CardDescription>Most frequently identified animals</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="h-80 w-full">
              {topSpecies.length > 0 ? (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={topSpecies} layout="vertical" margin={{ top: 5, right: 20, left: 10, bottom: 5 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#DCDFD4" horizontal={false} />
                    <XAxis type="number" stroke="#5C6255" tick={{ fill: '#5C6255', fontSize: 12 }} />
                    <YAxis dataKey="name" type="category" width={100} stroke="#5C6255" tick={{ fill: '#1B1F18', fontSize: 12 }} />
                    <RechartsTooltip contentStyle={chartTooltipStyle} itemStyle={{ color: '#2F6B3C' }} />
                    <Bar dataKey="count" fill="#2F6B3C" radius={[0, 4, 4, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              ) : (
                <div className="h-full flex items-center justify-center text-sm text-muted-foreground">Not enough data.</div>
              )}
            </div>
          </CardContent>
        </Card>

        {/* Confidence Distribution */}
        <Card className="bg-surface border-border-subtle">
          <CardHeader>
            <CardTitle className="font-heading text-lg">Confidence Distribution</CardTitle>
            <CardDescription>AI prediction confidence across sightings</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="h-64 w-full">
              {confidenceDistribution && confidenceDistribution.some((d: { range: string; count: number }) => d.count > 0) ? (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={confidenceDistribution} margin={{ top: 5, right: 10, left: -20, bottom: 5 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#DCDFD4" vertical={false} />
                    <XAxis dataKey="range" stroke="#5C6255" tick={{ fill: '#5C6255', fontSize: 10 }} />
                    <YAxis stroke="#5C6255" tick={{ fill: '#5C6255', fontSize: 10 }} />
                    <RechartsTooltip contentStyle={chartTooltipStyle} />
                    <Bar dataKey="count" fill="#2A6F94" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              ) : (
                <div className="h-full flex items-center justify-center text-sm text-muted-foreground">No confidence data.</div>
              )}
            </div>
          </CardContent>
        </Card>

        {/* Review Queue Health */}
        <Card className="bg-surface border-border-subtle xl:col-span-2">
          <CardHeader>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <CardTitle className="font-heading text-lg">Review Queue Health</CardTitle>
                <CardDescription>Remaining backlog of needs-review sightings over time</CardDescription>
              </div>
              <div className="text-right">
                <p className="text-xs text-muted-foreground">Avg Time to Verify</p>
                <p className="text-lg font-mono tabular-nums font-semibold text-foreground">
                  {reviewQueueHealth?.avgTimeToVerifyHours ? `${reviewQueueHealth.avgTimeToVerifyHours.toFixed(1)}h` : '--'}
                </p>
              </div>
            </div>
          </CardHeader>
          <CardContent>
            <div className="h-64 w-full">
              {reviewQueueHealth?.backlogTrend && reviewQueueHealth.backlogTrend.length > 0 ? (
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={reviewQueueHealth.backlogTrend} margin={{ top: 5, right: 20, left: 0, bottom: 5 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#DCDFD4" vertical={false} />
                    <XAxis dataKey="date" stroke="#5C6255" tick={{ fill: '#5C6255', fontSize: 12 }} />
                    <YAxis stroke="#5C6255" tick={{ fill: '#5C6255', fontSize: 12 }} />
                    <RechartsTooltip contentStyle={chartTooltipStyle} />
                    <Legend />
                    <Line type="monotone" name="Remaining Backlog" dataKey="remaining" stroke="#A6402F" strokeWidth={2} dot={false} />
                  </LineChart>
                </ResponsiveContainer>
              ) : (
                <div className="h-full flex items-center justify-center text-sm text-muted-foreground">Not enough data.</div>
              )}
            </div>
          </CardContent>
        </Card>

        {/* Species Population Trends - Time Series */}
        <Card className="bg-surface border-border-subtle xl:col-span-3">
          <CardHeader>
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <TrendingUp className="h-4 w-4 text-accent-forest" />
                  <CardTitle className="font-heading text-lg">Species Population Trends</CardTitle>
                </div>
                <CardDescription>Relative frequency and temporal activity pattern per top identified species</CardDescription>
              </div>
              {stats.topSpecies && stats.topSpecies.length > 0 && (
                <div className="flex flex-wrap gap-1.5 items-center">
                  <span className="text-[11px] text-muted-foreground mr-1">Filter Species:</span>
                  {stats.topSpecies.map((sp, idx) => {
                    const color = speciesPalette[idx % speciesPalette.length];
                    const isVisible = visibleSpecies.includes(sp);
                    return (
                      <button
                        key={sp}
                        type="button"
                        aria-pressed={isVisible}
                        onClick={() => toggleSpecies(sp)}
                        style={{
                          borderColor: isVisible ? color : '#DCDFD4',
                          color: isVisible ? color : '#5C6255',
                          backgroundColor: isVisible ? `${color}14` : '#FFFFFF',
                        }}
                        className={`px-2.5 py-1 rounded-sm text-xs font-medium border capitalize transition-colors ${isVisible ? '' : 'line-through opacity-70'}`}
                      >
                        {sp}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </CardHeader>
          <CardContent>
            <div className="h-80 w-full">
              {stats.speciesTrends && stats.speciesTrends.length > 0 ? (
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={stats.speciesTrends} margin={{ top: 10, right: 20, left: 0, bottom: 5 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#DCDFD4" vertical={false} />
                    <XAxis dataKey="date" stroke="#5C6255" tick={{ fill: '#5C6255', fontSize: 12 }} />
                    <YAxis stroke="#5C6255" tick={{ fill: '#5C6255', fontSize: 12 }} />
                    <RechartsTooltip contentStyle={chartTooltipStyle} />
                    <Legend />
                    {(stats.topSpecies || []).map((sp, idx) => {
                      if (!visibleSpecies.includes(sp)) return null;
                      const color = speciesPalette[idx % speciesPalette.length];
                      return (
                        <Line
                          key={sp}
                          type="monotone"
                          name={sp}
                          dataKey={sp}
                          stroke={color}
                          strokeWidth={2}
                          dot={{ r: 3, fill: color }}
                          activeDot={{ r: 5 }}
                        />
                      );
                    })}
                  </LineChart>
                </ResponsiveContainer>
              ) : (
                <div className="h-full flex items-center justify-center text-sm text-muted-foreground">
                  No species trend data available yet for the selected filters.
                </div>
              )}
            </div>
          </CardContent>
        </Card>

        {/* Per-Camera Breakdown */}
        <Card className="bg-surface border-border-subtle xl:col-span-2">
          <CardHeader>
            <CardTitle className="font-heading text-lg">Camera Breakdown</CardTitle>
            <CardDescription>Activity and empty-frame rates per camera</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="text-xs text-muted-foreground uppercase bg-surface-sunken">
                  <tr>
                    <th className="px-4 py-3 rounded-tl-sm">Camera Name</th>
                    <th className="px-4 py-3">Sightings</th>
                    <th className="px-4 py-3">Empty Frame Rate</th>
                    <th className="px-4 py-3 rounded-tr-sm">Last Activity</th>
                  </tr>
                </thead>
                <tbody>
                  {cameras.map(c => {
                    const data = perCamera?.[c.id] || { sightings_count: 0, empty_frame_count: 0, last_activity: null };
                    const rate = data.sightings_count > 0 ? (data.empty_frame_count / data.sightings_count) * 100 : 0;
                    return (
                      <tr key={c.id} className="border-b border-border-subtle hover:bg-surface-sunken/50">
                        <td className="px-4 py-3 font-medium text-foreground">
                          {c.name} {c.is_demo && <span className="text-[10px] bg-accent-amber/12 text-accent-amber-text px-1.5 py-0.5 rounded-sm ml-2 uppercase">Demo</span>}
                        </td>
                        <td className="px-4 py-3 font-mono tabular-nums">{data.sightings_count}</td>
                        <td className="px-4 py-3 font-mono tabular-nums">
                          <div className="flex items-center gap-2">
                            <div className="w-16 h-2 bg-surface-sunken rounded-full overflow-hidden">
                              <div className="h-full bg-muted-foreground/50" style={{ width: `${rate}%` }} />
                            </div>
                            <span>{rate.toFixed(1)}%</span>
                          </div>
                        </td>
                        <td className="px-4 py-3 text-muted-foreground font-mono text-xs">
                          {data.last_activity ? new Date(data.last_activity).toLocaleDateString() : 'Never'}
                        </td>
                      </tr>
                    );
                  })}
                  {cameras.length === 0 && (
                    <tr>
                      <td colSpan={4} className="px-4 py-8 text-center text-muted-foreground">No cameras registered.</td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>

        {/* Location Coverage */}
        <Card className="bg-surface border-border-subtle">
          <CardHeader>
            <CardTitle className="font-heading text-lg">Location Coverage</CardTitle>
            <CardDescription>Sightings with assigned coordinates</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col items-center justify-center">
            <div className="h-48 w-full mb-4">
              {locationData.length > 0 ? (
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie data={locationData} cx="50%" cy="50%" innerRadius={40} outerRadius={70} paddingAngle={5} dataKey="value">
                      {locationData.map((entry, index) => (
                        <Cell key={`cell-${index}`} fill={entry.color} />
                      ))}
                    </Pie>
                    <RechartsTooltip contentStyle={chartTooltipStyle} />
                    <Legend />
                  </PieChart>
                </ResponsiveContainer>
              ) : (
                <div className="h-full flex items-center justify-center text-sm text-muted-foreground">No location data.</div>
              )}
            </div>
            {locationCoverage?.unmapped > 0 && (
              <Link href="/map?location_status=no_location" className="text-sm font-medium text-accent-forest hover:underline flex items-center gap-1.5">
                View {locationCoverage.unmapped} unmapped sightings <ExternalLink className="h-3 w-3" />
              </Link>
            )}
          </CardContent>
        </Card>

      </div>
    </div>
  );
}

function StatCard({ title, value, icon, valueClassName = "text-foreground" }: { title: string; value: string | number; icon: React.ReactNode, valueClassName?: string }) {
  return (
    <Card className="bg-surface border-border-subtle">
      <CardContent className="p-4 flex flex-col justify-between h-full min-h-24">
        <div className="flex justify-between items-start mb-2">
          <p className="text-xs text-muted-foreground font-medium">{title}</p>
          {icon}
        </div>
        <p className={`text-2xl font-mono tabular-nums font-bold ${valueClassName}`}>{value}</p>
      </CardContent>
    </Card>
  );
}

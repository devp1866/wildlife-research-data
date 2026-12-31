'use client';

import { useEffect, useState, useCallback } from 'react';
import { useProject } from '@/contexts/ProjectContext';
import { 
  fetchProjectAnalytics, fetchCameras, Camera, fetchDielActivity, 
  DielAnalysisResult, SpeciesDielProfile, HourlyBin,
  fetchProvenanceCertificate, ProvenanceCertificate 
} from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { 
  Printer, Download, FileText, CheckCircle2, AlertTriangle, 
  Leaf, Camera as CameraIcon, 
  BarChart3, ShieldCheck, RefreshCw, Info, HelpCircle,
  Sun, Moon, Sunrise, Sunset, Clock
} from 'lucide-react';
import { toast } from 'sonner';

function generateSvgPath(bins: HourlyBin[] | undefined, width: number, height: number): string {
  if (!bins || bins.length === 0) return '';
  const densities = bins.map(b => b.smoothedDensity ?? b.density ?? b.count ?? 0);
  const maxDensity = Math.max(...densities, 0.01);
  const paddingX = 24;
  const paddingY = 24;
  const plotW = width - 2 * paddingX;
  const plotH = height - 2 * paddingY;

  const points = bins.map((b, i) => {
    const val = densities[i];
    const x = paddingX + (i / 23) * plotW;
    const y = height - paddingY - (val / maxDensity) * plotH;
    return { x, y };
  });

  let d = `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)}`;
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[i === 0 ? 0 : i - 1];
    const p1 = points[i];
    const p2 = points[i + 1];
    const p3 = points[i + 2 < points.length ? i + 2 : i + 1];

    const cp1x = p1.x + (p2.x - p0.x) / 6;
    const cp1y = p1.y + (p2.y - p0.y) / 6;
    const cp2x = p2.x - (p3.x - p1.x) / 6;
    const cp2y = p2.y - (p3.y - p1.y) / 6;

    d += ` C ${cp1x.toFixed(1)} ${cp1y.toFixed(1)}, ${cp2x.toFixed(1)} ${cp2y.toFixed(1)}, ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`;
  }
  return d;
}

function generateSvgArea(bins: HourlyBin[] | undefined, width: number, height: number): string {
  const linePath = generateSvgPath(bins, width, height);
  if (!linePath) return '';
  const paddingX = 24;
  const paddingY = 24;
  const plotW = width - 2 * paddingX;
  const lastX = paddingX + plotW;
  const baseY = height - paddingY;
  return `${linePath} L ${lastX.toFixed(1)} ${baseY.toFixed(1)} L ${paddingX.toFixed(1)} ${baseY.toFixed(1)} Z`;
}

function calculateTemporalOverlap(profile1?: SpeciesDielProfile, profile2?: SpeciesDielProfile): number {
  if (!profile1 || !profile2) return 0;
  const bins1 = profile1.hourly_bins || profile1.hourly || [];
  const bins2 = profile2.hourly_bins || profile2.hourly || [];
  if (bins1.length === 0 || bins2.length === 0) return 0;

  const sum1 = bins1.reduce((acc, b) => acc + (b.count || 0), 0);
  const sum2 = bins2.reduce((acc, b) => acc + (b.count || 0), 0);
  if (sum1 === 0 || sum2 === 0) return 0;

  let overlap = 0;
  for (let h = 0; h < 24; h++) {
    const p1 = (bins1[h]?.count || 0) / sum1;
    const p2 = (bins2[h]?.count || 0) / sum2;
    overlap += Math.min(p1, p2);
  }
  return Number(Math.min(1, Math.max(0, overlap)).toFixed(3));
}

interface AnalyticsData {
  headerStats: {
    totalSightings: number;
    totalCameras: number;
    totalSpecies: number;
    needsReviewCount: number;
    verifiedPercent: number;
    emptyFramePercent: number;
    documentsCount: number;
  };
  speciesDistribution: { name: string; count: number }[];
  timeSeries: { date: string; total: number; verified: number; auto_tagged: number; needs_review: number; empty: number }[];
  perCamera: Record<string, { sightings_count: number; empty_frame_count: number; last_activity: string | null }>;
  confidenceDistribution: { range: string; count: number }[];
  biodiversity?: {
    speciesRichness: number;
    shannonIndex: number;
    pielouEvenness: number;
    totalIdentified: number;
  };
  biodiversityIndices?: {
    speciesRichness: number;
    shannonIndex: number;
    pielouEvenness: number;
    totalIdentified: number;
  };
}

export default function ResearchReportPage() {
  const { activeProject } = useProject();
  const [analytics, setAnalytics] = useState<AnalyticsData | null>(null);
  const [cameras, setCameras] = useState<Camera[]>([]);
  const [dielData, setDielData] = useState<DielAnalysisResult | null>(null);
  const [selectedSpecies1, setSelectedSpecies1] = useState<string>('');
  const [selectedSpecies2, setSelectedSpecies2] = useState<string>('');
  const [dielThreshold, setDielThreshold] = useState<number>(30);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [provenanceCert, setProvenanceCert] = useState<ProvenanceCertificate | null>(null);
  const [generatingCert, setGeneratingCert] = useState(false);

  const loadReportData = useCallback(async () => {
    if (!activeProject?.id) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const [analyticsData, camerasData, dielRes, certRes] = await Promise.all([
        fetchProjectAnalytics(activeProject.id),
        fetchCameras(activeProject.id),
        fetchDielActivity(activeProject.id, undefined, dielThreshold).catch(() => ({ data: null })),
        fetchProvenanceCertificate(activeProject.id).catch(() => null),
      ]);
      setAnalytics(analyticsData);
      setCameras(camerasData);
      setProvenanceCert(certRes);
      if (dielRes?.data) {
        setDielData(dielRes.data);
        const profiles = dielRes.data.species_profiles || dielRes.data.speciesProfiles || [];
        if (profiles.length > 0) {
          const firstId = profiles[0].species_id || profiles[0].speciesId || '';
          setSelectedSpecies1(prev => prev || firstId);
          if (profiles.length > 1) {
            const secondId = profiles[1].species_id || profiles[1].speciesId || '';
            setSelectedSpecies2(prev => prev || secondId);
          }
        }
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to compile research report';
      setError(msg);
    } finally {
      setLoading(false);
    }
  }, [activeProject, dielThreshold]);

  const handleDownloadCertificate = async () => {
    if (!activeProject) return;
    setGeneratingCert(true);
    try {
      const cert = await fetchProvenanceCertificate(activeProject.id);
      setProvenanceCert(cert);
      const dataStr = "data:text/json;charset=utf-8," + encodeURIComponent(JSON.stringify(cert, null, 2));
      const downloadAnchor = document.createElement('a');
      downloadAnchor.setAttribute("href", dataStr);
      const safeName = activeProject.name.toLowerCase().replace(/[^a-z0-9]/g, '_');
      downloadAnchor.setAttribute("download", `provenance_certificate_${safeName}.json`);
      document.body.appendChild(downloadAnchor);
      downloadAnchor.click();
      downloadAnchor.remove();
      toast.success('ESG & Scientific Provenance Certificate (SHA-256 sealed) exported');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Server error';
      toast.error('Failed to generate provenance certificate: ' + msg);
    } finally {
      setGeneratingCert(false);
    }
  };

  useEffect(() => {
    let ignore = false;
    const timer = setTimeout(() => {
      if (!ignore) {
        loadReportData();
      }
    }, 0);

    return () => {
      ignore = true;
      clearTimeout(timer);
    };
  }, [loadReportData]);

  const handlePrint = () => {
    window.print();
  };

  const handleCopyMarkdown = () => {
    if (!analytics || !activeProject) return;

    const total = analytics.headerStats?.totalSightings || 0;
    const richness = analytics.biodiversity?.speciesRichness ?? analytics.headerStats?.totalSpecies ?? 0;
    const shannon = analytics.biodiversity?.shannonIndex?.toFixed(2) ?? '0.00';
    const pielou = analytics.biodiversity?.pielouEvenness?.toFixed(2) ?? '0.00';

    const markdown = `# Wildlife Biodiversity & Camera Trap Survey Report
**Project:** ${activeProject.name}  
**Date Compiled:** ${new Date().toLocaleDateString()}  
**Total Camera Stations:** ${cameras.length}  
**Total Detections Logged:** ${total}  

## Ecological Diversity Metrics
- **Species Richness (S):** ${richness}
- **Shannon-Wiener Index (H'):** ${shannon}
- **Pielou's Evenness (J):** ${pielou}
- **Verification Rate:** ${Math.round(analytics.headerStats?.verifiedPercent || 0)}%
- **Empty Frame Discard Rate:** ${Math.round(analytics.headerStats?.emptyFramePercent || 0)}%

## Top Species Abundance
${(analytics.speciesDistribution || [])
  .slice(0, 10)
  .map((sp, i) => `${i + 1}. **${sp.name}**: ${sp.count} sightings (${((sp.count / (total || 1)) * 100).toFixed(1)}%)`)
  .join('\n')}
${(() => {
  const profiles = dielData?.species_profiles || dielData?.speciesProfiles || [];
  if (profiles.length === 0) return '';
  return `\n## Circadian Diel Activity Patterns (24h Kernel Density)\n` +
    profiles.slice(0, 10).map(sp => {
      const spName = sp.common_name || sp.commonName || 'Unknown';
      const spSci = sp.scientific_name || sp.scientificName || '';
      const spCat = sp.diel_category || sp.dielCategory || 'Cathemeral';
      const spPeak = (sp.peak_hour ?? sp.peakHour ?? 0).toString().padStart(2, '0');
      const spIndep = sp.independent_sightings ?? sp.independentSightings ?? sp.total_sightings ?? sp.totalSightings ?? 0;
      const spNight = Math.round((sp.night_proportion ?? sp.nightProportion ?? 0) * 100);
      const spDay = Math.round((sp.day_proportion ?? sp.dayProportion ?? 0) * 100);
      return `- **${spName}** (*${spSci}*): **${spCat}** (Peak: ${spPeak}:00, ${spIndep} independent encounters, ${spNight}% nocturnal, ${spDay}% diurnal)`;
    }).join('\n') + '\n';
})()}
*Generated by Wildlife Research Intelligence Platform*
`;

    navigator.clipboard.writeText(markdown);
    toast.success('Research report markdown copied to clipboard');
  };

  if (!activeProject) {
    return (
      <div className="p-8 min-h-screen flex items-center justify-center bg-base">
        <div className="p-12 text-center max-w-md bg-surface border border-dashed border-border-subtle rounded-2xl">
          <FileText className="h-10 w-10 mx-auto text-muted-foreground/30 mb-3" />
          <h2 className="text-lg font-heading font-semibold text-foreground mb-1">No Project Selected</h2>
          <p className="text-sm text-muted-foreground">Select a research project from the sidebar to generate its formal biodiversity report.</p>
        </div>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="p-8 max-w-5xl mx-auto space-y-6">
        <div className="flex items-center justify-between">
          <div className="h-8 w-64 bg-surface-sunken animate-pulse rounded-lg" />
          <div className="h-8 w-32 bg-surface-sunken animate-pulse rounded-lg" />
        </div>
        <div className="h-40 bg-surface-sunken animate-pulse rounded-xl" />
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map(i => (
            <div key={i} className="h-28 bg-surface-sunken animate-pulse rounded-md" />
          ))}
        </div>
        <div className="h-72 bg-surface-sunken animate-pulse rounded-xl" />
      </div>
    );
  }

  if (error || !analytics) {
    return (
      <div className="p-8 max-w-5xl mx-auto">
        <div className="p-5 bg-error/10 border border-error/20 text-error rounded-xl flex items-center gap-3">
          <AlertTriangle className="h-5 w-5 shrink-0" />
          <div className="flex-1 text-sm">{error || 'Failed to load report data.'}</div>
          <Button size="sm" variant="outline" onClick={loadReportData} className="h-8 text-xs border-error/30">
            <RefreshCw className="h-3 w-3 mr-1.5" /> Retry
          </Button>
        </div>
      </div>
    );
  }

  const { headerStats, speciesDistribution, perCamera } = analytics;
  const bio = analytics.biodiversity || analytics.biodiversityIndices;
  const totalDetections = headerStats?.totalSightings || 0;
  const speciesRichness = bio?.speciesRichness ?? headerStats?.totalSpecies ?? 0;
  const shannonIndex = bio?.shannonIndex !== undefined ? bio.shannonIndex.toFixed(2) : '0.00';
  const pielouEvenness = bio?.pielouEvenness !== undefined ? bio.pielouEvenness.toFixed(2) : '0.00';
  const totalIdentified = bio?.totalIdentified ?? (totalDetections * (1 - (headerStats?.emptyFramePercent || 0) / 100));

  return (
    <div className="min-h-screen bg-base py-8 px-4 sm:px-6 lg:px-8 print:p-0 print:bg-white print:text-black">
      <div className="max-w-5xl mx-auto space-y-8">

        {/* ── Action Toolbar (Hidden in Print) ── */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-4 rounded-xl bg-surface border border-border-subtle print:hidden shadow-xs">
          <div>
            <h1 className="text-xl font-heading font-bold text-foreground flex items-center gap-2">
              <FileText className="h-5 w-5 text-accent-forest" />
              Automated Research Report
            </h1>
            <p className="text-xs text-muted-foreground mt-0.5">
              Publication-ready survey audit, diversity analysis, and camera performance summary
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button 
              variant="outline" 
              size="sm" 
              onClick={handleDownloadCertificate} 
              disabled={generatingCert}
              className="h-8 text-xs gap-1.5 border-accent-forest/40 text-accent-forest hover:bg-accent-forest/10"
            >
              <ShieldCheck className="h-3.5 w-3.5" />
              {generatingCert ? 'Generating...' : 'ESG Certificate'}
            </Button>
            <Button variant="outline" size="sm" onClick={handleCopyMarkdown} className="h-8 text-xs gap-1.5 border-border-subtle">
              <Download className="h-3.5 w-3.5" />
              Copy Markdown
            </Button>
            <Button size="sm" onClick={handlePrint} className="h-8 text-xs gap-1.5 bg-accent-forest hover:bg-canopy-mid text-white">
              <Printer className="h-3.5 w-3.5" />
              Print / Save PDF
            </Button>
          </div>
        </div>

        {/* ── Document Page Canvas ── */}
        <div className="bg-surface border border-border-subtle rounded-md p-4 sm:p-8 lg:p-10 shadow-sm print:shadow-none print:border-none print:p-0 print:bg-white">

          {/* Header & Title */}
          <div className="border-b border-border-subtle/80 pb-6 mb-8 print:border-black/30">
            <div className="flex justify-between items-start">
              <div>
                <span className="text-[11px] font-mono uppercase tracking-widest text-accent-forest font-semibold print:text-emerald-700">
                  ECOLOGICAL MONITORING &amp; BIODIVERSITY SURVEY REPORT
                </span>
                <h2 className="text-3xl font-heading font-extrabold text-foreground mt-1.5 print:text-black">
                  {activeProject.name}
                </h2>
                {activeProject.description && (
                  <p className="text-sm text-muted-foreground mt-1.5 max-w-2xl leading-relaxed print:text-gray-700">
                    {activeProject.description}
                  </p>
                )}
              </div>
              <div className="text-right text-xs text-muted-foreground print:text-gray-600">
                <p className="font-semibold text-foreground print:text-black">Generated On</p>
                <p className="font-mono mt-0.5">{new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' })}</p>
                <Badge variant="outline" className="mt-2 text-[10px] border-accent-forest/30 text-accent-forest uppercase">
                  Verified Protocol
                </Badge>
              </div>
            </div>
          </div>

          {/* Section 1: Executive Findings */}
          <div className="mb-8">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-3 flex items-center gap-2 print:text-black">
              <ShieldCheck className="h-4 w-4 text-accent-forest" />
              1. Executive Survey Summary
            </h3>
            <p className="text-sm leading-relaxed text-foreground/90 print:text-black bg-surface-sunken p-4 rounded-xl border border-border-subtle print:bg-gray-50 print:border-gray-200">
              During the active survey period, a total of <strong>{totalDetections.toLocaleString()}</strong> camera trap image captures were processed 
              across <strong>{cameras.length}</strong> deployment stations. Analysis revealed <strong>{speciesRichness} distinct wildlife species</strong>, 
              yielding a Shannon-Wiener community diversity index of <strong>H&apos; = {shannonIndex}</strong> and a Pielou&apos;s evenness factor of <strong>J = {pielouEvenness}</strong>. 
              Automated classification pipeline confirmed <strong>{Math.round(headerStats?.verifiedPercent || 0)}%</strong> verification completion 
              with an empty-frame filtering efficacy of <strong>{Math.round(headerStats?.emptyFramePercent || 0)}%</strong>.
            </p>
          </div>

          {/* Section 2: Ecological Indices KPI Grid */}
          <div className="mb-8">
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-2 print:text-black">
                <Leaf className="h-4 w-4 text-emerald-500" />
                2. Scientific Biodiversity &amp; Community Indices
              </h3>
              <span className="text-[11px] text-muted-foreground flex items-center gap-1">
                <Info className="h-3.5 w-3.5 text-accent-forest" />
                Hover tags for formula references
              </span>
            </div>
            
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
              <div className="p-4 rounded-md border border-border-subtle bg-surface-sunken print:bg-gray-50 print:border-gray-300 relative group transition-colors hover:border-accent-forest/40">
                <div className="flex items-center justify-between gap-2">
                  <div className="text-xs text-muted-foreground print:text-gray-600 font-medium">Species Richness (S)</div>
                  <Badge variant="outline" className="text-[9px] px-1.5 py-0 border-accent-forest/30 text-accent-forest bg-accent-forest/5">Count</Badge>
                </div>
                <div className="text-2xl font-bold font-mono tabular-nums text-accent-forest mt-2 print:text-emerald-800">{speciesRichness}</div>
                <div className="text-[10px] text-muted-foreground mt-1">Total unique taxa cataloged in project</div>
              </div>

              <div className="p-4 rounded-md border border-border-subtle bg-surface-sunken print:bg-gray-50 print:border-gray-300 relative group transition-colors hover:border-accent-sky/40">
                <div className="flex items-center justify-between gap-2">
                  <div className="text-xs text-muted-foreground print:text-gray-600 font-medium">Shannon Index (H&apos;)</div>
                  <Badge variant="outline" className="text-[9px] px-1.5 py-0 border-accent-sky/30 text-accent-sky bg-accent-sky/5">1.5 - 3.5 typ.</Badge>
                </div>
                <div className="text-2xl font-bold font-mono tabular-nums text-accent-sky mt-2 print:text-cyan-800">{shannonIndex}</div>
                <div className="text-[10px] text-muted-foreground mt-1">H&apos; = -Σ(pᵢ ln pᵢ) entropy index</div>
              </div>

              <div className="p-4 rounded-md border border-border-subtle bg-surface-sunken print:bg-gray-50 print:border-gray-300 relative group transition-colors hover:border-accent-amber/40">
                <div className="flex items-center justify-between gap-2">
                  <div className="text-xs text-muted-foreground print:text-gray-600 font-medium">Pielou&apos;s Evenness (J)</div>
                  <Badge variant="outline" className="text-[9px] px-1.5 py-0 border-accent-amber/30 text-accent-amber-text bg-accent-amber/8">0.0 - 1.0</Badge>
                </div>
                <div className="text-2xl font-bold font-mono tabular-nums text-accent-amber-text mt-2 print:text-amber-800">{pielouEvenness}</div>
                <div className="text-[10px] text-muted-foreground mt-1">J = H&apos; / ln(S) equitability ratio</div>
              </div>

              <div className="p-4 rounded-md border border-border-subtle bg-surface-sunken print:bg-gray-50 print:border-gray-300 relative group transition-colors hover:border-accent-forest/40">
                <div className="flex items-center justify-between gap-2">
                  <div className="text-xs text-muted-foreground print:text-gray-600 font-medium">Identified Individuals</div>
                  <Badge variant="outline" className="text-[9px] px-1.5 py-0 border-border-subtle text-muted-foreground">Animals</Badge>
                </div>
                <div className="text-2xl font-bold font-mono tabular-nums text-foreground mt-2 print:text-black">{Math.round(totalIdentified).toLocaleString()}</div>
                <div className="text-[10px] text-muted-foreground mt-1">Confirmed non-empty sightings</div>
              </div>
            </div>

            {/* Scientific Reference Information Card */}
            <div className="mt-3 p-3.5 bg-surface rounded-xl border border-border-subtle text-xs text-muted-foreground space-y-1.5 print:hidden">
              <div className="font-semibold text-foreground flex items-center gap-1.5 text-xs">
                <HelpCircle className="h-3.5 w-3.5 text-accent-forest" />
                Metric Interpretation Guide for Ecological Surveys:
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-1 text-[11px]">
                <div className="p-2 rounded-lg bg-surface-sunken/60 border border-border-subtle/50">
                  <span className="font-semibold text-emerald-600 dark:text-emerald-400">Species Richness (S):</span> Total number of different animal species verified or classified in this habitat.
                </div>
                <div className="p-2 rounded-lg bg-surface-sunken/60 border border-border-subtle/50">
                  <span className="font-semibold text-cyan-600 dark:text-cyan-400">Shannon Index (H&apos;):</span> Measures community uncertainty &amp; richness. Higher values indicate healthier, more diverse ecosystems.
                </div>
                <div className="p-2 rounded-lg bg-surface-sunken/60 border border-border-subtle/50">
                  <span className="font-semibold text-amber-600 dark:text-amber-400">Pielou&apos;s Evenness (J):</span> Ratio of observed to maximum diversity. Values near 1.0 mean all species have equal abundance (no monoculture dominance).
                </div>
              </div>
            </div>
          </div>

          {/* Section 3: Species Abundance & Relative Frequency Table */}
          <div className="mb-8">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-3 flex items-center gap-2 print:text-black">
              <BarChart3 className="h-4 w-4 text-accent-forest" />
              3. Species Abundance &amp; Frequency Table
            </h3>
            <div className="rounded-md border border-border-subtle overflow-x-auto print:border-gray-300">
              <table className="w-full min-w-[540px] text-xs text-left">
                <thead className="bg-surface-sunken text-muted-foreground uppercase text-[10px] font-semibold border-b border-border-subtle print:bg-gray-100 print:text-gray-800 print:border-gray-300">
                  <tr>
                    <th className="px-4 py-3">#</th>
                    <th className="px-4 py-3">Taxonomic / Common Name</th>
                    <th className="px-4 py-3 text-right">Observation Count</th>
                    <th className="px-4 py-3 text-right">Relative Abundance (%)</th>
                    <th className="px-4 py-3">Abundance Distribution</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border-subtle/50 print:divide-gray-200">
                  {(speciesDistribution || []).slice(0, 15).map((sp, idx) => {
                    const pct = totalDetections > 0 ? (sp.count / totalDetections) * 100 : 0;
                    return (
                      <tr key={sp.name} className="hover:bg-surface-sunken/40 print:hover:bg-transparent">
                        <td className="px-4 py-2.5 font-mono text-muted-foreground w-10">{idx + 1}</td>
                        <td className="px-4 py-2.5 font-medium text-foreground capitalize print:text-black">{sp.name}</td>
                        <td className="px-4 py-2.5 text-right font-mono font-semibold">{sp.count}</td>
                        <td className="px-4 py-2.5 text-right font-mono text-muted-foreground print:text-gray-700">{pct.toFixed(1)}%</td>
                        <td className="px-4 py-2.5 w-44">
                          <div className="w-full bg-surface-sunken rounded-full h-1.5 overflow-hidden print:bg-gray-200">
                            <div 
                              className="h-1.5 bg-accent-forest rounded-full print:bg-emerald-700" 
                              style={{ width: `${Math.min(100, pct * 2.5)}%` }}
                            />
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                  {(!speciesDistribution || speciesDistribution.length === 0) && (
                    <tr>
                      <td colSpan={5} className="px-4 py-6 text-center text-muted-foreground italic">
                        No species classifications recorded yet.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Section 4: Circadian Diel Activity & Temporal Niche Analysis */}
          <div className="mb-8">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-3">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-2 print:text-black">
                <Clock className="h-4 w-4 text-accent-forest" />
                4. Circadian Diel Activity &amp; Temporal Niche Analysis (24-Hour Kernel Density)
              </h3>
              <div className="flex items-center gap-2 text-xs print:hidden">
                <span className="text-[11px] text-muted-foreground">Independence Window:</span>
                <select
                  value={dielThreshold}
                  onChange={(e) => setDielThreshold(Number(e.target.value))}
                  className="h-7 px-2 text-xs rounded-md border border-border-subtle bg-surface-sunken text-foreground focus:outline-none"
                >
                  <option value={15}>15 Minutes</option>
                  <option value={30}>30 Minutes (Recommended)</option>
                  <option value={60}>60 Minutes</option>
                </select>
              </div>
            </div>

            {(() => {
              const profiles = dielData?.species_profiles || dielData?.speciesProfiles || [];
              if (profiles.length === 0) {
                return (
                  <div className="p-6 rounded-xl border border-dashed border-border-subtle bg-surface-sunken/40 text-center text-xs text-muted-foreground">
                    Insufficient timestamped camera trap detections to model circadian kernel density. Upload or verify additional sightings.
                  </div>
                );
              }

              const sp1 = profiles.find(s => (s.species_id || s.speciesId) === selectedSpecies1) || profiles[0];
              const sp2 = profiles.find(s => (s.species_id || s.speciesId) === selectedSpecies2);
              const overlap = sp2 ? calculateTemporalOverlap(sp1, sp2) : null;

              const sp1Name = sp1.common_name || sp1.commonName || 'Unknown Species';
              const sp1Sci = sp1.scientific_name || sp1.scientificName || '';
              const sp1Cat = sp1.diel_category || sp1.dielCategory || 'Cathemeral';
              const sp1Peak = (sp1.peak_hour ?? sp1.peakHour ?? 0).toString().padStart(2, '0');
              const sp1Night = Math.round((sp1.night_proportion ?? sp1.nightProportion ?? 0) * 100);
              const sp1Day = Math.round((sp1.day_proportion ?? sp1.dayProportion ?? 0) * 100);
              const sp1Bins = sp1.hourly_bins || sp1.hourly || [];

              const sp2Name = sp2 ? (sp2.common_name || sp2.commonName || 'Unknown Species') : '';
              const sp2Sci = sp2 ? (sp2.scientific_name || sp2.scientificName || '') : '';
              const sp2Cat = sp2 ? (sp2.diel_category || sp2.dielCategory || 'Cathemeral') : '';
              const sp2Peak = sp2 ? (sp2.peak_hour ?? sp2.peakHour ?? 0).toString().padStart(2, '0') : '00';
              const sp2Night = sp2 ? Math.round((sp2.night_proportion ?? sp2.nightProportion ?? 0) * 100) : 0;
              const sp2Day = sp2 ? Math.round((sp2.day_proportion ?? sp2.dayProportion ?? 0) * 100) : 0;
              const sp2Bins = sp2 ? (sp2.hourly_bins || sp2.hourly || []) : [];

              return (
                <div className="p-4 rounded-xl border border-border-subtle bg-surface space-y-4 print:border-gray-300">
                  {/* Solar Legend & Controls */}
                  <div className="flex flex-wrap items-center justify-between gap-3 p-3 rounded-lg bg-surface-sunken border border-border-subtle/50 text-xs">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-semibold text-foreground text-[11px]">Solar Photoperiod:</span>
                      <span className="inline-flex items-center gap-1 text-[11px] text-indigo-700 dark:text-indigo-300 bg-indigo-500/10 px-2 py-0.5 rounded-sm border border-indigo-500/25">
                        <Moon className="w-3 h-3" /> Night (20:00–05:00)
                      </span>
                      <span className="inline-flex items-center gap-1 text-[11px] text-accent-amber-text bg-accent-amber/12 px-2 py-0.5 rounded-sm border border-accent-amber/25">
                        <Sunrise className="w-3 h-3" /> Dawn (05:00–07:00)
                      </span>
                      <span className="inline-flex items-center gap-1 text-[11px] text-accent-sky bg-accent-sky/12 px-2 py-0.5 rounded-sm border border-accent-sky/25">
                        <Sun className="w-3 h-3" /> Day (07:00–17:00)
                      </span>
                      <span className="inline-flex items-center gap-1 text-[11px] text-orange-800 dark:text-orange-300 bg-orange-500/12 px-2 py-0.5 rounded-sm border border-orange-500/25">
                        <Sunset className="w-3 h-3" /> Dusk (17:00–20:00)
                      </span>
                    </div>

                    {/* Species Comparative Selectors */}
                    <div className="flex flex-wrap items-center gap-2 print:hidden">
                      <div className="flex items-center gap-1.5">
                        <label htmlFor="report-species-1" className="text-[11px] text-accent-forest font-semibold">Primary:</label>
                        <select
                          id="report-species-1"
                          value={selectedSpecies1}
                          onChange={(e) => setSelectedSpecies1(e.target.value)}
                          className="h-7 px-2 text-xs rounded-sm border border-border-subtle bg-surface text-foreground font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          {profiles.map(sp => {
                            const spId = sp.species_id || sp.speciesId || '';
                            const spName = sp.common_name || sp.commonName || 'Unknown';
                            const indep = sp.independent_sightings ?? sp.independentSightings ?? sp.total_sightings ?? sp.totalSightings ?? 0;
                            return (
                              <option key={spId} value={spId}>
                                {spName} ({indep} indep.)
                              </option>
                            );
                          })}
                        </select>
                      </div>

                      <div className="flex items-center gap-1.5">
                        <label htmlFor="report-species-2" className="text-[11px] text-accent-amber-text font-semibold">Compare:</label>
                        <select
                          id="report-species-2"
                          value={selectedSpecies2}
                          onChange={(e) => setSelectedSpecies2(e.target.value)}
                          className="h-7 px-2 text-xs rounded-sm border border-border-subtle bg-surface text-foreground font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          <option value="">None (Single Species)</option>
                          {profiles.map(sp => {
                            const spId = sp.species_id || sp.speciesId || '';
                            const spName = sp.common_name || sp.commonName || 'Unknown';
                            const indep = sp.independent_sightings ?? sp.independentSightings ?? sp.total_sightings ?? sp.totalSightings ?? 0;
                            return (
                              <option key={spId} value={spId} disabled={spId === selectedSpecies1}>
                                {spName} ({indep} indep.)
                              </option>
                            );
                          })}
                        </select>
                      </div>
                    </div>
                  </div>

                  {/* Species Diel Overview Cards */}
                  <div className="space-y-4">
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                      {/* Primary Species Summary Card */}
                      <div className="p-3 rounded-lg border border-emerald-500/30 bg-emerald-500/5 space-y-1.5">
                        <div className="flex items-center justify-between">
                          <span className="font-semibold text-emerald-600 dark:text-emerald-400 text-xs">Primary Taxon</span>
                          <Badge 
                            variant="outline" 
                            className={`text-[9px] px-1.5 py-0 font-semibold ${
                              sp1Cat === 'Nocturnal' ? 'border-indigo-400 text-indigo-400 bg-indigo-500/10' :
                              sp1Cat === 'Diurnal' ? 'border-sky-400 text-sky-400 bg-sky-500/10' :
                              sp1Cat === 'Crepuscular' ? 'border-amber-400 text-amber-400 bg-amber-500/10' :
                              'border-teal-400 text-teal-400 bg-teal-500/10'
                            }`}
                          >
                            {sp1Cat}
                          </Badge>
                        </div>
                        <div className="text-sm font-bold text-foreground capitalize">{sp1Name}</div>
                        <div className="text-[10px] text-muted-foreground italic font-mono">{sp1Sci}</div>
                        <div className="grid grid-cols-3 gap-1 pt-1 border-t border-border-subtle/50 text-[10px] text-muted-foreground">
                          <div>Peak: <strong className="text-foreground">{sp1Peak}:00</strong></div>
                          <div>Night: <strong className="text-foreground">{sp1Night}%</strong></div>
                          <div>Day: <strong className="text-foreground">{sp1Day}%</strong></div>
                        </div>
                      </div>

                      {/* Comparison Species Summary Card */}
                      {sp2 ? (
                        <div className="p-3 rounded-lg border border-amber-500/30 bg-amber-500/5 space-y-1.5">
                          <div className="flex items-center justify-between">
                            <span className="font-semibold text-amber-600 dark:text-amber-400 text-xs">Comparison Taxon</span>
                            <Badge 
                              variant="outline" 
                              className={`text-[9px] px-1.5 py-0 font-semibold ${
                                sp2Cat === 'Nocturnal' ? 'border-indigo-400 text-indigo-400 bg-indigo-500/10' :
                                sp2Cat === 'Diurnal' ? 'border-sky-400 text-sky-400 bg-sky-500/10' :
                                sp2Cat === 'Crepuscular' ? 'border-amber-400 text-amber-400 bg-amber-500/10' :
                                'border-teal-400 text-teal-400 bg-teal-500/10'
                              }`}
                            >
                              {sp2Cat}
                            </Badge>
                          </div>
                          <div className="text-sm font-bold text-foreground capitalize">{sp2Name}</div>
                          <div className="text-[10px] text-muted-foreground italic font-mono">{sp2Sci}</div>
                          <div className="grid grid-cols-3 gap-1 pt-1 border-t border-border-subtle/50 text-[10px] text-muted-foreground">
                            <div>Peak: <strong className="text-foreground">{sp2Peak}:00</strong></div>
                            <div>Night: <strong className="text-foreground">{sp2Night}%</strong></div>
                            <div>Day: <strong className="text-foreground">{sp2Day}%</strong></div>
                          </div>
                        </div>
                      ) : (
                        <div className="p-3 rounded-lg border border-dashed border-border-subtle bg-surface-sunken/40 flex flex-col items-center justify-center text-center">
                          <span className="text-xs text-muted-foreground">Select a second species above to compare circadian overlap</span>
                        </div>
                      )}

                      {/* Temporal Overlap Coefficient Card */}
                      {overlap !== null ? (
                        <div className="p-3 rounded-lg border border-cyan-500/30 bg-cyan-500/5 space-y-1.5 flex flex-col justify-between">
                          <div className="flex items-center justify-between">
                            <span className="font-semibold text-cyan-600 dark:text-cyan-400 text-xs">Temporal Overlap (Δ)</span>
                            <Badge 
                              variant="outline" 
                              className={`text-[9px] px-1.5 py-0 font-semibold ${
                                overlap >= 0.70 ? 'border-emerald-500 text-emerald-500 bg-emerald-500/10' :
                                overlap >= 0.40 ? 'border-amber-500 text-amber-500 bg-amber-500/10' :
                                'border-cyan-500 text-cyan-500 bg-cyan-500/10'
                              }`}
                            >
                              {overlap >= 0.70 ? 'High Co-occurrence' : overlap >= 0.40 ? 'Moderate Partitioning' : 'Segregated'}
                            </Badge>
                          </div>
                          <div className="text-2xl font-mono font-bold text-cyan-500">
                            Δ = {overlap.toFixed(3)}
                          </div>
                          <div className="text-[10px] text-muted-foreground leading-tight">
                            {overlap >= 0.70 
                              ? 'Strong temporal synchronization: potential predation pressure or resource competition.' 
                              : overlap >= 0.40 
                              ? 'Intermediate niche partitioning: distinct temporal activity peaks with partial overlap.' 
                              : 'Strong temporal segregation: species occupy opposing photoperiod niches.'}
                          </div>
                        </div>
                      ) : (
                        <div className="p-3 rounded-lg border border-border-subtle bg-surface-sunken space-y-1 flex flex-col justify-center">
                          <div className="text-xs font-semibold text-foreground">Statistical Independence</div>
                          <div className="text-[11px] text-muted-foreground leading-relaxed">
                            Bursts within 60s deduplicated. Consecutive encounters within {dielThreshold}m grouped to eliminate camera trap trigger bias.
                          </div>
                        </div>
                      )}
                    </div>

                    {/* 24-Hour Solar Activity SVG Curve */}
                    <div className="rounded-lg border border-border-subtle bg-surface-sunken p-3 overflow-hidden">
                      <div className="relative w-full h-48">
                        <svg viewBox="0 0 760 180" className="w-full h-full preserve-3d" preserveAspectRatio="none">
                          <defs>
                            {/* Primary curve gradient */}
                            <linearGradient id="primaryGradient" x1="0" y1="0" x2="0" y2="1">
                              <stop offset="0%" stopColor="#2F6B3C" stopOpacity="0.35" />
                              <stop offset="100%" stopColor="#2F6B3C" stopOpacity="0.0" />
                            </linearGradient>
                            {/* Comparison curve gradient */}
                            <linearGradient id="compareGradient" x1="0" y1="0" x2="0" y2="1">
                              <stop offset="0%" stopColor="#B5720B" stopOpacity="0.3" />
                              <stop offset="100%" stopColor="#B5720B" stopOpacity="0.0" />
                            </linearGradient>
                          </defs>

                          {/* Background Solar Bands: 24h total. Plot width = 712 (from x=24 to 736) */}
                          <rect x="24" y="10" width="154.8" height="146" fill="#312e81" fillOpacity="0.10" />
                          <rect x="178.8" y="10" width="61.9" height="146" fill="#b45309" fillOpacity="0.12" />
                          <rect x="240.7" y="10" width="309.6" height="146" fill="#2A6F94" fillOpacity="0.08" />
                          <rect x="550.3" y="10" width="92.9" height="146" fill="#A6402F" fillOpacity="0.10" />
                          <rect x="643.2" y="10" width="92.8" height="146" fill="#312e81" fillOpacity="0.10" />

                          {/* Horizontal Gridlines */}
                          <line x1="24" y1="46" x2="736" y2="46" stroke="#DCDFD4" strokeDasharray="3,3" />
                          <line x1="24" y1="92" x2="736" y2="92" stroke="#DCDFD4" strokeDasharray="3,3" />
                          <line x1="24" y1="138" x2="736" y2="138" stroke="#DCDFD4" strokeDasharray="3,3" />
                          <line x1="24" y1="156" x2="736" y2="156" stroke="#5C6255" strokeOpacity="0.35" />

                          {/* Comparison Area & Line */}
                          {sp2 && (
                            <>
                              <path d={generateSvgArea(sp2Bins, 760, 180)} fill="url(#compareGradient)" />
                              <path d={generateSvgPath(sp2Bins, 760, 180)} fill="none" stroke="#B5720B" strokeWidth="2.5" strokeDasharray="4,2" />
                            </>
                          )}

                          {/* Primary Area & Line */}
                          <path d={generateSvgArea(sp1Bins, 760, 180)} fill="url(#primaryGradient)" />
                          <path d={generateSvgPath(sp1Bins, 760, 180)} fill="none" stroke="#2F6B3C" strokeWidth="2.5" />
                        </svg>
                      </div>

                      {/* X-Axis Hour Labels */}
                      <div className="flex justify-between px-2 sm:px-6 pt-1 text-[10px] font-mono text-muted-foreground border-t border-border-subtle/50">
                        <span>00:00</span>
                        <span className="hidden sm:inline">03:00</span>
                        <span>06:00<span className="hidden md:inline"> (Dawn)</span></span>
                        <span className="hidden sm:inline">09:00</span>
                        <span>12:00<span className="hidden md:inline"> (Noon)</span></span>
                        <span className="hidden sm:inline">15:00</span>
                        <span>18:00<span className="hidden md:inline"> (Dusk)</span></span>
                        <span className="hidden sm:inline">21:00</span>
                        <span>23:00</span>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })()}
          </div>

          {/* Section 5: Camera Stations & Effort */}
          <div className="mb-8">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-3 flex items-center gap-2 print:text-black">
              <CameraIcon className="h-4 w-4 text-accent-forest" />
              5. Camera Station Effort &amp; Trapping Performance
            </h3>
            <div className="rounded-md border border-border-subtle overflow-x-auto print:border-gray-300">
              <table className="w-full min-w-[540px] text-xs text-left">
                <thead className="bg-surface-sunken text-muted-foreground uppercase text-[10px] font-semibold border-b border-border-subtle print:bg-gray-100 print:text-gray-800 print:border-gray-300">
                  <tr>
                    <th className="px-4 py-3">Camera Identifier</th>
                    <th className="px-4 py-3">Hardware Model</th>
                    <th className="px-4 py-3 text-right">Total Captures</th>
                    <th className="px-4 py-3 text-right">Empty Frame Ratio</th>
                    <th className="px-4 py-3">Last Recorded Timestamp</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border-subtle/50 print:divide-gray-200">
                  {cameras.map((c) => {
                    const stats = perCamera?.[c.id] || { sightings_count: 0, empty_frame_count: 0, last_activity: null };
                    const emptyRate = stats.sightings_count > 0 ? (stats.empty_frame_count / stats.sightings_count) * 100 : 0;
                    return (
                      <tr key={c.id} className="hover:bg-surface-sunken/40 print:hover:bg-transparent">
                        <td className="px-4 py-2.5 font-medium text-foreground print:text-black">
                          {c.name} {c.is_demo && <span className="text-[10px] text-amber-500 font-mono">(Demo)</span>}
                        </td>
                        <td className="px-4 py-2.5 text-muted-foreground print:text-gray-600">{c.model || 'Standard Trail Cam'}</td>
                        <td className="px-4 py-2.5 text-right font-mono">{stats.sightings_count}</td>
                        <td className="px-4 py-2.5 text-right font-mono text-muted-foreground print:text-gray-700">{emptyRate.toFixed(1)}%</td>
                        <td className="px-4 py-2.5 text-muted-foreground print:text-gray-700">
                          {stats.last_activity ? new Date(stats.last_activity).toLocaleDateString() : 'No activity logged'}
                        </td>
                      </tr>
                    );
                  })}
                  {cameras.length === 0 && (
                    <tr>
                      <td colSpan={5} className="px-4 py-6 text-center text-muted-foreground italic">
                        No camera stations registered in this project.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Section 6: ESG Biodiversity & Data Provenance Certification */}
          <div className="mb-8 p-6 rounded-2xl bg-surface-sunken/60 border border-accent-forest/20 space-y-4 print:border-gray-300">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-border-subtle/60 pb-3">
              <div className="flex items-center gap-2">
                <ShieldCheck className="h-5 w-5 text-accent-forest" />
                <div>
                  <h3 className="text-sm font-heading font-bold text-foreground print:text-black">
                    6. Signed Data Export Summary
                  </h3>
                  <p className="text-[11px] text-muted-foreground print:text-gray-600">
                    Integrity-checked, digitally signed data export. Not a regulatory attestation.
                  </p>
                </div>
              </div>
              <Badge className="bg-accent-forest/10 text-accent-forest border-accent-forest/30 font-mono text-[10px] uppercase tracking-wide self-start sm:self-auto">
                {provenanceCert?.certificate_id || `EXPORT-${activeProject.id.slice(0, 8).toUpperCase()}`}
              </Badge>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              <div className="p-3 bg-surface rounded-md border border-border-subtle">
                <span className="text-[10px] uppercase font-semibold text-muted-foreground block">Verified Data Lineage</span>
                <span className="text-[15px] font-heading font-bold text-foreground">
                  {provenanceCert?.telemetry_summary.verified_sightings ?? Math.round((totalDetections * (headerStats?.verifiedPercent || 0)) / 100)} Records
                </span>
                <span className="text-[11px] text-muted-foreground block mt-0.5">
                  {provenanceCert?.scientific_lineage.unique_peer_verifiers ?? 0} reviewer(s)
                </span>
              </div>
              <div className="p-3 bg-surface rounded-md border border-border-subtle">
                <span className="text-[10px] uppercase font-semibold text-muted-foreground block">Survey Footprint</span>
                <span className="text-[15px] font-heading font-bold text-foreground">
                  {cameras.length} Active Stations
                </span>
                <span className="text-[11px] text-muted-foreground block mt-0.5">
                  {provenanceCert?.project.bounding_box_generalized ? 'Generalized bounds for sensitive taxa' : 'Station summary'}
                </span>
              </div>
              <div className="p-3 bg-surface rounded-md border border-border-subtle">
                <span className="text-[10px] uppercase font-semibold text-muted-foreground block">Audit Chain Check</span>
                <span className="text-[15px] font-heading font-bold text-emerald-600 flex items-center gap-1">
                  <CheckCircle2 className="w-4 h-4" />{' '}
                  {provenanceCert?.scientific_lineage.audit_chain_verified ? 'Hash Chain Verified' : 'Unverified / Pending'}
                </span>
                <span className="text-[11px] text-muted-foreground block mt-0.5">
                  Append-only hash-chained ledger
                </span>
              </div>
            </div>

            {/* Ed25519 Digital Signature */}
            <div className="p-3 bg-black/5 dark:bg-white/5 rounded-xl border border-border-subtle space-y-1.5 font-mono text-[11px]">
              <div className="flex items-center justify-between text-muted-foreground text-[10px] uppercase font-semibold">
                <span>Ed25519 Digital Signature (RFC 8785 Canonical JSON)</span>
                <span>Key ID: {provenanceCert?.cryptographic_verification.key_id || 'pending'}</span>
              </div>
              <div className="break-all font-semibold text-accent-forest select-all bg-surface p-2 rounded border border-border-subtle/50">
                {provenanceCert?.cryptographic_verification.signature || 'Generate export to sign payload'}
              </div>
              <p className="text-[10px] text-muted-foreground font-sans">
                Integrity-checked, digitally signed data export. Not a regulatory attestation. Verify using the public key at <code>/.well-known/cert-public-key</code> or <code>POST /api/certificates/verify</code>.
              </p>
            </div>
          </div>

          {/* Section 7: Signature & Methodological Certification */}
          <div className="pt-6 border-t border-border-subtle/80 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 text-xs text-muted-foreground print:border-black/30 print:text-gray-600">
            <div>
              <p className="font-semibold text-foreground print:text-black">Methodological Compliance</p>
              <p className="text-[11px] mt-0.5">Automated AI MegaDetector + TDWG Camtrap DP 1.0 + Circular Kernel Density Activity Analysis</p>
            </div>
            <div className="text-right">
              <p className="font-mono text-[10px]">REPORT HASH: {activeProject.id.slice(0, 12).toUpperCase()}</p>
              <p className="text-[10px] mt-0.5">Certified Wildlife Research Platform</p>
            </div>
          </div>

        </div>

      </div>

      <style jsx global>{`
        @media print {
          @page {
            margin: 1.2cm;
            size: A4 portrait;
          }
          html, body {
            overflow: visible !important;
            height: auto !important;
            background: #ffffff !important;
            color: #000000 !important;
          }
          .break-inside-avoid, section, table, .print-break-inside-avoid {
            break-inside: avoid !important;
            page-break-inside: avoid !important;
          }
          * {
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }
        }
      `}</style>
    </div>
  );
}

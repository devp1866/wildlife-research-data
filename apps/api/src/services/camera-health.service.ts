import { logger } from '../utils/logger';
import { supabase } from '../db/supabase';

export type BatteryType = 'Lithium' | 'Alkaline' | 'NiMH';
export type ServiceStatus = 'healthy' | 'due_soon' | 'overdue';

export interface CameraHealthMetrics {
  camera_id: string;
  camera_name: string;
  battery_percent: number;
  battery_type: BatteryType;
  battery_install_date: string;
  photo_count_since_battery: number;
  sd_card_capacity_gb: number;
  storage_used_gb: number;
  storage_used_percent: number;
  estimated_photos_remaining: number;
  last_serviced_at: string;
  maintenance_interval_days: number;
  days_since_service: number;
  days_until_due: number;
  service_status: ServiceStatus;
  hardware_notes?: string | null;
}

export interface FleetHealthAlert {
  camera_id: string;
  camera_name: string;
  severity: 'critical' | 'warning';
  type: 'battery' | 'storage' | 'service';
  message: string;
}

export interface FleetHealthOverview {
  total_stations: number;
  healthy_count: number;
  due_soon_count: number;
  overdue_count: number;
  average_battery_percent: number;
  total_storage_used_gb: number;
  total_storage_capacity_gb: number;
  storage_used_percent: number;
  alerts: FleetHealthAlert[];
  stations: CameraHealthMetrics[];
}

export interface MaintenanceLogPayload {
  action_type: 'battery_change' | 'sd_swap' | 'lens_cleaning' | 'relocation' | 'general_inspection';
  battery_type?: BatteryType;
  battery_level_before?: number;
  sd_card_status?: string;
  notes?: string;
  performed_by?: string;
  performed_by_name?: string;
}

// Battery chemistry depletion ratings (total photo triggers before voltage collapse)
const BATTERY_RATED_PHOTOS: Record<BatteryType, number> = {
  Lithium: 20000,   // Energizer Ultimate Lithium AA (8-cell standard)
  Alkaline: 8000,    // Standard alkaline AA
  NiMH: 12000,       // Eneloop Pro / NiMH high-capacity
};

// Daily passive standby drain (PIR sensor circuit idle + ambient self-discharge)
const BATTERY_DAILY_STANDBY_DRAIN: Record<BatteryType, number> = {
  Lithium: 0.12,     // ~4.3% per month
  Alkaline: 0.35,    // ~10.5% per month
  NiMH: 0.50,        // ~15% per month
};

// Average trail camera photo file size in Megabytes
const AVG_PHOTO_SIZE_MB = 4.2;

/**
 * Passively computes health metrics for a camera station from capture statistics,
 * installation timestamps, and field maintenance logs (zero IoT dependency).
 */
export function calculateCameraHealth(
  camera: {
    id: string;
    name: string;
    created_at?: string;
    last_serviced_at?: string | null;
    battery_install_date?: string | null;
    battery_type?: string | null;
    sd_card_capacity_gb?: number | null;
    maintenance_interval_days?: number | null;
    hardware_notes?: string | null;
  },
  photoCountSinceBattery: number,
  photoCountSinceSdSwap: number
): CameraHealthMetrics {
  const now = new Date();
  const batteryType: BatteryType = (camera.battery_type as BatteryType) || 'Lithium';
  const ratedPhotos = BATTERY_RATED_PHOTOS[batteryType] || 20000;
  const dailyStandby = BATTERY_DAILY_STANDBY_DRAIN[batteryType] || 0.12;

  // 1. Battery Depletion Calculation
  const batteryInstall = camera.battery_install_date ? new Date(camera.battery_install_date) : (camera.created_at ? new Date(camera.created_at) : now);
  const daysSinceBatteryInstall = Math.max(0, (now.getTime() - batteryInstall.getTime()) / (1000 * 60 * 60 * 24));

  const photoWear = (photoCountSinceBattery / ratedPhotos) * 100;
  const standbyWear = daysSinceBatteryInstall * dailyStandby;
  const totalDepletion = photoWear + standbyWear;
  const batteryPercent = Math.max(0, Math.min(100, Math.round(100 - totalDepletion)));

  // 2. SD Card Fill Rate Calculation
  const sdCapacityGb = camera.sd_card_capacity_gb && camera.sd_card_capacity_gb > 0 ? camera.sd_card_capacity_gb : 32;
  const storageUsedMb = photoCountSinceSdSwap * AVG_PHOTO_SIZE_MB;
  const storageCapacityMb = sdCapacityGb * 1024;
  const storageUsedGb = Number((storageUsedMb / 1024).toFixed(2));
  const storageUsedPercent = Math.min(100, Math.round((storageUsedMb / storageCapacityMb) * 100));
  const estimatedPhotosRemaining = Math.max(0, Math.floor((storageCapacityMb - storageUsedMb) / AVG_PHOTO_SIZE_MB));

  // 3. Service Schedule Interval Calculation
  const lastServiced = camera.last_serviced_at ? new Date(camera.last_serviced_at) : (camera.created_at ? new Date(camera.created_at) : now);
  const daysSinceService = Math.max(0, Math.floor((now.getTime() - lastServiced.getTime()) / (1000 * 60 * 60 * 24)));
  const intervalDays = camera.maintenance_interval_days && camera.maintenance_interval_days > 0 ? camera.maintenance_interval_days : 60;
  const daysUntilDue = intervalDays - daysSinceService;

  // 4. Determine Composite Service Status
  let serviceStatus: ServiceStatus = 'healthy';
  if (daysUntilDue < 0 || batteryPercent <= 15 || storageUsedPercent >= 90) {
    serviceStatus = 'overdue';
  } else if (daysUntilDue <= 14 || batteryPercent <= 30 || storageUsedPercent >= 80) {
    serviceStatus = 'due_soon';
  }

  return {
    camera_id: camera.id,
    camera_name: camera.name,
    battery_percent: batteryPercent,
    battery_type: batteryType,
    battery_install_date: batteryInstall.toISOString(),
    photo_count_since_battery: photoCountSinceBattery,
    sd_card_capacity_gb: sdCapacityGb,
    storage_used_gb: storageUsedGb,
    storage_used_percent: storageUsedPercent,
    estimated_photos_remaining: estimatedPhotosRemaining,
    last_serviced_at: lastServiced.toISOString(),
    maintenance_interval_days: intervalDays,
    days_since_service: daysSinceService,
    days_until_due: daysUntilDue,
    service_status: serviceStatus,
    hardware_notes: camera.hardware_notes,
  };
}

/**
 * Fetches fleet-wide camera station health metrics for a project.
 */
export async function getFleetHealthOverview(projectId: string): Promise<FleetHealthOverview> {
  // 1. Fetch all cameras for project
  const { data: cameras, error: camErr } = await supabase
    .from('cameras')
    .select('*')
    .eq('project_id', projectId)
    .order('name');

  if (camErr) throw camErr;
  if (!cameras || cameras.length === 0) {
    return {
      total_stations: 0,
      healthy_count: 0,
      due_soon_count: 0,
      overdue_count: 0,
      average_battery_percent: 100,
      total_storage_used_gb: 0,
      total_storage_capacity_gb: 0,
      storage_used_percent: 0,
      alerts: [],
      stations: [],
    };
  }

  // 2. Fetch sightings counts per camera
  // For battery & SD swap calculations, we count sightings grouped by camera_id
  const { data: sightings, error: sightErr } = await supabase
    .from('sightings')
    .select('camera_id, created_at')
    .eq('project_id', projectId);

  if (sightErr) throw sightErr;

  // Group sightings by camera_id with timestamps
  const sightingsByCamera = new Map<string, Array<{ created_at: string }>>();
  (sightings || []).forEach(s => {
    if (s.camera_id) {
      const list = sightingsByCamera.get(s.camera_id) || [];
      list.push(s);
      sightingsByCamera.set(s.camera_id, list);
    }
  });

  // 3. Try to fetch latest SD swap logs for each camera to calculate SD fill accurately
  let latestSdSwapByCamera = new Map<string, string>();
  try {
    const { data: sdLogs } = await supabase
      .from('camera_maintenance_logs')
      .select('camera_id, performed_at')
      .eq('project_id', projectId)
      .eq('action_type', 'sd_swap')
      .order('performed_at', { ascending: false });

    (sdLogs || []).forEach(log => {
      if (!latestSdSwapByCamera.has(log.camera_id)) {
        latestSdSwapByCamera.set(log.camera_id, log.performed_at);
      }
    });
  } catch {
    // Graceful fallback if table is newly migrating
  }

  // 4. Calculate health per camera station
  const stations: CameraHealthMetrics[] = [];
  const alerts: FleetHealthAlert[] = [];
  let totalBattery = 0;
  let totalStorageUsedGb = 0;
  let totalStorageCapGb = 0;

  for (const cam of cameras) {
    const camSightings = sightingsByCamera.get(cam.id) || [];
    
    // Count sightings since battery install
    const batteryInstallDate = cam.battery_install_date ? new Date(cam.battery_install_date).getTime() : 0;
    const photosSinceBattery = batteryInstallDate > 0
      ? camSightings.filter(s => new Date(s.created_at).getTime() >= batteryInstallDate).length
      : camSightings.length;

    // Count sightings since last SD swap
    const lastSdSwap = latestSdSwapByCamera.get(cam.id);
    const lastSdSwapDate = lastSdSwap ? new Date(lastSdSwap).getTime() : 0;
    const photosSinceSdSwap = lastSdSwapDate > 0
      ? camSightings.filter(s => new Date(s.created_at).getTime() >= lastSdSwapDate).length
      : camSightings.length;

    const metric = calculateCameraHealth(cam, photosSinceBattery, photosSinceSdSwap);
    stations.push(metric);

    totalBattery += metric.battery_percent;
    totalStorageUsedGb += metric.storage_used_gb;
    totalStorageCapGb += metric.sd_card_capacity_gb;

    // Generate alerts
    if (metric.battery_percent <= 15) {
      alerts.push({
        camera_id: cam.id,
        camera_name: cam.name,
        severity: 'critical',
        type: 'battery',
        message: `Critically low battery (${metric.battery_percent}% remaining). Immediate cell replacement required.`,
      });
    } else if (metric.battery_percent <= 30) {
      alerts.push({
        camera_id: cam.id,
        camera_name: cam.name,
        severity: 'warning',
        type: 'battery',
        message: `Low battery (${metric.battery_percent}% remaining). Plan replacement on next patrol.`,
      });
    }

    if (metric.storage_used_percent >= 90) {
      alerts.push({
        camera_id: cam.id,
        camera_name: cam.name,
        severity: 'critical',
        type: 'storage',
        message: `SD card ${metric.storage_used_percent}% full (~${metric.estimated_photos_remaining} captures left). Swap card urgently.`,
      });
    } else if (metric.storage_used_percent >= 80) {
      alerts.push({
        camera_id: cam.id,
        camera_name: cam.name,
        severity: 'warning',
        type: 'storage',
        message: `SD card ${metric.storage_used_percent}% full. Schedule retrieval.`,
      });
    }

    if (metric.days_until_due < 0) {
      alerts.push({
        camera_id: cam.id,
        camera_name: cam.name,
        severity: 'warning',
        type: 'service',
        message: `Service overdue by ${Math.abs(metric.days_until_due)} days (last checked ${metric.days_since_service} days ago).`,
      });
    }
  }

  const healthyCount = stations.filter(s => s.service_status === 'healthy').length;
  const dueSoonCount = stations.filter(s => s.service_status === 'due_soon').length;
  const overdueCount = stations.filter(s => s.service_status === 'overdue').length;
  const avgBattery = stations.length > 0 ? Math.round(totalBattery / stations.length) : 100;
  const storagePercent = totalStorageCapGb > 0 ? Math.round((totalStorageUsedGb / totalStorageCapGb) * 100) : 0;

  return {
    total_stations: stations.length,
    healthy_count: healthyCount,
    due_soon_count: dueSoonCount,
    overdue_count: overdueCount,
    average_battery_percent: avgBattery,
    total_storage_used_gb: Number(totalStorageUsedGb.toFixed(2)),
    total_storage_capacity_gb: totalStorageCapGb,
    storage_used_percent: storagePercent,
    alerts,
    stations,
  };
}

/**
 * Logs a field maintenance operation (battery replacement, SD swap, lens cleaning, inspection)
 * and updates camera station state.
 */
export async function logCameraMaintenance(
  projectId: string,
  cameraId: string,
  payload: MaintenanceLogPayload
) {
  const nowIso = new Date().toISOString();

  // 1. Insert maintenance log
  let logResult = null;
  try {
    const { data, error: logErr } = await supabase
      .from('camera_maintenance_logs')
      .insert({
        camera_id: cameraId,
        project_id: projectId,
        performed_by: payload.performed_by || null,
        performed_by_name: payload.performed_by_name || 'Field Researcher',
        performed_at: nowIso,
        action_type: payload.action_type,
        battery_level_before: payload.battery_level_before ?? null,
        battery_type: payload.battery_type ?? null,
        sd_card_status: payload.sd_card_status ?? null,
        notes: payload.notes || null,
      })
      .select()
      .single();

    if (logErr) {
      logger.warn({ err: logErr.message }, '[CameraMaintenance] Error inserting log into table');
    } else {
      logResult = data;
    }
  } catch (err) {
    logger.warn({ err: err }, '[CameraMaintenance] Table camera_maintenance_logs may need migration:');
  }

  // 2. Update camera record
  const updatePayload: Record<string, any> = {
    last_serviced_at: nowIso,
  };

  if (payload.action_type === 'battery_change') {
    updatePayload.battery_install_date = nowIso;
    if (payload.battery_type) {
      updatePayload.battery_type = payload.battery_type;
    }
  }

  if (payload.notes) {
    updatePayload.hardware_notes = payload.notes;
  }

  const { data: updatedCamera, error: camUpdateErr } = await supabase
    .from('cameras')
    .update(updatePayload)
    .eq('id', cameraId)
    .eq('project_id', projectId)
    .select()
    .single();

  if (camUpdateErr) {
    logger.error({ err: camUpdateErr }, '[CameraMaintenance] Failed to update camera:');
    throw camUpdateErr;
  }

  return {
    maintenance_log: logResult,
    camera: updatedCamera,
  };
}

/**
 * Retrieves the maintenance history timeline for a camera station.
 */
export async function getCameraMaintenanceLogs(projectId: string, cameraId: string) {
  try {
    const { data, error } = await supabase
      .from('camera_maintenance_logs')
      .select('*')
      .eq('project_id', projectId)
      .eq('camera_id', cameraId)
      .order('performed_at', { ascending: false });

    if (error) {
      logger.warn({ err: error.message }, '[CameraMaintenance] Could not query camera_maintenance_logs');
      return [];
    }

    return data || [];
  } catch {
    return [];
  }
}

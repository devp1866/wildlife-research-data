import { Response, NextFunction } from 'express';
import crypto from 'node:crypto';
import { PassThrough } from 'node:stream';
import ExcelJS from 'exceljs';
import { supabase } from '../../db/supabase';
import { AuthenticatedRequest } from '../../middleware/auth.middleware';
import { logger } from '../../utils/logger';
import { uploadStream } from '../../services/storage.service';
import { saveExportDocument } from '../../services/export-helpers.service';
import { streamCamtrapDpPackage } from '../../services/camtrap-dp.service';
import {
  loadProjectPrivacyContext,
  redactPointForContext,
} from '../../services/location-privacy.service';
import {
  escapeCsvCell,
  escapeHtml,
  sanitizeSpreadsheetCell,
} from '../../utils/security';

export const exportSightings = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const { projectId } = req.params;
    const { folder, tags, status, delivery, camera_id, location_status, format = 'xlsx', min_confidence, max_confidence } = req.query;

    let query = supabase
      .from('sightings')
      .select(`*, species ( id, common_name, scientific_name, conservation_status, is_sensitive ), cameras ( name, is_demo ), sighting_tags ( tag_id )`)
      .eq('project_id', projectId)
      .order('timestamp', { ascending: false });

    if (folder) {
      if (folder === 'null') {
        query = query.is('folder_id', null);
      } else {
        query = query.eq('folder_id', folder as string);
      }
    }

    if (status && status !== 'all') {
      if (status === 'ml_failed') {
        query = query.eq('status', 'ml_failed');
      } else if (status === 'needs_review') {
        query = query.eq('status', 'needs_review');
      } else if (status === 'verified') {
        query = query.eq('status', 'verified');
      } else if (status === 'empty') {
        query = query.eq('status', 'empty');
      }
    }

    if (tags) {
      const tagIds = (tags as string).split(',');
      const { data: sightingTagsData } = await supabase
        .from('sighting_tags')
        .select('sighting_id')
        .in('tag_id', tagIds);
      
      const ids = sightingTagsData?.map(st => st.sighting_id) || [];
      if (ids.length > 0) {
        query = query.in('id', ids);
      } else {
        query = query.eq('id', '00000000-0000-0000-0000-000000000000');
      }
    }

    if (camera_id) {
      if (camera_id === 'unlinked') {
        query = query.is('camera_id', null);
      } else {
        query = query.eq('camera_id', camera_id as string);
      }
    }

    if (location_status) {
      if (location_status === 'has_location') {
        query = query.not('location', 'is', null);
      } else if (location_status === 'no_location') {
        query = query.is('location', null);
      }
    }

    const { data: rawSightingsData, error } = await query;
    if (error) throw error;

    // Apply confidence filters if provided
    let sightingsData = rawSightingsData || [];
    if (min_confidence !== undefined && min_confidence !== '') {
      const minVal = parseFloat(min_confidence as string);
      if (!isNaN(minVal)) {
        sightingsData = sightingsData.filter(s => {
          const conf = s.metadata?.classification?.confidence ?? s.metadata?.confidence ?? s.metadata?.detection?.max_confidence;
          return typeof conf === 'number' && conf >= minVal;
        });
      }
    }
    if (max_confidence !== undefined && max_confidence !== '') {
      const maxVal = parseFloat(max_confidence as string);
      if (!isNaN(maxVal)) {
        sightingsData = sightingsData.filter(s => {
          const conf = s.metadata?.classification?.confidence ?? s.metadata?.confidence ?? s.metadata?.detection?.max_confidence;
          return typeof conf === 'number' && conf <= maxVal;
        });
      }
    }

    // Get folders and tags to map IDs to names
    const { data: foldersData } = await supabase.from('folders').select('id, name, parent_folder_id').eq('project_id', projectId);
    const { data: tagsData } = await supabase.from('tags').select('id, name').eq('project_id', projectId);
    const tagMap = new Map((tagsData || []).map(t => [t.id, t.name]));
    
    // Helper to get full folder path
    const getFolderPath = (folderId: string | null): string => {
      if (!folderId || !foldersData) return '/';
      const folder = foldersData.find(f => f.id === folderId);
      if (!folder) return '/';
      return getFolderPath(folder.parent_folder_id) + folder.name + '/';
    };

    const dateStr = new Date().toISOString().split('T')[0];
    const timestampStr = new Date().toISOString().replace(/[:.]/g, '-');
    const appUrl = process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000';

    const saveDocumentToDb = (fileKey: string, filename: string, mimeType: string, buffer: Buffer) => saveExportDocument(projectId, req.user?.id, fileKey, filename, mimeType, buffer);

    const privacyCtx = await loadProjectPrivacyContext(req.user?.id, projectId, req.userRole);

    // ── 0. TDWG Camtrap DP 1.0 (Camera Trap Data Package ZIP Archive) ──
    if (format === 'camtrap-dp' || format === 'camtrap') {
      const filename = `CamtrapDP_${projectId.slice(0, 8)}_${dateStr}.zip`;
      const mimeType = 'application/zip';

      if (delivery === 'save') {
        const fileKey = `projects/${projectId}/documents/${crypto.randomUUID()}.zip`;
        const pass = new PassThrough();
        const chunks: Buffer[] = [];
        pass.on('data', (c) => chunks.push(c));
        pass.on('end', async () => {
          const buffer = Buffer.concat(chunks);
          await saveDocumentToDb(fileKey, filename, mimeType, buffer);
        });
        await streamCamtrapDpPackage(projectId, pass, { userId: req.user?.id, userRole: req.userRole });
        return res.status(202).json({ message: 'TDWG Camtrap DP 1.0 archive saved to Documents.', filename });
      } else {
        res.setHeader('Content-Type', mimeType);
        res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
        await streamCamtrapDpPackage(projectId, res, { userId: req.user?.id, userRole: req.userRole });
        return;
      }
    }

    // ── 1. Darwin Core CSV Format (Global Biodiversity Standard GBIF / iNaturalist) ──
    if (format === 'dwc') {
      const escapeCsv = escapeCsvCell;

      const headers = [
        'occurrenceID', 'basisOfRecord', 'scientificName', 'vernacularName',
        'individualCount', 'eventDate', 'decimalLatitude', 'decimalLongitude',
        'geodeticDatum', 'coordinateUncertaintyInMeters', 'countryCode',
        'locality', 'recordedBy', 'identifiedBy', 'dateIdentified',
        'identificationRemarks', 'datasetName', 'associatedMedia', 'license'
      ];

      const csvRows = [headers.join(',')];

      for (const sighting of sightingsData) {
        const metadata = (sighting.metadata as Record<string, any>) || {};
        const redacted = redactPointForContext(sighting.location, sighting.camera_id, sighting.species, privacyCtx);
        const latStr = redacted.lat !== null ? redacted.lat.toFixed(6) : '';
        const lngStr = redacted.lng !== null ? redacted.lng.toFixed(6) : '';
        const uncertaintyStr = redacted.location
          ? (redacted.isObfuscated ? String(redacted.uncertaintyMeters ?? privacyCtx.maxRadiusM) : '15')
          : '';
        const speciesName = sighting.species?.common_name || sighting.status;
        const sciName = sighting.species?.scientific_name || 'Incertae sedis';
        const cameraName = sighting.cameras?.name || '';
        const folderPath = getFolderPath(sighting.folder_id);
        const locality = cameraName ? `${cameraName} (${folderPath})` : folderPath;
        const conf = metadata.classification?.confidence ?? metadata.confidence;
        const remarks = typeof conf === 'number' ? `AI Confidence: ${(conf * 100).toFixed(1)}%` : '';

        const row = [
          escapeCsv(sighting.id),
          escapeCsv('MachineObservation'),
          escapeCsv(sciName),
          escapeCsv(speciesName),
          escapeCsv('1'),
          escapeCsv(sighting.timestamp || sighting.created_at),
          escapeCsv(latStr),
          escapeCsv(lngStr),
          escapeCsv(redacted.location ? 'WGS84' : ''),
          escapeCsv(uncertaintyStr),
          escapeCsv(''),
          escapeCsv(locality),
          escapeCsv('Automated Camera Trap'),
          escapeCsv('MegaDetector v6 / SpeciesNet'),
          escapeCsv(sighting.verified_at || sighting.created_at),
          escapeCsv(remarks),
          escapeCsv('Wildlife Research Data Platform'),
          escapeCsv(`${appUrl}/explorer?sightingId=${sighting.id}`),
          escapeCsv('CC-BY-4.0')
        ];
        csvRows.push(row.join(','));
      }

      const csvContent = csvRows.join('\n');
      const filename = `DarwinCore_Sightings_${dateStr}.csv`;
      const mimeType = 'text/csv; charset=utf-8';

      if (delivery === 'save') {
        const fileKey = `projects/${projectId}/documents/${crypto.randomUUID()}.csv`;
        await saveDocumentToDb(fileKey, filename, mimeType, Buffer.from(csvContent, 'utf-8'));
        return res.status(202).json({ message: 'Darwin Core export saved to Documents.', filename });
      } else {
        res.setHeader('Content-Type', mimeType);
        res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
        return res.send(csvContent);
      }
    }

    // ── 2. GeoJSON FeatureCollection (GIS / QGIS / ArcGIS Standard) ──
    if (format === 'geojson') {
      const features = sightingsData.map(s => {
        const redacted = redactPointForContext(s.location, s.camera_id, s.species, privacyCtx);
        const coords = redacted.location?.coordinates ?? null;
        const isObfuscated = redacted.isObfuscated;
        const meta = (s.metadata as Record<string, any>) || {};

        const sightingTagNames = s.sighting_tags
          ?.map((st: any) => tagMap.get(st.tag_id))
          .filter(Boolean) || [];

        return {
          type: 'Feature',
          geometry: coords ? { type: 'Point', coordinates: coords } : null,
          properties: {
            id: s.id,
            species: s.species?.common_name || s.status,
            scientific_name: s.species?.scientific_name || null,
            is_obfuscated: isObfuscated,
            confidence: meta.classification?.confidence ?? meta.confidence ?? null,
            status: s.status,
            timestamp: s.timestamp,
            camera: s.cameras?.name || null,
            folder: getFolderPath(s.folder_id),
            tags: sightingTagNames,
            location_source: s.location_source || null,
            notes: s.notes || null,
            app_url: `${appUrl}/explorer?sightingId=${s.id}`
          }
        };
      });

      const geoJsonData = {
        type: 'FeatureCollection',
        crs: {
          type: 'name',
          properties: { name: 'urn:ogc:def:crs:OGC:1.3:CRS84' }
        },
        features
      };

      const geoJsonContent = JSON.stringify(geoJsonData, null, 2);
      const filename = `Sightings_GIS_${dateStr}.geojson`;
      const mimeType = 'application/geo+json; charset=utf-8';

      if (delivery === 'save') {
        const fileKey = `projects/${projectId}/documents/${crypto.randomUUID()}.geojson`;
        await saveDocumentToDb(fileKey, filename, mimeType, Buffer.from(geoJsonContent, 'utf-8'));
        return res.status(202).json({ message: 'GeoJSON export saved to Documents.', filename });
      } else {
        res.setHeader('Content-Type', mimeType);
        res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
        return res.send(geoJsonContent);
      }
    }

    // ── 3. Google Earth KML Format ──
    if (format === 'kml') {
      const escapeXml = (val: unknown): string => {
        if (val === null || val === undefined) return '';
        return String(val)
          .replace(/&/g, '&amp;')
          .replace(/</g, '&lt;')
          .replace(/>/g, '&gt;')
          .replace(/"/g, '&quot;')
          .replace(/'/g, '&apos;');
      };

      const placemarks = sightingsData
        .map(s => {
          const redacted = redactPointForContext(s.location, s.camera_id, s.species, privacyCtx);
          if (redacted.lat === null || redacted.lng === null) return null;
          const speciesName = s.species?.common_name || s.status;
          const meta = (s.metadata as Record<string, any>) || {};
          const conf = meta.classification?.confidence ?? meta.confidence;
          const confStr = typeof conf === 'number' ? `${(conf * 100).toFixed(1)}%` : 'N/A';
          const camStr = s.cameras?.name ? `${s.cameras.name}${s.cameras.is_demo ? ' [Demo]' : ''}` : 'Unlinked';

          return `
      <Placemark>
        <name>${escapeXml(speciesName)}</name>
        <description><![CDATA[
          <div style="font-family:system-ui,sans-serif;font-size:13px;line-height:1.5;">
            <h3 style="margin:0 0 8px;color:#2F6B3C;">${escapeHtml(speciesName)}</h3>
            <p><strong>Status:</strong> ${escapeHtml(s.status)}</p>
            <p><strong>AI Confidence:</strong> ${escapeHtml(confStr)}</p>
            <p><strong>Camera:</strong> ${escapeHtml(camStr)}</p>${redacted.isObfuscated ? '\n            <p><strong>Location:</strong> Protected (generalized)</p>' : ''}
            <p><strong>Date:</strong> ${escapeHtml(s.timestamp ? new Date(s.timestamp).toLocaleString() : 'N/A')}</p>
            <p><a href="${escapeHtml(appUrl)}/explorer?sightingId=${escapeHtml(s.id)}" target="_blank">Open in Wildlife Platform &rarr;</a></p>
          </div>
        ]]></description>
        <Point>
          <coordinates>${redacted.lng},${redacted.lat},0</coordinates>
        </Point>
      </Placemark>`;
        })
        .filter(Boolean)
        .join('\n');

      const kmlContent = `<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2">
  <Document>
    <name>Wildlife Research Platform - Sightings</name>
    <description>Exported camera trap sightings</description>
    ${placemarks}
  </Document>
</kml>`;

      const filename = `Sightings_GoogleEarth_${dateStr}.kml`;
      const mimeType = 'application/vnd.google-earth.kml+xml; charset=utf-8';

      if (delivery === 'save') {
        const fileKey = `projects/${projectId}/documents/${crypto.randomUUID()}.kml`;
        await saveDocumentToDb(fileKey, filename, mimeType, Buffer.from(kmlContent, 'utf-8'));
        return res.status(202).json({ message: 'Google Earth KML export saved to Documents.', filename });
      } else {
        res.setHeader('Content-Type', mimeType);
        res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
        return res.send(kmlContent);
      }
    }

    // ── 4. Standard Excel (.xlsx) Format (Default) ──
    const stream = new PassThrough();

    if (delivery === 'save') {
      const filename = `Export_${timestampStr}.xlsx`;
      const mimeType = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
      const fileKey = `projects/${projectId}/documents/${crypto.randomUUID()}.xlsx`;
      
      // Upload stream in background
      uploadStream(fileKey, stream, mimeType)
        .then(async () => {
          let exportFolderId = null;
          const { data: existingFolder } = await supabase
            .from('folders')
            .select('id')
            .eq('project_id', projectId)
            .ilike('name', 'Export')
            .is('parent_folder_id', null)
            .maybeSingle();

          if (existingFolder) {
            exportFolderId = existingFolder.id;
          } else {
            const { data: newFolder } = await supabase
              .from('folders')
              .insert({
                project_id: projectId,
                name: 'Export',
                parent_folder_id: null,
                created_by: req.user?.id || null
              })
              .select('id')
              .single();
            if (newFolder) exportFolderId = newFolder.id;
          }

          await supabase.from('documents').insert({
            project_id: projectId,
            folder_id: exportFolderId,
            s3_object_key: fileKey,
            filename,
            file_type: mimeType,
            file_size: 0,
            uploaded_by: req.user?.id || null
          });
        })
        .catch((err) => logger.error({ err }, 'Background task failed'));

      res.status(202).json({ message: 'Export started and will be saved to Documents.' });
    } else {
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', `attachment; filename=Sightings_Export_${dateStr}.xlsx`);
      stream.pipe(res);
    }

    const workbook = new ExcelJS.stream.xlsx.WorkbookWriter({ stream });
    const worksheet = workbook.addWorksheet('Sightings');

    worksheet.columns = [
      { header: 'Sr No', key: 'srNo', width: 10 },
      { header: 'Image Name', key: 'imageName', width: 30 },
      { header: 'Image Link', key: 'imageLink', width: 50 },
      { header: 'Detection Result', key: 'detectionResult', width: 25 },
      { header: 'Confidence Score', key: 'confidence', width: 15 },
      { header: 'Timestamp', key: 'timestamp', width: 25 },
      { header: 'Folder Path', key: 'folderPath', width: 40 },
      { header: 'Tags', key: 'tags', width: 40 },
      { header: 'Camera', key: 'camera', width: 30 },
      { header: 'Coordinates (Lat, Lng)', key: 'coordinates', width: 30 },
      { header: 'Location Source', key: 'locationSource', width: 20 },
      { header: 'Uploaded By', key: 'uploadedBy', width: 30 },
    ];

    let srNo = 1;
    for (const sighting of sightingsData) {
      const metadata = (sighting.metadata as any) || {};
      const imageName = metadata.original_filename || sighting.id;
      const imageLink = {
        text: 'View Sighting',
        hyperlink: `${appUrl}/explorer?sightingId=${sighting.id}`
      };
      
      let detectionResult = sighting.status;
      let confidence = metadata.confidence || '';
      if (sighting.species_id && sighting.species) {
        detectionResult = sighting.species.common_name;
      }
      
      const folderPath = getFolderPath(sighting.folder_id);
      const sightingTagNames = sighting.sighting_tags
        ?.map((st: any) => tagMap.get(st.tag_id))
        .filter(Boolean)
        .join(', ') || '';
        
      const cameraName = sighting.cameras?.name || '';
      const cameraIsDemo = sighting.cameras?.is_demo ? ' [Demo]' : '';
      const redacted = redactPointForContext(sighting.location, sighting.camera_id, sighting.species, privacyCtx);
      const coordinates = redacted.lat !== null && redacted.lng !== null
        ? `${redacted.lat.toFixed(6)}, ${redacted.lng.toFixed(6)}${redacted.isObfuscated ? ' [Protected]' : ''}`
        : '';

      worksheet.addRow({
        srNo: srNo++,
        imageName: sanitizeSpreadsheetCell(imageName),
        imageLink,
        detectionResult: sanitizeSpreadsheetCell(detectionResult),
        confidence,
        timestamp: sighting.timestamp,
        folderPath: sanitizeSpreadsheetCell(folderPath),
        tags: sanitizeSpreadsheetCell(sightingTagNames),
        camera: sanitizeSpreadsheetCell(cameraName ? `${cameraName}${cameraIsDemo}` : ''),
        coordinates,
        locationSource: sighting.location_source || '',
        uploadedBy: ''
      }).commit();
    }

    await worksheet.commit();
    await workbook.commit();
  } catch (error) {
    next(error);
  }
};


'use client';

import { useState, useEffect } from 'react';
import Papa from 'papaparse';
import * as XLSX from 'xlsx';
import { Download } from 'lucide-react';
import { Button } from '@/components/ui/button';

interface DocumentTableViewerProps {
  url: string;
  filename: string;
  fileType: string;
  withAuth?: boolean;
  onDownload: () => void;
}

type TableData = {
  headers: string[];
  rows: string[][];
};

export function DocumentTableViewer({ url, filename, fileType, withAuth = false, onDownload }: DocumentTableViewerProps) {
  const isCSV = fileType === 'text/csv' || filename.toLowerCase().endsWith('.csv');
  const isExcel = fileType.includes('spreadsheet') || fileType.includes('excel') ||
    filename.toLowerCase().endsWith('.xlsx') || filename.toLowerCase().endsWith('.xls');
  const isViewable = isCSV || isExcel;

  const [data, setData] = useState<TableData | null>(null);
  const [loading, setLoading] = useState(isViewable);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isViewable) {
      return;
    }

    const load = async () => {
      try {
        setLoading(true);
        setError(null);

        let fetchOptions: RequestInit = {};
        if (withAuth) {
          const { getAuthHeaders } = await import('@/lib/api');
          fetchOptions = { headers: await getAuthHeaders() };
        }

        const response = await fetch(url, fetchOptions);
        if (!response.ok) throw new Error('Failed to fetch file');

        if (isCSV) {
          const text = await response.text();
          Papa.parse(text, {
            complete: (result: Papa.ParseResult<unknown>) => {
              const rows = result.data as string[][];
              if (rows.length === 0) {
                setData({ headers: [], rows: [] });
                return;
              }
              const headers = rows[0].map((h, i) => h || `Column ${i + 1}`);
              const dataRows = rows.slice(1).filter(row => row.some(cell => cell !== ''));
              setData({ headers, rows: dataRows });
            },
            error: (err: Error) => {
              setError(`CSV parse error: ${err.message}`);
            },
            skipEmptyLines: true,
          });
        } else if (isExcel) {
          const buffer = await response.arrayBuffer();
          const workbook = XLSX.read(buffer, { type: 'array' });
          const sheetName = workbook.SheetNames[0];
          const sheet = workbook.Sheets[sheetName];
          const jsonData = XLSX.utils.sheet_to_json<string[]>(sheet, { header: 1, defval: '' });

          if (jsonData.length === 0) {
            setData({ headers: [], rows: [] });
            return;
          }
          const headers = (jsonData[0] as string[]).map((h, i) => String(h) || `Column ${i + 1}`);
          const dataRows = (jsonData.slice(1) as string[][]).map(row =>
            headers.map((_, i) => String(row[i] ?? ''))
          );
          setData({ headers, rows: dataRows });
        }
      } catch (err) {
        setError((err as Error).message || 'Failed to load file');
      } finally {
        setLoading(false);
      }
    };

    load();
  }, [url, isCSV, isExcel, isViewable, withAuth]);

  if (!isViewable) {
    return (
      <div className="flex flex-col items-center justify-center h-full gap-4 text-center p-8">
        <p className="text-muted-foreground text-sm">
          In-app preview is not available for this file type.
        </p>
        <Button onClick={onDownload} className="bg-accent-forest hover:bg-accent-forest/90 text-white">
          <Download className="h-4 w-4 mr-2" /> Download to view
        </Button>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center h-full">
        <div className="w-8 h-8 rounded-full border-4 border-accent-forest border-t-transparent animate-spin" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex flex-col items-center justify-center h-full gap-3 text-center p-8">
        <p className="text-error text-sm font-medium">Failed to load file</p>
        <p className="text-muted-foreground text-xs">{error}</p>
        <Button variant="outline" onClick={onDownload} className="border-border-subtle">
          <Download className="h-4 w-4 mr-2" /> Download instead
        </Button>
      </div>
    );
  }

  if (!data || data.headers.length === 0) {
    return (
      <div className="flex items-center justify-center h-full text-muted-foreground text-sm">
        This file is empty.
      </div>
    );
  }

  return (
    <div className="flex flex-col h-full">
      {/* Table info bar */}
      <div className="px-4 py-2 border-b border-border-subtle bg-surface-sunken flex items-center justify-between shrink-0">
        <span className="text-xs text-muted-foreground font-mono">
          {data.rows.length} rows × {data.headers.length} columns
        </span>
        <Button variant="ghost" size="sm" onClick={onDownload} className="h-7 text-xs text-muted-foreground hover:text-foreground">
          <Download className="h-3.5 w-3.5 mr-1.5" /> Download
        </Button>
      </div>

      {/* Scrollable table */}
      <div className="flex-1 overflow-auto">
        <table className="w-full text-xs border-collapse">
          <thead className="sticky top-0 z-10">
            <tr>
              {/* Row number column */}
              <th className="bg-surface-sunken border-b border-r border-border-subtle px-3 py-2 text-right text-muted-foreground font-mono font-normal w-12 min-w-12">
                #
              </th>
              {data.headers.map((header, i) => (
                <th
                  key={i}
                  className="bg-surface-sunken border-b border-r border-border-subtle px-3 py-2 text-left font-semibold text-foreground whitespace-nowrap min-w-25 max-w-75"
                >
                  {header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {data.rows.map((row, rowIdx) => (
              <tr
                key={rowIdx}
                className={rowIdx % 2 === 0 ? 'bg-surface' : 'bg-surface-sunken/50'}
              >
                <td className="border-b border-r border-border-subtle/50 px-3 py-1.5 text-right text-muted-foreground font-mono">
                  {rowIdx + 1}
                </td>
                {data.headers.map((_, colIdx) => (
                  <td
                    key={colIdx}
                    className="border-b border-r border-border-subtle/50 px-3 py-1.5 font-mono text-foreground whitespace-nowrap max-w-75 truncate"
                    title={row[colIdx]}
                  >
                    {row[colIdx]}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

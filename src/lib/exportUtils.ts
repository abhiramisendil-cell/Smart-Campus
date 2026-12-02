import type { ReportRow } from './api';

function escapeCsvCell(value: string | number): string {
  const str = String(value ?? '');
  if (str.includes(',') || str.includes('"') || str.includes('\n')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function downloadReportCsv(period: string, rows: ReportRow[]): void {
  const headers = [
    'Booking ID',
    'Date',
    'Start Time',
    'End Time',
    'Resource',
    'Category',
    'Department',
    'Priority Level',
    'Priority Name',
    'Participants',
    'Status',
    'Purpose',
  ];

  const csvLines = [
    headers.map(escapeCsvCell).join(','),
    ...rows.map((r) =>
      [
        r.booking_code,
        r.booking_date,
        r.start_time,
        r.end_time,
        r.resource_name,
        r.category_name,
        r.department_name,
        r.priority_level,
        r.priority_name,
        r.participants,
        r.status,
        r.purpose,
      ]
        .map(escapeCsvCell)
        .join(',')
    ),
  ];

  const blob = new Blob([csvLines.join('\n')], { type: 'text/csv;charset=utf-8;' });
  triggerBlobDownload(blob, `campusora-${period}-report.csv`);
}

function escapePdfText(text: string): string {
  return text
    .replace(/[^\x20-\x7E]/g, ' ')
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
}

export function downloadReportPdf(period: string, startDate: string, rows: ReportRow[]): void {
  const lines: string[] = [];
  lines.push('BT');
  lines.push('/F1 15 Tf');
  lines.push('42 756 Td');
  lines.push(`(${escapePdfText(`CAMPUSORA - ${period.toUpperCase()} RESOURCE UTILIZATION REPORT`)}) Tj`);
  lines.push('/F1 9 Tf');
  lines.push('0 -18 Td');
  lines.push(
    `(${escapePdfText(`Generated: ${new Date().toLocaleString()}   |   Window Start: ${startDate}   |   Records: ${rows.length}`)}) Tj`
  );
  lines.push('0 -20 Td');
  lines.push('--------------------------------------------------------------------------------------------------------- Tj');
  lines.push('0 -16 Td');
  lines.push(
    `(${escapePdfText('BOOKING ID      DATE         TIME          RESOURCE                  DEPARTMENT          STATUS')}) Tj`
  );
  lines.push('0 -14 Td');

  const maxRows = Math.min(rows.length, 38);
  for (let i = 0; i < maxRows; i++) {
    const r = rows[i];
    const rowText = [
      r.booking_code.padEnd(15).slice(0, 15),
      r.booking_date.padEnd(12).slice(0, 12),
      `${r.start_time}-${r.end_time}`.padEnd(13).slice(0, 13),
      r.resource_name.padEnd(25).slice(0, 25),
      r.department_name.padEnd(19).slice(0, 19),
      r.status.padEnd(12).slice(0, 12),
    ].join(' ');
    lines.push(`(${escapePdfText(rowText)}) Tj`);
    lines.push('0 -14 Td');
  }
  if (rows.length > maxRows) {
    lines.push(`(${escapePdfText(`... ${rows.length - maxRows} additional rows included in CSV export.`)}) Tj`);
  }
  lines.push('ET');

  const contentStream = lines.join('\n');
  const objects: string[] = [];
  objects.push('1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n');
  objects.push('2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj\n');
  objects.push(
    '3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >> endobj\n'
  );
  objects.push(
    `4 0 obj << /Length ${contentStream.length} >> stream\n${contentStream}\nendstream\nendobj\n`
  );
  objects.push('5 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Courier >> endobj\n');

  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [0];
  for (const obj of objects) {
    offsets.push(pdf.length);
    pdf += obj;
  }
  const xrefPos = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n`;
  pdf += '0000000000 65535 f \n';
  for (let i = 1; i < offsets.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer << /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF`;

  const blob = new Blob([pdf], { type: 'application/pdf' });
  triggerBlobDownload(blob, `campusora-${period}-report.pdf`);
}

function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

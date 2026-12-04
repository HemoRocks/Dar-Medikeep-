/**
 * FAMILY: calls for bulk lab import and lab insights
 * (app/family/lab_import.py).
 */
import { apiService } from '../../services/api';
import { askPdfPasswordFor } from '../pdfPassword';

/**
 * Read one PDF. A locked PDF that the birth date does not open asks for the
 * password and tries again; the password that worked is returned so the same
 * file can be attached later.
 */
export async function readLabPdf(file, patientId, password) {
  const form = new FormData();
  form.append('file', file);
  form.append('patient_id', String(patientId));
  if (password) form.append('pdf_password', password);
  try {
    const data = await apiService.post('/family/lab-import/read', form);
    return { ...data, password };
  } catch (error) {
    const typed = await askPdfPasswordFor(error, file?.name);
    if (typed) return readLabPdf(file, patientId, typed);
    throw error;
  }
}

export function saveLabReport(report) {
  return apiService.post('/family/lab-import/save', report);
}

export function getLabInsights(patientId, signal) {
  return apiService.get(`/family/lab-import/insights/${patientId}`, { signal });
}

export function attachLabPdf(labResultId, file, password) {
  return apiService.uploadEntityFile(
    'lab-result',
    labResultId,
    file,
    '',
    'Lab report',
    undefined,
    undefined,
    password
  );
}

export const OUT_OF_RANGE = new Set(['high', 'low', 'critical', 'abnormal']);

export const isOut = status => OUT_OF_RANGE.has(status);

/** "5.2 mmol/L", "Negative", "<25 ng/mL" */
export function showValue(row) {
  const value =
    row.value ?? row.qualitative_value ?? row.textual_value ?? row.text ?? '';
  const text = String(value);
  const unit = row.unit ? ` ${row.unit}` : '';
  return `${text.charAt(0).toUpperCase()}${text.slice(1)}${unit}`;
}

/** "3.5 – 5.2", "< 5", "> 60", or the lab's own text */
export function showRange(row) {
  const min = row.ref_range_min ?? row.ref_min;
  const max = row.ref_range_max ?? row.ref_max;
  if (min != null && max != null) return `${min} – ${max}`;
  if (max != null) return `< ${max}`;
  if (min != null) return `> ${min}`;
  return row.ref_range_text ?? row.ref_text ?? '';
}

export const testName = row =>
  row.canonical_test_name || row.test_name || row.name || '';

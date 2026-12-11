import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

const api = vi.hoisted(() => ({ get: vi.fn(), request: vi.fn() }));
vi.mock('../../../services/api', () => ({ apiService: api }));
vi.mock('../../../services/logger', () => ({ default: { error: vi.fn(), info: vi.fn() } }));
vi.mock('../../../components', () => ({ PageHeader: () => null }));
vi.mock('../../../hooks/useGlobalData', () => ({
  useCurrentPatient: () => ({ patient: { id: 7, first_name: 'Mona', last_name: 'Ali' } }),
}));

import DoctorVisitPage, { sectionDetail } from '../DoctorVisitPage';

const COUNTS = { medications: 4, allergies: 2, conditions: 0, lab_results: 5, vitals: ['blood_pressure', 'weight'] };

beforeEach(() => {
  api.get.mockReset().mockResolvedValue({ since: '2026-06-11', counts: COUNTS });
  api.request.mockReset();
  URL.createObjectURL = vi.fn(() => 'blob:x');
  URL.revokeObjectURL = vi.fn();
});

describe('doctor visit PDF', () => {
  it('loads counts for six months by default and again when the period changes', async () => {
    render(<DoctorVisitPage />);
    await waitFor(() => expect(api.get).toHaveBeenCalled());
    expect(api.get.mock.calls[0][0]).toBe('/family/doctor-visit/summary?months=6');
    fireEvent.click(screen.getByRole('button', { name: 'family:doctorVisit.year' }));
    await waitFor(() => expect(api.get.mock.calls.at(-1)[0]).toBe('/family/doctor-visit/summary?months=12'));
  });

  it('posts only the ticked sections', async () => {
    api.request.mockResolvedValue(new Blob(['%PDF-1.4'], { type: 'application/pdf' }));
    render(<DoctorVisitPage />);
    await waitFor(() => expect(api.get).toHaveBeenCalled());
    const boxes = screen.getAllByRole('checkbox');
    expect(boxes).toHaveLength(5);
    fireEvent.click(boxes[4]); // lab results off
    fireEvent.click(screen.getByRole('button', { name: /family:doctorVisit.make/ }));
    await waitFor(() => expect(api.request).toHaveBeenCalled());
    const [method, url, body, opts] = api.request.mock.calls[0];
    expect(method).toBe('POST');
    expect(url).toBe('/family/doctor-visit/report');
    expect(body.months).toBe(6);
    expect(body.include).toEqual(['medications', 'allergies', 'conditions', 'vitals']);
    expect(opts.responseType).toBe('blob');
    await screen.findByText('family:doctorVisit.saved');
  });

  it('says so when there is nothing to put in', async () => {
    api.request.mockResolvedValue(new Blob([]));
    render(<DoctorVisitPage />);
    fireEvent.click(screen.getByRole('button', { name: /family:doctorVisit.make/ }));
    await screen.findByText('family:doctorVisit.empty');
  });

  it('asks for a section when none is ticked', async () => {
    render(<DoctorVisitPage />);
    screen.getAllByRole('checkbox').forEach(b => fireEvent.click(b));
    fireEvent.click(screen.getByRole('button', { name: /family:doctorVisit.make/ }));
    await screen.findByText('family:doctorVisit.pickOne');
    expect(api.request).not.toHaveBeenCalled();
  });

  it('describes each section', () => {
    const t = (k, o) => (o ? `${k}:${JSON.stringify(o)}` : k);
    expect(sectionDetail(t, 'medications', COUNTS)).toBe('family:doctorVisit.medicationsN:{"count":4}');
    expect(sectionDetail(t, 'conditions', COUNTS)).toBe('family:doctorVisit.none');
    expect(sectionDetail(t, 'vitals', COUNTS)).toContain('Family:doctorVisit.vital.blood_pressure, family:doctorVisit.vital.weight');
    expect(sectionDetail(t, 'vitals', { vitals: [] })).toBe('family:doctorVisit.none');
  });
});

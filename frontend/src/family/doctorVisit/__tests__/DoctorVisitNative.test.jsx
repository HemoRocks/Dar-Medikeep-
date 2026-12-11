import { describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

const api = vi.hoisted(() => ({ get: vi.fn(), request: vi.fn() }));
const out = vi.hoisted(() => ({ saveFile: vi.fn(), sendFile: vi.fn() }));
vi.mock('../../../services/api', () => ({ apiService: api }));
vi.mock('../../../services/logger', () => ({ default: { error: vi.fn(), info: vi.fn() } }));
vi.mock('../../../components', () => ({ PageHeader: () => null }));
vi.mock('../../native/platform', () => ({ isNativeApp: () => true }));
vi.mock('../../native/outgoing', () => out);
vi.mock('../../../hooks/useGlobalData', () => ({
  useCurrentPatient: () => ({ patient: { id: 7, first_name: 'Mona' } }),
}));

import DoctorVisitPage from '../DoctorVisitPage';

describe('doctor visit PDF in the Android app', () => {
  it('saves through Android and shares from the share sheet', async () => {
    api.get.mockResolvedValue({ counts: { medications: 1, allergies: 0, conditions: 0, lab_results: 0, vitals: [] } });
    api.request.mockResolvedValue(new Blob(['%PDF-1.4'], { type: 'application/pdf' }));
    out.saveFile.mockResolvedValue({ saved: true, where: 'downloads' });
    out.sendFile.mockResolvedValue(undefined);
    URL.createObjectURL = vi.fn();
    render(<DoctorVisitPage />);
    fireEvent.click(screen.getByRole('button', { name: /family:doctorVisit.make/ }));
    await screen.findByText('family:doctorVisit.savedDownloads');
    expect(out.saveFile).toHaveBeenCalledTimes(1);
    expect(out.saveFile.mock.calls[0][1]).toMatch(/^doctor-visit-Mona-\d{4}-\d{2}-\d{2}\.pdf$/);
    expect(URL.createObjectURL).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: /family:doctorVisit.share/ }));
    await waitFor(() => expect(out.sendFile).toHaveBeenCalledTimes(1));
  });
});

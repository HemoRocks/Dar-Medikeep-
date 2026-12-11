import { vi, describe, it, expect, beforeEach } from 'vitest';
import { screen, fireEvent, waitFor } from '@testing-library/react';
import render from '../../../test-utils/render';
import TodayDoses from '../TodayDoses';
import { apiService } from '../../../services/api';

vi.mock('../../../services/api', () => ({
  apiService: { get: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn() },
}));

const TODAY = {
  date: '2026-12-10',
  grace_minutes: 60,
  doses: [
    { medication_id: 1, medication_name: 'Metformin', dosage: '500 mg', time: '08:00', status: 'missed' },
    { medication_id: 2, medication_name: 'Vitamin D', dosage: null, time: '08:00', status: 'taken' },
    { medication_id: 1, medication_name: 'Metformin', dosage: '500 mg', time: '20:00', status: 'later' },
  ],
};
const ALERTS = {
  grace_minutes: 60,
  grace_choices: [30, 60, 120, 240],
  people: [{ user_id: 7, name: 'Ahmed', relation: 'shared', enabled: true, is_me: false }],
};

beforeEach(() => {
  vi.clearAllMocks();
  apiService.get.mockImplementation(url =>
    Promise.resolve(url.endsWith('/today') ? TODAY : ALERTS)
  );
  apiService.post.mockResolvedValue({});
  apiService.delete.mockResolvedValue({});
});

describe('TodayDoses', () => {
  it('lists the doses and marks one taken', async () => {
    render(<TodayDoses patient={{ id: 3, first_name: 'Mona' }} canEdit medications={[]} />);
    expect(await screen.findAllByText('Metformin')).toHaveLength(2);
    // only the missed dose offers Taken/Skip, the taken one offers Undo
    const taken = screen.getAllByRole('button', { name: /markTaken|Taken/ });
    expect(taken).toHaveLength(1);
    fireEvent.click(taken[0]);
    await waitFor(() =>
      expect(apiService.post).toHaveBeenCalledWith('/family/doses/3/log', {
        medication_id: 1,
        date: '2026-12-10',
        time: '08:00',
        status: 'taken',
      })
    );
    fireEvent.click(screen.getByRole('button', { name: /undo/i }));
    await waitFor(() =>
      expect(apiService.delete).toHaveBeenCalledWith(
        '/family/doses/3/log?medication_id=2&date=2026-12-10&time=08%3A00'
      )
    );
  });

  it('hides the buttons for view-only access', async () => {
    render(<TodayDoses patient={{ id: 3, first_name: 'Mona' }} canEdit={false} medications={[]} />);
    await screen.findAllByText('Metformin');
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('renders nothing when no medicine has reminder times', async () => {
    apiService.get.mockResolvedValue({ date: '2026-12-10', doses: [] });
    const { container } = render(
      <TodayDoses patient={{ id: 3, first_name: 'Mona' }} canEdit medications={[]} />
    );
    await waitFor(() => expect(apiService.get).toHaveBeenCalled());
    expect(container.querySelector('.dar-doses')).toBeNull();
  });
});

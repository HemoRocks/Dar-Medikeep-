import { describe, expect, it, vi } from 'vitest';
import { fireEvent, screen } from '@testing-library/react';
import render from '../test-utils/render';
import RowContextMenu from './RowContextMenu';

describe('RowContextMenu', () => {
  it('runs the chosen action and closes', () => {
    const onClose = vi.fn();
    const onEdit = vi.fn();
    render(
      <RowContextMenu
        at={{ x: 10, y: 10 }}
        items={[
          { id: 'view', onSelect: vi.fn() },
          { id: 'edit', onSelect: onEdit },
        ]}
        onClose={onClose}
      />
    );
    const items = screen.getAllByRole('menuitem');
    expect(items).toHaveLength(2);
    expect(document.activeElement).toBe(items[0]);
    fireEvent.keyDown(items[0], { key: 'ArrowDown' });
    expect(document.activeElement).toBe(items[1]);
    fireEvent.click(items[1]);
    expect(onEdit).toHaveBeenCalled();
    expect(onClose).toHaveBeenCalled();
  });

  it('closes on Escape and renders nothing when closed', () => {
    const onClose = vi.fn();
    const { rerender } = render(
      <RowContextMenu
        at={{ x: 1, y: 1 }}
        items={[{ id: 'view', onSelect: vi.fn() }]}
        onClose={onClose}
      />
    );
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).toHaveBeenCalled();
    rerender(<RowContextMenu at={null} items={[]} onClose={onClose} />);
    expect(screen.queryByRole('menu')).toBeNull();
  });
});

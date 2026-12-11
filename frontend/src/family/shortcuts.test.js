import { describe, expect, it } from 'vitest';
import {
  blockingDialogOpen,
  isTypingTarget,
  resolveShortcut,
} from './shortcuts';

const key = (k, extra = {}) => ({
  key: k,
  target: document.body,
  ...extra,
});

describe('resolveShortcut', () => {
  it('maps single keys', () => {
    expect(resolveShortcut(key('/'), false).action).toBe('search');
    expect(resolveShortcut(key('?'), false).action).toBe('help');
    expect(resolveShortcut(key('n'), false).action).toBe('new');
  });

  it('handles g then a letter', () => {
    const first = resolveShortcut(key('g'), false);
    expect(first).toEqual({ action: 'pending', pendingG: true });
    expect(resolveShortcut(key('m'), true)).toEqual({
      action: 'go',
      path: '/medications',
      pendingG: false,
    });
    expect(resolveShortcut(key('x'), true).action).toBe('none');
  });

  it('ignores keys with modifiers or while typing', () => {
    expect(resolveShortcut(key('n', { ctrlKey: true }), false).action).toBe(
      'none'
    );
    const input = document.createElement('input');
    expect(resolveShortcut(key('n', { target: input }), false).action).toBe(
      'none'
    );
    expect(
      resolveShortcut(key('/', { defaultPrevented: true }), false).action
    ).toBe('none');
  });
});

describe('isTypingTarget', () => {
  it('treats text inputs and editors as typing, checkboxes not', () => {
    const text = document.createElement('input');
    const box = document.createElement('input');
    box.type = 'checkbox';
    const area = document.createElement('textarea');
    expect(isTypingTarget(text)).toBe(true);
    expect(isTypingTarget(area)).toBe(true);
    expect(isTypingTarget(box)).toBe(false);
    expect(isTypingTarget(document.createElement('button'))).toBe(false);
  });
});

describe('blockingDialogOpen', () => {
  it('ignores the side pane but sees a real dialog', () => {
    document.body.innerHTML =
      '<div class="mantine-Modal-root dar-pane"><div class="mantine-Modal-content"></div></div>';
    expect(blockingDialogOpen()).toBe(false);
    document.body.innerHTML +=
      '<div class="mantine-Modal-root"><div class="mantine-Modal-content"></div></div>';
    expect(blockingDialogOpen()).toBe(true);
    document.body.innerHTML = '';
  });
});

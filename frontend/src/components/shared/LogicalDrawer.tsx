import { Drawer, DrawerProps, useDirection } from '@mantine/core';

const MIRRORED = { left: 'right', right: 'left' } as const;

/**
 * Drawer whose left/right position follows the text direction: a drawer that
 * opens from the right in English opens from the left in Arabic.
 */
export function LogicalDrawer({ position = 'left', ...props }: DrawerProps) {
  const { dir } = useDirection();
  const side =
    dir === 'rtl' && (position === 'left' || position === 'right')
      ? MIRRORED[position]
      : position;
  return <Drawer position={side} {...props} />;
}

export default LogicalDrawer;

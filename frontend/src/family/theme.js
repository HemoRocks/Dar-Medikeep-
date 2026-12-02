/**
 * FAMILY: Family Health theme.
 *
 * Extends upstream's Mantine theme instead of replacing it, so upstream theme
 * changes keep flowing in. Look and feel: One UI inspired "liquid glass":
 * Samsung-style blue, large rounded corners, pill buttons, frosted surfaces.
 * The glass effects themselves live in ./liquid-glass.css.
 */
import { createTheme, mergeThemeOverrides } from '@mantine/core';
import {
  theme as upstreamTheme,
  cssVariablesResolver as upstreamResolver,
} from '../theme';

// One UI blue, centred on #0a6cff (index 6 is Mantine's filled shade).
const oneUiBlue = [
  '#eaf2ff',
  '#d4e4ff',
  '#a8c8ff',
  '#78a9ff',
  '#4d8dff',
  '#2b7bff',
  '#0a6cff',
  '#005ee0',
  '#0052c4',
  '#00429e',
];

const FONT_FAMILY =
  'Inter, "SamsungOne", Roboto, -apple-system, BlinkMacSystemFont, "Segoe UI", "Noto Sans Arabic", "Microsoft YaHei", "PingFang SC", "Noto Sans CJK SC", sans-serif';

const familyOverrides = createTheme({
  colors: { primary: oneUiBlue },
  primaryShade: { light: 6, dark: 5 },
  defaultRadius: 'lg',
  radius: {
    xs: '8px',
    sm: '12px',
    md: '16px',
    lg: '22px',
    xl: '28px',
  },
  fontFamily: FONT_FAMILY,
  headings: {
    fontFamily: FONT_FAMILY,
    fontWeight: '700',
  },
  components: {
    Button: { defaultProps: { radius: 'xl' } },
    ActionIcon: { defaultProps: { radius: 'xl' } },
    Badge: { defaultProps: { radius: 'xl' } },
    SegmentedControl: { defaultProps: { radius: 'xl' } },
    Card: { defaultProps: { radius: 'xl' } },
    Paper: { defaultProps: { radius: 'xl' } },
    Modal: { defaultProps: { radius: 'xl' } },
    Menu: { defaultProps: { radius: 'lg' } },
    Popover: { defaultProps: { radius: 'lg' } },
    Tooltip: { defaultProps: { radius: 'md' } },
  },
});

export const theme = mergeThemeOverrides(upstreamTheme, familyOverrides);

export const cssVariablesResolver = t => {
  const base = upstreamResolver(t);
  return {
    variables: {
      ...base.variables,
      '--card-shadow': 'var(--fh-glass-shadow)',
    },
    light: {
      ...base.light,
      '--mantine-color-text': '#0f1729',
      '--mantine-color-dimmed': '#4a5568',
      '--input-color': '#0f1729',
      '--input-section-color': '#0f1729',
      '--input-bd': 'rgba(15, 23, 41, 0.18)',
      '--mantine-color-body': '#f3f6fc',
      '--mantine-color-default': 'var(--fh-glass-bg)',
      '--mantine-color-default-border': 'var(--fh-glass-border)',
      '--mantine-color-default-border-hover': 'rgba(15, 23, 41, 0.28)',
    },
    dark: {
      ...base.dark,
      '--mantine-color-text': '#eef2fb',
      '--mantine-color-dimmed': '#a4afc4',
      '--input-color': '#eef2fb',
      '--input-section-color': '#eef2fb',
      '--input-bd': 'rgba(255, 255, 255, 0.16)',
      '--mantine-color-body': '#121829',
      '--mantine-color-default': 'var(--fh-glass-bg)',
      '--mantine-color-default-border': 'var(--fh-glass-border)',
      '--mantine-color-default-border-hover': 'rgba(255, 255, 255, 0.3)',
    },
  };
};

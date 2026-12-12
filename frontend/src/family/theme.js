/**
 * FAMILY: "Dar" theme (design spec v3).
 *
 * Calm and quiet: warm paper background, deep indigo accent, serif display
 * type, large tap targets. Light and dark are both first-class; the dark
 * palette is charcoal, not black, with a lighter accent.
 *
 * Extends upstream's Mantine theme instead of replacing it, so upstream theme
 * changes keep flowing in. Colour tokens live in ./dar.css as --dar-* custom
 * properties; this file maps them onto Mantine.
 */
import { createTheme, mergeThemeOverrides } from '@mantine/core';
import {
  theme as upstreamTheme,
  cssVariablesResolver as upstreamResolver,
} from '../theme';

// Indigo accent. Light mode fills with index 7 (#2B3A67), dark with index 3
// (#A9B9F5, the dark-mode accent). Index 1 is --accent-soft.
const darIndigo = [
  '#eef1f9',
  '#e3e7f2',
  '#c9d3f7',
  '#a9b9f5',
  '#8497d6',
  '#6175b5',
  '#44568c',
  '#2b3a67',
  '#222e52',
  '#19223d',
];

// Mantine paints dark-mode surfaces from this scale: 0 text, 2 dimmed,
// 4 input border, 5 lines, 6 surface, 7 page background.
const darCharcoal = [
  '#eeeae2',
  '#d3d0c9',
  '#a8ada6',
  '#7d827e',
  '#5b625f',
  '#2d3338',
  '#1b1f23',
  '#121518',
  '#0e1013',
  '#0a0c0e',
];

// Buttons, chips, avatars and segmented controls are fully round.
const PILL = '999px';

export const UI_FONT =
  'Figtree, "Noto Sans Arabic", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Microsoft YaHei", "PingFang SC", "Noto Sans CJK SC", sans-serif';
export const DISPLAY_FONT =
  'Newsreader, "Noto Naskh Arabic", Georgia, "Times New Roman", serif';

const familyOverrides = createTheme({
  colors: { primary: darIndigo, dark: darCharcoal },
  primaryShade: { light: 7, dark: 3 },
  // Text on filled buttons and badges: white on indigo, ink on lavender
  autoContrast: true,
  luminanceThreshold: 0.45,
  white: '#FBFAF7',
  black: '#1E2321',
  defaultRadius: 'md',
  // Same scale as dar.css --dar-r-*: xs badges, sm/md fields and menus,
  // lg cards, xl dialogs and sheets. Pills use PILL.
  radius: {
    xs: '8px',
    sm: '12px',
    md: '12px',
    lg: '20px',
    xl: '28px',
  },
  fontFamily: UI_FONT,
  fontSizes: {
    xs: '15px',
    sm: '16px',
    md: '18px',
    lg: '20px',
    xl: '22px',
  },
  lineHeights: { xs: '1.5', sm: '1.55', md: '1.6', lg: '1.6', xl: '1.6' },
  headings: {
    fontFamily: DISPLAY_FONT,
    fontWeight: '400',
    sizes: {
      h1: { fontSize: '40px', lineHeight: '1.1' },
      h2: { fontSize: '32px', lineHeight: '1.15' },
      h3: { fontSize: '26px', lineHeight: '1.2' },
      h4: { fontSize: '22px', lineHeight: '1.3' },
      h5: { fontSize: '19px', lineHeight: '1.4' },
      h6: { fontSize: '17px', lineHeight: '1.4' },
    },
  },
  components: {
    Button: { defaultProps: { radius: PILL, size: 'md' } },
    ActionIcon: { defaultProps: { radius: 'sm' } },
    Badge: { defaultProps: { radius: 'xs' } },
    Chip: { defaultProps: { radius: PILL } },
    Avatar: { defaultProps: { radius: PILL } },
    SegmentedControl: { defaultProps: { radius: PILL } },
    Checkbox: { defaultProps: { radius: 'xs' } },
    Card: { defaultProps: { radius: 'lg' } },
    Paper: { defaultProps: { radius: 'lg' } },
    Modal: { defaultProps: { radius: 'xl' } },
    Drawer: { defaultProps: { radius: 'xl' } },
    Notification: { defaultProps: { radius: 'lg' } },
    Menu: { defaultProps: { radius: 'md' } },
    Popover: { defaultProps: { radius: 'md' } },
    // Dropdown lists stay above or below their field and shrink to the room
    // left (on phones the keyboard takes half the screen); they never jump
    // to the side and widen the page.
    Combobox: {
      defaultProps: {
        radius: 'md',
        middlewares: {
          flip: { fallbackPlacements: ['top'], crossAxis: false },
          shift: { crossAxis: false },
          size: { padding: 8 },
        },
      },
    },
    Tooltip: { defaultProps: { radius: 'xs' } },
  },
});

export const theme = mergeThemeOverrides(upstreamTheme, familyOverrides);

export const cssVariablesResolver = t => {
  const base = upstreamResolver(t);
  const shared = {
    '--mantine-color-text': 'var(--dar-ink)',
    '--mantine-color-dimmed': 'var(--dar-ink-2)',
    '--mantine-color-placeholder': 'var(--dar-ink-2)',
    '--input-color': 'var(--dar-ink)',
    '--input-placeholder-color': 'var(--dar-ink-2)',
    '--input-section-color': 'var(--dar-ink-2)',
    '--input-bd': 'var(--dar-border-input)',
    '--input-bd-focus': 'var(--dar-accent)',
    '--mantine-color-body': 'var(--dar-bg)',
    '--mantine-color-default': 'var(--dar-surface)',
    '--mantine-color-default-hover': 'var(--dar-chip)',
    '--mantine-color-default-color': 'var(--dar-ink)',
    '--mantine-color-default-border': 'var(--dar-line)',
    '--mantine-color-default-border-hover': 'var(--dar-border-input)',
    '--mantine-color-anchor': 'var(--dar-accent)',
  };
  return {
    variables: {
      ...base.variables,
      '--card-shadow': 'var(--dar-shadow)',
      '--button-font-weight': '600',
      '--mantine-font-family-headings': DISPLAY_FONT,
    },
    light: { ...base.light, ...shared },
    dark: { ...base.dark, ...shared },
  };
};

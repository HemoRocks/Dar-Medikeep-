/**
 * FAMILY: the signed-in person's unit system, for plain helpers that are not
 * React components (such as search result text). UserPreferencesContext
 * keeps it current. Metric until preferences load: UAE accounts are metric.
 */
let current = 'metric';

export const setUnitSystem = value => {
  if (value === 'metric' || value === 'imperial') current = value;
};

export const getUnitSystem = () => current;

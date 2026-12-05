/**
 * FAMILY: readable, translated text for the dashboard's recent activity.
 *
 * The server sends English sentences such as
 * "Created Vital Signs: 2026-12-05 14:09:39.913000" and times without a
 * time zone that are really UTC. This builds "Added: Vital signs, 05/12/2026
 * 18:09" in the chosen language and reads the times as UTC.
 */
import i18n from 'i18next';

// model_name values the server sends (app/api/v1/endpoints/patients.py)
const KIND_KEYS = {
  'Vital Signs': 'vitals',
  Medication: 'medication',
  'Lab Result': 'labResult',
  'Lab Result File': 'labFile',
  'Medical Condition': 'condition',
  Allergy: 'allergy',
  Immunization: 'immunization',
  Procedure: 'procedure',
  Treatment: 'treatment',
  Visit: 'visit',
  'Emergency Contact': 'emergencyContact',
  'Patient Information': 'patient',
  Doctor: 'doctor',
  Pharmacy: 'pharmacy',
};

const NAIVE_DATETIME = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?$/;

/** A server time with no zone is UTC: say so before parsing it. */
export function utcTime(value) {
  if (typeof value !== 'string') return value;
  const v = value.trim();
  return NAIVE_DATETIME.test(v) ? `${v.replace(' ', 'T')}Z` : value;
}

export function activityAction(action) {
  if (!i18n.isInitialized) return action;
  const key = String(action || '').toLowerCase();
  return i18n.t(`family:recent.action.${key}`, { defaultValue: action });
}

export function activityText(activity, formatDateTime) {
  const { model_name: model, description = '' } = activity || {};
  if (!i18n.isInitialized) return description; // tests, early renders
  const kindKey = KIND_KEYS[model];
  const kind = kindKey ? i18n.t(`family:recent.kind.${kindKey}`) : model || '';

  // The record's name follows the first colon of the server's sentence.
  let name = description.includes(':')
    ? description.split(':').slice(1).join(':').trim()
    : '';
  if (name && NAIVE_DATETIME.test(name) && formatDateTime) {
    name = formatDateTime(utcTime(name));
  }
  return name ? `${kind}: ${name}` : kind;
}

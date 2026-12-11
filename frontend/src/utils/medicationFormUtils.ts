import {
  patientNotAvailableMessage,
  requiredMessage,
  tooShortMessage,
} from './formCheckMessages';

/** Form state of the Add/Edit Medication dialog. */
export interface MedicationFormData {
  medication_name: string;
  alternative_name: string;
  medication_type: string;
  dosage: string;
  frequency: string;
  route: string;
  indication: string;
  effective_period_start: string;
  effective_period_end: string;
  status: string;
  practitioner_id: string | number | null;
  pharmacy_id: string | number | null;
  notes: string;
  side_effects: string;
  tags?: string[];
  reminder_enabled: boolean;
  reminder_times: string[];
  reminder_days: number[] | null;
  reminder_message: string;
  supply_on_hand?: string | number;
  supply_counted_on?: string;
  doses_per_day?: string | number;
  refill_reminder_enabled?: boolean;
  refill_alert_days?: string | number;
}

const toOptionalNumber = (value: unknown): number | null =>
  value === '' ||
  value === null ||
  value === undefined ||
  Number.isNaN(Number(value))
    ? null
    : Number(value);

export const INITIAL_MEDICATION_FORM_DATA: MedicationFormData = {
  medication_name: '',
  alternative_name: '',
  medication_type: 'prescription',
  dosage: '',
  frequency: '',
  route: '',
  indication: '',
  effective_period_start: '',
  effective_period_end: '',
  status: 'active',
  practitioner_id: null,
  pharmacy_id: null,
  notes: '',
  side_effects: '',
  tags: [],
  reminder_enabled: false,
  reminder_times: [],
  reminder_days: null,
  reminder_message: '',
  supply_on_hand: '',
  supply_counted_on: '',
  doses_per_day: '',
  refill_reminder_enabled: false,
  refill_alert_days: 7,
};

/** Error message to show, or null when the form can be submitted. Checked in this order. */
export const validateMedicationForm = (
  form: MedicationFormData,
  patientId?: number | null
): string | null => {
  if (!patientId) return patientNotAvailableMessage();
  const name = form.medication_name?.trim() || '';
  if (!name)
    return requiredMessage('shared:labels.medicationName', 'Medication Name');
  if (name.length < 2)
    return tooShortMessage(
      'shared:labels.medicationName',
      'Medication Name',
      2
    );
  return null;
};

/**
 * Request body for creating or updating a medication. Fields are listed explicitly so
 * form-only state (linked conditions, pending visit links) is never sent to the API.
 */
export const buildMedicationPayload = (
  form: MedicationFormData,
  patientId: number
) => {
  const payload: Record<string, unknown> = {
    medication_name: form.medication_name?.trim() || '',
    alternative_name: form.alternative_name?.trim() || null,
    medication_type: form.medication_type || 'prescription',
    dosage: form.dosage?.trim() || null,
    frequency: form.frequency?.trim() || null,
    route: form.route?.trim() || null,
    indication: form.indication?.trim() || null,
    status: form.status || 'active',
    patient_id: patientId,
    practitioner_id: form.practitioner_id
      ? parseInt(String(form.practitioner_id))
      : null,
    pharmacy_id: form.pharmacy_id ? parseInt(String(form.pharmacy_id)) : null,
    notes: form.notes?.trim() || null,
    side_effects: form.side_effects?.trim() || null,
    tags: form.tags || [],
    reminder_enabled: Boolean(form.reminder_enabled),
    reminder_times: Array.isArray(form.reminder_times)
      ? form.reminder_times.filter(Boolean)
      : [],
    reminder_days:
      Array.isArray(form.reminder_days) && form.reminder_days.length
        ? form.reminder_days
        : null,
    reminder_message: form.reminder_message?.trim() || null,
    supply_on_hand: toOptionalNumber(form.supply_on_hand),
    supply_counted_on: form.supply_counted_on || null,
    doses_per_day: toOptionalNumber(form.doses_per_day),
    refill_reminder_enabled: Boolean(form.refill_reminder_enabled),
    refill_alert_days: toOptionalNumber(form.refill_alert_days) ?? 7,
  };
  // Dates are only sent when set
  if (form.effective_period_start) {
    payload.effective_period_start = form.effective_period_start;
  }
  if (form.effective_period_end) {
    payload.effective_period_end = form.effective_period_end;
  }
  return payload;
};

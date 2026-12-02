/**
 * FAMILY: "Add appointment" dialog for the calendar. Reuses upstream's visit
 * form and inline-create flow, with the tapped day already filled in.
 */
import { useEffect, useMemo, useState } from 'react';
import PropTypes from 'prop-types';
import { useTranslation } from 'react-i18next';

import { usePractitioners } from '../../hooks/useGlobalData';
import { apiService } from '../../services/api';
import logger from '../../services/logger';
import {
  INITIAL_VISIT_FORM_DATA,
  buildVisitPayload,
  validateVisitForm,
} from '../../utils/visitFormUtils';
import MantineVisitForm from '../../components/medical/MantineVisitForm';
import { useInlineCreateFlow } from '../../components/inlineCreate/useInlineCreateFlow';

const AppointmentCreateDialog = ({ patientId, date, onClose, onCreated }) => {
  const { t } = useTranslation(['family', 'common']);
  const { practitioners } = usePractitioners();
  const [conditions, setConditions] = useState([]);

  useEffect(() => {
    let cancelled = false;
    apiService
      .getPatientConditions(patientId)
      .then(res => {
        if (!cancelled) setConditions(Array.isArray(res) ? res : []);
      })
      .catch(err =>
        logger.error('family_calendar_conditions_failed', {
          message: 'Failed to fetch conditions for the appointment form',
          error: err?.message,
          component: 'AppointmentCreateDialog',
        })
      );
    return () => {
      cancelled = true;
    };
  }, [patientId]);

  const initialData = useMemo(
    () => ({ ...INITIAL_VISIT_FORM_DATA, date: date || '' }),
    [date]
  );

  const flow = useInlineCreateFlow({
    patientId,
    onClose,
    onCreated,
    entity: 'visit',
    initialData,
    validate: validateVisitForm,
    buildPayload: buildVisitPayload,
    create: payload => apiService.createEncounter(payload),
  });

  return (
    <MantineVisitForm
      isOpen
      onClose={flow.close}
      title={t('family:calendar.addAppointment')}
      formData={flow.formData}
      onInputChange={flow.handleInputChange}
      onSubmit={flow.handleSubmit}
      practitioners={practitioners}
      conditionsOptions={conditions}
      editingVisit={null}
      isLoading={flow.busy}
      formError={flow.error}
      patientId={patientId}
      onDocumentManagerRef={flow.setDocumentManager}
    />
  );
};

AppointmentCreateDialog.propTypes = {
  patientId: PropTypes.number.isRequired,
  date: PropTypes.string,
  onClose: PropTypes.func.isRequired,
  onCreated: PropTypes.func.isRequired,
};

export default AppointmentCreateDialog;

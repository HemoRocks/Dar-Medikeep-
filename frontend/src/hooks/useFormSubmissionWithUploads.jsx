import { useState, useCallback, useEffect, useMemo, useRef } from 'react';
import { notifications } from '@mantine/notifications';
import i18n from 'i18next'; // FAMILY

// FAMILY: translated text, or the original English when i18n isn't ready
const tr = (key, fallback, values = {}) => {
  const text = i18n.isInitialized
    ? i18n.t(key, { ...values, defaultValue: '' })
    : '';
  if (typeof text === 'string' && text && text !== key) return text;
  return fallback.replace(/\{\{(\w+)\}\}/g, (_, k) => String(values[k] ?? ''));
};
import { IconCheck, IconX, IconExclamationMark } from '@tabler/icons-react';
import logger from '../services/logger';
import {
  ERROR_MESSAGES,
  getUserFriendlyError,
} from '../constants/errorMessages';

/**
 * Hook for handling form submissions that include file uploads
 * Manages the complete flow from form submission to file upload completion
 *
 * @param {Function} [options.onFormError] - Receives the message for a failed
 *   form save, to show inside the open form. When given, that failure shows no
 *   toast.
 */
export const useFormSubmissionWithUploads = ({
  entityType,
  onSuccess,
  onError,
  onFormError,
  component = 'FormWithUploads',
}) => {
  const [submissionState, setSubmissionState] = useState({
    isSubmitting: false,
    isUploading: false,
    isCompleted: false,
    hasErrors: false,
    submitSuccess: false,
    uploadSuccess: false,
    canClose: true,
  });

  const [overallSuccess, setOverallSuccess] = useState(false);

  // Latest-ref for the success callback. Callers pass inline closures that
  // get a new identity every render; if onSuccess were a dependency of the
  // effect below, the effect would re-fire on every parent render while the
  // completed flags are still true (onSuccess -> parent setState -> render ->
  // new onSuccess -> effect again), which looped the Medication page forever.
  const onSuccessRef = useRef(onSuccess);
  useEffect(() => {
    onSuccessRef.current = onSuccess;
  });

  // Handle success callback when submission is complete and successful.
  // Fires once per flag transition, never on callback identity changes.
  useEffect(() => {
    if (
      submissionState.isCompleted &&
      submissionState.canClose &&
      overallSuccess
    ) {
      onSuccessRef.current?.();
    }
  }, [submissionState.isCompleted, submissionState.canClose, overallSuccess]);

  // Start form submission process
  const startSubmission = useCallback(() => {
    setSubmissionState({
      isSubmitting: true,
      isUploading: false,
      isCompleted: false,
      hasErrors: false,
      submitSuccess: false,
      uploadSuccess: false,
      canClose: false,
    });

    setOverallSuccess(false);

    logger.info('form_submission_started', {
      message: 'Form submission with uploads started',
      entityType,
      component,
    });
  }, [entityType, component]);

  // Mark form submission as completed (entity created/updated)
  const completeFormSubmission = useCallback(
    (success, entityId = null) => {
      setSubmissionState(prev => ({
        ...prev,
        isSubmitting: false,
        submitSuccess: success,
        hasErrors: prev.hasErrors || !success,
      }));

      logger.info('form_submission_completed', {
        message: 'Form submission completed',
        entityType,
        entityId,
        success,
        component,
      });

      if (!success && onError) {
        onError(ERROR_MESSAGES.FORM_SUBMISSION_FAILED);
      }

      return success;
    },
    [entityType, component, onError]
  );

  // Start file upload process
  const startFileUpload = useCallback(() => {
    setSubmissionState(prev => ({
      ...prev,
      isUploading: true,
      canClose: false,
    }));

    logger.info('form_file_upload_started', {
      message: 'File upload process started',
      entityType,
      component,
    });
  }, [entityType, component]);

  // Complete file upload process
  const completeFileUpload = useCallback(
    (success, completedCount = 0, failedCount = 0) => {
      const hasUploadErrors = failedCount > 0 || !success;

      setSubmissionState(prev => {
        const updatedState = {
          ...prev,
          isUploading: false,
          uploadSuccess: success,
          hasErrors: prev.hasErrors || hasUploadErrors,
          isCompleted: true,
          canClose: true,
        };

        // Calculate overall success using current state
        const currentOverallSuccess = prev.submitSuccess && success;
        setOverallSuccess(currentOverallSuccess);

        // Show appropriate notifications based on overall success
        // FAMILY: translated messages, and no toast for a plain save
        // (the page already shows a "created/updated" banner).
        if (currentOverallSuccess && failedCount === 0) {
          if (completedCount > 0) {
            notifications.show({
              title: tr('family:saved.title', 'Success!'),
              message: tr(
                'family:saved.withFiles',
                'Form saved and {{count}} file(s) uploaded successfully!',
                {
                  count: completedCount,
                }
              ),
              color: 'green',
              icon: <IconCheck size={16} />,
              autoClose: 5000,
            });
          }
        } else if (prev.submitSuccess && failedCount > 0) {
          notifications.show({
            title: tr('family:saved.partialTitle', 'Partially Successful'),
            message: tr(
              'family:saved.partial',
              'Form saved successfully, but {{failed}} file(s) failed to upload. {{done}} file(s) uploaded successfully.',
              {
                failed: failedCount,
                done: completedCount,
              }
            ),
            color: 'orange',
            icon: <IconExclamationMark size={16} />,
            autoClose: 7000,
          });
        } else if (!prev.submitSuccess) {
          notifications.show({
            title: tr('family:saved.failedTitle', 'Submission Failed'),
            message: tr(
              'errors:form.submissionFailed',
              ERROR_MESSAGES.FORM_SUBMISSION_FAILED
            ),
            color: 'red',
            icon: <IconX size={16} />,
            autoClose: 7000,
          });
        }

        return updatedState;
      });

      logger.info('form_file_upload_completed', {
        message: 'File upload process completed',
        entityType,
        success,
        completedCount,
        failedCount,
        component,
      });

      return true;
    },
    [entityType, component]
  );

  // Handle submission failure
  const handleSubmissionFailure = useCallback(
    (error, stage = 'form') => {
      setSubmissionState(prev => ({
        ...prev,
        isSubmitting: stage === 'form' ? false : prev.isSubmitting,
        isUploading: stage === 'upload' ? false : prev.isUploading,
        hasErrors: true,
        isCompleted: true,
        canClose: true,
      }));

      const errorMessage = getUserFriendlyError(
        error,
        stage === 'form' ? 'save' : 'upload'
      );

      logger.error('form_submission_failure', {
        message: 'Form submission failed',
        entityType,
        stage,
        error: error?.message || error || 'Unknown error',
        userFriendlyError: errorMessage,
        component,
      });

      if (stage === 'form' && onFormError) {
        onFormError(errorMessage);
      } else {
        notifications.show({
          title:
            stage === 'form' ? 'Form Submission Failed' : 'File Upload Failed',
          message: errorMessage,
          color: 'red',
          icon: <IconX size={16} />,
          autoClose: 7000,
        });
      }

      if (onError) {
        onError(errorMessage);
      }
    },
    [entityType, component, onError, onFormError]
  );

  // Reset submission state
  const resetSubmission = useCallback(() => {
    setSubmissionState({
      isSubmitting: false,
      isUploading: false,
      isCompleted: false,
      hasErrors: false,
      submitSuccess: false,
      uploadSuccess: false,
      canClose: true,
    });

    setOverallSuccess(false);

    logger.info('form_submission_reset', {
      message: 'Form submission state reset',
      entityType,
      component,
    });
  }, [entityType, component]);

  // Get current status message for UI (FAMILY: translated)
  const getStatusMessage = useCallback(() => {
    if (submissionState.isSubmitting && !submissionState.isUploading) {
      return {
        title: tr('family:saved.saving', 'Saving Form...'),
        message: tr(
          'family:saved.savingSub',
          'Please wait while your information is being saved.'
        ),
        type: 'loading',
      };
    }

    if (submissionState.isUploading) {
      return {
        title: tr('family:saved.uploading', 'Uploading Files...'),
        message: tr(
          'family:saved.uploadingSub',
          'Your form has been saved, now uploading files...'
        ),
        type: 'loading',
      };
    }

    if (submissionState.isCompleted) {
      if (submissionState.submitSuccess && submissionState.uploadSuccess) {
        return {
          title: tr('family:saved.title', 'Success!'),
          message: tr(
            'family:saved.doneSub',
            'Form and files saved successfully.'
          ),
          type: 'success',
        };
      } else if (
        submissionState.submitSuccess &&
        !submissionState.uploadSuccess
      ) {
        return {
          title: tr('family:saved.partialTitle', 'Partially Complete'),
          message: tr(
            'family:saved.partialSub',
            'Form saved, but some files failed to upload.'
          ),
          type: 'warning',
        };
      } else {
        return {
          title: tr('family:saved.failedTitle', 'Failed'),
          message: tr('family:saved.failedSub', 'Form submission failed.'),
          type: 'error',
        };
      }
    }

    return null;
  }, [submissionState]);

  // Memoized so the object identity is stable across re-renders — consumers
  // (e.g. MedicationFormWrapper's memo comparator) rely on identity equality,
  // and a fresh object per render fed an infinite re-render loop.
  const statusMessage = useMemo(() => getStatusMessage(), [getStatusMessage]);

  return {
    // State
    submissionState,

    // Actions
    startSubmission,
    completeFormSubmission,
    startFileUpload,
    completeFileUpload,
    handleSubmissionFailure,
    resetSubmission,

    // Derived state
    isBlocking: submissionState.isSubmitting || submissionState.isUploading,
    canSubmit: !submissionState.isSubmitting && !submissionState.isUploading,
    statusMessage,

    // State booleans for convenience
    isSubmitting: submissionState.isSubmitting,
    isUploading: submissionState.isUploading,
    isCompleted: submissionState.isCompleted,
    canClose: submissionState.canClose,
  };
};

export default useFormSubmissionWithUploads;

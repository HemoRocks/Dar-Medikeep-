/**
 * FAMILY (G4): drop-in for Mantine's Modal on record "view" dialogs. Wide
 * screens and unfolded foldables get a side pane next to the list; narrower
 * screens get the original dialog unchanged.
 */
import { Modal } from '@mantine/core';
import { DETAIL_PANE_PROPS, useDetailPane } from './detailPane';

export default function DetailModal({ styles, ...props }) {
  const asPane = useDetailPane();
  if (!asPane) return <Modal styles={styles} {...props} />;
  return (
    <Modal
      {...props}
      {...DETAIL_PANE_PROPS}
      // The dialogs cap the body at "100vh - 200px"; the pane scrolls itself.
      styles={
        typeof styles === 'object' ? { ...styles, body: undefined } : undefined
      }
      data-detail-pane="true"
    />
  );
}

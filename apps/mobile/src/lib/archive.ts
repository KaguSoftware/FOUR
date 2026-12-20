import { Alert } from "react-native";

/**
 * Confirm before archiving a dragged lever.
 *
 * A drag is a much easier gesture to perform by accident than opening Settings
 * and tapping "archive", so the confirmation matters more here, not less. The
 * copy is the manager's, verbatim: what someone needs to know is that nothing
 * they already logged is going anywhere.
 *
 * **The confirmation stays a real dialog on both platforms.** It is a
 * question, and Android's own convention for a question that removes
 * something is a dialog too — a snackbar can be missed, and a warning that
 * can be missed is not a warning.
 *
 * The tutorial raises this same dialog over its practice levers, so what it
 * teaches is the dialog people will actually meet.
 */
export function confirmArchive(
  label: string,
  onArchive: () => void,
  onCancel: () => void = () => {},
) {
  Alert.alert(
    `Archive ${label}?`,
    "Every day you already logged with it stays exactly as it is. The button just stops being offered.",
    [
      { text: "Cancel", style: "cancel", onPress: onCancel },
      { text: "Archive", style: "destructive", onPress: onArchive },
    ],
    { cancelable: true, onDismiss: onCancel },
  );
}

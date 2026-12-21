// React Native Web's Alert.alert is a no-op. Use browser dialogs instead,
// so confirmation always resolves and failed operations are visible.
export async function confirmAction(
  title: string,
  message: string,
  confirmLabel: string,
  _destructive = false,
): Promise<boolean> {
  return window.confirm(`${title}\n\n${message}\n\nClick OK to ${confirmLabel.toLowerCase()}.`);
}

export function showMessage(title: string, message: string): void {
  window.alert(`${title}\n\n${message}`);
}

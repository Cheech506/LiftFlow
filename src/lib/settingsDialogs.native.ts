import { Alert } from 'react-native';

export function confirmAction(title: string, message: string, confirmLabel: string, destructive = false) {
  return new Promise<boolean>((resolve) => {
    Alert.alert(title, message, [
      { text: 'Cancel', style: 'cancel', onPress: () => resolve(false) },
      {
        text: confirmLabel,
        style: destructive ? 'destructive' : 'default',
        onPress: () => resolve(true),
      },
    ], { cancelable: true, onDismiss: () => resolve(false) });
  });
}

export function showMessage(title: string, message: string): void {
  Alert.alert(title, message);
}

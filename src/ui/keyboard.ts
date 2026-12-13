import { KeyboardController } from 'react-native-keyboard-controller';

/** Dismiss the keyboard before leaving input for sheets, navigation or permission decisions. */
export const dismissKeyboard = () => KeyboardController.dismiss();

/** Return an onPress callback that dismisses the keyboard before acting. */
export function withKeyboardDismiss<A extends unknown[]>(fn: (...args: A) => void) {
  return (...args: A) => {
    dismissKeyboard();
    fn(...args);
  };
}

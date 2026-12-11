import { KeyboardController } from 'react-native-keyboard-controller';

/** 收起键盘：用于打开弹层、跳转页面、审批权限等会离开输入上下文的操作。 */
export const dismissKeyboard = () => KeyboardController.dismiss();

/** 先收起键盘再执行操作：返回可直接挂到 onPress 的回调。 */
export function withKeyboardDismiss<A extends unknown[]>(fn: (...args: A) => void) {
  return (...args: A) => {
    dismissKeyboard();
    fn(...args);
  };
}

import { useEffect, useRef, useState } from 'react';
import { TextInput, type StyleProp, type TextStyle } from 'react-native';
import { colors } from '@/constants/theme';
import { parseWorkoutNumber } from '@/lib/workoutPlanning';
import { NUMERIC_KEYBOARD_ACCESSORY_ID } from './KeyboardAwareModal';

/** Updates valid values as they are typed, so saving/marking a set complete
 * never depends on a blur event. Preserve decimal drafts and external changes. */
export function WorkoutNumberInput({ value, decimal = false, accessibilityLabel, onCommit, style, maxValue }: {
  value?: number;
  decimal?: boolean;
  maxValue?: number;
  accessibilityLabel: string;
  onCommit: (value: number | undefined) => void;
  style?: StyleProp<TextStyle>;
}) {
  const display = (number: number | undefined) => number === undefined ? '' : String(number);
  const [text, setText] = useState(display(value));
  const lastSent = useRef(value);
  useEffect(() => {
    if (lastSent.current !== value) {
      lastSent.current = value;
      setText(display(value));
    }
  }, [value]);

  const change = (next: string) => {
    const parsed = parseWorkoutNumber(next, decimal);
    setText(next);
    if (parsed.valid && (parsed.value === undefined || maxValue === undefined || parsed.value <= maxValue) && parsed.value !== lastSent.current) {
      lastSent.current = parsed.value;
      onCommit(parsed.value);
    }
  };

  const commit = () => {
    const parsed = parseWorkoutNumber(text, decimal);
    setText(display(parsed.valid && (parsed.value === undefined || maxValue === undefined || parsed.value <= maxValue) ? parsed.value : lastSent.current));
  };

  return <TextInput
    accessibilityLabel={accessibilityLabel}
    value={text}
    onChangeText={change}
    onBlur={commit}
    onSubmitEditing={commit}
    keyboardType={decimal ? 'decimal-pad' : 'number-pad'}
    inputMode={decimal ? 'decimal' : 'numeric'}
    inputAccessoryViewID={NUMERIC_KEYBOARD_ACCESSORY_ID}
    returnKeyType="done"
    selectTextOnFocus
    placeholder="—"
    placeholderTextColor={colors.textMuted}
    style={style}
  />;
}

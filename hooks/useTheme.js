// Returns the app's color palette for the current system light/dark mode.
import { useColorScheme } from 'react-native';
import { Colors } from '../constants/theme';

export function useTheme() {
    const colorScheme = useColorScheme();
    return Colors[colorScheme] ?? Colors.light;
}

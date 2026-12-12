// Root navigator: hides the stack header and sets the status bar style.
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';

export default function RootLayout() {
    return (
        <>
            <Stack screenOptions={{ headerShown: false }} />
            <StatusBar style="auto" />
        </>
    );
}

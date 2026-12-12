// Home screen: plays the bundled white-noise loop while the app is open.
// Background/lock-screen playback is configured in app.json and takes
// effect in built binaries (EAS), not Expo Go.
import { useEffect, useMemo, useState } from 'react';
import { AccessibilityInfo, Animated, Pressable, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { setAudioModeAsync, useAudioPlayer, useAudioPlayerStatus } from 'expo-audio';

import { useTheme } from '../hooks/useTheme';
import { Spacing } from '../constants/theme';
import AppText from '../components/AppText';
import PlayPauseIcon from '../components/PlayPauseIcon';

const whiteNoise = require('../assets/audio/white-noise.wav');

const HomeScreen = () => {
    const theme = useTheme();
    const player = useAudioPlayer(whiteNoise);
    const status = useAudioPlayerStatus(player);

    // Audio failures disable the button instead of failing silently:
    // a rejected audio-mode setup, or the player still loading (tapping
    // Play before `isLoaded` would be a no-op). A player error clears on
    // a successful resume, so an errored player stays tappable for retry.
    const [audioModeFailed, setAudioModeFailed] = useState(false);
    const isDisabled = audioModeFailed || (!status.isLoaded && !status.error);

    useEffect(() => {
        setAudioModeAsync({
            playsInSilentMode: true,
            shouldPlayInBackground: true,
            interruptionMode: 'doNotMix',
        }).catch(() => setAudioModeFailed(true));
    }, []);

    // Halo "breathing" while playing: a slow asymmetric cycle (3s swell,
    // 5s settle), like a breath. Disabled when system reduce-motion is on.
    // The button itself stays still so the tap target and label never move.
    const [breath] = useState(() => new Animated.Value(0));
    const [reduceMotion, setReduceMotion] = useState(false);

    useEffect(() => {
        let cancelled = false;
        AccessibilityInfo.isReduceMotionEnabled().then((enabled) => {
            if (!cancelled) {
                setReduceMotion(enabled);
            }
        });
        return () => {
            cancelled = true;
        };
    }, []);

    useEffect(() => {
        if (!status.playing || reduceMotion) {
            // Ease back to rest instead of snapping when playback stops.
            const reset = Animated.timing(breath, {
                toValue: 0,
                duration: 400,
                useNativeDriver: true,
            });
            reset.start();
            return () => reset.stop();
        }
        const loop = Animated.loop(
            Animated.sequence([
                Animated.timing(breath, { toValue: 1, duration: 3000, useNativeDriver: true }),
                Animated.timing(breath, { toValue: 0, duration: 5000, useNativeDriver: true }),
            ]),
        );
        loop.start();
        return () => loop.stop();
    }, [status.playing, reduceMotion, breath]);

    const haloScale = useMemo(
        () => breath.interpolate({ inputRange: [0, 1], outputRange: [1, 1.08] }),
        [breath],
    );
    const haloOpacity = useMemo(
        () => breath.interpolate({ inputRange: [0, 1], outputRange: [0.1, 0.22] }),
        [breath],
    );

    const togglePlayback = () => {
        if (status.playing) {
            player.pause();
            player.setActiveForLockScreen(false);
        } else {
            // Required on Android for sustained background playback.
            player.setActiveForLockScreen(true, {
                title: 'FocusBlanket',
                artist: 'White Noise',
            });
            // `loop` is a settable property on the native player (expo-audio API);
            // the immutability lint rule bans writes to hook values, so this one
            // line is explicitly exempted.
            // eslint-disable-next-line react-hooks/immutability
            player.loop = true;
            player.play();
        }
    };

    const isPlaying = status.playing;
    // Paused: filled accent button. Playing: surface button with border and
    // accent foreground, so state reads from the control itself.
    const buttonForeground = isPlaying ? theme.accent : theme.onAccent;

    return (
        <SafeAreaView style={{ flex: 1, backgroundColor: theme.background }}>
            <View pointerEvents="none" style={styles.haloContainer}>
                <Animated.View
                    style={[
                        styles.halo,
                        {
                            backgroundColor: theme.accent,
                            opacity: haloOpacity,
                            transform: [{ scale: haloScale }],
                        },
                    ]}
                />
            </View>
            <View style={styles.content}>
                <AppText title>FocusBlanket</AppText>
                <Pressable
                    disabled={isDisabled}
                    accessibilityRole="button"
                    accessibilityLabel={isPlaying ? 'Pause white noise' : 'Play white noise'}
                    accessibilityHint={isPlaying ? 'Pauses playback' : 'Plays looping white noise'}
                    onPress={togglePlayback}
                    style={({ pressed }) => [
                        styles.button,
                        {
                            backgroundColor: isPlaying ? theme.surface : theme.accent,
                            borderColor: isPlaying ? theme.border : 'transparent',
                        },
                        pressed && { opacity: 0.9, transform: [{ scale: 0.97 }] },
                        isDisabled && { opacity: 0.5 },
                    ]}
                >
                    <PlayPauseIcon playing={isPlaying} color={buttonForeground} />
                    <AppText variant="button" style={{ color: buttonForeground }}>
                        {isPlaying ? 'Pause' : 'Play'}
                    </AppText>
                </Pressable>
            </View>
        </SafeAreaView>
    );
};

export default HomeScreen;

const styles = StyleSheet.create({
    haloContainer: {
        position: 'absolute',
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        alignItems: 'center',
        justifyContent: 'center',
        paddingBottom: 64,
    },
    halo: {
        width: 340,
        height: 340,
        borderRadius: 170,
    },
    content: {
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
        gap: Spacing.lg,
        paddingHorizontal: Spacing.xl,
        // Biases the group above the geometric center, where it reads
        // better than dead-center and stays thumb-friendly.
        paddingBottom: 64,
    },
    button: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: Spacing.sm,
        minWidth: 220,
        paddingHorizontal: Spacing.xl,
        paddingVertical: Spacing.lg,
        borderRadius: 999,
        borderWidth: 1,
    },
});

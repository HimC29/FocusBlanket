// Home screen: plays the bundled white-noise loop while the app is open.
// Background/lock-screen playback is configured in app.json and takes
// effect in built binaries (EAS), not Expo Go.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
    // While `playing`, never disable: Android reports `playing` from the
    // intended state during buffering, so a stall can present as
    // playing + not-loaded — disabling then would dim the button and
    // trap the user with no way to pause/retry.
    const [audioModeFailed, setAudioModeFailed] = useState(false);
    const isDisabled = audioModeFailed || (!status.isLoaded && !status.playing && !status.error);

    // User intent ("should be playing") tracked separately from native
    // status. The tap handler owns it; settled native pauses (lock-screen
    // pause, headphone disconnect, permanent focus loss) sync it back
    // down so those are accepted, never fought. Stall/error/finish states
    // keep it up so the recovery below can act.
    // A ref, not state: nothing renders from intent (the label follows
    // native `status.playing`), and refs can be synced from effects
    // without cascading renders.
    const wantPlayingRef = useRef(false);
    const statusRef = useRef(status);
    const prevPlayingRef = useRef(false);
    const lastTimeRef = useRef(-1);
    const lastProgressAtRef = useRef(0);
    const lastRecoverAtRef = useRef(0);
    const attemptsRef = useRef(0);

    useEffect(() => {
        statusRef.current = status;
    });

    // Reload the bundled loop and resume. Used when the native player
    // stalls (position stops advancing while it reports playing), errors,
    // or finishes without looping — all silent-death states the OS layers
    // can enter on their own. Gives up after 3 tries by pausing, which
    // flips the button back to Play for a manual retry.
    const recoverPlayback = useCallback(
        // eslint-disable-next-line react-hooks/immutability -- calling methods on the native player mutates it by design
        (reason) => {
            const now = Date.now();
            if (now - lastRecoverAtRef.current < 3000) {
                return;
            }
            if (attemptsRef.current >= 3) {
                const s = statusRef.current;
                console.warn(
                    `[FocusBlanket] audio recovery gave up (${reason}); pausing. ` +
                        `playing=${s.playing} isLoaded=${s.isLoaded} isBuffering=${s.isBuffering} ` +
                        `error=${s.error} currentTime=${s.currentTime} playbackState=${s.playbackState} ` +
                        `reasonForWaitingToPlay=${s.reasonForWaitingToPlay}`,
                );
                player.pause();
                player.setActiveForLockScreen(false);
                wantPlayingRef.current = false;
                return;
            }
            attemptsRef.current += 1;
            lastRecoverAtRef.current = now;
            lastProgressAtRef.current = now;
            const s = statusRef.current;
            console.warn(
                `[FocusBlanket] audio stall recovery #${attemptsRef.current} (${reason}); reloading loop. ` +
                    `playing=${s.playing} isLoaded=${s.isLoaded} isBuffering=${s.isBuffering} ` +
                    `error=${s.error} currentTime=${s.currentTime} playbackState=${s.playbackState} ` +
                    `reasonForWaitingToPlay=${s.reasonForWaitingToPlay}`,
            );
            // `loop` is a settable property on the native player (expo-audio API);
            // the immutability lint rule bans writes to hook values, so this one
            // line is explicitly exempted.
            // eslint-disable-next-line react-hooks/immutability
            player.loop = true;
            player.setActiveForLockScreen(true, {
                title: 'FocusBlanket',
                artist: 'White Noise',
            });
            player.replace(whiteNoise);
            player.play();
        },
        [player],
    );

    // Sync intent from settled native state, and arm the stall clock on
    // each fresh start (in-app tap or lock-screen play).
    useEffect(() => {
        if (status.playing) {
            if (!prevPlayingRef.current) {
                lastProgressAtRef.current = Date.now();
                attemptsRef.current = 0;
            }
            wantPlayingRef.current = true;
        } else if (!status.isBuffering && !status.error && !status.didJustFinish) {
            wantPlayingRef.current = false;
        }
        prevPlayingRef.current = status.playing;
    }, [status.playing, status.isBuffering, status.error, status.didJustFinish]);

    // Any advance of the playhead proves playback is alive.
    useEffect(() => {
        if (status.playing && status.currentTime !== lastTimeRef.current) {
            lastTimeRef.current = status.currentTime;
            lastProgressAtRef.current = Date.now();
            attemptsRef.current = 0;
        }
    }, [status.currentTime, status.playing]);

    // Finished without looping (loop lost, external playback, ...):
    // restart instead of sitting silent at the end of the 10s file.
    // eslint-disable-next-line react-hooks/immutability -- recovery calls native player methods by design
    useEffect(() => {
        if (status.didJustFinish && wantPlayingRef.current) {
            recoverPlayback('finished without looping');
        }
    }, [status.didJustFinish, recoverPlayback]);

    // Player error while the user wants playback: reload and retry
    // (an error clears on a successful resume).
    // eslint-disable-next-line react-hooks/immutability -- recovery calls native player methods by design
    useEffect(() => {
        if (status.error && wantPlayingRef.current) {
            recoverPlayback(`playback error: ${status.error}`);
        }
    }, [status.error, recoverPlayback]);

    // Watchdog: intent is playing, native reports playing, but the
    // playhead has not moved for 4s — the player is stalled/buffering
    // forever and no further status will unwedge it.
    // eslint-disable-next-line react-hooks/immutability -- recovery calls native player methods by design
    useEffect(() => {
        const id = setInterval(() => {
            if (!wantPlayingRef.current) {
                return;
            }
            const s = statusRef.current;
            if (!s.playing || s.error || s.didJustFinish) {
                return;
            }
            if (Date.now() - lastProgressAtRef.current > 4000) {
                recoverPlayback('playhead not advancing');
            }
        }, 1000);
        return () => clearInterval(id);
    }, [recoverPlayback]);

    useEffect(() => {
        setAudioModeAsync({
            playsInSilentMode: true,
            shouldPlayInBackground: true,
            interruptionMode: 'doNotMix',
        }).catch(() => setAudioModeFailed(true));
    }, []);

    // Loop is a property of the loaded player, not of the Play tap: set it
    // whenever the source is ready so lock-screen/external starts and
    // recovery reloads loop too, instead of ending at 10s.
    useEffect(() => {
        if (status.isLoaded) {
            // eslint-disable-next-line react-hooks/immutability
            player.loop = true;
        }
    }, [status.isLoaded, player]);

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
        if (wantPlayingRef.current) {
            wantPlayingRef.current = false;
            player.pause();
            player.setActiveForLockScreen(false);
        } else {
            wantPlayingRef.current = true;
            attemptsRef.current = 0;
            lastProgressAtRef.current = Date.now();
            // Required on Android for sustained background playback.
            player.setActiveForLockScreen(true, {
                title: 'FocusBlanket',
                artist: 'White Noise',
            });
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

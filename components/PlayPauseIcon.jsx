// Play/pause glyph drawn from Views (no icon dependency):
// a bordered triangle for play, two bars for pause.
import { StyleSheet, View } from 'react-native';

const PlayPauseIcon = ({ playing, color, size = 18 }) => {
    if (playing) {
        return (
            <View style={[styles.pause, { width: size, height: size }]}>
                <View style={[styles.bar, { backgroundColor: color, height: size * 0.78 }]} />
                <View style={[styles.bar, { backgroundColor: color, height: size * 0.78 }]} />
            </View>
        );
    }

    const triangle = size * 0.78;
    return (
        <View style={[styles.play, { width: size, height: size }]}>
            <View
                style={{
                    width: 0,
                    height: 0,
                    marginLeft: size * 0.12,
                    borderTopWidth: triangle / 2,
                    borderBottomWidth: triangle / 2,
                    borderLeftWidth: triangle * 0.85,
                    borderTopColor: 'transparent',
                    borderBottomColor: 'transparent',
                    borderLeftColor: color,
                }}
            />
        </View>
    );
};

const styles = StyleSheet.create({
    play: {
        alignItems: 'center',
        justifyContent: 'center',
    },
    pause: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 4,
    },
    bar: {
        width: 5,
        borderRadius: 2.5,
    },
});

export default PlayPauseIcon;

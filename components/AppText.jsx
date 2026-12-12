// Theme-aware Text wrapper with typography variants (title, subtitle, body, button).
// The legacy `title` boolean prop still maps to the title variant.
import { Text } from 'react-native';

import { useTheme } from '../hooks/useTheme';

const AppText = ({ title, variant, style, ...props }) => {
    const theme = useTheme();

    const variants = {
        title: {
            color: theme.title,
            fontSize: 32,
            fontWeight: '700',
            lineHeight: 40,
            letterSpacing: -0.5,
        },
        subtitle: { color: theme.text, fontSize: 16, lineHeight: 22 },
        body: { color: theme.text, fontSize: 14, lineHeight: 20 },
        button: {
            color: theme.onAccent,
            fontSize: 17,
            fontWeight: '600',
            lineHeight: 22,
            letterSpacing: 0.3,
        },
    };

    const resolvedVariant = variant ?? (title ? 'title' : 'body');

    return (
        <Text
            style={[
                variants[resolvedVariant] ?? variants.body,
                // Caller styles go last so they can override the variant.
                style,
            ]}
            {...props}
        />
    );
};

export default AppText;

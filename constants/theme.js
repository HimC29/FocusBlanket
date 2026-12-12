// Central color palettes and spacing scale shared across the app's themed UI.
// Palettes use semantic tokens (accent, surface, border) so components
// never reference mode-specific values or borrowed template tokens.
export const Colors = {
    dark: {
        text: '#D1D5DB',
        title: '#FFFFFF',
        background: '#121216',
        accent: '#818CF8',
        onAccent: '#FFFFFF',
        surface: '#1C1C22',
        border: '#2A2A32',
    },
    light: {
        text: '#4B5563',
        title: '#111827',
        background: '#F4F4F6',
        accent: '#4F46E5',
        onAccent: '#FFFFFF',
        surface: '#FFFFFF',
        border: '#E5E7EB',
    },
};

export const Spacing = { xs: 4, sm: 8, md: 16, lg: 24, xl: 32, xxl: 48 };

const neutralScale = {
  50: '#fbf8f3',
  100: '#f1ede6',
  200: '#e6e1d8',
  300: '#e6e1d8',
  400: '#6b6660',
  500: '#6b6660',
  600: '#6b6660',
  700: '#29262d',
  800: '#141414',
  900: '#141414'
}

const violetScale = {
  50: '#e9dcff',
  100: '#e9dcff',
  200: '#e9dcff',
  300: '#e9dcff',
  400: '#7c3aed',
  500: '#7c3aed',
  600: '#6d28d9',
  700: '#6d28d9',
  800: '#29262d',
  900: '#141414'
}

const pinkScale = {
  50: '#f7c6ee',
  100: '#f7c6ee',
  200: '#f7c6ee',
  300: '#f7c6ee',
  400: '#f5b4e8',
  500: '#f5b4e8',
  600: '#7c3aed',
  700: '#6d28d9',
  800: '#29262d',
  900: '#141414'
}

const limeScale = {
  50: '#f1fae8',
  100: '#f1fae8',
  200: '#d6fb8c',
  300: '#d6fb8c',
  400: '#d6fb8c',
  500: '#c6ee79',
  600: '#345520',
  700: '#345520',
  800: '#29262d',
  900: '#141414'
}

const errorScale = {
  50: '#fff3ef',
  100: '#fff3ef',
  200: '#fff3ef',
  300: '#fff3ef',
  400: '#93261c',
  500: '#93261c',
  600: '#93261c',
  700: '#93261c',
  800: '#29262d',
  900: '#141414'
}

export default {
  content: ['./index.html', './src/**/*.{js,jsx,ts,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['Bricolage Grotesque', 'system-ui', '-apple-system', 'Segoe UI', 'Roboto', 'Arial', 'sans-serif'],
        display: ['Bricolage Grotesque', 'system-ui', 'sans-serif']
      },
      colors: {
        black: '#141414',
        white: '#ffffff',
        surface: '#ffffff',
        cream: '#fbf8f3',
        soft: '#f1ede6',
        ink: '#141414',
        line: '#141414',
        rule: '#e6e1d8',
        gray: neutralScale,
        slate: neutralScale,
        zinc: neutralScale,
        neutral: neutralScale,
        stone: neutralScale,
        violet: { DEFAULT: '#7c3aed', ...violetScale },
        purple: violetScale,
        indigo: violetScale,
        blue: violetScale,
        sky: violetScale,
        cyan: violetScale,
        lilac: '#e9dcff',
        lime: { DEFAULT: '#d6fb8c', ...limeScale },
        'lime-hover': '#c6ee79',
        green: { DEFAULT: '#345520', ...limeScale },
        emerald: limeScale,
        teal: limeScale,
        pink: { DEFAULT: '#f7c6ee', ...pinkScale },
        fuchsia: pinkScale,
        rose: { ...errorScale, 50: '#f7c6ee', 100: '#f7c6ee' },
        red: errorScale,
        yellow: { ...limeScale, 50: '#fff8dc', 100: '#d6fb8c', 700: '#8a5a00', 800: '#8a5a00' },
        amber: { ...limeScale, 50: '#fff8dc', 100: '#fff8dc', 700: '#8a5a00', 800: '#8a5a00' },
        orange: { ...pinkScale, 500: '#7c3aed', 600: '#6d28d9', 700: '#29262d' },
        text: { primary: '#141414', secondary: '#6b6660' },
        status: { green: '#345520', amber: '#8a5a00', red: '#93261c' }
      },
      boxShadow: {
        sm: '0 1px 4px rgba(20, 20, 20, 0.05)',
        DEFAULT: '0 4px 16px rgba(20, 20, 20, 0.06)',
        md: '0 4px 16px rgba(20, 20, 20, 0.06)',
        lg: '0 6px 20px rgba(20, 20, 20, 0.08)',
        xl: '0 10px 26px rgba(20, 20, 20, 0.1)',
        '2xl': '0 14px 34px rgba(20, 20, 20, 0.12)',
        card: '0 4px 16px rgba(20, 20, 20, 0.06)'
      },
      borderRadius: { xl: '24px' }
    }
  }
}

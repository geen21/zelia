export default {
  content: ['./index.html', './src/**/*.{js,jsx,ts,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['Nunito', 'system-ui', '-apple-system', 'Segoe UI', 'Roboto', 'Arial', 'sans-serif'],
        display: ['Bricolage Grotesque', 'system-ui', 'sans-serif']
      },
      colors: {
        surface: '#ffffff',
        cream: '#fbf8f3',
        ink: '#141414',
        line: '#e6e1d8',
        violet: '#7c3aed',
        lilac: '#e9dcff',
        lime: '#d6fb8c',
        pink: '#f7c6ee',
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

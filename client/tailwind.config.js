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
      boxShadow: { card: '4px 4px 0 #141414' },
      borderRadius: { xl: '24px' }
    }
  }
}

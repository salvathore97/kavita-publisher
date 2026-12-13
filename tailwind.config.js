/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        surface: {
          950: '#0a0c10',
          900: '#11141b',
          850: '#171b24',
          800: '#1e2330',
          700: '#2a3142',
        },
        accent: {
          500: '#4ac694',
          600: '#38a87b',
        },
      },
    },
  },
  plugins: [],
};

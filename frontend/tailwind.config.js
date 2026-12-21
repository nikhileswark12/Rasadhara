/** @type {import('tailwindcss').Config} */
export default {
  darkMode: "class",
  content: ["./index.html", "./src/**/*.{js,ts,jsx,tsx}"],
  theme: {
    extend: {
      fontFamily: {
        sans: ['"Plus Jakarta Sans"', "system-ui", "-apple-system", "sans-serif"],
      },
      colors: {
        swiggy: {
          orange: "#FC8019",
          hover: "#E56D0A",
          tint: "#FFF3E8",
          green: "#1BA672",
          slate: "#282C3F",
          canvas: "#F2F3F7",
        },
      },
    },
  },
  plugins: [],
};

/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{js,ts,jsx,tsx}"],
  theme: {
    extend: {
      colors: {
        cream: {
          DEFAULT: "#f6f2ea",
          soft: "#fdfbf7",
          deep: "#ebe4d6",
        },
        forest: {
          DEFAULT: "#1d3629",
          dark: "#14261d",
          soft: "#2c4c3b",
          tint: "#e6ece7",
        },
        brass: {
          DEFAULT: "#9f7c3c",
          dark: "#7e612b",
          soft: "#f3ebd9",
        },
        ink: {
          DEFAULT: "#1f1b16",
          secondary: "#544c42",
          muted: "#70675b",
        },
        danger: {
          DEFAULT: "#842d24",
          soft: "#f4e4e2",
        },
      },
      fontFamily: {
        serif: ['"Newsreader"', "Georgia", "serif"],
        sans: ['"Instrument Sans"', "system-ui", "-apple-system", "sans-serif"],
        mono: ['"IBM Plex Mono"', "ui-monospace", "SFMono-Regular", "monospace"],
      },
      borderColor: {
        hairline: "rgba(31, 27, 22, 0.10)",
        "hairline-strong": "rgba(31, 27, 22, 0.18)",
        "hairline-light": "rgba(253, 251, 247, 0.16)",
      },
      transitionTimingFunction: {
        hotel: "cubic-bezier(0.22, 1, 0.36, 1)",
      },
    },
  },
  plugins: [],
};

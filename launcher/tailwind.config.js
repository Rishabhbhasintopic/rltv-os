/** @type {import("tailwindcss").Config} */
export default {
  content: ["./index.html", "./src/**/*.{js,ts,jsx,tsx}"],
  theme: {
    extend: {
      colors: {
        rltv: {
          bg: "#050811",
          surface: "#0d1323",
          card: "#141c32",
          accent: "#38bdf8",
          indigo: "#6366f1",
          purple: "#a855f7"
        }
      },
      boxShadow: {
        "tv-focus": "0 0 0 4px #38bdf8, 0 0 32px rgba(56, 189, 248, 0.55)",
        "tv-card": "0 20px 40px -15px rgba(0, 0, 0, 0.75)"
      }
    }
  },
  plugins: []
};

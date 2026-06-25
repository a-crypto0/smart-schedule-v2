/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ["./src/**/*.{js,ts,jsx,tsx,mdx}"],
  theme: {
    extend: {
      colors: {
        border: "hsl(var(--border))",
        input: "hsl(var(--input))",
        ring: "hsl(var(--ring))",
        background: "hsl(var(--background))",
        foreground: "hsl(var(--foreground))",
        primary: {
          DEFAULT: "hsl(var(--primary))",
          foreground: "hsl(var(--primary-foreground))",
        },
        secondary: {
          DEFAULT: "hsl(var(--secondary))",
          foreground: "hsl(var(--secondary-foreground))",
        },
        destructive: {
          DEFAULT: "hsl(var(--destructive))",
          foreground: "hsl(var(--destructive-foreground))",
        },
        muted: {
          DEFAULT: "hsl(var(--muted))",
          foreground: "hsl(var(--muted-foreground))",
        },
        accent: {
          DEFAULT: "hsl(var(--accent))",
          foreground: "hsl(var(--accent-foreground))",
        },
        popover: {
          DEFAULT: "hsl(var(--popover))",
          foreground: "hsl(var(--popover-foreground))",
        },
        card: {
          DEFAULT: "hsl(var(--card))",
          foreground: "hsl(var(--card-foreground))",
        },
      },
      borderRadius: {
        lg: "var(--radius)",
        md: "calc(var(--radius) - 2px)",
        sm: "calc(var(--radius) - 4px)",
      },
      fontFamily: {
        // 한글 본문은 Pretendard, 영문/숫자 강조는 Quicksand (한글 글리프 없음 → Pretendard 폴백)
        sans: [
          "Pretendard",
          "Pretendard Variable",
          "system-ui",
          "-apple-system",
          "Apple SD Gothic Neo",
          "Noto Sans KR",
          "sans-serif",
        ],
        display: ["Quicksand", "Pretendard", "system-ui", "sans-serif"],
      },
      boxShadow: {
        glass: "0 8px 32px 0 rgba(31, 38, 135, 0.08)",
        "glass-sm": "0 4px 16px 0 rgba(31, 38, 135, 0.05)",
        neumorphic:
          "4px 4px 10px rgba(99, 102, 241, 0.08), -4px -4px 10px rgba(255, 255, 255, 0.9)",
        "neumorphic-inset":
          "inset 3px 3px 7px rgba(99, 102, 241, 0.1), inset -3px -3px 7px rgba(255, 255, 255, 0.9)",
        "primary-glow": "0 4px 14px 0 rgba(99, 102, 241, 0.4)",
      },
    },
  },
  plugins: [],
};

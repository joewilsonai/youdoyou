import type { Metadata } from "next";
import { Inter, JetBrains_Mono, Plus_Jakarta_Sans } from "next/font/google";
import "./globals.css";

const plusJakarta = Plus_Jakarta_Sans({
  variable: "--font-display",
  subsets: ["latin"],
  weight: ["500", "600", "700", "800"],
});

const inter = Inter({
  variable: "--font-sans",
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
});

const jetbrainsMono = JetBrains_Mono({
  variable: "--font-mono",
  subsets: ["latin"],
  weight: ["400", "500", "600"],
});

export const metadata: Metadata = {
  title: "YouDoYou — Filter Harder. Tailor Honestly. You Press Submit.",
  description:
    "Independent open-source hosted career studio based on MIT-licensed career-ops. Score jobs 1-5 honestly, tailor resumes with zero fabricated skills, export ATS-safe PDFs, and always press submit yourself.",
  openGraph: {
    title: "YouDoYou — Not an Auto-Apply Bot.",
    description:
      "Score jobs 1-5 honestly against your Master Resume, inspect side-by-side zero-fabrication diffs, prep STAR interviews, and press submit yourself.",
    type: "website",
  },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${plusJakarta.variable} ${inter.variable} ${jetbrainsMono.variable} h-full antialiased`}
    >
      <body className="min-h-full bg-[#F7F8FA] text-[#0F172A] font-sans selection:bg-[#1D4ED8]/15 selection:text-[#1D4ED8]">
        {children}
      </body>
    </html>
  );
}

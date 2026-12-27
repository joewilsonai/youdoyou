import { siteOrigin } from "@/lib/site-origin";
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

const title="YouDoYou | From job posting to application";
const description="Tailor a résumé from your real work. Try the Chrome extension walkthrough to see how to save LinkedIn jobs and review application fields before you submit.";
export const metadata: Metadata = {
  metadataBase:new URL(siteOrigin()),
  title,description,
  openGraph:{title,description,type:"website",siteName:"YouDoYou"},
  twitter:{card:"summary_large_image",title,description},
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html
      lang="en"
      data-theme="obsidian"
      className={`${plusJakarta.variable} ${inter.variable} ${jetbrainsMono.variable} h-full antialiased`}
    >
      <body className="min-h-full font-sans">
        {children}
      </body>
    </html>
  );
}

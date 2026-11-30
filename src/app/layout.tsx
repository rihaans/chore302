import type { Metadata, Viewport } from "next";
import { Bricolage_Grotesque, Instrument_Sans } from "next/font/google";
import { getTheme } from "@/lib/theme";
import "./globals.css";

const display = Bricolage_Grotesque({ subsets: ["latin"], variable: "--font-display" });
const body = Instrument_Sans({ subsets: ["latin"], variable: "--font-body" });

const LIGHT_BG = "#F2F1ED";
const DARK_BG = "#121211";

export const metadata: Metadata = {
  title: "chorbros",
  description: "Who does which chore, and when.",
  appleWebApp: { capable: true, title: "chorbros", statusBarStyle: "default" },
};

export async function generateViewport(): Promise<Viewport> {
  const theme = await getTheme();
  return {
    themeColor:
      theme === "dark"
        ? DARK_BG
        : theme === "light"
          ? LIGHT_BG
          : [
              { media: "(prefers-color-scheme: light)", color: LIGHT_BG },
              { media: "(prefers-color-scheme: dark)", color: DARK_BG },
            ],
    width: "device-width",
    initialScale: 1,
    viewportFit: "cover",
  };
}

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const theme = await getTheme();
  return (
    <html
      lang="en"
      className={`${display.variable} ${body.variable}`}
      data-theme={theme === "system" ? undefined : theme}
    >
      <body>{children}</body>
    </html>
  );
}

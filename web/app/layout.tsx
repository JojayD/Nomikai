import type { Metadata, Viewport } from "next";
import { Archivo } from "next/font/google";
import "./globals.css";
import Providers from "./providers";
import DesktopNav from "./desktop-nav";

const archivo = Archivo({
  variable: "--font-archivo",
  subsets: ["latin"],
  weight: ["400", "600", "800"],
});

export const metadata: Metadata = {
  title: "Nomikai",
  description: "Log what you drank, where, and when.",
};

// Matches --color-bg so the phone's status bar blends into the app.
export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f3f2f2" },
    { media: "(prefers-color-scheme: dark)", color: "#171514" },
  ],
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${archivo.variable} h-full antialiased`}>
      <body className="min-h-full">
        <Providers>
          <div className="app-shell mx-auto flex min-h-dvh w-full max-w-[430px] flex-col">
            <DesktopNav />
            {children}
          </div>
        </Providers>
      </body>
    </html>
  );
}

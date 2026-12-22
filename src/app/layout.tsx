import type { Metadata } from "next";
import { Cairo, Google_Sans } from "next/font/google";
import "./globals.css";
import { I18nProvider } from "@/lib/i18n";
import { THEME_INIT_SCRIPT } from "@/lib/theme";

// Texte latin ; Cairo prend le relais pour l'arabe (absent de Google Sans)
const googleSans = Google_Sans({
  variable: "--font-google-sans",
  subsets: ["latin"],
  display: "swap",
  adjustFontFallback: false,
});

const cairo = Cairo({
  variable: "--font-cairo",
  subsets: ["latin", "arabic"],
  display: "swap",
});

// Chrome n'envoie cet évènement qu'une fois, parfois avant React : gardé pour InstallButton.
const INSTALL_PROMPT_SCRIPT = `addEventListener("beforeinstallprompt",function(e){e.preventDefault();window.installPrompt=e})`;

export const metadata: Metadata = {
  title: "Maakoulatcom",
  description: "Suivi des ventes, fournisseurs et charges",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="fr" dir="ltr" className={`${googleSans.variable} ${cairo.variable} h-full antialiased`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
        <script dangerouslySetInnerHTML={{ __html: INSTALL_PROMPT_SCRIPT }} />
      </head>
      <body className="min-h-full">
        <I18nProvider>{children}</I18nProvider>
      </body>
    </html>
  );
}

import type { Metadata } from "next";
import Link from "next/link";
import "@fontsource/federo/400.css";
import "@fontsource/glacial-indifference/400.css";
import "@fontsource/glacial-indifference/700.css";
import { Logo } from "@/components/Logo";
import { ThemeSwitch } from "@/components/ThemeSwitch";
import { startupScript } from "@/lib/startup-script";
import "./tokens.css";
import "./globals.css";
import styles from "./layout.module.css";

export const metadata: Metadata = {
  title: { default: "Zoroarks", template: "%s | Zoroarks" },
  description: "Convert and organize PDFs, Office documents and photos on your own computer.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    // The startup script sets attributes on <html> before React starts.
    <html lang="en" data-theme="light" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: startupScript }} />
      </head>
      <body>
        <div className="app">
          <a className={styles.skip} href="#main">
            Skip to content
          </a>
          <header className={styles.header}>
            <Link href="/" className={styles.brand}>
              <Logo />
              Zoroarks
            </Link>
            <ThemeSwitch />
          </header>
          <main id="main" className={styles.main}>
            {children}
          </main>
        </div>
        <div className="device-message">
          <Logo size={56} />
          <h1>Zoroarks</h1>
          <p>Zoroarks works on computers only.</p>
        </div>
      </body>
    </html>
  );
}

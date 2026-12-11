import type { Metadata, Viewport } from "next";
import { Analytics } from "@vercel/analytics/react";
import "katex/dist/katex.min.css";
import "./globals.css";
import PwaClient from "@/components/PwaClient";

export const metadata: Metadata = {
  title: "Kakasha - Mathematical Intelligence Workspace",
  description:
    "Solve, learn, verify, explore, prove and test mathematics with checked derivations.",
  manifest: "/manifest.webmanifest",
  icons: {
    icon: "/icon.svg",
    apple: "/icon.svg",
  },
};

export const viewport: Viewport = {
  themeColor: "#0e5a87",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        {children}
        <Analytics />
        <PwaClient />
      </body>
    </html>
  );
}

import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = { title: "Workforce", description: "Persistent virtual employees on your own OpenClaw Gateway" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen font-sans text-[15px] antialiased">{children}</body>
    </html>
  );
}

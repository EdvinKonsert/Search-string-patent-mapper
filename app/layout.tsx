import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Patent Search Mapper",
  description:
    "Chat with Claude to map company patent portfolios across technology areas using Lens.org",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body className="bg-slate-50 text-slate-900 antialiased">{children}</body>
    </html>
  );
}

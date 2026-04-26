import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Digital Care Booking",
  description: "Booking dashboard for appointments and scheduling rules"
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}

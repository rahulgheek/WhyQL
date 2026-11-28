import type { Metadata } from "next";
import { Inter, Manrope, JetBrains_Mono } from "next/font/google";
import "./globals.css";
import ApolloClientProvider from "./apollo-provider";
import SiteHeader from "./nav/SiteHeader";

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
});

const manrope = Manrope({
  subsets: ["latin"],
  weight: ["500", "600", "700", "800"],
  variable: "--font-display",
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin"],
  variable: "--font-jetbrains-mono",
});

export const metadata: Metadata = {
  title: "WhyQL — Ask your data why",
  description:
    "Plain-English questions become validated, read-only SQL — with the chart, the query, and a narrative grounded in the rows that answered it.",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html
      lang="en"
      className={`${inter.variable} ${manrope.variable} ${jetbrainsMono.variable}`}
    >
      <body className={inter.className}>
        <SiteHeader />
        <ApolloClientProvider>{children}</ApolloClientProvider>
      </body>
    </html>
  );
}

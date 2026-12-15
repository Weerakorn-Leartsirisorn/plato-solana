import type { Metadata } from "next";
import { Alegreya } from "next/font/google";
import { Providers } from "./providers";
import "./plato.css";

const alegreya = Alegreya({
  weight: ["400", "700", "800"],
  style: ["normal", "italic"],
  subsets: ["latin"],
  display: "swap",
  variable: "--font-alegreya",
});

export const metadata: Metadata = {
  title: "Plato",
  description: "See the tokens in a Solana wallet, then what they can actually be sold for.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${alegreya.variable} ${alegreya.className} h-full antialiased`}
    >
      <body className={alegreya.className}>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}

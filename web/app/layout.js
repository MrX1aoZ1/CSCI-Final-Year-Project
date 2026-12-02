import { InstanceProvider } from "../components/InstanceProvider";
import { Nav } from "../components/Nav";
import "./globals.css";

export const metadata = {
  title: "Fair division: MNW and round-robin",
  description: "Give more people something they value, then maximize the product of their utilities, plus a walkthrough of round-robin.",
};

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body>
        <InstanceProvider>
          <main>
            <Nav />
            {children}
          </main>
        </InstanceProvider>
      </body>
    </html>
  );
}

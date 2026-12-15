import RootLayout from "../../components/layout/RootLayout";

export default function MainLayout({ children }: { children: React.ReactNode }) {
  return <RootLayout>{children}</RootLayout>;
}

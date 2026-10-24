import { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Log In',
  description: 'Log into your WildlifeData account to manage camera trap surveys, review ML detections, and collaborate with your research team.',
  robots: {
    index: false, // Prevent indexation of auth forms
    follow: true,
  },
};

export default function LoginLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}

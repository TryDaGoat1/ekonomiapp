import { LoginForm } from "./LoginForm";

export const metadata = { title: "Logga in" };

export default function LoginPage() {
  return (
    <main className="flex min-h-dvh items-center justify-center px-4">
      <div className="w-full max-w-sm">
        <h1 className="text-lg font-semibold tracking-tight">Ekonomi</h1>
        <p className="mt-1 text-sm text-ink-2">Privat app. Inloggning endast för inbjudna.</p>
        <div className="mt-8 rounded-md border border-line bg-surface p-5">
          <LoginForm />
        </div>
      </div>
    </main>
  );
}

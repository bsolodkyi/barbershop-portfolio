import { PublicPageLink } from "../../../components/layout/public-page-link";
import { redirect } from "next/navigation";
import { getStaffAccess } from "../../../features/admin/access";
import { bookingId } from "../../../features/booking/id";
import { LoginForm } from "./login-form";

export const metadata = { title: "Вхід в адмінку" };
export const dynamic = "force-dynamic";

export default async function AdminLoginPage({
  searchParams,
}: PageProps<"/admin/login">) {
  const query = await searchParams;
  const appointment = bookingId.safeParse(query.appointment);
  if (await getStaffAccess()) {
    redirect(
      appointment.success
        ? `/admin/appointments/${appointment.data}`
        : "/admin",
    );
  }

  return (
    <main className="w-full max-w-md min-w-0 space-y-6 px-5 py-10">
      <PublicPageLink
        className="inline-flex min-h-11 items-center underline"
        href="/"
      >
        На головну
      </PublicPageLink>
      <h1 className="text-3xl font-bold">Вхід в адмінку</h1>
      {query.password === "changed" && (
        <p role="status">Пароль змінено. Увійди з новим паролем.</p>
      )}
      <LoginForm appointment={appointment.data} />
    </main>
  );
}

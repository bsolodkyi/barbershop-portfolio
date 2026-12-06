import Link from "next/link";
import { notFound } from "next/navigation";
import { requireAdmin } from "../../../../../../features/admin/access";
import { AdminForm } from "../../../../../../features/admin/form";
import {
  revokeBarberAccess,
  saveBarberAccess,
} from "../../../../../../features/admin/staff-credential-actions";
import {
  staffEmail,
  staffPasswordMaxLength,
  staffPasswordMinLength,
} from "../../../../../../features/admin/staff-credentials";
import {
  adminCheckbox,
  adminField,
} from "../../../../../../features/admin/styles";
import { bookingId } from "../../../../../../features/booking/availability";
import { bookingDatabase } from "../../../../../../features/booking/database";

export const metadata = { title: "Доступ майстра" };

export default async function BarberAccessPage({
  params,
  searchParams,
}: PageProps<"/admin/barbers/[id]/access">) {
  const actor = await requireAdmin();
  const id = bookingId.safeParse((await params).id);
  if (!id.success) notFound();
  const barber = await bookingDatabase().barber.findUnique({
    where: { id: id.data },
    select: {
      id: true,
      name: true,
      email: true,
      staffUser: {
        select: { id: true, email: true, role: true, accessEnabled: true },
      },
    },
  });
  if (!barber) notFound();
  const account = barber.staffUser;
  const accessEmail = staffEmail.safeParse(barber.email ?? account?.email).data;
  const ownAccount = account?.id === actor.userId;
  const { access } = await searchParams;
  const notice =
    access === "revoked" && account?.accessEnabled === false
      ? "Доступ вимкнено. Активні сесії завершено."
      : access === "saved" && account?.accessEnabled
        ? "Доступ збережено. Можна увійти за поштою та новим паролем."
        : null;

  return (
    <main className="max-w-2xl space-y-4 wrap-anywhere">
      <Link
        className="inline-flex min-h-11 items-center underline"
        href="/admin/barbers"
      >
        Усі майстри
      </Link>
      <h1 className="text-3xl font-bold">Доступ майстра · {barber.name}</h1>
      {notice && (
        <p role="status" className="text-emerald-200">
          {notice}
        </p>
      )}
      <section className="admin-panel space-y-3 p-4">
        <dl className="grid gap-2">
          <div>
            <dt className="font-semibold">Пошта для входу</dt>
            <dd>
              {account?.email ?? accessEmail ?? "Заповни пошту у профілі"}
            </dd>
          </div>
          <div>
            <dt className="font-semibold">Роль</dt>
            <dd>{account?.role === "BARBER" ? "Майстер" : "Адміністратор"}</dd>
          </div>
          <div>
            <dt className="font-semibold">Доступ</dt>
            <dd>
              {!account
                ? "Акаунт ще не створено"
                : account.accessEnabled
                  ? "Увімкнено"
                  : "Вимкнено"}
            </dd>
          </div>
        </dl>
        {ownAccount ? (
          <Link
            className="inline-flex min-h-11 items-center underline"
            href="/admin/password"
          >
            Змінити мій пароль
          </Link>
        ) : accessEmail ? (
          <>
            {account && account.email !== accessEmail && (
              <p>
                Після збереження нового пароля поштою для входу стане{" "}
                {accessEmail}.
              </p>
            )}
            <AdminForm
              action={saveBarberAccess.bind(null, barber.id, accessEmail)}
              noValidate
              submit={
                !account
                  ? "Створити доступ"
                  : account.accessEnabled
                    ? "Оновити пароль"
                    : "Відновити доступ"
              }
            >
              <label className="grid gap-1">
                {account ? "Новий пароль" : "Початковий пароль"}
                <input
                  className={adminField}
                  type="password"
                  name="password"
                  autoComplete="new-password"
                  minLength={staffPasswordMinLength}
                  maxLength={staffPasswordMaxLength}
                  aria-describedby="staff-password-hint"
                  required
                />
              </label>
              <p id="staff-password-hint" className="text-sm">
                Щонайменше {staffPasswordMinLength} символів. Передай пароль
                майстру приватно.
              </p>
            </AdminForm>
          </>
        ) : (
          <p>
            Збережи дійсну електронну пошту в профілі майстра, щоб задати
            пароль.
          </p>
        )}
      </section>
      {!ownAccount && account?.accessEnabled && (
        <section className="admin-panel space-y-3 p-4">
          <h2 className="text-xl font-semibold">Відкликання доступу</h2>
          <p>Вимкнення завершує активні сесії цього акаунта.</p>
          <AdminForm
            action={revokeBarberAccess.bind(null, barber.id)}
            submit="Вимкнути доступ"
          >
            <label className="flex min-h-11 items-center gap-3">
              <input
                className={adminCheckbox}
                type="checkbox"
                name="confirm"
                required
              />
              Підтверджую вимкнення доступу до адмінки
            </label>
          </AdminForm>
        </section>
      )}
    </main>
  );
}

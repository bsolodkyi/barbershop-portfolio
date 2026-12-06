import { CabinetSelect } from "../../../../components/ui/cabinet-select";
import Link from "next/link";
import type { Barber } from "../../../../generated/booking/client";
import { requireAdmin } from "../../../../features/admin/access";
import { saveBarber } from "../../../../features/admin/catalog-actions";
import { AdminForm } from "../../../../features/admin/form";
import { adminCheckbox, adminField } from "../../../../features/admin/styles";
import { bookingDatabase } from "../../../../features/booking/database";

export const metadata = { title: "Майстри" };

type LocationOption = { id: number; name: string };
function BarberFields({
  barber,
  locations,
}: {
  barber?: Barber & { location: { name: string } };
  locations: LocationOption[];
}) {
  return (
    <AdminForm
      action={saveBarber.bind(null, barber?.id ?? null)}
      submit={barber ? "Зберегти майстра" : "Додати майстра"}
    >
      <label className="grid gap-1">
        Ім’я
        <input
          className={adminField}
          name="name"
          defaultValue={barber?.name}
          required
          minLength={2}
          maxLength={100}
        />
      </label>
      <label className="grid gap-1">
        Електронна пошта (необов’язково)
        <input
          className={adminField}
          type="email"
          name="email"
          defaultValue={barber?.email ?? ""}
          maxLength={254}
        />
      </label>
      <label className="grid gap-1">
        Про майстра
        <textarea
          className={adminField}
          name="bio"
          defaultValue={barber?.bio ?? ""}
          maxLength={1500}
        />
      </label>
      {barber ? (
        <p>Локація {barber.location.name}</p>
      ) : (
        <CabinetSelect
          label="Локація"
          name="locationId"
          defaultValue={String(locations[0]?.id ?? "")}
          options={locations.map(({ id, name }) => ({
            value: String(id),
            label: name,
          }))}
        />
      )}
      <label className="flex min-h-11 items-center gap-2">
        <input
          className={adminCheckbox}
          type="checkbox"
          name="active"
          defaultChecked={barber?.active ?? true}
        />
        Доступний для запису
      </label>
    </AdminForm>
  );
}

export default async function BarbersPage() {
  await requireAdmin();
  const db = bookingDatabase();
  const [barbers, locations] = await Promise.all([
    db.barber.findMany({
      orderBy: [{ name: "asc" }, { id: "asc" }],
      include: { location: { select: { name: true } } },
    }),
    db.location.findMany({
      where: { active: true },
      select: { id: true, name: true },
      orderBy: { name: "asc" },
    }),
  ]);
  return (
    <main className="max-w-3xl space-y-4">
      <h1 className="text-3xl font-bold">Майстри</h1>
      <div className="grid min-w-0 gap-3">
        {locations.length > 0 ? (
          <details className="admin-panel p-4">
            <summary className="min-h-11 cursor-pointer py-2">
              Новий майстер
            </summary>
            <BarberFields locations={locations} />
          </details>
        ) : (
          <p>Для створення майстра потрібна активна локація.</p>
        )}
        {barbers.map((barber) => (
          <details key={barber.id} className="admin-panel p-4 wrap-anywhere">
            <summary className="min-h-11 cursor-pointer py-2">
              {barber.name}
              {!barber.active && " · Неактивний"}
            </summary>
            <BarberFields barber={barber} locations={locations} />
            <div className="mt-3 flex flex-wrap gap-x-5">
              <Link
                className="inline-flex min-h-11 items-center underline"
                href={`/admin/barbers/${barber.id}/access`}
              >
                Доступ до адмінки
              </Link>
              <Link
                className="inline-flex min-h-11 items-center underline"
                href={`/admin/barbers/${barber.id}/photo`}
              >
                Фото профілю
              </Link>
              <Link
                className="inline-flex min-h-11 items-center underline"
                href={`/admin/barbers/${barber.id}/durations`}
              >
                Налаштувати послуги
              </Link>
            </div>
          </details>
        ))}
      </div>
    </main>
  );
}

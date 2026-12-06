CREATE TYPE "BookingEmailRecipient" AS ENUM ('CUSTOMER', 'BARBER');

CREATE TABLE "booking_emails" (
    "id" UUID PRIMARY KEY,
    "appointment_id" INTEGER NOT NULL,
    "recipient" "BookingEmailRecipient" NOT NULL,
    "barber_id" INTEGER NOT NULL,
    "starts_at" TIMESTAMPTZ(3) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "next_attempt_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "booking_emails_appointment_id_fkey"
        FOREIGN KEY ("appointment_id") REFERENCES "appointments"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "booking_emails_appointment_recipient_key" ON "booking_emails" ("appointment_id", "recipient");
CREATE INDEX "booking_emails_next_attempt_idx" ON "booking_emails" ("next_attempt_at");

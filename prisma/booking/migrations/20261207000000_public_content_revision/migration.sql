BEGIN;

CREATE TABLE "public_content_revision" (
    "id" INTEGER NOT NULL,
    "revision" BIGINT NOT NULL DEFAULT 0,
    CONSTRAINT "public_content_revision_pkey" PRIMARY KEY ("id")
);

INSERT INTO "public_content_revision" ("id") VALUES (1);

CREATE FUNCTION bump_public_content_revision() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    UPDATE "public_content_revision" SET "revision" = "revision" + 1 WHERE "id" = 1;
    RETURN NULL;
END;
$$;

DO $$
DECLARE
    public_table text;
BEGIN
    FOREACH public_table IN ARRAY ARRAY[
        'locations', 'barbers', 'services', 'barber_service_durations',
        'barber_service_exclusions', 'barber_photos', 'gallery_photos',
        'public_contacts', 'reviews'
    ] LOOP
        EXECUTE format(
            'CREATE TRIGGER public_content_changed AFTER INSERT OR UPDATE OR DELETE OR TRUNCATE ON %I FOR EACH STATEMENT EXECUTE FUNCTION bump_public_content_revision()',
            public_table
        );
    END LOOP;
END;
$$;

COMMIT;

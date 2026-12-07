BEGIN;

CREATE TABLE "gallery_photo_thumbnails" (
    "photo_id" INTEGER NOT NULL,
    "width" INTEGER NOT NULL,
    "bytes" BYTEA NOT NULL,
    CONSTRAINT "gallery_photo_thumbnails_pkey" PRIMARY KEY ("photo_id", "width"),
    CONSTRAINT "gallery_photo_thumbnails_photo_id_fkey" FOREIGN KEY ("photo_id")
        REFERENCES "gallery_photos" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE "barber_photo_thumbnails" (
    "barber_id" INTEGER NOT NULL,
    "width" INTEGER NOT NULL,
    "source_at" TIMESTAMPTZ(3) NOT NULL,
    "bytes" BYTEA NOT NULL,
    CONSTRAINT "barber_photo_thumbnails_pkey" PRIMARY KEY ("barber_id", "width"),
    CONSTRAINT "barber_photo_thumbnails_barber_id_fkey" FOREIGN KEY ("barber_id")
        REFERENCES "barber_photos" ("barber_id") ON DELETE CASCADE ON UPDATE CASCADE
);

COMMIT;

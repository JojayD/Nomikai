CREATE TABLE "bars" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"city" text,
	"state" text NOT NULL,
	"address" text,
	"lat" double precision NOT NULL,
	"lon" double precision NOT NULL,
	"aliases" text[] DEFAULT '{}' NOT NULL
);
--> statement-breakpoint
ALTER TABLE "bars" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE INDEX "bars_lat_lon_idx" ON "bars" USING btree ("lat","lon");
--> statement-breakpoint
-- API-only table: nothing for PostgREST to read or write.
revoke all on public.bars from anon, authenticated;

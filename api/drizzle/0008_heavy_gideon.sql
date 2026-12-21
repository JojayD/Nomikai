CREATE TABLE "night_out_members" (
	"night_out_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"status" text DEFAULT 'invited' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "night_out_members_pkey" PRIMARY KEY("night_out_id","user_id"),
	CONSTRAINT "night_out_members_status_check" CHECK (status in ('invited', 'joined', 'left', 'declined', 'removed'))
);
--> statement-breakpoint
ALTER TABLE "night_out_members" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "night_outs" DROP CONSTRAINT "night_outs_id_user_id_key";--> statement-breakpoint
ALTER TABLE "entries" DROP CONSTRAINT "entries_night_out_fk";
--> statement-breakpoint
ALTER TABLE "night_outs" ADD COLUMN "ended_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "night_out_members" ADD CONSTRAINT "night_out_members_night_out_id_fkey" FOREIGN KEY ("night_out_id") REFERENCES "public"."night_outs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "night_out_members" ADD CONSTRAINT "night_out_members_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "night_out_members_user_idx" ON "night_out_members" USING btree ("user_id");--> statement-breakpoint
ALTER TABLE "entries" ADD CONSTRAINT "entries_night_out_fk" FOREIGN KEY ("night_out_id") REFERENCES "public"."night_outs"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "entries_night_out_idx" ON "entries" USING btree ("night_out_id");
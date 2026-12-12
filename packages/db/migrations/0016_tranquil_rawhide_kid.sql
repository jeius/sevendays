CREATE TABLE "home_reel_frames" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"position" integer NOT NULL,
	"gallery_photo_id" uuid NOT NULL,
	CONSTRAINT "home_reel_frames_position_unique" UNIQUE("position"),
	CONSTRAINT "home_reel_frames_gallery_photo_unique" UNIQUE("gallery_photo_id"),
	CONSTRAINT "home_reel_frames_position_range" CHECK ("home_reel_frames"."position" between 1 and 5)
);
--> statement-breakpoint
ALTER TABLE "home_reel_frames" ADD CONSTRAINT "home_reel_frames_gallery_photo_id_gallery_photos_id_fk" FOREIGN KEY ("gallery_photo_id") REFERENCES "public"."gallery_photos"("id") ON DELETE cascade ON UPDATE no action;
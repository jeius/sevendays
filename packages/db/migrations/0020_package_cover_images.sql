CREATE TYPE "public"."image_purpose" AS ENUM('package-cover');--> statement-breakpoint
CREATE TYPE "public"."image_status" AS ENUM('derived', 'underived');--> statement-breakpoint
CREATE TABLE "images" (
	"image_key" text PRIMARY KEY NOT NULL,
	"purpose" "image_purpose" NOT NULL,
	"status" "image_status" NOT NULL,
	"original_key" text,
	"width" integer,
	"height" integer,
	"renditions" jsonb NOT NULL
);

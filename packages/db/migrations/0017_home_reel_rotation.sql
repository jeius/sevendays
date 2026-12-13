CREATE TABLE "home_reel_settings" (
	"id" integer PRIMARY KEY NOT NULL,
	"rotation_enabled" boolean DEFAULT false NOT NULL,
	CONSTRAINT "home_reel_settings_singleton" CHECK ("home_reel_settings"."id" = 1)
);

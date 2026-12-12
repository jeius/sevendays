import { relations } from 'drizzle-orm';
import { addonServices } from './addon-services.js';
import { attires } from './attires.js';
import { account, session, user } from './auth.js';
import { branchStudioServices } from './branch-studio-services.js';
import { branches } from './branches.js';
import { frames } from './frames.js';
import { galleryCategories } from './gallery-categories.js';
import { galleryPhotos } from './gallery-photos.js';
import { homeReelFrames } from './home-reel.js';
import { packageInclusionAttires } from './package-inclusion-attires.js';
import { packageInclusions } from './package-inclusions.js';
import { printSizes } from './print-sizes.js';
import { servicePackages } from './service-packages.js';
import { studioServiceAddonServices } from './studio-service-addon-services.js';
import { studioServices } from './studio-services.js';

export const servicePackagesRelations = relations(servicePackages, ({ many }) => ({
  inclusions: many(packageInclusions),
  frames: many(frames),
}));

export const framesRelations = relations(frames, ({ one, many }) => ({
  servicePackage: one(servicePackages, {
    fields: [frames.servicePackageId],
    references: [servicePackages.id],
  }),
  inclusions: many(packageInclusions),
}));

export const packageInclusionsRelations = relations(packageInclusions, ({ one, many }) => ({
  servicePackage: one(servicePackages, {
    fields: [packageInclusions.servicePackageId],
    references: [servicePackages.id],
  }),
  printSize: one(printSizes, {
    fields: [packageInclusions.printSizeId],
    references: [printSizes.id],
  }),
  frame: one(frames, {
    fields: [packageInclusions.frameId],
    references: [frames.id],
  }),
  attireLinks: many(packageInclusionAttires),
}));

export const packageInclusionAttiresRelations = relations(packageInclusionAttires, ({ one }) => ({
  inclusion: one(packageInclusions, {
    fields: [packageInclusionAttires.inclusionId],
    references: [packageInclusions.id],
  }),
  attire: one(attires, {
    fields: [packageInclusionAttires.attireId],
    references: [attires.id],
  }),
}));

export const galleryCategoriesRelations = relations(galleryCategories, ({ many }) => ({
  photos: many(galleryPhotos),
}));

export const galleryPhotosRelations = relations(galleryPhotos, ({ one }) => ({
  category: one(galleryCategories, {
    fields: [galleryPhotos.categoryId],
    references: [galleryCategories.id],
  }),
}));

export const homeReelFramesRelations = relations(homeReelFrames, ({ one }) => ({
  galleryPhoto: one(galleryPhotos, {
    fields: [homeReelFrames.galleryPhotoId],
    references: [galleryPhotos.id],
  }),
}));

export const studioServicesRelations = relations(studioServices, ({ many }) => ({
  branchLinks: many(branchStudioServices),
  addonLinks: many(studioServiceAddonServices),
}));

export const branchStudioServicesRelations = relations(branchStudioServices, ({ one }) => ({
  branch: one(branches, {
    fields: [branchStudioServices.branchId],
    references: [branches.id],
  }),
  studioService: one(studioServices, {
    fields: [branchStudioServices.studioServiceId],
    references: [studioServices.id],
  }),
}));

export const studioServiceAddonServicesRelations = relations(
  studioServiceAddonServices,
  ({ one }) => ({
    studioService: one(studioServices, {
      fields: [studioServiceAddonServices.studioServiceId],
      references: [studioServices.id],
    }),
    addonService: one(addonServices, {
      fields: [studioServiceAddonServices.addonServiceId],
      references: [addonServices.id],
    }),
  })
);

export const userRelations = relations(user, ({ many }) => ({
  sessions: many(session),
  accounts: many(account),
}));

export const sessionRelations = relations(session, ({ one }) => ({
  user: one(user, {
    fields: [session.userId],
    references: [user.id],
  }),
}));

export const accountRelations = relations(account, ({ one }) => ({
  user: one(user, {
    fields: [account.userId],
    references: [user.id],
  }),
}));

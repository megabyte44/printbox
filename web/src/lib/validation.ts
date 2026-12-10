import { z } from "zod";
import { MAX_FILES } from "./env";

const price = z.number().int().min(0).max(100000);

export const patchShopSchema = z
  .object({
    name: z.string().trim().min(1).max(60),
    prices: z
      .object({
        bwSingleP: price,
        bwDoubleP: price,
        colorSingleP: price,
        colorDoubleP: price,
      })
      .partial(),
    status: z.enum(["open", "paused", "closed"]),
  })
  .partial()
  .strict();

export const fileInputSchema = z.object({
  name: z.string().trim().min(1).max(120),
  size: z.number().int().positive(),
  pages: z.number().int().min(1).max(10000),
  pageRange: z.string().max(200).nullish(),
});

export const createJobSchema = z.object({
  studentName: z.string().trim().min(1).max(40),
  message: z.string().trim().max(200).nullish(),
  copies: z.number().int().min(1).max(50),
  color: z.boolean(),
  duplex: z.boolean(),
  files: z.array(fileInputSchema).min(1).max(MAX_FILES),
});
export type CreateJobInput = z.infer<typeof createJobSchema>;

export const statusKeySchema = z.object({ statusKey: z.string().regex(/^[0-9a-f]{32}$/) });
export const completeSchema = statusKeySchema.extend({ storageFileId: z.string().min(1).max(200) });
export const jobStatusSchema = z.object({ status: z.enum(["printing", "ready", "done"]) });
export const pageCheckSchema = z.object({
  files: z.array(z.object({ fileId: z.uuid(), actualPages: z.number().int().min(1).max(100000) })).min(1).max(MAX_FILES),
});
export const uuidSchema = z.uuid();

/** Allowed merchant status transitions. */
export const TRANSITIONS: Record<string, string[]> = {
  uploaded: ["printing", "ready", "done"],
  printing: ["ready", "done", "uploaded"],
  ready: ["done", "printing"],
};

export const activateSchema = z.object({
  code: z.string().min(1).max(40),
  deviceName: z.string().trim().max(60).optional(),
});

const rupeesToPaise = z.object({
  bwSingleP: price,
  bwDoubleP: price,
  colorSingleP: price,
  colorDoubleP: price,
});
export const setupSchema = z.object({ name: z.string().trim().min(1).max(60), prices: rupeesToPaise }).strict();
export const dashboardShopSchema = z.object({ name: z.string().trim().min(1).max(60), prices: rupeesToPaise }).partial().strict();

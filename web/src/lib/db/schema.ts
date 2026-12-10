import { bigint, boolean, date, index, integer, pgTable, primaryKey, text, timestamp, uuid } from "drizzle-orm/pg-core";

const ts = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });

export const shop = pgTable("shop", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  slug: text("slug").notNull().unique(),
  /** Retired: app keys live in `device` now. Kept (nullable) so old rows survive; never read. */
  apiKeyHash: text("api_key_hash"),
  priceBwSingleP: integer("price_bw_single_p").notNull().default(200),
  priceBwDoubleP: integer("price_bw_double_p").notNull().default(150),
  priceColorSingleP: integer("price_color_single_p").notNull().default(1000),
  priceColorDoubleP: integer("price_color_double_p").notNull().default(800),
  prepayRequired: boolean("prepay_required").notNull().default(false),
  upiId: text("upi_id"),
  status: text("status").notNull().default("closed"),
  lastSeenAt: ts("last_seen_at"),
  googleSub: text("google_sub").unique(),
  googleEmail: text("google_email"),
  setupComplete: boolean("setup_complete").notNull().default(false),
  googleRefreshTokenEnc: text("google_refresh_token_enc"),
  driveFolderId: text("drive_folder_id"),
  /** ok | disconnected | drive_full | error. Anything but ok closes the shop to students. */
  storageStatus: text("storage_status").notNull().default("ok"),
  storageStatusAt: ts("storage_status_at"),
  storageCheckedAt: ts("storage_checked_at"),
  tokenDay: date("token_day", { mode: "string" }),
  tokenCounter: integer("token_counter").notNull().default(0),
  createdAt: ts("created_at").notNull().defaultNow(),
});

/** One row per activated desktop-app install. Merchant API auth is a lookup on `apiKeyHash` where not revoked. */
export const device = pgTable("device", {
  id: uuid("id").primaryKey().defaultRandom(),
  shopId: uuid("shop_id").notNull().references(() => shop.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  apiKeyHash: text("api_key_hash").notNull().unique(),
  createdAt: ts("created_at").notNull().defaultNow(),
  lastSeenAt: ts("last_seen_at"),
  revokedAt: ts("revoked_at"),
});

export const activationCode = pgTable("activation_code", {
  id: uuid("id").primaryKey().defaultRandom(),
  shopId: uuid("shop_id").notNull().references(() => shop.id, { onDelete: "cascade" }),
  codeHash: text("code_hash").notNull().unique(),
  expiresAt: ts("expires_at").notNull(),
  usedAt: ts("used_at"),
  usedByDeviceId: uuid("used_by_device_id"),
  createdAt: ts("created_at").notNull().defaultNow(),
});

export const job = pgTable(
  "job",
  {
  id: uuid("id").primaryKey().defaultRandom(),
  shopId: uuid("shop_id").notNull().references(() => shop.id, { onDelete: "cascade" }),
  token: text("token"),
  statusKey: text("status_key").notNull().unique(),
  clientId: text("client_id").notNull(),
  studentName: text("student_name").notNull(),
  message: text("message"),
  copies: integer("copies").notNull(),
  color: boolean("color").notNull(),
  duplex: boolean("duplex").notNull(),
  priceP: integer("price_p").notNull(),
  pageMismatch: boolean("page_mismatch").notNull().default(false),
  status: text("status").notNull(),
  createdAt: ts("created_at").notNull().defaultNow(),
  submittedAt: ts("submitted_at"),
  doneAt: ts("done_at"),
  updatedAt: ts("updated_at").notNull().defaultNow(),
  /** Salted hash of the requester IP (never the IP itself); used only for the hourly rate limit. */
  ipHash: text("ip_hash"),
  },
  (t) => [
    index("job_shop_client_created_idx").on(t.shopId, t.clientId, t.createdAt),
    index("job_shop_ip_created_idx").on(t.shopId, t.ipHash, t.createdAt),
    index("job_shop_status_idx").on(t.shopId, t.status),
  ],
);

export const jobFile = pgTable("job_file", {
  id: uuid("id").primaryKey().defaultRandom(),
  jobId: uuid("job_id").notNull().references(() => job.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  sizeBytes: bigint("size_bytes", { mode: "number" }).notNull(),
  pages: integer("pages").notNull(),
  pageRange: text("page_range"),
  selectedPages: integer("selected_pages").notNull(),
  storageFileId: text("storage_file_id"),
  /** Drive resumable session URI (or the local equivalent). Server-side only; the relay never trusts a client URL. */
  uploadUrl: text("upload_url"),
  uploadExpiresAt: ts("upload_expires_at").notNull(),
  uploaded: boolean("uploaded").notNull().default(false),
  actualPages: integer("actual_pages"),
  deleted: boolean("deleted").notNull().default(false),
}, (t) => [index("job_file_job_idx").on(t.jobId)]);

export const payment = pgTable("payment", {
  id: uuid("id").primaryKey().defaultRandom(),
  jobId: uuid("job_id").notNull().unique().references(() => job.id, { onDelete: "cascade" }),
  mode: text("mode").notNull(),
  amountP: integer("amount_p").notNull(),
  status: text("status").notNull(),
  confirmedAt: ts("confirmed_at"),
});

export const blockedClient = pgTable(
  "blocked_client",
  {
    shopId: uuid("shop_id").notNull().references(() => shop.id, { onDelete: "cascade" }),
    clientId: text("client_id").notNull(),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.shopId, t.clientId] })],
);

export type Shop = typeof shop.$inferSelect;
export type Device = typeof device.$inferSelect;
export type Job = typeof job.$inferSelect;
export type JobFile = typeof jobFile.$inferSelect;

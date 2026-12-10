export interface ShopStorageCtx {
  id: string;
  googleRefreshTokenEnc: string | null;
  driveFolderId: string | null;
}

export interface FileRef {
  /** job_file.id; binds a stored file to exactly one job_file row. */
  fileRef: string;
  name: string;
  size: number;
}

export interface RelayResult {
  status: number;
  /** Value for the `Range` response header (resumable protocol), if any. */
  range: string | null;
  /** Response body (JSON containing `id` on completion). */
  text: string;
}

export interface StorageDriver {
  /** Create a resumable upload session; returns the URL the browser PUTs chunks to. */
  createUploadSession(shop: ShopStorageCtx, f: FileRef): Promise<{ uploadUrl: string }>;
  /** True when the stored file exists, is a PDF, matches size, belongs to the shop and to `fileRef`. */
  verify(shop: ShopStorageCtx, storageFileId: string, f: { fileRef: string; size: number }): Promise<boolean>;
  delete(shop: ShopStorageCtx, storageFileId: string): Promise<void>;
  /** How the merchant app downloads the file. */
  access(shop: ShopStorageCtx, merchantApiKey: string, storageFileId: string): Promise<{ url: string; authorization: string }>;
  /** Health probe: token refresh + folder exists and is usable + quota. Throws DriveError. */
  check(shop: ShopStorageCtx, opts?: { quick?: boolean }): Promise<void>;
  /** Create a fresh upload folder (self-heal). Returns its id. */
  createFolder(shop: ShopStorageCtx): Promise<string>;
  /** Forward one chunk of the resumable protocol to the stored session URI (relay mode). Never throws on non-2xx. */
  relayChunk(shop: ShopStorageCtx, uploadUrl: string, chunk: { contentRange: string; body: Buffer }): Promise<RelayResult>;
}

import { storageDriver } from "../env";
import { gdriveStorageDriver } from "./gdrive";
import { localStorageDriver } from "./local";
import type { StorageDriver } from "./types";

export function getStorage(): StorageDriver {
  return storageDriver() === "gdrive" ? gdriveStorageDriver : localStorageDriver;
}
export type { ShopStorageCtx, StorageDriver } from "./types";
